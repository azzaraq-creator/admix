"""콜라보 사진 여러 장(107) · 회원 연결 매장만 신청 넣기 — 2026-11-30 사용자.
"설치, 점검별로 사진 여러 장 등록할 수 있게 해줘." / "회원이 연결 안 된 걸 선택해도 신청 안 되게 막아줘."
실제 postgres — test_collab_flow 의 임시 회원 · 매장 · 콜라보 준비를 그대로 쓴다."""
from __future__ import annotations

import io
import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile

from src.models.collab import CollabParticipant
from src.models.user import User
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def _file() -> UploadFile:
    return UploadFile(io.BytesIO(b"x"), filename="a.png")


def _joined(db: Session, partner: User) -> tuple[str, str]:
    ps.ensure_partner_code(db, partner)
    _agree(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    cs.admin_add_participant(db, c["id"], store.store_code)
    return c["id"], cs.admin_get(db, c["id"])["participants"][0]["id"]


def test_admin_photos_many_per_step(db: Session, partner: User, monkeypatch: pytest.MonkeyPatch):
    cid, pid = _joined(db, partner)
    n = iter(range(100))
    monkeypatch.setattr(cs.ps, "upload_image", lambda *a, **k: f"/uploads/collab/t{next(n)}.png")

    for _ in range(3):
        cs.admin_upload_photo(db, pid, "install", _file())
    cs.admin_upload_photo(db, pid, "check1", _file())
    photos = cs.admin_get(db, cid)["participants"][0]["photos"]
    assert [ph["step"] for ph in photos] == ["install", "install", "install", "check1"]
    assert [ph["url"] for ph in photos][:3] == [f"/uploads/collab/t{i}.png" for i in range(3)]

    # 한 단계 10장까지.
    for _ in range(cs.COLLAB_PHOTO_MAX_PER_STEP - 3):
        cs.admin_upload_photo(db, pid, "install", _file())
    with pytest.raises(HTTPException) as e:
        cs.admin_upload_photo(db, pid, "install", _file())
    assert e.value.status_code == 400

    # 한 장 지우면 다시 올릴 수 있다.
    first = cs.admin_get(db, cid)["participants"][0]["photos"][0]["id"]
    cs.admin_delete_photo(db, first)
    cs.admin_upload_photo(db, pid, "install", _file())


def test_store_photos_add_and_come_first(db: Session, partner: User):
    cid, pid = _joined(db, partner)
    p = db.get(CollabParticipant, uuid.UUID(pid))
    cs._save_photo(db, p, "check1", "/uploads/collab/admix1.png", "admix")
    cs._save_photo(db, p, "check1", "/uploads/collab/cafe1.png", "cafe")
    db.commit()
    # 매장 사진은 한 장씩 더해진다(바꾸기는 upload_photo replace) — admix 사진은 그대로.
    cs._save_photo(db, p, "check1", "/uploads/collab/cafe2.png", "cafe")
    db.commit()
    db.refresh(p)
    urls = sorted(ph.image_url for ph in p.photos)
    assert urls == ["/uploads/collab/admix1.png", "/uploads/collab/cafe1.png", "/uploads/collab/cafe2.png"]

    # 매장 화면엔 매장이 올린 사진(올린 순서)이 단계의 앞.
    view = cs.serialize_for_store(p.collab, p)
    assert [ph["thumb"] for ph in view["photos"]] == [
        "/uploads/collab/cafe1.png",
        "/uploads/collab/cafe2.png",
        "/uploads/collab/admix1.png",
    ]


def test_admin_add_needs_linked_member(db: Session, partner: User):
    c = _collab(db)
    lonely = _store(db)  # 연결 회원 없음
    with pytest.raises(HTTPException) as e:
        cs.admin_add_participant(db, c["id"], lonely.store_code)
    assert e.value.status_code == 400
    assert cs.admin_get(db, c["id"])["participants"] == []
