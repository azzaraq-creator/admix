/**
 * 탈퇴 회원(128) — 관리자 "탈퇴 회원" 메뉴(admix 모든 유형 · 콜라보 제휴사만).
 * 탈퇴를 신청하면 30일 유예(pending, 계정이 아직 있어 정보 그대로) → 지나면 계정을 지우고(확정) 이름 · 연락처를 가린 기록만(done).
 */
export type WithdrawalState = "pending" | "done";

/** 탈퇴 사유 최대 글자 수 — 적는 건 선택(백엔드 REASON_MAX). */
export const WITHDRAW_REASON_MAX = 500;

export interface WithdrawalItem {
  /** 탈퇴 중은 회원 id, 탈퇴 확정은 기록 id */
  id: string;
  /** 문의 · 접속 기록을 찾는 회원 id(확정 뒤엔 지워진 계정의 id) */
  userId: string;
  memberCategory: string | null;
  /** 확정 뒤엔 가린 값 */
  name: string | null;
  phone: string | null;
  companyName: string | null;
  requestedAt: string | null;
  /** 탈퇴 중 — 확정(계정 삭제) 예정 때 */
  dueAt: string | null;
  /** 탈퇴 확정 — 계정을 지운 때 */
  completedAt: string | null;
  /** 회원이 적은 탈퇴 사유(선택) */
  reason: string | null;
}

export interface WithdrawalPage {
  total: number;
  items: WithdrawalItem[];
  counts: Record<WithdrawalState, number>;
}

export interface WithdrawalParams {
  state: WithdrawalState;
  category?: string;
  keyword?: string;
  page: number;
  page_size: number;
}

/** 탈퇴 회원 한 명의 문의(3년 지나면 이름 · 연락처 가림) · 접속 기록(3개월) */
export interface WithdrawalRecords {
  inquiries: {
    id: string;
    subject: string;
    /** pending · answered */
    status: string;
    name: string | null;
    phone: string | null;
    email: string | null;
    company: string | null;
    createdAt: string;
    answeredAt: string | null;
    masked: boolean;
  }[];
  logins: {
    id: string;
    at: string;
    method: string;
    ip: string | null;
    device: string | null;
  }[];
}
