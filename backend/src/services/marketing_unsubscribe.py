"""광고 메일 수신거부 — 메일 속 [수신거부] 링크 · 메일 앱의 "구독 취소"(List-Unsubscribe 한 번 누르기).

링크엔 받는 주소와 서명만 담는다(로그인 없이 누르는 링크라 회원 ID 대신 주소, 서명이 맞아야 바꾼다).
누르면 그 주소를 쓰는 회원 모두 마케팅 이메일을 끈다. 카카오톡도 받고 있으면 동의는 그대로, 아니면 동의도 끈다
(동의를 켠 채 받을 방법이 하나도 없으면 안 된다 — auth_service.set_marketing).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
from urllib.parse import quote

from sqlalchemy import func
from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.user import User

# 프런트 www 주소의 수신거부 화면(누르는 링크) · 메일 앱이 바로 POST 하는 주소(프런트가 API로 넘긴다).
PAGE_PATH = "/unsubscribe"
ONE_CLICK_PATH = "/api/unsubscribe"


def _key() -> bytes:
    return hashlib.sha256(f"{get_settings().jwt_access_secret}:marketing-unsubscribe".encode()).digest()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_token(email: str) -> str:
    addr = email.strip().lower().encode()
    sig = hmac.new(_key(), addr, hashlib.sha256).digest()[:16]
    return f"{_b64(addr)}.{_b64(sig)}"


def email_of(token: str) -> str | None:
    """서명이 맞으면 주소, 아니면 None."""
    try:
        head, sig = token.split(".", 1)
        addr = _unb64(head)
        ok = hmac.compare_digest(_unb64(sig), hmac.new(_key(), addr, hashlib.sha256).digest()[:16])
        return addr.decode() if ok and addr else None
    except (ValueError, UnicodeDecodeError):
        return None


def page_link(base: str, email: str) -> str:
    return f"{base}{PAGE_PATH}?t={quote(make_token(email))}" if base else ""


def one_click_link(base: str, email: str) -> str:
    return f"{base}{ONE_CLICK_PATH}?t={quote(make_token(email))}" if base else ""


def mask(email: str) -> str:
    """화면에 보일 주소 — 앞 두 글자만(ab***@gmail.com)."""
    local, _, domain = email.partition("@")
    return f"{local[:2]}***@{domain}" if domain else "***"


def _members(db: Session, email: str) -> list[User]:
    return db.query(User).filter(func.lower(func.trim(User.email)) == email).all()


def subscribed(db: Session, email: str) -> bool:
    # 탈퇴를 신청한(유예 중) 회원에겐 광고를 보내지 않는다 — 동의 값은 복구할 때를 위해 그대로 둔다.
    return any(
        u.marketing_consent and u.marketing_email and u.status != "withdrawing" for u in _members(db, email)
    )


def unsubscribe(db: Session, email: str) -> int:
    """그 주소를 쓰는 회원의 마케팅 이메일을 끈다. 바뀐 회원 수."""
    changed = 0
    for u in _members(db, email):
        before = (u.marketing_email, u.marketing_consent)
        u.marketing_email = False
        if not u.marketing_sms:
            u.marketing_consent = False
        changed += (u.marketing_email, u.marketing_consent) != before
    db.commit()
    return changed
