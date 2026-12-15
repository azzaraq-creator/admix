"""매장 관리는 협업 확정으로 나뉜다(122 · 130) — 회원이 연결됐거나 회원 없이 협업 확정한 매장은 협업 확정 매장 탭, 아닌 매장은 영업 기록 탭.

- 회원 없이 매장 등록하면 매장 값으로 영업 기록 줄(fromStore)이 생기고 leadId 로 알려 준다. 회원이 있으면 줄을 만들지 않는다.
- 영업 기록 줄이 없는 회원 연결 전 매장은 목록을 열 때 줄이 생긴다(한 번만).
- 그 줄은 지도에 따로 뜨지 않고, 줄을 지우면 매장도 · 매장을 지우면 줄도 지운다. 줄에서 회원을 이으면 협업 확정 매장이 된다.
실제 postgres — 이름이 "테스트매장줄-"인 매장 · 줄만 만들고 끝나면 지운다.
"""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy.orm import Session

from src.database import SessionLocal
from src.models.collab_lead import CollabLead
from src.models.partners_store import PartnersStore
from src.models.user import User
from src.services import collab_lead_service as ls
from src.services import partners_service as ps

NAME = "테스트매장줄-"
LOC = {"latitude": 37.5432, "longitude": 127.0559, "city": "서울", "district": "성동구"}


@pytest.fixture
def db() -> Session:
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        for store in s.query(PartnersStore).filter(PartnersStore.name.like(f"{NAME}%")).all():
            ps._delete_store(s, store)
        for lead in s.query(CollabLead).filter(CollabLead.name.like(f"{NAME}%")).all():
            ls._drop_media(s, lead)
            s.delete(lead)
        s.query(User).filter(User.login_id.like("store-lead-%@test.local")).delete(synchronize_session=False)
        s.commit()
        s.close()


def _store(db: Session, **over) -> dict:
    data = {
        "name": f"{NAME}{uuid.uuid4().hex[:6]}",
        "address": "서울 성동구 연무장길 3",
        "status": "hidden",
        "latitude": LOC["latitude"],
        "longitude": LOC["longitude"],
        "city": LOC["city"],
        "district": LOC["district"],
        "phone": "02-123-4567",
    }
    data.update(over)
    return ps.admin_create(db, data)


def _partner_code(db: Session) -> str:
    partner = User(
        login_id=f"store-lead-{uuid.uuid4().hex[:10]}@test.local",
        email="x@test.local",
        password="x",
        name="매장줄테스트",
        member_category="partner",
    )
    db.add(partner)
    db.commit()
    code = ps.ensure_partner_code(db, partner)
    db.commit()
    return code


def test_store_without_member_goes_to_leads(db: Session):
    made = _store(db)
    assert made["leadId"]
    lead = ls.get_lead(db, made["leadId"])
    assert lead["fromStore"] and not lead["storeLinked"]
    assert lead["storeId"] == made["id"] and lead["name"] == made["name"]
    assert lead["storeInfo"]["phone"] == "02-123-4567" and lead["storeInfo"]["status"] == "hidden"
    # 비공개 매장의 거울 줄은 지도에 따로 뜨지 않는다(여느 확정 기록과 다르게).
    assert lead["mediaId"] == ""

    # 회원을 이으면 협업 확정 매장 — 매장 연결 회원이 생기고 줄은 영업 기록에도 남는다.
    code = _partner_code(db)
    linked = ls.update_lead(db, made["leadId"], {"partnerCode": code})
    assert linked["storeLinked"] and linked["storeId"] == made["id"]
    store = db.get(PartnersStore, uuid.UUID(made["id"]))
    assert len(store.members) == 1


def test_store_with_member_makes_no_lead(db: Session):
    code = _partner_code(db)
    made = _store(db, member_codes=[code])
    assert made["leadId"] is None
    assert db.query(CollabLead).filter(CollabLead.store_id == uuid.UUID(made["id"])).count() == 0


def test_list_makes_missing_lead_once(db: Session):
    code = _partner_code(db)
    made = _store(db, member_codes=[code])
    sid = uuid.UUID(made["id"])
    # 연결 회원을 모두 끊으면 다음 목록에서 영업 기록 줄이 생긴다 — 다시 열어도 하나.
    ps.admin_update(db, made["id"], {"member_codes": []})
    ls.list_leads(db, page_size=1)
    ls.list_leads(db, page_size=1)
    rows = db.query(CollabLead).filter(CollabLead.store_id == sid).all()
    assert len(rows) == 1 and rows[0].from_store


def test_store_edit_follows_and_delete_together(db: Session):
    made = _store(db)
    lead_id = uuid.UUID(made["leadId"])
    new_name = f"{NAME}{uuid.uuid4().hex[:6]}"
    ps.admin_update(db, made["id"], {"name": new_name})
    db.expire_all()
    assert db.get(CollabLead, lead_id).name == new_name
    # 매장을 지우면 거울 줄도 — 확정 전 기록으로 남지 않는다.
    ps.admin_delete(db, made["id"])
    db.expire_all()
    assert db.get(CollabLead, lead_id) is None


def test_delete_mirror_lead_deletes_store(db: Session):
    made = _store(db)
    ls.delete_lead(db, made["leadId"])
    db.expire_all()
    assert db.get(PartnersStore, uuid.UUID(made["id"])) is None
    assert db.get(CollabLead, uuid.UUID(made["leadId"])) is None


