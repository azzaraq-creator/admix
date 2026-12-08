import type { AdminCollabProgress } from "@/lib/adminCollab";
import { mdw } from "@/lib/advertiserPreview";
import type { CollabDeal } from "@/lib/collabContract";
import type { CollabPhase } from "@/lib/partners";

/** 계약 · 입금에서 지금 움직일 쪽. */
export type DealWho = "admix" | "brand" | "store";
export const DEAL_WHO_LABEL: Record<DealWho, string> = {
  admix: "admix",
  brand: "광고주",
  store: "제휴사",
};

/** admix 할 일 종류 — 대시보드가 종류별로 센다(사이드 메뉴 숫자와 같은 줄). */
export type TodoKind =
  | "notice"
  | "brandReview"
  | "overdue"
  | "production"
  | "resend"
  | "storeChange"
  | "photoReview"
  | "install"
  | "photoDue"
  | "restock"
  | "removal";

export interface DealTurn {
  who: DealWho;
  text: string;
  /** admix 할 일(todo)일 때 종류. */
  kind?: TodoKind;
  /** admix가 처리할 일 — 콜라보 진행 카드 "admix 할 일"에 들어가는 것. 제작 중처럼 기다리는 일은 false. */
  todo: boolean;
  /** 할 일 수 — 제작 시작은 항목마다 하나. 없으면 1. */
  n?: number;
}

/** 지금 누가 무엇을 할 차례인지 — 한 콜라보에 둘 이상일 수 있다(광고주 계약서 확인 + 매장 서명 등). */
export function dealTurnsOf(d: CollabDeal): DealTurn[] {
  const out: DealTurn[] = [];
  switch (d.stage) {
    case "matching":
      out.push(
        d.participants.requested
          ? { who: "store", text: `확정 요청에 답하기 ${d.participants.requested}곳`, todo: false }
          : { who: "brand", text: "진행 확정", todo: false },
      );
      break;
    case "notice":
      // 진행 확정 뒤 — 금액 · 입금 기한을 정해 계약서와 함께 보낸다.
      out.push({ who: "admix", text: "계약서 보내기 · 금액 · 입금 기한", todo: true, kind: "notice" });
      break;
    case "contract":
      out.push(
        d.brand?.status === "submitted"
          ? {
              who: "admix",
              text: d.brand.receivedVia === "direct" ? "원본 받으면 계약서 확인" : "계약서 확인",
              todo: true,
              kind: "brandReview",
            }
          : { who: "brand", text: "계약서 서명해 보내기", todo: false },
      );
      break;
    case "payment":
      out.push(
        d.payment.overdue
          ? { who: "admix", text: "입금 지연 · 광고주에 연락", todo: true, kind: "overdue" }
          : {
              who: "brand",
              text: `${d.payment.dueDate ? `${mdw(d.payment.dueDate)}까지 ` : ""}입금`,
              todo: false,
            },
      );
      break;
    case "production":
      out.push(
        d.production.todo > 0
          ? {
              who: "admix",
              text: `제작 시작 ${d.production.todo}개`,
              todo: true,
              kind: "production",
              n: d.production.todo,
            }
          : { who: "admix", text: "제작 중", todo: false },
      );
      break;
  }
  // 보낸 뒤 매장이 바뀜 — 입금 확인 전이면 금액을 고쳐 다시 보낸다(서버 contractResend 와 같은 기준).
  if (d.stage !== "cancelled" && d.payment.storesChanged && !d.payment.paidAt)
    out.push({ who: "admix", text: "매장 바뀜 · 계약서 다시 보내기", todo: true, kind: "resend" });
  // 서명한 매장 / 계약서를 받을 매장.
  const { signed, total } = d.storeCount;
  if (d.brand && d.stage !== "cancelled" && signed < total)
    out.push({ who: "store", text: `매장 계약서 서명 ${signed}/${total}`, todo: false });
  return out;
}

/** admix가 처리할 계약 · 입금 · 제작 일 수 — 콜라보 하나 기준(상세 탭 숫자). */
export const dealTodoCount = (d: CollabDeal | undefined) =>
  d
    ? dealTurnsOf(d).reduce((a, t) => a + (t.todo ? (t.n ?? 1) : 0), 0)
    : 0;

