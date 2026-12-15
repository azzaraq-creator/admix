/**
 * 협약서 · 계약서 보관(129) — 콜라보 관리자 "협약서 · 계약서" 메뉴.
 * 문서(상호 · 사업자 번호 · 매장 · 콜라보 · 날짜)는 기간 없이 남고, 담당자 정보(서명자 · 대표자 · 연락처 · 서명 · IP)는
 * 협약 · 계약이 끝난 날부터 10년 뒤 지운다.
 */
export type SignedDocumentKind = "agreement" | "store_contract";

/** active 진행 중 · ended 끝남(담당자 정보 보관 중) · purged 담당자 정보 지움 */
export type SignedDocumentState = "active" | "ended" | "purged";

/** 서명한 회원 — active 회원 · withdrawing 탈퇴 중 · withdrawn 탈퇴(계정 지움) · unknown 서명한 회원을 적기 전 계약서 */
export type SignedDocumentMemberStatus =
  | "active"
  | "withdrawing"
  | "withdrawn"
  | "unknown";

export interface SignedDocumentItem {
  id: string;
  kind: SignedDocumentKind;
  docNo: string | null;
  version: string | null;
  memberId: string | null;
  memberStatus: SignedDocumentMemberStatus;
  partnerCode: string | null;
  collabId: string | null;
  brandName: string | null;
  collabTitle: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  storeId: string | null;
  storeName: string | null;
  storeAddress: string | null;
  businessName: string | null;
  businessNo: string | null;
  businessAddress: string | null;
  /** representative 대표자 · delegate 위임자 */
  signerRole: string | null;
  /** 담당자 정보를 지웠으면 null */
  signerName: string | null;
  requestedAt: string | null;
  startedAt: string | null;
  signedAt: string;
  terminationRequestedAt: string | null;
  terminationEffectiveOn: string | null;
  endedAt: string | null;
  /** 담당자 정보를 지우는 날(끝난 날부터 10년, YYYY-MM-DD) */
  keepUntil: string | null;
  personPurgedAt: string | null;
  state: SignedDocumentState;
}

export interface SignedDocumentSigner {
  signerName: string | null;
  representativeName: string | null;
  memberName: string | null;
  phone: string | null;
  email: string | null;
  /** 기본협약서는 /uploads/… 주소, 매장 계약서는 data URL */
  signature: string | null;
  signedIp: string | null;
}

export interface SignedDocumentDetail extends SignedDocumentItem {
  signer: SignedDocumentSigner | null;
}

export interface SignedDocumentPage {
  total: number;
  items: SignedDocumentItem[];
  counts: Record<SignedDocumentKind, number>;
}

export interface SignedDocumentParams {
  kind: SignedDocumentKind;
  state?: SignedDocumentState;
  keyword?: string;
  page: number;
  page_size: number;
}

/** 한꺼번에 받기 — ids 가 있으면 그것만, 없으면 목록과 같은 조건 전부(최대 500장). */
export interface SignedDocumentExportParams {
  kind: SignedDocumentKind;
  ids?: string[];
  state?: SignedDocumentState;
  keyword?: string;
}

export const SIGNED_DOCUMENT_KEEP_YEARS = 10;
