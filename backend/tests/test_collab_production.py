"""admix 제작 항목 기록 · 시안 · 과정 · 완료 사진(115).
실제 postgres — test_collab_flow 의 임시 회원 · 콜라보 준비를 그대로 쓴다(테스트브랜드 콜라보는 partner 픽스처가 지운다)."""
from __future__ import annotations

import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile

from src.models.collab import Collab
from src.models.collab_contract import CollabDeal
from src.models.user import User
from src.services import collab_contract_service as cc
from src.services import collab_production_service as cp
from tests.test_collab_applicant_pick import _recruiting
from tests.test_collab_flow import _collab, db, partner  # noqa: F401 — 픽스처
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user


def _file() -> UploadFile:
    return UploadFile(io.BytesIO(b"x"), filename="a.png")


def _made(db: Session) -> str:
    cid = _collab(db)["id"]
    c = db.get(Collab, cid)
    c.items = [
        {"label": "브랜딩 소모품", "note": "컵홀더", "prep": "admix"},
        {"label": "브랜드 굿즈", "note": "", "prep": "admix"},
        {"label": "샘플링", "note": "1인 1개", "prep": "ready"},
    ]
    db.commit()
    return cid


def _deal(db: Session, cid: str) -> CollabDeal:
    db.expire_all()
    return db.get(CollabDeal, db.get(Collab, cid).id)


def test_items_and_overall(db: Session, partner: User):  # noqa: ARG001 — 지우기는 partner 픽스처가
    cid = _made(db)
    v = cp.admin_get(db, cid)
    # admix 항목만, 이름은 조건이 있으면 조건 · 진행 항목 이름은 kind 로.
    assert [(i["label"], i["kind"]) for i in v["items"]] == [("컵홀더", "브랜딩 소모품"), ("브랜드 굿즈", None)]
    assert v["needed"] and v["paidAt"] is None and v["startedAt"] is None

    # 입금 확인 전엔 기록 · 사진 모두 막는다.
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "start", "인쇄소")
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        cp.admin_upload(db, cid, "컵홀더", "draft", _file(), "관리자")
    assert e.value.status_code == 409

    db.add(CollabDeal(collab_id=db.get(Collab, cid).id, paid_at=datetime.now(timezone.utc)))
    db.commit()

    # 없는 항목 · 모르는 동작.
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "없는 항목", "start")
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "jump")
    assert e.value.status_code == 400
    # 시작 전엔 메모만 고칠 수 없다.
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "note", "고침")
    assert e.value.status_code == 409

    # 할 일 "제작 시작"은 항목마다 — 시작하면 하나씩 준다.
    assert cc._deal_view(db, db.get(Collab, cid))["production"]["todo"] == 2

    # 하나 시작하면 콜라보 전체도 시작 — 어떻게 시작했는지 메모가 남는다.
    v = cp.admin_act(db, cid, "컵홀더", "start", "  OO인쇄 500장 발주  ")
    cup = v["items"][0]
    assert cup["startNote"] == "OO인쇄 500장 발주" and cup["startedAt"] and cup["doneAt"] is None
    assert v["startedAt"] == cup["startedAt"] and v["doneAt"] is None
    assert cc._deal_view(db, db.get(Collab, cid))["production"]["todo"] == 1
    v = cp.admin_act(db, cid, "컵홀더", "note", "OO인쇄 600장 발주")
    assert v["items"][0]["startNote"] == "OO인쇄 600장 발주" and v["items"][0]["startedAt"] == cup["startedAt"]

    # 하나만 끝나면 전체는 아직 — 모두 끝나야 완료(시작 안 한 항목을 완료하면 시작도 같이).
    v = cp.admin_act(db, cid, "컵홀더", "done")
    assert v["items"][0]["doneAt"] and v["doneAt"] is None
    v = cp.admin_act(db, cid, "브랜드 굿즈", "done")
    assert v["items"][1]["startedAt"] and v["doneAt"]
    assert _deal(db, cid).production_done_at is not None

    # 완료 되돌리기 → 전체 완료도 풀린다. 시작 되돌리기 → 시작 기록이 비면 전체 시작도.
    v = cp.admin_act(db, cid, "브랜드 굿즈", "undone")
    assert v["items"][1]["doneAt"] is None and v["doneAt"] is None
    cp.admin_act(db, cid, "브랜드 굿즈", "reset")
    v = cp.admin_act(db, cid, "컵홀더", "reset")
    assert v["startedAt"] is None and _deal(db, cid).production_started_at is None


