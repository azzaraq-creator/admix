"use client";

import type { ReactNode } from "react";

import { Concealed } from "@/components/common/PartnersAccessMark";
import type { MediaCardRow } from "@/hooks/media";
import { COLLAB_GRADE_TONE, type CollabGrade } from "@/lib/partners";
import { cn } from "@/lib/utils";

import type { MoveTarget } from "./mapTypes";

/*
 * 한 카테고리만 보는 매체 찾기 — 광고주 콜라보 "매장 찾기"(/partners/find)가 매체 찾기 화면(목록 + 지도)을
 * 그대로 쓰면서 콜라보 매장만 보이게 한다. 콜라보 카드의 운영 시간 옆에 등급 · 1일 금액을 단다
 * (금액은 광고주 · 어드민에게만 내려온다, 067).
 * 콜라보 카드의 하트 자리는 매장 고정(StorePinButton) — 고정한 매장은 목록 맨 위에 최근에 고정한 순(pinnedIds).
 */

/** 콜라보 매장 카드 금액 — 등급 · 1일 금액. 있으면 광고주 매장 찾기 카드(하트 자리 = 매장 고정). */
export interface CollabPick {
  grade: CollabGrade | null;
  fee: number | null;
}

/** 매체 찾기를 한 카테고리로 묶는 설정. */
export interface MediaFindOnly {
  /** 고정할 카테고리(대분류) — 목록 · 지도 · 검색 추천이 모두 이 카테고리만. */
  category: string;
  /** 카테고리 탭 자리에 하나만 보이는 탭 이름(예: "콜라보 매장") — storeTypes 가 없을 때만. */
  label: string;
  /**
   * 카테고리 탭 대신 매장 유형 탭(전체 · 카페 · 식당 …, 11-11 사용자: "콜라보 매장" 말고 매장 유형).
   * 고른 유형은 주소 storeType 에 두고 목록 · 지도에 건다(서버 store_type). 숫자는 고른 유형과 무관하게 센다.
   */
  storeTypes?: string[];
  /** 탭 줄 오른쪽 끝(간략히 보기 옆)에 둘 것. */
  toolbar?: ReactNode;
  /** 고정한 매장(매체 ID, 최근에 고정한 순) — 목록에서 조건에 맞는 것 중 이 순서로 맨 위에(서버 pinned). */
  pinnedIds?: string[];
  /** 카드마다 등급 · 1일 금액 — 없으면(매장 찾기 목록에 없는 매장) 운영 시간만. */
  pickOf?: (row: MediaCardRow) => CollabPick | undefined;
  /** 처음 지도 위치(주소에 조회 영역이 없을 때) — 없으면 매체 찾기와 같은 강남역. */
  initialView?: MoveTarget;
  /** 제휴사 회원에 연결된 콜라보 매장만 — 목록 · 지도 · 검색 추천 모두(서버 linked_only). 11-13부터 매장 찾기도 안 쓴다(모든 매장). */
  linkedOnly?: boolean;
}

/** memo 카드 비교 — 등급 · 금액이 같으면 다시 그리지 않는다. */
export const samePick = (a?: CollabPick, b?: CollabPick) =>
  !a === !b && a?.fee === b?.fee && a?.grade === b?.grade;

export const collabFeeText = (fee: number | null) =>
  fee ? `${fee.toLocaleString()}원` : "금액 협의";

export function GradeBox({ grade }: { grade: CollabGrade | null }) {
  if (!grade) return null;
  return (
    <span
      aria-label={`${grade}등급`}
      className={cn(
        "inline-flex size-[18px] shrink-0 items-center justify-center rounded-[6px] text-[11px] leading-none font-bold text-white",
        COLLAB_GRADE_TONE[grade] ?? COLLAB_GRADE_TONE.C,
      )}
    >
      {grade}
    </span>
  );
}

