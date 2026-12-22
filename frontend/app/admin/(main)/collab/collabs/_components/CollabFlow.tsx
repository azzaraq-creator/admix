"use client";

import { Button, Chip } from "@heroui/react";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { AdminPanelFlat } from "@/components/admin/AdminPanel";
import { MaskIcon } from "@/components/common/MaskIcon";
import { cn } from "@/lib/utils";

/** 단계 상태 — 끝남 · 지금 · 아직. */
export type FlowState = "done" | "now" | "future";

/** 끝났으면 초록 체크 상자, 아니면 회색 점선 빈 상자. */
export function DoneMark({ done, className }: { done: boolean; className?: string }) {
  return (
    <MaskIcon
      src={done ? "/icons/square-check.svg" : "/icons/square-dashed.svg"}
      className={cn("size-[22px]", done ? "text-emerald-500 dark:text-emerald-400" : "text-gray-300", className)}
    />
  );
}

/**
 * 단계 카드 머리 — 체크 상자 · 이름 · (지금이면 "현재") · 할 일 수 · 요약 · 화살표.
 * 스크롤하면 화면 위에 붙어 지금 보는 내용이 어느 단계인지 보인다(휴대폰은 위 메뉴 줄 56px 아래).
 * 펼쳤을 땐 아래 선 한 줄 — 붙은 동안에도 내용과 갈린다.
 */
function FoldHead({
  mark,
  now,
  title,
  titleClass,
  summary,
  todo,
  open,
  onToggle,
}: {
  mark?: ReactNode;
  now?: boolean;
  title: string;
  titleClass?: string;
  summary?: ReactNode;
  todo?: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className={cn(
        "sticky top-[56px] z-20 rounded-[20px] bg-surface lg:top-0 print:hidden",
        open && "rounded-b-none shadow-[0_1px_0_0_var(--color-gray-100)]",
      )}
    >
      <Button
        variant="ghost"
        aria-expanded={open}
        onPress={onToggle}
        className={cn(
          "group h-auto w-full min-w-0 justify-start gap-[12px] rounded-[inherit] bg-transparent px-[20px] py-[18px] text-left md:px-[24px]",
          "data-[hovered=true]:bg-transparent data-[pressed=true]:scale-100 data-[pressed=true]:bg-transparent",
        )}
      >
        {mark}
        <span className="flex min-w-0 flex-1 flex-col gap-[2px] sm:flex-row sm:items-center sm:gap-[12px]">
          <span className="flex shrink-0 items-center gap-[8px]">
            <span className={cn("text-[18px] leading-[28px] font-bold", titleClass)}>{title}</span>
            {now && (
              <Chip size="sm" variant="soft" color="accent">
                현재
              </Chip>
            )}
            {!!todo && (
              <Chip
                size="sm"
                aria-label={`admix 할 일 ${todo}건`}
                className="h-[18px] min-w-[18px] justify-center rounded-full bg-primary-400 px-[5px] text-[11px] leading-none font-bold text-white"
              >
                {todo}
              </Chip>
            )}
          </span>
          {summary != null && (
            <span className="min-w-0 truncate text-sm font-medium text-disabled">{summary}</span>
          )}
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-[20px] shrink-0 text-gray-400 transition-[transform,color] group-data-[hovered=true]:text-black",
            open && "rotate-180",
          )}
        />
      </Button>
    </div>
  );
}

/** 펼친 내용 — 카드 안이라 안의 묶음(AdminPanel)은 카드 대신 위 선으로 나뉜다. */
function FoldBody({ children }: { children: ReactNode }) {
  return (
    <AdminPanelFlat.Provider value>
      <div className="flex min-w-0 flex-col px-[20px] md:px-[24px] print:p-0">{children}</div>
    </AdminPanelFlat.Provider>
  );
}

/**
 * 콜라보 상세 한 단계 — 흰 카드 하나(머리 + 펼친 내용). 끝난 단계는 초록 체크 상자, 아니면 회색 점선 상자.
 * 지금 단계는 검정 제목 + "현재", 아직 오지 않은 단계는 옅게. 인쇄(결과 보고서 PDF)에는 printBody 단계의 내용만 남는다.
 */
export function FlowStage({
  id,
  state,
  title,
  summary,
  todo,
  open,
  onToggle,
  printBody = false,
  children,
}: {
  id: string;
  state: FlowState;
  title: string;
  summary?: ReactNode;
  todo?: number;
  open: boolean;
  onToggle: () => void;
  /** 인쇄 때 이 단계 내용은 남긴다(결과 보고서). */
  printBody?: boolean;
  children: ReactNode;
}) {
  return (
    <li
      id={id}
      className={cn(
        "min-w-0 scroll-mt-[56px] rounded-[20px] bg-surface shadow-surface lg:scroll-mt-0",
        "print:rounded-none print:bg-transparent print:shadow-none",
        !printBody && "print:hidden",
      )}
    >
      <FoldHead
        mark={<DoneMark done={state === "done"} />}
        now={state === "now"}
        title={title}
        titleClass={
          state === "now" ? "text-black" : state === "done" ? "text-tone-4a5565" : "text-disabled"
        }
        summary={summary}
        todo={todo}
        open={open}
        onToggle={onToggle}
      />
      {open && <FoldBody>{children}</FoldBody>}
    </li>
  );
}

/** 단계 밖 참고 묶음(콜라보 정보 · 광고주 기록) — 체크 상자 없이 같은 카드로 접고 편다. */
export function FlowFold({
  id,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="min-w-0 scroll-mt-[56px] rounded-[20px] bg-surface shadow-surface lg:scroll-mt-0 print:hidden"
    >
      <FoldHead
        title={title}
        titleClass="text-tone-4a5565"
        summary={summary}
        open={open}
        onToggle={onToggle}
      />
      {open && <FoldBody>{children}</FoldBody>}
    </section>
  );
}

/** 카드 안 묶음이 아닌 내용(의뢰서 문서 등)을 같은 선 · 여백으로 감싼다. */
export function FlowBlock({ children }: { children: ReactNode }) {
  return <div className="min-w-0 border-t border-gray-100 py-[24px]">{children}</div>;
}
