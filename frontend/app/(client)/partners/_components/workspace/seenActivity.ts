"use client";

import { useMemo, useSyncExternalStore } from "react";

/**
 * 최근 활동 N — 매장마다 콜라보별 "상세에서 본 마지막 활동 시각"을 이 브라우저에 남긴다.
 * 상세를 열면 그때까지 생긴 활동은 본 것으로. 서버 렌더 · 읽기 전엔 null(N을 띄우지 않는다).
 */
const EVENT = "admix:partner-seen-collab";
const keyOf = (storeId: string) => `admix:partner-seen-collab:${storeId}`;

function read(storeId: string) {
  try {
    return localStorage.getItem(keyOf(storeId)) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): Record<string, string> {
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

/** 콜라보 id → 상세에서 본 마지막 활동 시각. */
export function useSeenCollabs(storeId: string | undefined) {
  const raw = useSyncExternalStore(
    subscribe,
    () => (storeId ? read(storeId) : null),
    () => null,
  );
  return useMemo(() => (raw === null ? null : parse(raw)), [raw]);
}

/** 이 활동을 이미 봤는지 — 그 콜라보 상세를 활동 뒤에 열었으면 본 것. */
export const seenActivity = (
  seen: Record<string, string>,
  collabId: string,
  at: string,
) => !!seen[collabId] && Date.parse(at) <= Date.parse(seen[collabId]);

/** 상세에서 보고 있는 콜라보의 마지막 활동 시각을 남긴다(서버 시각 — 기기 시계와 어긋나도 맞게). */
export function markCollabSeen(
  storeId: string | undefined,
  collabId: string,
  at: string | undefined,
) {
  if (!storeId || !at) return;
  const seen = parse(read(storeId));
  if (seenActivity(seen, collabId, at)) return;
  seen[collabId] = at;
  try {
    localStorage.setItem(keyOf(storeId), JSON.stringify(seen));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}
