import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { ApplyCandidates, StoreRecruiting } from "@/lib/collabProxy";
import type { AdminCollabDetail } from "@/lib/partners";

import { adminPartnersKeys } from "../adminPartners/keys";
import { adminCollabKeys } from "./keys";

const enc = encodeURIComponent;

export const proxyKeys = {
  all: [...adminCollabKeys.all, "proxy"] as const,
  candidates: (collabId: string, keyword: string) =>
    [...proxyKeys.all, "candidates", collabId, keyword] as const,
  storeRecruiting: (storeId: string) =>
    [...proxyKeys.all, "store", storeId] as const,
};

export const proxyApi = {
  candidates: (collabId: string, keyword: string) =>
    api
      .get<ApplyCandidates>(
        `/admin/collab/collabs/${enc(collabId)}/apply-candidates`,
        { params: { keyword: keyword || undefined, page_size: 100 } },
      )
      .then((r) => r.data),
  /** 여러 곳을 한 번에 — 한 곳이라도 안 되면 아무것도 넣지 않는다. force: 기간 겹침을 확인했다. */
  apply: (collabId: string, storeIds: string[], force: boolean) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/collabs/${enc(collabId)}/participants`,
        { store_ids: storeIds, force },
      )
      .then((r) => r.data),
  withdraw: (participantId: string) =>
    api
      .post<AdminCollabDetail>(
        `/admin/collab/participants/${enc(participantId)}/withdraw`,
      )
      .then((r) => r.data),
  storeRecruiting: (storeId: string) =>
    api
      .get<StoreRecruiting>(
        `/admin/collab/stores/${enc(storeId)}/recruiting`,
      )
      .then((r) => r.data),
};

/** 대신 신청 창 — 협업 확정 매장과 이 콜라보에 신청할 수 있는지. */
export const useApplyCandidates = (collabId: string, keyword: string) =>
  useQuery({
    queryKey: proxyKeys.candidates(collabId, keyword),
    queryFn: () => proxyApi.candidates(collabId, keyword),
    placeholderData: keepPreviousData,
  });

/** 매장 상세 "모집 중인 콜라보". */
export const useStoreRecruiting = (storeId: string | null) =>
  useQuery({
    queryKey: proxyKeys.storeRecruiting(storeId ?? ""),
    queryFn: () => proxyApi.storeRecruiting(storeId as string),
    enabled: !!storeId,
  });

/** 콜라보 상세 · 목록 · 대신 신청 창 · 매장 상세(콜라보 참여 수)까지 다시. */
function useProxySaved() {
  const queryClient = useQueryClient();
  return (detail: AdminCollabDetail) => {
    queryClient.setQueryData(adminCollabKeys.collab(detail.id), detail);
    void queryClient.invalidateQueries({
      queryKey: [...adminCollabKeys.all, "collabs"],
    });
    void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    void queryClient.invalidateQueries({ queryKey: proxyKeys.all });
    void queryClient.invalidateQueries({ queryKey: adminPartnersKeys.all });
  };
}

export const useProxyApply = () => {
  const onSaved = useProxySaved();
  return useMutation({
    mutationFn: ({
      collabId,
      storeIds,
      force = false,
    }: {
      collabId: string;
      storeIds: string[];
      force?: boolean;
    }) => proxyApi.apply(collabId, storeIds, force),
    onSuccess: onSaved,
  });
};

export const useProxyWithdraw = () => {
  const onSaved = useProxySaved();
  return useMutation({
    mutationFn: (participantId: string) => proxyApi.withdraw(participantId),
    onSuccess: onSaved,
  });
};