def test_photos_and_renamed_item(db: Session, partner: User, monkeypatch: pytest.MonkeyPatch):  # noqa: ARG001
    cid = _made(db)
    db.add(CollabDeal(collab_id=db.get(Collab, cid).id, paid_at=datetime.now(timezone.utc)))
    db.commit()
    n = iter(range(100))
    monkeypatch.setattr(cp.ps, "upload_image", lambda *a, **k: f"/uploads/collab-production/t{next(n)}.png")

    cp.admin_upload(db, cid, "컵홀더", "draft", _file(), "관리자")
    cp.admin_upload(db, cid, "컵홀더", "process", _file(), None)
    v = cp.admin_upload(db, cid, "컵홀더", "done", _file(), "관리자")
    photos = v["items"][0]["photos"]
    assert [p["step"] for p in photos] == ["draft", "process", "done"]
    assert photos[0]["by"] == "관리자" and photos[1]["by"] is None
    with pytest.raises(HTTPException) as e:
        cp.admin_upload(db, cid, "컵홀더", "final", _file(), None)
    assert e.value.status_code == 400

    # 한 단계 20장까지 — 지우면 다시 올릴 수 있다.
    for _ in range(cp.PRODUCTION_PHOTO_MAX_PER_STEP - 1):
        cp.admin_upload(db, cid, "컵홀더", "draft", _file(), None)
    with pytest.raises(HTTPException) as e:
        cp.admin_upload(db, cid, "컵홀더", "draft", _file(), None)
    assert e.value.status_code == 400
    v = cp.admin_delete_photo(db, photos[0]["id"])
    assert photos[0]["id"] not in {p["id"] for p in v["items"][0]["photos"]}
    cp.admin_upload(db, cid, "컵홀더", "draft", _file(), None)

    # 콜라보를 고쳐 조건이 바뀌면 — 새 이름은 새 항목, 사진이 있는 예전 기록은 끝에 남는다(고치기는 404, 사진 지우기는 된다).
    c = db.get(Collab, cid)
    c.items = [{"label": "브랜딩 소모품", "note": "종이 컵홀더", "prep": "admix"}]
    db.commit()
    v = cp.admin_get(db, cid)
    assert [(i["label"], i["current"]) for i in v["items"]] == [("종이 컵홀더", True), ("컵홀더", False)]
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "start")
    assert e.value.status_code == 404
    old = v["items"][1]["photos"][0]["id"]
    v = cp.admin_delete_photo(db, old)
    assert old not in {p["id"] for i in v["items"] for p in i["photos"]}


def test_advertiser_view(db: Session, made, monkeypatch: pytest.MonkeyPatch):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    c = db.get(Collab, cid)
    c.items = [{"label": "브랜딩 소모품", "note": "컵홀더", "prep": "admix"}]
    db.add(CollabDeal(collab_id=c.id, paid_at=datetime.now(timezone.utc)))
    db.commit()
    monkeypatch.setattr(cp.ps, "upload_image", lambda *a, **k: "/uploads/collab-production/adv.png")
    cp.admin_act(db, cid, "컵홀더", "start", "OO인쇄 500장")
    cp.admin_upload(db, cid, "컵홀더", "draft", _file(), "관리자")
    c.items = [{"label": "브랜딩 소모품", "note": "종이 컵홀더", "prep": "admix"}]
    db.commit()
    cp.admin_upload(db, cid, "종이 컵홀더", "draft", _file(), "관리자")

    v = cp.advertiser_get(db, advertiser, rid)
    # 진행 항목에서 빠진 기록은 안 보이고, 시작 메모 · 올린 사람 · 사진 한도는 빠진다.
    assert [i["label"] for i in v["items"]] == ["종이 컵홀더"]
    assert "maxPerStep" not in v and "startNote" not in v["items"][0] and "current" not in v["items"][0]
    assert set(v["items"][0]["photos"][0]) == {"id", "step", "url", "at"}
    assert v["paidAt"] and v["needed"]

    # 남의 의뢰는 404.
    other = _user(db)
    try:
        with pytest.raises(HTTPException) as e:
            cp.advertiser_get(db, other, rid)
        assert e.value.status_code == 404
    finally:
        db.delete(other)
        db.commit()


