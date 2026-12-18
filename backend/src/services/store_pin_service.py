"""광고주 매장 고정(132) — 매장 찾기 · 의뢰서 지정 매장 목록 맨 위에 둘 매장(최근에 고정한 순, 개수 제한 없음)."""
from __future__ import annotations

import uuid

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.models.collab_store_pin import CollabStorePin
from src.models.media_master import Media
from src.models.partners_store import PARTNERS_MEDIA_CATEGORY
from src.models.user import User


def ensure_advertiser(user: User) -> User:
    if user.member_category != "advertiser":
        raise HTTPException(status_code=403, detail="광고주 회원만 매장을 고정할 수 있습니다.")
    return user


def list_pin_ids(db: Session, member_id: uuid.UUID) -> list[str]:
    """고정한 매장의 매체 ID — 최근에 고정한 순."""
    rows = (
        db.query(CollabStorePin.media_id)
        .filter(CollabStorePin.member_id == member_id)
        .order_by(CollabStorePin.created_at.desc(), CollabStorePin.media_id)
        .all()
    )
    return [r[0] for r in rows]


def add_pin(db: Session, member_id: uuid.UUID, media_id: str) -> bool:
    """고정. 콜라보 매장이 아니면 False. 이미 고정했으면 그대로 둔다(멱등)."""
    media = db.get(Media, media_id)
    if media is None or media.category_large != PARTNERS_MEDIA_CATEGORY:
        return False
    exists = (
        db.query(CollabStorePin.id)
        .filter(CollabStorePin.member_id == member_id, CollabStorePin.media_id == media_id)
        .first()
    )
    if exists:
        return True
    db.add(CollabStorePin(member_id=member_id, media_id=media_id))
    try:
        db.commit()
    except IntegrityError:
        # 거의 동시에 두 번 누른 경우 — 이미 고정된 것으로 본다.
        db.rollback()
    return True


def remove_pin(db: Session, member_id: uuid.UUID, media_id: str) -> None:
    """고정 풀기. 고정돼 있지 않아도 성공으로 본다(멱등)."""
    db.query(CollabStorePin).filter(
        CollabStorePin.member_id == member_id, CollabStorePin.media_id == media_id
    ).delete(synchronize_session=False)
    db.commit()
