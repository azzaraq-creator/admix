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
import logging
import re
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from src.config import get_settings
from src.services.collab_fee import closed_dates, store_period_fee
from src.models.advertiser_collab_request import AdvertiserCollabRequest
from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract, CollabDeal, CollabProductionItem
from src.models.user import User
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from src.services import signed_document_service as sds
from src.services import slack_notify

logger = logging.getLogger(__name__)

CONTRACT_FILE_DIR = "collab-contract"
# 스캔본 — PDF · 이미지만(인쇄해 서명한 계약서를 찍거나 스캔한 것), 20MB.
CONTRACT_FILE_EXTS = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".heic"}
CONTRACT_FILE_MAX = 20 * 1024 * 1024
# 손 서명 PNG(data URL) — SignaturePad 가 칸 크기의 2배로 내보낸다. 넉넉히 600KB.
SIGNATURE_MAX = 600 * 1024
SIGNATURE_PREFIX = "data:image/png;base64,"
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
# 입금 기한 기본값 — 계약서를 보내는 날 + 7일. 금액 · 기한은 계약서와 함께 보낸다(admix "계약서 보내기").
PAYMENT_NOTICE_DAYS = 7
# 받을 계좌 — 아직 정하지 않아 자리 값. 정해지면 여기만 바꾼다.
PAYMENT_ACCOUNT = {"bank": "OO은행", "number": "000-0000-0000-00", "holder": "admix"}
# notice = 진행 확정 뒤 admix가 금액 · 입금 기한을 정해 계약서를 보내기 전. 보내면 광고주가 서명해 보낸다(contract).
STAGES = ("matching", "notice", "contract", "payment", "production", "ready", "cancelled")
NOT_SENT_DETAIL = "admix가 금액 · 입금 기한을 정해 계약서를 보낸 뒤에 할 수 있어요."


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


def _ensure_store_rows(db: Session, collab: Collab) -> list[CollabContract]:
    """진행 확정한 콜라보의 확정 매장 중 계약서 줄이 없는 매장에 줄을 만든다. 만든 줄을 돌려준다(없으면 빈 목록).
    부르는 쪽은 커밋한 뒤 _notify_new 로 서명 요청 메일을 보낸다."""
    if _brand_row(db, collab) is None:
        return []
    have = {r.participant_id for r in _store_rows(db, collab)}
    added: list[CollabContract] = []
    for p in collab.participants:
        if p.status == "confirmed" and p.id not in have:
            row = CollabContract(collab_id=collab.id, party="store", participant_id=p.id, token=_new_token())
            db.add(row)
            added.append(row)
    if added:
        db.flush()
    return added


def _notify_new(db: Session, rows: list[CollabContract]) -> None:
    """새 매장 계약서 서명 요청 메일 — 커밋한 뒤에 부른다. 메일이 실패해도 요청은 그대로."""
    if not rows:
        return
    from src.services import collab_contract_mail

    try:
        collab_contract_mail.notify_created(db, rows)
    except Exception:
        logger.exception("매장 계약서 서명 요청 메일을 줄 세우지 못했어요")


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
    """확정 기한이 지나도 답하지 않은 확정 요청 매장 → 미참여(확정 기한 지남). 닫은 수. 커밋은 부르는 쪽에서.
    기한은 매장마다(117 — 진행 확정 뒤 대체 매장은 매장별 기한, 없으면 콜라보 기한)."""
    if collab.status == "cancelled":
        return 0
    now = _now()
    n = 0
    for p in collab.participants:
        if p.status == "requested" and now > cs.confirm_due_of(collab, p):
            cs._set_status(db, p, "declined", actor="admix", detail="확정 기한 지남")
            p.picked_at = None
            n += 1
    if n:
        db.flush()
    return n


def _needs_production(collab: Collab) -> bool:
    """진행 항목 중 준비 주체가 admix(admix 제작)인 것이 있는지."""
    return any(isinstance(it, dict) and it.get("prep") == "admix" for it in (collab.items or []))


