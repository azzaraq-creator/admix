"""협약서 · 계약서 보관(129) — 서명할 때 문서 한 장과 담당자 정보를 따로 남기고, 끝난 날부터 10년 뒤 담당자 정보만 지운다.

- 기본협약서: 제휴사 회원이 협약서에 서명할 때(partners_service.agree). 해지 종료일 · 다음 협약 서명 · 탈퇴 확정이 끝난 날.
- 콜라보 매장 계약서: 매장 회원이 전자 서명할 때(collab_contract_service.public_sign). 콜라보 철수(기록 · 철수일) · 취소 ·
  매장 참여 종료가 끝난 날 — 보관 작업(refresh_ended)이 콜라보 상태를 보고 적는다.
- 문서 줄(상호 · 사업자 번호 · 매장 · 콜라보 · 날짜)은 개인정보가 없어 기간 없이 둔다.

서비스 모듈을 가져오지 않는다 — partners_service · collab_contract_service · member_withdrawal_service 가 이 모듈을 부른다.
"""
from __future__ import annotations

import logging
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract, CollabDeal
from src.models.partners_store import PartnersStore, PartnersStoreMember
from src.models.signed_document import (
    AGREEMENT,
    DOCUMENT_KINDS,
    STORE_CONTRACT,
    SignedDocument,
    SignedDocumentSigner,
)
from src.models.user import User

logger = logging.getLogger(__name__)

KEEP_YEARS = 10
KST = timezone(timedelta(hours=9))
STATES = ("active", "ended", "purged")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _shift_years(d, years: int):
    """날짜 · 시각을 years 해 옮긴다(2월 29일은 28일로)."""
    try:
        return d.replace(year=d.year + years)
    except ValueError:
        return d.replace(year=d.year + years, day=28)


def _kst_midnight(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, tzinfo=KST)


def _join(*parts: str | None) -> str | None:
    text = " ".join(p.strip() for p in parts if p and p.strip())
    return text or None


def _iso(v) -> str | None:
    return v.isoformat() if v else None


# ── 남기기 ──────────────────────────────────────────────────────────────


def _store_names(db: Session, user_id: uuid.UUID) -> str | None:
    rows = (
        db.query(PartnersStore.name)
        .join(PartnersStoreMember, PartnersStoreMember.store_id == PartnersStore.id)
        .filter(PartnersStoreMember.user_id == user_id)
        .order_by(PartnersStoreMember.created_at)
        .all()
    )
    return ", ".join(r.name for r in rows)[:500] or None


def _signer(user: User, **extra) -> SignedDocumentSigner:
    reg = user.business_registration
    return SignedDocumentSigner(
        representative_name=reg.representative_name if reg else None,
        member_name=(user.name or "").strip() or None,
        phone=user.phone,
        email=user.email,
        **extra,
    )


def _business(user: User) -> dict:
    reg = user.business_registration
    if reg is None:
        return {}
    return {
        "business_name": reg.business_name,
        "business_no": reg.business_registration_no,
        "business_address": _join(reg.address, reg.address_detail),
    }


def record_agreement(
    db: Session,
    user: User,
    *,
    signed_at: datetime,
    signer_name: str,
    signer_role: str,
    signature_url: str | None,
    ip: str | None,
) -> SignedDocument:
    """기본협약서에 서명 — 문서 한 장 + 담당자 정보. 끝나지 않은 지난 협약서는 이번 서명으로 끝난다(커밋은 부르는 쪽)."""
    db.query(SignedDocument).filter(
        SignedDocument.member_id == user.id,
        SignedDocument.kind == AGREEMENT,
        SignedDocument.ended_at.is_(None),
    ).update({"ended_at": signed_at}, synchronize_session=False)
    doc = SignedDocument(
        kind=AGREEMENT,
        doc_no=user.partner_agreement_no,
        version=user.partner_agreement_version,
        member_id=user.id,
        partner_code=user.partner_code,
        store_name=_store_names(db, user.id),
        signer_role=signer_role,
        requested_at=user.partner_agreement_requested_at,
        started_at=user.partner_agreement_started_at,
        signed_at=signed_at,
        **_business(user),
    )
    doc.signer = _signer(user, signer_name=signer_name, signature=signature_url, signed_ip=ip)
    db.add(doc)
    return doc


