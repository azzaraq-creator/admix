"""SMTP 이메일 발송 유틸 (STARTTLS).

Gmail 앱 비밀번호 등 SMTP 자격증명은 config(.env)에서 읽는다.
SMTP 미설정 시 발송을 건너뛰고 False 반환(요청은 실패시키지 않음).
"""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage
from email.utils import formataddr, parseaddr

from src.config import get_settings

logger = logging.getLogger(__name__)


# 보낸 사람 칸에 주소만 있으면 받은 편지함에 주소 앞부분이 이름처럼 보인다 — 이름이 없으면 이걸 붙인다.
SENDER_NAME = "admix"


def sender_header(raw: str) -> str:
    name, addr = parseaddr(raw)
    return formataddr((name or SENDER_NAME, addr)) if addr else raw


def send_email(
    to: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
    headers: dict[str, str] | None = None,
) -> bool:
    """headers — 메일 머리에 더 붙일 칸(광고 메일의 List-Unsubscribe 등)."""
    s = get_settings()
    if not s.smtp_host or not s.smtp_user:
        logger.warning("SMTP 미설정 — 이메일 발송 생략 (to=%s, subject=%s)", to, subject)
        return False

    msg = build_message(s.smtp_from or s.smtp_user, to, subject, text_body, html_body, headers)
    try:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=10) as server:
            server.starttls()
            server.login(s.smtp_user, s.smtp_password)
            server.send_message(msg)
        return True
    except Exception:
        logger.exception("이메일 발송 실패 (to=%s)", to)
        return False


def build_message(
    sender: str,
    to: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
    headers: dict[str, str] | None = None,
) -> EmailMessage:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender_header(sender)
    msg["To"] = to
    msg.set_content(text_body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")
    if headers:
        # 긴 주소(List-Unsubscribe)는 78자 접기에 걸리면 =?utf-8?q?…?= 로 바뀌어 메일 앱이 못 읽는다 — 머리 줄 한도(998)까지 한 줄로.
        # 본문을 넣은 뒤에 바꾼다(먼저 바꾸면 본문 인코딩까지 긴 줄 기준으로 달라진다).
        msg.policy = msg.policy.clone(max_line_length=998)
        for key, value in headers.items():
            msg[key] = value
    return msg
