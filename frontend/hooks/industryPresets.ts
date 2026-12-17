"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { BaseItem } from "@/lib/advertiserPreview";

/** 의뢰서 "업종별 추천" 한 칸 — 누르면 items(기본안)를 골라 준다. 업종은 의뢰서에 저장하지 않는다. */
export interface IndustryPreset {
  id: string;
  label: string;
  items: BaseItem[];
}

export type IndustryPresetDraft = Omit<IndustryPreset, "id"> & { id: string | null };

const industryPresetsKey = ["industryPresets"] as const;

/** 광고주 · 관리자 의뢰서 작성 화면이 같이 쓴다(로그인 없이도 받는다). 관리자가 콜라보 의뢰 메뉴에서 고친다. */
export const useIndustryPresets = () =>
  useQuery({
    queryKey: industryPresetsKey,
    queryFn: () => api.get<IndustryPreset[]>("/partners/industry-presets").then((r) => r.data),
    staleTime: 5 * 60 * 1000,
  });

/** 관리자 — 목록 전체를 순서대로 저장한다(새 업종은 id 없이). */
export const useSaveIndustryPresets = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (presets: IndustryPresetDraft[]) =>
      api.put<IndustryPreset[]>("/admin/collab/industry-presets", { presets }).then((r) => r.data),
    onSuccess: (data) => queryClient.setQueryData(industryPresetsKey, data),
  });
};
