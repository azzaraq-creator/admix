"""참여를 취소한 매장의 재신청 — 2026-11-30 사용자: 어드민에서 "취소"로 바꾼 매장에게 "콜라보 목록에 다시 콜라보가 뜨게
해줘. 그리고 재신청 가능하게!" 모집 기간 안이면 새 공고처럼 다시 보이고(참여 · 미참여), 다시 신청하면 새 신청 순서로.
실제 postgres — test_collab_flow 의 임시 회원 · 매장 · 콜라보 준비를 그대로 쓴다."""
from __future__ import annotations

from sqlalchemy.orm import Session

from src.models.partners_store import PartnersStore
from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def _ready(db: Session, partner: User) -> tuple[PartnersStore, str]:
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    return _store(db, partner), _collab(db)["id"]


def _mine(db: Session, partner: User, sid: str, cid: str) -> dict:
    return next(i for i in cs.list_for_store(db, partner, sid)["items"] if i["id"] == cid)


def test_cancelled_store_sees_collab_again_and_reapplies(db: Session, partner: User):
    store, cid = _ready(db, partner)
    sid = str(store.id)
    cs.apply(db, partner, cid, sid)
    pid = cs.admin_get(db, cid)["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.confirm(db, partner, cid, sid, "홍길동", 3)
    cs.admin_update_participant(db, pid, {"status": "cancelled"})

    # 모집 중이면 새 공고처럼 — 아직 답하지 않은 상태.
    assert _mine(db, partner, sid, cid)["standing"] == "none"

    view = cs.apply(db, partner, cid, sid)
    assert view["standing"] == "candidate"
    row = cs.admin_get(db, cid)["participants"][0]
    assert row["status"] == "applied"
    assert row["confirmNo"] is None and row["requestedAt"] is None and row["pickedAt"] is None
    # 이력(106)은 이어서 쌓인다.
    assert [g["kind"] for g in row["log"]] == ["applied", "requested", "confirmed", "cancelled", "applied"]


def test_cancelled_store_can_pass_instead(db: Session, partner: User):
    store, cid = _ready(db, partner)
    sid = str(store.id)
    cs.apply(db, partner, cid, sid)
    pid = cs.admin_get(db, cid)["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "cancelled"})

    view = cs.pass_collab(db, partner, cid, sid)
    assert view["standing"] == "passed"
    kinds = [g["kind"] for g in cs.admin_get(db, cid)["participants"][0]["log"]]
    assert kinds == ["applied", "cancelled", "passed"]


def test_admin_can_readd_cancelled_store(db: Session, partner: User):
    store, cid = _ready(db, partner)
    sid = str(store.id)
    cs.apply(db, partner, cid, sid)
    pid = cs.admin_get(db, cid)["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "cancelled"})
    detail = cs.admin_add_participant(db, cid, store.store_code)
    assert detail["participants"][0]["status"] == "applied"
