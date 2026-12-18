"use client";

import { Button } from "@heroui/react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { MaskIcon } from "@/components/common/MaskIcon";
import { openPageTour, useHasPageTour } from "@/components/common/PageTour";
import { useOpenPartners } from "@/components/common/PartnersAccessNotice";
import {
  GuideIcon,
  LogoFullDark,
  MixieIcon,
} from "@/components/icons";
import { useHasUserToken, useMe } from "@/hooks/auth";
import { cn } from "@/lib/utils";

import { CurrentProposalButton } from "../CurrentProposalButton";
import { useMenuLink } from "../menuNav";
import { MENU_ITEMS } from "../Sidebar";
import { useLnbCollapsed } from "../useLnb";
import { useMixieChat } from "../useMixieChat";
import {
  NEXT_NAV,
  NEXT_ROW,
  NEXT_ROW_ACTIVE,
  NEXT_ROW_IDLE,
  NEXT_SUB_ROW,
  NextGroupDivider,
  nextFade,
  nextIconTone,
  nextNavWidth,
} from "./navStyles";
import { NextAccount, NextCollapseToggle } from "./NavParts";

/**
 * 메뉴 줄 HeroUI Button — 줄 클래스 앞에 둬서 버튼 기본 모양(가운데 정렬 · 바탕 · 누를 때 줄어듦 · 아이콘 여백)을 끈다.
 * 곡률은 줄(Link)과 같은 10px을 클래스로 정한다 — ui-next.css는 곡률 클래스가 있는 버튼을 덮지 않는다(ROW_BUTTON_RADIUS).
 * HeroUI Button은 title을 넘기지 않아, 접힌 메뉴 이름(title)은 감싼 칸(contents)에 둔다.
 */
const ROW_BUTTON = "transform-none justify-start bg-transparent [&_svg]:m-0";
const ROW_BUTTON_RADIUS = "rounded-[10px]";

/**
 * 새 UI의 사이드 메뉴(PC) — 흰 판 없이 바탕 위에 그대로 놓인다. 본문은 오른쪽 둥근 판.
 * 위: 로고(+ 접기) · AI 믹시(유리 판, 열리면 로고 색) · 메뉴 · 콜라보. 아래: 가이드(있는 화면만) · 현재 기획안 카드 · 계정 카드.
 * 화면 모드 · UI 바꾸기는 계정 카드 메뉴 안(NavParts).
 * 접힘(68px) 여부는 지금 UI 사이드바와 같은 값(useLnb · 쿠키)을 쓴다. 모바일은 지금처럼 MobileTopNav · MobileTabBar.
 * member — 로그인 쿠키가 있는지(서버가 넘긴다). 회원 정보를 받는 동안 로그인 줄이 잠깐 보이지 않게.
 */
