"""광고주 매장 고정 — 매장 찾기 · 의뢰서 지정 매장 목록에서 고정한 매장을 맨 위에(최근에 고정한 순).

media_id 는 매장 찾기 카드의 매체 ID(CF-0001) — 영업 기록이 협업 확정돼 매장이 되어도 같은 ID를 이어받아 고정이 남는다.
개수 제한 없음. 같은 회원이 같은 매장을 두 번 고정하지 않도록 (member_id, media_id) 유니크.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CollabStorePin(Base):
    __tablename__ = "collab_store_pin"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    member_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    media_id = Column(
        String(20),
        ForeignKey("media.media_id", ondelete="CASCADE"),
        nullable=False,
    )
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("member_id", "media_id", name="uq_collab_store_pin_member_media"),
    )
