"""콜라보 계약서(110) — 광고주 진행 확정 · 광고주 계약서(스캔 · 직접 전달) · 매장 전용 계약서(전자 서명 링크) · 어드민 확인.

- router(/partners) — 광고주(의뢰 id로) · 제휴사 매장(콜라보 id + 매장 id) · 매장 서명 링크(token, 그 매장 연결 회원만).
- admin_router(/admin/collab) — 콜라보 상세의 계약서 칸 · "계약 · 입금" 목록. 권한 "collab".
같은 날 사용자 흐름에 맞춰 거래(collab_deal) — 목표 미달 진행 답 · 광고주 취소 · 입금 기한 공지 · 입금 확인 · admix 제작도 여기서.
"""
from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.database import get_db
from src.models.admin import Admin
from src.models.user import User
from src.services import collab_contract_service as cc
from src.services import collab_production_service as cp
from src.utils.deps import get_current_user, require_permission

router = APIRouter(prefix="/partners", tags=["collab-contracts"])
admin_router = APIRouter(prefix="/admin/collab", tags=["admin-collab"])
Perm = Depends(require_permission("collab"))


# ── 광고주 ───────────────────────────────────────────────────────────────


@router.get("/me/collab-deals")
def my_deals(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    """모집을 시작한 내 콜라보의 거래 — 진행 답 · 진행 확정 · 계약서 · 입금 · 제작 · 단계."""
    return cc.advertiser_list(db, user)


@router.post("/me/collab-requests/{request_id}/decide")
def decide(request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """목표 매장을 채우지 못했지만 이대로 진행."""
    return cc.advertiser_decide(db, user, request_id)


@router.post("/me/collab-requests/{request_id}/collab-cancel")
def cancel_collab(request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """모집을 시작한 콜라보 취소(캠페인 취소 · 진행 확정 뒤 취소)."""
    return cc.advertiser_cancel(db, user, request_id, notify=True)


@router.get("/me/collab-requests/{request_id}/production")
def my_production(request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """내 콜라보 admix 제작 — 항목마다 시작 · 완료와 시안 · 과정 · 완료 사진(시작 메모 · 올린 사람은 빼고)."""
    return cp.advertiser_get(db, user, request_id)


@router.get("/me/collab-requests/{request_id}/contract")
def my_contract(request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """내 콜라보 계약서 — 진행 확정 전이면 proceededAt · brand 가 비어 있다."""
    return cc.advertiser_get(db, user, request_id)


@router.post("/me/collab-requests/{request_id}/contract/proceed")
def proceed(request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """진행 확정 — 광고주 계약서 · 확정 매장의 매장 계약서가 생긴다."""
    return cc.proceed(db, user, request_id)


@router.post("/me/collab-requests/{request_id}/contract/file")
def upload_my_contract(
    request_id: str,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """서명 · 날인한 계약서 스캔본(PDF · 사진, 20MB)."""
    return cc.advertiser_upload(db, user, request_id, file)


@router.post("/me/collab-requests/{request_id}/contract/direct")
def send_contract_directly(
    request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    """원본을 직접 전달할게요."""
    return cc.advertiser_direct(db, user, request_id)


@router.get("/me/collab-requests/{request_id}/contract/file")
def my_contract_file(
    request_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> FileResponse:
    path, filename = cc.advertiser_file(db, user, request_id)
    return FileResponse(path, filename=filename)


# ── 제휴사 매장 ──────────────────────────────────────────────────────────


@router.get("/me/collabs/{collab_id}/contract")
def store_contract(
    collab_id: str,
    store_id: str = Query(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """이 매장의 매장 계약서 — 확정 매장 · 광고주 진행 확정 뒤에만 있다(없으면 contract: null)."""
    return cc.store_get(db, user, collab_id, store_id)


# ── 서명 링크(로그인 · 그 매장 연결 회원만, 12-01 사용자) ────────────────


class ContractSignIn(BaseModel):
    signer_name: str = Field(..., max_length=100)
    # 손 서명 PNG data URL(SignaturePad).
    signature: str = Field(..., max_length=cc.SIGNATURE_MAX)


@router.get("/contracts/{token}")
def public_contract(token: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return cc.public_get(db, user, token)


@router.post("/contracts/{token}/sign")
def sign_contract(
    token: str, body: ContractSignIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    return cc.public_sign(db, user, token, body.signer_name, body.signature)


# ── 어드민 ───────────────────────────────────────────────────────────────


class ProductionCostIn(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    amount: int = Field(..., ge=0, le=10_000_000_000)


class StoreCostIn(BaseModel):
    store_id: str = Field(..., min_length=1, max_length=40)
    amount: int = Field(..., ge=0, le=10_000_000_000)


class PaymentNoticeIn(BaseModel):
    due_date: date
    # 금액 정한 확정 매장 합계 — 계산서 합계는 이 금액 + 금액 협의 매장 금액 + 제작비.
    amount: int = Field(..., ge=0, le=10_000_000_000)
    # admix 제작비 — 제작 항목마다 금액.
    production_costs: list[ProductionCostIn] = Field(default_factory=list, max_length=20)
    # 금액 협의 매장 금액 — 매장마다.
    store_costs: list[StoreCostIn] = Field(default_factory=list, max_length=200)


class PaidIn(BaseModel):
    paid: bool = True
    # 입금이 실제로 들어온 때 — 비면 지금.
    at: datetime | None = None


class PaymentDueIn(BaseModel):
    due_date: date


class BrandConfirmIn(BaseModel):
    # 확인한 때 — 비면 지금.
    at: datetime | None = None


class ProductionItemIn(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    action: str = Field(..., pattern="^(start|note|done|undone|reset|start_at|done_at)$")
    # 어떻게 시작했는지 — start · note 때.
    note: str | None = Field(default=None, max_length=1000)
    # 실제로 한 때 — start · done(비면 지금) · start_at · done_at(필수).
    at: datetime | None = None


@admin_router.get("/deals")
def admin_deals(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """계약 · 입금 — 확정 매장이 생긴 콜라보의 진행 확정 · 계약서 · 입금 · 제작, 할 일 수."""
    return cc.admin_list(db)


@admin_router.post("/collabs/{collab_id}/contracts/proceed")
def admin_proceed(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """광고주 대신 진행 확정(가입하지 않은 광고주 · 전화로 받은 확정)."""
    return cc.admin_proceed(db, collab_id)


@admin_router.post("/collabs/{collab_id}/payment")
def admin_notice_payment(
    collab_id: str, body: PaymentNoticeIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """입금 기한 · 금액 알리기(다시 보내면 바꾼다)."""
    return cc.admin_notice_payment(
        db,
        collab_id,
        body.due_date,
        body.amount,
        [c.model_dump() for c in body.production_costs],
        [c.model_dump() for c in body.store_costs],
    )


@admin_router.post("/collabs/{collab_id}/payment/paid")
def admin_mark_paid(collab_id: str, body: PaidIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return cc.admin_mark_paid(db, collab_id, body.paid, body.at)


@admin_router.post("/collabs/{collab_id}/payment/due")
def admin_payment_due(collab_id: str, body: PaymentDueIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """입금 기한만 고치기 — 계약서를 보낸 뒤 · 입금 확인 전."""
    return cc.admin_set_payment_due(db, collab_id, body.due_date)


@admin_router.get("/production")
def admin_production_list(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """admix 제작 메뉴 — 콜라보마다 흩어진 admix 제작 항목을 한 줄씩(설치일 순)."""
    return cp.admin_list(db)


@admin_router.get("/collabs/{collab_id}/production")
def admin_production(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """admix 제작 — 항목마다 어떻게 시작했는지 · 시작 · 완료와 시안 · 과정 · 완료 사진."""
    return cp.admin_get(db, collab_id)


@admin_router.post("/collabs/{collab_id}/production/item")
def admin_production_item(
    collab_id: str, body: ProductionItemIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """제작 항목 하나 시작 · 시작 메모 고치기 · 완료 · 되돌리기 — 입금 확인 뒤에만."""
    return cp.admin_act(db, collab_id, body.label, body.action, body.note, body.at)


@admin_router.post("/collabs/{collab_id}/production/photos")
def admin_production_photo(
    collab_id: str,
    label: str = Form(..., min_length=1, max_length=60),
    step: str = Form(...),
    file: UploadFile = File(...),
    admin: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """제작 사진 올리기 — step: draft 시안 · process 과정 · done 완료."""
    return cp.admin_upload(db, collab_id, label, step, file, admin.name or admin.email)


@admin_router.delete("/production-photos/{photo_id}")
def admin_delete_production_photo(photo_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return cp.admin_delete_photo(db, photo_id)


@admin_router.get("/collabs/{collab_id}/contracts")
def admin_contracts(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return cc.admin_get(db, collab_id)


@admin_router.post("/collabs/{collab_id}/contracts/brand/file")
def admin_upload_brand_contract(
    collab_id: str, file: UploadFile = File(...), _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """메일 등으로 받은 광고주 계약서 스캔본을 대신 올린다(바로 확인 완료)."""
    return cc.admin_upload_brand(db, collab_id, file)


@admin_router.get("/collabs/{collab_id}/contracts/brand/file")
def admin_brand_contract_file(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> FileResponse:
    path, filename = cc.admin_brand_file(db, collab_id)
    return FileResponse(path, filename=filename)


@admin_router.post("/collabs/{collab_id}/contracts/brand/confirm")
def admin_confirm_brand_contract(
    collab_id: str, body: BrandConfirmIn | None = None, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    return cc.admin_confirm_brand(db, collab_id, body.at if body else None)


@admin_router.post("/collabs/{collab_id}/contracts/brand/reopen")
def admin_reopen_brand_contract(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return cc.admin_reopen_brand(db, collab_id)


@admin_router.get("/contracts/{contract_id}")
def admin_store_contract(contract_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """매장 계약서 한 장(서명 그림 포함)."""
    return cc.admin_store_contract(db, contract_id)
