"""테스트 콜라보(125) — 고른 제휴사 회원에게만 목록 · 신청 · 알림이 열린다.
실제 postgres — 임시 회원 · 매장 · 콜라보만 만들고 끝나면 지운다."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.database import SessionLocal
from src.models.collab import Collab, CollabParticipant
from src.models.partners_store import PartnersStore
from src.models.signed_document import SignedDocument
from src.models.user import PARTNER_AGREEMENT_VERSION, User
from src.services import collab_cancel_mail, collab_confirm_mail, collab_contract_mail, collab_notice_mail
from src.services import collab_open_kakao, collab_open_mail, collab_request_service
from src.services import collab_service as cs
from src.services import partners_service as ps

_SIGNATURE = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)
BRAND = "테스트모드브랜드"
STORE_PREFIX = "테스트모드매장-"


@pytest.fixture
def db() -> Session:
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()


def _partner(db: Session, tag: str, phone: str) -> User:
    u = User(
        login_id=f"collab-testmode-{tag}-{uuid.uuid4().hex[:8]}@test.local",
        email=f"collab-testmode-{tag}-{uuid.uuid4().hex[:8]}@test.local",
        password="x",
        name=f"테스트모드{tag}",
        phone=phone,
        member_category="partner",
        marketing_consent=True,
        marketing_email=True,
        marketing_sms=True,
    )
    db.add(u)
    db.commit()
    ps.ensure_partner_code(db, u)
    ps.admin_biz_action(db, str(u.id), "verify")
    db.refresh(u)
    ps.agree(db, u, PARTNER_AGREEMENT_VERSION, "홍길동", "representative", _SIGNATURE, ip="10.0.0.1")
    db.refresh(u)
    return u


def _store(db: Session, *owners: User) -> PartnersStore:
    out = ps.admin_create(
        db,
        {
            "name": f"{STORE_PREFIX}{uuid.uuid4().hex[:6]}",
            "address": "서울 성동구 성수동1가 1",
            "latitude": 37.54,
            "longitude": 127.05,
            "images": [{"url": "/uploads/cafe/a.jpg", "kind": "exterior"}],
            "member_codes": [o.partner_code for o in owners],
        },
    )
    return db.get(PartnersStore, uuid.UUID(out["id"]))


def _collab(db: Session, test_users: list[User] | None) -> dict:
    today = cs.today_kst()
    return cs.admin_create(
        db,
        {
            "brand_name": BRAND,
            "title": "테스트모드 콜라보",
            "collab_type": "ready",
            "recruit_start": (today - timedelta(days=1)).isoformat(),
            "recruit_end": (today + timedelta(days=3)).isoformat(),
            "start_date": (today + timedelta(days=10)).isoformat(),
            "end_date": (today + timedelta(days=20)).isoformat(),
            "items": [{"label": "샘플링", "note": "1인 1개"}],
            "target_stores": 2,
            "status": "published",
            **({"test_user_ids": [str(u.id) for u in test_users]} if test_users is not None else {}),
        },
    )


@pytest.fixture
def people(db: Session):
    """고른 회원 a · 고르지 않은 회원 b. a 의 매장엔 b 도 연결돼 있다(같은 매장의 다른 회원)."""
    a = _partner(db, "a", "010-9000-0001")
    b = _partner(db, "b", "010-9000-0002")
    shared = _store(db, a, b)
    b_only = _store(db, b)
    yield a, b, shared, b_only
    db.rollback()
    for c in db.query(Collab).filter(Collab.brand_name == BRAND).all():
        db.delete(c)
    db.commit()
    for s in db.query(PartnersStore).filter(PartnersStore.name.like(f"{STORE_PREFIX}%")).all():
        ps._delete_store(db, s)
    for u in (a, b):
        if db.get(User, u.id) is not None:
            db.delete(u)
    db.query(SignedDocument).filter(SignedDocument.member_id.in_([a.id, b.id])).delete(synchronize_session=False)
    db.commit()


def _ids(items: list[dict]) -> set[str]:
    return {i["id"] for i in items}


def test_only_chosen_member_sees_and_applies(db: Session, people):
    a, b, shared, b_only = people
    test = _collab(db, [a])
    normal = _collab(db, None)
    assert test["testUserIds"] == [str(a.id)] and normal["testUserIds"] is None
    assert [u["partnerCode"] for u in cs.admin_get(db, test["id"])["testUsers"]] == [a.partner_code]

    # 고른 회원은 보이고, 같은 매장의 다른 회원 · 다른 매장 회원은 안 보인다(보통 콜라보는 다 보인다).
    assert test["id"] in _ids(cs.list_for_store(db, a, str(shared.id))["items"])
    assert test["id"] not in _ids(cs.list_for_store(db, b, str(shared.id))["items"])
    assert test["id"] not in _ids(cs.list_for_store(db, b, str(b_only.id))["items"])
    assert test["id"] not in _ids(cs.list_recruiting(db, b)["items"])
    assert normal["id"] in _ids(cs.list_for_store(db, b, str(b_only.id))["items"])

    # 고르지 않은 회원은 주소를 알아도 신청 · 넘기기를 못 한다.
    with pytest.raises(HTTPException) as e:
        cs.apply(db, b, test["id"], str(b_only.id))
    assert e.value.status_code == 404
    with pytest.raises(HTTPException):
        cs.pass_collab(db, b, test["id"], str(b_only.id))
    cs.apply(db, a, test["id"], str(shared.id))

    # 어드민 매장 응답(기다림 · 무응답)에도 고르지 않은 회원의 매장엔 안 잡힌다.
    responses = cs._store_responses(db, [shared, b_only])
    assert test["id"] in {str(c.id) for c, _, _ in responses[shared.id]}
    assert test["id"] not in {str(c.id) for c, _, _ in responses[b_only.id]}


def test_notifications_only_to_chosen_member(db: Session, people):
    a, b, shared, _ = people
    test = _collab(db, [a])
    # 새 콜라보 소식 — 고른 회원만(보통 콜라보는 둘 다).
    emails = collab_open_mail.recipients(db, test["testUserIds"])
    assert a.email in emails and b.email not in emails
    assert {a.email, b.email} <= set(collab_open_mail.recipients(db))
    phones = collab_open_kakao.recipients(db, test["testUserIds"])
    assert "01090000001" in phones and "01090000002" not in phones
    assert collab_open_mail.recipients(db, []) == []

    # 같은 매장의 다른 회원(b)에게는 확정 요청 · 계약서 · 공지 · 취소 알림이 가지 않는다.
    cs.apply(db, a, test["id"], str(shared.id))
    p = db.query(CollabParticipant).filter(CollabParticipant.collab_id == uuid.UUID(test["id"])).one()
    assert {u.id for u in collab_confirm_mail._users(db, p)} == {a.id}  # 신청한 회원도 같이 들어가 겹칠 수 있다
    assert [u.id for u in collab_contract_mail._users(p)] == [a.id]
    p.status = "confirmed"
    db.commit()
    c = db.get(Collab, uuid.UUID(test["id"]))
    assert [u.id for u, _ in collab_cancel_mail.members(c)] == [a.id]
    cs.admin_add_notice(db, test["id"], {"title": "설치 안내", "body": "내일 설치해요"})
    db.refresh(c)
    assert [u.id for u, _ in collab_notice_mail.members(c.notices[0])] == [a.id]


def test_start_recruiting_codes(db: Session, people):
    a, b, _, _ = people
    assert collab_request_service._test_user_ids(db, [a.partner_code.lower(), a.partner_code]) == [str(a.id)]
    with pytest.raises(HTTPException):
        collab_request_service._test_user_ids(db, [])
    with pytest.raises(HTTPException):
        collab_request_service._test_user_ids(db, ["P-0000-ZZZZ-NONE"])
