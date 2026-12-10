"""새 콜라보 소식 메일 — 본문과 받는 사람(마케팅 이메일을 고른 활동 중 제휴사).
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
        "브랜드<A>",
        "겨울 & 콜라보",
        base="https://www.admix.co.kr",
        collab_id="c-1",
        recruit_period="12월 15일(화) ~ 12월 22일(화)",
    )
    assert subject == "(광고) [admix] <겨울 & 콜라보> 콜라보 매장 모집 안내"
    assert "- 브랜드명 : 브랜드<A>" in text and "- 콜라보명 : 겨울 & 콜라보" in text
    assert "- 모집 기간 : 12월 15일(화) ~ 12월 22일(화)" in text and "콜라보 기간" not in text  # 빈 값 줄은 빠진다
    assert "브랜드&lt;A&gt;" in html and "겨울 &amp; 콜라보" in html and "<A>" not in html
    assert m.HEADING in html and m.LEAD in html and "✨" not in html and "!" not in text
    assert 'href="https://www.admix.co.kr/partners/collabs/c-1"' in html and m.LINK_LABEL in html
    assert "[내 정보]" in html and "[내 정보]" in text
    # 보낸 곳(광고 메일) — 명칭 · 주소 · 전화 · 이메일.
    for line in m.SENDER_LINES:
        assert line in text and line in html
    assert "사업자등록번호" not in text
    # 링크 주소가 없으면 링크 줄 없이 수신 안내만.
    _, text, html = m.build_collab_open_email("브랜드", "캠페인", base="", collab_id="c-1")
    assert "href" not in html and m.LINK_LABEL not in text and "[내 정보]" in html
    assert "[수신거부]" not in text and "[수신거부]" not in html


def test_unsubscribe_link_in_body():
    link = "https://www.admix.co.kr/unsubscribe?t=abc.def"
    _, text, html = m.build_collab_open_email(
        "브랜드", "캠페인", base="https://www.admix.co.kr", collab_id="c-1", unsubscribe_link=link
    )
    assert f"수신거부 Unsubscribe : {link}" in text and "[수신거부]를 누르거나 [내 정보]" in text
    assert f'href="{link}"' in html and ">수신거부</a>]" in html
    # 수신거부 안내는 영문도 함께.
    assert "click [Unsubscribe]." in text and ">Unsubscribe</a>]" in html


def test_send_adds_list_unsubscribe(monkeypatch):
    from src.config import get_settings
    from src.services import marketing_unsubscribe as mu
    from src.utils import mailer

    monkeypatch.setattr(get_settings(), "web_base_url", "https://www.admix.co.kr")
    sent: list[tuple] = []
    monkeypatch.setattr(mailer, "send_email", lambda *a, **k: sent.append((a, k)) or True)
    m.send_collab_open_emails(["a@test.local", "b@test.local"], "브랜드", "캠페인", "c-1")
    assert [a[0] for a, _ in sent] == ["a@test.local", "b@test.local"]
    for (to, subject, text, html), kw in sent:
        token = mu.make_token(to)
        assert f"/unsubscribe?t={token}" in text  # 받는 주소마다 다른 링크
        assert kw["headers"] == {
            "List-Unsubscribe": f"<https://www.admix.co.kr/api/unsubscribe?t={token}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }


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
    m.queue_collab_open_email(
        bg,
        db,
        {
            "id": "c-9",
            "brandName": "브랜드",
            "title": "캠페인",
            "brandImageUrl": "https://s3.example/b.jpg",
            "recruitStart": "2026-12-15",
            "recruitEnd": "2026-12-22",
            "startDate": None,
            "endDate": None,
        },
    )
    (fn, emails, brand, campaign, cid, image, recruit, run), = bg.tasks
    assert fn is m.send_collab_open_emails and f"q+{tag}@test.local" in emails
    assert (brand, campaign, cid, image) == ("브랜드", "캠페인", "c-9", "https://s3.example/b.jpg")
    assert (recruit, run) == ("12월 15일(화) ~ 12월 22일(화)", "")
