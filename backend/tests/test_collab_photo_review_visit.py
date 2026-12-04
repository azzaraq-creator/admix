"""점검 사진 검토 · 방문 안내(118).

1. 매장이 올린 점검 사진은 검토 대기 — 어드민엔 보이고(검토 대기 수), 광고주에겐 안 보인다. 검토 전엔 다시 올리면 바뀐다.
2. 어드민이 광고주에게 올리면 광고주에게 보이고, 그 단계는 매장이 볼 수만 있다(다시 올리기 409). 내리면 다시 안 보인다.
3. admix가 올린 설치 · 점검 사진은 바로 광고주에게 보이고 매장도 본다.
4. 설치 · 철수 방문 안내 — 확정 매장에만, 설치는 예상 소요 분이 꼭. 다시 보내면 덮고, 참여 이력에 한 줄씩.
"""
from __future__ import annotations

import io
import types
import uuid
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile

from src.models.collab import Collab, CollabParticipant
from src.models.user import User
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _agree, _collab, _store, db, partner  # noqa: F401 — 픽스처


def _file() -> UploadFile:
    return UploadFile(io.BytesIO(b"x"), filename="a.png")


def _setup(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    _agree(db, partner)
    store = _store(db, partner)
    other = _store(db, partner)
    cid = _collab(db)["id"]
    cs.admin_add_participant(db, cid, store.store_code)
    cs.admin_add_participant(db, cid, other.store_code)
    c = db.get(Collab, uuid.UUID(cid))
    c.checks = [{"step": "check1", "day": 1, "date": cs.today_kst().isoformat()}]
    p = next(x for x in c.participants if x.store_id == store.id)
    p.status = "confirmed"
    db.commit()
    return c, p, store, next(x for x in c.participants if x.store_id == other.id)


def _admin_part(db: Session, c: Collab, p: CollabParticipant) -> dict:
    db.expire_all()
    return next(x for x in cs.admin_get(db, str(c.id))["participants"] if x["id"] == str(p.id))


def _adv_photos(db: Session, c: Collab, p: CollabParticipant) -> list[dict]:
    db.expire_all()
    entries = rs._entries(types.SimpleNamespace(collab=db.get(Collab, c.id)))
    return next(e for e in entries if e["storeId"] == str(p.store_id))["photos"]


def _store_photos(db: Session, c: Collab, p: CollabParticipant) -> list[dict]:
    db.expire_all()
    return cs.serialize_for_store(db.get(Collab, c.id), db.get(CollabParticipant, p.id))["photos"]


def test_photo_review(db: Session, partner: User, monkeypatch: pytest.MonkeyPatch):
    c, p, store, _ = _setup(db, partner)
    n = iter(range(100))
    monkeypatch.setattr(cs.ps, "upload_image", lambda *a, **k: f"/uploads/collab/r{next(n)}.png")
    cid = str(c.id)

    # 1. 매장 점검 사진 — 여러 장 더하고(검토 대기), replace 면 올렸던 사진을 바꾼다.
    sid = str(store.id)
    cs.upload_photo(db, partner, cid, sid, "check1", [_file(), _file()])
    cs.upload_photo(db, partner, cid, sid, "check1", [_file()])
    part = _admin_part(db, c, p)
    assert sorted(ph["url"] for ph in part["photos"]) == [f"/uploads/collab/r{i}.png" for i in range(3)]
    assert part["photoReview"] == 3
    cs.upload_photo(db, partner, cid, sid, "check1", [_file()], replace=True)
    part = _admin_part(db, c, p)
    assert [(ph["url"], ph["publishedAt"]) for ph in part["photos"]] == [("/uploads/collab/r3.png", None)]
    assert part["photoReview"] == 1 and cs.admin_get(db, cid)["photoReview"] == 1
    assert _adv_photos(db, c, p) == []
    assert [(ph["thumb"], ph["published"]) for ph in _store_photos(db, c, p)] == [("/uploads/collab/r3.png", False)]
    # 한 단계 10장까지.
    with pytest.raises(HTTPException) as e:
        cs.upload_photo(db, partner, cid, sid, "check1", [_file() for _ in range(10)])
    assert e.value.status_code == 400
    db.rollback()

    # 2. 검토해 올림 — 광고주에게 보이고 매장은 볼 수만.
    photo_id = part["photos"][0]["id"]
    cs.admin_publish_photo(db, photo_id, True)
    assert _admin_part(db, c, p)["photoReview"] == 0
    assert [ph["url"] for ph in _adv_photos(db, c, p)] == ["/uploads/collab/r3.png"]
    assert _store_photos(db, c, p)[0]["published"] is True
    with pytest.raises(HTTPException) as e:
        cs.upload_photo(db, partner, cid, sid, "check1", [_file()], replace=True)
    assert e.value.status_code == 409
    db.rollback()
    # 바꾸기는 막혀도 더 올리기는 된다 — 새 사진은 검토 대기, 공개한 사진은 그대로.
    cs.upload_photo(db, partner, cid, sid, "check1", [_file()])
    assert _admin_part(db, c, p)["photoReview"] == 1
    assert [ph["url"] for ph in _adv_photos(db, c, p)] == ["/uploads/collab/r3.png"]
    cs.admin_publish_photo(db, photo_id, False)
    assert _adv_photos(db, c, p) == [] and _admin_part(db, c, p)["photoReview"] == 2

    # 3. admix 사진은 바로 올라간다.
    cs.admin_upload_photo(db, str(p.id), "install", _file())
    assert [ph["step"] for ph in _adv_photos(db, c, p)] == ["install"]
    assert {ph["step"] for ph in _store_photos(db, c, p)} == {"install", "check1"}
    assert _admin_part(db, c, p)["photoReview"] == 2

    # 취소한 콜라보는 검토 대기로 세지 않는다.
    db.get(Collab, c.id).status = "cancelled"
    db.commit()
    assert cs.admin_get(db, cid)["photoReview"] == 0


def test_store_adds_only_on_check_day(db: Session, partner: User, monkeypatch: pytest.MonkeyPatch):
    c, p, store, _ = _setup(db, partner)
    n = iter(range(100))
    monkeypatch.setattr(cs.ps, "upload_image", lambda *a, **k: f"/uploads/collab/a{next(n)}.png")
    cid, sid = str(c.id), str(store.id)
    cs.upload_photo(db, partner, cid, sid, "check1", [_file()])
    cs.upload_photo(db, partner, cid, sid, "check1", [_file()])  # 당일엔 더 올리기

    yesterday = (cs.today_kst() - timedelta(days=1)).isoformat()
    c.checks = [
        {"step": "check1", "day": 1, "date": yesterday},
        {"step": "check2", "day": 2, "date": yesterday},
    ]
    db.commit()
    # 날이 지나면 못 올린다 — 사진이 있던 단계도, 한 장도 없던 단계도(늦게 내기 없음).
    for step in ("check1", "check2"):
        with pytest.raises(HTTPException) as e:
            cs.upload_photo(db, partner, cid, sid, step, [_file()])
        assert e.value.status_code == 400
        db.rollback()
    assert [ph["step"] for ph in _store_photos(db, c, p)] == ["check1", "check1"]


def test_store_deletes_own_photo_before_review(db: Session, partner: User, monkeypatch: pytest.MonkeyPatch):
    c, p, store, _ = _setup(db, partner)
    n = iter(range(100))
    monkeypatch.setattr(cs.ps, "upload_image", lambda *a, **k: f"/uploads/collab/d{next(n)}.png")
    cid, sid = str(c.id), str(store.id)
    cs.upload_photo(db, partner, cid, sid, "check1", [_file(), _file()])
    first, second = (ph["id"] for ph in _store_photos(db, c, p))

    # 검토 전 — 지울 수 있다.
    cs.delete_own_photo(db, partner, cid, sid, first)
    assert [ph["thumb"] for ph in _store_photos(db, c, p)] == ["/uploads/collab/d1.png"]

    # admix가 확인해 올린 사진 · admix 사진은 못 지운다.
    cs.admin_publish_photo(db, second, True)
    with pytest.raises(HTTPException) as e:
        cs.delete_own_photo(db, partner, cid, sid, second)
    assert e.value.status_code == 409
    db.rollback()
    cs.admin_upload_photo(db, str(p.id), "install", _file())
    admix_photo = next(ph["id"] for ph in _store_photos(db, c, p) if ph["by"] == "admix")
    with pytest.raises(HTTPException) as e:
        cs.delete_own_photo(db, partner, cid, sid, admix_photo)
    assert e.value.status_code == 404
    db.rollback()
    # 이 매장 사진이 아닌 id(다른 매장 사진 포함) — 이 매장 참여의 사진에서만 찾는다.
    with pytest.raises(HTTPException) as e:
        cs.delete_own_photo(db, partner, cid, sid, str(uuid.uuid4()))
    assert e.value.status_code == 404
    db.rollback()


def test_visits(db: Session, partner: User):
    c, p, _, waiting = _setup(db, partner)
    cid = str(c.id)
    day = cs.today_kst().isoformat()
    row = {"participant_id": str(p.id), "date": day, "time": "14:00", "minutes": 30}

    with pytest.raises(HTTPException) as e:
        cs.admin_send_visits(db, cid, "install", [{**row, "minutes": None}])
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        cs.admin_send_visits(db, cid, "install", [{**row, "participant_id": str(waiting.id)}])
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        cs.admin_send_visits(db, cid, "install", [{**row, "time": "25:00"}])
    assert e.value.status_code == 400
    db.rollback()

    cs.admin_send_visits(db, cid, "install", [row])
    cs.admin_send_visits(db, cid, "install", [{**row, "time": "15:30", "minutes": 45}])
    cs.admin_send_visits(db, cid, "removal", [{**row, "time": "10:00", "minutes": None}])
    db.expire_all()
    view = cs.serialize_for_store(db.get(Collab, c.id), db.get(CollabParticipant, p.id))
    assert view["installVisit"]["at"].endswith("06:30:00+00:00") and view["installVisit"]["minutes"] == 45
    assert view["removalVisit"]["at"].endswith("01:00:00+00:00") and "minutes" not in view["removalVisit"]
    part = _admin_part(db, c, p)
    visits = [(g["kind"], g["detail"]) for g in part["log"] if g["kind"].endswith("_visit")]
    assert [k for k, _ in visits] == ["install_visit", "install_visit", "removal_visit"]
    assert visits[1][1].endswith("15:30 · 예상 45분") and visits[2][1].endswith("10:00")
    # 확정 전 매장은 방문 안내가 없다.
    assert cs.serialize_for_store(db.get(Collab, c.id), db.get(CollabParticipant, waiting.id))["installVisit"] is None

    # 달력 — 확정 매장 수와 방문 안내. 철수일 뒤 방문도 그 날짜 범위에서 보인다.
    from datetime import timedelta

    item = next(x for x in cs.admin_calendar(db, cs.today_kst(), cs.today_kst()) if x["id"] == cid)
    assert item["confirmedStores"] == 1
    assert sorted((v["kind"], v["minutes"]) for v in item["visits"]) == [("install", 45), ("removal", None)]
    late = c.removal_date + timedelta(days=3)
    cs.admin_send_visits(db, cid, "removal", [{**row, "date": late.isoformat(), "time": "10:00", "minutes": None}])
    assert any(x["id"] == cid for x in cs.admin_calendar(db, late, late))
