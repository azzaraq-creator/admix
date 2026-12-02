"""콜라보 계약서(110) — 광고주 진행 확정 뒤 광고주 계약서 · 매장 전용 계약서.

2026-12-01 사용자: "확정을 하면 계약서 작성으로 넘어가게 해줘! 동일하게 매장에도 매장 전용 계약서로 넘어가게 해주고.
계약서 내용은 아직 미정이야. 그래서 그냥 절차만 … 광고주 계약서는 스캔으로 받던 직접 받아야 할 거 같고, 매장은 전자 서명 …
어드민에서 둘 다 확인 가능하게 … 매장에게 url을 보내주려고 해. 그래서 url을 복사할 수 있게 어드민에"

흐름
- 광고주가 진행을 확정하면(proceed) 광고주 계약서 한 줄 + 확정한 참여 매장마다 매장 계약서 한 줄(서명 링크 token)이 생긴다.
  진행 확정 뒤에 확정한 매장도 계약서를 볼 때 빠진 줄을 채운다(_ensure_store_rows).
- 광고주 계약서: 스캔본을 올리거나(upload) 원본을 직접 전달한다고 알리면(direct) submitted → admix가 확인하면 confirmed.
  admix가 메일 등으로 받은 스캔본을 대신 올리면 바로 confirmed(received_via='admin').
- 매장 계약서: 링크(/partners/contract/<token>)에서 서명자 이름 + 손 서명 → signed. 서명한 뒤엔 바꿀 수 없다.
  로그인한 그 매장 연결 회원만 보고 서명한다(같은 날 사용자: "로그인 필요하고, 본인 매장이 아닐 경우 못 보게 막아줘").
계약서 본문은 아직 정하지 않아 화면이 자리만 그린다 — 서버는 절차(상태 · 파일 · 서명)만 남긴다.

같은 날 사용자 흐름 "캠페인 의뢰 -> 기획안 -> 기획안 확정 -> 매장 모집 -> 매장 확정 -> 광고주와 각 확정 매장 계약서 작성 ->
계약서 작성 일자 기준으로 일주일 내로 입금 날짜 공지 -> admix 제작 있으면 제작 시작 … 광고주, 제휴사, 어드민에서 수월하게"
- 거래(collab_deal): 목표 미달 진행 답 · 광고주 취소 · 입금 기한 공지 · 입금 확인 · admix 제작 시작 · 완료.
- 단계(stage): matching(매장 확정 · 진행 확정 전) → contract(광고주 계약서) → notice(입금 기한 공지 전) → payment(입금 대기)
  → production(admix 제작) → ready. 취소면 cancelled.
- 기준일: 광고주 계약서를 admix가 확인한 날. 입금 기한 기본값은 그날 + 7일(admix가 바꿀 수 있다).
- 확정 기한이 지나도 답하지 않은 확정 요청 매장은 볼 때 미참여(확정 기한 지남)로 닫는다 — 진행 확정이 막히지 않게.
"""
from __future__ import annotations

import base64
import re
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.advertiser_collab_request import AdvertiserCollabRequest
from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract, CollabDeal
from src.models.user import User
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps

CONTRACT_FILE_DIR = "collab-contract"
# 스캔본 — PDF · 이미지만(인쇄해 서명한 계약서를 찍거나 스캔한 것), 20MB.
CONTRACT_FILE_EXTS = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".heic"}
CONTRACT_FILE_MAX = 20 * 1024 * 1024
# 손 서명 PNG(data URL) — SignaturePad 가 칸 크기의 2배로 내보낸다. 넉넉히 600KB.
SIGNATURE_MAX = 600 * 1024
SIGNATURE_PREFIX = "data:image/png;base64,"
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
# 입금 기한 기본값 — 광고주 계약서 확인일 + 7일(사용자 "계약서 작성 일자 기준으로 일주일 내로").
PAYMENT_NOTICE_DAYS = 7
STAGES = ("matching", "contract", "notice", "payment", "production", "ready", "cancelled")


def _iso(value) -> str | None:
    return value.isoformat() if value else None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _new_token() -> str:
    return secrets.token_urlsafe(24)


# ── 줄 만들기 · 찾기 ─────────────────────────────────────────────────────


def _brand_row(db: Session, collab: Collab) -> CollabContract | None:
    return (
        db.query(CollabContract)
        .filter(CollabContract.collab_id == collab.id, CollabContract.party == "brand")
        .first()
    )


