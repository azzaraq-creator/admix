/**
 * 콜라보 어드민 전용 — 목록 조건 · 라벨 · 날짜 표시. 공용 타입은 lib/partners.ts.
 */
import type {
  CollabRequestStatus,
  PlanAuthor,
  PlanBlock,
} from "@/lib/collabPlan";
import type {
  AdminCollab,
  BizStatusCode,
  CollabItem,
  StoreCollabCounts,
  CollabPhase,
  CollabPhotoStep,
  ParticipantStatus,
} from "@/lib/partners";

export interface PageParams {
  page?: number;
  page_size?: number;
}

export interface Paged<T> {
  total: number;
  items: T[];
}

/** 제휴사 회원 목록 조건 — agreement done/none · biz 사업자 상태 · store yes/no. */
export interface CollabMemberListParams extends PageParams {
  keyword?: string;
  agreement?: string;
  biz?: string;
  store?: string;
}

/** 광고주 회원 목록 조건(11-10) — biz 사업자 상태 · brand/card yes/no(브랜드 · 명함 등록 여부). */
export interface CollabAdvertiserListParams extends PageParams {
  keyword?: string;
  biz?: string;
  brand?: string;
  card?: string;
}

/** 광고주 회원(읽기 전용) — 백엔드 collab_advertiser_service._summary. */
export interface AdminAdvertiserMember {
  id: string;
  loginId: string;
  email: string;
  name: string | null;
  phone: string | null;
  companyName: string | null;
  industry: string | null;
  /** 담당자 정보(068) — 이름 · 직함(position) · 소속팀 · 명함 */
  contactName: string | null;
  position: string | null;
  department: string | null;
  businessCardUrl: string | null;
  businessCardName: string | null;
  snsProvider: string | null;
  status: string;
  createdAt: string | null;
  /** 마지막 로그인(091) — 기록이 없으면 null. */
  lastLoginAt: string | null;
  /** 마케팅 정보 수신 동의 · 받을 방법(083, 11-24 어드민에 보임) — 방법은 동의했을 때만 뜻이 있다. 예전 서버면 없다. */
  marketingConsent?: boolean;
  marketingSms?: boolean;
  marketingEmail?: boolean;
  bizStatus: BizStatusCode;
  bizName: string | null;
  bizNo: string | null;
  bizFileName: string | null;
  bizUploadedAt: string | null;
  bizVerifiedAt: string | null;
  bizRejectReason: string | null;
  /** 반려한 일시(095, 11-18). */
  bizRejectedAt: string | null;
  brands: {
    id: string;
    name: string;
    imageUrl: string | null;
    /** 브랜드 담당자 정보(079, 모두 선택) — 전화번호는 숫자만. */
    contactName?: string | null;
    contactDept?: string | null;
    contactPhone?: string | null;
    createdAt: string | null;
  }[];
  /** 콜라보 수 — 보낸 의뢰 중 취소만 뺀 수(목록 응답에만, 11-12). */
  collabCount?: number;
  /** 반려 기록(095) — 최근 것부터, 상세 응답에만. 지금 반려 상태면 맨 앞이 지금 반려다. */
  bizRejections?: AdvertiserBizRejection[];
}

/** 사업자 인증 반려 기록 한 줄(095) — 어드민에서만 보인다. */
export interface AdvertiserBizRejection {
  id: string;
  reason: string | null;
  fileName: string | null;
  /** 그때 올린 파일이 남아 있는지 — 있으면 열어 볼 수 있다. */
  hasFile: boolean;
  rejectedAt: string | null;
  /** 반려한 관리자 이름(없으면 이메일, 모르면 null). */
  rejectedBy: string | null;
}

export interface CollabRequestListParams extends PageParams {
  status?: string;
  store_id?: string;
  /** 회원 상세 — 그 회원이 보낸 요청만(094). */
  user_id?: string;
  /** 요청 항목 — 매장 연결 요청은 "link_store"(094). */
  field?: string;
  /** 유형 묶음 — link 매장 연결 · add 매장 추가 · field 정보 수정 · inquiry 추가 요청 · 문의(11-17). */
  kind?: StoreRequestKind;
}