def record_store_contract(db: Session, row: CollabContract, user: User, *, signer_name: str, signature: str) -> None:
    """매장 계약서에 서명 — 문서 한 장 + 담당자 정보(커밋은 부르는 쪽)."""
    collab = db.get(Collab, row.collab_id)
    p = db.get(CollabParticipant, row.participant_id) if row.participant_id else None
    store = p.store if p is not None else None
    doc = SignedDocument(
        kind=STORE_CONTRACT,
        source_id=row.id,
        member_id=user.id,
        partner_code=user.partner_code,
        collab_id=row.collab_id,
        brand_name=collab.brand_name if collab else None,
        collab_title=collab.title if collab else None,
        period_start=collab.start_date if collab else None,
        period_end=collab.end_date if collab else None,
        store_id=store.id if store else None,
        store_name=store.name if store else None,
        store_address=_join(store.address, store.address_detail) if store else None,
        signed_at=row.signed_at or _now(),
        **_business(user),
    )
    doc.signer = _signer(user, signer_name=signer_name, signature=signature)
    db.add(doc)


def agreements_of(db: Session, member_id: uuid.UUID) -> list[SignedDocument]:
    return (
        db.query(SignedDocument)
        .filter(SignedDocument.member_id == member_id, SignedDocument.kind == AGREEMENT)
        .order_by(SignedDocument.signed_at.desc())
        .all()
    )


def latest_agreement(db: Session, member_id: uuid.UUID) -> SignedDocument | None:
    return (
        db.query(SignedDocument)
        .filter(SignedDocument.member_id == member_id, SignedDocument.kind == AGREEMENT)
        .order_by(SignedDocument.signed_at.desc())
        .first()
    )


def set_termination(doc: SignedDocument, requested_at: datetime | None, effective_on: date | None) -> None:
    """협약 해지 · 해지 취소를 그 협약서에 — 해지하면 종료일(KST 0시)이 끝난 날, 취소하면 다시 진행 중."""
    doc.termination_requested_at = requested_at
    doc.termination_effective_on = effective_on
    doc.ended_at = _kst_midnight(effective_on) if effective_on else None


def close_member(db: Session, member_id: uuid.UUID) -> None:
    """탈퇴 확정 — 아직 끝나지 않은(끝날 날이 남은) 그 회원의 협약서는 지금 끝난다(커밋은 부르는 쪽)."""
    now = _now()
    db.query(SignedDocument).filter(
        SignedDocument.member_id == member_id,
        SignedDocument.kind == AGREEMENT,
        or_(SignedDocument.ended_at.is_(None), SignedDocument.ended_at > now),
    ).update({"ended_at": now}, synchronize_session=False)


# ── 끝난 날 · 10년 뒤 지우기(보관 작업) ─────────────────────────────────


def _contract_end(db: Session, doc: SignedDocument, now: datetime) -> datetime | None:
    """매장 계약서가 끝난 때 — 콜라보 취소 · 매장 참여 종료 · 철수 기록 · 철수일(방문 안내가 있으면 그날)이 지났으면."""
    row = db.get(CollabContract, doc.source_id) if doc.source_id else None
    collab = db.get(Collab, doc.collab_id) if doc.collab_id else None
    if row is None or collab is None:
        return now
    if collab.status == "cancelled":
        deal = db.get(CollabDeal, collab.id)
        return deal.cancelled_at if deal is not None and deal.cancelled_at else now
    p = db.get(CollabParticipant, row.participant_id) if row.participant_id else None
    if p is None:
        return now
    if p.status != "confirmed":
        return p.closed_at or now
    if p.removed_at is not None:
        return p.removed_at
    end = p.removal_visit_at.astimezone(KST).date() if p.removal_visit_at else collab.removal_date
    if end is not None and end < now.astimezone(KST).date():
        return _kst_midnight(end)
    return None


def refresh_ended(db: Session, now: datetime | None = None) -> int:
    """끝난 날이 비어 있는 문서를 살펴 끝났으면 적는다. 협약서는 회원이 지워졌는데 열려 있으면(다른 길로 지움) 지금."""
    now = now or _now()
    n = 0
    for doc in db.query(SignedDocument).filter(SignedDocument.ended_at.is_(None)).all():
        if doc.kind == STORE_CONTRACT:
            ended = _contract_end(db, doc, now)
        else:
            ended = now if doc.member_id is None or db.get(User, doc.member_id) is None else None
        if ended is not None:
            doc.ended_at = ended
            n += 1
    db.commit()
    return n


def _signature_path(sig: str | None) -> Path | None:
    if not sig or not sig.startswith("/uploads/"):
        return None
    return Path(get_settings().upload_dir) / sig.removeprefix("/uploads/")