def _store_rows(db: Session, collab: Collab) -> list[CollabContract]:
    return (
        db.query(CollabContract)
        .filter(CollabContract.collab_id == collab.id, CollabContract.party == "store")
        .all()
    )


def _ensure_store_rows(db: Session, collab: Collab) -> bool:
    """진행 확정한 콜라보의 확정 매장 중 계약서 줄이 없는 매장에 줄을 만든다. 만들었으면 True."""
    if _brand_row(db, collab) is None:
        return False
    have = {r.participant_id for r in _store_rows(db, collab)}
    added = False
    for p in collab.participants:
        if p.status == "confirmed" and p.id not in have:
            db.add(CollabContract(collab_id=collab.id, party="store", participant_id=p.id, token=_new_token()))
            added = True
    if added:
        db.flush()
    return added


def _brand_view(row: CollabContract | None) -> dict | None:
    if row is None:
        return None
    return {
        "status": row.status,
        "receivedVia": row.received_via,
        "fileName": row.file_name,
        "fileSize": row.file_size,
        "hasFile": bool(row.file_url),
        "submittedAt": _iso(row.submitted_at),
        "confirmedAt": _iso(row.confirmed_at),
    }


def _store_row_view(row: CollabContract, p: CollabParticipant | None, *, with_token: bool) -> dict:
    out = {
        "id": str(row.id),
        "participantId": str(row.participant_id) if row.participant_id else None,
        "storeId": str(p.store_id) if p else None,
        "storeName": p.store.name if p and p.store else "",
        "storeCode": p.store.store_code if p and p.store else None,
        # 참여를 취소 · 미참여로 닫은 매장은 서명하지 않아도 된다(줄은 남긴다).
        "active": bool(p and p.status == "confirmed"),
        "status": row.status,
        "signerName": row.signer_name,
        "signedAt": _iso(row.signed_at),
    }
    if with_token:
        out["token"] = row.token
    return out


def _stores_view(db: Session, collab: Collab, *, with_token: bool) -> list[dict]:
    by_id = {p.id: p for p in collab.participants}
    rows = sorted(
        _store_rows(db, collab),
        key=lambda r: ((by_id.get(r.participant_id).store.name if by_id.get(r.participant_id) else ""), r.created_at),
    )
    return [_store_row_view(r, by_id.get(r.participant_id), with_token=with_token) for r in rows]


def _confirmed_count(collab: Collab) -> int:
    return sum(1 for p in collab.participants if p.status == "confirmed")


# ── 거래(입금 · 제작) ─────────────────────────────────────────────────────


def _deal(db: Session, collab: Collab, *, create: bool = False) -> CollabDeal | None:
    deal = db.get(CollabDeal, collab.id)
    if deal is None and create:
        deal = CollabDeal(collab_id=collab.id)
        db.add(deal)
        db.flush()
    return deal


def _kst_date(value: datetime) -> date:
    return value.astimezone(cs.KST).date()


def _expire_overdue(db: Session, collab: Collab) -> int:
    """확정 기한이 지나도 답하지 않은 확정 요청 매장 → 미참여(확정 기한 지남). 닫은 수. 커밋은 부르는 쪽에서."""
    if collab.status == "cancelled":
        return 0
    due = collab.confirm_due or cs._default_confirm_due(collab)
    if _now() <= due:
        return 0
    n = 0
    for p in collab.participants:
        if p.status == "requested":
            cs._set_status(db, p, "declined", actor="admix", detail="확정 기한 지남")
            p.picked_at = None
            n += 1
    if n:
        db.flush()
    return n


def _needs_production(collab: Collab) -> bool:
    """진행 항목 중 준비 주체가 admix(admix 제작)인 것이 있는지."""
    return any(isinstance(it, dict) and it.get("prep") == "admix" for it in (collab.items or []))


def _production_items(collab: Collab) -> list[str]:
    """admix 제작 항목 이름 — 조건(note, 예: "A3 포스터")이 있으면 그것, 없으면 기본안 이름. 제작비 칸의 기본 줄."""
    out: list[str] = []
    for it in collab.items or []:
        if isinstance(it, dict) and it.get("prep") == "admix":
            name = str(it.get("note") or it.get("label") or "").strip()
            if name:
                out.append(name[:60])
    return out


