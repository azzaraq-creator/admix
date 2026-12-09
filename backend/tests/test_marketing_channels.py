"""마케팅 정보 받을 방법(알림톡 · 이메일, 083) — auth_service.set_marketing 규칙. 알림톡은 제휴사만, 다른 회원은 이메일만."""
from __future__ import annotations

import pytest
from fastapi import HTTPException

from src.models.user import User
from src.services.auth_service import set_marketing


def _user(**kw) -> User:
    # 받을 방법을 고르는 건 제휴사 — 따로 정하지 않으면 제휴사로 본다.
    kw.setdefault("member_category", "partner")
    return User(login_id="m@test.local", email="m@test.local", **kw)


def test_consent_without_channels_means_both():
    # 가입 · admix 내 정보처럼 방법 없이 동의만 켜면 둘 다 받는다.
    u = _user(marketing_consent=False, marketing_sms=False, marketing_email=False)
    set_marketing(u, True)
    assert u.marketing_consent and u.marketing_sms and u.marketing_email
    # 새 회원(값이 아직 없을 때)도 같다.
    fresh = _user()
    set_marketing(fresh, True)
    assert fresh.marketing_sms and fresh.marketing_email


def test_pick_one_channel_and_keep_on_withdraw():
    u = _user(marketing_consent=False, marketing_sms=False, marketing_email=False)
    set_marketing(u, True, sms=False, email=True)
    assert (u.marketing_sms, u.marketing_email) == (False, True)
    # 동의를 끄면 고른 방법은 그대로 두었다가 다시 켤 때 쓴다.
    set_marketing(u, False)
    assert not u.marketing_consent and (u.marketing_sms, u.marketing_email) == (False, True)
    set_marketing(u, True)
    assert (u.marketing_sms, u.marketing_email) == (False, True)


def test_consent_with_no_channel_is_rejected():
    u = _user(marketing_consent=True, marketing_sms=True, marketing_email=False)
    with pytest.raises(HTTPException):
        set_marketing(u, None, sms=False)
    # 동의를 끈 상태에선 둘 다 꺼도 된다.
    off = _user(marketing_consent=False, marketing_sms=True, marketing_email=True)
    set_marketing(off, None, sms=False, email=False)
    assert not off.marketing_sms and not off.marketing_email


def test_non_partner_gets_email_only():
    # 제휴사 말고는 알림톡이 없다 — 동의만 켜도, 알림톡을 보내도 이메일 하나.
    u = _user(member_category="advertiser", marketing_consent=False, marketing_sms=False, marketing_email=False)
    set_marketing(u, True)
    assert u.marketing_consent and (u.marketing_sms, u.marketing_email) == (False, True)
    set_marketing(u, True, sms=True, email=True)
    assert (u.marketing_sms, u.marketing_email) == (False, True)
    # 예전 값(알림톡 켜짐)은 내 정보를 저장할 때 꺼진다.
    old = _user(member_category="advertiser", marketing_consent=True, marketing_sms=True, marketing_email=False)
    set_marketing(old, None)
    assert (old.marketing_sms, old.marketing_email) == (False, True)
    # 동의를 끄면 이메일 값은 그대로 둔다.
    set_marketing(u, False)
    assert not u.marketing_consent and (u.marketing_sms, u.marketing_email) == (False, True)
    # 일반 · 대행사 · 매체사도 같다.
    for category in ("general", "agency", "media_owner"):
        m = _user(member_category=category, marketing_consent=False)
        set_marketing(m, True)
        assert (m.marketing_sms, m.marketing_email) == (False, True)
    # 제휴사는 그대로 둘 다.
    p = _user(member_category="partner", marketing_consent=False)
    set_marketing(p, True)
    assert p.marketing_sms and p.marketing_email
