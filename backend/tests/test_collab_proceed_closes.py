"""진행 확정 = 모집 마감.

모집 기간이 남아 있어도 진행을 확정하면 —
1. 답하지 않은 매장에는 안 보이고 신청 · 미참여 답 · 신청 취소 · 미참여 취소를 막는다.
2. 신청만 하고 뽑히지 않은 매장은 recruitClosed(화면은 미선정).
3. 답하지 않은 매장은 어드민 응답 수에서 무응답.
4. 광고주 · 어드민도 매장을 더 고르거나 확정할 수 없다(참여 취소 · 미참여는 된다).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_contract_service as ccs
from src.services import collab_request_service as crs
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401


def _pid(db: Session, cid: str, sid: str) -> str:
    return next(p["id"] for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == sid)


def _row(db: Session, partner: User, sid: str, cid: str) -> dict | None:
    return next((i for i in cs.list_for_store(db, partner, sid)["items"] if i["id"] == cid), None)


def test_proceed_closes_recruiting(db: Session, partner: User):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    win, applied, passed, quiet = (_store(db, partner) for _ in range(4))
    # 한 달 전부터 답할 수 있던 매장으로(무응답 집계에 들어가게).
    month_ago = datetime.now(timezone.utc) - timedelta(days=30)
    partner.partner_agreed_at = month_ago
    for s in (win, applied, passed, quiet):
        s.created_at = month_ago
    db.commit()
    quiet_code = quiet.store_code
    win, applied, passed, quiet = (str(s.id) for s in (win, applied, passed, quiet))

    c = _collab(db, target=2)
    cid = c["id"]
    cs.apply(db, partner, cid, win)
    cs.apply(db, partner, cid, applied)
    cs.pass_collab(db, partner, cid, passed)
    cs.admin_update_participant(db, _pid(db, cid, win), {"status": "confirmed"})

    # 진행 확정 전 — 모집 중이라 답하지 않은 매장에도 보이고, 답 기다림으로 센다.
    assert _row(db, partner, quiet, cid)["standing"] == "none"
    assert _row(db, partner, quiet, cid)["recruitClosed"] is False
    by = {i["collabId"]: i for i in cs.admin_store_collabs(db, quiet)["items"]}
    assert by[cid]["response"] == "waiting"

    ccs.admin_proceed(db, cid)
    db.expire_all()

    # 1. 답하지 않은 매장 — 목록에서 빠지고 신청 · 미참여 답을 막는다. 협약 전 목록(list_recruiting)에서도 빠진다.
    assert _row(db, partner, quiet, cid) is None
    assert all(i["id"] != cid for i in cs.list_recruiting(db, partner)["items"])
    with pytest.raises(HTTPException):
        cs.apply(db, partner, cid, quiet)
    with pytest.raises(HTTPException):
        cs.pass_collab(db, partner, cid, quiet)
    db.rollback()

    # 2. 신청만 한 매장 · 미참여로 답한 매장 · 확정 매장은 보이되 모집 마감 — 신청 취소 · 미참여 취소는 못 한다.
    assert _row(db, partner, applied, cid)["recruitClosed"] is True
    assert _row(db, partner, applied, cid)["standing"] == "candidate"
    assert _row(db, partner, passed, cid)["recruitClosed"] is True
    win_row = _row(db, partner, win, cid)
    assert win_row["standing"] == "confirmed" and win_row["recruitClosed"] is True
    with pytest.raises(HTTPException):
        cs.withdraw(db, partner, cid, applied)
    with pytest.raises(HTTPException):
        cs.unpass(db, partner, cid, passed)
    db.rollback()

    # 3. 답하지 않은 매장은 무응답 · 목록 응답 수에도 그대로.
    by = {i["collabId"]: i for i in cs.admin_store_collabs(db, quiet)["items"]}
    assert by[cid]["response"] == "silent"

    # 4. 어드민도 매장을 더 넣거나 확정 요청 · 확정하지 못한다. 미참여 · 참여 취소는 된다.
    with pytest.raises(HTTPException) as e:
        cs.admin_add_participant(db, cid, quiet_code)
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        cs.admin_update_participant(db, _pid(db, cid, applied), {"status": "requested"})
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        cs.admin_bulk_status(db, cid, [_pid(db, cid, applied)], "confirmed")
    assert e.value.status_code == 409
    db.rollback()
    out = cs.admin_update_participant(db, _pid(db, cid, applied), {"status": "declined"})
    assert next(p for p in out["participants"] if p["storeId"] == applied)["status"] == "declined"


def test_admin_reopen_and_extend(db: Session, partner: User):  # noqa: F811
    """어드민 모집 관리 — 진행 확정으로 마감한 모집을 다시 열고, 기간이 끝났으면 늘려야 열린다. 진행 확정 없이 마감만 할 수도 있다."""
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    win, quiet = _store(db, partner), _store(db, partner)
    win, quiet = str(win.id), str(quiet.id)
    c = _collab(db, target=2)
    cid = c["id"]
    cs.apply(db, partner, cid, win)
    cs.admin_update_participant(db, _pid(db, cid, win), {"status": "confirmed"})
    ccs.admin_proceed(db, cid)
    db.expire_all()
    detail = cs.admin_get(db, cid)
    assert detail["recruitClosedAt"] and detail["phase"] == "preparing"
    assert _row(db, partner, quiet, cid) is None

    # 다시 열기 — 진행 확정이 되돌아가고(계약 · 입금은 진행 전), 새 매장에게 다시 보이고 신청 · 어드민 매장 추가가 된다.
    out = cs.admin_update(db, cid, {"recruit_closed": False})
    assert out["recruitClosedAt"] is None and out["phase"] == "recruiting"
    deal = ccs.admin_get(db, cid)
    assert deal["brand"] is None and deal["proceededAt"] is None and deal["stage"] == "matching"
    assert deal["stores"] == []
    assert _row(db, partner, quiet, cid)["standing"] == "none"
    cs.apply(db, partner, cid, quiet)
    assert _row(db, partner, quiet, cid)["standing"] == "candidate"

    # 진행 확정 없이도 어드민이 마감할 수 있다 — 신청만 한 매장은 미선정(recruitClosed).
    out = cs.admin_update(db, cid, {"recruit_closed": True})
    assert out["recruitClosedAt"] and out["phase"] == "selecting"  # 진행 확정 전이라 준비가 아니다
    assert _row(db, partner, quiet, cid)["recruitClosed"] is True

    # 모집 기간이 끝났으면 다시 열 수 없다 — 모집 마감일을 늘리며 열면 된다.
    today = cs.today_kst()
    db.query(cs.Collab).filter(cs.Collab.id == uuid.UUID(cid)).update(
        {cs.Collab.recruit_start: today - timedelta(days=5), cs.Collab.recruit_end: today - timedelta(days=1), cs.Collab.confirm_due: None}
    )
    db.commit()
    with pytest.raises(HTTPException) as e:
        cs.admin_update(db, cid, {"recruit_closed": False})
    assert e.value.status_code == 400
    db.rollback()
    out = cs.admin_update(db, cid, {"recruit_end": (today + timedelta(days=2)).isoformat(), "recruit_closed": False})
    assert out["recruitClosedAt"] is None and out["recruitEnd"] == (today + timedelta(days=2)).isoformat()

    # 매장 확정 기한은 모집 마감일보다 빠를 수 없다.
    with pytest.raises(HTTPException) as e:
        cs.admin_update(db, cid, {"confirm_due": f"{today.isoformat()}T18:00"})
    assert e.value.status_code == 400
    db.rollback()


def test_proceed_again_after_reopen(db: Session, partner: User):  # noqa: F811
    """모집을 다시 연 뒤 진행을 다시 확정해 모집을 마감한다 — 확정 요청에 답하지 않은 매장이 있으면 막고,
    새로 확정한 매장에도 매장 계약서 줄이 생긴다."""
    from src.models.collab_contract import CollabContract, CollabDeal

    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    win, late = _store(db, partner), _store(db, partner)
    win, late = str(win.id), str(late.id)
    c = _collab(db, target=2)
    cid = c["id"]
    cs.apply(db, partner, cid, win)
    cs.admin_update_participant(db, _pid(db, cid, win), {"status": "confirmed"})
    ccs.admin_proceed(db, cid)

    cs.admin_update(db, cid, {"recruit_closed": False})
    cs.apply(db, partner, cid, late)
    cs.admin_update_participant(db, _pid(db, cid, late), {"status": "requested"})
    # 확정 요청에 답하기 전에는 다시 확정할 수 없다.
    with pytest.raises(HTTPException) as e:
        ccs.admin_proceed(db, cid)
    assert e.value.status_code == 409
    db.rollback()

    cs.admin_update_participant(db, _pid(db, cid, late), {"status": "confirmed"})
    ccs.admin_proceed(db, cid)
    db.expire_all()
    assert cs.admin_get(db, cid)["recruitClosedAt"]
    assert _row(db, partner, late, cid)["recruitClosed"] is True
    stores = db.query(CollabContract).filter(CollabContract.collab_id == uuid.UUID(cid), CollabContract.party == "store").count()
    assert stores == 2
    # 다시 열 때 진행 확정이 되돌아갔으니 처음처럼 다시 남는다.
    assert db.get(CollabDeal, uuid.UUID(cid)).proceeded_by == "admix"

    # 이미 마감한 상태에서 다시 눌러도 그대로(빠진 매장만 채움).
    ccs.admin_proceed(db, cid)


def test_reopen_resets_proceed(db: Session, partner: User):  # noqa: F811
    """진행 확정 뒤 모집을 다시 열면 진행 확정이 초기화된다 — 다시 확정할 때까지 계약 · 입금은 진행 전.
    서명한 매장 계약서는 남긴다.
    광고주 계약서를 확인했거나 입금을 확인했으면 다시 열 수 없다."""
    from src.models.collab_contract import CollabContract, CollabDeal

    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    a, b = _store(db, partner), _store(db, partner)
    a, b = str(a.id), str(b.id)
    c = _collab(db, target=2)
    cid = c["id"]
    for sid in (a, b):
        cs.apply(db, partner, cid, sid)
        cs.admin_update_participant(db, _pid(db, cid, sid), {"status": "confirmed"})
    ccs.admin_proceed(db, cid)
    today = cs.today_kst()
    ccs.admin_notice_payment(db, cid, today + timedelta(days=5), 500_000)
    # 매장 a는 서명, b는 서명 전.
    rows = {
        str(r.participant_id): r
        for r in db.query(CollabContract).filter(CollabContract.collab_id == uuid.UUID(cid), CollabContract.party == "store")
    }
    signed = rows[_pid(db, cid, a)]
    signed.status, signed.signer_name, signed.signed_at = "signed", "김사장", datetime.now(timezone.utc)
    db.commit()

    out = cs.admin_update(db, cid, {"recruit_closed": False})
    # 광고주 기록 — 지운 진행 확정은 남고, 다시 연 일이 한 줄 생긴다.
    kinds = [(e["kind"], e["actor"]) for e in out["advertiserLog"]]
    assert ("proceeded", "admix") in kinds
    reopened = [e for e in out["advertiserLog"] if e["kind"] == "recruit_reopened"]
    assert len(reopened) == 1 and reopened[0]["detail"].endswith("진행 확정 취소")
    db.expire_all()
    deal = ccs.admin_get(db, cid)
    assert deal["stage"] == "matching" and deal["brand"] is None and deal["payment"]["noticedAt"] is None
    assert deal["payment"]["dueDate"] is None and deal["payment"]["amount"] is None
    left = db.query(CollabContract).filter(CollabContract.collab_id == uuid.UUID(cid)).all()
    assert [(r.party, r.status) for r in left] == [("store", "signed")]
    assert db.get(CollabDeal, uuid.UUID(cid)).proceeded_by is None
    # 진행 확정 전이라 계약서 보내기 · 입금 확인은 막힌다.
    with pytest.raises(HTTPException):
        ccs.admin_notice_payment(db, cid, today + timedelta(days=5), 1)
    with pytest.raises(HTTPException):
        ccs.admin_mark_paid(db, cid, True)
    db.rollback()

    # 다시 진행 확정 → 처음처럼(서명한 매장 계약서는 그대로, 서명 전 매장은 새 줄).
    ccs.admin_proceed(db, cid)
    db.expire_all()
    deal = ccs.admin_get(db, cid)
    assert deal["stage"] == "notice" and deal["storeCount"] == {"total": 2, "signed": 1}
    # 어드민 마감 · 다시 열기는 할 때마다 한 줄 — 진행 확정은 두 번 다 남는다.
    cs.admin_update(db, cid, {"recruit_closed": False})
    cs.admin_update(db, cid, {"recruit_closed": True})
    log = cs.admin_update(db, cid, {"recruit_closed": False})["advertiserLog"]
    count = {k: sum(1 for e in log if e["kind"] == k) for k in ("proceeded", "recruit_reopened", "recruit_closed")}
    assert count == {"proceeded": 2, "recruit_reopened": 3, "recruit_closed": 1}
    ccs.admin_proceed(db, cid)

    # 광고주 계약서를 확인했으면 다시 열 수 없다.
    ccs.admin_notice_payment(db, cid, today + timedelta(days=5), 500_000)
    ccs.admin_confirm_brand(db, cid)
    with pytest.raises(HTTPException) as e:
        cs.admin_update(db, cid, {"recruit_closed": False})
    assert e.value.status_code == 409
    db.rollback()


def test_store_costs_for_negotiable_stores(db: Session, partner: User):  # noqa: F811
    """금액 협의 매장(매장 금액 없음)은 계약서를 보낼 때 매장마다 금액을 적는다 — 매장 금액 = 금액 정한 매장 + 협의 매장."""
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    fixed, nego = _store(db, partner), _store(db, partner)
    fixed.collab_fee, nego.collab_fee = 300_000, None
    db.commit()
    a, b = str(fixed.id), str(nego.id)
    c = _collab(db, target=2)
    cid = c["id"]
    for sid in (a, b):
        cs.apply(db, partner, cid, sid)
        cs.admin_update_participant(db, _pid(db, cid, sid), {"status": "confirmed"})
    ccs.admin_proceed(db, cid)
    pay = ccs.admin_get(db, cid)["payment"]
    assert pay["suggestedAmount"] == 300_000 and pay["negotiable"] == 1
    assert pay["negotiableStores"] == [{"storeId": b, "name": nego.name}]
    assert pay["account"]["holder"]

    due = cs.today_kst() + timedelta(days=7)
    # 금액 정한 매장은 협의 매장 칸으로 받지 않는다.
    with pytest.raises(HTTPException) as e:
        ccs.admin_notice_payment(db, cid, due, 300_000, [], [{"store_id": a, "amount": 1}])
    assert e.value.status_code == 400
    db.rollback()

    out = ccs.admin_notice_payment(
        db, cid, due, 300_000, [{"label": "POP", "amount": 50_000}], [{"store_id": b, "amount": 200_000}]
    )["payment"]
    assert out["fixedAmount"] == 300_000 and out["storesAmount"] == 500_000 and out["amount"] == 550_000
    assert out["storeCosts"] == [{"storeId": b, "name": nego.name, "amount": 200_000}]

    # 모집을 다시 열면 협의 매장 금액도 지운다.
    cs.admin_update(db, cid, {"recruit_closed": False})
    db.expire_all()
    pay = ccs.admin_get(db, cid)["payment"]
    assert pay["storeCosts"] == [] and pay["storesAmount"] is None


def test_calendar_follows_close_and_proceed(db: Session, partner: User):  # noqa: F811
    """대시보드 일정 달력 — 모집 마감한 날 · 진행 확정한 날을 함께 준다. 다시 열면 둘 다 비운다.
    단계도 같이 — 진행 확정 뒤 설치 전은 준비(preparing), 다시 열면 모집 중으로 돌아간다."""
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    sid = str(_store(db, partner).id)
    c = _collab(db)
    cid = c["id"]
    today = cs.today_kst()

    def item() -> dict:
        db.expire_all()
        return next(x for x in cs.admin_calendar(db, today, today) if x["id"] == cid)

    assert item()["recruitClosedOn"] is None and item()["proceededOn"] is None
    cs.apply(db, partner, cid, sid)
    cs.admin_update_participant(db, _pid(db, cid, sid), {"status": "confirmed"})
    ccs.admin_proceed(db, cid)
    got = item()
    assert got["recruitClosedOn"] == today.isoformat() and got["proceededOn"] == today.isoformat()
    detail = cs.admin_get(db, cid)
    assert got["phase"] == "preparing" and detail["phase"] == "preparing" and detail["proceededAt"]
    # 콜라보 진행의 다음 일정 — 모집 마감 · 최종 확정 기한은 지났으니 설치부터.
    row = next(x for x in cs.admin_progress(db) if x["id"] == cid)
    assert row["progress"]["nextLabel"] == "설치"
    # 모집 현황(매장 모집)에서는 빠진다 — 모집이 끝났다.
    assert all(r["id"] != cid for r in crs.admin_recruit_board(db)["collabs"])
    # 모집 기간(recruitEnd)은 그대로 — 달력이 마감한 날로 앞당겨 그린다.
    assert got["recruitEnd"] > today.isoformat()
    out = cs.admin_update(db, cid, {"recruit_closed": False})
    assert out["phase"] == "recruiting" and out["proceededAt"] is None
    got = item()
    assert got["recruitClosedOn"] is None and got["proceededOn"] is None and got["phase"] == "recruiting"
