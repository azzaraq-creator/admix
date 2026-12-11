"""admix가 광고주 대신 쓰는 의뢰서(103, 2026-11-27 사용자: "관리자가 직접 의뢰서 작성해서 올릴 수 있게").
실제 postgres — 임시 광고주 · 의뢰만 만들고 끝나면 지운다."""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.admin import Admin
from src.models.user import User
from src.services import advertiser_brand_service as bs
from src.services import collab_request_service as rs
from tests.test_collab_requests import _Admin, _payload, _round_content, _user, db  # noqa: F401


@pytest.fixture
def people(db: Session):  # noqa: F811
    made: list[User] = []

    def make(**kw) -> User:
        u = _user(db, **kw)
        made.append(u)
        return u

    yield make
    db.rollback()
    for u in made:
        if db.get(User, u.id) is not None:
            db.delete(u)
    db.commit()


def _admin(db: Session) -> Admin:
    a = db.query(Admin).first()
    if a is None:
        pytest.skip("어드민 계정이 없어요")
    return a


def test_admin_writes_request_for_advertiser(db: Session, people):  # noqa: F811
    advertiser = people()
    brand = bs.create(db, advertiser, {"name": "전화 의뢰", "image_url": None})
    admin = _admin(db)
    out = rs.admin_create(db, admin, {**_payload(brand["id"]), "user_id": str(advertiser.id), "memo": "남길 말"})
    # 그 광고주 · 브랜드의 접수 의뢰로, 어드민이 쓴 것이라 "새 의뢰"로 세지 않고, 광고주가 쓰는 남길 말은 비운다.
    assert out["status"] == "submitted" and out["writtenBy"] == "admix" and out["isNew"] is False
    assert out["advertiser"]["id"] == str(advertiser.id) and out["brandName"] == "전화 의뢰"
    assert out["title"] == "겨울 시즌 콜라보" and out["memo"] is None and out["code"].startswith("CR-")
    # 광고주 화면에도 내 의뢰로 보인다.
    mine = rs.list_mine(db, advertiser)
    assert [m["id"] for m in mine] == [out["id"]] and mine[0]["writtenBy"] == "admix"

    # 이어서 admix가 기획안을 2 · 3차 연달아 보낼 수 있다(광고주 확인 중에도 다시 고쳐 보내기).
    two = rs.admin_send_round(db, _Admin(), out["id"], {"content": _round_content(out, title="2차 제안"), "baseRound": 0})
    three = rs.admin_send_round(db, _Admin(), out["id"], {"content": _round_content(two, title="3차 제안"), "baseRound": 1})
    assert [r["author"] for r in three["rounds"]] == ["admix", "admix"] and three["status"] == "proposed"
    assert three["rounds"][-1]["content"]["title"] == "3차 제안"


def test_admin_create_rules(db: Session, people):  # noqa: F811
    advertiser = people()
    brand = bs.create(db, advertiser, {"name": "규칙", "image_url": None})
    admin = _admin(db)
    # 인증 전 광고주 · 광고주가 아닌 회원 · 남의 브랜드는 막는다.
    pending = people(reg_status="pending")
    partner = people(category="partner")
    other = people()
    for uid, bid in ((pending.id, brand["id"]), (partner.id, brand["id"]), (other.id, brand["id"]), ("x", brand["id"])):
        with pytest.raises(HTTPException) as e:
            rs.admin_create(db, admin, {**_payload(bid), "user_id": str(uid)})
        assert e.value.status_code == 400
    # 칸 규칙은 광고주가 보낼 때와 같다(시작일은 내일부터).
    with pytest.raises(HTTPException):
        rs.admin_create(
            db,
            admin,
            {**_payload(brand["id"]), "user_id": str(advertiser.id), "start_date": rs._today_kst().isoformat()},
        )
    # 광고주가 직접 보낸 의뢰서는 advertiser.
    mine = rs.create(db, advertiser, _payload(brand["id"]))
    assert mine["writtenBy"] == "advertiser"