def production_entries(collab: Collab) -> list[tuple[str, str]]:
    """admix 제작 항목 (이름, 진행 항목 이름) — 이름은 조건(note, 예: "A3 포스터")이 있으면 그것, 없으면 기본안 이름.
    제작비 줄 · 제작 기록(115)이 이 이름으로 잇는다. 같은 이름은 한 번만."""
    out: list[tuple[str, str]] = []
    for it in collab.items or []:
        if isinstance(it, dict) and it.get("prep") == "admix":
            name = str(it.get("note") or it.get("label") or "").strip()[:60]
            if name and all(name != n for n, _ in out):
                out.append((name, str(it.get("label") or "").strip()))
    return out


def _production_items(collab: Collab) -> list[str]:
    """admix 제작 항목 이름 — 제작비 칸의 기본 줄."""
    return [name for name, _ in production_entries(collab)]


def _production_unstarted(db: Session, collab: Collab) -> int:
    """아직 시작하지 않은 admix 제작 항목 수(115) — 입금 뒤 admix 할 일 "제작 시작"이 항목마다 하나."""
    names = _production_items(collab)
    if not names:
        return 0
    started = {
        r.label
        for r in db.query(CollabProductionItem.label).filter(
            CollabProductionItem.collab_id == collab.id, CollabProductionItem.started_at.isnot(None)
        )
    }
    return sum(1 for n in names if n not in started)


def _costs(deal: CollabDeal | None) -> list[dict]:
    """저장된 제작비 줄 — 이름 · 금액이 맞는 것만."""
    rows = (deal.production_costs if deal else None) or []
    return [
        {"label": str(r["label"]), "amount": int(r["amount"])}
        for r in rows
        if isinstance(r, dict) and r.get("label") and isinstance(r.get("amount"), int)
    ]


def _store_costs(deal: CollabDeal | None) -> list[dict]:
    """저장된 금액 협의 매장 금액 — 매장 · 금액이 맞는 것만."""
    rows = (deal.store_costs if deal else None) or []
    return [
        {"storeId": str(r["storeId"]), "name": str(r.get("name") or ""), "amount": int(r["amount"])}
        for r in rows
        if isinstance(r, dict) and r.get("storeId") and isinstance(r.get("amount"), int)
    ]


def _negotiable_stores(collab: Collab) -> list[dict]:
    """금액 협의(매장 금액 없음) 확정 매장 — 계약서 보낼 때 매장마다 금액을 적는다."""
    return [
        {"storeId": str(p.store.id), "name": p.store.name}
        for p in collab.participants
        if p.status == "confirmed" and p.store and p.store.collab_fee is None
    ]


def _period_fee(collab: Collab, store) -> int | None:
    """매장의 이 콜라보 금액 — 하루 금액 × 영업일(휴무일 뺌) − 기간 할인. 하루 금액이 없으면 None(금액 협의)."""
    return store_period_fee(store, collab.start_date, collab.end_date)


def _fixed_stores(collab: Collab) -> list[dict]:
    """금액 정한(매장 금액 있음) 확정 매장 — 계약서 금액 칸에 매장 이름으로 보인다.
    fee 는 이 콜라보 기간 금액(휴무일 뺌), dayFee 는 하루 금액, closedDays 는 기간 중 휴무일 수."""
    return [
        {
            "storeId": str(p.store.id),
            "name": p.store.name,
            "fee": _period_fee(collab, p.store),
            "dayFee": p.store.collab_fee,
            "closedDays": len(closed_dates(p.store.hours, collab.start_date, collab.end_date)),
        }
        for p in collab.participants
        if p.status == "confirmed" and p.store and p.store.collab_fee is not None
    ]


def _fee_total(collab: Collab) -> tuple[int, int]:
    """확정 매장 금액 합계(휴무일 뺀 기간 금액) · 금액 협의(금액 없음) 매장 수 — 입금 금액 기본값."""
    fees = [_period_fee(collab, p.store) if p.store else None for p in collab.participants if p.status == "confirmed"]
    return sum(f or 0 for f in fees), sum(1 for f in fees if f is None)


def _request_of(db: Session, collab: Collab) -> AdvertiserCollabRequest | None:
    return db.query(AdvertiserCollabRequest).filter(AdvertiserCollabRequest.collab_id == collab.id).first()


