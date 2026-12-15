"""방문 안내 — 어드민이 설치 · 철수 방문(n일 이내)을 보내면 그 매장의 회원에게 메일 · 카카오톡."""
from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace as NS

import pytest

from src.services import collab_visit_mail as vm
from src.services import kakao_template_service as kt
from src.services import mail_template_service as mt

AT = datetime(2026, 12, 12, 15, 0, tzinfo=timezone.utc)  # 12월 13일(일) 00:00 KST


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


C = NS(id="c-1", brand_name="브랜드", title="겨울 콜라보")


def _part(store_name, *users, status="confirmed", at=AT):
    return NS(
        status=status,
        install_visit_at=at,
        removal_visit_at=at,
        store=NS(name=store_name, members=[NS(user=u) for u in users]),
    )


@pytest.mark.parametrize(
    ("kind", "subject", "row"),
    [
        ("install", "[admix] <겨울 콜라보> 설치 방문 안내", "설치 방문"),
        ("removal", "[admix] <겨울 콜라보> 철수 · 회수 방문 안내", "철수 · 회수 방문"),
    ],
)
def test_mail_and_kakao_text(monkeypatch, kind, subject, row):
    assert vm.schedule_text(3, AT) == "3일 이내, 12월 13일(일)까지"
    copy = vm.COPY[kind]
    vals = vm.values(["카페 A"], C, 3, AT)
    got, text, html = vm.build_email(kind, vals, base="https://www.admix.co.kr", collab_id="c-1")
    assert got == subject
    assert copy.lead in text and f"- {row} : 3일 이내, 12월 13일(일)까지" in text
    assert 'href="https://www.admix.co.kr/partners/collabs/c-1"' in html and copy.link_label in html
    assert "수신거부" not in text  # 안내 메일

    r = kt.render(copy.key, vals, link_values={kt.V_COLLAB_ID.name: "c-1"})
    assert r.alimtalk == kt.ALIMTALK[copy.key].template_id and r.ad is False
    assert r.variables["#{방문일정}"] == "3일 이내, 12월 13일(일)까지" and r.variables["#{콜라보ID}"] == "c-1"

    monkeypatch.setattr(kt, "ALIMTALK", {})  # 알림톡 템플릿이 없으면 브랜드메시지 기본 문구
    r = kt.render(copy.key, vals, link_values={kt.V_COLLAB_ID.name: "c-1"})
    assert r.ad is False and r.button == copy.link_label and r.path == "/partners/collabs/c-1"
    assert r.text.startswith(copy.lead) and f"▶ {row} : 3일 이내, 12월 13일(일)까지" in r.text
    assert "(광고)" not in r.text and len(r.text) <= kt.TEXT_MAX


def test_members_group_by_user_and_days():
    a = _user(1, email="a@x.com")
    b = _user(2, email="b@x.com")
    sent = [
        (_part("카페 A", a, b, _user(3, category="advertiser"), _user(4, status="withdrawn")), 3),
        (_part("카페 B", a), 3),
        (_part("카페 C", a), 5),
        (_part("카페 D", _user(5), status="cancelled"), 3),
    ]
    got = [(u.id, names, days) for u, names, days, _ in vm.members("install", sent)]
    assert got == [(1, ["카페 A", "카페 B"], 3), (2, ["카페 A"], 3), (1, ["카페 C"], 5)]
    # 그 종류 안내가 없는 매장은 뺀다.
    none = _part("카페 E", a)
    none.removal_visit_at = None
    assert vm.members("removal", [(none, 3)]) == []


def test_notify_sends_mail_and_kakao(monkeypatch):
    a = _user(1, email="a@x.com", phone="010-1111-2222")
    b = _user(2, email="A@X.com", phone="01033334444", sms=False)  # 같은 주소 · 마케팅 동의 안 함

    started: list[tuple] = []

    class _Thread:
        def __init__(self, target, args, **_):
            started.append(args)

        def start(self):
            pass

    queued: list[tuple] = []
    monkeypatch.setattr(vm.threading, "Thread", _Thread)
    from src.services import partner_kakao

    monkeypatch.setattr(partner_kakao, "queue_rendered", lambda kind, items: queued.append((kind, items)))
    vm.notify(C, "removal", [(_part("카페 A", a), 3), (_part("카페 B", b), 3)])

    (kind, to, cid), = started
    assert kind == "removal" and cid == "c-1" and [e for e, _ in to] == ["a@x.com"] and to[0][1]["매장명"] == "카페 A"
    (key, items), = queued
    # 알림톡은 정보성이라 마케팅 동의와 상관없이 간다.
    assert key == "removal_visit" and [phones for phones, _ in items] == [["01011112222"], ["01033334444"]]
    assert items[0][1].alimtalk == kt.ALIMTALK["removal_visit"].template_id


def test_turned_off_kakao_not_sent(monkeypatch):
    from src.services import partner_kakao

    monkeypatch.setattr(kt, "render", lambda *a, **k: None)
    monkeypatch.setattr(vm.threading, "Thread", lambda **k: NS(start=lambda: None))
    queued: list = []
    monkeypatch.setattr(partner_kakao, "queue_rendered", lambda *a, **k: queued.append(a))
    vm.notify(C, "install", [(_part("카페", _user(1, email="a@x.com", phone="01011112222")), 3)])
    assert queued == []
