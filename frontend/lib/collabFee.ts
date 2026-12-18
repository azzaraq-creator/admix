import { COLLAB_GRADE_BASE_FEE_MAN, type CollabGrade } from "@/lib/partners";

/**
 * 콜라보 금액 가안 — 등급별 하루 금액(gradeDayFee) × 진행 일수, 기간이 길면 할인. 한 달은 30일로 센다.
 * 매장 팜플렛의 기간별 금액 · 의뢰서 예상 비용 · 고른 매장이 같은 계산을 쓴다(매장별 collabFee는 쓰지 않는다).
 */
export const MIN_FEE_DAYS = 3;
export const FEE_PLANS = [
  { label: "3일", days: 3, off: 0 },
  { label: "7일", days: 7, off: 10 },
  { label: "한 달", days: 30, off: 15 },
] as const;

/** 진행 일수의 할인율(%) — 그 일수를 넘긴 기간 칸 중 가장 긴 칸의 할인. */
export const feeOffFor = (days: number): number =>
  FEE_PLANS.reduce<number>((off, p) => (days >= p.days ? p.off : off), 0);

/** 등급별 하루 금액(원) — 관리자 매장 편집의 등급 기준 금액(만 원)과 같은 값. */
export const gradeDayFee = (g: CollabGrade): number => COLLAB_GRADE_BASE_FEE_MAN[g] * 10_000;

/** 하루 금액 합 × 진행 일수 − 기간 할인. 일수를 아직 모르면(0) 하루 금액 그대로. */
export function periodFee(dayFee: number, days: number): number {
  if (!days) return dayFee;
  return Math.round((dayFee * days * (100 - feeOffFor(days))) / 100);
}