def _stage(collab: Collab, brand: CollabContract | None, deal: CollabDeal | None) -> str:
    if collab.status == "cancelled" or (deal and deal.cancelled_at):
        return "cancelled"
    if brand is None:
        return "matching"
    if not (deal and deal.payment_noticed_at):
        return "notice"
    if brand.status != "confirmed":
        return "contract"
    if not deal.paid_at:
        return "payment"
    if _needs_production(collab) and not deal.production_done_at:
        return "production"
    return "ready"


def _stores_changed(collab: Collab, deal: CollabDeal | None, store_costs: list[dict]) -> dict:
    """계약서를 보낸 뒤 매장이 바뀌었는지 — 다시 보내면 풀린다.
    바뀜 = 보낸 뒤 확정 매장이 진행 불가가 됐거나 대체 매장이 확정됐거나, 보낸 금액 협의 매장이 확정에서 빠졌다.
    gone 은 보낸 금액 협의 매장 중 지금 확정이 아닌 매장, fixed 는 금액 정한 매장이 빠지고(dropped) 들어온(added) 것 —
    다시 보낼 때 금액 정한 매장 합계를 그만큼 고쳐 채운다."""
    out: dict = {"changed": False, "gone": [], "fixed": []}
    sent = deal.payment_noticed_at if deal else None
    if sent is None:
        return out
    confirmed = {str(p.store_id) for p in collab.participants if p.status == "confirmed"}
    out["gone"] = [c["storeId"] for c in store_costs if c["storeId"] not in confirmed]
    changed = bool(out["gone"])
    for ch in collab.store_changes:
        if ch.created_at and ch.created_at > sent:
            changed = True
            store = ch.participant.store if ch.participant else None
            if store is not None and store.collab_fee is not None:
                out["fixed"].append(
                    {"storeId": str(store.id), "name": store.name, "fee": _period_fee(collab, store), "kind": "dropped"}
                )
        r = ch.replacement
        if r is not None and r.status == "confirmed" and r.confirmed_at and r.confirmed_at > sent:
            changed = True
            if r.store is not None and r.store.collab_fee is not None:
                out["fixed"].append(
                    {"storeId": str(r.store.id), "name": r.store.name, "fee": _period_fee(collab, r.store), "kind": "added"}
                )
    out["changed"] = changed
    return out


def _store_change_todo(collab: Collab, deal: CollabDeal | None) -> int:
    """진행 불가 매장의 대체 매장 제안이 돌아온 수(광고주 거절 · 매장 거절 · 기한 지남) — admix가 다시 제안할 일."""
    if collab.status == "cancelled" or (deal and deal.cancelled_at):
        return 0
    return sum(1 for ch in collab.store_changes if cs.change_state(ch) in ("rejected", "failed"))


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
    store_costs = _store_costs(deal)
    sc = _stores_changed(collab, deal, store_costs)
    fixed = deal.payment_amount if deal else None
    stores_amount = fixed + sum(c["amount"] for c in store_costs) if fixed is not None else None
    return {
        "collabId": str(collab.id),
        "requestId": str(req.id) if req else None,
        "brandName": collab.brand_name,
        "title": collab.title,
        "installDate": collab.install_date.isoformat(),
        "confirmDue": _iso(cs.confirm_due_of(collab)),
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
            # 계산서 합계 = 매장 금액 + 제작비. storesAmount = 금액 정한 매장(fixedAmount) + 금액 협의 매장(storeCosts).
            "amount": stores_amount + sum(c["amount"] for c in costs) if stores_amount is not None else None,
            "storesAmount": stores_amount,
            "fixedAmount": fixed,
            "storeCosts": store_costs,
            "productionCosts": costs,
            "account": PAYMENT_ACCOUNT,
            "noticedAt": _iso(deal.payment_noticed_at) if deal else None,
            "paidAt": _iso(deal.paid_at) if deal else None,
            "overdue": bool(due and not deal.paid_at and cs.today_kst() > due),
            # 보내기 전 기본값 — 오늘(보내는 날) + 7일 · 확정 매장 금액 합계(금액 협의 매장은 0으로 셈).
            "suggestedDue": (cs.today_kst() + timedelta(days=PAYMENT_NOTICE_DAYS)).isoformat() if brand else None,
            "suggestedAmount": total,
            "negotiable": negotiable,
            "negotiableStores": _negotiable_stores(collab),
            "fixedStores": _fixed_stores(collab),
            # 보낸 뒤 매장이 바뀜 — 금액을 고쳐 다시 보낼 일. droppedStoreIds 는 보낸 금액 협의 매장 중 지금 확정이 아닌 것.
            "storesChanged": sc["changed"],
            "droppedStoreIds": sc["gone"],
            # 금액 정한 매장이 빠지고 들어온 것 · 그만큼 고친 금액 정한 매장 합계(다시 보낼 때 기본값).
            "fixedChanges": sc["fixed"],
            "resendFixedAmount": (
                max(0, fixed + sum(f["fee"] if f["kind"] == "added" else -f["fee"] for f in sc["fixed"]))
                if fixed is not None
                else None
            ),
        },
        "production": {
            "needed": _needs_production(collab),
            # 제작비 칸의 기본 줄(admix 제작 항목).
            "items": _production_items(collab),
            # 아직 시작하지 않은 항목 수 — 단계가 production 일 때 admix 할 일.
            "todo": _production_unstarted(db, collab),
            "startedAt": _iso(deal.production_started_at) if deal else None,
            "doneAt": _iso(deal.production_done_at) if deal else None,
        },
        "storeChangeTodo": _store_change_todo(collab, deal),
        # 매장이 올려 검토를 기다리는 점검 사진 수(118) — admix가 확인해 광고주에게 올릴 일.
        "photoReview": 0 if deal and deal.cancelled_at else cs.collab_photo_review_count(collab),
    }