export type StoreRequestKind = "link" | "add" | "field" | "inquiry";

/**
 * 광고주 콜라보 의뢰(081) 목록 조건 — status: active(아직 의뢰 단계 — 접수 · 광고주 확인 중 · 광고주 수정) ·
 * new(아직 안 연 것) · viewed(연 것) · cancelled(광고주가 취소, 084) · 기획안 상태(085: submitted · proposed · revised · confirmed).
 */
export interface AdvCollabRequestListParams extends PageParams {
  keyword?: string;
  status?:
    | "active"
    | "new"
    | "viewed"
    | "cancelled"
    | "submitted"
    | "proposed"
    | "revised"
    | "confirmed";
}

/** 의뢰 상태 이름 · 색(085) — 목록 칩 · 상세 머리. admix 차례(접수 · 광고주 수정)는 보라, 광고주 차례는 회색. */
export const ADV_REQUEST_STATUS: Record<
  CollabRequestStatus,
  {
    label: string;
    color: "accent" | "default" | "success" | "warning" | "danger";
  }
> = {
  submitted: { label: "접수", color: "accent" },
  proposed: { label: "광고주 확인 중", color: "default" },
  revised: { label: "광고주 수정", color: "warning" },
  confirmed: { label: "확정", color: "success" },
  cancelled: { label: "취소", color: "default" },
};

export const advRequestStatusOf = (status: string) =>
  ADV_REQUEST_STATUS[status as CollabRequestStatus] ??
  ADV_REQUEST_STATUS.submitted;

