"""관리자 리프레시 토큰 모델 — admin 자동로그인/세션 유지용.

user.RefreshToken 과 같은 회전 · 폐기이나 FK 는 admin 을 향하고, 재사용을 찾으면 계정 전체가 아니라
그 로그인 묶음(family_id)만 끊는다(admin_service.rotate_admin_refresh_token).
원본 토큰은 저장하지 않고 SHA-256 해시만 저장.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AdminRefreshToken(Base):
    __tablename__ = "admin_refresh_tokens"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    token = Column(String(512), nullable=False, unique=True, index=True)
    admin_id = Column(
        UUID(as_uuid=True), ForeignKey("admin.id", ondelete="CASCADE"), nullable=False
    )
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked = Column(Boolean, nullable=False, default=False)
    # 로그인 한 번 = 한 묶음 — 열쇠를 바꿔도 이어받는다. 재사용을 찾으면 이 묶음만 끊는다(116).
    family_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    # 새 열쇠로 바꾼 때 — 로그아웃 · 묶음 끊기로 폐기된 열쇠는 비어 있다(116).
    rotated_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    admin = relationship("Admin", back_populates="refresh_tokens")
