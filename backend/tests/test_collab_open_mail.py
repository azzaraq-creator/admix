"""새 콜라보 소식 메일 — 본문(알림톡과 같은 문구)과 받는 사람(마케팅 이메일을 고른 활동 중 제휴사).
받는 사람은 실제 postgres — 임시 회원만 만들고 끝나면 지운다."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_open_mail as m
from tests.test_collab_requests import db  # noqa: F401


def test_body_matches_alimtalk():
    subject, text, html = m.build_collab_open_email(
        "브랜드<A>", "겨울 & 콜라보", base="https://www.admix.co.kr", collab_id="c-1"
    )
    assert subject == "[admix] <겨울 & 콜라보> 콜라보가 오픈되었습니다"
    assert "▶ 브랜드명 : 브랜드<A>" in text and "<겨울 & 콜라보> 콜라보가 오픈되었습니다." in text
    assert "브랜드&lt;A&gt;" in html and "&lt;겨울 &amp; 콜라보&gt;" in html and "<A>" not in html
    assert "✨ 새로운 콜라보 소식" in html and "지금 바로 확인해 보세요!" in html
    assert 'href="https://www.admix.co.kr/partners/collabs/c-1"' in html and "admix 콜라보 참여하기" in html
    assert "[내 정보]" in html and "[내 정보]" in text
    # 링크 주소가 없으면 링크 줄 없이 수신 안내만.
    _, text, html = m.build_collab_open_email("브랜드", "캠페인", base="", collab_id="c-1")
    assert "href" not in html and "참여하기" not in text and "[내 정보]" in html


@pytest.fixture
def people(db: Session):  # noqa: F811
    tag = uuid.uuid4().hex[:8]
    made: list[User] = []

    def add(email: str, category: str = "partner", consent=True, by_email=True, status="active") -> None:
        u = User(
            login_id=f"open-mail-{uuid.uuid4().hex[:12]}@test.local",
            email=email.replace("@", f"+{tag}@"),
            password="x",
            member_category=category,
            marketing_consent=consent,
            marketing_email=by_email,
            marketing_sms=not by_email,
            status=status,
        )
        db.add(u)
        made.append(u)

    yield add, tag
    db.rollback()
    for u in made:
        if db.get(User, u.id) is not None:
            db.delete(u)
    db.commit()


def test_recipients_are_partners_who_chose_email(db: Session, people):  # noqa: F811
    add, tag = people
    add("yes@test.local")
    add("YES@test.local")  # 같은 주소(대소문자만 다름)는 한 번
    add("kakao@test.local", by_email=False)  # 알림톡을 고른 제휴사
    add("off@test.local", consent=False)  # 동의 안 함
    add("adv@test.local", category="advertiser")
    add("gone@test.local", status="withdrawn")
    db.commit()

    mine = [e for e in m.recipients(db) if f"+{tag}@" in e]
    assert mine == [f"yes+{tag}@test.local"]


def test_queue_passes_plain_values(db: Session, people):  # noqa: F811
    add, tag = people
    add("q@test.local")
    db.commit()

    class _Bg:
        def __init__(self) -> None:
            self.tasks: list[tuple] = []

        def add_task(self, fn, *args) -> None:
            self.tasks.append((fn, *args))

    bg = _Bg()
    m.queue_collab_open_email(bg, db, {"id": "c-9", "brandName": "브랜드", "title": "캠페인"})
    (fn, emails, brand, campaign, cid), = bg.tasks
    assert fn is m.send_collab_open_emails and f"q+{tag}@test.local" in emails
    assert (brand, campaign, cid) == ("브랜드", "캠페인", "c-9")