export function SideNav({ member = false }: { member?: boolean }) {
  const collapsed = useLnbCollapsed();
  const { panelOpen, setPanelOpen, panelPreview } = useMixieChat();
  const mixieActive = panelOpen || panelPreview === "shown";
  const hasTour = useHasPageTour();
  const menuLink = useMenuLink();
  const openPartners = useOpenPartners();

  const { data: me, isError: meError } = useMe();
  const hasToken = useHasUserToken(member);
  const meLoading = hasToken && !me && !meError;

  return (
    <nav
      aria-label="사이드바"
      className={cn(NEXT_NAV, nextNavWidth(collapsed))}
    >
      <div className="flex flex-col">
        {/* 로고 심볼(약 22px) 가운데를 아이콘 열에 → 왼쪽 여백 11px. 접히면 심볼만 남기고 글자를 잘라 낸다. */}
        <div className="relative flex items-center">
          <Link href="/" aria-label="홈" className="flex h-[28px] items-center pl-[11px]">
            <span
              className={cn(
                // flex — 로고(inline-flex)가 글자 줄 기준선에 얹혀 위로 뜨지 않고 접기 단추와 가운데가 맞게.
                "flex overflow-hidden transition-[width] duration-300 ease-in-out",
                collapsed ? "w-[22px]" : "w-[77px]",
              )}
            >
              <LogoFullDark className="h-[22px]" />
            </span>
          </Link>
          <NextCollapseToggle collapsed={collapsed} />
        </div>

        {/* AI 믹시 — 페이지가 아니라 패널을 여닫는다. 바깥 클릭 닫기에서 빼고(data-mixie-toggle), 가이드가 밝힌다.
            평소엔 옅은 로고 색 판(고른 메뉴 줄의 흰 판과 구분), 열리면 진한 로고 색 그라데이션으로 채운다. */}
        <span title={collapsed ? "AI 믹시" : undefined} className="contents">
          <Button
            variant="ghost"
            data-mixie-toggle
            data-tour="mixie-panel"
            aria-expanded={panelOpen}
            aria-label="AI 믹시"
            onPress={() => setPanelOpen(!panelOpen)}
            className={cn(
              ROW_BUTTON,
              NEXT_ROW,
              "relative isolate mt-[22px] h-[40px] font-semibold",
              "bg-[linear-gradient(90deg,rgba(109,139,255,0.14),rgba(185,91,236,0.14),rgba(244,114,208,0.14))] hover:bg-[linear-gradient(90deg,rgba(109,139,255,0.22),rgba(185,91,236,0.22),rgba(244,114,208,0.22))]",
              mixieActive ? "text-white shadow-[0_8px_20px_-8px_rgba(185,91,236,0.65)]" : "text-black",
              ROW_BUTTON_RADIUS,
            )}
          >
            {/* 열린 상태의 진한 그라데이션은 위에 겹친 판을 서서히 켠다 — 바탕 그라데이션을 바꾸면
                색 변수가 투명에서 다시 차오르며 누르는 순간 깜빡인다. */}
            <span
              aria-hidden
              className={cn(
                "absolute inset-0 -z-10 rounded-[inherit] bg-gradient-to-r from-[#6d8bff] via-[#b95bec] to-[#f472d0] opacity-0 transition-opacity duration-200",
                mixieActive && "opacity-100",
              )}
            />
            <MixieIcon
              className={cn("size-[18px] shrink-0", mixieActive && "[&_path]:fill-white")}
            />
            <span className={nextFade(collapsed)}>AI 믹시</span>
          </Button>
        </span>

        <ul className="mt-[12px] flex flex-col gap-[2px]">
          {MENU_ITEMS.map((item) => {
            const { key, label, Icon, href, iconClassName } = item;
            const { active, onClick } = menuLink(item);
            return (
              <li key={key}>
                <Link
                  href={href}
                  onClick={onClick}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  title={collapsed ? label : undefined}
                  className={cn(NEXT_ROW, active ? NEXT_ROW_ACTIVE : NEXT_ROW_IDLE)}
                >
                  <Icon className={cn("size-[18px] shrink-0", iconClassName, nextIconTone(active))} />
                  <span className={nextFade(collapsed)}>{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>

        {/* 콜라보 — 새 탭으로 여는 다른 서비스라 구분선으로 나눈다. 광고주 · 제휴사가 아니면 안내 창(useOpenPartners). */}
        <NextGroupDivider />
        <a
          href="/partners"
          target="_blank"
          rel="noopener"
          onClick={(e) => {
            e.preventDefault();
            openPartners();
          }}
          aria-label="콜라보 (새 탭)"
          title={collapsed ? "콜라보 (새 탭)" : undefined}
          className={cn(NEXT_ROW, NEXT_ROW_IDLE, "group/collabo")}
        >
          <MaskIcon src="/icons/store.svg" className={cn("size-[18px] p-[1px]", nextIconTone(false))} />
          <span
            className={cn(
              "flex min-w-0 flex-1 items-center justify-between gap-[6px]",
              nextFade(collapsed),
            )}
          >
            콜라보
            <ArrowUpRight
              aria-hidden
              strokeWidth={2}
              className="size-[14px] shrink-0 text-gray-400 transition-[translate,color] duration-300 group-hover/collabo:translate-x-[1px] group-hover/collabo:-translate-y-[1px] group-hover/collabo:text-black"
            />
          </span>
        </a>
      </div>

      <div className="mt-[24px] flex flex-col">
        {hasTour && (
          <span title={collapsed ? "가이드" : undefined} className="contents">
            <Button
              variant="ghost"
              aria-label="가이드"
              onPress={() => {
                setPanelOpen(false);
                openPageTour();
              }}
              className={cn(ROW_BUTTON, NEXT_SUB_ROW, ROW_BUTTON_RADIUS)}
            >
              <GuideIcon aria-hidden className="h-[16px] w-[18px] shrink-0" />
              <span className={nextFade(collapsed)}>가이드</span>
            </Button>
          </span>
        )}
        <div className="mt-[10px] mb-[8px]">
          <CurrentProposalButton variant="next" collapsed={collapsed} />
        </div>

        <NextAccount collapsed={collapsed} me={me} loading={meLoading} />
      </div>
    </nav>
  );
}
