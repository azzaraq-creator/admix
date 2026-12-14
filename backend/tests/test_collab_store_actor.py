"""매장 동작을 한 회원(126) — 매장 하나에 회원이 여럿일 때 한 회원이 한 동작을 다른 회원도 "누가 · 언제"로 본다.
실제 postgres — 임시 회원 · 매장 · 콜라보만 만들고 끝나면 지운다."""
from __future__ import annotations

import secrets
import uuid
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.database import SessionLocal
from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract
from src.models.partners_store import PartnersStore
from src.models.signed_document import SignedDocument
from src.models.user import PARTNER_AGREEMENT_VERSION, User
from src.services import collab_contract_service as cc
from src.services import collab_service as cs
from src.services import partners_service as ps

_SIGNATURE = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)
BRAND = "누가했나브랜드"
STORE_PREFIX = "누가했나매장-"


@pytest.fixture
def db() -> Session:
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()


def _partner(db: Session, tag: str) -> User:
    u = User(
        login_id=f"collab-actor-{tag}-{uuid.uuid4().hex[:8]}@test.local",
        email=f"collab-actor-{tag}-{uuid.uuid4().hex[:8]}@test.local",
        password="x",
        name=f"회원{tag}",
        member_category="partner",
    )
    db.add(u)
    db.commit()
    ps.ensure_partner_code(db, u)
    ps.admin_biz_action(db, str(u.id), "verify")
    db.refresh(u)
    ps.agree(db, u, PARTNER_AGREEMENT_VERSION, "홍길동", "representative", _SIGNATURE, ip="10.0.0.1")
    db.refresh(u)
    return u


@pytest.fixture
def shared(db: Session):
    """한 매장에 연결된 두 회원 a · b 와 모집 중인 콜라보."""
    a, b = _partner(db, "가"), _partner(db, "나")
    out = ps.admin_create(
        db,
        {
            "name": f"{STORE_PREFIX}{uuid.uuid4().hex[:6]}",
            "address": "서울 성동구 성수동1가 1",
            "latitude": 37.54,
            "longitude": 127.05,
            "images": [{"url": "/uploads/cafe/a.jpg", "kind": "exterior"}],
            "member_codes": [a.partner_code, b.partner_code],
        },
    )
    store = db.get(PartnersStore, uuid.UUID(out["id"]))
    today = cs.today_kst()
    c = cs.admin_create(
        db,
        {
            "brand_name": BRAND,
            "title": "누가했나 콜라보",
            "collab_type": "ready",
            "recruit_start": (today - timedelta(days=1)).isoformat(),
            "recruit_end": (today + timedelta(days=3)).isoformat(),
            "start_date": (today + timedelta(days=10)).isoformat(),
            "end_date": (today + timedelta(days=20)).isoformat(),
            "items": [{"label": "샘플링", "note": "1인 1개"}],
            "target_stores": 2,
            "status": "published",
        },
    )
    yield a, b, store, c
    db.rollback()
    for x in db.query(Collab).filter(Collab.brand_name == BRAND).all():
        db.delete(x)
    db.commit()
    for s in db.query(PartnersStore).filter(PartnersStore.name.like(f"{STORE_PREFIX}%")).all():
        ps._delete_store(db, s)
    for u in (a, b):
        if db.get(User, u.id) is not None:
            db.delete(u)
    db.query(SignedDocument).filter(SignedDocument.member_id.in_([a.id, b.id])).delete(synchronize_session=False)
    db.commit()


def _view(db: Session, user: User, store: PartnersStore, cid: str) -> dict:
    return next(i for i in cs.list_for_store(db, user, str(store.id))["items"] if i["id"] == cid)


def _participant(db: Session, store: PartnersStore, cid: str) -> CollabParticipant:
    return (
        db.query(CollabParticipant)
        .filter(CollabParticipant.store_id == store.id, CollabParticipant.collab_id == uuid.UUID(cid))
        .one()
    )


