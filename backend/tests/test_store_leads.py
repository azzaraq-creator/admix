"""매장 관리는 연결 회원으로 나뉜다(122) — 회원이 연결된 매장은 협업 확정 매장 탭, 아닌 매장은 영업 기록 탭.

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
