"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { PlanRoundPayload } from "@/lib/collabPlan";
import { useCallback, useSyncExternalStore } from "react";

import { useMe } from "@/hooks/auth";
import { useSonner } from "@/hooks/useSonner";
import { api } from "@/lib/api";
import type { GradeFees } from "@/lib/collabFee";
import {
  type AdvertiserBrand,
  type AdvertiserBrandPayload,
  type CollabApplicantAction,
  type CollabRequestMine,
  type CollabRequestPayload,
  type PartnersStore,
  type StoreLinkLookup,
  type StoreLinkRequest,
  type StoreRequest,
  type StoreRequestPayload,
} from "@/lib/partners";
import type { PhotoStep, PreviewCollab } from "@/lib/partnersPreview";
import { canUsePartners } from "@/lib/memberCategory";

/** 매장 하나가 보는 콜라보 목록 — 서버 오늘(KST)과 함께. */
export interface StoreCollabs {
  today: string;
  items: PreviewCollab[];
}

/**
 * 콜라보 — /partners 대시보드 API(회원 토큰). 어드민은 hooks/adminPartners · hooks/adminCollab.
 * 매장 등록 · 수정은 어드민만(069) — 제휴사는 내 매장을 보고 "수정 요청"을 보낸다.
 */
export const partnersApi = {
  myStores: () =>
    api
      .get<{ items: PartnersStore[] }>("/partners/me/stores")
      .then((r) => r.data.items),
  /** 내 매장 수정 기록 — 보낸 요청과 처리 상태(마지막으로 바뀐 순). */
  storeRequests: (storeId: string) =>
    api
      .get<{ items: StoreRequest[] }>(`/partners/me/stores/${storeId}/requests`)
      .then((r) => r.data.items),
  /** 매장 연결 요청(094) — 내가 보낸 요청(최근 순 10건). */
  storeLinks: () =>
    api
      .get<{ items: StoreLinkRequest[] }>("/partners/me/store-links")
      .then((r) => r.data.items),
  /** 매장 ID로 매장 이름 · 주소 미리 보기. */
  lookupStoreLink: (code: string) =>
    api
      .get<StoreLinkLookup>("/partners/me/store-links/lookup", {
        params: { code },
      })
      .then((r) => r.data),
  createStoreLink: (code: string) =>
    api
      .post<StoreLinkRequest>("/partners/me/store-links", { code })
      .then((r) => r.data),
  cancelStoreLink: (id: string) =>
    api.delete(`/partners/me/store-links/${id}`).then(() => undefined),
  /** 항목 하나의 새 값을 보낸다 — 같은 항목에 확인 중인 요청이 있으면 그 요청이 바뀐다. */
  createStoreRequest: (storeId: string, payload: StoreRequestPayload) =>
    api
      .post<StoreRequest>(`/partners/me/stores/${storeId}/requests`, payload)
      .then((r) => r.data),
  /** 매장 유형 이름(카페 · 식당 …, 어드민 "매장 유형 관리" 순서) — 광고주 매장 찾기 탭. 로그인 없이도 받는다. */
  storeTypeNames: () =>
    api
      .get<{ storeTypes: { id: number; name: string }[] }>(
        "/partners/tag-options",
      )
      .then((r) => r.data.storeTypes.map((t) => t.name)),
  /** 모집 중인 콜라보 — 협약 전 · 매장 연결 전에도 본다(신청 정보 없음). */
  recruiting: () =>
    api.get<StoreCollabs>("/partners/collabs/recruiting").then((r) => r.data),
  /** 이 매장이 보는 콜라보 — 모집 중 + 참여한(했던) 콜라보와 매장 입장(standing). */
  storeCollabs: (storeId: string) =>
    api
      .get<StoreCollabs>("/partners/me/collabs", {
        params: { store_id: storeId },
      })
      .then((r) => r.data),
  applyCollab: (id: string, storeId: string) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/apply`, {
        store_id: storeId,
      })
      .then((r) => r.data),
  withdrawCollab: (id: string, storeId: string) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/withdraw`, {
        store_id: storeId,
      })
      .then((r) => r.data),
  /** 미참여로 답하기(11-12) — 모집 기간 안에만, 참여해 둔 것도 확정 요청 전이면 미참여로. */
  passCollab: (id: string, storeId: string) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/pass`, {
        store_id: storeId,
      })
      .then((r) => r.data),
  /** 미참여 취소(11-30) — 아직 답하지 않은 상태로, 모집 기간 안에만. */
  unpassCollab: (id: string, storeId: string) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/unpass`, {
        store_id: storeId,
      })
      .then((r) => r.data),
  /** 최종 확정 요청 거절(105) — 사유는 선택. */
  declineCollab: (id: string, storeId: string, reason: string) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/decline`, {
        store_id: storeId,
        reason: reason.trim() || null,
      })
      .then((r) => r.data),
  confirmCollab: (
    id: string,
    storeId: string,
    confirmer: string,
    checkedItems: number,
  ) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/confirm`, {
        store_id: storeId,
        confirmer,
        checked_items: checkedItems,
      })
      .then((r) => r.data),
  /** 점검 사진 여러 장 — 그 단계에 더한다. */
  uploadCollabPhoto: (
    id: string,
    storeId: string,
    step: PhotoStep,
    files: File[],
  ) => {
    const form = new FormData();
    form.append("store_id", storeId);
    form.append("step", step);
    files.forEach((f) => form.append("files", f));
    return api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/photos`, form)
      .then((r) => r.data);
  },
  /** 매장이 올린 점검 사진 지우기 — admix가 확인하기 전까지만. */
  deleteCollabPhoto: (id: string, storeId: string, photoId: string) =>
    api
      .delete<PreviewCollab>(`/partners/me/collabs/${id}/photos/${photoId}`, {
        params: { store_id: storeId },
      })
      .then((r) => r.data),
  restockCollab: (id: string, storeId: string) =>
    api
      .post<PreviewCollab>(`/partners/me/collabs/${id}/restock`, {
        store_id: storeId,
      })
      .then((r) => r.data),
  readCollabNotice: (id: string, storeId: string, noticeId: string) =>
    api.post(`/partners/me/collabs/${id}/notices/${noticeId}/read`, {
      store_id: storeId,
    }),
  /** 기본협약 진행 상태 — 동의 전에 저장해 둔 곳(없으면 null). */
  agreementProgress: () =>
    api
      .get<{ progress: unknown }>("/partners/me/agreement/progress")
      .then((r) => r.data.progress ?? null),
  /** 협약 이력(099) — 서명할 때마다 쌓인 기록, 최근 것부터. */
  agreementRecords: () =>
    api
      .get<{ items: AgreementRecordItem[] }>("/partners/me/agreement/records")
      .then((r) => r.data.items),
  saveAgreementProgress: (progress: unknown) =>
    api.put("/partners/me/agreement/progress", { progress }),
  /** 기본협약 최종 동의 — 동의 시각 · 버전과 전자 서명(이름 · 구분 · 손 서명 PNG)을 남긴다(078). */
  agree: (payload: {
    version: string;
    signerName: string;
    signerRole: "representative" | "delegate";
    /** 손 서명 그림 — PNG data URL. */
    signature: string;
  }) =>
    api
      .post<{
        agreedAt: string;
        version: string;
        signerName: string | null;
        signerRole: string | null;
        signatureUrl: string | null;
      }>("/partners/me/agreement", {
        version: payload.version,
        signer_name: payload.signerName,
        signer_role: payload.signerRole,
        signature: payload.signature,
      })
      .then((r) => r.data),
  stores: (params: { keyword?: string; city?: string }) =>
    api
      .get<{ items: PartnersStore[] }>("/partners/stores", { params })
      .then((r) => r.data.items),
  store: (key: string) =>
    api
      .get<PartnersStore>(`/partners/stores/${encodeURIComponent(key)}`)
      .then((r) => r.data),
  /** 광고주가 고정한 매장(132) — 매체 ID, 최근에 고정한 순. */
  storePins: () =>
    api
      .get<{ media_ids: string[] }>("/partners/me/pins")
      .then((r) => r.data.media_ids),
  pinStore: (mediaId: string) =>
    api.put(`/partners/me/pins/${encodeURIComponent(mediaId)}`),
  unpinStore: (mediaId: string) =>
    api.delete(`/partners/me/pins/${encodeURIComponent(mediaId)}`),
  /** 광고주 내 브랜드(068). */
  myBrands: () =>
    api
      .get<{ items: AdvertiserBrand[] }>("/partners/me/brands")
      .then((r) => r.data.items),
  createBrand: (payload: AdvertiserBrandPayload) =>
    api
      .post<AdvertiserBrand>("/partners/me/brands", payload)
      .then((r) => r.data),
  updateBrand: (id: string, payload: AdvertiserBrandPayload) =>
    api
      .patch<AdvertiserBrand>(`/partners/me/brands/${id}`, payload)
      .then((r) => r.data),
  deleteBrand: (id: string) => api.delete(`/partners/me/brands/${id}`),
  /** 브랜드 사진 올리기 — 받은 주소를 등록 · 수정에 담는다. */
  uploadBrandImage: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<{ url: string }>("/partners/brand-images", form)
      .then((r) => r.data.url);
  },
  /** 내가 보낸 콜라보 의뢰(최근 보낸 순) — 다른 탭 · 다시 로그인해도 내 콜라보에 보이게(11-12). */
  myCollabRequests: () =>
    api
      .get<CollabRequestMine[]>("/partners/me/collab-requests")
      .then((r) => r.data),
  /** 광고주 콜라보 의뢰 보내기(081) — 어드민 "콜라보 의뢰"에서 읽는다. */
  createCollabRequest: (payload: CollabRequestPayload) =>
    api
      .post<CollabRequestMine>("/partners/me/collab-requests", payload)
      .then((r) => r.data),
  /** 고친 의뢰 다시 보내기 — 같은 의뢰(같은 문서 번호)를 바꾼다. */
  updateCollabRequest: (id: string, payload: CollabRequestPayload) =>
    api
      .put<CollabRequestMine>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}`,
        payload,
      )
      .then((r) => r.data),
  /** 의뢰 취소 — 지우지 않고 "취소"로 남긴다(084, 내 콜라보 · 어드민에 보인다). */
  cancelCollabRequest: (id: string) =>
    api
      .post<CollabRequestMine>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}/cancel`,
      )
      .then((r) => r.data),
  /** admix 기획안을 항목별로 고쳐 다시 보내기(085) — admix가 다시 검토한다. 바꾼 게 없으면 400, 그사이 바뀌었으면 409. */
  sendCollabRequestRound: (id: string, payload: PlanRoundPayload) =>
    api
      .post<CollabRequestMine>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}/rounds`,
        payload,
      )
      .then((r) => r.data),
  /** admix 기획안 확정(085) — 본 차수가 마지막 차수일 때만. */
  confirmCollabRequest: (id: string, round: number) =>
    api
      .post<CollabRequestMine>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}/confirm`,
        { round },
      )
      .then((r) => r.data),
  /** 신청 매장 고르기 · 빼기 · 제외 요청(104) — 어드민 확정 요청 · 제휴사 화면에 이어진다. 바뀐 의뢰 한 건을 돌려준다. */
  collabRequestApplicant: (id: string, storeId: string, action: CollabApplicantAction) =>
    api
      .post<CollabRequestMine>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}/applicants/${encodeURIComponent(storeId)}`,
        { action },
      )
      .then((r) => r.data),
  /** 기획안 첨부 받기(11-12) — admix 가 기획안에 붙인 파일 · 내 의뢰서 첨부("request"). */
  collabRequestPlanFile: (id: string, fileId: string) =>
    api
      .get<Blob>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}/plan-files/${encodeURIComponent(fileId)}`,
        { responseType: "blob" },
      )
      .then((r) => r.data),
  /** 추가 기획 첨부(기획서 1개, 20MB) — 의뢰를 보낸 다음 올린다. */
  uploadCollabRequestFile: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<CollabRequestMine>(
        `/partners/me/collab-requests/${encodeURIComponent(id)}/plan-file`,
        form,
      )
      .then((r) => r.data);
  },
};

/** 협약 이력 한 줄(099) — 서명할 때마다 쌓이고, 해지는 그 줄에 적힌다. */
export type AgreementRecordItem = {
  id: string;
  agreementNo: string | null;
  version: string | null;
  requestedAt: string | null;
  startedAt: string | null;
  agreedAt: string;
  signerName: string | null;
  signerRole: string | null;
  terminationRequestedAt: string | null;
  terminationEffectiveOn: string | null;
};

export const partnersKeys = {
  all: ["partners"] as const,
  mine: () => [...partnersKeys.all, "mine"] as const,
  stores: (params: { keyword?: string; city?: string }) =>
    [...partnersKeys.all, "stores", params] as const,
  store: (key: string) => [...partnersKeys.all, "store", key] as const,
  brands: () => [...partnersKeys.all, "brands"] as const,
  storePins: () => [...partnersKeys.all, "storePins"] as const,
  collabRequests: () => [...partnersKeys.all, "collabRequests"] as const,
  requests: (storeId: string) =>
    [...partnersKeys.all, "requests", storeId] as const,
  collabs: () => [...partnersKeys.all, "collabs"] as const,
  storeCollabs: (storeId: string) =>
    [...partnersKeys.collabs(), "store", storeId] as const,
  recruiting: () => [...partnersKeys.collabs(), "recruiting"] as const,
  storeTypeNames: () => [...partnersKeys.all, "storeTypeNames"] as const,
  storeLinks: () => [...partnersKeys.all, "storeLinks"] as const,
  storeLinkLookup: (code: string) =>
    [...partnersKeys.all, "storeLinkLookup", code] as const,
};

/** 매장 유형 이름 — 광고주 매장 찾기 탭(전체 · 카페 · 식당 …). 자주 바뀌지 않아 5분 동안 다시 받지 않는다. */
export const useStoreTypeNames = () =>
  useQuery({
    queryKey: partnersKeys.storeTypeNames(),
    queryFn: partnersApi.storeTypeNames,
    staleTime: 5 * 60 * 1000,
  });

/**
 * 고정한 매장(132) — 매체 ID, 최근에 고정한 순. 광고주만 받는다.
 * 매장 찾기 목록 · 의뢰서 지정 매장 목록이 이 순서로 맨 위에 둔다.
 */
export const useStorePins = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.storePins(),
    queryFn: partnersApi.storePins,
    enabled: me?.member_category === "advertiser",
  });
};

/** 매장 하나의 고정 상태와 토글 — 누르는 즉시 바꾸고(실패하면 되돌림) 저장이 끝나면 위쪽 알림. */
export function useStorePin(mediaId: string, name?: string) {
  const qc = useQueryClient();
  const { data: ids } = useStorePins();
  const { added, removed, error } = useSonner();
  const pinned = !!ids?.includes(mediaId);
  const mutation = useMutation({
    mutationFn: (next: boolean) =>
      next ? partnersApi.pinStore(mediaId) : partnersApi.unpinStore(mediaId),
    onMutate: async (next) => {
      await qc.cancelQueries({ queryKey: partnersKeys.storePins() });
      const prev = qc.getQueryData<string[]>(partnersKeys.storePins());
      qc.setQueryData<string[]>(partnersKeys.storePins(), (old = []) =>
        next
          ? [mediaId, ...old.filter((id) => id !== mediaId)]
          : old.filter((id) => id !== mediaId),
      );
      return { prev };
    },
    onSuccess: (_data, next) => {
      if (next) added("매장 고정 완료", name);
      else removed("고정 해제 완료", name);
    },
    onError: (_err, next, ctx) => {
      qc.setQueryData(partnersKeys.storePins(), ctx?.prev);
      error(
        next ? "매장을 고정하지 못했습니다" : "고정을 풀지 못했습니다",
        "잠시 후 다시 시도해 주시기 바랍니다.",
      );
    },
    onSettled: () =>
      qc.invalidateQueries({ queryKey: partnersKeys.storePins() }),
  });
  const setPinned = (next: boolean) => mutation.mutate(next);
  return { pinned, setPinned, toggle: () => setPinned(!pinned) };
}

/** 광고주 내 브랜드 — 광고주만 받는다. */
export const useMyBrands = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.brands(),
    queryFn: partnersApi.myBrands,
    enabled: me?.member_category === "advertiser",
  });
};

/** 광고주가 보낸 콜라보 의뢰 — 광고주만 받는다(advStore 가 내 콜라보 상태에 합친다). */
export const useMyCollabRequests = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.collabRequests(),
    queryFn: partnersApi.myCollabRequests,
    enabled: me?.member_category === "advertiser",
  });
};

/** 브랜드 등록(id 없음) · 고치기(id 있음). */
export const useSaveBrand = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id?: string;
      payload: AdvertiserBrandPayload;
    }) =>
      id
        ? partnersApi.updateBrand(id, payload)
        : partnersApi.createBrand(payload),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: partnersKeys.brands() }),
  });
};

export const useDeleteBrand = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => partnersApi.deleteBrand(id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: partnersKeys.brands() }),
  });
};

/** 협약 이력(099) — 지금 문서번호가 바뀌면(다시 협약) 새로 받는다. */
export const useAgreementRecords = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: [
      ...partnersKeys.all,
      "agreementRecords",
      me?.partner_agreement_no ?? null,
    ],
    queryFn: partnersApi.agreementRecords,
    enabled: me?.member_category === "partner",
  });
};

export const useMyPartnersStores = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.mine(),
    queryFn: partnersApi.myStores,
    enabled: me?.member_category === "partner",
  });
};

/** 내 매장 연결 요청(094) — 담당자가 처리하면 바뀌므로 창으로 돌아올 때마다 다시 받는다. */
export const useStoreLinks = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.storeLinks(),
    queryFn: partnersApi.storeLinks,
    enabled: me?.member_category === "partner",
    refetchOnWindowFocus: true,
  });
};

/** 매장 ID 미리 보기 — 다 친 매장 ID(S-XXXX-XXXX)만. 못 찾으면 오류(다시 시도하지 않는다). */
export const useStoreLinkLookup = (code: string | null) =>
  useQuery({
    queryKey: partnersKeys.storeLinkLookup(code ?? ""),
    queryFn: () => partnersApi.lookupStoreLink(code!),
    enabled: Boolean(code),
    retry: false,
    staleTime: 0,
  });

export const useCreateStoreLink = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => partnersApi.createStoreLink(code),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: partnersKeys.storeLinks(),
      });
      void queryClient.invalidateQueries({
        queryKey: [...partnersKeys.all, "storeLinkLookup"],
      });
    },
  });
};

export const useCancelStoreLink = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => partnersApi.cancelStoreLink(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: partnersKeys.storeLinks(),
      });
      void queryClient.invalidateQueries({
        queryKey: [...partnersKeys.all, "storeLinkLookup"],
      });
    },
  });
};

export const usePartnersStores = (params: {
  keyword?: string;
  city?: string;
}) => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.stores(params),
    queryFn: () => partnersApi.stores(params),
    enabled: canUsePartners(me?.member_category),
  });
};

/**
 * 의뢰서 예상 비용의 아직 정하지 않은 매장 등급 하루 금액(원) — 맨 앞 매장 유형의 금액. 광고주만 부르고,
 * 금액을 볼 수 없는 광고주(403)는 기본 금액(collabFee.gradeDayFee)으로 센다.
 */
export const useGradeBaseFees = () => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: [...partnersKeys.all, "gradeBaseFees"] as const,
    queryFn: () => api.get<GradeFees>("/partners/grade-fees").then((r) => r.data),
    enabled: me?.member_category === "advertiser",
    retry: false,
  });
};

// 매장 정보 팝업 — 회원이면 누구나(광고주가 아니면 서버가 간단한 정보만 준다, 2026-11-19 사용자: admix 매체 찾기에서 팝업까진 보게).
export const usePartnersStore = (key: string) => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.store(key),
    queryFn: () => partnersApi.store(key),
    enabled: !!me,
    retry: false,
  });
};

// ── 고른 매장 ─────────────────────────────────────────────────────────
// 한 회원이 매장 여러 곳(069) — 대시보드 · 내 매장 · 콜라보 참여 · 참여 이력이 같은 매장을 본다.
// 고른 매장은 이 브라우저(localStorage)에 남긴다. 없거나 내 매장이 아니면 첫 매장.

const PICKED_KEY = "admix:partner-store";
let picked: string | null | undefined;
const pickedListeners = new Set<() => void>();
const readPicked = () => {
  if (picked === undefined) {
    try {
      picked = localStorage.getItem(PICKED_KEY);
    } catch {
      picked = null;
    }
  }
  return picked;
};
const subscribePicked = (fn: () => void) => {
  pickedListeners.add(fn);
  return () => pickedListeners.delete(fn);
};
const setPicked = (id: string) => {
  picked = id;
  try {
    localStorage.setItem(PICKED_KEY, id);
  } catch {
    // 저장이 막혀 있으면 이 화면에서만.
  }
  pickedListeners.forEach((l) => l());
};

/** 내 매장들과 지금 고른 매장. */
export function useSelectedPartnerStore() {
  const stores = useMyPartnersStores();
  const pickedId = useSyncExternalStore(
    subscribePicked,
    readPicked,
    () => null,
  );
  const list = stores.data ?? [];
  const store = list.find((s) => s.id === pickedId) ?? list[0] ?? null;
  return {
    stores: list,
    store,
    setStore: setPicked,
    isPending: stores.isPending,
    isError: stores.isError,
  };
}

/** 고른 매장이 보는 콜라보(모집 중 + 참여한 콜라보). */
export function useStoreCollabs(storeId: string | null | undefined) {
  return useQuery({
    queryKey: partnersKeys.storeCollabs(storeId ?? ""),
    queryFn: () => partnersApi.storeCollabs(storeId!),
    enabled: Boolean(storeId),
    // admix가 어드민에서 바꾼 것(사진 삭제 · 공개, 방문 안내 등)이 매장 화면에 바로 보이게 — 다시 볼 때마다, 띄워 둔 동안엔 20초마다.
    staleTime: 0,
    refetchInterval: 20_000,
  });
}

/** 모집 중인 콜라보 — 협약 전 · 매장 연결 전 대시보드. */
export function useRecruitingCollabs(enabled = true) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: partnersKeys.recruiting(),
    queryFn: partnersApi.recruiting,
    enabled: enabled && me?.member_category === "partner",
  });
}

/**
 * 콜라보 동작(신청 · 신청 취소 · 확정 · 사진 · 재입고 · 공지 확인) — 응답(이 매장 입장으로 다시 그린 콜라보)을
 * 목록에 바로 바꿔 넣고, 다른 매장 목록 · 모집 목록은 다시 받는다.
 */
export function useCollabActions(storeId: string | null | undefined) {
  const queryClient = useQueryClient();
  const sid = storeId ?? "";
  const put = useCallback(
    (view: PreviewCollab) => {
      queryClient.setQueryData<StoreCollabs>(
        partnersKeys.storeCollabs(sid),
        (old) =>
          old && {
            ...old,
            items: view.title
              ? old.items.some((c) => c.id === view.id)
                ? old.items.map((c) => (c.id === view.id ? view : c))
                : [...old.items, view]
              : old.items,
          },
      );
      return queryClient.invalidateQueries({
        queryKey: partnersKeys.collabs(),
      });
    },
    [queryClient, sid],
  );
  // 같은 매장의 다른 회원이 먼저 처리했으면 서버가 막는다 — 이 매장 목록을 다시 받아 지금 상태 · 누가 했는지를 보인다.
  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: partnersKeys.storeCollabs(sid),
      }),
    [queryClient, sid],
  );
  const apply = useMutation({
    mutationFn: (id: string) => partnersApi.applyCollab(id, sid),
    onSuccess: put,
    onError: refresh,
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => partnersApi.withdrawCollab(id, sid),
    onSuccess: put,
    onError: refresh,
  });
  const pass = useMutation({
    mutationFn: (id: string) => partnersApi.passCollab(id, sid),
    onSuccess: put,
    onError: refresh,
  });
  const unpass = useMutation({
    mutationFn: (id: string) => partnersApi.unpassCollab(id, sid),
    onSuccess: put,
    onError: refresh,
  });
  const decline = useMutation({
    mutationFn: (v: { id: string; reason: string }) =>
      partnersApi.declineCollab(v.id, sid, v.reason),
    onSuccess: put,
    onError: refresh,
  });
  const confirm = useMutation({
    mutationFn: (v: { id: string; confirmer: string; checked: number }) =>
      partnersApi.confirmCollab(v.id, sid, v.confirmer, v.checked),
    onSuccess: put,
    onError: refresh,
  });
  const photo = useMutation({
    mutationFn: (v: { id: string; step: PhotoStep; files: File[] }) =>
      partnersApi.uploadCollabPhoto(v.id, sid, v.step, v.files),
    onSuccess: put,
    onError: refresh,
  });
  const deletePhoto = useMutation({
    mutationFn: (v: { id: string; photoId: string }) =>
      partnersApi.deleteCollabPhoto(v.id, sid, v.photoId),
    onSuccess: put,
    onError: refresh,
  });
  const restock = useMutation({
    mutationFn: (id: string) => partnersApi.restockCollab(id, sid),
    onSuccess: put,
    onError: refresh,
  });
  const readNotice = useMutation({
    mutationFn: (v: { id: string; noticeId: string }) =>
      partnersApi.readCollabNotice(v.id, sid, v.noticeId),
    onMutate: (v) =>
      queryClient.setQueryData<StoreCollabs>(
        partnersKeys.storeCollabs(sid),
        (old) =>
          old && {
            ...old,
            items: old.items.map((c) =>
              c.id === v.id
                ? {
                    ...c,
                    readNoticeIds: [
                      ...new Set([...(c.readNoticeIds ?? []), v.noticeId]),
                    ],
                  }
                : c,
            ),
          },
      ),
    onSettled: refresh,
  });
  return {
    apply,
    withdraw,
    pass,
    unpass,
    decline,
    confirm,
    photo,
    deletePhoto,
    restock,
    readNotice,
  };
}

/** 내 매장 수정 기록. */
export function useStoreRequests(storeId: string | null | undefined) {
  return useQuery({
    queryKey: partnersKeys.requests(storeId ?? ""),
    queryFn: () => partnersApi.storeRequests(storeId!),
    enabled: Boolean(storeId),
  });
}

export function useCreateStoreRequest(storeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: StoreRequestPayload) =>
      partnersApi.createStoreRequest(storeId, payload),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: partnersKeys.requests(storeId),
      }),
  });
}
