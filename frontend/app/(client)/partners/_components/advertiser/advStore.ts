"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { useMyDeals } from "@/hooks/collabContract";
import { partnersApi, partnersKeys, useMyCollabRequests } from "@/hooks/partners";
import { api } from "@/lib/api";
import {
  SEED_STATE,
  applicantsOf,
  changesOf,
  applyDeal,
  cancelCollab,
  collabOfRequest,
  confirmProceed,
  excludeStore,
  pickStore,
  previewNow,
  periodOf,
  recruitOf,
  requestDelay,
  type AdvCollab,
  type AdvState,
  type Entry,
  type StoreRef,
} from "@/lib/advertiserPreview";
import type { CollabDeal } from "@/lib/collabContract";
import type { CollabApplicantAction, CollabRequestMine } from "@/lib/partners";

/*
 * 광고주 콜라보 상태 — 대시보드 · 내 콜라보 · 상세 · 의뢰가 같이 본다. 11-10부터 빈 상태로 시작.
 * 이 탭(sessionStorage)에 남는다. 제휴사 쪽(previewStore, admix:partner-preview)과는 따로 둔다.
 * 보낸 의뢰는 서버에도 있어(081) useAdvServerSync 가 이 탭에 없는 것을 더한다 — 다른 탭 · 다시 로그인해도
 * 내 콜라보에 보인다(11-12 사용자: "내 콜라보 들어갔는데 아무 것도 안 떠"). 승인 뒤 진행 단계는 아직 예시.
 */

const KEY = "admix:advertiser-preview";
let state: AdvState = SEED_STATE;
let loaded = false;
/** 서버 의뢰를 한 번이라도 합쳤는지 — 상세 · 고치기가 그전엔 "찾는 콜라보가 없어요" 대신 로딩을 보인다. */
let synced = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded) return state;
  loaded = true;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as AdvState;
      // 버전이 다르면(11-10 전 예시 콜라보가 든 1 등) 버리고 빈 상태로.
      if (saved?.version === SEED_STATE.version && Array.isArray(saved.collabs))
        state = { ...SEED_STATE, ...saved };
    }
  } catch {
    // 저장소가 막혀 있으면 예시 원본으로.
  }
  return state;
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useAdvState() {
  return useSyncExternalStore(subscribe, load, () => SEED_STATE);
}

/** 저장된 예시 상태를 읽을 수 있게 됐는지 — 서버 화면 · 첫 하이드레이션에서는 예시 원본(SEED_STATE)이 보인다.
 *  의뢰서처럼 처음 값을 상태에서 한 번만 가져가는 화면은 이게 true 가 된 뒤에 그린다. */
const noop = () => () => {};
export const useAdvReady = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

function update(fn: (s: AdvState) => AdvState) {
  state = fn(load());
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 저장이 안 되면 이 화면에서만 유지.
  }
  listeners.forEach((l) => l());
}

const patch = (id: string, fn: (c: AdvCollab) => AdvCollab) =>
  update((s) => ({
    ...s,
    collabs: s.collabs.map((c) => (c.id === id ? fn(c) : c)),
  }));

