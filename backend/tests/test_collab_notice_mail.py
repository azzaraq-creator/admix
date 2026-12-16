"""콜라보 공지 알림 메일 — 본문(알림톡과 같은 문구)과 받는 사람(확정 매장의 연결 회원, 한 사람에 한 통).
실제 postgres — 임시 광고주 · 의뢰 · 콜라보 · 매장만 만들고 끝나면 지운다."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest
from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.services import collab_notice_mail as m
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user, db  # noqa: F401


def test_body_matches_alimtalk():
    at = datetime(2026, 12, 10, 6, 40, tzinfo=timezone.utc)  # 15:40 KST
    subject, text, html = m.build_notice_email(
        ["카페<A>", "카페 B"], "브랜드", "겨울 & 콜라보", "설치 일정 변경 안내", at,
        base="https://www.admix.co.kr", collab_id="c-1",
    )
    assert subject == "[admix] <겨울 & 콜라보> 콜라보 진행 안내가 등록되었습니다"
    assert "참여하신 콜라보의 admix 담당자가 매장에 메시지를 보냈습니다." in text
    assert "- 매장명 : 카페<A>, 카페 B" in text and "설치 일정 변경 안내" not in text  # 알림톡처럼 제목은 넣지 않음
    assert "- 보낸 일시 : 12월 10일(목) 15:40" in text
    assert "안녕하세요" not in text and "감사합니다" not in text
    assert "카페&lt;A&gt;" in html and "&lt;겨울 &amp; 콜라보&gt;" in html and "<A>" not in html
    assert "[확인했어요]" in html
    assert 'href="https://www.admix.co.kr/partners/collabs/c-1?tab=notices"' in html and "메시지 보기" in html
    assert "linear-gradient" not in html
    _, text, html = m.build_notice_email(["카페"], "브랜드", "캠페인", "제목", at, base="", collab_id="c-1")
    assert "href" not in html and "메시지 보기" not in text


@pytest.fixture
def sent(monkeypatch):
    calls: list = []
    monkeypatch.setattr(m, "_dispatch", lambda to, info: calls.append((to, info)))
    return calls


def test_one_mail_per_member_of_confirmed_stores(db: Session, made, stores, sent):  # noqa: F811
    advertiser, collabs = made
    _, cid = _recruiting(db, advertiser, collabs)
    owner, other = _user(db, "partner"), _user(db, "partner")
    owner.email, other.email = "owner-notice@test.local", "other-notice@test.local"
    for u in (owner, other):
        ps.ensure_partner_code(db, u)
    db.commit()
    s1, s2, s3 = _store(db, owner), _store(db, owner), _store(db, other)
    stores.extend([s1, s2, s3])
    try:
        now = datetime.now(timezone.utc)
        db.add_all(
            [
                CollabParticipant(collab_id=cid, store_id=s1.id, status="confirmed", applied_at=now, confirmed_at=now),
                CollabParticipant(collab_id=cid, store_id=s2.id, status="confirmed", applied_at=now, confirmed_at=now),
                # 신청만 한 매장 회원은 공지를 받지 않는다(진행 안내함은 확정 매장만).
                CollabParticipant(collab_id=cid, store_id=s3.id, status="applied", applied_at=now),
            ]
        )
        db.commit()

        cs.admin_add_notice(db, cid, {"title": "설치 일정 변경 안내", "body": "설치일이 하루 늦어져요."})
        assert len(sent) == 1
        to, (brand, campaign, title, created_at, collab_id) = sent[0]
        ((email, names),) = to  # 매장 둘인 회원도 한 통
        assert email == "owner-notice@test.local" and sorted(names) == sorted([s1.name, s2.name])
        assert title == "설치 일정 변경 안내" and collab_id == cid and created_at is not None
    finally:
        db.rollback()
        for u in (owner, other):
            db.delete(u)
        db.commit()


def test_no_mail_without_confirmed_store(db: Session, made, sent):  # noqa: F811
    advertiser, collabs = made
    _, cid = _recruiting(db, advertiser, collabs)
    cs.admin_add_notice(db, cid, {"title": "안내", "body": "내용"})
    assert sent == []
