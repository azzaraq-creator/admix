"""협약서 · 계약서 보관(129) + 협약 중인 제휴사 회원 탈퇴 막기.

- 협약이 유지 중이면 탈퇴 신청을 막는다(해지했으면 끝나는 날을 알려 준다). 끝나면 탈퇴할 수 있다.
- 서명하면 문서(개인정보 없음)와 담당자 정보가 따로 남고, 탈퇴로 회원을 지워도 · 콜라보를 지워도 문서는 남는다.
- 끝난 날부터 10년이 지나면 담당자 정보만 지운다(서명 그림 파일 포함). 문서는 그대로.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.collab import Collab
from src.models.collab_contract import CollabContract
from src.models.signed_document import SignedDocument, SignedDocumentSigner
from src.models.user import User
from src.schemas.auth import UserResponse
from src.services import collab_contract_service as ccs
from src.services import collab_service as cs
from src.services import member_withdrawal_service as mw
from src.services import partners_service as ps
from src.services import signed_document_service as sds
from tests.test_collab_flow import _SIGNATURE, _agree, _collab, _store, db, partner  # noqa: F401

KST = timezone(timedelta(hours=9))


def _ready(db: Session, partner: User) -> None:
    partner.phone = "010-7301-2201"
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)


def _end_agreement(db: Session, partner: User) -> None:
    """해지 → 종료일이 오늘(끝남)."""
    ps.admin_agreement_action(db, str(partner.id), "terminate")
    partner.partner_termination_effective_on = datetime.now(KST).date()
    db.commit()


def test_withdraw_blocked_while_agreement_in_force(db: Session, partner):  # noqa: F811
    _ready(db, partner)
    # 협약 전 — 막지 않는다(신청까지는 보지 않고 막는 검사만).
    assert partner.partner_agreement_in_force is False
    mw.ensure_can_withdraw(partner)

    _agree(db, partner)
    assert partner.partner_agreement_in_force is True
    assert UserResponse.model_validate(partner).partner_agreement_in_force is True
    with pytest.raises(HTTPException) as e:
        mw.request(db, partner)
    assert e.value.status_code == 409 and "유지 중인 협약" in e.value.detail
    assert partner.status != mw.WITHDRAWING

    # 해지 — 내일 0시에 끝나니 오늘은 아직 유지 중. 끝나는 날을 알려 준다.
    ps.admin_agreement_action(db, str(partner.id), "terminate")
    db.refresh(partner)
    ends = partner.partner_termination_effective_on
    with pytest.raises(HTTPException) as e:
        mw.request(db, partner)
    assert e.value.detail == f"협약이 {ends.month}월 {ends.day}일에 종료됩니다. 종료일부터 탈퇴하실 수 있습니다."

    # 종료일이 되면 탈퇴할 수 있다.
    partner.partner_termination_effective_on = datetime.now(KST).date()
    db.commit()
    assert partner.partner_agreement_in_force is False
    mw.request(db, partner, reason="가게 정리")
    assert partner.status == mw.WITHDRAWING


def test_agreement_document_kept_after_withdrawal(db: Session, partner):  # noqa: F811
    _ready(db, partner)
    _agree(db, partner)
    [doc] = sds.agreements_of(db, partner.id)
    assert doc.doc_no == partner.partner_agreement_no and doc.partner_code == partner.partner_code
    assert doc.ended_at is None and doc.signer_role == "representative"
    signer = doc.signer
    assert (signer.signer_name, signer.member_name, signer.phone, signer.signed_ip) == (
        "홍길동",
        "콜라보테스트",
        "010-7301-2201",
        "10.0.0.1",
    )
    assert signer.signature == partner.partner_signature_url
    # 협약 이력(제휴사 화면)은 보관 문서에서 — IP 는 빼고.
    [rec] = ps.agreement_records(db, partner)
    assert rec["agreementNo"] == doc.doc_no and rec["signerName"] == "홍길동" and "signedIp" not in rec

    # 해지 → 끝난 날 = 종료일 0시(KST). 그날까진 진행 중. 해지 취소하면 다시 종료일 없음.
    ps.admin_agreement_action(db, str(partner.id), "terminate")
    db.refresh(doc)
    assert doc.ended_at == datetime.combine(doc.termination_effective_on, datetime.min.time(), KST)
    assert sds.state_of(doc) == "active" and sds.state_of(doc, doc.ended_at) == "ended"
    ps.admin_agreement_action(db, str(partner.id), "cancel")
    db.refresh(doc)
    assert doc.ended_at is None and doc.termination_effective_on is None

    _end_agreement(db, partner)
    mw.request(db, partner)
    doc_id, uid = doc.id, partner.id
    mw.finalize(db, partner)
    db.expire_all()
    assert db.get(User, uid) is None
    doc = db.get(SignedDocument, doc_id)
    assert doc is not None and doc.signer is not None and doc.signer.signer_name == "홍길동"
    out = sds.admin_get(db, str(doc_id))
    assert out["memberStatus"] == "withdrawn" and out["state"] == "ended" and out["signer"]["phone"] == "010-7301-2201"


def test_resign_ends_previous_agreement(db: Session, partner):  # noqa: F811
    _ready(db, partner)
    _agree(db, partner)
    _end_agreement(db, partner)
    partner.partner_agreed_at = datetime.now(timezone.utc) - timedelta(days=400)
    db.commit()
    db.query(SignedDocument).filter_by(member_id=partner.id).update({"signed_at": partner.partner_agreed_at})
    db.commit()
    ps.agree(db, partner, ps.PARTNER_AGREEMENT_VERSION, "김철수", "delegate", _SIGNATURE, ip="10.0.0.5")
    new, old = sds.agreements_of(db, partner.id)
    assert new.ended_at is None and new.signer.signer_name == "김철수"
    assert old.ended_at is not None and old.signer.signer_name == "홍길동"


def test_purge_person_after_ten_years(db: Session, partner):  # noqa: F811
    _ready(db, partner)
    _agree(db, partner)
    [doc] = sds.agreements_of(db, partner.id)
    sig_file = Path(get_settings().upload_dir) / doc.signer.signature.removeprefix("/uploads/")
    assert sig_file.exists()
    now = datetime.now(timezone.utc)

    # 9년 지난 것은 그대로.
    doc.ended_at = now - timedelta(days=365 * 9)
    db.commit()
    assert sds.purge_persons(db, now) == 0

    # 10년 지나면 담당자 정보만 지운다 — 문서 · 회원 줄의 지난 서명 칸.
    doc.ended_at = now - timedelta(days=365 * 10 + 5)
    db.commit()
    assert sds.purge_persons(db, now) == 1
    db.expire_all()
    doc = db.get(SignedDocument, doc.id)
    assert doc.signer is None and doc.person_purged_at is not None
    assert db.get(SignedDocumentSigner, doc.id) is None
    assert doc.doc_no == partner.partner_agreement_no and doc.partner_code == partner.partner_code
    assert not sig_file.exists()
    u = db.get(User, partner.id)
    assert u.partner_signer_name is None and u.partner_signature_url is None and u.partner_signed_ip is None
    out = sds.admin_get(db, str(doc.id))
    assert out["state"] == "purged" and out["signer"] is None and out["signerName"] is None
    assert ps.agreement_records(db, u)[0]["signerName"] is None
    # 다시 돌려도 그대로.
    assert sds.purge_persons(db, now) == 0


def test_store_contract_document(db: Session, partner):  # noqa: F811
    from tests.test_collab_contract import PNG

    _ready(db, partner)
    _agree(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    c = _collab(db)
    cid = c["id"]
    cs.apply(db, partner, cid, sid)
    pid = next(p["id"] for p in cs.admin_get(db, cid)["participants"] if p["storeId"] == sid)
    cs.admin_update_participant(db, pid, {"status": "confirmed"})
    ccs.admin_proceed(db, cid)
    ccs.admin_notice_payment(db, cid, cs.today_kst() + timedelta(days=5), 500_000)
    row = (
        db.query(CollabContract)
        .filter(CollabContract.collab_id == uuid.UUID(cid), CollabContract.party == "store")
        .one()
    )
    pub = ccs.public_sign(db, partner, row.token, " 김사장 ", PNG)
    assert pub["signerName"] == "김사장" and pub["signature"] == PNG

    doc = db.query(SignedDocument).filter_by(kind="store_contract", source_id=row.id).one()
    assert (doc.collab_title, doc.brand_name, doc.store_name) == ("테스트 콜라보", "테스트브랜드", store.name)
    assert doc.signer.signer_name == "김사장" and doc.signer.signature == PNG and doc.member_id == partner.id
    # 어드민 계약 화면도 담당자 정보에서 읽는다.
    [st] = ccs.admin_get(db, cid)["stores"]
    assert st["signerName"] == "김사장"

    # 콜라보가 아직 끝나지 않았으면 진행 중.
    assert sds.refresh_ended(db) >= 0
    db.refresh(doc)
    assert doc.ended_at is None
    # 콜라보를 지워도(계약서 줄이 같이 지워져도) 문서는 남고, 그때 끝난 것으로.
    db.delete(db.get(Collab, uuid.UUID(cid)))
    db.commit()
    sds.refresh_ended(db)
    db.expire_all()
    doc = db.get(SignedDocument, doc.id)
    assert doc is not None and doc.ended_at is not None and doc.signer.signer_name == "김사장"


def test_admin_list_filters(db: Session, partner):  # noqa: F811
    _ready(db, partner)
    _agree(db, partner)
    code = partner.partner_code
    got = sds.admin_list(db, kind="agreement", keyword=code)
    assert got["total"] == 1 and got["items"][0]["partnerCode"] == code and got["items"][0]["state"] == "active"
    assert sds.admin_list(db, kind="agreement", keyword="홍길동", state="active")["total"] >= 1
    assert sds.admin_list(db, kind="agreement", keyword=code, state="ended")["total"] == 0
    with pytest.raises(HTTPException):
        sds.admin_list(db, kind="nope")


def test_admin_export(db: Session, partner):  # noqa: F811
    """한꺼번에 받기 — 목록 조건 그대로 또는 고른 것만, 담당자 정보(서명)까지. 다른 종류 · 잘못된 번호는 받지 않는다."""
    _ready(db, partner)
    _agree(db, partner)
    code = partner.partner_code
    doc_id = sds.admin_list(db, kind="agreement", keyword=code)["items"][0]["id"]

    by_filter = sds.admin_export(db, kind="agreement", keyword=code)
    assert [d["id"] for d in by_filter] == [doc_id]
    assert by_filter[0]["signer"]["signature"] and by_filter[0]["signer"]["signerName"]

    by_ids = sds.admin_export(db, kind="agreement", ids=[doc_id], keyword="이 조건은 무시")
    assert [d["id"] for d in by_ids] == [doc_id]
    assert sds.admin_export(db, kind="store_contract", ids=[doc_id]) == []
    with pytest.raises(HTTPException):
        sds.admin_export(db, kind="agreement", ids=["not-a-uuid"])
    with pytest.raises(HTTPException):
        sds.admin_export(db, kind="nope")