def _costs(deal: CollabDeal | None) -> list[dict]:
    """저장된 제작비 줄 — 이름 · 금액이 맞는 것만."""
    rows = (deal.production_costs if deal else None) or []
    return [
        {"label": str(r["label"]), "amount": int(r["amount"])}
        for r in rows
        if isinstance(r, dict) and r.get("label") and isinstance(r.get("amount"), int)
    ]


def _fee_total(collab: Collab) -> tuple[int, int]:
    """확정 매장 금액 합계 · 금액 협의(금액 없음) 매장 수 — 입금 금액 기본값."""
    fees = [p.store.collab_fee if p.store else None for p in collab.participants if p.status == "confirmed"]
    return sum(f or 0 for f in fees), sum(1 for f in fees if f is None)


def _request_of(db: Session, collab: Collab) -> AdvertiserCollabRequest | None:
    return db.query(AdvertiserCollabRequest).filter(AdvertiserCollabRequest.collab_id == collab.id).first()


def _stage(collab: Collab, brand: CollabContract | None, deal: CollabDeal | None) -> str:
    if collab.status == "cancelled" or (deal and deal.cancelled_at):
        return "cancelled"
    if brand is None:
        return "matching"
    if brand.status != "confirmed":
        return "contract"
    if not (deal and deal.payment_noticed_at):
        return "notice"
    if not deal.paid_at:
        return "payment"
    if _needs_production(collab) and not deal.production_done_at:
        return "production"
    return "ready"


def _deal_view(db: Session, collab: Collab, req: AdvertiserCollabRequest | None = None) -> dict:
    """세 화면이 같이 보는 거래 한 장 — 진행 답 · 진행 확정 · 계약서 · 입금 · 제작 · 단계."""
    brand = _brand_row(db, collab)
    deal = _deal(db, collab)
    req = req or _request_of(db, collab)
    active = [s for s in _stores_view(db, collab, with_token=False) if s["active"]] if brand else []
    total, negotiable = _fee_total(collab)
    contract_done = brand.confirmed_at if brand and brand.status == "confirmed" else None
    stats = {"confirmed": 0, "requested": 0, "applied": 0}
    for p in collab.participants:
        if p.status in stats:
            stats[p.status] += 1
    due = deal.payment_due if deal else None
    costs = _costs(deal)
    return {
        "collabId": str(collab.id),
        "requestId": str(req.id) if req else None,
        "brandName": collab.brand_name,
        "title": collab.title,
        "installDate": collab.install_date.isoformat(),
        "confirmDue": _iso(collab.confirm_due or cs._default_confirm_due(collab)),
        "stage": _stage(collab, brand, deal),
        "participants": stats,
        "decision": {"option": deal.decision, "at": _iso(deal.decided_at)} if deal and deal.decision else None,
        "cancelledAt": _iso(deal.cancelled_at) if deal else None,
        "proceededAt": _iso(brand.created_at) if brand else None,
        # advertiser · admix(대신 진행 확정) — 어드민 광고주 기록이 가른다.
        "proceededBy": (deal.proceeded_by if deal else None) if brand else None,
        "brand": _brand_view(brand),
        "contractDoneAt": _iso(contract_done),
        "storeCount": {"total": len(active), "signed": sum(1 for s in active if s["status"] == "signed")},
        "payment": {
            "dueDate": due.isoformat() if due else None,
            # 계산서 합계 = 확정 매장 금액 + 제작비(12-01 사용자 "합계는 … 자동으로"). storesAmount 는 매장 금액만.
            "amount": deal.payment_amount + sum(c["amount"] for c in costs) if deal and deal.payment_amount is not None else None,
            "storesAmount": deal.payment_amount if deal else None,
            "productionCosts": costs,
            "noticedAt": _iso(deal.payment_noticed_at) if deal else None,
            "paidAt": _iso(deal.paid_at) if deal else None,
            "overdue": bool(due and not deal.paid_at and cs.today_kst() > due),
            # 공지 전 기본값 — 계약서 확인일 + 7일 · 확정 매장 금액 합계(금액 협의 매장은 0으로 셈).
            "suggestedDue": (_kst_date(contract_done) + timedelta(days=PAYMENT_NOTICE_DAYS)).isoformat()
            if contract_done
            else None,
            "suggestedAmount": total,
            "negotiable": negotiable,
        },
        "production": {
            "needed": _needs_production(collab),
            # 제작비 칸의 기본 줄(admix 제작 항목).
            "items": _production_items(collab),
            "startedAt": _iso(deal.production_started_at) if deal else None,
            "doneAt": _iso(deal.production_done_at) if deal else None,
        },
    }