/** 할 일 줄을 누르면 여는 콜라보 상세 단계 탭 — 참여 매장은 매장 모집, 계약서 · 입금 · admix 제작은 계약 · 준비, 현장 일은 진행. */
export type TodoTab = "recruit" | "prepare" | "run";

export const TODO_TAB_LABEL: Record<TodoTab, string> = {
  recruit: "매장 모집",
  prepare: "계약 · 준비",
  run: "설치 · 진행",
};

export interface AdmixTodo {
  text: string;
  tab: TodoTab;
  kind: TodoKind;
}

/**
 * admix 할 일 — 계약 · 입금 차례 + 대체 매장 · 점검 사진 검토 · 설치 사진 · 늦은 점검 사진 · 재입고 · 철수 기록. 줄마다 처리할 상세 탭.
 * 콜라보 진행 카드의 "admix 할 일"과 메뉴 숫자(줄 수 합)가 같이 쓴다.
 */
export function admixTodosOf(
  c: AdminCollabProgress,
  today: string,
  deal: CollabDeal | undefined,
): AdmixTodo[] {
  const p = c.progress;
  const confirmed = c.counts.confirmed;
  const out: AdmixTodo[] = [];
  if (deal)
    for (const t of dealTurnsOf(deal))
      if (t.todo && t.kind)
        out.push({
          text: t.text,
          tab: "prepare",
          kind: t.kind,
        });
  if (deal?.storeChangeTodo)
    out.push({
      text: `대체 매장 다시 제안 ${deal.storeChangeTodo}곳`,
      tab: "recruit",
      kind: "storeChange",
    });
  if (deal?.photoReview)
    out.push({ text: `점검 사진 검토 ${deal.photoReview}장`, tab: "run", kind: "photoReview" });
  if (today >= c.installDate && confirmed > p.installed)
    out.push({
      text: `설치 사진 없음 ${confirmed - p.installed}곳`,
      tab: "run",
      kind: "install",
    });
  if (p.photoDue > 0)
    out.push({ text: `점검 사진 늦음 ${p.photoDue}곳`, tab: "run", kind: "photoDue" });
  if (p.restock > 0)
    out.push({ text: `재입고 요청 ${p.restock}곳`, tab: "run", kind: "restock" });
  if (p.removalDue)
    out.push({ text: `철수 기록 ${p.removalDue}곳`, tab: "run", kind: "removal" });
  return out;
}

/** 할 일 종류별 줄 수 — 대시보드. 콜라보 하나에 같은 종류는 한 줄이라 "건" = 그 일이 있는 콜라보 수. */
export function admixTodoKinds(
  rows: AdminCollabProgress[] | undefined,
  deals: CollabDeal[] | undefined,
  today: string,
): Partial<Record<TodoKind, number>> | undefined {
  if (!rows || !deals) return undefined;
  const dealOf = new Map(deals.map((x) => [x.collabId, x]));
  const out: Partial<Record<TodoKind, number>> = {};
  for (const c of rows)
    for (const t of admixTodosOf(c, today, dealOf.get(c.id)))
      out[t.kind] = (out[t.kind] ?? 0) + 1;
  return out;
}

/**
 * "콜라보 진행" 메뉴 숫자 · 목록 탭 점 — 카드마다 "admix 할 일" 줄 수를 더한다. phases 를 주면 그 단계 콜라보만.
 * 제작 시작은 "admix 제작" 메뉴 숫자로 세니 여기선 뺀다(같은 일을 두 메뉴에서 세지 않게). 둘 중 하나라도 아직 없으면 undefined.
 */
export function admixTodoTotal(
  rows: AdminCollabProgress[] | undefined,
  deals: CollabDeal[] | undefined,
  today: string,
  phases?: CollabPhase[],
): number | undefined {
  if (!rows || !deals) return undefined;
  const dealOf = new Map(deals.map((x) => [x.collabId, x]));
  return rows
    .filter((c) => !phases || phases.includes(c.phase))
    .reduce(
      (n, c) =>
        n + admixTodosOf(c, today, dealOf.get(c.id)).filter((t) => t.kind !== "production").length,
      0,
    );
}
