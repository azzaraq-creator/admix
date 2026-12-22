import type { PlanFile, PlanRoundPayload } from "@/lib/collabPlan";
import { api } from "@/lib/api";
import type { RecruitBoard } from "@/lib/collabRecruit";
import type {
  WithdrawalPage,
  WithdrawalParams,
  WithdrawalRecords,
} from "@/lib/withdrawal";
import type {
  SignedDocumentDetail,
  SignedDocumentExportParams,
  SignedDocumentPage,
  SignedDocumentParams,
} from "@/lib/signedDocument";
import type { PreviewCollab } from "@/lib/partnersPreview";
import type {
  BizLicensePage,
  BizLicenseParams,
  BizLicenseZipParams,
} from "@/lib/bizLicense";
import type {
  AdminAdvertiserMember,
  AdvertiserBizAction,
  BizAction,
  AdminAdvCollabRequest,
  AdminAdvCollabRequestDetail,
  AdminCollabProgress,
  AdminCollabResult,
  AdvCollabRequestListParams,
  CollabAdvertiserListParams,
  CollabCalendarItem,
  CollabListParams,
  CollabMemberListParams,
  CollabRequestListParams,
  MemberLogins,
  Paged,
} from "@/lib/adminCollab";
import type {
  AdminCollab,
  AdminCollabDetail,
  AdminCollabPayload,
  AdminPartnerMember,
  AdminStoreRequest,
  CollabRequestPayload,
  AgreementAction,
  CollabAdminSummary,
  CollabGrade,
  CollabPhotoStep,
  ParticipantStatus,
  StoreRequestStatus,
  StoreType,
} from "@/lib/partners";

/**
 * 의뢰서 작성(103) — 광고주 의뢰서 칸(백엔드 CollabRequestIn) + 고른 광고주 회원.
 * 가입하지 않은 광고주면 user_id · brand_id 없이 광고주(회사) 이름 · 브랜드 이름을 글로 보낸다.
 */
export type AdminCollabRequestPayload = Omit<
  CollabRequestPayload,
  "memo" | "keep_plan_file" | "brand_id"
> & {
  user_id: string | null;
  brand_id: string | null;
  guest_company?: string;
  guest_brand?: string;
};

const enc = encodeURIComponent;

/** 매장 모집 시작(101) — 확정 기획안 일정으로 센 날짜(YYYY-MM-DD, 확정 기한은 "YYYY-MM-DDT18:00"). */
export interface StartRecruitingPayload {
  recruit_start: string;
  recruit_end: string;
  confirm_due: string;
  install_date: string;
  removal_date: string;
  /** 테스트로 열기(125) — 제휴사 회원 고유번호. 이 회원들에게만 보이고 알림이 간다. */
  test_partner_codes?: string[];
}

/** 매장 유형 저장 결과 — 등급 금액을 바꿨으면 매장 금액을 따라 바꾼 매장 수(feeApplied) · 따로 적어 둔 매장 수(feeKept). */
export type StoreTypeSaved = StoreType & { feeApplied?: number; feeKept?: number };

/** 매장 유형 저장 — 보낸 것만 바꾼다. */
export interface StoreTypePayload {
  name?: string;
  sort_order?: number;
  /** 등급별 하루 금액(원) — 보낸 등급만 바뀐다. */
  grade_fees?: Partial<Record<CollabGrade, number>>;
}

/** 콜라보 어드민(/admin/collab/...) — 권한 "collab". 매장 등록 · 수정은 hooks/adminPartners. */
/** 어드민 제휴사 회원 정보 바꾸기(PATCH /admin/collab/members/{id}) — 보낸 칸만 바뀐다. */
export type UpdateMemberPayload = {
  phone?: string | null;
  marketing_sms?: boolean;
  marketing_email?: boolean;
};