/**
 * 큰 카드 금액 줄 — 왼쪽 "콜라보 금액 / 1일", 오른쪽 등급 · 금액(11-17 사용자: 운영 시간이 금액 칸 옆에서 잘려 → 금액을 아래 한 줄로).
 * 관심 매장 · 매장 찾기 카드(MediaFindCard)가 쓴다. 글씨는 CollabFeeCell 과 같다.
 */
export function CollabFeeRow({
  pick,
  concealed = false,
  className,
}: {
  pick: CollabPick;
  /** 승인 전 광고주 — 금액 대신 흐린 자리(11-17). */
  concealed?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-[8px]", className)}>
      <span className="text-[11px] font-medium text-gray-400 max-sm:text-[10px]">
        콜라보 금액 / 1일
      </span>
      <FeeValue
        pick={pick}
        concealed={concealed}
        textClassName="truncate text-[16px] font-bold whitespace-nowrap max-sm:text-[14px]"
      />
    </div>
  );
}

/**
 * 승인 전 광고주 카드의 흐린 자리 — 진짜 금액 대신 늘 같은 예시를 흐리게(서버도 금액을 내려 주지 않는다, 11-17).
 */
const CONCEALED_PICK: CollabPick = { grade: null, fee: 1_500_000 };

/**
 * 등급 · 금액 — concealed 면 예시 금액 글자만 흐리게(Concealed).
 * 등급 칸(검은 네모)까지 흐리면 검은 얼룩처럼 보여(11-17 사용자: "금액 부분이 이상하게 보이는데") 흐릴 땐 등급 칸을 뺀다.
 */
function FeeValue({
  pick,
  concealed,
  textClassName,
}: {
  pick: CollabPick;
  concealed: boolean;
  textClassName: string;
}) {
  if (concealed)
    return (
      <Concealed strong>
        <span className={cn(textClassName, "text-tone-2d264b")}>
          {collabFeeText(CONCEALED_PICK.fee)}
        </span>
      </Concealed>
    );
  return (
    <span className="flex min-w-0 items-center gap-[5px]">
      <GradeBox grade={pick.grade} />
      <span
        className={cn(
          textClassName,
          pick.fee ? "text-tone-2d264b" : "text-gray-500",
        )}
      >
        {collabFeeText(pick.fee)}
      </span>
    </span>
  );
}

/** 큰 카드 금액 칸 — "콜라보 금액 / 1일" + 등급 · 금액(광고비 칸 PriceCell 과 같은 글씨). */
export function CollabFeeCell({
  pick,
  align = "end",
  concealed = false,
  className,
}: {
  pick: CollabPick;
  align?: "start" | "end";
  /** 승인 전 광고주 — 금액 대신 흐린 자리(11-17). */
  concealed?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-[4px]",
        align === "end" ? "items-end" : "items-start",
        className,
      )}
    >
      <span className="text-[11px] font-medium text-gray-400 max-sm:text-[10px]">
        콜라보 금액 / 1일
      </span>
      <FeeValue
        pick={pick}
        concealed={concealed}
        textClassName="text-[16px] font-bold whitespace-nowrap max-sm:text-[14px]"
      />
    </div>
  );
}

/** 좁은 카드(간략히 보기 · 지도 간단 팝업) 금액 한 줄 — "1일 [S] 150,000원". */
export function CollabFeeLine({
  pick,
  concealed = false,
}: {
  pick: CollabPick;
  /** 승인 전 광고주 — 금액 대신 흐린 자리(11-17). */
  concealed?: boolean;
}) {
  return (
    <p className="flex min-w-0 items-center gap-[6px] whitespace-nowrap">
      <span className="shrink-0 text-[11px] font-medium text-gray-400 max-sm:text-[10px]">
        1일
      </span>
      <FeeValue
        pick={pick}
        concealed={concealed}
        textClassName="truncate text-[14px] font-bold max-sm:text-[13px]"
      />
    </p>
  );
}
