/*
 * 콜라보 계약서(110) — 광고주가 진행을 확정하면 광고주 계약서 · 매장 전용 계약서가 생긴다(2026-12-01 사용자).
 * - 광고주 계약서: 내려받아 서명 · 날인 → 스캔본 올리기 또는 원본 직접 전달 → admix 확인.
 * - 매장 계약서: admix가 보낸 링크(/partners/contract/<token>)에서 전자 서명. 로그인한 그 매장 연결 회원만 연다.
 * 계약서 본문은 아직 정하지 않아 화면은 자리만 그린다(CONTRACT_DRAFT_NOTE).
 *
 * 거래(CollabDeal)로 광고주 · 제휴사 · 어드민 세 화면이 같은 단계를 본다.
 * admix가 금액(확정 매장 + 제작비) · 입금 기한(기본 보내는 날 + 7일)을 정해 계약서를 보낸다(notice)
 * → 광고주가 그 계약서에 서명해 보냄 → admix 확인 → 입금 → 제작.
 */

import type { CollabPhase } from "./partners";

/** 부가세 10% — 원 아래는 버린다. 계약서로 보내는 금액은 부가세 별도이고, 입금 금액은 부가세를 더한 값이다. */
export const VAT_RATE = 0.1;
export const vatOf = (amount: number) => Math.floor(amount / 10);
/** 입금할 금액 = 금액 + 부가세. */
export const withVat = (amount: number) => amount + vatOf(amount);

export type BrandContractStatus = "pending" | "submitted" | "confirmed";
export type StoreContractStatus = "pending" | "signed";
export type ContractReceivedVia = "upload" | "direct" | "admin";

export interface BrandContract {
  status: BrandContractStatus;
  receivedVia: ContractReceivedVia | null;
  fileName: string | null;
  fileSize: number | null;
  hasFile: boolean;
  submittedAt: string | null;
  confirmedAt: string | null;
}

/** 거래 단계 — 진행 확정 전 → admix 계약서 보내기 전(notice) → 광고주 계약서 → 입금 대기 → admix 제작 → 준비 끝 · 취소. */
export type DealStage = "matching" | "contract" | "notice" | "payment" | "production" | "ready" | "cancelled";

/** 콜라보 거래 한 장(110) — 광고주 · 어드민이 같이 본다. 진행 확정 전이면 proceededAt · brand 가 null. */
export interface CollabDeal {
  collabId: string;
  requestId: string | null;
  brandName: string;
  title: string;
  installDate: string;
  confirmDue: string | null;
  stage: DealStage;
  participants: { confirmed: number; requested: number; applied: number };
  /** 목표 미달 때 "이대로 진행" 답. */
  decision: { option: string; at: string } | null;
  cancelledAt: string | null;
  proceededAt: string | null;
  /** 진행 확정한 쪽 — 광고주 · admix(대신 진행 확정). 진행 확정 전이면 null. */
  proceededBy: "advertiser" | "admix" | null;
  brand: BrandContract | null;
  /** 광고주 계약서를 admix가 확인한 때(계약일) — 이 뒤로 입금을 확인할 수 있다. */
  contractDoneAt: string | null;
  /** 매장 계약서 서명 진행(참여가 닫힌 매장은 뺀다). */
  storeCount: { total: number; signed: number };
  payment: {
    dueDate: string | null;
    /** 계산서 합계 = 매장 금액(storesAmount) + 제작비(productionCosts). 계약서를 보내기 전이면 null. */
    amount: number | null;
    /** 매장 금액 = 금액 정한 매장 합계(fixedAmount) + 금액 협의 매장 금액(storeCosts). */
    storesAmount: number | null;
    fixedAmount: number | null;
    /** 금액 협의 매장마다 계약서 보낼 때 적은 금액. */
    storeCosts: StoreCost[];
    /** admix 제작비 — 제작 항목마다 금액(12-01 사용자 "제작 항목마다 금액"). */
    productionCosts: ProductionCost[];
    /** admix가 금액 · 입금 기한을 정해 계약서를 보낸 때 — 계산서도 이때 발행된다. */
    noticedAt: string | null;
    paidAt: string | null;
    overdue: boolean;
    /** 계약서 보내기 전 기본값 — 오늘 + 7일 · 확정 매장 금액 합계(금액 협의 매장은 0). */
    suggestedDue: string | null;
    suggestedAmount: number;
    negotiable: number;
    /** 금액 협의(매장 금액 없음) 확정 매장 — 계약서 보낼 때 금액을 적는다. */
    negotiableStores: { storeId: string; name: string }[];
    /** 금액 정한(매장 금액 있음) 확정 매장 — 금액 칸에 매장 이름으로 보인다. */
    /** fee = 이 콜라보 기간 금액(휴무일 뺌), dayFee = 하루 금액, closedDays = 기간 중 휴무일 수. */
    fixedStores?: { storeId: string; name: string; fee: number; dayFee?: number; closedDays?: number }[];
    /** 보낸 뒤 매장이 바뀜(진행 불가 · 대체 매장 확정) — 금액을 고쳐 다시 보낼 일. 다시 보내면 풀린다. */
    storesChanged?: boolean;
    /** 보낸 금액 협의 매장 중 지금 확정이 아닌 매장(진행 불가 등). */
    droppedStoreIds?: string[];
    /** 보낸 뒤 금액 정한 매장이 빠지고(dropped) 들어온(added) 것 — 매장 금액. */
    fixedChanges?: { storeId: string; name: string; fee: number; kind: "dropped" | "added" }[];
    /** 금액 정한 매장 합계를 위 바뀐 만큼 고친 값 — 다시 보낼 때 기본값. */
    resendFixedAmount?: number | null;
    /** 받을 계좌(아직 정하지 않아 서버 자리 값). */
    account: { bank: string; number: string; holder: string };
  };
  /** items — admix 제작 항목 이름(조건이 있으면 조건, 예 "A3 포스터") · 제작비 칸의 기본 줄. */
  /** todo — 아직 시작하지 않은 항목 수(입금 뒤 admix 할 일 "제작 시작"이 항목마다 하나). */
  production: { needed: boolean; items: string[]; todo: number; startedAt: string | null; doneAt: string | null };
  /** 진행 불가 매장의 대체 매장 제안이 돌아온 수(광고주 거절 · 매장 거절 · 기한 지남) — admix가 다시 제안할 일. */
  storeChangeTodo?: number;
  /** 매장이 올려 검토를 기다리는 점검 사진 수(118) — admix가 확인해 광고주에게 올릴 일. */
  photoReview?: number;
}

