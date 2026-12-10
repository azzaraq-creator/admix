"""제휴사 카카오톡(브랜드메시지) 상황별 템플릿(124) — 어드민 메일 · 카카오톡 메뉴에서 고친다.

상황(key)마다 한 줄. 본문 · 버튼 이름 · 사진 방식이 비어 있으면 코드의 기본 문구를 쓴다(기본 문구는 같은 안내 메일 상수에서 만든다).
모든 상황에 똑같이 붙는 첫 줄 · 맺음말은 kakao_setting.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class KakaoTemplate(Base):
    __tablename__ = "kakao_template"

    key = Column(String(40), primary_key=True)
    # 끄면 그 상황엔 카카오톡을 보내지 않는다(메일은 그대로).
    enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    # #{변수} 가 든 본문 — 광고면 첫 줄 · 수신거부 · 문의 줄은 코드가 붙인다. NULL = 기본 문구.
    body = Column(Text, nullable=True)
    button = Column(String(14), nullable=True)
    # 광고 메시지인지 — 광고면 "(광고)" 첫 줄 · 수신거부 줄이 붙고 밤(20:50 ~ 08:00)엔 08:00 에 보낸다. NULL = 기본.
    ad = Column(Boolean, nullable=True)
    # none(글만) / brand(콜라보 브랜드 사진) / upload(올린 사진 하나). NULL = 기본.
    image_mode = Column(String(10), nullable=True)
    # upload 일 때 — 브랜드메시지 규격(2:1 ~ 3:4, 가로 800 이하 JPEG)으로 맞춰 저장한 사진.
    image_url = Column(String(500), nullable=True)
    updated_by = Column(UUID(as_uuid=True), ForeignKey("admin.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)


class KakaoSetting(Base):
    """카카오톡 전체 설정 — head(광고 첫 줄) · opt_out(광고 수신거부 줄) · contact(광고 문의 줄). 줄이 없으면 코드 기본."""

    __tablename__ = "kakao_setting"

    key = Column(String(40), primary_key=True)
    value = Column(Text, nullable=False)
    updated_by = Column(UUID(as_uuid=True), ForeignKey("admin.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)
