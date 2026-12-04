"""콜라보 최소 매장 수(109) · 어드민 상세 광고주 기록 — 2026-12-01 사용자.
"최소 매장 수도 만들어 줘." / "위에 광고주의 로그를 찍어줘. 상태 변경, 확정, 등등"
실제 postgres — 임시 광고주 · 의뢰 · 콜라보 · 매장만 만들고 끝나면 지운다."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.services import collab_service as cs
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import db  # noqa: F401


def test_min_stores_from_plan_and_admin_edit(db: Session, made):  # noqa: F811
    advertiser, collabs = made
    _, cid = _recruiting(db, advertiser, collabs)
    # 모집 시작 때 기획안의 최소 매장 수를 옮긴다(의뢰서 6 · 목표 10).
    got = cs.admin_get(db, cid)
    assert (got["minStores"], got["targetStores"]) == (6, 10)

    assert cs.admin_update(db, cid, {"min_stores": 8})["minStores"] == 8
    # 비우면 정하지 않음.
    assert cs.admin_update(db, cid, {"min_stores": None})["minStores"] is None
    for bad in ({"min_stores": 11}, {"min_stores": 0}, {"min_stores": 5, "target_stores": 4}):
        with pytest.raises(HTTPException) as e:
            cs.admin_update(db, cid, bad)
        assert e.value.status_code == 400
        db.rollback()
    # 목표만 최소보다 낮게 내려도 막는다.
    cs.admin_update(db, cid, {"min_stores": 6})
    with pytest.raises(HTTPException):
        cs.admin_update(db, cid, {"target_stores": 5})
    db.rollback()


def test_advertiser_sees_collab_store_counts(db: Session, made):  # noqa: F811
    from src.services import collab_request_service as rs

    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    # 어드민이 콜라보에서 고치면 광고주 의뢰 응답에도 실린다(12-01 사용자 "응" — 광고주 화면도 따라가게).
    cs.admin_update(db, cid, {"min_stores": 4, "target_stores": 12})
    db.expire_all()
    mine = next(r for r in rs.list_mine(db, advertiser) if r["id"] == rid)
    assert {k: mine["collab"][k] for k in ("minStores", "targetStores")} == {"minStores": 4, "targetStores": 12}
    # 모집 기간 · 확정 기한 · 모집 마감(111)도 같이 간다(어드민이 바꾸면 광고주 일정이 따라가게).
    assert mine["collab"]["recruitEnd"] and mine["collab"]["recruitClosedAt"] is None
    # 기획안 · 의뢰서 값은 그대로.
    assert (mine["minStores"], mine["targetStores"]) == (6, 10)

    # 진행 일정도 콜라보 값 — 종료일을 고치면 광고주 응답의 기간 · 철수일(기본 다음 날)이 따라간다.
    got = cs.admin_get(db, cid)
    end = date.fromisoformat(got["startDate"]) + timedelta(days=3)
    cs.admin_update(db, cid, {"end_date": end.isoformat()})
    db.expire_all()
    k = next(r for r in rs.list_mine(db, advertiser) if r["id"] == rid)["collab"]
    assert (k["installDate"], k["startDate"]) == (got["installDate"], got["startDate"])
    assert (k["endDate"], k["removalDate"]) == (end.isoformat(), (end + timedelta(days=1)).isoformat())
    assert k["checks"] and all(x["date"] for x in k["checks"])


def test_advertiser_log_on_admin_detail(db: Session, made, stores):  # noqa: F811
    from src.services import collab_request_service as rs

    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    s1, s2 = _store(db), _store(db)
    stores.extend([s1, s2])
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            CollabParticipant(collab_id=cid, store_id=s1.id, status="applied", applied_at=now - timedelta(minutes=9)),
            CollabParticipant(collab_id=cid, store_id=s2.id, status="applied", applied_at=now - timedelta(minutes=5)),
        ]
    )
    db.commit()

    # 의뢰서 보냄 · 기획안 확정(광고주) — admix가 보낸 차수는 광고주 기록이 아니다.
    assert [e["kind"] for e in cs.admin_get(db, cid)["advertiserLog"]] == ["submitted", "confirmed"]

    rs.applicant_action(db, advertiser, rid, str(s2.id), "pick")
    rs.applicant_action(db, advertiser, rid, str(s1.id), "pick")
    # 취소는 확정 요청을 보낸 매장에만 — 매장은 신청으로 돌아간다.
    rs.applicant_action(db, advertiser, rid, str(s1.id), "exclude")
    db.expire_all()
    log = cs.admin_get(db, cid)["advertiserLog"]
    assert [e["kind"] for e in log] == [
        "submitted",
        "confirmed",
        "store_requested",
        "store_requested",
        "store_unrequested",
    ]
    assert log[0]["detail"].startswith("CR-")
    assert log[2]["storeName"] == s2.name and log[2]["storeCode"] == s2.store_code
    assert all(e["actor"] == "brand" for e in log)

    # admix가 한 일(대리 확정 등)은 광고주 기록에 들어가지 않는다.
    p2 = next(p for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == str(s2.id))
    cs.admin_update_participant(db, p2["id"], {"status": "confirmed"})
    db.expire_all()
    assert len(cs.admin_get(db, cid)["advertiserLog"]) == 5


def test_advertiser_log_has_deal_events(db: Session, made):  # noqa: F811
    """계약 · 입금(110) — 진행 답 · 진행 확정 · 계약서 · 취소 · 입금 확인도 광고주 기록에."""
    from src.models.collab_contract import CollabContract, CollabDeal

    advertiser, collabs = made
    _, cid = _recruiting(db, advertiser, collabs)
    t = datetime.now(timezone.utc)
    db.add(CollabDeal(collab_id=cid, decision="proceed", decided_at=t, paid_at=t + timedelta(minutes=30)))
    db.add(
        CollabContract(
            collab_id=cid,
            party="brand",
            status="submitted",
            received_via="upload",
            submitted_at=t + timedelta(minutes=20),
            created_at=t + timedelta(minutes=10),
        )
    )
    db.commit()
    kinds = [e["kind"] for e in cs.admin_get(db, cid)["advertiserLog"]]
    assert kinds[-4:] == ["decision", "proceeded", "contract_upload", "paid"]

    # 진행 확정 뒤 광고주가 취소하면 "콜라보 취소".
    deal = db.get(CollabDeal, cid)
    deal.cancelled_at = t + timedelta(minutes=40)
    db.commit()
    log = cs.admin_get(db, cid)["advertiserLog"]
    assert log[-1]["kind"] == "collab_cancelled"
    assert next(e for e in log if e["kind"] == "proceeded")["actor"] == "brand"


def test_admix_proceed_marked_on_advertiser_log(db: Session, made):  # noqa: F811
    """어드민이 대신 진행 확정하면(proceeded_by admix) "진행 확정(admix 대리)"."""
    from src.models.collab_contract import CollabContract, CollabDeal

    advertiser, collabs = made
    _, cid = _recruiting(db, advertiser, collabs)
    db.add(CollabDeal(collab_id=cid, proceeded_by="admix"))
    db.add(CollabContract(collab_id=cid, party="brand", status="pending"))
    db.commit()
    e = next(e for e in cs.admin_get(db, cid)["advertiserLog"] if e["kind"] == "proceeded")
    assert e["actor"] == "admix"