def test_confirm_mirror_lead_without_member(db: Session):
    """가입 전 매장(130) — 회원 없이 영업 기록에서 협업 확정하면 협업 확정 매장 탭에 오고, 콜라보에 관리자가 넣을 수 있다.
    협업 취소는 매장을 두고 확정만 거둔다. 나중에 회원을 이으면 그대로 협업 확정 매장."""
    from datetime import timedelta

    from fastapi import HTTPException

    from src.models.collab import Collab
    from src.services import collab_service as cs

    made = _store(db)
    sid = uuid.UUID(made["id"])
    _, before = ps.admin_list(db, linked="yes", keyword=made["name"])
    assert before == []

    today = cs.today_kst()
    c = cs.admin_create(
        db,
        {
            "brand_name": "테스트브랜드",
            "title": f"{NAME}콜라보",
            "collab_type": "ready",
            "recruit_start": (today - timedelta(days=1)).isoformat(),
            "recruit_end": (today + timedelta(days=3)).isoformat(),
            "start_date": (today + timedelta(days=10)).isoformat(),
            "end_date": (today + timedelta(days=20)).isoformat(),
            "items": [{"label": "샘플링", "note": "1인 1개"}],
            "target_stores": 1,
            "status": "published",
        },
    )
    try:
        # 확정 전 매장은 콜라보에 넣지 못한다.
        with pytest.raises(HTTPException):
            cs.admin_add_participant(db, c["id"], made["storeCode"])

        out = ls.confirm_lead(db, made["leadId"])
        assert out["lead"]["storeLinked"] and not out["lead"]["storeMembers"]
        assert out["store"]["partnered"] and out["store"]["partneredAt"]
        _, after = ps.admin_list(db, linked="yes", keyword=made["name"])
        assert [s["id"] for s in after] == [made["id"]]
        with pytest.raises(HTTPException):
            ls.confirm_lead(db, made["leadId"])  # 이미 확정

        detail = cs.admin_add_participant(db, c["id"], made["storeCode"])
        assert [p["storeId"] for p in detail["participants"]] == [made["id"]]
        assert detail["participants"][0]["partnerCode"] is None
    finally:
        db.rollback()
        db.delete(db.get(Collab, uuid.UUID(c["id"])))
        db.commit()

    cancelled = ls.cancel_lead(db, made["leadId"])
    assert cancelled["storeKept"] and not cancelled["lead"]["storeLinked"]
    db.expire_all()
    assert db.get(PartnersStore, sid) is not None

    # 다시 확정한 뒤 회원을 이어도(가입 뒤) 협업 확정 매장 그대로.
    ls.confirm_lead(db, made["leadId"])
    code = _partner_code(db)
    linked = ls.update_lead(db, made["leadId"], {"partnerCode": code})
    assert linked["storeLinked"] and linked["storeMembers"]


def test_confirm_lead_without_store_makes_partnered_store(db: Session):
    """매장이 없는 영업 기록을 회원 없이 협업 확정 — 매장을 만들고 협업 확정 매장으로."""
    lead = ls.create_lead(db, {"name": f"{NAME}{uuid.uuid4().hex[:6]}", "address": "서울 성동구 연무장길 3"})
    out = ls.confirm_lead(db, lead["id"], LOC, memo="  다음 주 사장님 재방문  ")
    assert out["lead"]["storeLinked"] and not out["lead"]["storeMembers"] and out["store"]["partnered"]
    assert out["store"]["adminMemo"] == "다음 주 사장님 재방문"


def test_confirm_memo_appends_admin_memo(db: Session):
    """확정 창 메모는 매장 관리자 메모 끝에 — 원래 메모는 두고 빈 줄 하나 띄워서. 빈 메모는 안 건드린다."""
    made = _store(db, admin_memo="등록 때 메모")
    out = ls.confirm_lead(db, made["leadId"], memo="확정 메모")
    assert out["store"]["adminMemo"] == "등록 때 메모\n\n확정 메모"
    ls.cancel_lead(db, made["leadId"])
    out = ls.confirm_lead(db, made["leadId"], memo="   ")
    assert out["store"]["adminMemo"] == "등록 때 메모\n\n확정 메모"


def test_close_lead_hides_store_and_map(db: Session):
    """폐업 처리 — 진행 상태 폐업, 매장은 비공개, 지도 줄 없음. 기록 · 매장은 남는다. 폐업한 기록은 협업 확정 못 한다."""
    from fastapi import HTTPException

    made = _store(db, status="active")
    sid = uuid.UUID(made["id"])
    assert db.get(PartnersStore, sid).media_id  # 공개 + 위치라 지도에 떠 있다
    out = ls.close_lead(db, made["leadId"])
    assert out["lead"]["status"] == ls.CLOSED_STATUS and out["storeHidden"]
    db.expire_all()
    store = db.get(PartnersStore, sid)
    lead = db.get(CollabLead, uuid.UUID(made["leadId"]))
    assert store.status == "hidden" and store.media_id is None and lead.media_id is None
    with pytest.raises(HTTPException):
        ls.close_lead(db, made["leadId"])
    with pytest.raises(HTTPException):
        ls.confirm_lead(db, made["leadId"])


def test_close_lead_without_store_drops_map(db: Session):
    """매장 없는 영업 기록도 — 진행 상태 칸에서 폐업을 골라 저장해도 지도에서 빠지고, 다른 상태로 바꾸면 다시 뜬다."""
    lead = ls.create_lead(
        db, {"name": f"{NAME}{uuid.uuid4().hex[:6]}", "address": "서울 성동구 연무장길 3", "location": LOC}
    )
    assert db.get(CollabLead, uuid.UUID(lead["id"])).media_id is not None
    ls.update_lead(db, lead["id"], {"status": "폐업"})
    db.expire_all()
    assert db.get(CollabLead, uuid.UUID(lead["id"])).media_id is None
    ls.update_lead(db, lead["id"], {"status": "DM 발송"})
    db.expire_all()
    assert db.get(CollabLead, uuid.UUID(lead["id"])).media_id is not None