def test_admin_writes_request_for_guest(db: Session, people):  # noqa: F811
    """가입하지 않은 광고주(같은 날 사용자: "광고주를 가입한 사람 아니어도 수기로 작성 가능하게") — 회사 · 브랜드 이름을 글로 적고,
    광고주 화면이 없어 확정은 어드민이 대신 한다. 확정하면 매장 모집도 그대로 연다."""
    from src.models.advertiser_collab_request import AdvertiserCollabRequest
    from src.models.collab import Collab
    from tests.test_collab_request_recruit import _dates

    admin = _admin(db)
    member = people()
    made: list[str] = []
    collabs: list[str] = []
    try:
        # 담당자는 비워도 된다(같은 날 사용자: "다 필수 입력 말고, 선택 입력으로") — 적은 전화번호는 형식만 본다.
        # 광고주 · 브랜드는 꼭 적는다(같은 날 "다시 필수 입력으로").
        guest = {"user_id": None, "guest_company": "빈 담당자", "guest_brand": "빈 브랜드"}
        blank = rs.admin_create(db, admin, {**_payload(None), **guest, "contact": {"name": "", "phone": "", "role": ""}})
        made.append(blank["id"])
        assert blank["guest"] is True and blank["guestCompany"] == "빈 담당자" and blank["brandName"] == "빈 브랜드"
        assert blank["contact"] == {"name": "", "phone": "", "role": ""}
        for bad in (
            {**guest, "contact": {"name": "", "phone": "123", "role": ""}},
            {**guest, "guest_company": " "},
            {**guest, "guest_brand": ""},
        ):
            with pytest.raises(HTTPException) as e:
                rs.admin_create(db, admin, {**_payload(None), **bad})
            assert e.value.status_code == 400
        # 대신 쓴 의뢰서엔 어드민이 추가 기획 첨부를 올린다(광고주 의뢰서와 같은 규칙).
        import io

        from starlette.datastructures import UploadFile

        with_file = rs.admin_save_plan_file(db, blank["id"], UploadFile(file=io.BytesIO(b"%PDF-1"), filename="plan.pdf"))
        assert with_file["planFile"] == {"name": "plan.pdf", "size": 6}
        with pytest.raises(HTTPException) as e:
            rs.admin_save_plan_file(db, blank["id"], UploadFile(file=io.BytesIO(b"x"), filename="run.exe"))
        assert e.value.status_code == 400


        out = rs.admin_create(
            db,
            admin,
            {**_payload(None), "user_id": None, "guest_company": " 전화 광고주 ", "guest_brand": "전화 브랜드"},
        )
        made.append(out["id"])
        assert out["advertiser"] is None and out["guest"] is True and out["guestCompany"] == "전화 광고주"
        assert out["brandName"] == "전화 브랜드" and out["brand"] is None and out["writtenBy"] == "admix"
        # 회원 광고주 화면엔 안 보이고, 어드민 목록에선 회사 이름으로 찾는다.
        assert rs.list_mine(db, member) == []
        total, rows = rs.admin_list(db, keyword="전화 광고주")
        assert out["id"] in [r["id"] for r in rows]

        # 기획안을 보내기 전엔 확정할 수 없고, 보낸 뒤 마지막 차수로만 확정한다.
        with pytest.raises(HTTPException) as e:
            rs.admin_confirm(db, admin, out["id"], {"round": 0})
        assert e.value.status_code == 409
        two = rs.admin_send_round(db, _Admin(), out["id"], {"content": _round_content(out, title="2차"), "baseRound": 0})
        three = rs.admin_send_round(db, _Admin(), out["id"], {"content": _round_content(two, title="3차"), "baseRound": 1})
        with pytest.raises(HTTPException) as e:
            rs.admin_confirm(db, admin, out["id"], {"round": 1})
        assert e.value.status_code == 409
        done = rs.admin_confirm(db, admin, out["id"], {"round": 2})
        assert done["status"] == "confirmed" and done["confirmedAt"] and done["confirmedBy"] == "admix"
        assert rs.admin_confirm(db, admin, out["id"], {"round": 2})["status"] == "confirmed"  # 두 번 눌러도 그대로
        collab = rs.admin_start_recruiting(db, out["id"], _dates(three))
        collabs.append(collab["id"])
        assert collab["brandName"] == "전화 브랜드" and collab["title"] == "3차"

        # 회원을 고르면 그 회원 브랜드를 꼭 고른다.
        with pytest.raises(HTTPException) as e:
            rs.admin_create(db, admin, {**_payload(None), "user_id": str(member.id)})
        assert e.value.status_code == 400

        # 가입한 광고주 의뢰도 어드민이 대신 확정한다(2026-11-27) — 광고주가 고쳐 보낸 차수(revised)도 그대로.
        brand = bs.create(db, member, {"name": "회원", "image_url": None})
        mine = rs.admin_create(db, admin, {**_payload(brand["id"]), "user_id": str(member.id)})
        with pytest.raises(HTTPException) as e:
            rs.admin_confirm(db, admin, mine["id"], {"round": 0})  # 기획안 전(접수)엔 없다
        assert e.value.status_code == 409
        rs.admin_send_round(db, _Admin(), mine["id"], {"content": _round_content(mine), "baseRound": 0})
        theirs = rs.list_mine(db, member)[0]
        rs.send_round(db, member, mine["id"], {"content": _round_content(theirs, title="광고주 수정"), "baseRound": 1})
        got = rs.admin_confirm(db, admin, mine["id"], {"round": 2})
        assert got["status"] == "confirmed" and got["confirmedBy"] == "admix"
        assert rs.list_mine(db, member)[0]["confirmedBy"] == "admix"
        # 광고주가 직접 보낸 의뢰서의 첨부는 어드민이 바꾸지 않는다.
        own = rs.create(db, member, _payload(brand["id"]))
        with pytest.raises(HTTPException) as e:
            rs.admin_save_plan_file(db, own["id"], UploadFile(file=io.BytesIO(b"%PDF-1"), filename="plan.pdf"))
        assert e.value.status_code == 409
    finally:
        db.rollback()
        for cid in collabs:
            c = db.get(Collab, cid)
            if c is not None:
                db.delete(c)
        for rid in made:
            r = db.get(AdvertiserCollabRequest, uuid.UUID(rid))
            if r is not None:
                rs._remove_plan_file(r)  # 올린 시험 첨부도 지운다
                db.delete(r)
        db.commit()


