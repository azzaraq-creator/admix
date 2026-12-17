"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useSonner } from "@/hooks/useSonner";

import { useMe } from "../auth";
import { favoritesApi } from "./apis";
import { favoritesKeys } from "./keys";
import { useFavoriteIds } from "./queries";

/**
 * 매체 한 개의 하트 상태와 토글 — 매체 찾기 카드·지도 팝업·매체 정보 팝업·관심 매체 페이지가 같이 쓴다.
 * - 비회원: 누르면 위쪽 알림(빨간 X)으로 로그인 후 담을 수 있다고 알린다(관심 매체는 회원 전용).
 * - 회원: 누르는 즉시 하트를 바꾸고(낙관적 갱신) 서버에 저장한다. 실패하면 되돌리고 알린다.
 * - notifyName을 주면 저장이 끝난 뒤 위쪽 알림(Toast)으로 담았다/뺐다를 알린다(매체 찾기 목록).
 * - label 은 알림 속 이름 — 기본 "관심 매체", 광고주 콜라보 매장 찾기는 "관심 매장"(같은 관심 목록에 담긴다).
 */
export function useFavorite(
  mediaId: string,
  {
    notifyName,
    label = "관심 매체",
  }: { notifyName?: string; label?: string } = {},
) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: ids } = useFavoriteIds();
  const { added, removed, blocked, error } = useSonner();
  const liked = !!ids?.includes(mediaId);

  const mutation = useMutation({
    mutationFn: (next: boolean) =>
      next ? favoritesApi.add(mediaId) : favoritesApi.remove(mediaId),
    onMutate: async (next) => {
      await qc.cancelQueries({ queryKey: favoritesKeys.ids() });
      const prev = qc.getQueryData<string[]>(favoritesKeys.ids());
      qc.setQueryData<string[]>(favoritesKeys.ids(), (old = []) =>
        next
          ? [mediaId, ...old.filter((id) => id !== mediaId)]
          : old.filter((id) => id !== mediaId),
      );
      return { prev };
    },
    onSuccess: (_data, next) => {
      if (notifyName == null) return;
      // 담으면 초록 동그라미 "+", 빼면 빨간 동그라미 "-".
      if (next) added(`${label}에 담기 완료`, notifyName);
      else removed(`${label}에서 빼기 완료`, notifyName);
    },
    onError: (_err, next, ctx) => {
      qc.setQueryData(favoritesKeys.ids(), ctx?.prev);
      error(
        next ? `${label}에 담지 못했습니다` : `${label}에서 빼지 못했습니다`,
        "잠시 후 다시 시도해 주시기 바랍니다.",
      );
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: favoritesKeys.all });
    },
  });

  const setLiked = (next: boolean) => {
    if (!me) {
      blocked(`로그인 후 ${label}에 담기 가능`);
      return;
    }
    mutation.mutate(next);
  };

  return { liked, setLiked, toggle: () => setLiked(!liked) };
}
