import { COLLAB_GRADE_BASE_FEE_MAN, type CollabGrade } from "@/lib/partners";

/**
 * 콜라보 금액 가안 — 등급별 하루 금액(gradeDayFee) × 진행 일수, 기간이 길면 할인. 한 달은 30일로 센다.
 * 매장 팜플렛의 기간별 금액 · 의뢰서 예상 비용 · 고른 매장이 같은 계산을 쓴다(매장별 collabFee는 쓰지 않는다).
 * 실제 매장은 매장 유형의 등급 금액(storeDayFee), 아직 안 정한 매장은 등급 기본 금액(gradeDayFee).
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

/** 등급별 하루 금액 표(원). */
export type GradeFees = Record<CollabGrade, number>;

/**
 * 매장 유형을 모를 때의 등급 하루 금액(원) — base(서버가 준 맨 앞 매장 유형의 금액)가 있으면 그 값, 없으면 기본 금액.
 */
export const gradeDayFee = (g: CollabGrade, base?: GradeFees | null): number =>
  base?.[g] ?? COLLAB_GRADE_BASE_FEE_MAN[g] * 10_000;

/** 매장 하나의 하루 금액(원) — 매장 유형의 등급 금액(dayFee), 없으면 등급 기본 금액. 등급이 없으면 0(금액 협의). */
export const storeDayFee = (s: { grade: CollabGrade | null; dayFee?: number | null }): number =>
  s.dayFee ?? (s.grade ? gradeDayFee(s.grade) : 0);

/** 하루 금액 합 × 진행 일수 − 기간 할인. 일수를 아직 모르면(0) 하루 금액 그대로. */
export function periodFee(dayFee: number, days: number): number {
  if (!days) return dayFee;
  return Math.round((dayFee * days * (100 - feeOffFor(days))) / 100);
}
