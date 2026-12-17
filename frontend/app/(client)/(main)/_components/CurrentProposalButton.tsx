"use client";

import { Button, Popover, Spinner } from "@heroui/react";
import { type RefObject, useRef } from "react";

import { ExternalTrigger } from "@/components/common/ExternalTrigger";
import { OpenFolderIcon, ChevronRightIcon } from "@/components/icons";
import {
  hideProposalCallout,
  setCurrentProposalPanelOpen,
  useCurrentProposal,
  useCurrentProposalPanelOpen,
  useProposalCallout,
} from "@/hooks/proposals";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { cn } from "@/lib/utils";
import { formatTotalWithInquiry, hasAdInquiry } from "@/lib/media";

import {
  CURRENT_PROPOSAL_LABEL,
  CurrentProposalPopover,
} from "./CurrentProposalPanel";

/**
 * 담기 알림 말풍선 — 버튼을 화살표로 가리키며 "OOO 기획안에 담았습니다" + 매체명을 잠깐 보여 준다.
 * 화면을 막지 않고(isNonModal) 포커스도 가져가지 않는다. 누르면 패널을 연다.
 */
function ProposalCallout({
  triggerRef,
  placement,
}: {
  triggerRef: RefObject<HTMLButtonElement | null>;
  placement: "right" | "bottom end";
}) {
  const callout = useProposalCallout();
  return (
    <Popover
      isOpen={!!callout}
      onOpenChange={(next) => {
        if (!next) hideProposalCallout();
      }}
    >
      <ExternalTrigger />
      <Popover.Content
        triggerRef={triggerRef}
        isNonModal
        placement={placement}
        offset={12}
        // 앱 토스트(globals.css .toast-region .toast)와 같은 어두운 모양 — 반투명 검정·흐림·흰 글씨.
        // 화살표도 같은 색으로 칠한다.
        className="max-w-[min(320px,calc(100vw-24px))] rounded-[20px] border-0 bg-scrim/75 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.35)] backdrop-blur-[8px] [&_[data-slot=popover-overlay-arrow]]:fill-scrim/75"
      >
        <Popover.Arrow />
        {callout && (
          <Button
            key={callout.key}
            variant="ghost"
            onPress={() => {
              hideProposalCallout();
              setCurrentProposalPanelOpen(true);
            }}
            className="flex h-auto w-full transform-none items-start justify-start gap-[8px] bg-transparent px-[16px] py-[12px] text-left font-[weight:inherit] leading-[inherit] whitespace-normal outline-none [:where(&)_svg]:m-0 [:where(&)_svg]:self-auto"
          >
            {/* 아이콘은 토스트 성공 색(밝은 초록)과 같다. */}
            <OpenFolderIcon className="mt-[2px] size-[16px] shrink-0 text-[#4ade80]" />
            <span className="flex min-w-0 flex-col gap-[2px]">
              <span className="text-[14px] font-medium break-keep text-white">
                {callout.title}
              </span>
              {callout.detail && (
                <span className="truncate text-[13px] text-white/70">
                  {callout.detail}
                </span>
              )}
            </span>
          </Button>
        )}
      </Popover.Content>
    </Popover>
  );
}

