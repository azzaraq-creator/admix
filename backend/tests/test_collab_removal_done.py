"""철수 완료 기록(119).

1. 어드민이 확정 매장을 철수 완료로 적으면 매장 화면에 removedAt — 매장 화면은 그 콜라보를 완료로 본다.
2. 어드민 단계: 확정 매장이 모두 철수하면 철수일 전이어도 완료, 철수 안 한 매장이 남으면 철수일이 지나도 진행 중.
3. 콜라보 진행 할 일 — 철수 방문일(없으면 철수일)이 됐는데 기록이 없는 매장 수(removalDue).
4. 되돌리기 · 두 번 눌러도 그대로 · 확정 매장만 · 취소한 콜라보는 막는다. 참여 이력에 한 줄씩.
5. 매장이 잡혀 있는 기간(기간 겹침)은 방문 안내 · 철수 기록으로 바뀐 날을 따라간다.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabParticipant
from src.models.user import User
from src.services import collab_service as cs
from tests.test_collab_flow import db, partner  # noqa: F401 — 픽스처
from tests.test_collab_photo_review_visit import _admin_part, _setup


def _phase(db: Session, c: Collab) -> str:
    db.expire_all()
    return cs.phase_of(db.get(Collab, c.id))


def _progress(db: Session, c: Collab) -> dict | None:
    db.expire_all()
    return next((r["progress"] for r in cs.admin_progress(db) if r["id"] == str(c.id)), None)


def test_removal_done(db: Session, partner: User):
    c, p, _, waiting = _setup(db, partner)
    cid = str(c.id)
    today = cs.today_kst()
    # 모집은 지났고 어제까지 진행, 철수일은 닷새 뒤.
    c.recruit_start, c.recruit_end = today - timedelta(days=10), today - timedelta(days=5)
    c.install_date, c.start_date, c.end_date = today - timedelta(days=3), today - timedelta(days=2), today - timedelta(days=1)
    c.removal_date = today + timedelta(days=5)
    c.checks = []
    db.commit()
    assert _phase(db, c) == "running"
    assert _progress(db, c)["removalDue"] == 0
    # 철수 방문을 오늘로 보냈으면 오늘부터 할 일.
    p.removal_visit_at = datetime.combine(today, time(8, 0), tzinfo=cs.KST)
    db.commit()
    assert _progress(db, c)["removalDue"] == 1

    with pytest.raises(HTTPException) as e:
        cs.admin_record_removal(db, cid, [str(waiting.id)], True)  # 확정 전 매장
    assert e.value.status_code == 400
    db.rollback()

    # 1 · 2. 적으면 매장 화면 removedAt, 확정 매장이 모두 철수했으니 철수일 전이어도 완료.
    part = next(x for x in cs.admin_record_removal(db, cid, [str(p.id)], True)["participants"] if x["id"] == str(p.id))
    assert part["removedAt"]
    assert cs.admin_record_removal(db, cid, [str(p.id)], True)  # 두 번 눌러도 그대로
    assert _admin_part(db, c, p)["removedAt"] == part["removedAt"]
    db.expire_all()
    view = cs.serialize_for_store(db.get(Collab, c.id), db.get(CollabParticipant, p.id))
    assert view["removedAt"] == part["removedAt"]
    assert cs.serialize_for_store(db.get(Collab, c.id), db.get(CollabParticipant, waiting.id))["removedAt"] is None
    assert _phase(db, c) == "done"
    assert _progress(db, c) is None  # 완료는 진행 화면에서 빠진다

    # 3. 철수한 때 고치기 — 이미 적은 매장은 고른 때로(이력은 늘지 않음), 앞으로의 때는 막는다.
    earlier = datetime.now(timezone.utc) - timedelta(days=1)
    cs.admin_record_removal(db, cid, [str(p.id)], True, earlier)
    assert abs(datetime.fromisoformat(_admin_part(db, c, p)["removedAt"]) - earlier) < timedelta(seconds=1)
    with pytest.raises(HTTPException) as e:
        cs.admin_record_removal(db, cid, [str(p.id)], True, datetime.now(timezone.utc) + timedelta(days=1))
    assert e.value.status_code == 400

    # 4. 되돌리면 다시 진행 중, 이력은 적기 · 되돌리기 한 줄씩.
    cs.admin_record_removal(db, cid, [str(p.id)], False)
    assert _admin_part(db, c, p)["removedAt"] is None
    assert [g["kind"] for g in _admin_part(db, c, p)["log"] if g["kind"].startswith("remov")] == ["removed", "removal_undone"]
    assert _phase(db, c) == "running"

    # 2. 철수일이 지나도 기록이 없으면 진행 중(할 일로 남는다).
    c = db.get(Collab, c.id)
    c.removal_date = today - timedelta(days=1)
    p = db.get(CollabParticipant, p.id)
    p.removal_visit_at = None
    db.commit()
    assert _phase(db, c) == "running"
    assert _progress(db, c)["removalDue"] == 1

    # 취소한 콜라보 · 빈 목록은 막는다.
    with pytest.raises(HTTPException) as e:
        cs.admin_record_removal(db, cid, [], True)
    assert e.value.status_code == 400
    c = db.get(Collab, c.id)
    c.status = "cancelled"
    db.commit()
    with pytest.raises(HTTPException) as e:
        cs.admin_record_removal(db, cid, [str(p.id)], True)
    assert e.value.status_code == 409


def test_held_span_follows_changed_dates():
    held = Collab(install_date=date(2026, 12, 1), removal_date=date(2027, 1, 10))
    p = CollabParticipant(status="confirmed")
    new = Collab(install_date=date(2026, 12, 30), removal_date=date(2027, 1, 4))
    # 방문 안내 전엔 콜라보 설치일 ~ 철수일.
    assert cs._held_span(held, p) == (date(2026, 12, 1), date(2027, 1, 10))
    assert cs._overlaps(new, held, p)
    # 설치 · 철수 방문을 보내면 그 날들 — 철수가 당겨지면 뒤 콜라보에 신청할 수 있다.
    p.install_visit_at = datetime(2026, 12, 2, 21, 0, tzinfo=cs.KST)
    p.removal_visit_at = datetime(2026, 12, 4, 8, 0, tzinfo=cs.KST)
    assert cs._held_span(held, p) == (date(2026, 12, 2), date(2026, 12, 4))
    assert not cs._overlaps(new, held, p)
    # 철수 기록이 방문일보다 늦어도 방문일까지, 먼저면 기록한 날까지.
    p.removed_at = datetime(2026, 12, 31, 10, 0, tzinfo=cs.KST)
    assert cs._held_span(held, p)[1] == date(2026, 12, 4)
    p.removal_visit_at = None
    p.removed_at = datetime(2026, 12, 20, 10, 0, tzinfo=cs.KST)
    assert cs._held_span(held, p)[1] == date(2026, 12, 20)
    assert not cs._overlaps(new, held, p)
    # 참여 정보가 없으면 콜라보 날짜 그대로.
    assert cs._held_span(held, None) == (date(2026, 12, 1), date(2027, 1, 10))
