import type { CollabPhase } from "@/lib/partners";

/**
 * 콜라보 다섯 단계 — 콜라보 상세 단계 탭 · 콜라보 목록 단계 탭 · 대시보드 묶음이 같은 순서를 쓴다.
 * 메뉴는 "콜라보 의뢰"(모집 시작까지)와 "콜라보 진행"(모집을 연 뒤 전부) 둘이고, 콜라보 하나의 단계는 상세 탭으로 모두 본다.
 */
export type CollabStage = "request" | "recruit" | "prepare" | "run" | "result";
/** 콜라보 목록에서 거르는 단계 — 의뢰는 "콜라보 의뢰" 메뉴에서. */
export type ListStage = Exclude<CollabStage, "request">;

export const COLLAB_STAGES: { key: CollabStage; label: string }[] = [
  { key: "request", label: "의뢰서" },
  { key: "recruit", label: "매장 모집" },
  { key: "prepare", label: "계약 · 준비" },
  { key: "run", label: "설치 · 진행" },
  { key: "result", label: "결과" },
];

export const LIST_STAGES = COLLAB_STAGES.filter(
  (s): s is { key: ListStage; label: string } => s.key !== "request",
);

export const STAGE_OF_PHASE: Record<CollabPhase, ListStage> = {
  draft: "recruit",
  scheduled: "recruit",
  recruiting: "recruit",
  selecting: "recruit",
  preparing: "prepare",
  running: "run",
  done: "result",
  cancelled: "result",
};

/** 그 단계에 드는 진행 단계(phase) — 목록 숫자 · 메뉴 숫자를 셀 때. */
export const PHASES_OF_STAGE: Record<ListStage, CollabPhase[]> = {
  recruit: ["draft", "scheduled", "recruiting", "selecting"],
  prepare: ["preparing"],
  run: ["running"],
  result: ["done", "cancelled"],
};

export const COLLABS_HREF = "/admin/collab/collabs";
export const COLLAB_REQUESTS_HREF = "/admin/collab/collab-requests";

/** 콜라보 목록의 단계 탭 주소. */
export const collabsHref = (stage?: ListStage | "all") =>
  stage && stage !== "all" ? `${COLLABS_HREF}?stage=${stage}` : COLLABS_HREF;

/** 콜라보 상세 주소 — tab 을 주면 그 탭으로 연다(없으면 지금 단계 탭). */
export const collabHref = (id: string, tab?: string) =>
  `${COLLABS_HREF}/${id}${tab ? `?tab=${tab}` : ""}`;
