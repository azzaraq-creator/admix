/** 설치 · 철수 방문 안내(118) — 어드민이 매장마다 보내고, 매장 콜라보 화면 · 대시보드가 같은 글로 보인다. */
export type VisitKind = "install" | "removal";

/** 방문 일시(ISO) → KST 날짜 · 시각. */
export function visitParts(at: string): { date: string; time: string } {
  const k = new Date(Date.parse(at) + 9 * 3_600_000).toISOString();
  return { date: k.slice(0, 10), time: k.slice(11, 16) };
}

/**
 * 설치 · 철수 날들. 확정 매장이 모두 방문 안내를 받았으면 방문 기한만, 아니면 콜라보에 정한 날(planned)에 방문 기한을 더한다.
 * 기한이 바뀌면 일정도 따라 바뀐다 — 어드민 달력 · 콜라보 개요가 같이 쓴다.
 */
export function visitDaysOf(visitAts: string[], confirmed: number, planned: string[]): Set<string> {
  const out = new Set<string>();
  if (!(confirmed > 0 && visitAts.length >= confirmed)) for (const d of planned) out.add(d);
  for (const at of visitAts) out.add(visitParts(at).date);
  return out;
}

/** 매장에 보이는 방문 안내 — 날짜 · 시각 대신 "n일 이내"로 알린다. */
export type VisitNotice = { at: string; sentAt?: string | null; days?: number | null };

/** 방문 안내의 n — 서버가 준 날 수, 없으면 보낸 날부터 방문일까지(최소 1일). */
export function visitWithinDays(v: VisitNotice): number {
  if (v.days && v.days > 0) return v.days;
  if (!v.sentAt) return 1;
  const day = (iso: string) => Date.parse(visitParts(iso).date);
  return Math.max(1, Math.round((day(v.at) - day(v.sentAt)) / 86_400_000));
}

/** 서버 방문 안내 → 매장에 보이는 글 — "3일 이내 설치 방문 예정이에요." */
export function visitMessageOf(kind: VisitKind, v: VisitNotice): string {
  return `${visitWithinDays(v)}일 이내 ${kind === "install" ? "설치" : "철수"} 방문 예정이에요.`;
}
