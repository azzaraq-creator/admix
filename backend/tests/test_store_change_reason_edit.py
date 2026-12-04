"""진행 불가 사유 고치기 — 매장 변동 사유와 참여 이력의 그 줄("매장 변동 · 사유")을 같이 고친다.

1. 진행 불가 처리 줄에만 changeId가 붙는다.
2. 고치면 매장 변동 사유 · 이력 줄 · 광고주 의뢰 응답이 모두 새 사유. 빈 사유는 400.
3. 취소한 콜라보는 고치지 못한다(409).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabParticipant
from src.services import collab_contract_service as ccs
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user, db  # noqa: F401


def _part(db: Session, cid: str, store) -> dict:
    db.expire_all()
    return next(p for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == str(store.id))


def test_edit_store_change_reason(db: Session, made, stores):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    owner = _user(db, "partner")
    ps.ensure_partner_code(db, owner)
    ps.admin_biz_action(db, str(owner.id), "verify")
    db.commit()
    db.refresh(owner)
    a, b = (_store(db, owner) for _ in range(2))
    stores.extend([a, b])
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            CollabParticipant(collab_id=cid, store_id=s.id, status="confirmed", applied_at=now, confirmed_at=now)
            for s in (a, b)
        ]
    )
    db.commit()
    ccs.admin_proceed(db, cid)
    cs.admin_drop_participant(db, _part(db, cid, a)["id"], "공사", None, "관리자")

    # 1. 진행 불가 처리 줄에만 changeId.
    change_id = cs.admin_get(db, cid)["storeChanges"][0]["id"]
    log = _part(db, cid, a)["log"]
    marked = [g for g in log if g["changeId"]]
    assert [(g["detail"], g["changeId"]) for g in marked] == [("매장 변동 · 공사", change_id)]
    assert all(g["changeId"] is None for g in _part(db, cid, b)["log"])

    # 2. 고치면 사유 · 이력 줄 · 광고주 응답이 같이.
    cs.admin_edit_store_change(db, change_id, "  내부 공사로 문을 닫아요  ")
    db.expire_all()
    assert cs.admin_get(db, cid)["storeChanges"][0]["reason"] == "내부 공사로 문을 닫아요"
    assert [g["detail"] for g in _part(db, cid, a)["log"] if g["changeId"]] == ["매장 변동 · 내부 공사로 문을 닫아요"]
    mine = next(r for r in rs.list_mine(db, advertiser) if r["id"] == rid)
    assert "내부 공사로 문을 닫아요" in repr(mine)
    with pytest.raises(HTTPException) as e:
        cs.admin_edit_store_change(db, change_id, "   ")
    assert e.value.status_code == 400
    db.rollback()

    # 3. 취소한 콜라보는 고치지 못한다.
    db.get(Collab, uuid.UUID(cid)).status = "cancelled"
    db.commit()
    with pytest.raises(HTTPException) as e:
        cs.admin_edit_store_change(db, change_id, "다른 사유")
    assert e.value.status_code == 409
    db.rollback()
