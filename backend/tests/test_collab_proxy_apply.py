"""관리자 대신 신청 · 신청 취소 — 협업 확정 매장을 콜라보에 대신 신청하고 신청을 취소한다.

협약 · 사업자 인증은 보지 않는다. 비공개 · 테스트 대상 아님 · 참여 중인 매장은 막고, 기간 겹침은 확인(force)받은 뒤에만.
매장 화면엔 "admix가 대신 …"(storeAct byAdmix), 같은 동작을 매장이 다시 하면 "이미 admix가 … 대신 …".
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabParticipant
from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401


def _part(db: Session, cid: str, sid: str) -> CollabParticipant | None:
    db.expire_all()
    return (
        db.query(CollabParticipant)
        .filter(CollabParticipant.collab_id == uuid.UUID(cid), CollabParticipant.store_id == uuid.UUID(sid))
        .first()
    )


def _row(db: Session, partner: User, sid: str, cid: str) -> dict | None:
    return next((i for i in cs.list_for_store(db, partner, sid)["items"] if i["id"] == cid), None)


def _ready(db: Session, partner: User) -> None:
    ps.ensure_partner_code(db, partner)
    db.refresh(partner)


def _409(fn, *args, **kw) -> str:
    with pytest.raises(HTTPException) as e:
        fn(*args, **kw)
    assert e.value.status_code == 409
    return e.value.detail


def test_proxy_apply_and_withdraw(db: Session, partner: User):  # noqa: F811
    """협약 · 인증 전 회원의 매장도 대신 신청 · 취소 — 매장 화면엔 admix가 대신 한 것으로 보인다."""
    _ready(db, partner)
    sid = str(_store(db, partner).id)
    cid = _collab(db)["id"]

    detail = cs.admin_apply(db, cid, [sid])
    row = next(p for p in detail["participants"] if p["storeId"] == sid)
    assert row["status"] == "applied"
    p = _part(db, cid, sid)
    assert (p.logs[-1].kind, p.logs[-1].actor) == ("added", "admix")
    act = _row(db, partner, sid, cid)["storeAct"]
    assert act["kind"] == "applied" and act["byAdmix"] is True and act["by"] is None

    # 매장이 같은 동작을 하면 admix가 먼저 했다고 알려 준다.
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    assert "admix가" in _409(cs.apply, db, partner, cid, sid) and "대신 참여했어요" in _409(cs.apply, db, partner, cid, sid)

    # 대신 신청 취소 — 매장이 취소한 것처럼 미참여.
    cs.admin_withdraw(db, str(p.id))
    p = _part(db, cid, sid)
    assert p.status == "passed" and (p.logs[-1].kind, p.logs[-1].actor) == ("withdrawn", "admix")
    row = _row(db, partner, sid, cid)
    assert row["standing"] == "passed" and row["storeAct"]["kind"] == "withdrawn" and row["storeAct"]["byAdmix"]
    with pytest.raises(HTTPException) as e:
        cs.withdraw(db, partner, cid, sid)
    assert "대신 참여를 취소했어요" in e.value.detail
    db.rollback()
    # 이미 미참여면 다시 취소할 수 없다.
    _409(cs.admin_withdraw, db, str(p.id))
    db.rollback()

    # 매장이 다시 신청하면 매장 동작으로 보인다.
    cs.apply(db, partner, cid, sid)
    act = _row(db, partner, sid, cid)["storeAct"]
    assert act["kind"] == "applied" and act["byAdmix"] is False

    # 확정 요청을 받은 매장도 신청 취소 — 광고주가 고른 것도 풀린다.
    p = _part(db, cid, sid)
    p.status, p.requested_at, p.picked_at = "requested", datetime.now(timezone.utc), datetime.now(timezone.utc)
    db.commit()
    cs.admin_withdraw(db, str(p.id))
    p = _part(db, cid, sid)
    assert p.status == "passed" and p.picked_at is None and p.requested_at is None

    # 미참여 · 취소 · 거절한 매장도 다시 대신 신청한다.
    for before in ("passed", "cancelled", "declined"):
        p = _part(db, cid, sid)
        p.status = before
        db.commit()
        cs.admin_apply(db, cid, [sid])
        assert _part(db, cid, sid).status == "applied"


def test_proxy_apply_blocks(db: Session, partner: User):  # noqa: F811
    """협업 확정 전 · 폐업 · 테스트 대상 아님 · 참여 중 · 모집 마감 · 공개 전은 막고, 하나라도 막히면 아무것도 넣지 않는다.
    비공개 매장은 매장이 스스로 신청하지 못해 관리자가 넣는다."""
    from src.models.collab_lead import CollabLead

    _ready(db, partner)
    ok = str(_store(db, partner).id)
    shut = _store(db, partner)
    shut.status = "hidden"
    lead = CollabLead(name=shut.name, status="폐업", store_id=shut.id)
    db.add(lead)
    db.commit()
    shut = str(shut.id)
    hidden = _store(db, partner)
    hidden.status = "hidden"
    db.commit()
    hidden = str(hidden.id)
    lone = _store(db)  # 연결 회원 없고 협업 확정도 안 한 매장
    cid = _collab(db)["id"]

    try:
        with pytest.raises(HTTPException) as e:
            cs.admin_add_participant(db, cid, lone.store_code)
        assert e.value.status_code == 400
        assert "협업 확정 전" in _409(cs.admin_apply, db, cid, [str(lone.id)])
        msg = _409(cs.admin_apply, db, cid, [ok, shut])
        assert "폐업" in msg and _part(db, cid, ok) is None
        cand = {i["id"]: i for i in cs.admin_apply_candidates(db, cid)["items"]}
        assert cand[shut]["state"] == "closed" and cand[hidden]["state"] == "ok" and cand[hidden]["hidden"] is True
    finally:
        db.rollback()
        db.delete(db.get(CollabLead, lead.id))
        db.commit()

    cs.admin_apply(db, cid, [ok, hidden])
    assert "참여 중" in _409(cs.admin_apply, db, cid, [ok])

    # 테스트 콜라보는 고른 회원의 매장만.
    test_cid = _collab(db, offset=40)["id"]
    c = db.get(Collab, uuid.UUID(test_cid))
    c.test_user_ids = [str(uuid.uuid4())]
    db.commit()
    assert "테스트 대상 아님" in _409(cs.admin_apply, db, test_cid, [ok])
    c.test_user_ids = [str(partner.id)]
    db.commit()
    cs.admin_apply(db, test_cid, [ok])

    # 모집을 마감했거나 공개 전 · 취소한 콜라보는 신청을 받지 않는다.
    closed = _collab(db, offset=80)["id"]
    cs.admin_update(db, closed, {"recruit_closed": True})
    assert "모집을 다시 연 뒤" in _409(cs.admin_apply, db, closed, [ok])
    c = db.get(Collab, uuid.UUID(closed))
    c.recruit_closed_at = None
    c.status = "draft"
    db.commit()
    assert "모집을 시작한 뒤" in _409(cs.admin_apply, db, closed, [ok])


def test_proxy_apply_overlap_needs_force(db: Session, partner: User):  # noqa: F811
    """기간이 겹치는 콜라보에 잡혀 있는 매장 — 확인받은 뒤에만 넣는다. 창 · 매장 상세엔 겹치는 콜라보가 보인다."""
    _ready(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    held = _collab(db)["id"]
    cs.admin_apply(db, held, [sid])
    cs.admin_update_participant(db, str(_part(db, held, sid).id), {"status": "confirmed"})
    cid = _collab(db)["id"]

    cand = next(i for i in cs.admin_apply_candidates(db, cid, store.name)["items"] if i["id"] == sid)
    assert cand["state"] == "overlap" and cand["overlap"]["id"] == held
    # 창의 "콜라보 참여" 칸 — 잡혀 있는 다른 콜라보(겹침 표시).
    assert [(e["id"], e["status"], e["overlap"]) for e in cand["engaged"]] == [(held, "confirmed", True)]
    rec = next(i for i in cs.admin_store_recruiting(db, sid)["items"] if i["collabId"] == cid)
    assert rec["state"] == "overlap" and rec["overlap"]["id"] == held

    assert "기간이 겹치는" in _409(cs.admin_apply, db, cid, [sid])
    assert _part(db, cid, sid) is None
    cs.admin_apply(db, cid, [sid], force=True)
    assert _part(db, cid, sid).status == "applied"


def test_candidates_and_store_recruiting(db: Session, partner: User):  # noqa: F811
    """대신 신청 창 · 매장 상세 모집 중인 콜라보 — 신청하면 참여 중 · 신청 취소할 수 있다로 바뀐다."""
    _ready(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    cid = _collab(db)["id"]

    items = cs.admin_apply_candidates(db, cid, store.store_code)["items"]
    assert [i["id"] for i in items] == [sid] and items[0]["state"] == "ok" and items[0]["participantId"] is None
    assert items[0]["linked"] is True and items[0]["engaged"] == [] and isinstance(items[0]["scope"], dict)
    rec = cs.admin_store_recruiting(db, sid)
    assert rec["partnered"] is True
    row = next(i for i in rec["items"] if i["collabId"] == cid)
    assert row["state"] == "ok" and row["withdrawable"] is False

    cs.admin_apply(db, cid, [sid])
    item = cs.admin_apply_candidates(db, cid, store.name)["items"][0]
    assert item["state"] == "joined" and item["status"] == "applied" and item["participantId"]
    row = next(i for i in cs.admin_store_recruiting(db, sid)["items"] if i["collabId"] == cid)
    assert row["state"] == "joined" and row["withdrawable"] is True

    # 테스트 대상이 아닌 테스트 콜라보 · 모집을 마감한 콜라보는 매장 상세에 없다.
    other = _collab(db, offset=40)["id"]
    c = db.get(Collab, uuid.UUID(other))
    c.test_user_ids = [str(uuid.uuid4())]
    db.commit()
    cs.admin_update(db, cid, {"recruit_closed": True})
    ids = {i["collabId"] for i in cs.admin_store_recruiting(db, sid)["items"]}
    assert cid not in ids and other not in ids