def _refresh(db: Session, collab: Collab) -> None:
    """볼 때 맞추기 — 확정 기한 지난 확정 요청 닫기 · 빠진 매장 계약서 줄 채우기. 바뀌었으면 커밋."""
    changed = _expire_overdue(db, collab) > 0
    added = _ensure_store_rows(db, collab)
    if changed or added:
        db.commit()
    _notify_new(db, added)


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


def advertiser_cancel(db: Session, user: User, request_id: str, *, notify: bool = False) -> dict:
    """광고주 취소 — 진행 확정 전(캠페인 취소) · 뒤(콜라보 취소) 모두. 콜라보를 취소로 바꿔 매장 화면에도 취소로 보인다.
    환불(진행 확정 뒤)은 admix가 기준에 따라 따로 처리한다.
    notify — 확정했던 매장의 회원에게 메일 · 카카오톡(라우터만 켠다, 테스트가 실제로 보내지 않게)."""
    req, collab = _my_collab(db, user, request_id)
    _cancel(db, collab, by="advertiser", notify=notify)
    return _advertiser_view(db, collab)


def admin_cancel(db: Session, collab_id: str, *, notify: bool = False) -> dict:
    """관리자가 광고주 대신 콜라보 취소 — 광고주 취소와 같다(참여 기록 · 사진 · 공지는 그대로, 확정 매장이 있어도 된다).
    매장에는 광고주 취소로 보이고 알림도 같은 글, 관리자 광고주 기록에만 대리로 남는다."""
    collab = cs._get_collab(db, collab_id)
    if collab.status == "cancelled":
        raise HTTPException(status_code=409, detail="이미 취소한 콜라보예요.")
    _cancel(db, collab, by="admix", notify=notify)
    return cs.admin_get(db, collab_id)


def _cancel(db: Session, collab: Collab, *, by: str, notify: bool) -> None:
    deal = _deal(db, collab, create=True)
    newly = collab.status != "cancelled"
    if newly:
        # 참여 중인 매장마다 "광고주가 콜라보 취소" 이력 — 매장 최근 활동 · 알림 · 참여 이력에 남는다(12-01).
        cs.log_collab_cancelled(collab, "brand")
        collab.status = "cancelled"
    if not deal.cancelled_at:
        deal.cancelled_at = _now()
        deal.cancelled_by = by
    db.commit()
    if newly and notify:
        # 확정했던 매장의 회원에게 메일 · 카카오톡 — 처음 취소할 때 한 번만.
        from src.services import collab_cancel_mail

        collab_cancel_mail.notify_cancelled(collab, deal.cancelled_at)