def _refresh(db: Session, collab: Collab) -> None:
    """볼 때 맞추기 — 확정 기한 지난 확정 요청 닫기 · 빠진 매장 계약서 줄 채우기. 바뀌었으면 커밋."""
    changed = _expire_overdue(db, collab) > 0
    changed = _ensure_store_rows(db, collab) or changed
    if changed:
        db.commit()


# ── 광고주 ───────────────────────────────────────────────────────────────


def _my_collab(db: Session, user: User, request_id: str) -> tuple[AdvertiserCollabRequest, Collab]:
    rs.ensure_advertiser(user)
    req = rs._mine_or_404(db, user, request_id)
    collab = req.collab
    if collab is None:
        raise HTTPException(status_code=409, detail="매장 모집을 시작한 콜라보에서만 계약서를 쓸 수 있어요.")
    return req, collab


def _advertiser_view(db: Session, collab: Collab) -> dict:
    # 광고주는 매장 서명 진행(storeCount)만 본다 — 서명 링크는 admix가 매장에 보낸다.
    return _deal_view(db, collab)


def advertiser_get(db: Session, user: User, request_id: str) -> dict:
    req, collab = _my_collab(db, user, request_id)
    _refresh(db, collab)
    return _advertiser_view(db, collab)


def advertiser_list(db: Session, user: User) -> list[dict]:
    """내 의뢰 중 매장 모집을 시작한 콜라보의 거래 — 대시보드 · 내 콜라보 · 상세가 같이 맞춘다."""
    rs.ensure_advertiser(user)
    reqs = (
        db.query(AdvertiserCollabRequest)
        .filter(AdvertiserCollabRequest.user_id == user.id, AdvertiserCollabRequest.collab_id.isnot(None))
        .all()
    )
    out = []
    for req in reqs:
        if req.collab is None:
            continue
        _refresh(db, req.collab)
        out.append(_deal_view(db, req.collab, req))
    return out


def advertiser_decide(db: Session, user: User, request_id: str) -> dict:
    """목표 미달 때 "이대로 진행" — 남겨 두면 어드민 · 다른 탭에도 보이고 매장 확정이 풀린다."""
    req, collab = _my_collab(db, user, request_id)
    if collab.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    deal = _deal(db, collab, create=True)
    if not deal.decision:
        deal.decision, deal.decided_at = "proceed", _now()
    db.commit()
    return _advertiser_view(db, collab)


def advertiser_cancel(db: Session, user: User, request_id: str) -> dict:
    """광고주 취소 — 진행 확정 전(캠페인 취소) · 뒤(콜라보 취소) 모두. 콜라보를 취소로 바꿔 매장 화면에도 취소로 보인다.
    환불(진행 확정 뒤)은 admix가 기준에 따라 따로 처리한다."""
    req, collab = _my_collab(db, user, request_id)
    deal = _deal(db, collab, create=True)
    if collab.status != "cancelled":
        # 참여 중인 매장마다 "광고주가 콜라보 취소" 이력 — 매장 최근 활동 · 알림 · 참여 이력에 남는다(12-01).
        cs.log_collab_cancelled(collab, "brand")
        collab.status = "cancelled"
    if not deal.cancelled_at:
        deal.cancelled_at = _now()
    db.commit()
    return _advertiser_view(db, collab)


def proceed(db: Session, user: User, request_id: str) -> dict:
    """광고주 진행 확정 — 계약서 단계를 연다(광고주 계약서 + 확정 매장마다 매장 계약서). 이미 열었으면 그대로 돌려준다."""
    rs.ensure_verified_advertiser(user)
    req, collab = _my_collab(db, user, request_id)
    if req.status == "cancelled" or collab.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    _open_contracts(db, collab, by="advertiser")
    return _advertiser_view(db, collab)