def test_admin_cancels_request(db: Session, people):  # noqa: F811
    """어드민 의뢰 취소(103, 같은 날 사용자: "취소 기능도 추가해서 여기에 취소 버튼을") — 지우지 않고 "취소"로, 누가 취소했는지 남긴다.
    확정 기획안도 어드민은 취소하고, 매장 모집을 시작했으면 콜라보 진행에서 취소한다."""
    from src.models.advertiser_collab_request import AdvertiserCollabRequest
    from src.models.collab import Collab
    from tests.test_collab_request_recruit import _dates

    admin = _admin(db)
    member = people()
    brand = bs.create(db, member, {"name": "취소", "image_url": None})
    made: list[str] = []
    collabs: list[str] = []
    try:
        # 광고주가 보낸 의뢰를 admix가 취소 — 광고주 화면에도 취소로, 그 뒤엔 기획안을 보낼 수 없다.
        mine = rs.create(db, member, _payload(brand["id"]))
        made.append(mine["id"])
        out = rs.admin_cancel(db, admin, mine["id"])
        assert out["status"] == "cancelled" and out["cancelledBy"] == "admix" and out["cancelledAt"]
        assert rs.admin_cancel(db, admin, mine["id"])["cancelledAt"] == out["cancelledAt"]  # 두 번 눌러도 그대로
        assert rs.list_mine(db, member)[0]["status"] == "cancelled"
        with pytest.raises(HTTPException) as e:
            rs.admin_send_round(db, _Admin(), mine["id"], {"content": _round_content(out), "baseRound": 0})
        assert e.value.status_code == 409

        # 광고주가 직접 취소하면 advertiser.
        own = rs.create(db, member, _payload(brand["id"]))
        made.append(own["id"])
        rs.cancel(db, member, own["id"])
        assert rs.admin_get(db, own["id"])["cancelledBy"] == "advertiser"
        assert rs.admin_get(db, made[0])["cancelledBy"] == "admix"

        # 확정 기획안도 어드민은 취소한다(광고주는 못 거둔다).
        guest = {"user_id": None, "guest_company": "취소 광고주", "guest_brand": "취소 브랜드"}
        done = rs.admin_create(db, admin, {**_payload(None), **guest})
        made.append(done["id"])
        rs.admin_send_round(db, _Admin(), done["id"], {"content": _round_content(done), "baseRound": 0})
        rs.admin_confirm(db, admin, done["id"], {"round": 1})
        assert rs.admin_cancel(db, admin, done["id"])["status"] == "cancelled"

        # 매장 모집을 시작했으면 여기서 취소하지 않는다.
        live = rs.admin_create(db, admin, {**_payload(None), **guest})
        made.append(live["id"])
        rs.admin_send_round(db, _Admin(), live["id"], {"content": _round_content(live), "baseRound": 0})
        rs.admin_confirm(db, admin, live["id"], {"round": 1})
        collabs.append(rs.admin_start_recruiting(db, live["id"], _dates(rs.admin_get(db, live["id"])))["id"])
        with pytest.raises(HTTPException) as e:
            rs.admin_cancel(db, admin, live["id"])
        assert e.value.status_code == 409
        assert rs.admin_get(db, live["id"])["status"] == "confirmed"

        # 콜라보 진행 결과 탭 — 모집 전에 취소한 의뢰가 의뢰 줄로 남는다(누가 · 확정 뒤였나). 모집 중인 건 없다.
        from src.services import collab_service as cs

        rows = {r["id"]: r for r in cs.admin_results(db, page_size=1000)[1]}
        assert rows[mine["id"]]["kind"] == "request" and rows[mine["id"]]["phase"] == "cancelled"
        assert rows[mine["id"]]["cancelledBy"] == "admix" and rows[mine["id"]]["confirmedBefore"] is False
        assert rows[own["id"]]["cancelledBy"] == "advertiser"
        assert rows[done["id"]]["confirmedBefore"] is True
        assert live["id"] not in rows and collabs[0] not in rows
        assert not {mine["id"], own["id"], done["id"]} & {r["id"] for r in cs.admin_results(db, phase="done", page_size=1000)[1]}
    finally:
        db.rollback()
        for cid in collabs:
            c = db.get(Collab, cid)
            if c is not None:
                db.delete(c)
        for rid in made:
            r = db.get(AdvertiserCollabRequest, uuid.UUID(rid))
            if r is not None:
                db.delete(r)
        db.commit()