export const adminCollabApi = {
  summary: () =>
    api.get<CollabAdminSummary>("/admin/collab/summary").then((r) => r.data),
  /** 브랜드 사진 — 받은 주소를 콜라보 저장에 담는다(서버가 긴 변 1200px 로 줄인다). */
  uploadImage: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<{ url: string }>("/admin/collab/images", form)
      .then((r) => r.data.url);
  },

  // ── 매장 유형 관리(이름만, 070) ──
  storeTypes: () =>
    api.get<StoreType[]>("/admin/collab/store-types").then((r) => r.data),
  createStoreType: (payload: StoreTypePayload) =>
    api
      .post<StoreType>("/admin/collab/store-types", payload)
      .then((r) => r.data),
  updateStoreType: (id: number, payload: StoreTypePayload) =>
    api
      .patch<StoreTypeSaved>(`/admin/collab/store-types/${id}`, payload)
      .then((r) => r.data),
  deleteStoreType: (id: number) =>
    api.delete(`/admin/collab/store-types/${id}`).then(() => undefined),

  // ── 제휴사 회원 ──
  members: (params?: CollabMemberListParams) =>
    api
      .get<Paged<AdminPartnerMember>>("/admin/collab/members", { params })
      .then((r) => r.data),
  member: (id: string) =>
    api
      .get<AdminPartnerMember>(`/admin/collab/members/${enc(id)}`)
      .then((r) => r.data),
  /** 사업자등록증 모아 보기(11-26) — 제휴사 · 광고주가 올린 등록증, 최근 올린 것부터. */
  bizLicenses: (params: BizLicenseParams) =>
    api
      .get<BizLicensePage>("/admin/collab/business-registrations", { params })
      .then((r) => r.data),
  /** 조건에 맞는 제휴사 · 광고주 사업자등록증 전부를 zip 하나로. */
  bizLicensesZip: (params: BizLicenseZipParams) =>
    api
      .get<Blob>("/admin/collab/business-registrations/download", {
        params,
        responseType: "blob",
      })
      .then((r) => r.data),
  /** 로그인 기록(100) — 최근 것부터 한 쪽(size 줄)과 전체 개수. */
  memberLogins: (id: string, page: number, size: number) =>
    api
      .get<MemberLogins>(`/admin/collab/members/${enc(id)}/logins`, {
        params: { page, size },
      })
      .then((r) => r.data),
  lookupMember: (code: string) =>
    api
      .get<AdminPartnerMember>("/admin/collab/members/lookup", {
        params: { code },
      })
      .then((r) => r.data),
  bizAction: (id: string, action: BizAction, reason?: string | null) =>
    api
      .post<AdminPartnerMember>(`/admin/collab/members/${enc(id)}/biz`, {
        action,
        reason: reason ?? null,
      })
      .then((r) => r.data),
  /** 기본협약 해지 · 해지 취소(096). */
  agreementAction: (id: string, action: AgreementAction) =>
    api
      .post<AdminPartnerMember>(`/admin/collab/members/${enc(id)}/agreement`, { action })
      .then((r) => r.data),
  bizFile: (id: string) =>
    api
      .get<Blob>(`/admin/collab/members/${enc(id)}/biz-file`, {
        responseType: "blob",
      })
      .then((r) => r.data),
  /** 관리자가 받은 사업자등록증을 대신 올린다(11-19) — 검토 대기가 되고, 확인한 뒤 인증 완료를 누른다. */
  uploadBizFile: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<AdminPartnerMember>(
        `/admin/collab/members/${enc(id)}/biz-file`,
        form,
      )
      .then((r) => r.data);
  },
  /** 회원 정보 바꾸기 — 연락처(숫자만 보내도, '-'를 넣어 보내도 서버가 숫자만 저장) · 마케팅 수신(11-25).
   *  마케팅은 받을 방법을 보낸다 — 하나라도 켜면 동의, 둘 다 끄면 비동의. */
  updateMember: (id: string, payload: UpdateMemberPayload) =>
    api
      .patch<AdminPartnerMember>(`/admin/collab/members/${enc(id)}`, payload)
      .then((r) => r.data),
  linkStore: (id: string, storeCode: string) =>
    api
      .post<AdminPartnerMember>(`/admin/collab/members/${enc(id)}/stores`, {
        store_code: storeCode,
      })
      .then((r) => r.data),
  unlinkStore: (id: string, storeId: string) =>
    api
      .delete<AdminPartnerMember>(
        `/admin/collab/members/${enc(id)}/stores/${enc(storeId)}`,
      )
      .then((r) => r.data),

  // ── 광고주 회원(읽기 전용, 11-10) ──
  advertisers: (params?: CollabAdvertiserListParams) =>
    api
      .get<Paged<AdminAdvertiserMember>>("/admin/collab/advertisers", {
        params,
      })
      .then((r) => r.data),
  advertiser: (id: string) =>
    api
      .get<AdminAdvertiserMember>(`/admin/collab/advertisers/${enc(id)}`)
      .then((r) => r.data),
  /** 광고주 상호 · 사업자번호 저장(11-11) — 빈 값은 지운다, 인증 상태는 그대로. */
  updateAdvertiserBiz: (
    id: string,
    payload: {
      business_name?: string | null;
      business_registration_no?: string | null;
    },
  ) =>
    api
      .patch<AdminAdvertiserMember>(
        `/admin/collab/advertisers/${enc(id)}/biz`,
        payload,
      )
      .then((r) => r.data),
  /** 광고주 사업자 인증(11-18) — 인증 완료 · 반려(사유) · 되돌리기. */
  advertiserBizAction: (
    id: string,
    action: AdvertiserBizAction,
    reason?: string | null,
  ) =>
    api
      .post<AdminAdvertiserMember>(`/admin/collab/advertisers/${enc(id)}/biz`, {
        action,
        reason: reason ?? null,
      })
      .then((r) => r.data),
  advertiserFile: (id: string, kind: "business-card" | "biz-file") =>
    api
      .get<Blob>(`/admin/collab/advertisers/${enc(id)}/${kind}`, {
        responseType: "blob",
      })
      .then((r) => r.data),
  /** 지난 반려 때 올렸던 사업자등록증(095). */
  advertiserRejectionFile: (id: string, rejectionId: string) =>
    api
      .get<Blob>(
        `/admin/collab/advertisers/${enc(id)}/biz-rejections/${enc(rejectionId)}/file`,
        { responseType: "blob" },
      )
      .then((r) => r.data),

  // ── 광고주 콜라보 의뢰(읽기, 081) ──
  advRequests: (params?: AdvCollabRequestListParams) =>
    api
      .get<Paged<AdminAdvCollabRequest>>("/admin/collab/collab-requests", {
        params,
      })
      .then((r) => r.data),
  /** 의뢰서 한 장 — 처음 열면 사이드 메뉴 숫자에서 빠진다. */
  advRequest: (id: string) =>
    api
      .get<AdminAdvCollabRequestDetail>(
        `/admin/collab/collab-requests/${enc(id)}`,
      )
      .then((r) => r.data),
  /** 의뢰서 작성(103) — admix가 광고주 대신 써서 올린다. 광고주 의뢰서 칸 + 고른 광고주 회원(user_id). */
  createAdvRequest: (payload: AdminCollabRequestPayload) =>
    api
      .post<AdminAdvCollabRequestDetail>("/admin/collab/collab-requests", payload)
      .then((r) => r.data),
  /** 어드민 의뢰 취소(103) — 지우지 않고 "취소"로 남긴다. 매장 모집을 시작한 의뢰는 409(콜라보 진행에서 취소). */
  cancelAdvRequest: (id: string) =>
    api
      .post<AdminAdvCollabRequestDetail>(
        `/admin/collab/collab-requests/${enc(id)}/cancel`,
      )
      .then((r) => r.data),
  /** 확정 취소 — 확정 전(광고주 확인 중 · 광고주 수정)으로 되돌린다. 매장 모집을 시작한 의뢰는 409. */
  unconfirmAdvRequest: (id: string) =>
    api
      .post<AdminAdvCollabRequestDetail>(
        `/admin/collab/collab-requests/${enc(id)}/unconfirm`,
      )
      .then((r) => r.data),
  /** 회원 아닌 광고주 의뢰(103)의 확정 — 전화 등으로 확정을 받으면 어드민이 마지막 차수(round)로 확정한다. */
  confirmAdvRequest: (id: string, round: number) =>
    api
      .post<AdminAdvCollabRequestDetail>(
        `/admin/collab/collab-requests/${enc(id)}/confirm`,
        { round },
      )
      .then((r) => r.data),
  /** admix 기획안 보내기(085) — 항목별로 고친 내용 · 수정 이유. 그사이 광고주가 보냈으면 409. */
  /** 매장 모집 화면(11-26) — 모집 시작 전 확정 의뢰(ready) · 모집 현황 콜라보(collabs). */
  recruitBoard: () =>
    api.get<RecruitBoard>("/admin/collab/recruiting").then((r) => r.data),
  /** 확정한 의뢰로 매장 모집 시작(101) — 확정 기획안으로 콜라보(모집 공고)를 만들고 의뢰에 잇는다. */
  startRecruiting: (id: string, payload: StartRecruitingPayload) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/collab-requests/${enc(id)}/start-recruiting`,
        payload,
      )
      .then((r) => r.data),
  sendAdvRequestRound: (id: string, payload: PlanRoundPayload) =>
    api
      .post<AdminAdvCollabRequestDetail>(
        `/admin/collab/collab-requests/${enc(id)}/rounds`,
        payload,
      )
      .then((r) => r.data),
  advRequestFile: (id: string) =>
    api
      .get<Blob>(`/admin/collab/collab-requests/${enc(id)}/plan-file`, {
        responseType: "blob",
      })
      .then((r) => r.data),
  /** 기획안 첨부 올리기(11-12) — 올려 두기만 한다. 기획안을 보낼 때 content.files 에 넣어야 광고주에게 간다. */
  /** admix가 대신 쓴 의뢰서(103)의 추가 기획 첨부 — 광고주 의뢰서 첨부와 같은 규칙(1개, 20MB). */
  uploadAdvRequestFile: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<AdminAdvCollabRequestDetail>(
        `/admin/collab/collab-requests/${enc(id)}/file`,
        form,
      )
      .then((r) => r.data);
  },
  uploadAdvRequestPlanFile: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<PlanFile>(
        `/admin/collab/collab-requests/${enc(id)}/plan-files`,
        form,
      )
      .then((r) => r.data);
  },
  /** 기획안 첨부 받기 — "request" 는 광고주 의뢰서 첨부. */
  advRequestPlanFile: (id: string, fileId: string) =>
    api
      .get<Blob>(
        `/admin/collab/collab-requests/${enc(id)}/plan-files/${enc(fileId)}`,
        { responseType: "blob" },
      )
      .then((r) => r.data),

  // ── 매장 수정 요청 ──
  requests: (params?: CollabRequestListParams) =>
    api
      .get<Paged<AdminStoreRequest>>("/admin/collab/requests", { params })
      .then((r) => r.data),
  updateRequest: (
    id: string,
    payload: { status?: StoreRequestStatus; admin_reply?: string | null },
  ) =>
    api
      .patch<AdminStoreRequest>(`/admin/collab/requests/${enc(id)}`, payload)
      .then((r) => r.data),

  // ── 콜라보 ──
  /** 대시보드 일정 달력 — start ~ end(YYYY-MM-DD)와 겹치는 콜라보. */
  calendar: (start: string, end: string) =>
    api
      .get<{ items: CollabCalendarItem[] }>("/admin/collab/calendar", {
        params: { start, end },
      })
      .then((r) => r.data.items),
  collabs: (params?: CollabListParams) =>
    api
      .get<Paged<AdminCollab>>("/admin/collab/collabs", { params })
      .then((r) => r.data),
  /** 탈퇴 회원(128) — 제휴사 회원만. state 는 탈퇴 중 · 탈퇴 완료. */
  withdrawals: (params: Omit<WithdrawalParams, "category">) =>
    api
      .get<WithdrawalPage>("/admin/collab/withdrawals", { params })
      .then((r) => r.data),
  /** 탈퇴한 제휴사 회원 한 명의 문의 · 접속 기록 */
  withdrawalRecords: (userId: string) =>
    api
      .get<WithdrawalRecords>(`/admin/collab/withdrawals/${userId}/records`)
      .then((r) => r.data),
  /** 협약서 · 계약서 보관(129) */
  documents: (params: SignedDocumentParams) =>
    api
      .get<SignedDocumentPage>("/admin/collab/documents", { params })
      .then((r) => r.data),
  document: (id: string) =>
    api
      .get<SignedDocumentDetail>(`/admin/collab/documents/${id}`)
      .then((r) => r.data),
  /** 한꺼번에 받기 — 담당자 정보까지. 읽기만 하는데 고른 수가 길어 POST 본문으로. */
  exportDocuments: (body: SignedDocumentExportParams) =>
    api
      .post<{ items: SignedDocumentDetail[] }>(
        "/admin/collab/documents/export",
        body,
      )
      .then((r) => r.data.items),
  collabResults: (params?: CollabListParams) =>
    api
      .get<Paged<AdminCollabResult>>("/admin/collab/results", { params })
      .then((r) => r.data),
  collabProgress: () =>
    api
      .get<{ items: AdminCollabProgress[] }>("/admin/collab/progress")
      .then((r) => r.data.items),
  collab: (id: string) =>
    api
      .get<AdminCollabDetail>(`/admin/collab/collabs/${enc(id)}`)
      .then((r) => r.data),
  /** 참여 매장 확정서(11-30) — 매장 화면과 같은 모양(PreviewCollab) + 매장 이름. 확정 번호가 있을 때만. */
  confirmDoc: (participantId: string) =>
    api
      .get<PreviewCollab & { storeName: string | null }>(
        `/admin/collab/participants/${enc(participantId)}/confirm-doc`,
      )
      .then((r) => r.data),
  updateCollab: (id: string, payload: AdminCollabPayload) =>
    api
      .patch<AdminCollabDetail>(`/admin/collab/collabs/${enc(id)}`, payload)
      .then((r) => r.data),
  /** 광고주 대신 콜라보 취소 — 기록은 그대로, 상태만 취소. 확정 매장 회원에게 메일 · 카카오톡. */
  cancelCollab: (id: string) =>
    api
      .post<AdminCollabDetail>(`/admin/collab/collabs/${enc(id)}/cancel`)
      .then((r) => r.data),
  /** 매장 변동(117) — 확정 매장이 진행하지 못함. 대체 매장 ID가 있으면 광고주에게 제안. */
  dropParticipant: (
    participantId: string,
    reason: string,
    proposedStoreCode: string | null,
  ) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/participants/${enc(participantId)}/drop`,
        { reason, proposed_store_code: proposedStoreCode },
      )
      .then((r) => r.data),
  /** 진행 불가 사유 고치기 — 참여 이력 줄도 같이 바뀐다. */
  editStoreChange: (changeId: string, reason: string) =>
    api
      .patch<AdminCollabDetail>(
        `/admin/collab/store-changes/${enc(changeId)}`,
        { reason },
      )
      .then((r) => r.data),
  /** 매장 변동에 대체 매장을 나중에 · 다시 제안한다. */
  proposeReplacement: (changeId: string, storeCode: string) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/store-changes/${enc(changeId)}/proposal`,
        { store_code: storeCode },
      )
      .then((r) => r.data),
  bulkStatus: (
    collabId: string,
    participantIds: string[],
    status: ParticipantStatus,
  ) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/collabs/${enc(collabId)}/participants/status`,
        { participant_ids: participantIds, status },
      )
      .then((r) => r.data),
  updateParticipant: (
    participantId: string,
    payload: {
      status?: ParticipantStatus;
      confirmer?: string | null;
      restock_done?: boolean;
      admin_memo?: string | null;
    },
  ) =>
    api
      .patch<AdminCollabDetail>(
        `/admin/collab/participants/${enc(participantId)}`,
        payload,
      )
      .then((r) => r.data),
  uploadPhoto: (participantId: string, step: CollabPhotoStep, file: File) => {
    const form = new FormData();
    form.append("step", step);
    form.append("file", file);
    return api
      .post<AdminCollabDetail>(
        `/admin/collab/participants/${enc(participantId)}/photos`,
        form,
      )
      .then((r) => r.data);
  },
  /** 매장이 올린 점검 사진을 검토해 광고주에게 올린다 · 내린다(118). */
  publishPhoto: (photoId: string, published: boolean) =>
    api
      .patch<AdminCollabDetail>(`/admin/collab/photos/${enc(photoId)}`, {
        published,
      })
      .then((r) => r.data),
  /** 설치 · 철수 방문 안내를 매장마다 보낸다(118) — 오늘부터 days 일 이내 방문. */
  sendVisits: (
    collabId: string,
    kind: "install" | "removal",
    rows: { participantId: string; days: number }[],
  ) =>
    api
      .post<AdminCollabDetail>(`/admin/collab/collabs/${enc(collabId)}/visits`, {
        kind,
        rows: rows.map((r) => ({ participant_id: r.participantId, days: r.days })),
      })
      .then((r) => r.data),
  /** 철수 완료 기록(119) — 고른 확정 매장을 철수 완료로, done=false 면 되돌린다. at(ISO)은 철수한 때(비면 지금, 이미 적은 매장은 고침). */
  recordRemovals: (collabId: string, participantIds: string[], done: boolean, at?: string) =>
    api
      .post<AdminCollabDetail>(`/admin/collab/collabs/${enc(collabId)}/removals`, {
        participant_ids: participantIds,
        done,
        at: at ?? null,
      })
      .then((r) => r.data),
  deletePhoto: (photoId: string) =>
    api
      .delete<AdminCollabDetail>(`/admin/collab/photos/${enc(photoId)}`)
      .then((r) => r.data),
  // ── 결과 보고서 파일(086) ──
  uploadReport: (collabId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<AdminCollabDetail>(
        `/admin/collab/collabs/${enc(collabId)}/reports`,
        form,
      )
      .then((r) => r.data);
  },
  reportFile: (fileId: string) =>
    api
      .get<Blob>(`/admin/collab/reports/${enc(fileId)}/file`, {
        responseType: "blob",
      })
      .then((r) => r.data),
  deleteReport: (fileId: string) =>
    api
      .delete<AdminCollabDetail>(`/admin/collab/reports/${enc(fileId)}`)
      .then((r) => r.data),
  // 결과 보고서 임시 글(134) — 칸을 모두 비우면 지운다.
  saveReportNote: (
    collabId: string,
    note: { summary: string; result: string; feedback: string; next: string },
  ) =>
    api
      .put<AdminCollabDetail>(
        `/admin/collab/collabs/${enc(collabId)}/report-note`,
        note,
      )
      .then((r) => r.data),
  addNotice: (
    collabId: string,
    payload: { title: string; body: string; author?: string | null },
  ) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/collabs/${enc(collabId)}/notices`,
        payload,
      )
      .then((r) => r.data),
  deleteNotice: (noticeId: string) =>
    api
      .delete<AdminCollabDetail>(`/admin/collab/notices/${enc(noticeId)}`)
      .then((r) => r.data),
};