def purge_persons(db: Session, now: datetime | None = None) -> int:
    """끝난 날부터 10년 지난 문서의 담당자 정보를 지운다 — 서명 그림 파일도. 문서 줄은 그대로.
    그 협약서가 회원의 마지막 협약이면 회원 줄에 남은 서명자 · 서명 · IP 도 비운다."""
    now = now or _now()
    cutoff = _shift_years(now, -KEEP_YEARS)
    docs = (
        db.query(SignedDocument)
        .filter(
            SignedDocument.ended_at.isnot(None),
            SignedDocument.ended_at <= cutoff,
            SignedDocument.person_purged_at.is_(None),
        )
        .all()
    )
    files: list[str] = []
    for doc in docs:
        sig = doc.signer.signature if doc.signer is not None else None
        if doc.signer is not None:
            db.delete(doc.signer)
        doc.person_purged_at = now
        if doc.kind == AGREEMENT and doc.member_id is not None:
            db.query(User).filter(
                User.id == doc.member_id,
                or_(User.partner_agreement_no == doc.doc_no, User.partner_signature_url == sig),
            ).update(
                {"partner_signer_name": None, "partner_signature_url": None, "partner_signed_ip": None},
                synchronize_session=False,
            )
        if _signature_path(sig) is not None:
            files.append(sig)
    db.commit()
    for sig in files:
        if db.query(SignedDocumentSigner.document_id).filter(SignedDocumentSigner.signature == sig).first():
            continue
        try:
            _signature_path(sig).unlink(missing_ok=True)
        except OSError:
            logger.exception("서명 그림을 지우지 못했어요: %s", sig)
    return len(docs)


# ── 관리자 화면 ──────────────────────────────────────────────────────────


def keep_until(doc: SignedDocument) -> date | None:
    """담당자 정보를 지우는 날 — 끝난 날(KST)부터 10년."""
    if doc.ended_at is None:
        return None
    return _shift_years(doc.ended_at.astimezone(KST).date(), KEEP_YEARS)


def state_of(doc: SignedDocument, now: datetime | None = None) -> str:
    """진행 중 · 끝남 · 담당자 정보 지움. 해지해 종료일을 기다리는 협약서는 그날까지 진행 중."""
    if doc.person_purged_at is not None:
        return "purged"
    return "ended" if doc.ended_at is not None and doc.ended_at <= (now or _now()) else "active"


def _member_status(users: dict[uuid.UUID, User], member_id: uuid.UUID | None) -> str:
    """서명한 회원 — 누가 서명했는지 적기 전(126 전) 매장 계약서는 unknown."""
    if member_id is None:
        return "unknown"
    u = users.get(member_id)
    if u is None:
        return "withdrawn"
    return "withdrawing" if u.status == "withdrawing" else "active"


def _out(doc: SignedDocument, users: dict[uuid.UUID, User]) -> dict:
    return {
        "id": str(doc.id),
        "kind": doc.kind,
        "docNo": doc.doc_no,
        "version": doc.version,
        "memberId": str(doc.member_id) if doc.member_id else None,
        "memberStatus": _member_status(users, doc.member_id),
        "partnerCode": doc.partner_code,
        "collabId": str(doc.collab_id) if doc.collab_id else None,
        "brandName": doc.brand_name,
        "collabTitle": doc.collab_title,
        "periodStart": _iso(doc.period_start),
        "periodEnd": _iso(doc.period_end),
        "storeId": str(doc.store_id) if doc.store_id else None,
        "storeName": doc.store_name,
        "storeAddress": doc.store_address,
        "businessName": doc.business_name,
        "businessNo": doc.business_no,
        "businessAddress": doc.business_address,
        "signerRole": doc.signer_role,
        "signerName": doc.signer.signer_name if doc.signer is not None else None,
        "requestedAt": _iso(doc.requested_at),
        "startedAt": _iso(doc.started_at),
        "signedAt": _iso(doc.signed_at),
        "terminationRequestedAt": _iso(doc.termination_requested_at),
        "terminationEffectiveOn": _iso(doc.termination_effective_on),
        "endedAt": _iso(doc.ended_at),
        "keepUntil": _iso(keep_until(doc)),
        "personPurgedAt": _iso(doc.person_purged_at),
        "state": state_of(doc),
    }


