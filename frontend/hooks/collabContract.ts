"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { partnersKeys } from "@/hooks/partners";
import { api } from "@/lib/api";
import type {
  AdminCollabContracts,
  AdminCollabDeals,
  AdminCollabProduction,
  AdminProductionCollab,
  AdvertiserContract,
  CollabDeal,
  ProductionAction,
  ProductionCost,
  ProductionPhotoStep,
  PublicStoreContract,
  StoreContractRow,
} from "@/lib/collabContract";

/* 콜라보 계약서(110) — 광고주 · 제휴사 매장 · 서명 링크 · 어드민. 서버 routers/collab_contracts.py. */

const enc = encodeURIComponent;

export const contractApi = {
  deals: () => api.get<CollabDeal[]>("/partners/me/collab-deals").then((r) => r.data),
  decide: (requestId: string) =>
    api.post<CollabDeal>(`/partners/me/collab-requests/${enc(requestId)}/decide`).then((r) => r.data),
  cancel: (requestId: string) =>
    api.post<CollabDeal>(`/partners/me/collab-requests/${enc(requestId)}/collab-cancel`).then((r) => r.data),
  mine: (requestId: string) =>
    api.get<AdvertiserContract>(`/partners/me/collab-requests/${enc(requestId)}/contract`).then((r) => r.data),
  proceed: (requestId: string) =>
    api
      .post<AdvertiserContract>(`/partners/me/collab-requests/${enc(requestId)}/contract/proceed`)
      .then((r) => r.data),
  upload: (requestId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<AdvertiserContract>(`/partners/me/collab-requests/${enc(requestId)}/contract/file`, form)
      .then((r) => r.data);
  },
  direct: (requestId: string) =>
    api
      .post<AdvertiserContract>(`/partners/me/collab-requests/${enc(requestId)}/contract/direct`)
      .then((r) => r.data),
  mineFile: (requestId: string) =>
    api
      .get<Blob>(`/partners/me/collab-requests/${enc(requestId)}/contract/file`, { responseType: "blob" })
      .then((r) => r.data),
  store: (collabId: string, storeId: string) =>
    api
      .get<{ contract: StoreContractRow | null }>(`/partners/me/collabs/${enc(collabId)}/contract`, {
        params: { store_id: storeId },
      })
      .then((r) => r.data.contract),
  publicGet: (token: string) => api.get<PublicStoreContract>(`/partners/contracts/${enc(token)}`).then((r) => r.data),
  sign: (token: string, body: { signer_name: string; signature: string }) =>
    api.post<PublicStoreContract>(`/partners/contracts/${enc(token)}/sign`, body).then((r) => r.data),
  admin: (collabId: string) =>
    api.get<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/contracts`).then((r) => r.data),
  adminUpload: (collabId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/contracts/brand/file`, form)
      .then((r) => r.data);
  },
  /** 확인한 때(at, ISO)를 주면 그 때로 — 이미 확인했으면 때만 고친다. */
  adminConfirm: (collabId: string, at?: string) =>
    api
      .post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/contracts/brand/confirm`, { at: at ?? null })
      .then((r) => r.data),
  adminReopen: (collabId: string) =>
    api
      .post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/contracts/brand/reopen`)
      .then((r) => r.data),
  adminBrandFile: (collabId: string) =>
    api
      .get<Blob>(`/admin/collab/collabs/${enc(collabId)}/contracts/brand/file`, { responseType: "blob" })
      .then((r) => r.data),
  adminDeals: () => api.get<AdminCollabDeals>("/admin/collab/deals").then((r) => r.data),
  adminProceed: (collabId: string) =>
    api
      .post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/contracts/proceed`)
      .then((r) => r.data),
  adminNotice: (
    collabId: string,
    body: {
      due_date: string;
      amount: number;
      production_costs?: ProductionCost[];
      store_costs?: { store_id: string; amount: number }[];
    },
  ) =>
    api.post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/payment`, body).then((r) => r.data),
  /** 입금이 실제로 들어온 때(at, ISO)를 주면 그 때로 — 이미 확인했으면 때만 고친다. */
  adminPaid: (collabId: string, paid: boolean, at?: string) =>
    api
      .post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/payment/paid`, { paid, at: at ?? null })
      .then((r) => r.data),
  /** 입금 기한만 고치기 — 계약서를 보낸 뒤 · 입금 확인 전. */
  adminPaymentDue: (collabId: string, dueDate: string) =>
    api
      .post<AdminCollabContracts>(`/admin/collab/collabs/${enc(collabId)}/payment/due`, { due_date: dueDate })
      .then((r) => r.data),
  adminProduction: (collabId: string) =>
    api.get<AdminCollabProduction>(`/admin/collab/collabs/${enc(collabId)}/production`).then((r) => r.data),
  adminProductionList: () =>
    api.get<{ items: AdminProductionCollab[] }>("/admin/collab/production").then((r) => r.data.items),
  adminProductionAct: (
    collabId: string,
    body: { label: string; action: ProductionAction; note?: string; at?: string },
  ) =>
    api
      .post<AdminCollabProduction>(`/admin/collab/collabs/${enc(collabId)}/production/item`, body)
      .then((r) => r.data),
  adminProductionUpload: (collabId: string, label: string, step: ProductionPhotoStep, file: File) => {
    const form = new FormData();
    form.append("label", label);
    form.append("step", step);
    form.append("file", file);
    return api
      .post<AdminCollabProduction>(`/admin/collab/collabs/${enc(collabId)}/production/photos`, form)
      .then((r) => r.data);
  },
  adminProductionDeletePhoto: (photoId: string) =>
    api.delete<AdminCollabProduction>(`/admin/collab/production-photos/${enc(photoId)}`).then((r) => r.data),
  adminStore: (contractId: string) =>
    api
      .get<PublicStoreContract & { id: string; token: string | null }>(`/admin/collab/contracts/${enc(contractId)}`)
      .then((r) => r.data),
};

export const contractKeys = {
  deals: () => ["collab-contract", "deals"] as const,
  adminDeals: () => ["collab-contract", "admin-deals"] as const,
  mine: (requestId: string) => ["collab-contract", "mine", requestId] as const,
  store: (collabId: string, storeId: string) => ["collab-contract", "store", collabId, storeId] as const,
  public: (token: string) => ["collab-contract", "public", token] as const,
  admin: (collabId: string) => ["collab-contract", "admin", collabId] as const,
  adminProduction: (collabId: string) => ["collab-contract", "admin-production", collabId] as const,
  adminProductionList: () => ["collab-contract", "admin-production-list"] as const,
  adminStore: (contractId: string) => ["collab-contract", "admin-store", contractId] as const,
};

/** 광고주 — 내 콜라보 계약서(서버 의뢰만). */
export function useMyContract(requestId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: contractKeys.mine(requestId ?? ""),
    queryFn: () => contractApi.mine(requestId!),
    enabled: Boolean(requestId) && enabled,
  });
}

/** 광고주 — 모집을 시작한 내 콜라보 거래 전부(대시보드 · 내 콜라보 · 상세가 이 탭 상태에 합친다). */
export function useMyDeals(enabled = true) {
  return useQuery({ queryKey: contractKeys.deals(), queryFn: contractApi.deals, enabled });
}

/** 광고주 거래 동작(진행 확정 · 스캔본 · 직접 전달 · 이대로 진행 · 콜라보 취소) — 받은 값으로 캐시를 바로 고친다. */
export function useMyContractActions(requestId: string | undefined) {
  const qc = useQueryClient();
  const put = (data: AdvertiserContract) => {
    qc.setQueryData(contractKeys.mine(requestId ?? ""), data);
    qc.setQueryData<CollabDeal[]>(contractKeys.deals(), (old) =>
      old ? [data, ...old.filter((d) => d.collabId !== data.collabId)] : old,
    );
  };
  return {
    proceed: useMutation({ mutationFn: () => contractApi.proceed(requestId!), onSuccess: put }),
    upload: useMutation({ mutationFn: (file: File) => contractApi.upload(requestId!, file), onSuccess: put }),
    direct: useMutation({ mutationFn: () => contractApi.direct(requestId!), onSuccess: put }),
    decide: useMutation({ mutationFn: () => contractApi.decide(requestId!), onSuccess: put }),
    cancel: useMutation({ mutationFn: () => contractApi.cancel(requestId!), onSuccess: put }),
  };
}

/** 제휴사 매장 — 이 매장의 매장 계약서(확정 매장만, 없으면 null). */
export function useStoreContract(collabId: string, storeId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: contractKeys.store(collabId, storeId ?? ""),
    queryFn: () => contractApi.store(collabId, storeId!),
    enabled: Boolean(storeId) && enabled,
  });
}

/** 서명 링크 — 로그인한 그 매장 연결 회원만(서버가 403). 회원이 바뀌면 다시 받는다. */
export function usePublicContract(token: string, userId: string | undefined) {
  return useQuery({
    queryKey: [...contractKeys.public(token), userId ?? ""],
    queryFn: () => contractApi.publicGet(token),
    enabled: Boolean(userId),
    retry: false,
  });
}

export function useSignContract(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { signer_name: string; signature: string }) => contractApi.sign(token, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: contractKeys.public(token) });
      // 매장 콜라보 목록(계약서 상태 · 알림 "매장 계약서에 서명해 주세요")도 새로.
      void qc.invalidateQueries({ queryKey: partnersKeys.storeCollabs("").slice(0, -1) });
    },
  });
}

export function useAdminContracts(collabId: string) {
  return useQuery({ queryKey: contractKeys.admin(collabId), queryFn: () => contractApi.admin(collabId) });
}

/** 어드민 "계약 · 입금" 목록 · 대시보드 할 일 수 · 메뉴 숫자(refetchInterval). */
export function useAdminDeals(enabled = true, refetchInterval?: number) {
  return useQuery({
    queryKey: contractKeys.adminDeals(),
    queryFn: contractApi.adminDeals,
    enabled,
    refetchInterval,
  });
}

export function useAdminContractActions(collabId: string) {
  const qc = useQueryClient();
  const put = (data: AdminCollabContracts) => {
    qc.setQueryData(contractKeys.admin(collabId), data);
    void qc.invalidateQueries({ queryKey: contractKeys.adminDeals() });
    // 입금 확인 · 되돌리기로 admix 제작 탭의 잠금 · 제작 메뉴 상태가 바뀐다.
    void qc.invalidateQueries({ queryKey: contractKeys.adminProduction(collabId) });
    void qc.invalidateQueries({ queryKey: contractKeys.adminProductionList() });
  };
  return {
    upload: useMutation({ mutationFn: (file: File) => contractApi.adminUpload(collabId, file), onSuccess: put }),
    confirm: useMutation({ mutationFn: (at?: string) => contractApi.adminConfirm(collabId, at), onSuccess: put }),
    reopen: useMutation({ mutationFn: () => contractApi.adminReopen(collabId), onSuccess: put }),
    proceed: useMutation({ mutationFn: () => contractApi.adminProceed(collabId), onSuccess: put }),
    notice: useMutation({
      mutationFn: (body: {
        due_date: string;
        amount: number;
        production_costs?: ProductionCost[];
        store_costs?: { store_id: string; amount: number }[];
      }) => contractApi.adminNotice(collabId, body),
      onSuccess: put,
    }),
    paid: useMutation({
      mutationFn: (v: { paid: boolean; at?: string }) => contractApi.adminPaid(collabId, v.paid, v.at),
      onSuccess: put,
    }),
    paymentDue: useMutation({
      mutationFn: (dueDate: string) => contractApi.adminPaymentDue(collabId, dueDate),
      onSuccess: put,
    }),
  };
}

/** 어드민 admix 제작 탭 — 항목마다 시작 기록 · 시안 · 과정 · 완료 사진. */
export function useAdminProduction(collabId: string) {
  return useQuery({
    queryKey: contractKeys.adminProduction(collabId),
    queryFn: () => contractApi.adminProduction(collabId),
  });
}

/** 어드민 "admix 제작" 메뉴 — 콜라보마다 한 줄(그 안에 admix 제작 항목), 설치일 순. 사이드 메뉴 숫자도 이 목록. */
export function useAdminProductionList(enabled = true, refetchInterval?: number) {
  return useQuery({
    queryKey: contractKeys.adminProductionList(),
    queryFn: contractApi.adminProductionList,
    enabled,
    refetchInterval,
  });
}

/** 제작 항목 동작 · 사진 — 받은 값으로 탭을 바로 고치고, 전체 제작 시작 · 완료가 바뀌니 거래 · 제작 메뉴도 다시 읽는다. */
export function useAdminProductionActions(collabId: string) {
  const qc = useQueryClient();
  const put = (data: AdminCollabProduction) => {
    qc.setQueryData(contractKeys.adminProduction(collabId), data);
    void qc.invalidateQueries({ queryKey: contractKeys.admin(collabId) });
    void qc.invalidateQueries({ queryKey: contractKeys.adminDeals() });
    void qc.invalidateQueries({ queryKey: contractKeys.adminProductionList() });
  };
  return {
    act: useMutation({
      mutationFn: (body: { label: string; action: ProductionAction; note?: string; at?: string }) =>
        contractApi.adminProductionAct(collabId, body),
      onSuccess: put,
    }),
    upload: useMutation({
      mutationFn: (v: { label: string; step: ProductionPhotoStep; file: File }) =>
        contractApi.adminProductionUpload(collabId, v.label, v.step, v.file),
      onSuccess: put,
    }),
    remove: useMutation({
      mutationFn: (photoId: string) => contractApi.adminProductionDeletePhoto(photoId),
      onSuccess: put,
    }),
  };
}

export function useAdminStoreContract(contractId: string | null) {
  return useQuery({
    queryKey: contractKeys.adminStore(contractId ?? ""),
    queryFn: () => contractApi.adminStore(contractId!),
    enabled: Boolean(contractId),
  });
}