def _open_contracts(db: Session, collab: Collab, *, by: str) -> None:
    """진행 확정 — 광고주 계약서 줄 + 확정 매장마다 매장 계약서 줄. 이미 열었으면 빠진 매장만 채운다.
    by(advertiser · admix)는 처음 확정할 때만 남긴다."""
    _expire_overdue(db, collab)
    if _brand_row(db, collab) is None:
        if _confirmed_count(collab) == 0:
            raise HTTPException(status_code=409, detail="확정한 매장이 있어야 진행을 확정할 수 있어요.")
        if any(p.status == "requested" for p in collab.participants):
            raise HTTPException(status_code=409, detail="확정 요청에 아직 답하지 않은 매장이 있어요.")
        db.add(CollabContract(collab_id=collab.id, party="brand"))
        _deal(db, collab, create=True).proceeded_by = by
        db.flush()
    _ensure_store_rows(db, collab)
    db.commit()


def _brand_or_409(db: Session, collab: Collab) -> CollabContract:
    row = _brand_row(db, collab)
    if row is None:
        raise HTTPException(status_code=409, detail="진행을 확정한 뒤에 계약서를 보낼 수 있어요.")
    return row


def _read_contract_file(file: UploadFile) -> tuple[str, bytes]:
    ext = Path(file.filename or "").suffix.lower()
    if ext not in CONTRACT_FILE_EXTS:
        raise HTTPException(status_code=400, detail="PDF나 사진 파일만 올릴 수 있어요.")
    content = file.file.read(CONTRACT_FILE_MAX + 1)
    if len(content) > CONTRACT_FILE_MAX:
        raise HTTPException(status_code=400, detail="20MB 이하 파일만 올릴 수 있어요.")
    if not content:
        raise HTTPException(status_code=400, detail="빈 파일이에요.")
    return ext, content


def _file_path(row: CollabContract) -> Path | None:
    if not row.file_url:
        return None
    return Path(get_settings().upload_dir) / row.file_url.removeprefix("/uploads/")


def _save_file(row: CollabContract, file: UploadFile) -> None:
    ext, content = _read_contract_file(file)
    old = _file_path(row)
    if old is not None:
        old.unlink(missing_ok=True)
    rel = f"{CONTRACT_FILE_DIR}/{row.collab_id}/{uuid.uuid4().hex}{ext}"
    dest = Path(get_settings().upload_dir) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
    row.file_url = f"/uploads/{rel}"
    row.file_name = (file.filename or dest.name)[:255]
    row.file_size = len(content)


def advertiser_upload(db: Session, user: User, request_id: str, file: UploadFile) -> dict:
    """서명 · 날인한 계약서 스캔본 올리기 — admix 확인 전까지 다시 올릴 수 있다."""
    _, collab = _my_collab(db, user, request_id)
    row = _brand_or_409(db, collab)
    if row.status == "confirmed":
        raise HTTPException(status_code=409, detail="admix가 이미 확인한 계약서예요.")
    _save_file(row, file)
    row.status, row.received_via, row.submitted_at = "submitted", "upload", _now()
    db.commit()
    return _advertiser_view(db, collab)


def advertiser_direct(db: Session, user: User, request_id: str) -> dict:
    """원본을 직접 전달하겠다고 알리기 — 올려 둔 스캔본이 있으면 지운다. admix가 원본을 받으면 확인한다."""
    _, collab = _my_collab(db, user, request_id)
    row = _brand_or_409(db, collab)
    if row.status == "confirmed":
        raise HTTPException(status_code=409, detail="admix가 이미 확인한 계약서예요.")
    old = _file_path(row)
    if old is not None:
        old.unlink(missing_ok=True)
    row.file_url = row.file_name = row.file_size = None
    row.status, row.received_via, row.submitted_at = "submitted", "direct", _now()
    db.commit()
    return _advertiser_view(db, collab)


def advertiser_file(db: Session, user: User, request_id: str) -> tuple[Path, str]:
    _, collab = _my_collab(db, user, request_id)
    return _file_or_404(_brand_or_409(db, collab))


def _file_or_404(row: CollabContract) -> tuple[Path, str]:
    path = _file_path(row)
    if path is None or not path.is_file():
        raise HTTPException(status_code=404, detail="계약서 파일이 없어요.")
    return path, (row.file_name or path.name)


# ── 매장 ─────────────────────────────────────────────────────────────────


def store_brief(db: Session, collab: Collab, p: CollabParticipant | None) -> dict | None:
    """매장 콜라보 목록 한 줄에 붙이는 계약서(collab_service.list_for_store) — 확정 매장 · 진행 확정 뒤에만."""
    if p is None or p.status != "confirmed" or collab.status == "cancelled":
        return None
    row = db.query(CollabContract).filter(CollabContract.participant_id == p.id).first()
    if row is None:
        return None
    return {"status": row.status, "token": row.token, "signedAt": _iso(row.signed_at)}