def proceed(db: Session, user: User, request_id: str) -> dict:
    """광고주 진행 확정 — 계약서 단계를 연다(광고주 계약서 + 확정 매장마다 매장 계약서). 이미 열었으면 그대로 돌려준다."""
    rs.ensure_verified_advertiser(user)
    req, collab = _my_collab(db, user, request_id)
    if req.status == "cancelled" or collab.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    # 처음 확정할 때와 어드민이 모집을 다시 연 뒤 다시 확정할 때만 알린다.
    closing = _brand_row(db, collab) is None or collab.recruit_closed_at is None
    _open_contracts(db, collab, by="advertiser")
    if closing:
        slack_notify.stores_all_confirmed(collab)
    return _advertiser_view(db, collab)


def _open_contracts(db: Session, collab: Collab, *, by: str) -> None:
    """진행 확정 — 광고주 계약서 줄 + 확정 매장마다 매장 계약서 줄. 이미 열었으면 빠진 매장만 채운다.
    by(advertiser · admix)는 처음 확정할 때만 남긴다.
    진행 확정 = 모집 마감(111). 어드민이 모집을 다시 열었으면 다시 누를 수 있고, 그때 모집을 다시 마감한다."""
    _expire_overdue(db, collab)
    first = _brand_row(db, collab) is None
    if first or not cs.recruit_closed(collab):
        if _confirmed_count(collab) == 0:
            raise HTTPException(status_code=409, detail="확정한 매장이 있어야 진행을 확정할 수 있어요.")
        if any(p.status == "requested" for p in collab.participants):
            raise HTTPException(status_code=409, detail="확정 요청에 아직 답하지 않은 매장이 있어요.")
    if first:
        db.add(CollabContract(collab_id=collab.id, party="brand"))
        _deal(db, collab, create=True).proceeded_by = by
    collab.recruit_closed_at = collab.recruit_closed_at or _now()
    db.flush()
    added = _ensure_store_rows(db, collab)
    db.commit()
    _notify_new(db, added)


def _ensure_sent(db: Session, collab: Collab) -> CollabDeal:
    """계약서를 보냈는지(금액 · 입금 기한을 정했는지) — 광고주 계약서 올리기 · 확인 · 입금 확인은 그 뒤에."""
    deal = _deal(db, collab)
    if deal is None or not deal.payment_noticed_at:
        raise HTTPException(status_code=409, detail=NOT_SENT_DETAIL)
    return deal


def add_event(db: Session, collab: Collab, kind: str, actor: str, detail: str | None = None, at=None) -> None:
    """콜라보 기록(113) 한 줄 — 커밋은 부르는 쪽에서."""
    from src.models.collab_contract import CollabEvent

    db.add(CollabEvent(collab_id=collab.id, kind=kind, actor=actor, detail=detail, created_at=at or _now()))


def reset_proceed(db: Session, collab: Collab) -> bool:
    """모집을 다시 열면 진행 확정을 되돌린다 — 다시 진행 확정할 때까지 계약 · 입금은 진행 전.
    광고주 계약서(파일 포함) · 서명 전 매장 계약서 · 진행 답 · 보낸 금액 · 입금 기한 · 제작 기록을 지운다.
    서명한 매장 계약서는 남긴다(그 매장 참여는 그대로라 다시 진행 확정하면 그대로 쓴다).
    광고주 계약서를 확인했거나 입금을 확인했으면 되돌리지 않는다(409). 지우는 진행 확정 · 계약서 올림 · 진행 답은
    광고주 기록에서 사라지지 않게 콜라보 기록(113)으로 옮긴다. 되돌렸으면 True. 커밋은 부르는 쪽에서."""
    brand = _brand_row(db, collab)
    deal = _deal(db, collab)
    if brand is None:
        return False
    if deal and deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 콜라보는 모집을 다시 열 수 없어요.")
    if brand.status == "confirmed":
        raise HTTPException(
            status_code=409,
            detail="광고주 계약서를 확인한 콜라보는 모집을 다시 열 수 없어요. 계약서 확인을 되돌린 뒤 열어 주세요.",
        )
    req = _request_of(db, collab)
    by = deal.proceeded_by if deal else None
    if by is None:
        by = "admix" if req is None or req.user_id is None else "advertiser"
    if deal and deal.decided_at:
        add_event(db, collab, "decision", "brand", at=deal.decided_at)
    add_event(db, collab, "proceeded", "admix" if by == "admix" else "brand", at=brand.created_at)
    if brand.submitted_at is not None and brand.received_via in ("upload", "direct"):
        add_event(db, collab, f"contract_{brand.received_via}", "brand", at=brand.submitted_at)
    old = _file_path(brand)
    if old is not None:
        old.unlink(missing_ok=True)
    db.delete(brand)
    for row in (
        db.query(CollabContract)
        .filter(CollabContract.collab_id == collab.id, CollabContract.party == "store", CollabContract.status != "signed")
        .all()
    ):
        db.delete(row)
    if deal is not None:
        deal.proceeded_by = None
        deal.decision = deal.decided_at = None
        deal.payment_due = deal.payment_amount = deal.production_costs = deal.store_costs = None
        deal.payment_noticed_at = None
        deal.production_started_at = deal.production_done_at = None
    db.flush()
    return True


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
    """서명 · 날인한 계약서 스캔본 올리기 — admix가 계약서를 보낸 뒤, 확인 전까지 다시 올릴 수 있다."""
    _, collab = _my_collab(db, user, request_id)
    row = _brand_or_409(db, collab)
    _ensure_sent(db, collab)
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
    _ensure_sent(db, collab)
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
    return {
        "status": row.status,
        "token": row.token,
        "signedAt": _iso(row.signed_at),
        # 서명한 회원(126) — 같은 매장 다른 회원 화면에 누가 서명했는지. 예전 서명은 서명자 이름.
        "signedBy": (cs.member_name(row.signed_user) or row.signer_name) if row.status == "signed" else None,
        "requestedAt": _iso(row.created_at),
    }


