"""어드민 확정 취소 — 확정 전 상태로 되돌리고, 매장 모집을 시작했으면 막는다.
실제 postgres — 임시 광고주 · 의뢰만 만들고 끝나면 지운다."""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.services import advertiser_brand_service as bs
from src.services import collab_request_service as rs
from tests.test_collab_request_admin_create import _admin, people  # noqa: F401
from tests.test_collab_requests import _Admin, _payload, _round_content, db  # noqa: F401


def test_admin_unconfirms_request(db: Session, people):  # noqa: F811
    from src.models.advertiser_collab_request import AdvertiserCollabRequest
    from src.models.collab import Collab
    from tests.test_collab_request_recruit import _dates

    admin = _admin(db)
    member = people()
    brand = bs.create(db, member, {"name": "확정 취소", "image_url": None})
    made: list[str] = []
    collabs: list[str] = []
    try:
        # 광고주가 admix 기획안을 확정 → 확정 취소하면 광고주 확인 중으로, 광고주 화면도 따라간다.
        mine = rs.create(db, member, _payload(brand["id"]))
        made.append(mine["id"])
        rs.admin_send_round(db, _Admin(), mine["id"], {"content": _round_content(mine), "baseRound": 0})
        rs.confirm(db, member, mine["id"], {"round": 1})
        sent_at = rs.admin_get(db, mine["id"])["updatedAt"]
        out = rs.admin_unconfirm(db, admin, mine["id"])
        assert out["status"] == "proposed" and out["confirmedAt"] is None and out["confirmedBy"] is None
        assert out["updatedAt"] == sent_at
        assert rs.admin_unconfirm(db, admin, mine["id"])["status"] == "proposed"  # 두 번 눌러도 그대로
        assert rs.list_mine(db, member)[0]["status"] == "proposed"
        # 다시 확정할 수 있다.
        assert rs.confirm(db, member, mine["id"], {"round": 1})["status"] == "confirmed"

        # 광고주가 고쳐 보낸 차수를 admix가 확정했으면 광고주 수정으로 돌아간다.
        rs.admin_unconfirm(db, admin, mine["id"])
        theirs = rs.list_mine(db, member)[0]
        rs.send_round(db, member, mine["id"], {"content": _round_content(theirs, title="광고주 수정"), "baseRound": 1})
        rs.admin_confirm(db, admin, mine["id"], {"round": 2})
        assert rs.admin_unconfirm(db, admin, mine["id"])["status"] == "revised"

        # 취소한 의뢰 · 매장 모집을 시작한 의뢰는 막는다.
        own = rs.create(db, member, _payload(brand["id"]))
        made.append(own["id"])
        rs.cancel(db, member, own["id"])
        with pytest.raises(HTTPException) as e:
            rs.admin_unconfirm(db, admin, own["id"])
        assert e.value.status_code == 409

        guest = {"user_id": None, "guest_company": "확정 취소 광고주", "guest_brand": "확정 취소 브랜드"}
        live = rs.admin_create(db, admin, {**_payload(None), **guest})
        made.append(live["id"])
        rs.admin_send_round(db, _Admin(), live["id"], {"content": _round_content(live), "baseRound": 0})
        rs.admin_confirm(db, admin, live["id"], {"round": 1})
        collabs.append(rs.admin_start_recruiting(db, live["id"], _dates(rs.admin_get(db, live["id"])))["id"])
        with pytest.raises(HTTPException) as e:
            rs.admin_unconfirm(db, admin, live["id"])
        assert e.value.status_code == 409
        assert rs.admin_get(db, live["id"])["status"] == "confirmed"
    finally:
        db.rollback()
        for cid in collabs:
            c = db.get(Collab, cid)
            if c is not None:
                db.delete(c)
        for rid in made:
            r = db.get(AdvertiserCollabRequest, uuid.UUID(rid))
            if r is not None:
                db.delete(r)
        db.commit()
