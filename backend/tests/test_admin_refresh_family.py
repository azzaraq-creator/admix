"""관리자 열쇠 바꾸기(116) — 탭 여럿이 거의 동시에 바꿔도 끊지 않고, 재사용을 찾으면 그 로그인 묶음만 끊는다.
실제 postgres — 임시 관리자를 만들고 끝나면 지운다(열쇠는 관리자와 함께 지워진다)."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.admin import Admin
from src.models.admin_refresh_token import AdminRefreshToken
from src.services import admin_service as svc
from src.utils.security import hash_token
from tests.test_collab_flow import db  # noqa: F401 — fixture


@pytest.fixture
def admin(db: Session):  # noqa: F811
    a = Admin(email=f"refresh-test-{uuid.uuid4().hex[:12]}@test.local", status="active")
    db.add(a)
    db.commit()
    try:
        yield a
    finally:
        db.rollback()
        db.delete(db.get(Admin, a.id))
        db.commit()


def _row(db: Session, refresh: str) -> AdminRefreshToken:
    db.expire_all()
    return db.query(AdminRefreshToken).filter(AdminRefreshToken.token == hash_token(refresh)).one()


def _rotate(db: Session, refresh: str) -> str:
    return svc.rotate_admin_refresh_token(db, refresh)[1]


def _fails(db: Session, refresh: str) -> int:
    with pytest.raises(HTTPException) as e:
        svc.rotate_admin_refresh_token(db, refresh)
    db.rollback()
    return e.value.status_code


def _alive(db: Session, refresh: str) -> bool:
    return not _row(db, refresh).revoked


def test_rotation_keeps_family_and_remember(db: Session, admin: Admin):  # noqa: F811
    _, r1 = svc.issue_admin_tokens(db, admin, remember=True)
    r2 = _rotate(db, r1)
    old, new = _row(db, r1), _row(db, r2)
    assert old.revoked and old.rotated_at is not None
    assert not new.revoked and new.family_id == old.family_id
    # 자동 로그인(30일)은 바꿔도 이어진다.
    assert new.expires_at - new.created_at > timedelta(days=29)


def test_tabs_racing_same_key_are_not_logged_out(db: Session, admin: Admin):  # noqa: F811
    _, r1 = svc.issue_admin_tokens(db, admin, remember=True)
    _, other_device = svc.issue_admin_tokens(db, admin, remember=True)
    r2 = _rotate(db, r1)
    # 다른 탭이 같은 옛 열쇠로 곧바로 — 끊지 않고 같은 묶음에 새 열쇠를 하나 더.
    r2b = _rotate(db, r1)
    assert _alive(db, r2) and _alive(db, r2b) and _alive(db, other_device)
    assert _row(db, r2b).family_id == _row(db, r1).family_id


def test_old_key_reuse_cuts_only_that_login(db: Session, admin: Admin):  # noqa: F811
    _, r1 = svc.issue_admin_tokens(db, admin, remember=True)
    _, other_device = svc.issue_admin_tokens(db, admin, remember=True)
    r2 = _rotate(db, r1)
    row = _row(db, r1)
    row.rotated_at = datetime.now(timezone.utc) - svc.ADMIN_REFRESH_REUSE_GRACE - timedelta(seconds=1)
    db.commit()
    # 바꾼 지 오래된 열쇠가 다시 옴 → 그 로그인 묶음만 끊는다.
    assert _fails(db, r1) == 401
    assert not _alive(db, r2)
    assert _alive(db, other_device)
    # 끊긴 묶음의 열쇠가 또 와도 다른 기기는 건드리지 않는다(기기끼리 서로 끊기 되풀이 막기).
    assert _fails(db, r2) == 401
    assert _alive(db, other_device)
    assert _rotate(db, other_device)


def test_logout_cuts_family_without_touching_others(db: Session, admin: Admin):  # noqa: F811
    _, r1 = svc.issue_admin_tokens(db, admin, remember=False)
    _, other_device = svc.issue_admin_tokens(db, admin, remember=False)
    r2 = _rotate(db, r1)
    r2b = _rotate(db, r1)
    svc.revoke_admin_refresh_token(db, r2)
    assert not _alive(db, r2) and not _alive(db, r2b)
    # 로그아웃한 열쇠 · 막 바꾼 옛 열쇠 모두 다시 쓸 수 없다(묶음이 끊겼으니 봐주지 않는다).
    assert _fails(db, r2) == 401
    assert _fails(db, r1) == 401
    assert _alive(db, other_device)
    # 자동 로그인 안 함(1일)도 바꿔서 이어진다.
    assert _row(db, other_device).expires_at - _row(db, other_device).created_at < timedelta(days=2)


def test_legacy_rows_without_family(db: Session, admin: Admin):  # noqa: F811
    """116 전에 만든 열쇠(묶음 없음)도 바꿀 수 있고, 그 뒤로는 묶음을 갖는다."""
    _, r1 = svc.issue_admin_tokens(db, admin, remember=True)
    row = _row(db, r1)
    row.family_id = None
    db.commit()
    r2 = _rotate(db, r1)
    assert _row(db, r2).family_id == _row(db, r1).id


def test_inactive_admin_cannot_rotate(db: Session, admin: Admin):  # noqa: F811
    _, r1 = svc.issue_admin_tokens(db, admin)
    admin.status = "inactive"
    db.commit()
    assert _fails(db, r1) == 403


def test_truly_simultaneous_rotations(db: Session, admin: Admin):  # noqa: F811
    """같은 열쇠로 두 요청이 같은 순간에 — 하나가 바꾸는 동안 다른 하나는 기다렸다가 막 바꾼 열쇠로 보고 새 열쇠를 받는다."""
    from concurrent.futures import ThreadPoolExecutor

    from src.database import SessionLocal

    _, r1 = svc.issue_admin_tokens(db, admin, remember=True)

    def go(_: int) -> int:
        s = SessionLocal()
        try:
            svc.rotate_admin_refresh_token(s, r1)
            return 200
        except HTTPException as e:
            return e.status_code
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        assert list(pool.map(go, range(4))) == [200] * 4
    db.expire_all()
    family = _row(db, r1).family_id
    live = db.query(AdminRefreshToken).filter(AdminRefreshToken.family_id == family, AdminRefreshToken.revoked == False)  # noqa: E712
    assert live.count() == 4
