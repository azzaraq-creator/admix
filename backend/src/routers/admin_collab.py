"""콜라보 어드민(/admin/collab/...) — 제휴사 회원 · 사업자 인증 · 광고주 회원(읽기) · 광고주 콜라보 의뢰(읽기, 081) · 수정 요청 · 콜라보 모집~진행.

매장 등록 · 수정은 routers/partners.admin_router(/admin/partners/stores). 권한은 모두 "collab"(마스터는 전체).
"""
from __future__ import annotations

import uuid
from datetime import date, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.database import get_db
from src.models.admin import Admin
from src.routers.partners import CollabRequestIn
from src.services import (
    collab_advertiser_service,
    collab_contract_service,
    collab_open_kakao,
    collab_open_mail,
    collab_request_service,
    collab_request_setting_service,
    collab_service,
    kakao_template_service,
    mail_template_service,
    member_service,
    member_withdrawal_service,
    partners_service,
    signed_document_service,
)
from src.utils.deps import require_permission
from src.utils.download import attachment

router = APIRouter(prefix="/admin/collab", tags=["admin-collab"])
Perm = Depends(require_permission("collab"))


def _data(body: BaseModel) -> dict:
    return body.model_dump(exclude_unset=True)


@router.get("/summary")
def summary(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_summary(db)


@router.post("/images")
def upload_image(file: UploadFile = File(...), _: Admin = Perm) -> dict:
    """브랜드 사진 등 — 받은 주소를 콜라보 저장에 담는다."""
    return {"url": partners_service.upload_image(file, folder="brand", max_side=1200)}


# ── 매장 유형 관리(이름 · 등급별 하루 금액 추가 · 수정 · 삭제) ────────────────────────────


class StoreTypeIn(BaseModel):
    name: str | None = Field(default=None, max_length=40)
    sort_order: int | None = None
    # 등급별 하루 금액(원) {"S": 400000, …}(135) — 보낸 등급만 바꾼다.
    grade_fees: dict[str, int | None] | None = None


@router.get("/store-types")
def list_store_types(_: Admin = Perm, db: Session = Depends(get_db)) -> list[dict]:
    return partners_service.list_store_types(db)


@router.post("/store-types", status_code=status.HTTP_201_CREATED)
def create_store_type(body: StoreTypeIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return partners_service.create_store_type(db, _data(body))


@router.patch("/store-types/{type_id}")
def update_store_type(type_id: int, body: StoreTypeIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return partners_service.update_store_type(db, type_id, _data(body))


@router.delete("/store-types/{type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_store_type(type_id: int, _: Admin = Perm, db: Session = Depends(get_db)) -> Response:
    partners_service.delete_store_type(db, type_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── 의뢰서 업종별 추천(콜라보 의뢰 메뉴의 팝업, 읽기는 /partners/industry-presets) ──────


class IndustryPresetIn(BaseModel):
    id: str | None = Field(default=None, max_length=40)
    label: str = Field(max_length=40)
    items: list[str] = Field(default_factory=list, max_length=10)


class IndustryPresetsIn(BaseModel):
    presets: list[IndustryPresetIn] = Field(max_length=50)


@router.put("/industry-presets")
def save_industry_presets(body: IndustryPresetsIn, _: Admin = Perm, db: Session = Depends(get_db)) -> list[dict]:
    return collab_request_setting_service.set_industry_presets(db, [p.model_dump() for p in body.presets])


# ── 제휴사 회원 ────────────────────────────────────────────────────────


@router.get("/members")
def list_members(
    keyword: str | None = Query(default=None),
    agreement: str | None = Query(default=None),
    biz: str | None = Query(default=None),
    store: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    total, items = partners_service.admin_list_members(
        db, keyword=keyword, agreement=agreement, biz=biz, store=store, page=page, page_size=page_size
    )
    return {"total": total, "items": items}


@router.get("/members/lookup")
def lookup_member(code: str = Query(..., min_length=1), _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """고유번호(P-0001)로 회원 미리 보기 — 매장에 연결하기 전 확인."""
    return partners_service.admin_lookup_member(db, code)


@router.get("/withdrawals")
def list_partner_withdrawals(
    state: str = Query(default="pending"),
    keyword: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """탈퇴 회원(128) — 콜라보 관리자는 제휴사 회원만."""
    out = member_withdrawal_service.admin_list(
        db, state=state, category="partner", keyword=keyword, page=page, page_size=page_size
    )
    return {**out, "counts": member_withdrawal_service.admin_counts(db, "partner")}


@router.get("/withdrawals/{user_id}/records")
def partner_withdrawal_records(user_id: uuid.UUID, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """탈퇴한 제휴사 회원 한 명의 문의 · 접속 기록."""
    return member_withdrawal_service.member_records(db, user_id, category="partner")


@router.get("/documents")
def list_signed_documents(
    kind: str = Query(default="agreement"),
    state: str | None = Query(default=None),
    keyword: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """협약서 · 계약서 보관(129) — 기본협약서 · 콜라보 매장 계약서. 탈퇴한 회원 것도 남는다."""
    return signed_document_service.admin_list(
        db, kind=kind, state=state, keyword=keyword, page=page, page_size=page_size
    )


class SignedDocumentExport(BaseModel):
    kind: str = "agreement"
    ids: list[str] | None = Field(default=None, max_length=500)
    state: str | None = None
    keyword: str | None = None


@router.post("/documents/export")
def export_signed_documents(body: SignedDocumentExport, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """협약서 · 계약서 한꺼번에 받기 — 고른 것 또는 목록 조건 전부를 담당자 정보까지. 읽기만 하고, 고른 수가 길어 본문으로 받는다."""
    items = signed_document_service.admin_export(
        db, kind=body.kind, ids=body.ids, state=body.state, keyword=body.keyword
    )
    return {"items": items}


@router.get("/documents/{document_id}")
def get_signed_document(document_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """문서 한 장 + 담당자 정보(10년 지나 지웠으면 null)."""
    return signed_document_service.admin_get(db, document_id)


@router.get("/members/{member_id}")
def get_member(member_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return partners_service.admin_get_member(db, member_id)


@router.get("/members/{member_id}/logins")
def member_logins(
    member_id: str,
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """제휴사 회원 로그인 기록(100) — 일시 · 방법(이메일 · 소셜 · 자동 로그인) · IP · 기기, 최근 것부터 한 쪽씩."""
    return partners_service.admin_member_logins(db, member_id, page, size)


class MemberUpdateIn(BaseModel):
    # 연락처 — 숫자 9 ~ 11자리('-'는 빼고 저장), 비우면 지운다. 비밀번호는 어드민에서 바꾸지 않는다(문의).
    phone: str | None = Field(default=None, max_length=20)
    # 마케팅 정보 받을 방법(083) — 관리자가 회원 상세 체크박스로 바꾼다(11-25). 하나라도 켜면 동의, 둘 다 끄면 비동의.
    marketing_sms: bool | None = None
    marketing_email: bool | None = None


@router.patch("/members/{member_id}")
def update_member(member_id: str, body: MemberUpdateIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """제휴사 회원 정보 바꾸기 — 연락처 · 마케팅 수신(카카오톡 · 이메일)."""
    return partners_service.admin_update_member(db, member_id, _data(body))


class AgreementActionIn(BaseModel):
    action: str = Field(pattern="^(terminate|cancel)$")


@router.post("/members/{member_id}/agreement")
def agreement_action(member_id: str, body: AgreementActionIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """기본협약 해지(갱신 거절 — 다음 자동 갱신일까지 유효) · 해지 취소(096)."""
    return partners_service.admin_agreement_action(db, member_id, body.action)


class BizActionIn(BaseModel):
    action: str = Field(pattern="^(verify|reject|reset)$")
    reason: str | None = Field(default=None, max_length=500)


@router.post("/members/{member_id}/biz")
def biz_action(
    member_id: str,
    body: BizActionIn,
    background: BackgroundTasks,
    admin: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """사업자 인증 — 인증 완료 · 반려 · 되돌리기(임시 승인은 11-18에 없앴다). 인증 완료 · 반려는 제휴사에게 메일."""
    return partners_service.admin_biz_action(db, member_id, body.action, body.reason, admin.id, background)


@router.get("/members/{member_id}/biz-file")
def biz_file(member_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> FileResponse:
    member = partners_service.admin_get_member(db, member_id)
    path, filename = member_service.get_license_file(db, uuid.UUID(member["id"]))
    return FileResponse(path, filename=filename)


@router.post("/members/{member_id}/biz-file")
async def upload_biz_file(
    member_id: str, file: UploadFile = File(...), _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """관리자가 받은 사업자등록증을 대신 올린다(2026-11-19 사용자) — 검토 대기가 되고, 확인한 뒤 인증 완료를 누른다."""
    return partners_service.admin_upload_biz_file(db, member_id, file.filename, await file.read())


class LinkStoreIn(BaseModel):
    store_code: str = Field(min_length=1, max_length=20)


@router.post("/members/{member_id}/stores")
def link_store(member_id: str, body: LinkStoreIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """매장 ID(S-0001)로 이 회원에게 매장을 잇는다."""
    return partners_service.admin_link_store(db, member_id, body.store_code)


@router.delete("/members/{member_id}/stores/{store_id}")
def unlink_store(member_id: str, store_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return partners_service.admin_unlink_store(db, member_id, store_id)


# ── 광고주 회원(읽기 전용, 11-10) ───────────────────────────────────────


@router.get("/advertisers")
def list_advertisers(
    keyword: str | None = Query(default=None),
    biz: str | None = Query(default=None),
    brand: str | None = Query(default=None),
    card: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    total, items = collab_advertiser_service.admin_list(
        db, keyword=keyword, biz=biz, brand=brand, card=card, page=page, page_size=page_size
    )
    return {"total": total, "items": items}


@router.get("/advertisers/{member_id}")
def get_advertiser(member_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_advertiser_service.admin_get(db, member_id)


class AdvertiserBizIn(BaseModel):
    # 비우면 지운다. 사업자번호는 서비스가 숫자 10자리 → 000-00-00000 으로 맞춘다(11-18). 길이는 표 칸에 맞춘다.
    business_name: str | None = Field(default=None, max_length=200)
    business_registration_no: str | None = Field(default=None, max_length=30)


@router.patch("/advertisers/{member_id}/biz")
def update_advertiser_biz(
    member_id: str, body: AdvertiserBizIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """광고주 사업자 상호 · 사업자번호 저장(인증 상태는 그대로)."""
    return collab_advertiser_service.admin_update_biz(db, member_id, _data(body))


class AdvertiserBizActionIn(BaseModel):
    action: str = Field(pattern="^(verify|reject|reset)$")
    reason: str | None = Field(default=None, max_length=500)


@router.post("/advertisers/{member_id}/biz")
def advertiser_biz_action(
    member_id: str,
    body: AdvertiserBizActionIn,
    background: BackgroundTasks,
    admin: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """광고주 사업자 인증 — 인증 완료 · 반려 · 되돌리기(임시 승인은 제휴사만). 인증 완료 · 반려는 광고주에게 메일."""
    return collab_advertiser_service.admin_biz_action(
        db, member_id, body.action, body.reason, admin.id, background
    )


@router.get("/advertisers/{member_id}/biz-rejections/{rejection_id}/file")
def advertiser_biz_rejection_file(
    member_id: str, rejection_id: str, _: Admin = Perm, db: Session = Depends(get_db)
) -> FileResponse:
    """지난 반려 때 올렸던 사업자등록증(095) — 다시 올려도 예전 파일은 남아 있다."""
    path, filename = collab_advertiser_service.rejection_file(db, member_id, rejection_id)
    return FileResponse(path, filename=filename)


@router.get("/advertisers/{member_id}/business-card")
def advertiser_business_card(member_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> FileResponse:
    path, filename = collab_advertiser_service.business_card_file(db, member_id)
    return FileResponse(path, filename=filename)


@router.get("/business-registrations")
def business_registrations(
    page: int = Query(1, ge=1),
    page_size: int = Query(12, ge=1, le=60),
    category: str | None = Query(None, pattern="^(partner|advertiser)$"),
    status: str | None = None,
    keyword: str | None = None,
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """사업자등록증 모아 보기(11-26) — 제휴사 · 광고주 회원이 올린 등록증, 최근 올린 것부터."""
    total, items = member_service.list_business_licenses(
        db,
        categories={"partner", "advertiser"},
        category=category,
        status=status,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return {"total": total, "items": items}


@router.get("/business-registrations/download")
def business_registrations_download(
    category: str | None = Query(None, pattern="^(partner|advertiser)$"),
    status: str | None = None,
    keyword: str | None = None,
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """사업자등록증 한꺼번에 내려받기(11-26) — 목록과 같은 조건의 제휴사 · 광고주 등록증 전부를 zip 하나로."""
    out, _count = member_service.business_licenses_zip(
        db, categories={"partner", "advertiser"}, category=category, status=status, keyword=keyword
    )
    name, ascii_name = member_service.license_zip_names()
    return attachment(out, name, ascii_name=ascii_name, media_type="application/zip")


@router.get("/advertisers/{member_id}/biz-file")
def advertiser_biz_file(member_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> FileResponse:
    path, filename = collab_advertiser_service.license_file(db, member_id)
    return FileResponse(path, filename=filename)


# ── 광고주 콜라보 의뢰(읽기, 081) ───────────────────────────────────────


@router.get("/collab-requests")
def list_collab_requests(
    keyword: str | None = Query(default=None),
    status_: str | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """최근 보낸 순. status=active(접수 · 광고주 확인 중 · 광고주 수정) · new(아직 안 연 것) · viewed(연 것) · cancelled ·
    기획안 상태(submitted · proposed · revised · confirmed)."""
    total, items = collab_request_service.admin_list(
        db, keyword=keyword, status=status_, page=page, page_size=page_size
    )
    return {"total": total, "items": items}


class AdminCollabRequestIn(CollabRequestIn):
    """admix가 광고주 대신 쓰는 의뢰서(103) — 광고주 의뢰서 칸 + 고른 광고주 회원.
    가입하지 않은 광고주면 user_id · brand_id 없이 광고주(회사) 이름 · 브랜드 이름을 글로 적는다."""

    user_id: str | None = Field(default=None, max_length=40)
    brand_id: str | None = Field(default=None, max_length=40)
    guest_company: str | None = Field(default=None, max_length=300)
    guest_brand: str | None = Field(default=None, max_length=300)


class AdminCollabRequestConfirmIn(BaseModel):
    round: int


@router.post("/collab-requests", status_code=status.HTTP_201_CREATED)
def create_collab_request(body: AdminCollabRequestIn, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """의뢰서 작성(2026-11-27 사용자: "관리자가 직접 의뢰서 작성해서 올릴 수 있게") — 광고주가 전화로 부탁할 때처럼
    admix가 대신 써서 올린다. 그 광고주의 의뢰로 쌓이고 접수 상태로 시작한다."""
    return collab_request_service.admin_create(db, admin, body.model_dump())


@router.get("/collab-requests/{request_id}")
def get_collab_request(request_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """의뢰서 한 장 — 처음 열면 사이드 메뉴 숫자에서 빠진다."""
    return collab_request_service.admin_get(db, request_id)


@router.get("/collab-requests/{request_id}/plan-file")
def collab_request_plan_file(request_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> FileResponse:
    path, filename = collab_request_service.plan_file(db, request_id)
    return FileResponse(path, filename=filename)


class PlanRoundIn(BaseModel):
    """기획안 한 차수 — 고친 내용 전부 · 항목별 수정 이유 · 펼쳐 둔 차수(그사이 바뀌었으면 409)."""

    content: dict
    notes: dict[str, str] = Field(default_factory=dict)
    baseRound: int


@router.post("/collab-requests/{request_id}/plan-files", status_code=status.HTTP_201_CREATED)
def upload_collab_request_round_file(
    request_id: str, file: UploadFile = File(...), _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """admix 기획안 첨부 올리기 — {id, name, size, by} 를 돌려준다. 기획안 보낼 때 content.files 에 넣어야 광고주에게 간다."""
    return collab_request_service.admin_upload_round_file(db, request_id, file)


@router.get("/collab-requests/{request_id}/plan-files/{file_id}")
def collab_request_round_file(
    request_id: str, file_id: str, _: Admin = Perm, db: Session = Depends(get_db)
) -> FileResponse:
    """기획안 첨부 받기 — "request" 는 광고주 의뢰서 첨부."""
    path, filename = collab_request_service.admin_round_file(db, request_id, file_id)
    return FileResponse(path, filename=filename)


class StartRecruitingIn(BaseModel):
    """매장 모집 시작(101) — 화면이 확정 기획안 일정으로 센 날짜(YYYY-MM-DD, 확정 기한은 시각까지)."""

    recruit_start: str
    recruit_end: str
    confirm_due: str
    install_date: str
    removal_date: str
    # 테스트로 열기(125) — 제휴사 회원 고유번호(P-…). 있으면 이 회원들에게만 보이고 알림도 이들에게만 간다.
    test_partner_codes: list[str] | None = None


@router.get("/recruiting")
def recruit_board(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """매장 모집(2026-11-26) — 모집 시작 전 확정 의뢰(ready) · 모집 현황 콜라보(collabs)."""
    return collab_request_service.admin_recruit_board(db)


@router.post("/collab-requests/{request_id}/start-recruiting", status_code=status.HTTP_201_CREATED)
def start_recruiting(
    request_id: str,
    body: StartRecruitingIn,
    background: BackgroundTasks,
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """광고주가 기획안을 확정한 의뢰로 매장 모집 콜라보를 연다(11-26 사용자: "확정되면 어드민에서 바로 매장 모집 시작").
    열리면 제휴사에게 새 콜라보 소식 — 이메일을 고른 회원은 메일, 카카오톡을 고른 회원은 브랜드메시지."""
    collab = collab_request_service.admin_start_recruiting(db, request_id, body.model_dump())
    collab_open_mail.queue_collab_open_email(background, db, collab)
    collab_open_kakao.queue_collab_open_kakao(background, db, collab)
    return collab


@router.post("/collab-requests/{request_id}/file")
def upload_collab_request_file(
    request_id: str, file: UploadFile = File(...), _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """admix가 대신 쓴 의뢰서(103)의 추가 기획 첨부 — 광고주 의뢰서 첨부와 같은 규칙(1개, 20MB)."""
    return collab_request_service.admin_save_plan_file(db, request_id, file)


@router.post("/collab-requests/{request_id}/cancel")
def cancel_collab_request(request_id: str, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """어드민 의뢰 취소(103) — 지우지 않고 "취소"로 남긴다. 매장 모집을 시작한 의뢰는 콜라보 진행에서 취소한다."""
    return collab_request_service.admin_cancel(db, admin, request_id)


@router.post("/collab-requests/{request_id}/confirm")
def confirm_collab_request(
    request_id: str, body: AdminCollabRequestConfirmIn, admin: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """회원 아닌 광고주 의뢰(103) — 전화 등으로 확정을 받으면 어드민이 마지막 기획안으로 확정한다."""
    return collab_request_service.admin_confirm(db, admin, request_id, body.model_dump())


@router.post("/collab-requests/{request_id}/unconfirm")
def unconfirm_collab_request(request_id: str, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """확정 취소 — 확정 전(광고주 확인 중 · 광고주 수정)으로 되돌린다. 매장 모집을 시작한 의뢰는 409."""
    return collab_request_service.admin_unconfirm(db, admin, request_id)


@router.post("/collab-requests/{request_id}/rounds")
def send_collab_request_round(
    request_id: str, body: PlanRoundIn, admin: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """admix 기획안 보내기(085) — 의뢰를 항목별로 고쳐 광고주에게. 광고주는 수정 전 · 후를 보고 확정하거나 다시 고친다."""
    return collab_request_service.admin_send_round(db, admin, request_id, body.model_dump())


# ── 매장 수정 요청 ─────────────────────────────────────────────────────


@router.get("/requests")
def list_requests(
    status_: str | None = Query(default=None, alias="status"),
    store_id: str | None = Query(default=None),
    user_id: str | None = Query(default=None),
    field: str | None = Query(default=None, max_length=40),
    kind: str | None = Query(default=None, pattern="^(link|add|field|inquiry)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    total, items = partners_service.admin_list_requests(
        db,
        status=status_,
        store_id=store_id,
        user_id=user_id,
        field=field,
        kind=kind,
        page=page,
        page_size=page_size,
    )
    return {"total": total, "items": items}


class RequestUpdateIn(BaseModel):
    # done 처리 완료(요청 값을 매장에 반영) · rejected 처리 불가(사유 admin_reply 필수) · pending 처리 전으로.
    status: str | None = Field(default=None, pattern="^(pending|done|rejected)$")
    admin_reply: str | None = Field(default=None, max_length=2000)


@router.patch("/requests/{request_id}")
def update_request(
    request_id: str, body: RequestUpdateIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    return partners_service.admin_update_request(db, request_id, _data(body))


# ── 콜라보 ─────────────────────────────────────────────────────────────


class CollabItemIn(BaseModel):
    label: str = Field(max_length=40)
    note: str | None = Field(default=None, max_length=200)
    # 누가 준비하나 — ready 브랜드 보유 · made 브랜드 제작 · admix admix 제작(콜라보 진행 화면용).
    prep: str | None = None


class CollabIn(BaseModel):
    brand_name: str | None = Field(default=None, max_length=100)
    brand_image_url: str | None = Field(default=None, max_length=500)
    title: str | None = Field(default=None, max_length=200)
    summary: str | None = None
    collab_type: str | None = None
    recruit_start: str | None = None
    recruit_end: str | None = None
    confirm_due: str | None = None
    # 모집 마감 · 다시 열기(111) — true 면 지금 마감, false 면 다시 연다(모집 마감일이 오늘 이후여야).
    recruit_closed: bool | None = None
    # 확정 마감 · 다시 받기(121) — true 면 지금 마감(답하지 않은 확정 요청은 미참여), false 면 다시 받는다(기한이 오늘 이후여야).
    confirm_closed: bool | None = None
    install_date: str | None = None
    start_date: str | None = None
    end_date: str | None = None
    removal_date: str | None = None
    task: str | None = None
    items: list[CollabItemIn] | None = None
    space: str | None = Field(default=None, max_length=200)
    quantity: int | None = None
    benefit: str | None = Field(default=None, max_length=200)
    # 지급 시점 · 점검 사진 요청(102) — 비면 매장 화면이 예전 고정 문구.
    benefit_when: str | None = Field(default=None, max_length=100)
    check_photo: str | None = Field(default=None, max_length=200)
    staff_script: str | None = None
    target_stores: int | None = None
    # 최소 매장 수(109) — 비우면(null) 정하지 않음.
    min_stores: int | None = None
    status: str | None = None
    admin_memo: str | None = None


@router.get("/collabs")
def list_collabs(
    phase: str | None = Query(default=None),
    keyword: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    total, items = collab_service.admin_list(db, phase=phase, keyword=keyword, page=page, page_size=page_size)
    return {"total": total, "items": items}


@router.get("/results")
def list_results(
    phase: str | None = Query(default=None),
    keyword: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """콜라보 진행 결과 탭 — 끝난 콜라보와 모집 전에 취소한 의뢰."""
    total, items = collab_service.admin_results(db, phase=phase, keyword=keyword, page=page, page_size=page_size)
    return {"total": total, "items": items}


@router.get("/calendar")
def collab_calendar(
    start: date = Query(...),
    end: date = Query(...),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """대시보드 콜라보 일정 달력 — 기간과 겹치는 콜라보(취소 제외)의 단계별 날짜."""
    return {"items": collab_service.admin_calendar(db, start, end)}


@router.get("/progress")
def collab_progress(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """콜라보 진행 — 끝나지 않은 콜라보(비공개 ~ 진행 중)의 다음 일정 · 설치 · 점검 사진 · 재입고 수."""
    return {"items": collab_service.admin_progress(db)}


# 어드민에서 콜라보 새로 만들기(POST /collabs)는 없앴다(11-26 사용자: "새 콜라보 … 이 버튼과 기능을 없애줘").


@router.get("/collabs/{collab_id}")
def get_collab(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_get(db, collab_id)


@router.patch("/collabs/{collab_id}")
def update_collab(collab_id: str, body: CollabIn, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_update(db, collab_id, _data(body), admin.id)


@router.post("/collabs/{collab_id}/cancel")
def cancel_collab(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """광고주 대신 콜라보 취소 — 기록은 그대로 두고 상태만 취소, 확정 매장 회원에게 메일 · 카카오톡."""
    return collab_contract_service.admin_cancel(db, collab_id, notify=True)


@router.delete("/collabs/{collab_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_collab(collab_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> Response:
    collab_service.admin_delete(db, collab_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class AddParticipantIn(BaseModel):
    """대신 신청 — 매장 id 여러 개(store_ids) 또는 매장 ID 하나(store_code). force: 기간 겹침을 확인했다."""

    store_ids: list[str] | None = Field(default=None, max_length=200)
    store_code: str | None = Field(default=None, min_length=1, max_length=20)
    force: bool = False


@router.post("/collabs/{collab_id}/participants")
def add_participant(
    collab_id: str, body: AddParticipantIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    if body.store_ids:
        return collab_service.admin_apply(db, collab_id, body.store_ids, force=body.force)
    if body.store_code:
        return collab_service.admin_add_participant(db, collab_id, body.store_code, force=body.force)
    raise HTTPException(status_code=400, detail="신청할 매장을 골라 주세요.")


@router.get("/collabs/{collab_id}/apply-candidates")
def apply_candidates(
    collab_id: str,
    keyword: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    """대신 신청 창 — 협업 확정 매장과 이 콜라보에 신청할 수 있는지."""
    return collab_service.admin_apply_candidates(db, collab_id, keyword, page, page_size)


@router.post("/participants/{participant_id}/withdraw")
def withdraw_participant(participant_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """대신 신청 취소 — 매장이 신청을 취소한 것처럼 미참여로."""
    return collab_service.admin_withdraw(db, participant_id)


@router.get("/stores/{store_id}/recruiting")
def store_recruiting(store_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """매장 상세 "모집 중인 콜라보" — 대신 신청 · 신청 취소."""
    return collab_service.admin_store_recruiting(db, store_id)


class BulkStatusIn(BaseModel):
    participant_ids: list[str]
    status: str


@router.post("/collabs/{collab_id}/participants/status")
def bulk_status(collab_id: str, body: BulkStatusIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_bulk_status(db, collab_id, body.participant_ids, body.status)


class ParticipantIn(BaseModel):
    status: str | None = None
    confirmer: str | None = Field(default=None, max_length=100)
    restock_done: bool | None = None
    admin_memo: str | None = None


@router.patch("/participants/{participant_id}")
def update_participant(
    participant_id: str, body: ParticipantIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    return collab_service.admin_update_participant(db, participant_id, _data(body))


class DropParticipantIn(BaseModel):
    reason: str = Field(min_length=1, max_length=collab_service.STORE_CHANGE_REASON_MAX)
    proposed_store_code: str | None = Field(default=None, max_length=20)


@router.post("/participants/{participant_id}/drop")
def drop_participant(
    participant_id: str, body: DropParticipantIn, admin: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """매장 변동(117) — 진행 확정 뒤 확정 매장이 진행하지 못함. 사유 · 대체 매장 제안(광고주가 수락하면 확정 요청)."""
    return collab_service.admin_drop_participant(
        db, participant_id, body.reason, body.proposed_store_code, admin.name or admin.email
    )


class ProposeReplacementIn(BaseModel):
    store_code: str = Field(min_length=1, max_length=20)


@router.post("/store-changes/{change_id}/proposal")
def propose_replacement(
    change_id: str, body: ProposeReplacementIn, admin: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """매장 변동에 대체 매장을 나중에 · 다시 제안한다."""
    return collab_service.admin_propose_replacement(db, change_id, body.store_code, admin.name or admin.email)


class StoreChangeIn(BaseModel):
    reason: str = Field(min_length=1, max_length=collab_service.STORE_CHANGE_REASON_MAX)


@router.patch("/store-changes/{change_id}")
def edit_store_change(
    change_id: str, body: StoreChangeIn, _: Admin = Perm, db: Session = Depends(get_db)
) -> dict:
    """진행 불가 사유 고치기 — 광고주 · 매장 화면과 참여 이력 줄도 같이."""
    return collab_service.admin_edit_store_change(db, change_id, body.reason)


@router.get("/participants/{participant_id}/confirm-doc")
def participant_confirm_doc(participant_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """확정서 — 매장이 보는 것과 같은 내용(11-30)."""
    return collab_service.admin_confirm_doc(db, participant_id)


@router.post("/participants/{participant_id}/photos")
def upload_participant_photo(
    participant_id: str,
    step: str = Form(...),
    file: UploadFile = File(...),
    _: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    return collab_service.admin_upload_photo(db, participant_id, step, file)


class PhotoPublishIn(BaseModel):
    published: bool


@router.patch("/photos/{photo_id}")
def publish_photo(photo_id: str, body: PhotoPublishIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """매장이 올린 점검 사진을 검토해 광고주에게 올린다 · 내린다(118)."""
    return collab_service.admin_publish_photo(db, photo_id, body.published)


class VisitRowIn(BaseModel):
    participant_id: str
    # 오늘부터 n일 이내 방문
    days: int


class VisitsIn(BaseModel):
    kind: str
    rows: list[VisitRowIn] = Field(max_length=500)


class RemovalsIn(BaseModel):
    participant_ids: list[str] = Field(min_length=1, max_length=500)
    done: bool = True
    # 철수한 때 — 비면 지금. 이미 적은 매장은 이 때로 고친다.
    at: datetime | None = None


@router.post("/collabs/{collab_id}/removals")
def record_removals(collab_id: str, body: RemovalsIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """철수 완료 기록(119) — 고른 확정 매장을 철수 완료로(done=false 면 되돌림). 매장 화면은 완료로 본다."""
    return collab_service.admin_record_removal(db, collab_id, body.participant_ids, body.done, body.at)


@router.post("/collabs/{collab_id}/visits")
def send_visits(collab_id: str, body: VisitsIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """설치 · 철수 방문 안내를 매장마다 보낸다(118)."""
    return collab_service.admin_send_visits(db, collab_id, body.kind, [r.model_dump() for r in body.rows], notify=True)


@router.delete("/photos/{photo_id}")
def delete_photo(photo_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_delete_photo(db, photo_id)


class NoticeIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1)
    author: str | None = Field(default=None, max_length=100)


@router.post("/collabs/{collab_id}/notices")
def add_notice(collab_id: str, body: NoticeIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_add_notice(db, collab_id, _data(body))


@router.delete("/notices/{notice_id}")
def delete_notice(notice_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_delete_notice(db, notice_id)


# ── 결과 보고서 파일(086) — 콜라보 결과에서 콜라보마다 올려 모아 둔다 ──


@router.post("/collabs/{collab_id}/reports")
def upload_report(
    collab_id: str,
    file: UploadFile = File(...),
    admin: Admin = Perm,
    db: Session = Depends(get_db),
) -> dict:
    return collab_service.admin_upload_report(db, collab_id, file, admin.name or admin.email)


class ReportNoteIn(BaseModel):
    summary: str | None = None
    result: str | None = None
    feedback: str | None = None
    next: str | None = None


@router.put("/collabs/{collab_id}/report-note")
def save_report_note(collab_id: str, body: ReportNoteIn, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """결과 보고서 임시 글(134) — 양식이 정해지기 전 admix가 쓰는 칸."""
    return collab_service.admin_save_report_note(db, collab_id, body.model_dump(), admin.name or admin.email)


@router.get("/reports/{file_id}/file")
def report_file(file_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> FileResponse:
    path, filename = collab_service.admin_report_file(db, file_id)
    return FileResponse(path, filename=filename)


@router.delete("/reports/{file_id}")
def delete_report(file_id: str, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return collab_service.admin_delete_report(db, file_id)


# ── 카카오톡 — 제휴사 브랜드메시지 상황별 템플릿 ─────────────────────────────────


class KakaoTemplateIn(BaseModel):
    enabled: bool = True
    body: str = Field(default="", max_length=2000)
    button: str = Field(default="", max_length=40)
    imageMode: str = "none"
    imageUrl: str | None = Field(default=None, max_length=500)
    ad: bool = False


class KakaoTestIn(KakaoTemplateIn):
    phone: str = Field(default="", max_length=20)


@router.get("/kakao/templates")
def kakao_templates(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return kakao_template_service.admin_list(db)


@router.put("/kakao/templates/{key}")
def save_kakao_template(key: str, body: KakaoTemplateIn, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return kakao_template_service.admin_save(db, key, body.model_dump(), admin.id)


class KakaoFrameIn(BaseModel):
    head: str = Field(default="", max_length=100)
    optOut: str = Field(default="", max_length=500)
    contact: str = Field(default="", max_length=100)


@router.put("/kakao/frame")
def save_kakao_frame(body: KakaoFrameIn, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """모든 카카오톡에 붙는 공통 줄 — 첫 줄 · 수신거부(광고만) · 문의."""
    return kakao_template_service.admin_save_frame(db, body.model_dump(), admin.id)


@router.delete("/kakao/frame")
def reset_kakao_frame(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return kakao_template_service.admin_reset_frame(db)


@router.post("/kakao/images")
def upload_kakao_image(file: UploadFile = File(...), _: Admin = Perm) -> dict:
    """브랜드메시지 규격(2:1 ~ 3:4, 가로 800 이하)으로 맞춰 저장한 주소."""
    return {"url": kakao_template_service.save_upload(file)}


@router.post("/kakao/templates/{key}/test")
def test_kakao_template(key: str, body: KakaoTestIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """화면에 적힌 문구를 예시 값으로 번호 하나에 보낸다."""
    return kakao_template_service.admin_test_send(db, key, body.model_dump())


# ── 메일 — 상황별 제목 · 첫 문장 · 끝 문장 · 버튼 이름 ─────────────────────────────


class MailTemplateIn(BaseModel):
    enabled: bool = True
    subject: str = Field(default="", max_length=300)
    # 에디터(Tiptap) 문서 JSON — 쓸 수 있는 형식은 mail_doc.clean 이 확인한다.
    body: dict = Field(default_factory=dict)
    button: str = Field(default="", max_length=60)
    buttonStyle: dict = Field(default_factory=dict)
    ad: bool = False
    # 미리보기 · 시험 보내기 예시를 어느 회원 유형으로 만들지(광고주 · 제휴사가 같이 받는 메일만 뜻이 있다).
    previewMember: str | None = Field(default=None, pattern="^(advertiser|partner)$")


class MailTestIn(MailTemplateIn):
    email: str = Field(default="", max_length=200)


@router.post("/mail/images")
def upload_mail_image(file: UploadFile = File(...), _: Admin = Perm) -> dict:
    """메일 본문 사진 — 긴 변 1200px 로 줄여 저장하고 주소를 돌려준다."""
    return {"url": partners_service.upload_image(file, folder="mail", max_side=1200)}


@router.get("/mail/templates")
def mail_templates(_: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return mail_template_service.admin_list(db)


@router.put("/mail/templates/{key}")
def save_mail_template(key: str, body: MailTemplateIn, admin: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    return mail_template_service.admin_save(db, key, body.model_dump(), admin.id)


@router.post("/mail/templates/{key}/preview")
def preview_mail_template(key: str, body: MailTemplateIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """화면에 적힌 글로 만든 메일(예시 값) — 실제 보내는 메일과 같은 HTML."""
    return mail_template_service.admin_preview(db, key, body.model_dump())


@router.post("/mail/templates/{key}/test")
def test_mail_template(key: str, body: MailTestIn, _: Admin = Perm, db: Session = Depends(get_db)) -> dict:
    """화면에 적힌 글을 예시 값으로 주소 하나에 보낸다."""
    return mail_template_service.admin_test_send(db, key, body.model_dump())