def store_get(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    """제휴사 화면 — 이 매장의 계약서(없으면 null). 서명 링크로 바로 들어간다."""
    store = ps.own_store(db, user, store_id)
    collab = cs._get_collab(db, collab_id)
    p = cs._participant(db, collab, store)
    if p is None or p.status != "confirmed":
        return {"contract": None}
    if _ensure_store_rows(db, collab):
        db.commit()
    row = db.query(CollabContract).filter(CollabContract.participant_id == p.id).first()
    if row is None:
        return {"contract": None}
    return {"contract": _store_row_view(row, p, with_token=True)}


def _by_token(db: Session, token: str) -> CollabContract:
    row = None
    if isinstance(token, str) and TOKEN_RE.match(token):
        row = (
            db.query(CollabContract)
            .filter(CollabContract.token == token, CollabContract.party == "store")
            .first()
        )
    if row is None:
        raise HTTPException(status_code=404, detail="계약서를 찾을 수 없어요. 링크를 다시 확인해 주세요.")
    return row


def _public_view(db: Session, row: CollabContract) -> dict:
    collab = db.get(Collab, row.collab_id)
    p = db.get(CollabParticipant, row.participant_id) if row.participant_id else None
    store = p.store if p else None
    return {
        "status": row.status,
        # 콜라보가 취소됐거나 매장 참여가 닫혔으면 서명하지 않는다.
        "closed": bool(collab is None or collab.status == "cancelled" or p is None or p.status != "confirmed"),
        "brandName": collab.brand_name if collab else "",
        "collabTitle": collab.title if collab else "",
        "installDate": collab.install_date.isoformat() if collab else None,
        "startDate": collab.start_date.isoformat() if collab else None,
        "endDate": collab.end_date.isoformat() if collab else None,
        "removalDate": collab.removal_date.isoformat() if collab else None,
        "storeName": store.name if store else "",
        "storeAddress": " ".join(x for x in [store.address if store else "", store.address_detail if store else ""] if x),
        "signerName": row.signer_name,
        "signedAt": _iso(row.signed_at),
        "signature": row.signature if row.status == "signed" else None,
    }


def _member_row(db: Session, user: User, token: str) -> CollabContract:
    """서명 링크 — 로그인한 제휴사 회원 중 그 매장에 연결된 회원만. 남의 매장 계약서는 있는지도 알리지 않게 같은 403."""
    row = _by_token(db, token)
    p = db.get(CollabParticipant, row.participant_id) if row.participant_id else None
    if user.member_category != "partner" or p is None or p.store is None or not ps.is_member(p.store, user):
        raise HTTPException(status_code=403, detail="이 매장에 연결된 회원만 볼 수 있어요.")
    return row


def public_get(db: Session, user: User, token: str) -> dict:
    """서명 링크 — 매장 연결 회원만 연다."""
    return _public_view(db, _member_row(db, user, token))


def _check_signature(signature: str) -> str:
    sig = (signature or "").strip()
    if not sig.startswith(SIGNATURE_PREFIX) or len(sig) > SIGNATURE_MAX:
        raise HTTPException(status_code=400, detail="서명을 다시 그려 주세요.")
    try:
        raw = base64.b64decode(sig[len(SIGNATURE_PREFIX):], validate=True)
    except ValueError:
        raise HTTPException(status_code=400, detail="서명을 다시 그려 주세요.") from None
    if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=400, detail="서명을 다시 그려 주세요.")
    return sig


def public_sign(db: Session, user: User, token: str, signer_name: str | None, signature: str | None) -> dict:
    row = _member_row(db, user, token)
    view = _public_view(db, row)
    if row.status == "signed":
        raise HTTPException(status_code=409, detail="이미 서명한 계약서예요.")
    if view["closed"]:
        raise HTTPException(status_code=409, detail="서명할 수 없는 계약서예요. admix 담당자에게 문의해 주세요.")
    name = (signer_name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="서명하는 분 이름을 적어 주세요.")
    row.signer_name = name[:100]
    row.signature = _check_signature(signature or "")
    row.signed_at = _now()
    row.status = "signed"
    db.commit()
    return _public_view(db, row)


