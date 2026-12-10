"""광고 메일 수신거부 — 링크 서명 · 끄는 규칙 · API. 실제 postgres, 임시 회원만 만들고 지운다."""
from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from src.main import app
from src.models.user import User
from src.services import marketing_unsubscribe as mu
from src.utils.mailer import build_message, sender_header
from tests.test_collab_requests import db  # noqa: F401


def test_token_round_trip_and_tamper():
    t = mu.make_token(" Some.One@Test.local ")
    assert mu.email_of(t) == "some.one@test.local"
    head, sig = t.split(".")
    other = mu.make_token("other@test.local").split(".")[0]
    assert mu.email_of(f"{other}.{sig}") is None  # 주소만 바꾸면 서명이 안 맞음
    assert mu.email_of("garbage") is None and mu.email_of("a.b") is None and mu.email_of("") is None


def test_mask_and_sender_header():
    assert mu.mask("abcdef@gmail.com") == "ab***@gmail.com"
    assert sender_header("admix.support@gmail.com") == "admix <admix.support@gmail.com>"
    assert sender_header("팀 <a@b.c>") != "admix <a@b.c>"  # 이름이 있으면 그대로


@pytest.fixture
def people(db: Session):  # noqa: F811
    tag = uuid.uuid4().hex[:8]
    made: list[User] = []

    def add(category: str, *, consent: bool, email_on: bool, sms_on: bool) -> User:
        u = User(
            login_id=f"unsub-{uuid.uuid4().hex[:12]}@test.local",
            email=f"Unsub+{tag}@Test.local",
            password="x",
            member_category=category,
            marketing_consent=consent,
            marketing_email=email_on,
            marketing_sms=sms_on,
            status="active",
        )
        db.add(u)
        made.append(u)
        return u

    yield add, f"unsub+{tag}@test.local"
    db.rollback()
    for u in made:
        if db.get(User, u.id) is not None:
            db.delete(u)
    db.commit()


def test_unsubscribe_turns_off_email_for_every_account(db: Session, people):  # noqa: F811
    add, email = people
    both = add("partner", consent=True, email_on=True, sms_on=True)  # 알림톡도 받음 → 동의는 그대로
    mail_only = add("advertiser", consent=True, email_on=True, sms_on=False)  # 이메일뿐 → 동의도 끔
    off = add("partner", consent=False, email_on=False, sms_on=False)
    db.commit()
    assert mu.subscribed(db, email)

    assert mu.unsubscribe(db, email) == 2
    for u in (both, mail_only, off):
        db.refresh(u)
    assert (both.marketing_consent, both.marketing_email, both.marketing_sms) == (True, False, True)
    assert (mail_only.marketing_consent, mail_only.marketing_email) == (False, False)
    assert (off.marketing_consent, off.marketing_email) == (False, False)
    assert not mu.subscribed(db, email)
    assert mu.unsubscribe(db, email) == 0  # 두 번 눌러도 그대로


def test_api(db: Session, people):  # noqa: F811
    add, email = people
    u = add("partner", consent=True, email_on=True, sms_on=False)
    db.commit()
    client = TestClient(app)
    t = mu.make_token(email)

    r = client.get("/marketing/unsubscribe", params={"t": t})
    assert r.status_code == 200 and r.json() == {"email": mu.mask(email), "subscribed": True}
    db.refresh(u)
    assert u.marketing_email  # 보기만 해서는 안 바뀜

    # 메일 앱 한 번 누르기 — 본문 List-Unsubscribe=One-Click 를 그대로 보낸다.
    r = client.post(
        "/marketing/unsubscribe",
        params={"t": t},
        content="List-Unsubscribe=One-Click",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert r.status_code == 200 and r.json()["subscribed"] is False
    db.refresh(u)
    assert (u.marketing_consent, u.marketing_email) == (False, False)

    assert client.post("/marketing/unsubscribe", params={"t": "bad.link"}).status_code == 400


def test_list_unsubscribe_header_stays_readable():
    url = "https://www.admix.co.kr/api/unsubscribe?t=" + mu.make_token("someone.long.address@example.com")
    msg = build_message(
        "admix.support@gmail.com",
        "someone.long.address@example.com",
        "(광고) [admix] <겨울 한정 콜라보> 콜라보가 오픈되었습니다",
        "본문",
        "<p>본문</p>",
        {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"},
    )
    raw = msg.as_bytes().decode("utf-8")
    assert f"List-Unsubscribe: <{url}>" in raw  # =?utf-8?q?…?= 로 바뀌지 않고 그대로
    assert "From: admix <admix.support@gmail.com>" in raw
    assert all(len(line) <= 998 for line in raw.splitlines())