/** 금액 협의 매장 금액 한 줄. */
export interface StoreCost {
  storeId: string;
  name: string;
  amount: number;
}

/** admix 제작비 한 줄. */
export interface ProductionCost {
  label: string;
  amount: number;
}

/** admix 제작 사진 단계 — 시안 · 과정 · 완료. */
export type ProductionPhotoStep = "draft" | "process" | "done";
export const PRODUCTION_PHOTO_STEPS: ProductionPhotoStep[] = ["draft", "process", "done"];
export const PRODUCTION_PHOTO_STEP_LABEL: Record<ProductionPhotoStep, string> = {
  draft: "시안",
  process: "과정",
  done: "완료",
};

/** 제작 항목 동작 — 시작(어떻게 시작했는지와 함께) · 시작 메모 고치기 · 완료 · 완료 되돌리기 · 시작 되돌리기. */
/** start_at · done_at — 이미 남은 시작 · 완료 때만 고친다(실제로 한 때). */
export type ProductionAction = "start" | "note" | "done" | "undone" | "reset" | "start_at" | "done_at";

export interface ProductionPhoto {
  id: string;
  step: ProductionPhotoStep;
  url: string;
  /** 올린 관리자 이름. */
  by: string | null;
  at: string;
}

/** admix 제작 항목 하나 — label 은 조건이 있으면 조건(제작비 줄과 같은 이름), kind 는 진행 항목 이름. */
export interface ProductionItem {
  label: string;
  kind: string | null;
  /** 콜라보를 고쳐 진행 항목에서 빠진 기록이면 false — 사진 보기 · 지우기만. */
  current: boolean;
  cost: number | null;
  startNote: string | null;
  startedAt: string | null;
  doneAt: string | null;
  photos: ProductionPhoto[];
}

/** 어드민 콜라보 상세 "admix 제작" 탭. startedAt · doneAt 은 항목에서 정한 콜라보 전체 제작 시작 · 완료. */
export interface AdminCollabProduction {
  collabId: string;
  needed: boolean;
  cancelled: boolean;
  paidAt: string | null;
  installDate: string;
  startedAt: string | null;
  doneAt: string | null;
  maxPerStep: number;
  items: ProductionItem[];
}

/** 어드민 "admix 제작" 메뉴 한 줄 — 콜라보 하나와 그 admix 제작 항목(지금 진행 항목만, 취소한 콜라보는 빠짐). */
export interface AdminProductionCollab {
  collab: {
    id: string;
    title: string;
    brandName: string;
    brandImageUrl: string | null;
    phase: CollabPhase;
    /** 진행 확정한 때 — 전이면 null(입금 · 제작 전). */
    proceededAt: string | null;
    installDate: string;
    startDate: string;
    endDate: string;
    targetStores: number;
    counts: { confirmed?: number };
    quantity: number | null;
  };
  paidAt: string | null;
  /** 입금 기한 — 계약서를 보낼 때 정한다. 보내기 전이면 null. */
  payDue: string | null;
  makes: AdminProductionMake[];
}

export interface AdminProductionMake {
  /** 제작 항목 이름(조건이 있으면 조건) · 진행 항목 이름(이름과 다를 때만). */
  label: string;
  kind: string | null;
  cost: number | null;
  startedAt: string | null;
  doneAt: string | null;
  /** 시안 · 과정 · 완료 사진 수 */
  photos: number;
}