export const advActions = {
  // cart — 새 의뢰서로 넘길 지정 희망 매장. 의뢰서 지정 희망 매장 단계의 매장 목록에서 고른다.
  removeFromCart(id: string) {
    update((s) => ({ ...s, cart: s.cart.filter((x) => x.id !== id) }));
  },
  /** 지정 희망 매장을 바꾼다. */
  setCart(stores: StoreRef[]) {
    update((s) => ({ ...s, cart: stores }));
  },
  clearCart() {
    update((s) => ({ ...s, cart: [] }));
  },
  /** 의뢰 보내기 — 새 의뢰면 담은 매장을 비우고, 고친 의뢰(검토 중 · 보완 요청)면 다시 검토 중으로. */
  submit(next: AdvCollab, editing: boolean) {
    const now = previewNow();
    const sent: AdvCollab = {
      ...next,
      status: "requested",
      requestedAt: now,
      reviewNote: undefined,
    };
    update((s) => ({
      ...s,
      collabs: editing
        ? s.collabs.map((c) => (c.id === sent.id ? sent : c))
        : // 첨부를 올리는 사이 서버 목록이 먼저 합쳐져 같은 의뢰가 이미 들어와 있을 수 있다 — 그건 빼고 이 탭 것만(12-01 사용자 "같은 데이터가 2개 떠").
          [sent, ...s.collabs.filter((c) => !sent.requestId || c.requestId !== sent.requestId)],
      cart: editing ? s.cart : [],
    }));
  },
  /** 검토 중인 의뢰 취소(비용 없음). */
  withdrawRequest(id: string) {
    patch(id, (c) =>
      c.status === "requested" || c.status === "returned"
        ? cancelCollab(c, previewNow())
        : c,
    );
  },
  decide(id: string, option: string) {
    patch(id, (c) => ({ ...c, decision: { option, at: previewNow() } }));
  },
  /** 신청 매장 고르기 · 빼기(11-26 — 선착순 대신 광고주가 직접 고른다). */
  pick(id: string, storeId: string, on: boolean) {
    patch(id, (c) => pickStore(c, storeId, on, previewNow()));
  },
  exclude(id: string, storeId: string) {
    patch(id, (c) => excludeStore(c, storeId));
  },
  proceed(id: string) {
    patch(id, (c) => confirmProceed(c, previewNow()));
  },
  /**
   * 서버 거래(110)를 이 탭에도 — 진행 답 · 취소 · 진행 확정 · 계약서 · 입금 기한 · 입금 · admix 제작(applyDeal).
   * 진행 확정 · 입금 단계는 예전엔 이 탭에서만 돌았다(예시). 서버 의뢰는 이제 서버 값을 따른다.
   */
  syncDeals(list: CollabDeal[]) {
    const s = load();
    const byRequest = new Map(list.filter((d) => d.requestId).map((d) => [d.requestId!, d]));
    let changed = false;
    const collabs = s.collabs.map((c) => {
      const d = c.requestId ? byRequest.get(c.requestId) : undefined;
      if (!d) return c;
      const next = applyDeal(c, d);
      if (next !== c) changed = true;
      return next;
    });
    if (changed) update((x) => ({ ...x, collabs }));
  },
  cancel(id: string) {
    patch(id, (c) => cancelCollab(c, previewNow()));
  },
  requestDelay(id: string, newStart: string) {
    patch(id, (c) => requestDelay(c, newStart, previewNow()));
  },
  withdrawDelay(id: string) {
    patch(id, (c) =>
      c.delay && c.delay.status !== "applied" ? { ...c, delay: undefined } : c,
    );
  },
  reset() {
    update(() => SEED_STATE);
  },
  /**
   * 서버에 보낸 의뢰를 합친다 — 이 탭에 없는 의뢰는 서버 값으로 더하고, 이 탭에 있는 의뢰는 그대로 둔다(예시 진행 단계 유지).
   * 다만 기획안이 오가면(085) 그 의뢰는 서버 값(마지막 차수)으로 바꾼다.
   * 서버에 없는 보낸 의뢰(지운 의뢰 · 같은 탭에서 다른 광고주로 다시 로그인)는 뺀다.
   */
  syncRequests(list: CollabRequestMine[]) {
    const s = load();
    const onServer = new Set(list.map((r) => r.id));
    const known = new Set(s.collabs.map((c) => c.requestId));
    // 다른 탭 · 기기에서 취소한 의뢰는 이 탭에서도 취소로(084).
    const cancelledAt = new Map(
      list
        .filter((r) => r.status === "cancelled")
        .map((r) => [r.id, r.cancelledAt ?? previewNow()]),
    );
    const byId = new Map(list.map((r) => [r.id, r]));
    let changed = false;
    // 같은 의뢰가 두 번 담겼으면(첨부를 올리는 사이 합쳐진 것, 12-01) 앞의 것만 — 보낸 탭 것이 앞이라 상세 주소가 그대로다.
    const seen = new Set<string>();
    const kept = s.collabs
      .filter((c) => !c.requestId || (onServer.has(c.requestId) && !seen.has(c.requestId) && !!seen.add(c.requestId)))
      .map((c) => {
        const at = c.requestId ? cancelledAt.get(c.requestId) : undefined;
        if (at) {
          // 취소한 의뢰도 브랜드 사진은 지금 사진으로(11-30).
          const img = byId.get(c.requestId!)?.brandImageUrl ?? null;
          if (c.status === "cancelled" && (c.brandImage ?? null) === img) return c;
          changed = true;
          return { ...(c.status === "cancelled" ? c : { ...cancelCollab(c, at), cancelledAt: at }), brandImage: img };
        }
        // 이 화면에서 취소한 콜라보(진행 여부 "취소할게요" · 진행 확정 뒤 취소 — 진행 확정처럼 아직 서버엔 안 남는다)는 그대로 둔다.
        // 안 그러면 서버 신청 매장 값이 취소한 매장 상태를 되살린다.
        if (c.status === "cancelled") return c;
        // 기획안이 오갔으면(085 — admix가 보냄 · 내가 고쳐 보냄 · 확정) 서버 값으로 새로 — 주소가 그대로이게 id 는 둔다.
        const r = c.requestId ? byId.get(c.requestId) : undefined;
        if (!r) return c;
        if (planMoved(c, r)) {
          changed = true;
          return { ...collabOfRequest(r), id: c.id };
        }
        // 매장 모집에 들어온 신청 · 고른 매장(104)은 서버 값 그대로 — 새 신청 · 어드민 확정 요청 · 다른 탭에서 고른 것도 보인다.
        // 브랜드 사진도 지금 브랜드 사진으로(11-30 사용자: "브랜드 사진 새로 업로드했는데 여기엔 업데이트가 안 되네").
        const next = applicantsOf(r);
        const brandImage = r.brandImageUrl;
        // 매장 모집 마감 · 확정 마감 · 닫은 때(111) — 어드민이 기간을 바꾸거나 닫거나 다시 열면 일정이 따라간다.
        const recruit = recruitOf(r);
        // 콜라보 진행 기간 · 설치 · 철수 · 점검일 · 매장 수 — 어드민이 콜라보에서 고치면 일정 · 목록이 따라간다.
        const startDate = r.collab?.startDate ?? c.startDate;
        const endDate = r.collab?.endDate ?? c.endDate;
        const period = periodOf(r);
        const minStores = r.collab?.minStores ?? c.minStores;
        const targetStores = r.collab?.targetStores ?? c.targetStores;
        // 매장 변동(117) — 어드민이 빼거나 대체 매장을 넣으면 따라간다.
        const changes = changesOf(r, startDate, endDate);
        // 결과 보고서 글(134) — admix가 쓰거나 고치면 결과 보고서가 따라간다.
        const reportNote = r.collab?.reportNote ?? undefined;
        if (
          sameEntries(c.entries, next.entries) &&
          // 신청 매장 정보(등급 · 금액 · 가능 범위 · 규모 · 사진)도 서버 값으로 — 신청이 그대로여도 매장 정보는 바뀔 수 있다.
          JSON.stringify(c.applicantStores ?? []) === JSON.stringify(next.applicantStores ?? []) &&
          (c.brandImage ?? null) === (brandImage ?? null) &&
          JSON.stringify(c.recruit ?? null) === JSON.stringify(recruit ?? null) &&
          c.startDate === startDate &&
          c.endDate === endDate &&
          JSON.stringify(c.period ?? null) === JSON.stringify(period ?? null) &&
          c.minStores === minStores &&
          c.targetStores === targetStores &&
          JSON.stringify(c.changes) === JSON.stringify(changes) &&
          JSON.stringify(c.reportNote ?? null) === JSON.stringify(reportNote ?? null)
        )
          return c;
        changed = true;
        return { ...c, ...next, brandImage, recruit, startDate, endDate, period, minStores, targetStores, changes, reportNote };
      });
    const added = list.filter((r) => !known.has(r.id)).map(collabOfRequest);
    if (!synced) {
      synced = true;
      listeners.forEach((l) => l());
    }
    if (!changed && !added.length && kept.length === s.collabs.length) return;
    update((x) => ({ ...x, collabs: [...added, ...kept] }));
  },
};

