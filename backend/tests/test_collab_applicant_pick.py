"""광고주 신청 매장(104, 2026-11-30 사용자: "제휴사 하나 콜라보 신청했는데 왜 광고주한테 신청이 안 들어와?").
매장 모집에 들어온 신청이 광고주 의뢰 응답(entries)으로 가고, 광고주가 고르기 · 빼기 · 제외 요청을 서버에 남긴다.
실제 postgres — 임시 광고주 · 의뢰 · 콜라보 · 매장만 만들고 끝나면 지운다."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabParticipant
from src.services import advertiser_brand_service as bs
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import _dates, made  # noqa: F401
from tests.test_collab_requests import _Admin, _payload, _round_content, _user, db  # noqa: F401


@pytest.fixture
def stores(db: Session):  # noqa: F811
    made_stores = []
    yield made_stores
    db.rollback()
    for s in made_stores:
        ps._delete_store(db, s)
    db.commit()


def _recruiting(db: Session, advertiser, collabs: list) -> tuple[str, str]:
    brand = bs.create(db, advertiser, {"name": "신청판", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    rid = req["id"]
    one = rs.admin_send_round(db, _Admin(), rid, {"content": _round_content(req, title="신청판 콜라보"), "baseRound": 0})
    rs.confirm(db, advertiser, rid, {"round": 1})
    # 모집 전 — 신청 매장이 없고 고를 수도 없다.
    assert rs.list_mine(db, advertiser)[0]["entries"] == []
    out = rs.admin_start_recruiting(db, rid, _dates(one))
    collabs.append(out["id"])
    return rid, out["id"]


def _entries(db: Session, advertiser, rid: str) -> list[dict]:
    db.expire_all()
    return next(r for r in rs.list_mine(db, advertiser) if r["id"] == rid)["entries"]


def test_applicants_reach_advertiser_and_picks_are_saved(db: Session, made, stores):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    s1, s2, s3 = _store(db), _store(db), _store(db)
    stores.extend([s1, s2, s3])
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            CollabParticipant(collab_id=cid, store_id=s2.id, status="applied", applied_at=now - timedelta(minutes=5)),
            CollabParticipant(collab_id=cid, store_id=s1.id, status="applied", applied_at=now - timedelta(minutes=9)),
            # "미참여"로 답한 매장은 광고주에게 보내지 않는다.
            CollabParticipant(collab_id=cid, store_id=s3.id, status="passed", applied_at=now, closed_at=now),
        ]
    )
    db.commit()

    got = _entries(db, advertiser, rid)
    # 신청 순 — 먼저 신청한 매장이 위, 매장 이름 · 지역 · 사진이 같이 온다.
    assert [e["storeId"] for e in got] == [str(s1.id), str(s2.id)]
    assert got[0]["store"]["name"] == s1.name and got[0]["store"]["area"]
    assert got[0]["store"]["image"] == "/uploads/cafe/a.jpg"
    assert all(e["status"] == "applied" and not e["picked"] for e in got)

    # 확정 요청 보내기(11-30 "확정 요청 보내기로 바꿔줘") — 고르면 그 매장에 바로 확정 요청이 가고, 어드민 · 제휴사 화면에도 보인다.
    out = rs.applicant_action(db, advertiser, rid, str(s2.id), "pick")
    by = {e["storeId"]: e for e in out["entries"]}
    assert by[str(s2.id)]["status"] == "requested" and by[str(s2.id)]["picked"] and by[str(s2.id)]["requestedAt"]
    assert by[str(s1.id)]["status"] == "applied" and not by[str(s1.id)]["picked"]
    admin = {p["storeId"]: p for p in cs.admin_get(db, cid)["participants"]}
    assert admin[str(s2.id)]["pickedAt"] and admin[str(s2.id)]["status"] == "requested"
    assert admin[str(s1.id)]["pickedAt"] is None

    # 예전에 고르기만 해 둔 매장(신청 + picked_at)은 빼기로 후보로 되돌린다.
    db.query(CollabParticipant).filter(CollabParticipant.collab_id == cid, CollabParticipant.store_id == s1.id).update(
        {CollabParticipant.picked_at: now}, synchronize_session=False
    )
    db.commit()
    out = rs.applicant_action(db, advertiser, rid, str(s1.id), "unpick")
    by = {e["storeId"]: e for e in out["entries"]}
    assert by[str(s1.id)]["status"] == "applied" and not by[str(s1.id)]["picked"]

    # 다른 광고주 · 없는 매장 · 모르는 요청은 막는다.
    other = _user(db)
    try:
        with pytest.raises(HTTPException) as e:
            rs.applicant_action(db, other, rid, str(s1.id), "pick")
        assert e.value.status_code == 404
    finally:
        db.delete(other)
        db.commit()
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, str(s3.id), "pick")  # 미참여 매장
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, "not-a-uuid", "pick")
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, str(s1.id), "drop")
    assert e.value.status_code == 400

    # 확정 요청을 보낸 매장은 취소 — 요청을 거두고 신청으로 되돌린다. 신청 순서 · 매장 화면의 신청 줄은 그대로.
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, str(s2.id), "unpick")
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, str(s1.id), "exclude")  # 신청 매장은 제외 요청 대상이 아니다
    assert e.value.status_code == 409
    applied_at = by[str(s2.id)]["appliedAt"]
    out = rs.applicant_action(db, advertiser, rid, str(s2.id), "exclude")
    by = {e["storeId"]: e for e in out["entries"]}
    assert by[str(s2.id)]["status"] == "applied" and not by[str(s2.id)]["picked"]
    assert by[str(s2.id)]["requestedAt"] is None and by[str(s2.id)]["closedAt"] is None
    assert by[str(s2.id)]["appliedAt"] == applied_at
    # 광고주 취소는 매장 거절이 아니다 — 사유도 없다.
    assert by[str(s2.id)]["declinedByStore"] is False and by[str(s2.id)]["declineReason"] is None
    # 매장 화면에서도 신청한 콜라보로 남는다(사라지지 않는다).
    db.expire_all()
    p2 = db.query(CollabParticipant).filter(CollabParticipant.collab_id == cid, CollabParticipant.store_id == s2.id).one()
    assert cs.serialize_for_store(db.get(Collab, cid), p2)["standing"] == "candidate"
    assert [g.kind for g in p2.logs][-2:] == ["requested", "unrequested"] and p2.logs[-1].actor == "brand"
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, str(s2.id), "exclude")  # 이미 신청으로 돌아갔다
    assert e.value.status_code == 409
    rs.applicant_action(db, advertiser, rid, str(s2.id), "pick")  # 다시 확정 요청을 보낼 수 있다
    rs.applicant_action(db, advertiser, rid, str(s1.id), "pick")

    # 매장이 확정 요청을 거절하면(105) 광고주에게 거절 · 사유가 간다(11-30 사용자 "광고주 화면에도 거절 사유 보여줘").
    db.query(CollabParticipant).filter(CollabParticipant.collab_id == cid, CollabParticipant.store_id == s2.id).update(
        {
            CollabParticipant.status: "declined",
            CollabParticipant.declined_by: "store",
            CollabParticipant.decline_reason: "공사 중이에요",
        },
        synchronize_session=False,
    )
    db.commit()
    by = {e["storeId"]: e for e in _entries(db, advertiser, rid)}
    assert by[str(s2.id)]["declinedByStore"] is True and by[str(s2.id)]["declineReason"] == "공사 중이에요"
    assert by[str(s1.id)]["declinedByStore"] is False and by[str(s1.id)]["declineReason"] is None

    # 매장 확정 기한이 지나면 바꿀 수 없다.
    c = db.get(Collab, cid)
    c.confirm_due = datetime.now(timezone.utc) - timedelta(days=1)
    db.commit()
    with pytest.raises(HTTPException) as e:
        rs.applicant_action(db, advertiser, rid, str(s1.id), "exclude")
    assert e.value.status_code == 409


def test_brand_photo_follows_current_brand(db: Session, made):  # noqa: F811
    """브랜드 사진을 바꾸면 보낸 의뢰에도 새 사진(2026-11-30 사용자: "브랜드 사진 새로 업로드했는데 여기엔 업데이트가 안 되네")."""
    advertiser, collabs = made
    brand = bs.create(db, advertiser, {"name": "사진판", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    assert req["brandImageUrl"] is None
    bs.update(db, advertiser, brand["id"], {"image_url": "/uploads/brand/new.png"})
    db.expire_all()
    mine = next(r for r in rs.list_mine(db, advertiser) if r["id"] == req["id"])
    assert mine["brandImageUrl"] == "/uploads/brand/new.png"
    assert rs.admin_get(db, req["id"])["brandImageUrl"] == "/uploads/brand/new.png"
    # 모집을 열면 콜라보에도 지금 사진으로 들어간다.
    one = rs.admin_send_round(db, _Admin(), req["id"], {"content": _round_content(req), "baseRound": 0})
    rs.confirm(db, advertiser, req["id"], {"round": 1})
    out = rs.admin_start_recruiting(db, req["id"], _dates(one))
    collabs.append(out["id"])
    assert out["brandImageUrl"] == "/uploads/brand/new.png"
