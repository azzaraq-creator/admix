"""참여 이력(106) — 상태가 바뀔 때마다 한 줄씩 쌓고, 되돌려도 지우지 않는다(2026-11-30 사용자 "로그로 이어서 적어줘").
실제 postgres — test_collab_flow 의 임시 회원 · 매장 · 콜라보 준비를 그대로 쓴다."""
from __future__ import annotations

from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def _row(db: Session, cid: str) -> dict:
    return cs.admin_get(db, cid)["participants"][0]


def test_log_keeps_history_after_revert(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    sid = str(_store(db, partner).id)
    c = _collab(db)
    cs.apply(db, partner, c["id"], sid)
    pid = _row(db, c["id"])["id"]

    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.decline_request(db, partner, c["id"], sid, "  공사 중이에요 ")
    # 거절한 매장을 어드민이 신청으로 되돌려도 앞의 기록은 남는다.
    cs.admin_update_participant(db, pid, {"status": "applied"})
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.confirm(db, partner, c["id"], sid, "홍길동", 7)
    # 같은 상태로 다시 보내면 줄을 늘리지 않는다.
    cs.admin_update_participant(db, pid, {"status": "confirmed"})

    row = _row(db, c["id"])
    log = row["log"]
    assert [(g["kind"], g["actor"]) for g in log] == [
        ("applied", "store"),
        ("requested", "admix"),
        ("declined", "store"),
        ("applied", "admix"),
        ("requested", "admix"),
        ("confirmed", "store"),
    ]
    assert log[2]["detail"] == "공사 중이에요"
    assert log[-1]["detail"] == f"{row['confirmNo']} · 홍길동"
    assert all(g["at"] for g in log)
    assert [g["at"] for g in log] == sorted(g["at"] for g in log)


def test_log_admin_add_and_cancel(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    _agree(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    cs.admin_add_participant(db, c["id"], store.store_code)
    pid = _row(db, c["id"])["id"]
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.admin_update_participant(db, pid, {"status": "confirmed", "confirmer": None})
    cs.admin_update_participant(db, pid, {"status": "cancelled"})
    kinds = [(g["kind"], g["actor"]) for g in _row(db, c["id"])["log"]]
    assert kinds == [("added", "admix"), ("requested", "admix"), ("confirmed", "admix"), ("cancelled", "admix")]
