"""관리자가 광고주 대신 콜라보 취소 — 지우지 않고 상태만 취소. 확정 매장이 있어도 되고, 매장에는 광고주 취소로 보이며,
관리자 광고주 기록에만 대리로 남는다. 실제 postgres — 임시 회원 · 매장 · 콜라보만 만들고 끝나면 지운다."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabNotice
from src.models.collab_contract import CollabDeal
from src.services import collab_cancel_mail
from src.services import collab_contract_service as cc
from src.services import collab_service as cs
from tests.test_collab_store_actor import _participant, _view, db, shared  # noqa: F401


def test_admin_cancel_keeps_records(db: Session, shared, monkeypatch):  # noqa: F811
    a, b, store, c = shared
    sent: list[str] = []
    monkeypatch.setattr(collab_cancel_mail, "notify_cancelled", lambda col, at: sent.append(str(col.id)))

    cs.apply(db, a, c["id"], str(store.id))
    p = _participant(db, store, c["id"])
    cs.admin_update_participant(db, str(p.id), {"status": "requested"})
    cs.confirm(db, b, c["id"], str(store.id), b.name, 1)
    db.add(CollabNotice(collab_id=p.collab_id, title="안내", body="본문"))
    db.commit()

    out = cc.admin_cancel(db, c["id"], notify=True)
    assert out["status"] == "cancelled"
    assert sent == [c["id"]]

    # 콜라보 · 참여 · 공지는 그대로 남는다(참여 줄은 확정 그대로).
    db.expire_all()
    col = db.get(Collab, p.collab_id)
    assert col is not None and col.status == "cancelled"
    assert _participant(db, store, c["id"]).status == "confirmed"
    assert db.query(CollabNotice).filter(CollabNotice.collab_id == col.id).count() == 1
    deal = db.get(CollabDeal, col.id)
    assert deal.cancelled_at is not None and deal.cancelled_by == "admix"

    # 매장에는 광고주 취소로.
    seen = _view(db, a, store, c["id"])
    assert seen["standing"] == "cancelled" and seen["collabCancelledBy"] == "brand"

    # 관리자 광고주 기록에는 대리(admix).
    log = cs.admin_get(db, c["id"])["advertiserLog"]
    cancel = [e for e in log if e["kind"] in ("collab_cancelled", "campaign_cancelled")]
    assert len(cancel) == 1 and cancel[0]["actor"] == "admix"

    # 콜라보 진행 결과 탭에 취소로 — 누가 취소했는지(관리자).
    row = next(r for r in cs.admin_results(db, phase="cancelled", page_size=1000)[1] if r["id"] == c["id"])
    assert row["kind"] == "collab" and row["cancelledBy"] == "admix" and row["cancelledAt"]

    # 두 번 취소하면 막고 다시 알리지 않는다.
    with pytest.raises(HTTPException) as e:
        cc.admin_cancel(db, c["id"], notify=True)
    assert e.value.status_code == 409
    assert sent == [c["id"]]


def test_edit_cannot_cancel_or_uncancel(db: Session, shared):  # noqa: F811
    _, _, _, c = shared
    with pytest.raises(HTTPException) as e:
        cs.admin_update(db, c["id"], {"status": "cancelled"})
    assert e.value.status_code == 400
    db.rollback()
    cc.admin_cancel(db, c["id"])
    with pytest.raises(HTTPException) as e:
        cs.admin_update(db, c["id"], {"status": "published"})
    assert e.value.status_code == 400
    db.rollback()
    # 취소 그대로 두고 다른 칸만 고치는 건 된다.
    out = cs.admin_update(db, c["id"], {"status": "cancelled", "admin_memo": "메모"})
    assert out["status"] == "cancelled"