# ── 어드민 ───────────────────────────────────────────────────────────────


def admin_get(db: Session, collab_id: str) -> dict:
    """어드민 콜라보 상세 — 거래 한 장 + 매장 계약서(서명 링크 token 포함). 진행 확정 전이면 brand 가 null."""
    collab = cs._get_collab(db, collab_id)
    _refresh(db, collab)
    brand = _brand_row(db, collab)
    return {**_deal_view(db, collab), "stores": _stores_view(db, collab, with_token=True) if brand else []}


def admin_proceed(db: Session, collab_id: str) -> dict:
    """광고주 대신 진행 확정 — 가입하지 않은 광고주(어드민이 대신 쓴 의뢰) · 전화로 확정을 받은 경우."""
    collab = cs._get_collab(db, collab_id)
    if collab.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    _open_contracts(db, collab, by="admix")
    return admin_get(db, collab_id)


def admin_notice_payment(
    db: Session, collab_id: str, due: date, amount: int, production_costs: list[dict] | None = None
) -> dict:
    """입금 기한 공지 — 광고주 계약서를 확인한 뒤. 다시 보내면 기한 · 금액 · 제작비를 바꾼다(광고주 화면에 바로 보인다).
    amount 는 확정 매장 금액, production_costs 는 admix 제작 항목마다 금액 — 계산서 합계는 둘을 더한 값."""
    collab = cs._get_collab(db, collab_id)
    brand = _brand_or_409(db, collab)
    if brand.status != "confirmed":
        raise HTTPException(status_code=409, detail="광고주 계약서를 확인한 뒤에 입금 기한을 알릴 수 있어요.")
    costs = [
        {"label": str(c.get("label") or "").strip()[:60], "amount": int(c.get("amount") or 0)}
        for c in (production_costs or [])
    ]
    if amount < 0 or any(c["amount"] < 0 for c in costs):
        raise HTTPException(status_code=400, detail="금액을 다시 확인해 주세요.")
    if any(not c["label"] for c in costs):
        raise HTTPException(status_code=400, detail="제작 항목 이름을 적어 주세요.")
    if due < _kst_date(brand.confirmed_at):
        raise HTTPException(status_code=400, detail="입금 기한은 계약서 확인일 뒤로 정해 주세요.")
    deal = _deal(db, collab, create=True)
    if deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 뒤엔 바꿀 수 없어요. 확인을 되돌린 뒤 바꿔 주세요.")
    deal.payment_due, deal.payment_amount, deal.payment_noticed_at = due, int(amount), _now()
    deal.production_costs = costs or None
    db.commit()
    return admin_get(db, collab_id)


def admin_mark_paid(db: Session, collab_id: str, paid: bool) -> dict:
    """입금 확인 · 되돌리기. 되돌리면 시작한 제작 기록은 둔다(잘못 누른 경우)."""
    collab = cs._get_collab(db, collab_id)
    deal = _deal(db, collab)
    if deal is None or not deal.payment_noticed_at:
        raise HTTPException(status_code=409, detail="입금 기한을 먼저 알려 주세요.")
    deal.paid_at = _now() if paid else None
    db.commit()
    return admin_get(db, collab_id)


def admin_production(db: Session, collab_id: str, action: str) -> dict:
    """admix 제작 — start(입금 확인 뒤에만) · done · reset."""
    collab = cs._get_collab(db, collab_id)
    deal = _deal(db, collab)
    if action not in ("start", "done", "reset"):
        raise HTTPException(status_code=400, detail="알 수 없는 요청이에요.")
    if deal is None or not deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 뒤에 제작을 시작해요.")
    if action == "start":
        deal.production_started_at = deal.production_started_at or _now()
    elif action == "done":
        deal.production_started_at = deal.production_started_at or _now()
        deal.production_done_at = _now()
    else:
        deal.production_started_at = deal.production_done_at = None
    db.commit()
    return admin_get(db, collab_id)


