"""매장 변동(117) — 진행 확정 뒤 확정 매장이 빠지면 사유를 남기고, admix가 대체 매장을 제안한다.

1. 진행 확정 전에는 남길 수 없다(그 전엔 상태를 바꾼다). 확정 매장만, 사유는 꼭.
2. 빠진 매장은 취소, 이력에 "매장 변동 · 사유". 제안만으로는 대체 매장 참여 줄이 생기지 않는다.
3. 광고주가 거절하면 다시 제안, 수락하면 그 매장에 확정 요청(광고주는 거절 · 수락을 되돌릴 수 있다 — 수락은 매장 확정 전까지) — 콜라보 확정 기한이 지나도 매장별 기한(3일)까지 확정할 수 있다.
4. 매장이 확정하면 대체 완료 · 매장 계약서 줄. 확정 요청을 보낸 뒤엔 다시 제안할 수 없다.
5. 매장이 거절하면 확정 안 됨 → 다시 제안.
6. 광고주 의뢰 응답 changes 에 빠진 매장 · 사유 · 제안 · 진행 상태.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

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


def _part(db: Session, cid: str, store) -> dict | None:
    db.expire_all()
    return next((p for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == str(store.id)), None)


def _change(db: Session, cid: str, store) -> dict:
    db.expire_all()
    return next(x for x in cs.admin_get(db, cid)["storeChanges"] if x["store"]["storeId"] == str(store.id))


def _todo(db: Session, cid: str) -> int:
    """admix가 대체 매장을 다시 제안할 수 — 콜라보 진행 메뉴 숫자에 들어간다."""
    db.expire_all()
    n = ccs.admin_get(db, cid)["storeChangeTodo"]
    row = next(v for v in ccs.admin_list(db)["items"] if v["collabId"] == cid)
    assert row["storeChangeTodo"] == n
    return n


def _mine(db: Session, advertiser, rid: str) -> dict:
    db.expire_all()
    return next(r for r in rs.list_mine(db, advertiser) if r["id"] == rid)


def test_store_change_flow(db: Session, made, stores):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    owner = _user(db, "partner")
    ps.ensure_partner_code(db, owner)
    ps.admin_biz_action(db, str(owner.id), "verify")
    db.commit()
    db.refresh(owner)
    a, b, sub1, sub2, sub3 = (_store(db, owner) for _ in range(5))
    loner = _store(db)
    stores.extend([a, b, sub1, sub2, sub3, loner])
    try:
        now = datetime.now(timezone.utc)
        db.add_all(
            [
                CollabParticipant(collab_id=cid, store_id=a.id, status="confirmed", applied_at=now, confirmed_at=now),
                CollabParticipant(collab_id=cid, store_id=b.id, status="confirmed", applied_at=now, confirmed_at=now),
            ]
        )
        db.commit()
        pid_a = _part(db, cid, a)["id"]

        # 1. 진행 확정 전 — 막는다.
        with pytest.raises(HTTPException) as e:
            cs.admin_drop_participant(db, pid_a, "공사", None, "관리자")
        assert e.value.status_code == 409
        db.rollback()

        ccs.admin_proceed(db, cid)
        db.expire_all()

        for reason, code in (("   ", None), ("공사", loner.store_code), ("공사", a.store_code)):
            with pytest.raises(HTTPException):
                cs.admin_drop_participant(db, pid_a, reason, code, "관리자")
            db.rollback()
        assert _part(db, cid, a)["status"] == "confirmed"

        # 2. 빼면서 제안 — 빠진 매장은 취소, 제안 매장은 아직 참여 줄이 없다.
        cs.admin_drop_participant(db, pid_a, "공사 — 내부 공사가 앞당겨졌어요", sub1.store_code, "관리자")
        assert _part(db, cid, a)["status"] == "cancelled"
        assert _part(db, cid, sub1) is None
        log = _part(db, cid, a)["log"]
        assert any(g["kind"] == "cancelled" and "매장 변동" in (g["detail"] or "") for g in log)
        ch = _change(db, cid, a)
        assert ch["state"] == "proposed" and ch["proposal"]["store"]["storeId"] == str(sub1.id)
        assert ch["reason"] == "공사 — 내부 공사가 앞당겨졌어요" and ch["createdBy"] == "관리자"

        # 3. 광고주 거절 → 다시 제안 → 수락하면 확정 요청(매장별 기한).
        with pytest.raises(HTTPException):
            rs.undo_change_answer(db, advertiser, rid, ch["id"])
        db.rollback()
        assert _todo(db, cid) == 0
        rs.answer_change(db, advertiser, rid, ch["id"], False)
        assert _change(db, cid, a)["state"] == "rejected"
        assert _todo(db, cid) == 1
        # 광고주는 거절을 되돌릴 수 있다 — 같은 제안이 다시 답 기다림.
        rs.undo_change_answer(db, advertiser, rid, ch["id"])
        back = _change(db, cid, a)
        assert back["state"] == "proposed" and back["proposal"]["answer"] is None
        assert back["proposal"]["store"]["storeId"] == str(sub1.id)
        rs.answer_change(db, advertiser, rid, ch["id"], False)
        assert _change(db, cid, a)["state"] == "rejected"
        with pytest.raises(HTTPException):
            rs.answer_change(db, advertiser, rid, ch["id"], True)
        db.rollback()
        cs.admin_propose_replacement(db, ch["id"], sub1.store_code, "관리자")
        assert _change(db, cid, a)["state"] == "proposed"
        assert _todo(db, cid) == 0
        rs.answer_change(db, advertiser, rid, ch["id"], True)
        assert _part(db, cid, sub1)["status"] == "requested"
        assert _change(db, cid, a)["state"] == "requested"
        # 수락도 매장 확정 전이면 되돌린다 — 확정 요청을 거두고(이 수락으로 넣은 줄은 취소) 다시 답 기다림.
        rs.undo_change_answer(db, advertiser, rid, ch["id"])
        assert _part(db, cid, sub1)["status"] == "cancelled"
        db.expire_all()
        collab = db.get(Collab, cid)
        withdrawn = next(x for x in collab.participants if x.store_id == sub1.id)
        out = cs.serialize_for_store(collab, withdrawn)
        assert out["standing"] == "cancelled" and out["cancelKind"] == "request" and "collabCancelledAt" not in out
        assert out["cancelledAt"] and "cancelReason" not in out
        dropped = next(x for x in collab.participants if x.store_id == a.id)
        out = cs.serialize_for_store(collab, dropped)
        assert out["cancelKind"] == "store" and out["cancelledAt"]
        assert out["cancelReason"] == "공사 — 내부 공사가 앞당겨졌어요"
        back = _change(db, cid, a)
        assert back["state"] == "proposed" and back["replacement"] is None
        rs.answer_change(db, advertiser, rid, ch["id"], True)
        assert _part(db, cid, sub1)["status"] == "requested"
        assert _change(db, cid, a)["state"] == "requested"

        # 콜라보 확정 기한이 지나도 매장별 기한 안이면 닫히지 않고 확정할 수 있다.
        collab = db.get(Collab, cid)
        collab.confirm_due = datetime.now(timezone.utc) - timedelta(days=1)
        db.commit()
        ccs.admin_get(db, cid)
        assert _part(db, cid, sub1)["status"] == "requested"
        due = _change(db, cid, a)["replacement"]["confirmDue"]
        assert datetime.fromisoformat(due) > datetime.now(timezone.utc) + timedelta(days=2)
        with pytest.raises(HTTPException):
            cs.admin_propose_replacement(db, ch["id"], sub2.store_code, "관리자")
        db.rollback()

        # 4. 매장 확정 → 대체 완료 · 매장 계약서 줄.
        cs.confirm(db, owner, cid, str(sub1.id), "점주", None)
        assert _change(db, cid, a)["state"] == "replaced"
        assert any(r["storeId"] == str(sub1.id) and r["active"] for r in ccs.admin_get(db, cid)["stores"])
        with pytest.raises(HTTPException):
            rs.undo_change_answer(db, advertiser, rid, ch["id"])
        db.rollback()

        # 5. 제안 없이 빼고 → 나중에 제안 → 수락 → 매장 거절이면 확정 안 됨 → 다시 제안.
        cs.admin_drop_participant(db, _part(db, cid, b)["id"], "인력", None, "관리자")
        later = _change(db, cid, b)
        assert later["state"] == "none" and later["proposal"] is None
        cs.admin_propose_replacement(db, later["id"], sub2.store_code, "관리자")
        rs.answer_change(db, advertiser, rid, later["id"], True)
        cs.decline_request(db, owner, cid, str(sub2.id), "사정이 생겼어요")
        assert _change(db, cid, b)["state"] == "failed"
        assert _todo(db, cid) == 1
        # 원래 신청 매장(미선정)을 제안 → 수락 → 되돌리면 신청으로 돌아간다.
        db.add(
            CollabParticipant(collab_id=cid, store_id=sub3.id, status="applied", applied_at=now - timedelta(days=3))
        )
        db.commit()
        cs.admin_propose_replacement(db, later["id"], sub3.store_code, "관리자")
        assert _change(db, cid, b)["state"] == "proposed"
        assert _todo(db, cid) == 0
        rs.answer_change(db, advertiser, rid, later["id"], True)
        assert _part(db, cid, sub3)["status"] == "requested"
        rs.undo_change_answer(db, advertiser, rid, later["id"])
        assert _part(db, cid, sub3)["status"] == "applied"
        assert _change(db, cid, b)["state"] == "proposed"

        # 6. 광고주 응답 — 남긴 순.
        mine = _mine(db, advertiser, rid)
        assert [(x["store"]["id"], x["state"]) for x in mine["changes"]] == [
            (str(a.id), "replaced"),
            (str(b.id), "proposed"),
        ]
        assert mine["changes"][0]["proposed"]["id"] == str(sub1.id)
        assert mine["changes"][1]["proposed"]["id"] == str(sub3.id)
        assert mine["changes"][0]["reason"] == "공사 — 내부 공사가 앞당겨졌어요"

        # 철수 방문 일시 — 확정 매장 응답에 실린다(광고주 진행 흐름 완료 날짜).
        visit = datetime(2030, 1, 5, 1, 0, tzinfo=timezone.utc)
        db.query(CollabParticipant).filter(
            CollabParticipant.collab_id == cid, CollabParticipant.store_id == sub1.id
        ).update({"removal_visit_at": visit})
        db.commit()
        got = {x["storeId"]: x["removalVisitAt"] for x in _mine(db, advertiser, rid)["entries"]}
        assert datetime.fromisoformat(got[str(sub1.id)]) == visit
        assert got[str(a.id)] is None
    finally:
        db.rollback()
        db.delete(owner)
        db.commit()
