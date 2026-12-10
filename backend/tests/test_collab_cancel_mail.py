"""콜라보 취소 안내 — 광고주가 콜라보를 취소하면 확정했던 매장의 회원에게 메일 · 카카오톡."""
from __future__ import annotations

from datetime import date, datetime, timezone
from types import SimpleNamespace as NS

import pytest

from src.services import collab_cancel_mail as cm
from src.services import kakao_template_service as kt
from src.services import mail_template_service as mt

AT = datetime(2026, 12, 10, 6, 40, tzinfo=timezone.utc)  # 15:40 KST


@pytest.fixture(autouse=True)
def default_templates(monkeypatch):
    """어드민에서 고친 글과 상관없이 기본 문구로."""
    monkeypatch.setattr(kt, "get", lambda key, db=None: kt.default(key))
    monkeypatch.setattr(kt, "frame", lambda db=None: kt.DEFAULT_FRAME)
    monkeypatch.setattr(mt, "get", lambda key, db=None: mt.default(key))


def _user(uid, *, email="", phone="", category="partner", status="active", sms=True):
    return NS(
        id=uid,
        email=email,
        phone=phone,
        member_category=category,
        status=status,
        marketing_consent=sms,
        marketing_sms=sms,
    )


def _collab(participants, **kw):
    return NS(
        id="c-1",
        brand_name="브랜드",
        title="겨울 콜라보",
        start_date=kw.get("start", date(2026, 12, 28)),
        end_date=kw.get("end", date(2027, 1, 10)),
        participants=participants,
    )


def _part(status, store_name, *users):
    return NS(status=status, store=NS(name=store_name, members=[NS(user=u) for u in users]))


def test_mail_and_kakao_text():
    vals = cm.values(["카페 A", "카페 B"], _collab([]), AT)
    subject, text, html = cm.build_cancelled_email(vals, base="https://www.admix.co.kr", collab_id="c-1")
    assert subject == "[admix] <겨울 콜라보> 콜라보가 취소되었습니다"
    assert cm.LEAD in text and "- 매장명 : 카페 A, 카페 B" in text
    assert "- 콜라보 기간 : 12월 28일(월) ~ 1월 10일(일)" in text and "- 취소 일시 : 12월 10일(목) 15:40" in text
    assert 'href="https://www.admix.co.kr/partners/collabs/c-1"' in html and cm.LINK_LABEL in html
    assert "수신거부" not in text  # 안내 메일

    r = kt.render("collab_cancelled", vals, link_values={kt.V_COLLAB_ID.name: "c-1"})
    assert r.ad is False and r.button == cm.LINK_LABEL and r.path == "/partners/collabs/c-1"
    assert r.text.startswith(cm.LEAD) and "▶ 콜라보명 : 겨울 콜라보" in r.text and "(광고)" not in r.text
    assert len(r.text) <= kt.TEXT_MAX

    # 콜라보 기간이 없으면 그 줄은 빠진다.
    bare = cm.values(["카페"], _collab([], start=None, end=None), AT)
    assert "콜라보 기간" not in cm.build_cancelled_email(bare, base="https://x", collab_id="c-1")[1]


def test_only_confirmed_store_members_once():
    a = _user(1, email="a@x.com", phone="010-1111-2222")
    b = _user(2, email="b@x.com", phone="01033334444", sms=False)
    advertiser = _user(3, email="c@x.com", category="advertiser")
    gone = _user(4, email="d@x.com", status="withdrawn")
    c = _collab(
        [
            _part("confirmed", "카페 A", a, b, advertiser, gone),
            _part("confirmed", "카페 B", a),
            _part("requested", "카페 C", _user(5, email="e@x.com")),
            _part("declined", "카페 D", _user(6, email="f@x.com")),
        ]
    )
    people = cm.members(c)
    assert [(u.id, names) for u, names in people] == [(1, ["카페 A", "카페 B"]), (2, ["카페 A"])]


def test_notify_sends_mail_and_kakao(monkeypatch):
    a = _user(1, email="a@x.com", phone="010-1111-2222")
    b = _user(2, email="A@X.com", phone="01033334444", sms=False)  # 같은 주소 · 카톡 동의 안 함
    c = _collab([_part("confirmed", "카페 A", a), _part("confirmed", "카페 B", b)])

    started: list[tuple] = []

    class _Thread:
        def __init__(self, target, args, **_):
            started.append(args)

        def start(self):
            pass

    queued: list[tuple] = []
    monkeypatch.setattr(cm.threading, "Thread", _Thread)
    from src.services import partner_kakao

    monkeypatch.setattr(partner_kakao, "queue", lambda kind, jobs, **kw: queued.append((kind, jobs, kw)))
    cm.notify_cancelled(c, AT)

    (to, cid), = started
    assert cid == "c-1" and [e for e, _ in to] == ["a@x.com"] and to[0][1]["매장명"] == "카페 A"
    (kind, jobs, kw), = queued
    assert kind == "collab_cancelled" and kw == {"image_url": None, "ad": False}
    assert [j[0] for j in jobs] == [["01011112222"]] and jobs[0][3].endswith("/partners/collabs/c-1")


def test_no_confirmed_store_no_message(monkeypatch):
    from src.services import partner_kakao

    called: list = []
    monkeypatch.setattr(partner_kakao, "queue", lambda *a, **k: called.append(a))
    cm.notify_cancelled(_collab([_part("applied", "카페", _user(1, email="a@x.com"))]), AT)
    assert called == []
