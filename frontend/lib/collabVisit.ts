/** 설치 · 철수 방문 안내(118) — 어드민이 매장마다 보내고, 매장 콜라보 화면 · 대시보드가 같은 글로 보인다. */
export type VisitKind = "install" | "removal";

const WEEK = "일월화수목금토";

/** "YYYY-MM-DD" · "HH:MM" → "12.04(목) 14:00". */
export function visitWhen(date: string, time: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const w = WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${date.slice(5).replace("-", ".")}(${w}) ${time}`;
}

/** 방문 일시(ISO) → KST 날짜 · 시각. */
export function visitParts(at: string): { date: string; time: string } {
  const k = new Date(Date.parse(at) + 9 * 3_600_000).toISOString();
  return { date: k.slice(0, 10), time: k.slice(11, 16) };
}

/**
 * 설치 · 철수 날 → 그날 방문 시각들. 확정 매장이 모두 방문 안내를 받았으면 방문일만, 아니면 콜라보에 정한 날
 * (planned, 시각 없이 빈 목록)에 방문일을 더한다. 방문일이 바뀌면 일정도 따라 바뀐다 — 어드민 달력 · 콜라보 개요가 같이 쓴다.
 */
export function visitDaysOf(
  visitAts: string[],
  confirmed: number,
  planned: string[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!(confirmed > 0 && visitAts.length >= confirmed)) for (const d of planned) out.set(d, []);
  for (const at of visitAts) {
    const { date, time } = visitParts(at);
    out.set(date, [...(out.get(date) ?? []), time].sort());
  }
  return out;
}

/** 매장에 보이는 안내 한 줄. 설치는 예상 소요 시간을 덧붙인다. */
export function visitMessage(
  kind: VisitKind,
  date: string,
  time: string,
  minutes?: number | null,
): string {
  const when = visitWhen(date, time);
  return kind === "install"
    ? `${when}에 설치 방문 예정이에요.${minutes ? ` (예상 소요 시간 ${minutes}분)` : ""}`
    : `${when}에 방문해서 회수할 예정이에요.`;
}

/** 서버 방문 안내 → 매장에 보이는 글. */
export function visitMessageOf(
  kind: VisitKind,
  v: { at: string; minutes?: number | null },
): string {
  const { date, time } = visitParts(v.at);
  return visitMessage(kind, date, time, v.minutes);
}