def admin_list(db: Session) -> dict:
    """어드민 "계약 · 입금" — 확정 매장이 생긴 콜라보부터(진행 확정 대기 · 계약 · 입금 · 제작), 할 일 수와 함께."""
    have_brand = {r.collab_id for r in db.query(CollabContract.collab_id).filter(CollabContract.party == "brand")}
    have_confirmed = {
        r.collab_id
        for r in db.query(CollabParticipant.collab_id).filter(CollabParticipant.status.in_(("confirmed", "requested")))
    }
    ids = have_brand | have_confirmed
    collabs = db.query(Collab).filter(Collab.id.in_(list(ids) or [uuid.uuid4()]), Collab.status != "draft").all()
    today = cs.today_kst()
    items = []
    for c in collabs:
        _refresh(db, c)
        v = _deal_view(db, c)
        # 끝난 콜라보(철수일이 지나고 준비 끝 · 취소)는 뺀다.
        if v["stage"] in ("ready", "cancelled") and c.removal_date < today:
            continue
        if v["stage"] == "matching" and v["participants"]["confirmed"] == 0:
            continue
        items.append(v)
    order = {s: i for i, s in enumerate(STAGES)}
    items.sort(key=lambda v: (order[v["stage"]], v["installDate"]))
    counts = {
        "proceedWait": sum(
            1 for v in items if v["stage"] == "matching" and v["participants"]["requested"] == 0
        ),
        "brandReview": sum(1 for v in items if v["stage"] == "contract" and (v["brand"] or {}).get("status") == "submitted"),
        "storeUnsigned": sum(
            v["storeCount"]["total"] - v["storeCount"]["signed"] for v in items if v["stage"] != "cancelled"
        ),
        "noticeTodo": sum(1 for v in items if v["stage"] == "notice"),
        "paymentWait": sum(1 for v in items if v["stage"] == "payment"),
        "paymentOverdue": sum(1 for v in items if v["stage"] == "payment" and v["payment"]["overdue"]),
        "productionTodo": sum(
            1 for v in items if v["stage"] == "production" and not v["production"]["startedAt"]
        ),
    }
    return {"items": items, "counts": counts}


def _admin_brand(db: Session, collab_id: str) -> tuple[Collab, CollabContract]:
    collab = cs._get_collab(db, collab_id)
    return collab, _brand_or_409(db, collab)


def admin_upload_brand(db: Session, collab_id: str, file: UploadFile) -> dict:
    """admix가 받은 광고주 계약서 스캔본을 대신 올린다 — admix가 올렸으니 바로 확인 완료."""
    collab, row = _admin_brand(db, collab_id)
    _save_file(row, file)
    now = _now()
    row.status, row.received_via = "confirmed", "admin"
    row.submitted_at, row.confirmed_at = now, now
    db.commit()
    return admin_get(db, str(collab.id))


def admin_confirm_brand(db: Session, collab_id: str) -> dict:
    """광고주 계약서 확인 완료 — 스캔본을 보고 · 원본을 받고. 광고주가 아무것도 안 보냈어도 원본을 받았으면 확인한다."""
    collab, row = _admin_brand(db, collab_id)
    now = _now()
    if row.status != "submitted":
        # 광고주가 알리기 전에 원본을 받은 경우.
        row.received_via = row.received_via or "direct"
        row.submitted_at = row.submitted_at or now
    row.status, row.confirmed_at = "confirmed", now
    db.commit()
    return admin_get(db, str(collab.id))


def admin_reopen_brand(db: Session, collab_id: str) -> dict:
    """확인 되돌리기 — 잘못 눌렀을 때. 받은 것이 있으면 확인 대기로, 없으면 받기 전으로."""
    collab, row = _admin_brand(db, collab_id)
    deal = _deal(db, collab)
    if deal and deal.payment_noticed_at:
        raise HTTPException(status_code=409, detail="입금 기한을 알린 뒤엔 되돌릴 수 없어요.")
    row.confirmed_at = None
    row.status = "submitted" if (row.file_url or row.received_via == "direct") else "pending"
    if row.status == "pending":
        row.received_via = row.submitted_at = None
    db.commit()
    return admin_get(db, str(collab.id))


def admin_brand_file(db: Session, collab_id: str) -> tuple[Path, str]:
    _, row = _admin_brand(db, collab_id)
    return _file_or_404(row)


def admin_store_contract(db: Session, contract_id: str) -> dict:
    """매장 계약서 한 장 — 서명 그림까지(목록엔 서명 그림을 싣지 않는다)."""
    try:
        row = db.get(CollabContract, uuid.UUID(str(contract_id)))
    except ValueError:
        row = None
    if row is None or row.party != "store":
        raise HTTPException(status_code=404, detail="계약서를 찾을 수 없어요.")
    return {"id": str(row.id), "token": row.token, **_public_view(db, row)}
