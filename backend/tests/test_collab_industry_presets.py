"""의뢰서 업종별 추천 — 비어 있으면 코드 기본 목록, 관리자가 저장하면 그 목록(순서 · 기본안 순서 맞춤 · 검사)."""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab_request_setting import CollabRequestSetting
from src.services import collab_request_setting_service as svc
from tests.test_collab_flow import db  # noqa: F401


@pytest.fixture
def keep_setting(db: Session):  # noqa: F811
    row = db.get(CollabRequestSetting, 1)
    before = None if row is None else row.industry_presets
    yield
    db.rollback()
    row = db.get(CollabRequestSetting, 1)
    if before is None:
        if row is not None:
            db.delete(row)
    else:
        row.industry_presets = before
    db.commit()


def test_default_then_save(db: Session, keep_setting):  # noqa: F811
    row = db.get(CollabRequestSetting, 1)
    if row is not None:
        db.delete(row)
        db.commit()
    assert [p["label"] for p in svc.get_industry_presets(db)] == ["뷰티", "향수", "요리"]

    saved = svc.set_industry_presets(
        db,
        [
            {"id": "food", "label": " 요리 ", "items": ["menu", "goods"]},
            {"id": None, "label": "패션", "items": ["space", "promo"]},
        ],
    )
    assert [p["label"] for p in saved] == ["요리", "패션"]
    assert saved[0] == {"id": "food", "label": "요리", "items": ["goods", "menu"]}
    assert saved[1]["id"] and saved[1]["items"] == ["promo", "space"]
    assert svc.get_industry_presets(db) == saved

    assert svc.set_industry_presets(db, []) == []
    assert svc.get_industry_presets(db) == []


@pytest.mark.parametrize(
    "presets",
    [
        [{"label": "", "items": ["promo"]}],
        [{"label": "뷰티", "items": []}],
        [{"label": "뷰티", "items": ["nope"]}],
        [{"label": "뷰티", "items": ["promo"]}, {"label": "뷰티", "items": ["goods"]}],
    ],
)
def test_rejects_bad(db: Session, keep_setting, presets):  # noqa: F811
    with pytest.raises(HTTPException):
        svc.set_industry_presets(db, presets)
