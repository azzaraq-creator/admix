"""콜라보 계약서(110, 2026-12-01 사용자: "확정을 하면 계약서 작성으로 넘어가게 … 매장에도 매장 전용 계약서 … 광고주 계약서는
스캔으로 받던 직접 받아야 … 매장은 전자 서명 … 어드민에서 둘 다 확인 … url을 복사할 수 있게").
같은 날 사용자 흐름 "매장 확정 -> 계약서 작성 -> 계약서 작성 일자 기준으로 일주일 내로 입금 날짜 공지 -> admix 제작" —
목표 미달 진행 답 · 확정 기한 지난 확정 요청 닫기 · 입금 기한 공지 · 입금 확인 · 제작 · 광고주 취소 · 어드민 목록도 본다.
실제 postgres — 임시 광고주 · 의뢰 · 콜라보 · 매장만 만들고 끝나면 지운다."""
from __future__ import annotations

import base64
import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract
from src.models.signed_document import SignedDocument
from src.services import collab_contract_service as cc
from src.services import collab_production_service as cp
from src.services import collab_service as cs
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user, db  # noqa: F401

# 1×1 투명 PNG.
PNG = (
    "data:image/png;base64,"
    + base64.b64encode(
        bytes.fromhex(
            "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
            "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
        )
    ).decode()
)


def _file(name: str, data: bytes = b"%PDF-1.4 test") -> UploadFile:
    return UploadFile(file=io.BytesIO(data), filename=name)


def test_contract_flow(db: Session, made, stores):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    owner = _user(db, "partner")
    stranger = _user(db, "partner")
    users = [owner, stranger]
    ps.ensure_partner_code(db, owner)
    db.commit()
    s1, s2, s3 = _store(db, owner), _store(db), _store(db)
    stores.extend([s1, s2, s3])
    try:
        _flow(db, advertiser, rid, cid, s1, s2, s3, owner, stranger)
    finally:
        db.rollback()
        for u in users:
            db.delete(u)
        db.query(SignedDocument).filter(SignedDocument.member_id.in_([u.id for u in users])).delete(
            synchronize_session=False
        )
        db.commit()


