"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { CallFab } from "@/components/common/CallFab";
import {
  NEXT_SHEET_CLASS,
  NEXT_SHEET_GLASS_CLASS,
} from "@/app/(client)/(main)/_components/next/layout";
import { isPartnersIntro, type UiMode } from "@/lib/uiMode";
import { UiModeProvider } from "@/lib/uiModeClient";

import { PartnersContent } from "./partnersPending";
import { PartnersSidebar } from "./PartnersSidebar";
import { PartnersSideNav } from "./PartnersSideNav";
import { PartnersMobileHeader, PartnersMobileTabBar } from "./PartnersMobileNav";

/*
 * --partners-tabbar-space — 모바일 아래 탭 바(PartnersMobileNav, 56px + 아래 8px — admix 홈 탭 바와 같다)가 떠 있을 때만 그 높이.
 * 본문 끝 여백 · 콜라보 상세 아래 고정 줄이 그만큼 올라간다.
 */
const TABBAR_SPACE =
  "max-sm:has-[[data-partners-tabbar]]:[--partners-tabbar-space:calc(64px+env(safe-area-inset-bottom))]";

/** 본문 안쪽 폭 · 여백 — 두 UI가 같다. */
const CONTENT =
  "mx-auto flex min-h-full w-full max-w-[1120px] flex-col px-[16px] py-[20px] max-sm:pb-[calc(16px+var(--partners-tabbar-space,0px))] sm:px-[24px] sm:py-[32px]";

/**
 * 콜라보 틀 — 쿠키(admix-ui)로 지금 UI · 새 UI 틀을 고른다. admix 화면(ClientShell)과 같은 값을 쓴다.
 * 소개 페이지(/partners 첫 화면 · /partners/about)는 새 UI여도 틀만 새 UI — 본문(main)에 data-ui-ignore를 달아 지금 모양 그대로 둔다.
 * overlays — 틀과 상관없는 창들(로그인 · 이어서 가입 · 승인 안내 등). layout이 넘긴다.
 */
export function PartnersShell({
  ui,
  member,
  overlays,
  children,
}: {
  ui: UiMode;
  member: boolean;
  overlays: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const intro = isPartnersIntro(pathname);

  return (
    <UiModeProvider mode={ui}>
      {ui === "next" ? (
        // 새 UI — admix 새 UI와 같은 바탕 · 사이드 메뉴 · 둥근 유리 본문 판.
        <div data-ui-shell="next" className={`partners-ui flex h-dvh w-full ${TABBAR_SPACE}`}>
          <PartnersSideNav member={member} />
          <div className="relative flex min-w-0 flex-1 flex-col">
            <PartnersMobileHeader member={member} />
            <div className={`relative flex min-h-0 flex-1 flex-col ${NEXT_SHEET_CLASS}`}>
              <div aria-hidden className={NEXT_SHEET_GLASS_CLASS} />
              {/* data-partners-content — 판 안 흰 카드의 회색 테두리를 유리 가장자리로 바꾸는 범위(ui-next.css).
                  data-ui-ignore — 소개 페이지는 본문을 지금 UI 색 · 모양 그대로. */}
              <main
                data-partners-content
                data-ui-ignore={intro ? "" : undefined}
                className="relative min-h-0 min-w-0 flex-1 overflow-y-auto"
              >
                <div className={CONTENT}>
                  <PartnersContent>{children}</PartnersContent>
                </div>
              </main>
            </div>
            <PartnersMobileTabBar member={member} />
            <CallFab className="fixed right-[16px] bottom-[max(calc(16px+var(--partners-tabbar-space,0px)),calc(var(--call-fab-above)+12px))] sm:right-[32px] sm:bottom-[max(32px,calc(var(--call-fab-above)+12px))]" />
          </div>
          {overlays}
        </div>
      ) : (
        // 지금 UI — 왼쪽 사이드바 + 오른쪽 본문(본문만 스크롤). 모바일은 위 띠 + 아래 탭 바(사이드바가 함께 그린다).
        // partners-ui — 다크 모드에서 흐린 회색 글자를 조금 밝히는 범위(globals.css).
        <div
          className={`partners-ui flex h-dvh w-full flex-col bg-gray-50 sm:flex-row ${TABBAR_SPACE}`}
        >
          <PartnersSidebar member={member} />
          {/* relative — 화면이 본문 전체에 배경을 깔 수 있게(가입 · 협약 화면의 배경 빛). */}
          <main className="relative min-w-0 flex-1 overflow-y-auto">
            <div className={CONTENT}>
              {/* 메뉴로 다른 화면에 가는 동안은 지금 화면 대신 로딩 화면(partnersPending). */}
              <PartnersContent>{children}</PartnersContent>
            </div>
          </main>
          <CallFab className="fixed right-[16px] bottom-[max(calc(16px+var(--partners-tabbar-space,0px)),calc(var(--call-fab-above)+12px))] sm:right-[24px] sm:bottom-[max(24px,calc(var(--call-fab-above)+12px))]" />
          {overlays}
        </div>
      )}
    </UiModeProvider>
  );
}