/** 서버에서 기획안 차례가 바뀌었는지 — 상태 · 차수 수 · 확정한 때. 처음 보낸 그대로면 이 탭 값을 둔다. */
function planMoved(c: AdvCollab, r: CollabRequestMine) {
  return (
    (c.requestStatus ?? "submitted") !== r.status ||
    (c.plan?.rounds.length ?? 0) !== (r.rounds?.length ?? 0) ||
    (c.plan?.confirmedAt ?? null) !== (r.confirmedAt ?? null) ||
    // 어드민이 매장 모집을 열면(11-26) 그날로 일정을 다시 센다.
    (c.plan?.recruitStart ?? null) !== (r.recruitStart ?? null)
  );
}

/** 신청 매장 표가 같은지 — 매장 · 상태 · 고름 · 확정 요청 · 확정 · 빠진 때 · 공개된 사진. */
function sameEntries(a: Entry[], b: Entry[]) {
  const key = (l: Entry[]) =>
    JSON.stringify(
      // 매장 거절 · 사유(105)도 — 105 전에 담아 둔 탭도 새로 받는다. 사진은 공개 · 공개 취소 · 지우기가 바로 보이게 id 목록까지.
      l.map((e) => [e.storeId, e.status, !!e.picked, e.appliedAt, e.requestedAt ?? null, e.confirmedAt ?? null, e.closedAt ?? null, !!e.declinedByStore, e.closedReason ?? null, e.removalVisitAt ?? null, (e.photos ?? []).map((p) => p.id)]),
    );
  return key(a) === key(b);
}