def _flow(db, advertiser, rid, cid, s1, s2, s3, owner, stranger):  # noqa: PLR0913, PLR0915
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            CollabParticipant(collab_id=cid, store_id=s1.id, status="confirmed", applied_at=now, confirmed_at=now),
            CollabParticipant(collab_id=cid, store_id=s2.id, status="requested", applied_at=now, requested_at=now),
            CollabParticipant(collab_id=cid, store_id=s3.id, status="applied", applied_at=now),
        ]
    )
    collab = db.get(Collab, cid)
    # 확정 기한은 아직 남았고, 진행 항목에 admix 제작이 하나 있다.
    collab.confirm_due = now + timedelta(days=1)
    collab.items = [{"label": "POP", "note": "", "prep": "admix"}]
    db.commit()

    # 진행 확정 전 — 계약서가 없다.
    got = cc.advertiser_get(db, advertiser, rid)
    assert got["proceededAt"] is None and got["brand"] is None and got["stage"] == "matching"
    adm = cc.admin_get(db, cid)
    assert adm["proceededAt"] is None and adm["brand"] is None and adm["stores"] == []
    assert adm["participants"] == {"confirmed": 1, "requested": 1, "applied": 1}

    # 목표 미달 "이대로 진행" — 서버에 남아 어드민도 본다. 두 번 눌러도 처음 때 그대로.
    got = cc.advertiser_decide(db, advertiser, rid)
    first = got["decision"]["at"]
    assert got["decision"]["option"] == "proceed"
    assert cc.advertiser_decide(db, advertiser, rid)["decision"]["at"] == first
    assert cc.admin_get(db, cid)["decision"]["option"] == "proceed"

    # 확정 요청에 답하지 않은 매장이 있으면 진행 확정을 막는다(화면 canConfirmProceed 와 같다).
    with pytest.raises(HTTPException) as e:
        cc.proceed(db, advertiser, rid)
    assert e.value.status_code == 409
    # 확정 기한이 지나면 답하지 않은 확정 요청은 볼 때 미참여(확정 기한 지남)로 닫혀 진행 확정이 막히지 않는다.
    collab.confirm_due = now - timedelta(hours=1)
    db.commit()
    assert cc.advertiser_get(db, advertiser, rid)["participants"]["requested"] == 0
    p2 = db.query(CollabParticipant).filter(CollabParticipant.store_id == s2.id).one()
    assert p2.status == "declined" and p2.logs[-1].detail == "확정 기한 지남" and p2.logs[-1].actor == "admix"

    # 다른 광고주는 남의 의뢰로 진행 확정할 수 없다.
    other = _user(db)
    try:
        with pytest.raises(HTTPException) as e:
            cc.proceed(db, other, rid)
        assert e.value.status_code == 404
    finally:
        db.delete(other)
        db.commit()

    got = cc.proceed(db, advertiser, rid)
    # 진행 확정 뒤엔 admix가 금액 · 입금 기한을 정해 계약서를 보낼 차례(notice).
    assert got["proceededAt"] and got["brand"]["status"] == "pending" and got["stage"] == "notice"
    assert got["proceededBy"] == "advertiser"
    assert got["storeCount"] == {"total": 1, "signed": 0}
    # 두 번 눌러도(어드민 대신 진행 확정도) 줄이 늘지 않는다.
    cc.proceed(db, advertiser, rid)
    cc.admin_proceed(db, cid)
    assert db.query(CollabContract).filter(CollabContract.collab_id == cid).count() == 2
    # 이미 확정한 뒤 어드민이 눌러도 확정한 쪽은 처음 그대로.
    assert cc.admin_get(db, cid)["proceededBy"] == "advertiser"
    # 매장 콜라보 목록 한 줄에 붙는 계약서 — 확정 매장만.
    p1 = db.query(CollabParticipant).filter(CollabParticipant.store_id == s1.id).one()
    assert cc.store_brief(db, collab, p1)["status"] == "pending"
    assert cc.store_brief(db, collab, p2) is None

    # 어드민 — 확정 매장 계약서에 서명 링크 token 이 있다.
    adm = cc.admin_get(db, cid)
    assert [s["storeName"] for s in adm["stores"]] == [s1.name]
    token = adm["stores"][0]["token"]
    assert token and adm["stores"][0]["status"] == "pending" and adm["stores"][0]["active"]

    # 진행 확정 뒤에 확정한 매장도 계약서가 생긴다(볼 때 채운다).
    db.query(CollabParticipant).filter(CollabParticipant.store_id == s3.id).update(
        {CollabParticipant.status: "confirmed", CollabParticipant.confirmed_at: now}, synchronize_session=False
    )
    db.commit()
    db.expire_all()
    assert len(cc.admin_get(db, cid)["stores"]) == 2

    # 계약서 보내기 전 — 광고주 올리기 · 원본 전달, 어드민 확인 · 대신 올리기 · 입금 확인 · 제작 모두 막는다.
    today = cs.today_kst()
    adm = cc.admin_get(db, cid)
    assert adm["stage"] == "notice" and adm["payment"]["noticedAt"] is None
    assert adm["payment"]["suggestedDue"] == (today + timedelta(days=7)).isoformat()
    for call in (
        lambda: cc.advertiser_upload(db, advertiser, rid, _file("계약서.pdf")),
        lambda: cc.advertiser_direct(db, advertiser, rid),
        lambda: cc.admin_confirm_brand(db, cid),
        lambda: cc.admin_upload_brand(db, cid, _file("admix.pdf")),
        lambda: cc.admin_mark_paid(db, cid, True),
        lambda: cp.admin_act(db, cid, "POP", "start"),
    ):
        with pytest.raises(HTTPException) as e:
            call()
        assert e.value.status_code == 409
    assert cc.admin_list(db)["counts"]["noticeTodo"] >= 1

    # 계약서 보내기 — 금액(확정 매장 + 제작비) · 입금 기한을 계약서와 함께. 기한은 오늘 뒤로.
    with pytest.raises(HTTPException) as e:
        cc.admin_notice_payment(db, cid, today - timedelta(days=1), 100)
    assert e.value.status_code == 400
    due = today + timedelta(days=5)
    adm = cc.admin_notice_payment(db, cid, due, 1_200_000)
    assert adm["stage"] == "contract" and adm["payment"]["dueDate"] == due.isoformat()
    assert adm["payment"]["amount"] == 1_200_000 and adm["payment"]["noticedAt"] and not adm["payment"]["overdue"]
    assert cc.advertiser_get(db, advertiser, rid)["payment"]["amount"] == 1_200_000
    # 계약서 확인 전엔 입금 확인을 못 한다.
    with pytest.raises(HTTPException) as e:
        cc.admin_mark_paid(db, cid, True)
    assert e.value.status_code == 409

    # 광고주 계약서 — 스캔본 올리기(확장자 · 빈 파일 검사) → 원본 직접 전달로 바꾸기 → 다시 스캔본.
    with pytest.raises(HTTPException) as e:
        cc.advertiser_upload(db, advertiser, rid, _file("계약서.exe"))
    assert e.value.status_code == 400
    got = cc.advertiser_upload(db, advertiser, rid, _file("계약서.pdf"))
    assert got["brand"]["status"] == "submitted" and got["brand"]["receivedVia"] == "upload"
    path, name = cc.advertiser_file(db, advertiser, rid)
    assert name == "계약서.pdf" and path.read_bytes() == b"%PDF-1.4 test"
    got = cc.advertiser_direct(db, advertiser, rid)
    assert got["brand"]["receivedVia"] == "direct" and not got["brand"]["hasFile"]
    assert not path.exists()
    cc.advertiser_upload(db, advertiser, rid, _file("scan.jpg", b"\xff\xd8jpeg"))

    # 광고주가 서명해 보낸 뒤 금액을 바꿔 다시 보내면 — 계약서를 다시 받는다(받기 전으로). 같은 값이면 그대로.
    assert cc.admin_notice_payment(db, cid, due, 1_200_000)["brand"]["status"] == "submitted"
    assert adm["production"]["items"] and adm["payment"]["productionCosts"] == []
    costs = [{"label": "A3 포스터", "amount": 300_000}, {"label": "컵홀더", "amount": 200_000}]
    adm = cc.admin_notice_payment(db, cid, due, 1_200_000, costs)
    assert adm["payment"]["storesAmount"] == 1_200_000 and adm["payment"]["amount"] == 1_700_000
    assert adm["payment"]["productionCosts"] == costs
    assert adm["brand"]["status"] == "pending" and not adm["brand"]["hasFile"]
    assert cc.advertiser_get(db, advertiser, rid)["payment"]["amount"] == 1_700_000
    with pytest.raises(HTTPException) as e:
        cc.admin_notice_payment(db, cid, due, 1_200_000, [{"label": " ", "amount": 1}])
    assert e.value.status_code == 400
    assert cc.admin_get(db, cid)["payment"]["amount"] == 1_700_000
    cc.advertiser_upload(db, advertiser, rid, _file("scan.jpg", b"\xff\xd8jpeg"))

    # 어드민 확인 → 입금 대기, 광고주는 더 못 바꾸고 금액 · 기한도 못 바꾼다 → 확인 되돌리기 → 대신 올리기(바로 확인).
    adm = cc.admin_confirm_brand(db, cid)
    assert adm["brand"]["status"] == "confirmed" and adm["brand"]["confirmedAt"] and adm["stage"] == "payment"
    with pytest.raises(HTTPException) as e:
        cc.advertiser_direct(db, advertiser, rid)
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        cc.admin_notice_payment(db, cid, due, 1)
    assert e.value.status_code == 409
    adm = cc.admin_reopen_brand(db, cid)
    assert adm["brand"]["status"] == "submitted" and adm["brand"]["confirmedAt"] is None
    adm = cc.admin_upload_brand(db, cid, _file("admix.pdf"))
    assert adm["brand"]["status"] == "confirmed" and adm["brand"]["receivedVia"] == "admin"
    # 확인한 때 고치기 — 받은 때보다 앞설 수 없다.
    with pytest.raises(HTTPException) as e:
        cc.admin_confirm_brand(db, cid, datetime.now(timezone.utc) - timedelta(days=30))
    assert e.value.status_code == 400
    path, name = cc.admin_brand_file(db, cid)
    assert name == "admix.pdf"
    listed = cc.admin_list(db)
    mine = next(v for v in listed["items"] if v["collabId"] == str(cid))
    assert mine["stage"] == "payment" and listed["counts"]["paymentWait"] >= 1

    # 입금 기한만 고치기 — 계약서를 다시 보내지 않고. 지난 날은 막는다.
    adm = cc.admin_set_payment_due(db, cid, due + timedelta(days=3))
    assert adm["payment"]["dueDate"] == (due + timedelta(days=3)).isoformat()
    with pytest.raises(HTTPException) as e:
        cc.admin_set_payment_due(db, cid, today - timedelta(days=1))
    assert e.value.status_code == 400

    # 입금 확인 → admix 제작(입금 뒤에만) 시작 · 완료 → 준비 끝. 입금 확인 뒤엔 기한을 못 바꾼다.
    adm = cc.admin_mark_paid(db, cid, True)
    assert adm["stage"] == "production" and adm["payment"]["paidAt"]
    # 입금이 실제로 들어온 때로 고치기 — 앞으로의 때는 막는다. 확인 뒤엔 기한도 못 고친다.
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    adm = cc.admin_mark_paid(db, cid, True, yesterday)
    assert abs(datetime.fromisoformat(adm["payment"]["paidAt"]) - yesterday) < timedelta(seconds=1)
    with pytest.raises(HTTPException) as e:
        cc.admin_mark_paid(db, cid, True, datetime.now(timezone.utc) + timedelta(days=1))
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        cc.admin_set_payment_due(db, cid, due)
    assert e.value.status_code == 409
    # 입금 확인 뒤엔 계약서 확인도 되돌릴 수 없다.
    with pytest.raises(HTTPException) as e:
        cc.admin_reopen_brand(db, cid)
    assert e.value.status_code == 409
    # 제작은 항목마다(115) — 콜라보 전체 시작 · 완료는 항목에서 정한다.
    cp.admin_act(db, cid, "POP", "start", "인쇄소 발주")
    adm = cc.admin_get(db, cid)
    assert adm["production"]["startedAt"] and adm["stage"] == "production"
    cp.admin_act(db, cid, "POP", "done")
    adm = cc.admin_get(db, cid)
    assert adm["production"]["doneAt"] and adm["stage"] == "ready"
    cp.admin_act(db, cid, "POP", "reset")
    adm = cc.admin_get(db, cid)
    assert adm["production"]["startedAt"] is None and adm["stage"] == "production"
    assert cc.advertiser_list(db, advertiser)[0]["stage"] == "production"

    # 매장 서명 링크 — 로그인한 그 매장 연결 회원만(12-01 "본인 매장이 아닐 경우 못 보게"). 광고주 · 다른 매장 회원은 403.
    for who in (stranger, advertiser):
        with pytest.raises(HTTPException) as e:
            cc.public_get(db, who, token)
        assert e.value.status_code == 403
        with pytest.raises(HTTPException) as e:
            cc.public_sign(db, who, token, "남", PNG)
        assert e.value.status_code == 403
    # 이름 · 서명 검사, 서명 뒤엔 다시 못 한다.
    pub = cc.public_get(db, owner, token)
    assert pub["storeName"] == s1.name and pub["status"] == "pending" and not pub["closed"]
    assert pub["signature"] is None
    # 설치 · 철수는 이 매장에 보낸 방문 안내를 따라간다.
    assert (pub["installDate"], pub["removalDate"]) == (collab.install_date.isoformat(), collab.removal_date.isoformat())
    late = today + timedelta(days=cs.VISIT_DAYS_MAX)
    visit = {"participant_id": str(p1.id), "days": cs.VISIT_DAYS_MAX}
    cs.admin_send_visits(db, cid, "removal", [visit])
    assert cc.public_get(db, owner, token)["removalDate"] == late.isoformat()
    with pytest.raises(HTTPException) as e:
        cc.public_get(db, owner, "no-such-token-xxxxxxxx")
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:
        cc.public_sign(db, owner, token, " ", PNG)
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        cc.public_sign(db, owner, token, "김사장", "data:image/png;base64,bm90LXBuZw==")
    assert e.value.status_code == 400
    pub = cc.public_sign(db, owner, token, " 김사장 ", PNG)
    assert pub["status"] == "signed" and pub["signerName"] == "김사장" and pub["signature"] == PNG
    with pytest.raises(HTTPException) as e:
        cc.public_sign(db, owner, token, "김사장", PNG)
    assert e.value.status_code == 409
    assert cc.advertiser_get(db, advertiser, rid)["storeCount"] == {"total": 2, "signed": 1}
    assert cc.store_brief(db, collab, p1)["status"] == "signed"
    one = next(s for s in cc.admin_get(db, cid)["stores"] if s["token"] == token)
    assert one["status"] == "signed" and one["signerName"] == "김사장"
    assert cc.admin_store_contract(db, one["id"])["signature"] == PNG

    # 참여가 닫힌 매장은 서명할 수 없다.
    t3 = next(s for s in cc.admin_get(db, cid)["stores"] if s["token"] != token)["token"]
    ps.add_member(s3, owner)
    db.query(CollabParticipant).filter(CollabParticipant.store_id == s3.id).update(
        {CollabParticipant.status: "cancelled"}, synchronize_session=False
    )
    db.commit()
    db.expire_all()
    assert cc.public_get(db, owner, t3)["closed"]
    with pytest.raises(HTTPException) as e:
        cc.public_sign(db, owner, t3, "이사장", PNG)
    assert e.value.status_code == 409
    # 광고주 진행 현황에선 닫힌 매장을 세지 않는다.
    assert cc.advertiser_get(db, advertiser, rid)["storeCount"] == {"total": 1, "signed": 1}

    # 광고주 콜라보 취소 — 콜라보도 취소로(매장 화면에 취소로 보인다), 단계는 cancelled.
    got = cc.advertiser_cancel(db, advertiser, rid)
    assert got["stage"] == "cancelled" and got["cancelledAt"]
    db.expire_all()
    assert db.get(Collab, cid).status == "cancelled"
    # 참여 중이던 매장마다 이력 한 줄 · 매장 화면에 언제 · 누가 취소했는지(12-01). 이미 닫힌 매장(s2 기한 지남 · s3 취소)은 없다.
    for s, want in ((s1, True), (s2, False), (s3, False)):
        p = db.query(CollabParticipant).filter(CollabParticipant.store_id == s.id).one()
        logs = [lg for lg in p.logs if lg.kind == "collab_cancelled"]
        assert bool(logs) == want and all(lg.actor == "brand" for lg in logs)
        view = cs.serialize_for_store(db.get(Collab, cid), p)
        assert bool(view.get("collabCancelledAt")) == want
        if want:
            assert view["collabCancelledBy"] == "brand"
    # 다시 불러도 이력은 한 번만.
    cc.advertiser_cancel(db, advertiser, rid)
    db.expire_all()
    p1 = db.query(CollabParticipant).filter(CollabParticipant.store_id == s1.id).one()
    assert sum(lg.kind == "collab_cancelled" for lg in p1.logs) == 1
    with pytest.raises(HTTPException) as e:
        cc.advertiser_decide(db, advertiser, rid)
    assert e.value.status_code == 409

    # 지운 콜라보의 스캔본 파일 · 폴더는 남지 않게 정리한다.
    left = cc._file_path(db.query(CollabContract).filter(CollabContract.party == "brand", CollabContract.collab_id == cid).one())
    left.unlink(missing_ok=True)
    left.parent.rmdir()
