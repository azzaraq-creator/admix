"""admix 제작 가능 확인(makeCheck) — 2026-12-01 사용자 "의뢰서, 기획안 적을 때 admix 제작이 있으면 제작이 가능한지 체크해서
알려주는 기능을 만들어 줘", "admix가 확인해 표시". admix 제작(prep admix) 기본안에만, admix가 쓴 의뢰서 · 차수에서만 받는다.
광고주가 고친 차수는 준비 상태 · 조건이 그대로면 앞 확인을 이어 가고, 고치면 지운다.
실제 postgres — 임시 광고주 · 브랜드 · 의뢰만 만들고 끝나면 지운다."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.user import User
from src.routers.admin_collab import AdminCollabRequestIn
from src.services import advertiser_brand_service as bs
from src.services import collab_request_service as rs
from tests.test_collab_request_admin_create import _admin, people  # noqa: F401
from tests.test_collab_requests import _Admin, _payload, _round_content, advertiser, db  # noqa: F401

OK = {"status": "ok", "note": "시안 2회까지"}
HARD = {"status": "hard", "note": "납기 3주 필요"}


def _items(content: dict) -> dict:
    return {x["key"]: x for x in content["items"]}


def _with_check(content: dict, key: str, check: dict | None) -> list[dict]:
    return [{**x, "makeCheck": check} if x["key"] == key else x for x in content["items"]]


def test_advertiser_cannot_write_check(db: Session, advertiser: User):  # noqa: F811
    brand = bs.create(db, advertiser, {"name": "확인", "image_url": None})
    p = _payload(brand["id"])
    p["items"] = [{**x, "makeCheck": OK} for x in p["items"]]
    req = rs.create(db, advertiser, p)
    # 광고주가 보낸 확인은 버린다.
    assert all("makeCheck" not in x for x in req["original"]["items"])


def test_admix_round_check_carries_and_drops(db: Session, advertiser: User):  # noqa: F811
    brand = bs.create(db, advertiser, {"name": "확인", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    rid = req["id"]

    # admix 차수 — admix 제작(promo)에만 남고, 직접 제작(consumable)에 적은 건 버린다.
    content = _round_content(req)
    content["items"] = [{**x, "makeCheck": OK} for x in content["items"]]
    out = rs.admin_send_round(db, _Admin(), rid, {"content": content, "baseRound": 0})
    items = _items(out["rounds"][-1]["content"])
    assert items["promo"]["makeCheck"] == OK
    assert "makeCheck" not in items["consumable"]

    # 어려움은 사유를 꼭 적는다.
    bad = _round_content(out)
    bad["items"] = _with_check(bad, "promo", {"status": "hard", "note": " "})
    with pytest.raises(HTTPException) as e:
        rs.admin_send_round(db, _Admin(), rid, {"content": bad, "baseRound": 1})
    assert e.value.status_code == 400
    db.rollback()

    # 광고주가 다른 항목만 고치면 확인은 이어 가고(보낸 확인 값은 무시), 조건을 고치면 지운다.
    adv = _round_content(out, title="제목만 고침")
    adv["items"] = _with_check(adv, "promo", HARD)
    got = rs.send_round(db, advertiser, rid, {"content": adv, "baseRound": 1})
    assert _items(got["rounds"][-1]["content"])["promo"]["makeCheck"] == OK

    # admix가 그대로 다시 보낸 뒤(확인 그대로), 광고주가 조건을 고치면 확인을 지운다 — admix가 다시 확인해야 한다.
    out = rs.admin_send_round(db, _Admin(), rid, {"content": _round_content(got), "baseRound": 2})
    assert _items(out["rounds"][-1]["content"])["promo"]["makeCheck"] == OK
    adv2 = _round_content(out)
    adv2["items"] = [{**x, "note": "A3 포스터 2장"} if x["key"] == "promo" else x for x in adv2["items"]]
    got = rs.send_round(db, advertiser, rid, {"content": adv2, "baseRound": 3})
    assert "makeCheck" not in _items(got["rounds"][-1]["content"])["promo"]


def test_admin_written_request_keeps_check(db: Session, people):  # noqa: F811
    advertiser = people()
    brand = bs.create(db, advertiser, {"name": "전화 의뢰", "image_url": None})
    p = {**_payload(brand["id"]), "user_id": str(advertiser.id)}
    p["items"] = [{**x, "makeCheck": HARD} if x["prep"] == "admix" else x for x in p["items"]]
    # 라우터 입력 틀을 거쳐도 확인이 남는다(틀에 칸이 없으면 받는 순간 버려진다).
    body = AdminCollabRequestIn(**p).model_dump()
    out = rs.admin_create(db, _admin(db), body)
    assert _items(out["original"])["promo"]["makeCheck"] == HARD
    assert "makeCheck" not in _items(out["original"])["consumable"]


def test_checking_status_needs_no_note(db: Session, advertiser: User):  # noqa: F811
    """확인 중(12-01 사용자 "확인 중도 넣어줘") — 메모는 비워도 된다."""
    brand = bs.create(db, advertiser, {"name": "확인 중", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    content = _round_content(req)
    content["items"] = _with_check(content, "promo", {"status": "checking", "note": " "})
    out = rs.admin_send_round(db, _Admin(), req["id"], {"content": content, "baseRound": 0})
    assert _items(out["rounds"][-1]["content"])["promo"]["makeCheck"] == {"status": "checking", "note": None}


def test_check_change_marks_item_changed(db: Session, advertiser: User):  # noqa: F811
    """확인만 바꿔도 그 기본안이 '수정'(12-01 사용자 "제작 확인 중, 제작 가능, 제작 어려움도 2차 수정 내역에 보이게 해줘")."""
    brand = bs.create(db, advertiser, {"name": "수정 내역", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    content = _round_content(req)
    content["items"] = _with_check(content, "promo", {"status": "checking", "note": None})
    out = rs.admin_send_round(db, _Admin(), req["id"], {"content": content, "baseRound": 0})
    assert "item:promo" in out["rounds"][-1]["changed"]

    nxt = _round_content(out)
    nxt["items"] = _with_check(nxt, "promo", OK)
    out = rs.admin_send_round(db, _Admin(), req["id"], {"content": nxt, "baseRound": 1})
    assert out["rounds"][-1]["changed"] == ["item:promo"]