def store_get(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    """제휴사 화면 — 이 매장의 계약서(없으면 null). 서명 링크로 바로 들어간다."""
    store = ps.own_store(db, user, store_id)
    collab = cs._get_collab(db, collab_id)
    p = cs._participant(db, collab, store)
    if p is None or p.status != "confirmed":
        return {"contract": None}
    added = _ensure_store_rows(db, collab)
    if added:
        db.commit()
        _notify_new(db, added)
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
    # 설치 · 철수는 이 매장에 보낸 방문 안내(철수 기록)를 따라간다 — 매장 화면 날짜와 같게.
    install, removal = cs._held_span(collab, p) if collab else (None, None)
    return {
        "status": row.status,
        # 콜라보가 취소됐거나 매장 참여가 닫혔으면 서명하지 않는다.
        "closed": bool(collab is None or collab.status == "cancelled" or p is None or p.status != "confirmed"),
        "brandName": collab.brand_name if collab else "",
        "collabTitle": collab.title if collab else "",
        "installDate": install.isoformat() if install else None,
        "startDate": collab.start_date.isoformat() if collab else None,
        "endDate": collab.end_date.isoformat() if collab else None,
        "removalDate": removal.isoformat() if removal else None,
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
        who = cs.member_name(row.signed_user) or row.signer_name
        detail = "이미 서명한 계약서예요."
        if who and row.signed_at:
            detail = f"이미 {who}님이 {cs.kst_stamp(row.signed_at)}에 서명했어요."
        raise HTTPException(status_code=409, detail=detail)
    if view["closed"]:
        raise HTTPException(status_code=409, detail="서명할 수 없는 계약서예요. admix 담당자에게 문의해 주세요.")
    name = (signer_name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="서명하는 분 이름을 적어 주세요.")
    sig = _check_signature(signature or "")
    row.signed_at = _now()
    row.signed_user_id = user.id
    row.status = "signed"
    # 서명자 이름 · 손 서명은 보관 문서의 담당자 정보로(129) — 콜라보 · 매장을 지워도 문서는 남는다.
    sds.record_store_contract(db, row, user, signer_name=name[:100], signature=sig)
    db.commit()
    collab = db.get(Collab, row.collab_id)
    if collab is not None:
        p = db.get(CollabParticipant, row.participant_id) if row.participant_id else None
        slack_notify.store_contract_signed(user, collab, p.store if p else None, row)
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
    db: Session,
    collab_id: str,
    due: date,
    amount: int,
    production_costs: list[dict] | None = None,
    store_costs: list[dict] | None = None,
) -> dict:
    """계약서 보내기 — 진행 확정 뒤 금액 · 입금 기한을 정해 광고주 계약서와 함께 보낸다(광고주 화면에 바로 보인다).
    amount 는 금액 정한 확정 매장 합계, store_costs 는 금액 협의 매장마다 금액, production_costs 는 admix 제작 항목마다
    금액 — 계산서 합계는 셋을 더한 값.
    광고주 계약서를 확인하기 전까지 다시 보낼 수 있다. 광고주가 이미 서명해 보냈으면 다시 서명받는다(계약서 받기 전으로)."""
    collab = cs._get_collab(db, collab_id)
    brand = _brand_or_409(db, collab)
    prev = _deal(db, collab)
    stores_changed = _stores_changed(collab, prev, _store_costs(prev))["changed"]
    if brand.status == "confirmed" and not stores_changed:
        raise HTTPException(
            status_code=409, detail="광고주 계약서를 확인한 뒤엔 바꿀 수 없어요. 확인을 되돌린 뒤 바꿔 주세요."
        )
    costs = [
        {"label": str(c.get("label") or "").strip()[:60], "amount": int(c.get("amount") or 0)}
        for c in (production_costs or [])
    ]
    # 금액 협의 매장만 — 매장 이름은 서버 것으로.
    names = {s["storeId"]: s["name"] for s in _negotiable_stores(collab)}
    shops = [
        {"storeId": str(c.get("store_id") or ""), "amount": int(c.get("amount") or 0)} for c in (store_costs or [])
    ]
    if any(s["storeId"] not in names for s in shops):
        raise HTTPException(status_code=400, detail="금액 협의 매장이 아니에요. 새로 불러와 다시 적어 주세요.")
    shops = [{**s, "name": names[s["storeId"]]} for s in shops]
    if amount < 0 or any(c["amount"] < 0 for c in costs) or any(s["amount"] < 0 for s in shops):
        raise HTTPException(status_code=400, detail="금액을 다시 확인해 주세요.")
    if any(not c["label"] for c in costs):
        raise HTTPException(status_code=400, detail="제작 항목 이름을 적어 주세요.")
    if due < cs.today_kst():
        raise HTTPException(status_code=400, detail="입금 기한은 오늘 뒤로 정해 주세요.")
    deal = _deal(db, collab, create=True)
    if deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 뒤엔 바꿀 수 없어요. 확인을 되돌린 뒤 바꿔 주세요.")
    changed = (deal.payment_due, deal.payment_amount, deal.production_costs or None, deal.store_costs or None) != (
        due,
        int(amount),
        costs or None,
        shops or None,
    )
    if deal.payment_noticed_at and (changed or stores_changed) and brand.status in ("submitted", "confirmed"):
        # 보낸 계약서에 광고주가 서명해 보냈는데(확인까지 했어도) 금액 · 기한 · 매장이 바뀌었다 — 바뀐 계약서로 다시 받는다.
        # 처음 보낼 때 이미 받아 둔 계약서(보내기 전에 받은 원본 등)는 그대로 둔다.
        old = _file_path(brand)
        if old is not None:
            old.unlink(missing_ok=True)
        brand.file_url = brand.file_name = brand.file_size = None
        brand.status, brand.received_via, brand.submitted_at, brand.confirmed_at = "pending", None, None, None
    deal.payment_due, deal.payment_amount, deal.payment_noticed_at = due, int(amount), _now()
    deal.production_costs = costs or None
    deal.store_costs = shops or None
    db.commit()
    return admin_get(db, collab_id)


def admin_mark_paid(db: Session, collab_id: str, paid: bool, at: datetime | None = None) -> dict:
    """입금 확인 · 되돌리기 — 광고주 계약서를 확인한 뒤. 되돌리면 시작한 제작 기록은 둔다(잘못 누른 경우)."""
    collab = cs._get_collab(db, collab_id)
    deal = _ensure_sent(db, collab)
    brand = _brand_row(db, collab)
    if paid and (brand is None or brand.status != "confirmed"):
        raise HTTPException(status_code=409, detail="광고주 계약서를 확인한 뒤에 입금을 확인해요.")
    if paid and _stores_changed(collab, deal, _store_costs(deal))["changed"]:
        raise HTTPException(status_code=409, detail="매장이 바뀐 계약서를 다시 보낸 뒤에 입금을 확인해요.")
    # 입금이 실제로 들어온 때 — 고르지 않으면 지금. 이미 확인했으면 그 때만 고친다.
    deal.paid_at = cs.chosen_at(at, "입금 확인") if paid else None
    db.commit()
    return admin_get(db, collab_id)


def admin_set_payment_due(db: Session, collab_id: str, due: date) -> dict:
    """입금 기한만 고치기 — 계약서를 다시 보내지 않고. 광고주 화면 · 입금 지연 할 일이 바로 따라간다.
    계약서를 보낸 뒤 · 입금 확인 전에만, 오늘 이후로."""
    collab = cs._get_collab(db, collab_id)
    deal = _deal(db, collab)
    if deal is None or not deal.payment_noticed_at:
        raise HTTPException(status_code=409, detail="계약서를 보낸 뒤에 입금 기한을 고칠 수 있어요.")
    if deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 뒤엔 바꿀 수 없어요. 확인을 되돌린 뒤 바꿔 주세요.")
    if due < cs.today_kst():
        raise HTTPException(status_code=400, detail="입금 기한은 오늘 뒤로 정해 주세요.")
    deal.payment_due = due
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
        # 콜라보가 아니라 아직 시작하지 않은 제작 항목 수.
        "productionTodo": sum(v["production"]["todo"] for v in items if v["stage"] == "production"),
        "storeChangeTodo": sum(v["storeChangeTodo"] for v in items),
        "photoReview": sum(v["photoReview"] for v in items),
        # 보낸 뒤 매장이 바뀐 계약서(입금 확인 전) — 금액을 고쳐 다시 보낸다.
        "contractResend": sum(
            1
            for v in items
            if v["stage"] != "cancelled" and v["payment"]["storesChanged"] and not v["payment"]["paidAt"]
        ),
    }
    return {"items": items, "counts": counts}


