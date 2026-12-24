import { feeOffFor } from "@/lib/collabFee";
import { isHoliday } from "@/lib/krHolidays";
import { CLOSED_DAYS } from "@/lib/partners";

/**
 * 매장 휴무일 — 콜라보 기간 중 쉬는 날을 세어 매장 금액에서 뺀다.
 * 백엔드 services/collab_fee.py(closed_dates · period_fee)와 같은 계산이다.
 */

/** getUTCDay() 0=일 … 6=토 → 휴무일 키(CLOSED_DAYS). */
const WEEK_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** 휴무일 글 — "일요일, 공휴일". 없으면 빈 글. */
export const closedText = (closed?: readonly string[] | null): string =>
  CLOSED_DAYS.filter((d) => closed?.includes(d.value))
    .map((d) => d.label)
    .join(", ");

const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};

/** 기간(start ~ end, 둘 다 포함) 중 매장이 쉬는 날 — 휴무 요일이거나, 공휴일 휴무 매장의 공휴일. */
export function closedDaysIn(closed: readonly string[] | null | undefined, start: string, end: string): string[] {
  if (!closed?.length || !start || !end || end < start) return [];
  const out: string[] = [];
  for (let d = start; d <= end; d = nextDay(d)) {
    const w = WEEK_KEYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
    if (closed.includes(w) || (closed.includes("holiday") && isHoliday(d))) out.push(d);
  }
  return out;
}

/**
 * 하루 금액 × 영업일(진행 일수 − 휴무일) − 기간 할인. 할인율은 진행 일수로 정한다(휴무일이 있어도 같은 할인).
 * 일수를 아직 모르면(0) 하루 금액 그대로.
 */
export function openPeriodFee(dayFee: number, days: number, closedDays = 0): number {
  if (!days) return dayFee;
  return Math.round((dayFee * Math.max(0, days - closedDays) * (100 - feeOffFor(days))) / 100);
}

/** 휴무일 한 줄 — "휴무 토요일, 일요일(기간 중 2일)". 기간 중 쉬는 날이 없으면 요일만, 휴무일이 없으면 null. */
export function closedLine(closed: readonly string[] | null | undefined, daysInPeriod = 0): string | null {
  const t = closedText(closed);
  if (!t) return null;
  return daysInPeriod ? `휴무 ${t}(기간 중 ${daysInPeriod}일)` : `휴무 ${t}`;
}

/** 짧은 휴무일 글 — "토, 일, 공휴일"(좁은 칸용). 없으면 빈 글. */
export const closedShortText = (closed?: readonly string[] | null): string =>
  CLOSED_DAYS.filter((d) => closed?.includes(d.value))
    .map((d) => (d.value === "holiday" ? d.label : d.label.slice(0, 1)))
    .join(", ");