/** 광고주 화면(예전 이름) — 거래 한 장과 같다. */
export type AdvertiserContract = CollabDeal;

export interface StoreContractRow {
  id: string;
  participantId: string | null;
  storeId: string | null;
  storeName: string;
  storeCode: string | null;
  /** 참여가 닫힌(취소 · 미참여) 매장이면 false — 서명하지 않아도 된다. */
  active: boolean;
  status: StoreContractStatus;
  signerName: string | null;
  signedAt: string | null;
  token?: string | null;
}

/** 어드민 콜라보 상세 — 거래 한 장 + 매장 계약서(서명 링크 포함). 진행 확정 전이면 brand 가 null, stores 가 빈 목록. */
export interface AdminCollabContracts extends CollabDeal {
  stores: StoreContractRow[];
}

/** 어드민 거래 목록(콜라보 진행 · 메뉴 숫자) — 할 일 수와 함께. */
export interface AdminCollabDeals {
  items: CollabDeal[];
  counts: {
    /** 매장 확정이 끝났는데 광고주가 진행을 확정하지 않은 콜라보. */
    proceedWait: number;
    brandReview: number;
    storeUnsigned: number;
    /** 진행 확정했는데 admix가 아직 계약서(금액 · 입금 기한)를 보내지 않은 콜라보. */
    noticeTodo: number;
    paymentWait: number;
    paymentOverdue: number;
    /** 입금 뒤 아직 시작하지 않은 admix 제작 항목 수(콜라보 수가 아니다). */
    productionTodo: number;
    /** 다시 제안할 대체 매장 수(콜라보 수가 아니다). */
    storeChangeTodo?: number;
    /** 보낸 뒤 매장이 바뀐 계약서(입금 확인 전) — 금액을 고쳐 다시 보낸다. */
    contractResend?: number;
    /** 검토 대기 점검 사진 수(118, 사진 장 수). */
    photoReview?: number;
  };
}

/** 매장 콜라보 목록 한 줄의 매장 계약서(확정 매장 · 진행 확정 뒤에만). */
export interface StoreContractBrief {
  status: StoreContractStatus;
  token: string | null;
  signedAt: string | null;
  /** 서명한 회원 이름(126) — 같은 매장 다른 회원 화면에 보인다. 서명 전엔 null. */
  signedBy?: string | null;
  /** 계약서를 요청한 때(광고주 진행 확정) — 진행 체크리스트 날짜. */
  requestedAt?: string | null;
}

/** 단계 이름 — 어드민 목록 칩 · 광고주 지금 상황. */
export const DEAL_STAGE_LABEL: Record<DealStage, string> = {
  matching: "진행 확정 대기",
  contract: "계약서",
  notice: "계약서 준비",
  payment: "입금 대기",
  production: "admix 제작",
  ready: "준비 끝",
  cancelled: "취소",
};

/** 입금 기한 기본값 — admix가 계약서를 보내는 날 + 7일(서버 PAYMENT_NOTICE_DAYS 와 같다). */
export const PAYMENT_NOTICE_DAYS = 7;

/** 서명 링크 화면 · 어드민 매장 계약서 보기. */
export interface PublicStoreContract {
  status: StoreContractStatus;
  /** 콜라보가 취소됐거나 매장 참여가 닫혀 서명할 수 없다. */
  closed: boolean;
  brandName: string;
  collabTitle: string;
  installDate: string | null;
  startDate: string | null;
  endDate: string | null;
  removalDate: string | null;
  storeName: string;
  storeAddress: string;
  signerName: string | null;
  signedAt: string | null;
  signature: string | null;
}

/** 광고주 계약서 상태 글자 — 원본 직접 전달은 "원본 도착 대기". */
export function brandContractLabel(b: BrandContract | null): string {
  if (!b) return "진행 확정 전";
  if (b.status === "confirmed") return "확인 완료";
  if (b.status === "submitted")
    return b.receivedVia === "direct" ? "원본 도착 대기" : "스캔본 확인 대기";
  return "받기 전";
}

export const STORE_CONTRACT_LABEL: Record<StoreContractStatus, string> = {
  pending: "서명 전",
  signed: "서명 완료",
};

/** 계약서 스캔본으로 받는 파일 — 서버 CONTRACT_FILE_EXTS 와 같다. */
export const CONTRACT_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic";
export const CONTRACT_FILE_MAX = 20 * 1024 * 1024;

/** 계약서 본문 자리 — 내용이 정해지면 이 자리를 채운다. */
export const CONTRACT_DRAFT_NOTE = "계약 조항은 준비 중입니다. 정해지면 이 자리에 들어갑니다.";

/** 매장 서명 링크 화면 주소. */
export const storeContractPath = (token: string) => `/partners/contract/${encodeURIComponent(token)}`;

/** 매장 서명 링크 — 지금 연 주소(운영 www.admix.co.kr · 로컬 사내망) 기준. */
export const storeContractUrl = (token: string) =>
  `${typeof window === "undefined" ? "https://www.admix.co.kr" : window.location.origin}${storeContractPath(token)}`;
