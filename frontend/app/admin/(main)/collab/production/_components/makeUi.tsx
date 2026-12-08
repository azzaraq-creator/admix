import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { DayText, dayDiff } from "../../_components/collabUi";
import { MAKE_STATE_LABEL, type MakeState } from "./makeState";

/*
 * admix 제작 화면 공통 조각 — 목록 카드 · 제작 과정 상세가 같은 모양을 쓴다.
 */

const FILLED: Record<MakeState, number> = { todo: 1, making: 2, done: 3 };

/** 항목 단계 막대 — 시작 전 ■□□ · 제작 중 ■■□ · 제작 완료 ■■■, 옆에 단계 이름. */
export function MakeSteps({ state, className }: { state: MakeState; className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center gap-[8px]", className)}>
      <span aria-hidden className="flex gap-[3px]">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={cn(
              "h-[6px] w-[14px] rounded-full",
              i < FILLED[state] ? (state === "todo" ? "bg-gray-400" : "bg-primary-500") : "bg-gray-200",
            )}
          />
        ))}
      </span>
      <span
        className={cn(
          "w-[52px] text-[13px] font-medium",
          state === "todo" ? "text-tone-4a5565" : "text-black",
        )}
      >
        {MAKE_STATE_LABEL[state]}
      </span>
    </span>
  );
}

/** 설치까지 남은 날 — 크게. 지났으면 "n일 지남". */
export const installLabel = (n: number) => (n === 0 ? "오늘" : n > 0 ? `D-${n}` : `${-n}일 지남`);

/** 카드 왼쪽 날짜 칸 — 위에 크게(설치까지 남은 날 · 완료 날짜), 아래 작게 무슨 날인지. */
export function DateBlock({
  big,
  small,
  compact = false,
}: {
  big: ReactNode;
  small: ReactNode;
  compact?: boolean;
}) {
  return (
    <span className={cn("flex shrink-0 flex-col gap-[2px]", compact ? "w-[76px]" : "w-[88px]")}>
      <span className={cn("font-bold leading-[1.2] text-black", compact ? "text-[16px]" : "text-[22px]")}>
        {big}
      </span>
      <span className="text-[12px] font-medium text-tone-4a5565">{small}</span>
    </span>
  );
}

/** 설치까지 — 크게 D-n(지났으면 n일 지남), 작게 설치 날짜. */
export function InstallDateBlock({
  installDate,
  today,
  compact,
}: {
  installDate: string;
  today: string;
  compact?: boolean;
}) {
  return (
    <DateBlock
      compact={compact}
      big={installLabel(dayDiff(today, installDate))}
      small={
        <>
          <DayText d={installDate} /> 설치
        </>
      }
    />
  );
}

/** 항목 한 줄 — 이름(진행 항목 이름) | 단계 막대 · 사진 수. 입금 전이면 단계 대신 비워 둔다. */
export function MakeRow({
  label,
  kind,
  state,
  photos,
}: {
  label: string;
  kind: string | null;
  state: MakeState | null;
  photos: number;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] py-[8px]">
      <span className="flex min-w-0 flex-1 items-baseline gap-[8px]">
        <span className="text-[14px] font-semibold break-keep text-black">{label}</span>
        {kind && <span className="shrink-0 text-[12px] text-tone-4a5565">{kind}</span>}
      </span>
      {photos > 0 && <span className="shrink-0 text-[12px] text-tone-4a5565">사진 {photos}장</span>}
      {state && <MakeSteps state={state} />}
    </li>
  );
}