def test_apply_shows_who_and_blocks_second_member(db: Session, shared):
    a, b, store, c = shared
    cs.apply(db, a, c["id"], str(store.id))
    seen = _view(db, b, store, c["id"])
    assert seen["standing"] != "none"
    assert seen["storeAct"]["kind"] == "applied" and seen["storeAct"]["by"] == a.name and seen["storeAct"]["at"]
    with pytest.raises(HTTPException) as e:
        cs.apply(db, b, c["id"], str(store.id))
    assert e.value.status_code == 409
    assert e.value.detail.startswith(f"이미 {a.name}님이 ") and e.value.detail.endswith("에 참여했어요.")

    # b 가 참여를 취소하면 a 화면에 b 가 보인다.
    cs.withdraw(db, b, c["id"], str(store.id))
    seen = _view(db, a, store, c["id"])
    assert seen["storeAct"]["kind"] == "withdrawn" and seen["storeAct"]["by"] == b.name
    with pytest.raises(HTTPException) as e:
        cs.withdraw(db, a, c["id"], str(store.id))
    assert e.value.detail.endswith("에 참여를 취소했어요.") and b.name in e.value.detail

    # 관리자 참여 이력에도 매장 회원 이름.
    p = _participant(db, store, c["id"])
    log = next(x for x in cs.admin_get(db, c["id"])["participants"] if x["id"] == str(p.id))["log"]
    assert [(g["kind"], g["by"]) for g in log] == [("applied", a.name), ("withdrawn", b.name)]


def test_confirm_and_decline_by_other_member(db: Session, shared):
    a, b, store, c = shared
    cs.apply(db, a, c["id"], str(store.id))
    p = _participant(db, store, c["id"])
    cs.admin_update_participant(db, str(p.id), {"status": "requested"})
    cs.confirm(db, b, c["id"], str(store.id), b.name, 1)
    seen = _view(db, a, store, c["id"])
    assert seen["storeAct"]["kind"] == "confirmed" and seen["storeAct"]["by"] == b.name
    for act in (cs.confirm, cs.decline_request):
        with pytest.raises(HTTPException) as e:
            if act is cs.confirm:
                act(db, a, c["id"], str(store.id), a.name, 1)
            else:
                act(db, a, c["id"], str(store.id), None)
        assert e.value.status_code == 409 and e.value.detail.startswith(f"이미 {b.name}님이 ")
        assert e.value.detail.endswith("에 확정했어요.")


def test_notice_photo_restock_contract_show_member(db: Session, shared):
    a, b, store, c = shared
    cs.apply(db, a, c["id"], str(store.id))
    p = _participant(db, store, c["id"])
    cs.admin_update_participant(db, str(p.id), {"status": "requested"})
    cs.confirm(db, a, c["id"], str(store.id), a.name, 1)

    nid = cs.admin_add_notice(db, c["id"], {"title": "설치 안내", "body": "내일 설치해요."})["notices"][0]["id"]
    cs.read_notice(db, b, c["id"], str(store.id), nid)
    cs.restock(db, b, c["id"], str(store.id))
    db.refresh(p)
    cs._save_photo(db, p, "check1", "/uploads/collab/x.jpg", "cafe", a)
    db.commit()

    seen = _view(db, a, store, c["id"])
    assert seen["noticeReads"][nid]["by"] == b.name and seen["noticeReads"][nid]["at"]
    assert seen["restockBy"] == b.name and seen["restockAt"]
    assert [ph["byName"] for ph in seen["photos"]] == [a.name]

    row = CollabContract(collab_id=p.collab_id, party="store", participant_id=p.id, token=secrets.token_hex(16))
    db.add(row)
    db.commit()
    cc.public_sign(db, b, row.token, "홍길동", _SIGNATURE)
    assert cc.store_brief(db, db.get(Collab, p.collab_id), p)["signedBy"] == b.name
    with pytest.raises(HTTPException) as e:
        cc.public_sign(db, a, row.token, "홍길동", _SIGNATURE)
    assert e.value.status_code == 409 and e.value.detail.startswith(f"이미 {b.name}님이 ")
