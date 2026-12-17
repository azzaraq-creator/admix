"""의뢰서 설정 — 업종별 추천(업종 이름 + 누르면 골라 줄 기본안).

광고주 의뢰서 · 관리자 의뢰서 작성 화면이 같은 목록을 쓴다. 업종은 의뢰서에 저장하지 않는다(누르면 기본안만 골라 줌).
"""
from __future__ import annotations

import uuid

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from src.models.collab_request_setting import CollabRequestSetting

# 콜라보 기본안 키 — 화면 lib/advertiserPreview BaseItem 과 같은 순서.
BASE_ITEMS = ("promo", "consumable", "goods", "display", "menu", "space")
MAX_PRESETS = 20
LABEL_MAX = 20

DEFAULT_INDUSTRY_PRESETS: list[dict] = [
    {"id": "beauty", "label": "뷰티", "items": ["promo", "consumable", "goods"]},
    {"id": "perfume", "label": "향수", "items": ["consumable", "goods", "display"]},
    {"id": "food", "label": "요리", "items": ["goods", "menu"]},
]


def _bad(msg: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)


def get_industry_presets(db: Session) -> list[dict]:
    row = db.get(CollabRequestSetting, 1)
    if row is None or row.industry_presets is None:
        return [dict(p, items=list(p["items"])) for p in DEFAULT_INDUSTRY_PRESETS]
    return row.industry_presets


def _clean(presets: list[dict]) -> list[dict]:
    if len(presets) > MAX_PRESETS:
        raise _bad(f"업종은 {MAX_PRESETS}개까지 등록할 수 있습니다.")
    out: list[dict] = []
    labels: set[str] = set()
    ids: set[str] = set()
    for p in presets:
        label = " ".join(str(p.get("label") or "").split())
        if not label:
            raise _bad("업종 이름을 입력해 주시기 바랍니다.")
        if len(label) > LABEL_MAX:
            raise _bad(f"업종 이름은 {LABEL_MAX}자까지 입력할 수 있습니다.")
        if label in labels:
            raise _bad(f"같은 업종 이름이 있습니다: {label}")
        picked = set(p.get("items") or [])
        unknown = picked - set(BASE_ITEMS)
        if unknown:
            raise _bad("알 수 없는 기본안이 있습니다.")
        if not picked:
            raise _bad(f"{label}: 기본안을 1개 이상 선택해 주시기 바랍니다.")
        pid = str(p.get("id") or "").strip()[:40]
        if not pid or pid in ids:
            pid = uuid.uuid4().hex[:8]
        labels.add(label)
        ids.add(pid)
        out.append({"id": pid, "label": label, "items": [k for k in BASE_ITEMS if k in picked]})
    return out


def set_industry_presets(db: Session, presets: list[dict]) -> list[dict]:
    """목록 전체를 바꾼다 — 순서도 받은 그대로. 기본안은 BASE_ITEMS 순서로 맞춘다."""
    cleaned = _clean(presets)
    row = db.get(CollabRequestSetting, 1) or CollabRequestSetting(id=1)
    row.industry_presets = cleaned
    db.add(row)
    db.commit()
    return cleaned
