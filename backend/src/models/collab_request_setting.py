"""의뢰서 설정 한 줄(id=1, 131) — 어드민 콜라보 의뢰 메뉴에서 고친다.

industry_presets: [{id, label, items}] — 의뢰서 "업종별 추천" 칩. 누르면 items(기본안 키)를 골라 준다. NULL = 코드의 기본 목록.
"""
from __future__ import annotations

from sqlalchemy import Column, DateTime, Integer
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.sql import func

from src.database import Base


class CollabRequestSetting(Base):
    __tablename__ = "collab_request_setting"

    id = Column(Integer, primary_key=True)
    industry_presets = Column(JSONB, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
