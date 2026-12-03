"""계약서를 보낸 뒤 매장이 바뀌면(진행 불가 · 대체 매장 확정) 보낸 계약서에 표시하고, admix가 금액을 고쳐 다시 보낼 일로 센다.

1. 보낸 직후엔 바뀐 것이 없다. 광고주 계약서를 확인한 뒤엔 그대로는 다시 보낼 수 없다.
2. 보낸 금액 협의 매장이 진행 불가가 되면 바뀜 · 그 매장은 droppedStoreIds, 콜라보 진행 할 일(contractResend).
3. 매장이 바뀌었으면 확인 뒤에도 다시 보낼 수 있고, 광고주에게 다시 서명받는다(받기 전으로). 다시 보내면 바뀜이 풀린다.
4. 대체 매장은 확정 요청만으론 바뀜이 아니고, 매장이 확정하면 다시 바뀜. 금액 정한 매장이면 그 금액을 더한 합계를 다시 보낼 기본값으로.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.services import collab_contract_service as ccs
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user, db  # noqa: F401


def _pay(db: Session, cid: str) -> dict:
    db.expire_all()
    return ccs.admin_get(db, cid)["payment"]


def _resend_listed(db: Session, cid: str) -> bool:
    db.expire_all()
    row = next(v for v in ccs.admin_list(db)["items"] if v["collabId"] == cid)
    return row["payment"]["storesChanged"]


def test_contract_marks_store_changes(db: Session, made, stores):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    owner = _user(db, "partner")
    ps.ensure_partner_code(db, owner)
    ps.admin_biz_action(db, str(owner.id), "verify")
    db.commit()
    db.refresh(owner)
    a, b, sub = (_store(db, owner) for _ in range(3))
    stores.extend([a, b, sub])
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            CollabParticipant(collab_id=cid, store_id=s.id, status="confirmed", applied_at=now, confirmed_at=now)
            for s in (a, b)
        ]
    )
    db.commit()
    ccs.admin_proceed(db, cid)
    due = cs.today_kst() + timedelta(days=7)

    # 1. 보낸 직후.
    ccs.admin_notice_payment(
        db, cid, due, 0, store_costs=[{"store_id": str(s.id), "amount": 100_000} for s in (a, b)]
    )
    pay = _pay(db, cid)
    assert pay["storesChanged"] is False and pay["droppedStoreIds"] == []
    assert _resend_listed(db, cid) is False
    ccs.admin_confirm_brand(db, cid)
    with pytest.raises(HTTPException) as e:
        ccs.admin_notice_payment(db, cid, due, 0, store_costs=[{"store_id": str(b.id), "amount": 100_000}])
    assert e.value.status_code == 409
    db.rollback()

    # 2. 보낸 매장이 진행 불가 — 대체 매장은 제안만.
    pid_a = next(p["id"] for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == str(a.id))
    cs.admin_drop_participant(db, pid_a, "공사", sub.store_code, "관리자")
    pay = _pay(db, cid)
    assert pay["storesChanged"] is True and pay["droppedStoreIds"] == [str(a.id)]
    assert _resend_listed(db, cid) is True
    assert ccs.admin_list(db)["counts"]["contractResend"] >= 1
    # 다시 보내기 전엔 입금을 확인하지 않는다(금액이 바뀐다).
    with pytest.raises(HTTPException) as e:
        ccs.admin_mark_paid(db, cid, True)
    assert e.value.status_code == 409
    db.rollback()

    # 3. 확인한 계약서라도 매장이 바뀌었으면 다시 보낸다 — 다시 서명받는다.
    assert ccs.admin_get(db, cid)["brand"]["status"] == "confirmed"
    adm = ccs.admin_notice_payment(db, cid, due, 0, store_costs=[{"store_id": str(b.id), "amount": 100_000}])
    assert adm["brand"]["status"] == "pending" and adm["brand"]["confirmedAt"] is None
    assert adm["payment"]["storesChanged"] is False and adm["payment"]["amount"] == 100_000

    # 4. 광고주 수락 → 대체 매장 확정 요청 — 아직 바뀜 아님. 금액 정한 매장이 확정하면 바뀜 · 그 금액을 더해 다시 보낼 기본값.
    sub.collab_fee = 150_000
    db.commit()
    change = cs.admin_get(db, cid)["storeChanges"][0]
    rs.answer_change(db, advertiser, rid, change["id"], True)
    assert _pay(db, cid)["storesChanged"] is False
    cs.confirm(db, owner, cid, str(sub.id), "점주", None)
    pay = _pay(db, cid)
    assert pay["storesChanged"] is True and pay["droppedStoreIds"] == []
    assert [(f["storeId"], f["fee"], f["kind"]) for f in pay["fixedChanges"]] == [(str(sub.id), 150_000, "added")]
    assert pay["resendFixedAmount"] == 150_000
    assert str(sub.id) not in {s["storeId"] for s in pay["negotiableStores"]}
    ccs.admin_notice_payment(db, cid, due, 150_000, store_costs=[{"store_id": str(b.id), "amount": 100_000}])
    pay = _pay(db, cid)
    assert pay["storesChanged"] is False and pay["amount"] == 250_000
