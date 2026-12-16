"""콜라보 최종 확정 요청 메일 — 확정 요청이 가는 길마다 · 받는 사람 · 문구.
실제 메일은 보내지 않는다(백그라운드로 넘기는 함수를 바꿔 끼워 모은다). 실제 postgres — 다른 콜라보 테스트의 준비를 그대로 쓴다."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.models.user import User
from src.services import collab_confirm_mail as cm
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store, partner  # noqa: F401
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import db  # noqa: F401


@pytest.fixture
def jobs(monkeypatch: pytest.MonkeyPatch):
    got: list = []
    monkeypatch.setattr(cm, "_dispatch", lambda js: got.extend(js))
    yield got


def _pid(db: Session, cid: str, store_id) -> str:
    return next(p["id"] for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == str(store_id))


def test_every_request_path_mails_store_members(db: Session, made, stores, partner: User, jobs):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    ps.ensure_partner_code(db, partner)
    mine, empty = _store(db, partner), _store(db)
    stores.extend([mine, empty])
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            CollabParticipant(collab_id=cid, store_id=mine.id, user_id=partner.id, status="applied", applied_at=now),
            CollabParticipant(collab_id=cid, store_id=empty.id, status="applied", applied_at=now - timedelta(minutes=1)),
        ]
    )
    db.commit()

    # 광고주가 확정 요청 보내기 — 그 매장 회원에게 한 통.
    rs.applicant_action(db, advertiser, rid, str(mine.id), "pick")
    assert len(jobs) == 1
    emails, (store_name, brand_name, campaign, due, collab_id) = jobs[0]
    assert emails == [partner.email] and store_name == mine.name and collab_id == cid
    assert campaign == "신청판 콜라보" and brand_name and due.tzinfo is not None

    # 연결 회원이 없는 매장은 보낼 곳이 없다.
    rs.applicant_action(db, advertiser, rid, str(empty.id), "pick")
    assert len(jobs) == 1

    # 어드민이 대신 보내기(한 곳) — 이미 확정 요청 중이면 다시 보내지 않는다.
    rs.applicant_action(db, advertiser, rid, str(mine.id), "exclude")
    pid = _pid(db, cid, mine.id)
    cs.admin_update_participant(db, pid, {"status": "requested"})
    cs.admin_update_participant(db, pid, {"status": "requested", "admin_memo": "메모"})
    assert len(jobs) == 2

    # 여러 곳 한 번에 — 새로 요청을 받은 매장만.
    rs.applicant_action(db, advertiser, rid, str(mine.id), "exclude")
    cs.admin_bulk_status(db, cid, [pid, _pid(db, cid, empty.id)], "requested")
    assert len(jobs) == 3 and jobs[2][0] == [partner.email]


def test_mail_body():
    due = datetime(2026, 12, 12, 23, 59, 59, tzinfo=cs.KST)
    assert cm.due_text(due) == "12월 12일(토) 23:59까지"
    subject, text, html = cm.build_confirm_request_email(
        "카페 오늘", "오늘브랜드", "겨울 콜라보", due, base="https://admix.test", collab_id="c1"
    )
    assert subject == "[admix] <카페 오늘> 콜라보 최종 확정 요청이 도착했습니다"
    assert "[admix] &lt;카페 오늘&gt; 콜라보 최종 확정 요청이 도착했습니다" in html
    assert "- 매장명 : 카페 오늘" in text and "- 확정 기한 : 12월 12일(토) 23:59까지" in text
    assert "브랜드명 : 오늘브랜드" in html and "콜라보명 : 겨울 콜라보" in html and "캠페인명" not in text and "https://admix.test/partners/collabs/c1" in html
    assert "콜라보 자세히 보기" in html and text.rstrip().endswith(cm.NOTE)
    assert "참여 신청하신 콜라보에 브랜드가 최종 확정을 요청했습니다." in text and "안녕하세요" not in text and "감사합니다" not in text
    _, _, html = cm.build_confirm_request_email("가게", "브랜드", "캠페인", due, base="", collab_id="c1")
    assert "자세히 보기" not in html
