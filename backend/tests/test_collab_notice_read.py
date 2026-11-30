"""공지 확인 기록(108) — 2026-11-30 사용자 "누가 확인하고, 확인 안 했는지도 볼 수 있게 해줘".
실제 postgres — test_collab_flow 의 임시 회원 · 매장 · 콜라보 준비를 그대로 쓴다."""
from __future__ import annotations

from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def test_notice_read_is_recorded_once(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    cs.admin_add_participant(db, c["id"], store.store_code)
    pid = cs.admin_get(db, c["id"])["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.admin_update_participant(db, pid, {"status": "confirmed", "confirmer": None})
    detail = cs.admin_add_notice(db, c["id"], {"title": "설치 안내", "body": "내일 설치해요."})
    nid = detail["notices"][0]["id"]
    assert detail["notices"][0]["reads"] == []

    cs.read_notice(db, partner, c["id"], str(store.id), nid)
    cs.read_notice(db, partner, c["id"], str(store.id), nid)  # 두 번 눌러도 한 줄
    reads = cs.admin_get(db, c["id"])["notices"][0]["reads"]
    assert [r["participantId"] for r in reads] == [pid]
    assert reads[0]["at"]