const isSynced = () => synced;

/**
 * 서버에 보낸 의뢰(081)를 이 탭 상태에 합친다 — 대시보드 · 내 콜라보 · 상세 · 고치기에서 부른다.
 * 돌려주는 값: 합쳤거나(또는 받지 못했거나) 더 기다릴 게 없으면 true.
 */
export function useAdvServerSync() {
  const q = useMyCollabRequests();
  // 모집을 시작한 콜라보의 거래(110) — 의뢰를 합친 뒤에 얹는다(진행 확정 · 계약서 · 입금 · 제작).
  const deals = useMyDeals();
  useEffect(() => {
    if (!q.data) return;
    advActions.syncRequests(q.data);
    if (deals.data) advActions.syncDeals(deals.data);
  }, [q.data, deals.data]);
  const merged = useSyncExternalStore(subscribe, isSynced, () => false);
  return merged || q.isError;
}

/**
 * 의뢰를 보내거나 고쳐 다시 보낸 뒤 — 받은 의뢰로 목록 캐시를 바로 고친다.
 * 오래된 캐시로 다시 합치다가 방금 보낸 의뢰를 "서버에 없는 의뢰"로 빼지 않게.
 */
export function useRememberSentRequest() {
  const queryClient = useQueryClient();
  return useCallback(
    (saved: CollabRequestMine) => {
      queryClient.setQueryData<CollabRequestMine[]>(
        partnersKeys.collabRequests(),
        (old) => (old ? [saved, ...old.filter((r) => r.id !== saved.id)] : old),
      );
      void queryClient.invalidateQueries({
        queryKey: partnersKeys.collabRequests(),
      });
    },
    [queryClient],
  );
}

/**
 * 매장 변동 대체 매장 제안에 답하기(117) — 수락하면 그 매장에 확정 요청이 간다. undo 는 거절 · 수락(매장 확정 전)을 되돌려 다시 답 기다림으로.
 * 받은 의뢰로 다시 그린다.
 */
export function useAnswerStoreChange() {
  const rememberSent = useRememberSentRequest();
  return useCallback(
    async (requestId: string, changeId: string, action: "accept" | "reject" | "undo") => {
      const base = `/partners/me/collab-requests/${encodeURIComponent(requestId)}/changes/${encodeURIComponent(changeId)}`;
      const { data } =
        action === "undo"
          ? await api.post<CollabRequestMine>(`${base}/undo`)
          : await api.post<CollabRequestMine>(`${base}/answer`, { accept: action === "accept" });
      rememberSent(data);
    },
    [rememberSent],
  );
}

/**
 * 신청 매장 고르기 · 빼기 · 제외 요청(104, 11-30) — 누르는 즉시 화면부터 바꾸고, 서버 의뢰면 서버에 남긴 뒤 받은 값으로 다시 그린다
 * (어드민 확정 요청 · 제휴사 화면으로 이어진다). 실패하면 서버 값으로 되돌리고 오류를 던진다. 예시 콜라보는 이 탭에서만.
 */
export function useApplicantAction() {
  const queryClient = useQueryClient();
  const rememberSent = useRememberSentRequest();
  return useCallback(
    async (c: AdvCollab, storeId: string, action: CollabApplicantAction) => {
      if (action === "exclude") advActions.exclude(c.id, storeId);
      else advActions.pick(c.id, storeId, action === "pick");
      if (!c.requestId) return;
      try {
        rememberSent(await partnersApi.collabRequestApplicant(c.requestId, storeId, action));
      } catch (err) {
        const list = queryClient.getQueryData<CollabRequestMine[]>(partnersKeys.collabRequests());
        if (list) advActions.syncRequests(list);
        throw err;
      }
    },
    [queryClient, rememberSent],
  );
}
