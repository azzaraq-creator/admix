"""미참여 취소(11-30) — "미참여"로 답한 매장이 모집 기간 안에 취소하면 아직 답하지 않은 상태(none)로 돌아간다.
실제 postgres — test_collab_flow 의 임시 회원 · 매장 · 콜라보 준비를 그대로 쓴다."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def _ready(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    return str(_store(db, partner).id), _collab(db)


def test_unpass_returns_to_unanswered(db: Session, partner: User):
    sid, c = _ready(db, partner)
    # 답하지 않았으면 취소할 게 없다.
    with pytest.raises(HTTPException):
        cs.unpass(db, partner, c["id"], sid)
    assert cs.pass_collab(db, partner, c["id"], sid)["standing"] == "passed"
    assert cs.unpass(db, partner, c["id"], sid)["standing"] == "none"
    assert cs.admin_get(db, c["id"])["participants"] == []
    # 다시 참여 · 미참여를 고를 수 있다.
    assert cs.apply(db, partner, c["id"], sid)["standing"] == "candidate"


def test_unpass_after_withdraw_and_not_for_applied(db: Session, partner: User):
    sid, c = _ready(db, partner)
    cs.apply(db, partner, c["id"], sid)
    # 신청한 상태는 미참여 취소 대상이 아니다.
    with pytest.raises(HTTPException):
        cs.unpass(db, partner, c["id"], sid)
    cs.withdraw(db, partner, c["id"], sid)  # 신청 취소 → 미참여
    assert cs.unpass(db, partner, c["id"], sid)["standing"] == "none"


def test_unpass_keeps_history_after_admin_cancel(db: Session, partner: User):
    """어드민이 취소한 매장이 다시 뜬 공고에 미참여 → 미참여 취소하면 줄 · 이력은 남기고 취소로 되돌린다(이력 106)."""
    sid, c = _ready(db, partner)
    cs.apply(db, partner, c["id"], sid)
    pid = cs.admin_get(db, c["id"])["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "cancelled"})
    # 모집 중이라 매장에겐 새 공고처럼 보인다.
    assert cs._store_view(db, partner, ps.own_store(db, partner, sid), cs._get_collab(db, c["id"]))["standing"] == "none"
    assert cs.pass_collab(db, partner, c["id"], sid)["standing"] == "passed"
    assert cs.unpass(db, partner, c["id"], sid)["standing"] == "none"
    p = cs._get_participant(db, pid)
    assert p.status == "cancelled"
    kinds = [lg.kind for lg in p.logs]
    assert kinds[-1] == "cancelled" and kinds.count("cancelled") == 2 and "passed" in kinds
    # 다시 신청할 수 있다.
    assert cs.apply(db, partner, c["id"], sid)["standing"] == "candidate"