/** 담긴 매체 수 배지. 0개면 숨긴다. corner: 아이콘 오른쪽 위에 걸친다(모바일 헤더·접힌 사이드바). */
function CountBadge({
  count,
  corner = false,
  className,
}: {
  count: number;
  corner?: boolean;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-[5px] text-[10px] leading-none font-bold text-white",
        corner &&
          "absolute -top-[7px] -right-[9px] h-[16px] min-w-[16px] px-[4px] ring-2 ring-white",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * "현재 기획안"(매체를 담으면 들어가는 기획안) 패널을 여는 버튼.
 * - sidebar: PC 사이드바 로그인 정보 위의 요약 카드 — 기획안명·매체 수·총 예상 비용이 보여 열지 않아도
 *   지금 상태를 안다. 사이드바가 접히면 아이콘 + 배지만 남는다.
 * - header: 모바일 헤더 오른쪽 아이콘 버튼.
 * - next: 새 UI 사이드 메뉴의 유리 카드 — 이름표 · 매체 수 · 기획안명 · 총 예상 비용. 접히면 아이콘 + 배지만.
 * 아이콘은 사이드바 "기획안" 메뉴와 겹치지 않게 열린 폴더(OpenFolderIcon).
 */
export function CurrentProposalButton({
  variant,
  collapsed = false,
}: {
  variant: "sidebar" | "header" | "next";
  /** 사이드바가 접혔는지 — 접히면 카드 대신 아이콘 + 배지만 보인다. */
  collapsed?: boolean;
}) {
  const { current, isLoading } = useCurrentProposal();
  const open = useCurrentProposalPanelOpen();
  const isDesktop = useIsDesktop();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const count = current?.media_count ?? 0;
  const ariaLabel = `${CURRENT_PROPOSAL_LABEL}${
    current ? ` ${current.title}` : ""
  }${count > 0 ? ` (매체 ${count}개)` : ""}`;

  if (variant === "header") {
    return (
      <>
        <Button
          ref={buttonRef}
          isIconOnly
          variant="ghost"
          aria-label={ariaLabel}
          aria-expanded={open}
          onPress={() => {
            hideProposalCallout();
            setCurrentProposalPanelOpen(true);
          }}
          className="flex h-full w-[48px] shrink-0 transform-none items-center justify-center bg-transparent text-gray-900 [&_svg]:m-0"
        >
          <span className="relative">
            <OpenFolderIcon className="size-[20px]" />
            <CountBadge count={count} corner />
          </span>
        </Button>
        {!isDesktop && (
          <ProposalCallout triggerRef={buttonRef} placement="bottom end" />
        )}
      </>
    );
  }

  // 열면 말풍선은 닫는다. 열린 채 다시 누르면 닫힌다(바깥 클릭으로 닫힌 직후라 open이 아직 true).
  const toggle = () => {
    hideProposalCallout();
    setCurrentProposalPanelOpen(!open);
  };

  if (variant === "next") {
    return (
      <>
        {collapsed ? (
          // HeroUI Button은 title을 넘기지 않아 감싼 칸에 둔다(contents라 배치는 그대로).
          <span title={CURRENT_PROPOSAL_LABEL} className="contents">
            <Button
              ref={buttonRef}
              isIconOnly
              variant="ghost"
              aria-label={ariaLabel}
              aria-expanded={open}
              onPress={toggle}
              className={cn(
                // 곡률 ! — 새 UI의 .button 곡률(12px)에 덮이지 않게.
                "ui-glass ui-glass-noline ui-glass-hover flex h-[40px] w-full transform-none items-center justify-center rounded-[10px] bg-transparent text-black [&_svg]:m-0",
              )}
            >
              <span className="relative">
                <OpenFolderIcon className="size-[18px]" />
                <CountBadge count={count} corner />
              </span>
            </Button>
          </span>
        ) : (
          <Button
            ref={buttonRef}
            variant="ghost"
            aria-label={ariaLabel}
            aria-expanded={open}
            onPress={toggle}
            className={cn(
              "ui-glass ui-glass-noline ui-glass-hover flex h-auto w-full transform-none justify-start overflow-hidden rounded-[14px] bg-transparent p-[12px] text-left font-[weight:inherit] leading-[inherit] whitespace-normal text-inherit [&_svg]:m-0",
            )}
          >
            {/* 내용 폭을 펼친 폭으로 고정 — 메뉴가 펼쳐지는 동안 좁은 폭에서 글자가 먼저 줄바꿈되지 않게. */}
            <span className="flex w-[148px] shrink-0 animate-[admix-fade-in_300ms_ease-in-out] flex-col gap-[6px] motion-reduce:animate-none">
              <span className="flex items-center gap-[6px] text-[12px] font-medium text-gray-500">
                <OpenFolderIcon className="size-[14px] shrink-0 text-black" />
                {CURRENT_PROPOSAL_LABEL}
                <span
                  className={cn(
                    "ml-auto flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-[7px] text-[11px] font-semibold",
                    count > 0 ? "bg-primary-500 text-white" : "bg-black/[0.06] text-black dark:bg-white/10",
                  )}
                >
                  {isLoading ? "·" : count > 99 ? "99+" : count}
                </span>
              </span>
              {isLoading ? (
                <span
                  role="status"
                  aria-label="불러오는 중"
                  className="flex h-[38px] items-center"
                >
                  <Spinner size="sm" />
                </span>
              ) : current ? (
                <span className="flex flex-col gap-[2px]">
                  <span className="truncate text-[13px] font-semibold text-black">
                    {current.title}
                  </span>
                  <span className="truncate text-[12px] text-gray-500">
                    {formatTotalWithInquiry(
                      current.advertisement_amount != null
                        ? current.advertisement_amount +
                            (current.production_amount ?? 0)
                        : current.total_amount,
                      hasAdInquiry(current.preview_items),
                    )}
                  </span>
                </span>
              ) : (
                <span className="text-[12px] leading-[1.5] break-keep text-gray-500">
                  매체를 담으면 여기에 모입니다
                </span>
              )}
            </span>
          </Button>
        )}
        {isDesktop && (
          <>
            <ProposalCallout triggerRef={buttonRef} placement="right" />
            <CurrentProposalPopover triggerRef={buttonRef} />
          </>
        )}
      </>
    );
  }

  return (
    <>
      {collapsed ? (
        // 접힌 사이드바(안쪽 폭 58px) — 아이콘 가운데가 메뉴 아이콘 열(x=39px)에 온다.
        <span title={CURRENT_PROPOSAL_LABEL} className="contents">
          <Button
            ref={buttonRef}
            isIconOnly
            variant="ghost"
            aria-label={ariaLabel}
            aria-expanded={open}
            onPress={toggle}
            className={cn(
              // 아이콘은 메인 색(보라) — 펼친 카드의 "현재 기획안" 이름표와 같은 색으로, 접혀도 같은 버튼으로 읽히게.
              // (PC 사이드바 전용 — 모바일 상단바는 variant="header"로 따로 그린다.)
              "flex h-[44px] w-full transform-none items-center justify-center rounded-[19px] border bg-surface text-primary transition-colors [&_svg]:m-0",
              open
                ? "border-primary-300 bg-primary-50"
                : "border-gray-200 hover:border-primary-200 hover:bg-primary-50/60",
            )}
          >
            <span className="relative">
              <OpenFolderIcon className="size-[18px]" />
              <CountBadge count={count} corner />
            </span>
          </Button>
        </span>
      ) : (
        // 요약 카드(곡률 16px) — 이름표·기획안명·매체 수·총 예상 비용(광고비 + 제작비). 메뉴 줄과 달리 테두리 있는 카드.
        <Button
          ref={buttonRef}
          variant="ghost"
          aria-label={ariaLabel}
          aria-expanded={open}
          onPress={toggle}
          className={cn(
            "flex h-auto w-full transform-none justify-start overflow-hidden rounded-[16px] border bg-surface p-[12px] text-left font-[weight:inherit] leading-[inherit] whitespace-normal text-inherit shadow-[0_2px_8px_rgba(0,0,0,0.04)] transition-colors [:where(&)_svg]:m-0",
            open
              ? "border-primary-300 bg-primary-50"
              : "border-gray-200 hover:border-primary-200 hover:bg-primary-50/60",
          )}
        >
          {/* 내용은 펼친 폭(안쪽 134px)으로 고정하고 서서히 나타낸다 — 사이드바가 펼쳐지는 동안
              좁은 폭에서 글자가 먼저 줄바꿈돼 틀어져 보이지 않게(넘치는 부분은 카드가 잘라 낸다). */}
          <span className="flex w-[134px] shrink-0 animate-[admix-fade-in_300ms_ease-in-out] flex-col gap-[6px] motion-reduce:animate-none">
            <span className="flex items-center gap-[5px] text-[11px] font-semibold text-primary">
              <OpenFolderIcon className="size-[13px] shrink-0" />
              {CURRENT_PROPOSAL_LABEL}
              <ChevronRightIcon className="ml-auto size-[14px] shrink-0 text-gray-400" />
            </span>
            {isLoading ? (
              // 기획안 목록 불러오는 중 — "매체를 담으면…"이 잠깐 보였다 바뀌지 않게.
              <span
                role="status"
                aria-label="불러오는 중"
                className="flex h-[40px] items-center"
              >
                <Spinner size="sm" />
              </span>
            ) : current ? (
              <>
                <span className="truncate text-[14px] font-bold text-gray-900">
                  {current.title}
                </span>
                <span className="flex items-center justify-between gap-[6px] whitespace-nowrap">
                  <span className="text-[12px] text-gray-500">
                    매체 {count}개
                  </span>
                  <span className="truncate text-[13px] font-bold text-gray-900">
                    {formatTotalWithInquiry(
                      current.advertisement_amount != null
                        ? current.advertisement_amount +
                            (current.production_amount ?? 0)
                        : current.total_amount,
                      hasAdInquiry(current.preview_items),
                    )}
                  </span>
                </span>
              </>
            ) : (
              <span className="text-[12px] leading-[1.5] break-keep text-gray-500">
                매체를 담으면 여기에 모입니다
              </span>
            )}
          </span>
        </Button>
      )}
      {isDesktop && (
        <>
          <ProposalCallout triggerRef={buttonRef} placement="right" />
          {/* PC 패널 — 이 버튼 오른쪽에 붙어 위로 펼쳐진다. */}
          <CurrentProposalPopover triggerRef={buttonRef} />
        </>
      )}
    </>
  );
}