def _users(db: Session, docs: list[SignedDocument]) -> dict[uuid.UUID, User]:
    ids = {d.member_id for d in docs if d.member_id}
    if not ids:
        return {}
    return {u.id: u for u in db.query(User).filter(User.id.in_(ids)).all()}


def _check_kind(kind: str) -> None:
    if kind not in DOCUMENT_KINDS:
        raise HTTPException(status_code=400, detail="알 수 없는 문서 종류예요.")


def _filtered(db: Session, *, kind: str, state: str | None, keyword: str | None):
    """목록 · 내려받기가 같이 쓰는 조건 — 종류 · 상태 · 검색어."""
    _check_kind(kind)
    q = db.query(SignedDocument).filter(SignedDocument.kind == kind)
    now = _now()
    if state == "active":
        q = q.filter(or_(SignedDocument.ended_at.is_(None), SignedDocument.ended_at > now))
    elif state == "ended":
        q = q.filter(SignedDocument.ended_at <= now, SignedDocument.person_purged_at.is_(None))
    elif state == "purged":
        q = q.filter(SignedDocument.person_purged_at.isnot(None))
    kw = (keyword or "").strip()
    if kw:
        like = f"%{kw}%"
        q = q.outerjoin(SignedDocumentSigner, SignedDocumentSigner.document_id == SignedDocument.id).filter(
            or_(
                SignedDocument.doc_no.ilike(like),
                SignedDocument.business_name.ilike(like),
                SignedDocument.business_no.ilike(like),
                SignedDocument.store_name.ilike(like),
                SignedDocument.brand_name.ilike(like),
                SignedDocument.collab_title.ilike(like),
                SignedDocument.partner_code.ilike(like),
                SignedDocumentSigner.signer_name.ilike(like),
            )
        )
    return q


def admin_list(
    db: Session,
    *,
    kind: str = AGREEMENT,
    state: str | None = None,
    keyword: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    q = _filtered(db, kind=kind, state=state, keyword=keyword)
    total = q.count()
    rows = (
        q.order_by(SignedDocument.signed_at.desc())
        .offset((max(page, 1) - 1) * page_size)
        .limit(page_size)
        .all()
    )
    users = _users(db, rows)
    counts = {
        k: db.query(SignedDocument.id).filter(SignedDocument.kind == k).count() for k in DOCUMENT_KINDS
    }
    return {"total": total, "items": [_out(d, users) for d in rows], "counts": counts}


def admin_get(db: Session, document_id: str) -> dict:
    try:
        doc = db.get(SignedDocument, uuid.UUID(document_id))
    except ValueError:
        doc = None
    if doc is None:
        raise HTTPException(status_code=404, detail="문서를 찾을 수 없어요.")
    return _detail(doc, _users(db, [doc]))


def _detail(doc: SignedDocument, users: dict[uuid.UUID, User]) -> dict:
    """문서 한 장 + 담당자 정보(10년 지나 지웠으면 null)."""
    out = _out(doc, users)
    s = doc.signer
    out["signer"] = (
        {
            "signerName": s.signer_name,
            "representativeName": s.representative_name,
            "memberName": s.member_name,
            "phone": s.phone,
            "email": s.email,
            "signature": s.signature,
            "signedIp": s.signed_ip,
        }
        if s is not None
        else None
    )
    return out


EXPORT_MAX = 500


def admin_export(
    db: Session,
    *,
    kind: str,
    ids: list[str] | None = None,
    state: str | None = None,
    keyword: str | None = None,
) -> list[dict]:
    """내려받을 문서(담당자 정보까지) — 고른 것(ids)이 있으면 그것만, 없으면 목록과 같은 조건 전부. PDF 는 화면이 만든다."""
    if ids:
        _check_kind(kind)
        keys = []
        for raw in ids:
            try:
                keys.append(uuid.UUID(raw))
            except ValueError:
                raise HTTPException(status_code=400, detail="문서 번호가 올바르지 않아요.")
        q = db.query(SignedDocument).filter(SignedDocument.kind == kind, SignedDocument.id.in_(keys))
    else:
        q = _filtered(db, kind=kind, state=state, keyword=keyword)
    docs = q.order_by(SignedDocument.signed_at.desc()).limit(EXPORT_MAX + 1).all()
    if len(docs) > EXPORT_MAX:
        raise HTTPException(status_code=400, detail=f"한 번에 {EXPORT_MAX}장까지 받을 수 있어요. 조건을 좁혀 주세요.")
    users = _users(db, docs)
    return [_detail(d, users) for d in docs]
