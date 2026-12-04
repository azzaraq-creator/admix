"use client";

import { toast } from "@heroui/react";
import { CircleMinus, CircleX, ImageUp, PackagePlus, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { MaskIcon } from "@/components/common/MaskIcon";
import { TOAST_TIMEOUT } from "@/hooks/useSonner";

/* 제휴사 콜라보 토스트 — 같은 동작엔 같은 아이콘. 토스트 바탕이 반투명 검정이라 아이콘은 밝은 톤. */

const show = (text: string, indicator: ReactNode) =>
  toast(text, { timeout: TOAST_TIMEOUT, indicator });

const ICON = "size-[16px] shrink-0";

export const collabToast = {
  /** 참여 — 초록 체크(성공). */
  joined: (text: string) => toast.success(text, { timeout: TOAST_TIMEOUT }),
  /** 참여 취소 · 미참여 취소 — 되돌림 화살표(노랑). */
  undone: (text: string) =>
    show(text, <RotateCcw className={`${ICON} text-amber-300`} />),
  /** 미참여로 답함 — 회색 빼기 원(답은 했지만 참여하지 않음). */
  passed: (text: string) =>
    show(text, <CircleMinus className={`${ICON} text-gray-300`} />),
  /** 사진 올림 — 사진 올리기 아이콘(초록, 끝난 일). */
  photo: (text: string) =>
    show(text, <ImageUp className={`${ICON} text-green-400`} />),
  /** 올린 사진 지움 — 빨간 휴지통(trash.svg). */
  photoDeleted: (text: string) =>
    show(text, <MaskIcon src="/icons/trash.svg" className={`${ICON} text-red-400`} />),
  /** 재입고 요청 — 상자 더하기(하늘, admix에 보낸 요청). */
  restock: (text: string) =>
    show(text, <PackagePlus className={`${ICON} text-sky-300`} />),
  /** 최종 확정 요청 거절 — 빨간 X(거절하기 버튼과 같은 빨강 계열). */
  declined: (text: string) =>
    show(text, <CircleX className={`${ICON} text-red-400`} />),
};