def test_admin_list(db: Session, partner: User):  # noqa: ARG001 — 지우기는 partner 픽스처가
    """admix 제작 메뉴 — 콜라보마다 한 줄, 그 안에 admix 항목과 시작 · 완료 · 사진 수. 취소한 콜라보는 뺀다."""
    cid = _made(db)
    mine = lambda: [r for r in cp.admin_list(db)["items"] if r["collab"]["id"] == cid]  # noqa: E731
    (row,) = mine()
    assert row["paidAt"] is None and row["payDue"] is None and row["collab"]["title"] and "phase" in row["collab"]
    assert [(m["label"], m["kind"]) for m in row["makes"]] == [("컵홀더", "브랜딩 소모품"), ("브랜드 굿즈", None)]
    assert all(m["startedAt"] is None and m["photos"] == 0 for m in row["makes"])

    db.add(CollabDeal(collab_id=db.get(Collab, cid).id, paid_at=datetime.now(timezone.utc)))
    db.commit()
    cp.admin_act(db, cid, "컵홀더", "start", "발주")
    (row,) = mine()
    cup, goods = row["makes"]
    assert row["paidAt"] and cup["startedAt"] and cup["doneAt"] is None and goods["startedAt"] is None

    # 취소한 콜라보는 목록에서 빠진다.
    db.get(Collab, cid).status = "cancelled"
    db.commit()
    assert mine() == []


def test_chosen_times(db: Session, partner: User):  # noqa: ARG001 — 지우기는 partner 픽스처가
    """실제로 한 때 — 시작 · 완료를 고른 때로 남기고, 남은 때를 고친다. 앞으로의 때 · 순서가 뒤집힌 때는 막는다."""
    cid = _made(db)
    db.add(CollabDeal(collab_id=db.get(Collab, cid).id, paid_at=datetime.now(timezone.utc)))
    db.commit()
    now = datetime.now(timezone.utc)
    two_days, one_day = now - timedelta(days=2), now - timedelta(days=1)
    near = lambda a, b: abs(datetime.fromisoformat(a) - b) < timedelta(seconds=1)  # noqa: E731

    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "start_at", at=two_days)  # 시작 전엔 고칠 때가 없다
    assert e.value.status_code == 409
    v = cp.admin_act(db, cid, "컵홀더", "start", "발주", at=two_days)
    assert near(v["items"][0]["startedAt"], two_days)
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "done", at=now + timedelta(days=1))
    assert e.value.status_code == 400
    v = cp.admin_act(db, cid, "컵홀더", "done", at=one_day)
    assert near(v["items"][0]["doneAt"], one_day)

    # 완료보다 늦은 시작 · 시작보다 이른 완료는 막는다.
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "start_at", at=now)
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        cp.admin_act(db, cid, "컵홀더", "done_at", at=now - timedelta(days=3))
    assert e.value.status_code == 400
    v = cp.admin_act(db, cid, "컵홀더", "done_at", at=now)
    assert near(v["items"][0]["doneAt"], now)
    v = cp.admin_act(db, cid, "컵홀더", "start_at", at=one_day)
    assert near(v["items"][0]["startedAt"], one_day)
