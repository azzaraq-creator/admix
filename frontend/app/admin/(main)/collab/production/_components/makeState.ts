import type { AdminProductionCollab } from "@/lib/collabContract";
import type { CollabPhase } from "@/lib/partners";

export const PRODUCTION_HREF = "/admin/collab/production";
/** 제작 과정 상세 — 콜라보 하나의 admix 제작 항목 기록 · 사진. */
export const productionHref = (collabId: string) => `${PRODUCTION_HREF}/${collabId}`;

type Times = { startedAt: string | null; doneAt: string | null };

/** 제작 항목 하나의 상태. */
export type MakeState = "todo" | "making" | "done";
export const MAKE_STATE_LABEL: Record<MakeState, string> = {
  todo: "시작 전",
  making: "제작 중",
  done: "제작 완료",
};
export const MAKE_STATE_COLOR: Record<MakeState, "default" | "accent" | "success"> = {
  todo: "default",
  making: "accent",
  done: "success",
};
export const makeStateOf = (m: Times): MakeState =>
  m.doneAt ? "done" : m.startedAt ? "making" : "todo";

/**
 * 콜라보 하나의 제작 상태 — 입금 전엔 진행 확정 전 · 입금 대기, 뒤엔 항목에서 정한다
 * (하나라도 시작 = 제작 중, 모두 완료 = 제작 완료).
 */
export type ProductionState = "before" | "unpaid" | MakeState;
export const PRODUCTION_STATE_LABEL: Record<ProductionState, string> = {
  before: "진행 확정 전",
  unpaid: "입금 대기",
  ...MAKE_STATE_LABEL,
};
export const PRODUCTION_STATE_COLOR: Record<ProductionState, "default" | "warning" | "accent" | "success"> = {
  before: "default",
  unpaid: "warning",
  ...MAKE_STATE_COLOR,
};
export function productionStateOf(
  makes: Times[],
  paidAt: string | null,
  proceededAt: string | null | undefined,
): ProductionState {
  if (!paidAt) return proceededAt ? "unpaid" : "before";
  if (makes.every((m) => m.doneAt)) return "done";
  return makes.some((m) => m.startedAt) ? "making" : "todo";
}

/**
 * 목록 탭 — 할 일: 아직 시작하지 않은 항목이 있음(입금 전 콜라보도 여기서 기다린다),
 * 진행 중: 모두 시작했고 아직 다 끝나지 않음, 완료: 모두 끝남 · 콜라보가 끝남(더 만들 일이 없다).
 */
export type ProductionTab = "todo" | "making" | "done";
export const PRODUCTION_TABS: { id: ProductionTab; label: string }[] = [
  { id: "todo", label: "할 일" },
  { id: "making", label: "진행 중" },
  { id: "done", label: "완료" },
];
export const productionTabOf = (makes: Times[], phase: CollabPhase): ProductionTab =>
  phase === "done" || makes.every((m) => m.doneAt)
    ? "done"
    : makes.some((m) => !m.startedAt)
      ? "todo"
      : "making";

/** 지금 시작할 수 있는 콜라보 — 입금을 확인했는데 아직 시작하지 않은 항목이 있음. */
export const canStartMake = (r: AdminProductionCollab) =>
  Boolean(r.paidAt) && productionTabOf(r.makes, r.collab.phase) === "todo";

/** 사이드 메뉴 · 대시보드 · 할 일 탭 점 — 지금 제작을 시작할 콜라보 수. */
export const makeTodoCount = (rows: AdminProductionCollab[] | undefined) =>
  rows?.filter(canStartMake).length;

/** 만들 수량 — 확정 매장이 생기면 그 수로, 아직이면 목표 매장 수로. */
export function makeQuantity(c: {
  quantity: number | null;
  targetStores: number;
  counts: { confirmed?: number };
}) {
  const confirmed = c.counts.confirmed ?? 0;
  const stores = confirmed || c.targetStores;
  return {
    text: c.quantity ? `${c.quantity.toLocaleString()}개 × ${stores}곳` : `${stores}곳`,
    basis: confirmed ? "확정" : "목표",
  };
}
