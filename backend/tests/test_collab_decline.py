"""최종 확정 요청 거절(105) — 확정 요청을 받은 매장이 거절하면 미참여(declined)로 닫고 사유(선택) · declined_by='store'.
실제 postgres — test_collab_flow 의 임시 회원 · 매장 · 콜라보 준비를 그대로 쓴다."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def _requested(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    sid = str(_store(db, partner).id)
    c = _collab(db)
    cs.apply(db, partner, c["id"], sid)
    pid = cs.admin_get(db, c["id"])["participants"][0]["id"]
    return sid, c, pid


def test_store_declines_request_with_reason(db: Session, partner: User):
    sid, c, pid = _requested(db, partner)
    # 확정 요청 전(신청만)에는 거절할 수 없다.
    with pytest.raises(HTTPException):
        cs.decline_request(db, partner, c["id"], sid, None)
    cs.admin_update_participant(db, pid, {"status": "requested"})

    view = cs.decline_request(db, partner, c["id"], sid, "  그 주에 매장 공사가 있어요  ")
    assert view["standing"] == "declined"
    assert view["declinedByStore"] is True and view["declineReason"] == "그 주에 매장 공사가 있어요"
    row = cs.admin_get(db, c["id"])["participants"][0]
    assert row["status"] == "declined" and row["declinedByStore"] is True
    assert row["declineReason"] == "그 주에 매장 공사가 있어요"
    # 두 번은 안 된다.
    with pytest.raises(HTTPException):
        cs.decline_request(db, partner, c["id"], sid, None)

    # 어드민이 다시 확정 요청으로 되돌리면 거절 기록은 지운다.
    cs.admin_update_participant(db, pid, {"status": "requested"})
    row = cs.admin_get(db, c["id"])["participants"][0]
    assert row["declinedByStore"] is False and row["declineReason"] is None


def test_store_declines_without_reason(db: Session, partner: User):
    sid, c, pid = _requested(db, partner)
    cs.admin_update_participant(db, pid, {"status": "requested"})
    view = cs.decline_request(db, partner, c["id"], sid, "   ")
    assert view["standing"] == "declined" and view["declinedByStore"] is True
    assert view.get("declineReason") is None
    # 어드민 "미참여"는 매장 거절이 아니다.
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.admin_update_participant(db, pid, {"status": "declined"})
    row = cs.admin_get(db, c["id"])["participants"][0]
    assert row["status"] == "declined" and row["declinedByStore"] is False


def test_admin_confirm_doc(db: Session, partner: User):
    """어드민 확정서 보기(11-30) — 확정 전엔 없고, 확정하면 매장 화면과 같은 내용 + 매장 이름."""
    sid, c, pid = _requested(db, partner)
    with pytest.raises(HTTPException):
        cs.admin_confirm_doc(db, pid)
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.confirm(db, partner, c["id"], sid, "홍길동", 3)
    doc = cs.admin_confirm_doc(db, pid)
    assert doc["confirmNo"] and doc["confirmer"] == "홍길동" and doc["standing"] == "confirmed"
    assert doc["storeName"] and doc["checks"]