def _admin_brand(db: Session, collab_id: str) -> tuple[Collab, CollabContract]:
    collab = cs._get_collab(db, collab_id)
    return collab, _brand_or_409(db, collab)


def admin_upload_brand(db: Session, collab_id: str, file: UploadFile) -> dict:
    """admix가 받은 광고주 계약서 스캔본을 대신 올린다 — admix가 올렸으니 바로 확인 완료. 계약서를 보낸 뒤에."""
    collab, row = _admin_brand(db, collab_id)
    _ensure_sent(db, collab)
    _save_file(row, file)
    now = _now()
    row.status, row.received_via = "confirmed", "admin"
    row.submitted_at, row.confirmed_at = now, now
    db.commit()
    return admin_get(db, str(collab.id))


def admin_confirm_brand(db: Session, collab_id: str, at: datetime | None = None) -> dict:
    """광고주 계약서 확인 완료 — 스캔본을 보고 · 원본을 받고. 광고주가 아무것도 안 보냈어도 원본을 받았으면 확인한다.
    확인한 때(at)는 고를 수 있다(비면 지금). 이미 확인했으면 그 때만 고친다. 계약서(금액 · 입금 기한)를 보낸 뒤에."""
    collab, row = _admin_brand(db, collab_id)
    _ensure_sent(db, collab)
    when = cs.chosen_at(at, "계약서 확인")
    if row.status == "pending":
        # 광고주가 알리기 전에 원본을 받은 경우 — 받은 때도 확인한 때로.
        row.received_via = row.received_via or "direct"
        row.submitted_at = when
    elif row.received_via == "direct":
        row.submitted_at = when
    elif row.submitted_at and when < row.submitted_at:
        raise HTTPException(status_code=400, detail="확인한 때는 계약서를 받은 때보다 앞설 수 없어요.")
    row.status, row.confirmed_at = "confirmed", when
    db.commit()
    return admin_get(db, str(collab.id))


def admin_reopen_brand(db: Session, collab_id: str) -> dict:
    """확인 되돌리기 — 잘못 눌렀을 때 · 금액 · 기한을 바꿔 다시 보낼 때. 받은 것이 있으면 확인 대기로, 없으면 받기 전으로.
    입금을 확인한 뒤엔 못 한다."""
    collab, row = _admin_brand(db, collab_id)
    deal = _deal(db, collab)
    if deal and deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 뒤엔 되돌릴 수 없어요. 입금 확인을 먼저 되돌려 주세요.")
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
