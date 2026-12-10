"""메일 상황별 템플릿(124) — 어드민 메일 · 카카오톡 메뉴에서 고친다.

상황(key)마다 한 줄. 칸이 비어 있으면(NULL) 메일 모듈 상수로 만든 기본을 쓴다.
body 는 에디터(Tiptap) 문서 JSON — 서버가 메일 HTML · 글 본문으로 그린다(mail_doc). 로고 · 광고 메일 수신거부 바닥글은 코드가 붙인다.
button_style = {style: gradient | solid, color, from, via, to, shape: pill | rounded}.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class MailTemplate(Base):
    __tablename__ = "mail_template"

    key = Column(String(40), primary_key=True)
    subject = Column(String(200), nullable=True)
    body = Column(JSONB, nullable=True)
    button = Column(String(40), nullable=True)
    button_style = Column(JSONB, nullable=True)
    # 끄면 그 상황엔 메일을 보내지 않는다(카카오톡은 따로).
    enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    # 광고 메일인지 — NULL = 상황 기본. 광고면 제목 "(광고)" · 수신거부 바닥글 · 마케팅 이메일 동의 회원에게만.
    ad = Column(Boolean, nullable=True)
    updated_by = Column(UUID(as_uuid=True), ForeignKey("admin.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)