/** 광고주 콜라보 의뢰 — 어드민 목록 한 줄(백엔드 collab_request_service._admin_row). */
export interface AdminAdvCollabRequest {
  id: string;
  /** 문서 번호 CR-YYMMDD-NN. */
  code: string;
  /** submitted(접수) · proposed(admix 기획안 보냄) · revised(광고주가 고쳐 보냄) · confirmed(확정) · cancelled(취소, 084). */
  status: string;
  /** 어드민이 아직 열어 보지 않음 — 취소한 의뢰는 늘 false. */
  isNew: boolean;
  /** 의뢰를 취소한 때(084) — 지우지 않고 "취소"로 남긴다. */
  cancelledAt: string | null;
  /** 누가 취소했나(103) — 광고주(084) · admix(어드민 취소). 취소 안 했으면 null. */
  cancelledBy?: "advertiser" | "admix" | null;
  /** 누가 확정했나(103) — 광고주(이대로 확정) · admix(어드민이 대신, 11-27). 확정 안 했으면 null. */
  confirmedBy?: "advertiser" | "admix" | null;
  brandName: string;
  brandImageUrl: string | null;
  title: string;
  startDate: string;
  endDate: string;
  course: "standard" | "rush";
  minStores: number;
  targetStores: number;
  itemKeys: string[];
  preferredCount: number;
  estimateTotal: number | null;
  estimateNegotiable: number;
  contactName: string;
  advertiser: {
    id: string;
    loginId: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    companyName: string | null;
    contactName: string | null;
    position: string | null;
    department: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
  /** 기획안 차수(085) — 몇 차까지 오갔는지 · 마지막에 보낸 쪽 · 광고주가 확정한 때. */
  roundCount: number;
  lastRoundAuthor: PlanAuthor | null;
  confirmedAt: string | null;
  /** 확정 뒤 어드민이 연 매장 모집 콜라보(101) — 없으면 아직 모집 전. */
  collabId: string | null;
  /** 이은 콜라보를 취소했나(12-01) — 의뢰는 확정이어도 어드민 칩은 "취소". 예전 서버면 없다. */
  collabCancelled?: boolean;
  /** 1차 의뢰서를 쓴 쪽(103) — admix가 광고주 대신 써서 올렸으면 "admix". 예전 서버면 없다. */
  writtenBy?: "admix" | "advertiser";
  /** 가입하지 않은 광고주 의뢰(103) — 회원이 없다(광고주 화면 없음, 확정도 어드민이). */
  guest?: boolean;
  /** 가입하지 않은 광고주(103) — 어드민이 직접 적은 회사 이름(비울 수 있다). 회원 의뢰면 null(advertiser 를 본다). */
  guestCompany?: string | null;
}

/** 의뢰서 한 장 — 보낸 내용 전부 + 그때 계산한 예상 비용 · 일정(참고용) + 기획안 차수(085). */
export interface AdminAdvCollabRequestDetail
  extends AdminAdvCollabRequest, PlanBlock {
  summary: string | null;
  contact: { name: string; phone: string; role: string };
  items: {
    key: string;
    prep: "ready" | "made" | "admix";
    note: string;
    /** admix 제작 가능 확인(12-01). */
    makeCheck?: { status: "checking" | "ok" | "hard"; note: string | null } | null;
  }[];
  extraPlan: string | null;
  planFile: { name: string; size: number | null } | null;
  /** 지정 희망 매장 — 의뢰 당시 매장 값. fee 가 없으면 금액 협의. */
  preferred: {
    id: string;
    code: string | null;
    name: string;
    area: string;
    grade: string | null;
    fee: number | null;
  }[];
  memo: string | null;
  estimate: {
    total: number;
    preferred: number;
    rest: number;
    avg: number;
    negotiable: number;
  } | null;
  schedule: {
    requestDate?: string;
    reviewEnd?: string;
    noticeDate?: string;
    recruitEnd?: string;
    confirmDue?: string;
    installStart?: string;
    installDays?: number;
    startDate?: string;
    endDate?: string;
    removalDate?: string;
    prepBusinessDays?: number;
    makeItems?: boolean;
    /** 준비 기간이 빠듯한데 권한 날짜(recommendedStart)보다 일찍 진행하는 데 동의(광고주 확인 창 체크, 11-12). */
    earlyStartAgreed?: boolean;
    recommendedStart?: string;
    /** 광고주가 비워 보낸 칸(title · period · contact · items · prep · stores · minStores) — 화면이 추천 값으로 채워 보냈다. */
    leftToAdmix?: string[];
  } | null;
  brand: { id: string; name: string; imageUrl: string | null } | null;
  viewedAt: string | null;
}

export interface CollabListParams extends PageParams {
  phase?: string;
  keyword?: string;
}

/**
 * 콜라보 진행 결과 탭 한 줄(GET /admin/collab/results) — 끝난 콜라보(kind collab)와
 * 매장 모집 전에 취소해 콜라보가 없는 의뢰(kind request, id 는 의뢰 id). 끝난 때가 늦은 것부터.
 */
export interface AdminCollabResult {
  kind: "collab" | "request";
  id: string;
  phase: CollabPhase;
  title: string;
  brandName: string;
  brandImageUrl: string | null;
  type: "ready" | "made" | null;
  startDate: string | null;
  endDate: string | null;
  removalDate: string | null;
  confirmedStores: number;
  targetStores: number | null;
  reportFileCount: number;
  cancelledAt: string | null;
  cancelledBy: "advertiser" | "admix" | null;
  /** 의뢰 줄만 — 확정한 뒤(모집 전) 취소했나. */
  confirmedBefore?: boolean;
}

/**
 * 대시보드 콜라보 일정 달력 한 줄(GET /admin/collab/calendar) — 기간과 겹치는 콜라보(취소 제외).
 * 날짜는 모두 YYYY-MM-DD(한국 날짜). confirmDue 는 확정 마감 시각을 날짜로 바꾼 것(비었으면 서버 기본값 — 모집 마감 4일 뒤).
 */
export interface CollabCalendarItem {
  id: string;
  brandName: string;
  title: string;
  status: "draft" | "published" | "cancelled";
  phase: CollabPhase;
  recruitStart: string;
  recruitEnd: string;
  /** 모집을 마감한 날(진행 확정 · 어드민 마감) — 모집 기간보다 이르면 달력의 모집 막대가 이날 끝난다. */
  recruitClosedOn: string | null;
  /** 진행을 확정한 날 — 검토 · 확정 막대가 이날 끝나고 다음 날부터 준비. */
  proceededOn: string | null;
  confirmDue: string;
  installDate: string;
  startDate: string;
  endDate: string;
  removalDate: string;
  /** 확정 매장 수 — 모두 방문 안내를 받았으면 달력이 설치일 · 철수일 대신 방문일을 쓴다. */
  confirmedStores?: number;
  /** 확정 매장마다 보낸 설치 · 철수 방문 안내(118). */
  visits?: CollabCalendarVisit[];
}

export interface CollabCalendarVisit {
  kind: "install" | "removal";
  at: string;
  storeName: string | null;
}

/** 사업자 인증 처리 — 임시 승인(provisional)은 없앴다(11-18 사용자). 상태 "provisional"은 예전 회원 표시용으로 남는다. */
export type BizAction = "verify" | "reject" | "reset";
/** 광고주 사업자 인증 처리(11-18) — 제휴사와 같다. */
export type AdvertiserBizAction = BizAction;

export const BIZ_STATUS_OPTIONS: { value: BizStatusCode; label: string }[] = [
  { value: "unregistered", label: "미등록" },
  { value: "reviewing", label: "검토 대기" },
  { value: "provisional", label: "임시 승인" },
  { value: "verified", label: "검토 완료" },
  { value: "rejected", label: "인증 반려" },
];

export const PARTICIPANT_STATUS_LABEL: Record<ParticipantStatus, string> = {
  applied: "신청",
  requested: "확정 요청",
  confirmed: "확정",
  declined: "미참여",
  cancelled: "취소",
  // 매장이 모집 기간에 "미참여"로 답함(11-12) — declined(신청 뒤 빠짐, 어드민 처리)와 나눈다.
  passed: "미참여 응답",
};

/** 매장 화면과 같은 입장 이름 — 선정 후보 · 예비 등. */
export const STANDING_LABEL: Record<string, string> = {
  none: "-",
  blocked: "기간 겹침",
  // 11-26 사용자: 선착순 · 예비를 뺐다 — 신청한 매장은 모두 "신청"(광고주가 고름). 예전 기록에 남은 reserve 도 같은 이름으로.
  candidate: "신청",
  reserve: "신청",
  requested: "확정 요청",
  confirmed: "확정",
  declined: "미참여",
  cancelled: "취소",
  passed: "미참여 응답",
};

export const PHOTO_STEP_LABEL: Record<CollabPhotoStep, string> = {
  install: "설치",
  check1: "1차 점검",
  check2: "2차 점검",
  check3: "3차 점검",
};
export const PHOTO_STEPS: CollabPhotoStep[] = [
  "install",
  "check1",
  "check2",
  "check3",
];

/** 진행 항목 준비 주체 — 광고주 의뢰서 items.prep 과 같은 값(콜라보 진행 화면 "admix가 만들 것"). */
export type CollabItemPrep = NonNullable<CollabItem["prep"]>;
export const ITEM_PREP_LABEL: Record<CollabItemPrep, string> = {
  ready: "브랜드 보유",
  made: "브랜드 제작",
  admix: "admix 제작",
};
export const ITEM_PREPS: CollabItemPrep[] = ["admix", "made", "ready"];

/** 콜라보 진행 한 줄(GET /admin/collab/progress) — 끝나지 않은 콜라보 + 다음 일정 · 확정 매장 사진 · 재입고 수. */
export interface AdminCollabProgress extends AdminCollab {
  progress: {
    /** 매장 응답 수(11-12) — 답할 수 있는 매장 기준. waiting 은 모집 중이라 아직 답 안 함. */
    responses: StoreCollabCounts;
    nextDate: string | null;
    nextLabel: string | null;
    /** 설치 사진을 올린 확정 매장 수 */
    installed: number;
    /** 점검일이 지났는데 사진이 없는 확정 매장 수 */
    photoDue: number;
    /** 재입고를 누른 확정 매장 수 */
    restock: number;
    /** 철수 방문일(없으면 철수일)이 됐는데 철수 완료를 안 적은 확정 매장 수(119) */
    removalDue?: number;
  };
}

export const COLLAB_TYPE_LABEL: Record<"ready" | "made", string> = {
  ready: "준비형",
  made: "제작형",
};

export const COLLAB_STATUS_LABEL: Record<
  "draft" | "published" | "cancelled",
  string
> = {
  draft: "비공개",
  published: "공개",
  cancelled: "취소",
};

/** YYYY-MM-DD → 2026.11.09 */
export const dotDate = (ymd: string | null | undefined) =>
  ymd ? ymd.slice(0, 10).replaceAll("-", ".") : "-";

/** YYYY-MM-DD → 11.09 */
export const shortDate = (ymd: string | null | undefined) =>
  ymd ? ymd.slice(5, 10).replace("-", ".") : "-";

/**
 * 마케팅 정보 수신 — 제휴사 · 광고주 회원 목록 · 상세(11-24 사용자).
 * 받을 방법(카카오톡 · 이메일, 083)은 동의했을 때만 켠다. channels는 목록 글("카카오톡 · 이메일"). 예전 서버라 값이 없으면 null.
 * emailOnly — 광고주는 카카오톡이 없어 이메일만 본다.
 */
export function marketingStatus(
  member: {
    marketingConsent?: boolean;
    marketingSms?: boolean;
    marketingEmail?: boolean;
  },
  { emailOnly = false }: { emailOnly?: boolean } = {},
): {
  agreed: boolean;
  sms: boolean;
  email: boolean;
  channels: string;
} | null {
  if (member.marketingConsent == null) return null;
  const agreed = member.marketingConsent;
  const sms = !emailOnly && agreed && !!member.marketingSms;
  const email = agreed && !!member.marketingEmail;
  const channels = [sms && "카카오톡", email && "이메일"]
    .filter(Boolean)
    .join(" · ");
  return { agreed, sms, email, channels };
}

/**
 * 회원 로그인 기록 한 줄(100, 11-26 사용자) — 어드민 제휴사 회원 상세.
 * 로그인한 것만(11-26 사용자: "그냥 딱 로그인 한 것만!") — 가입 · 내부 계정 전환은 서버가 남기지 않는다.
 * method: password(이메일) · kakao · naver · auto(자동 로그인 — 오래 쉬었다가 다시 들어옴).
 * device 는 서버가 브라우저 정보를 줄인 글("Mac · Chrome").
 */
export interface MemberLoginLog {
  id: string;
  at: string;
  method: string;
  ip: string | null;
  device: string | null;
}

export interface MemberLogins {
  /** 줄 수(쪽 넘기기) — 가입 줄 포함. */
  total: number;
  /** 로그인 횟수 — 가입 줄은 뺀다(11-27). */
  logins?: number;
  items: MemberLoginLog[];
}

export const LOGIN_METHOD_LABEL: Record<string, string> = {
  password: "이메일 로그인",
  kakao: "카카오 로그인",
  naver: "네이버 로그인",
  auto: "자동 로그인",
  // 가입도 한 줄(2026-11-27 사용자: "가입날짜도 똑같이 로그인 로그에 기록해 줘") — 맨 아래(가장 오래된) 줄.
  signup: "가입",
};

/** ISO 시각 → 2026.11.09 14:20 (브라우저 시간대, 한국에서 쓰므로 KST). */
export function dotDateTime(iso: string | null | undefined) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** ISO 시각 → datetime-local 입력 값(YYYY-MM-DDTHH:mm, 브라우저 시간대). */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 고유번호 입력 정리 — 매장 ID(S) · 회원 고유번호(P) 모두 무작위 8자:
 * s7kq2m9xd · 7KQ2-M9XD → S-7KQ2-M9XD, p7kq2m9xd → P-7KQ2-M9XD.
 * 숫자만인 예전 순번(p1 · 0001 · P0001)은 P-0001 로(서버 partner_by_code 와 같은 규칙).
 */
export function normalizeCode(raw: string, prefix: "P" | "S") {
  const t = raw.trim().toUpperCase().replaceAll(" ", "");
  if (!t) return "";
  const clean = t.replace(/[^0-9A-Z]/g, "");
  const body =
    clean.length === 9 && clean.startsWith(prefix) ? clean.slice(1) : clean;
  if (body.length === 8 && !/^\d+$/.test(body))
    return `${prefix}-${body.slice(0, 4)}-${body.slice(4)}`;
  if (prefix === "S") return t;
  const digits = t.replace(new RegExp(`^${prefix}-?`), "");
  return /^\d+$/.test(digits) ? `${prefix}-${digits.padStart(4, "0")}` : t;
}
