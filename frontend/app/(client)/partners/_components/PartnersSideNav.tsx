"use client";

import Link from "next/link";

import { ArrowLeftIcon } from "@/components/icons";
import {
  NEXT_NAV,
  NEXT_ROW,
  NEXT_ROW_ACTIVE,
  NEXT_ROW_IDLE,
  NextGroupDivider,
  nextFade,
  nextIconTone,
  nextNavWidth,
} from "@/app/(client)/(main)/_components/next/navStyles";
import { NextAccount, NextCollapseToggle } from "@/app/(client)/(main)/_components/next/NavParts";
import { useLnbCollapsed } from "@/app/(client)/(main)/_components/useLnb";
import { cn } from "@/lib/utils";

import { PartnersLogo, usePartnersNav, type PartnersMenuItem } from "./partnersNav";
import { BrandSwitchButton } from "./advertiser/BrandSwitch";
import { StoreSwitchButton } from "./workspace/StoreSwitch";

/**
 * 새 UI의 콜라보 사이드 메뉴(PC) — admix 새 UI 사이드 메뉴(SideNav)와 같은 모양으로 바탕 위에 그대로 놓인다.
 * 위: 로고(+ 접기) · 브랜드 전환(광고주) · 메뉴(회원 유형별, usePartnersNav) · admix로 돌아가기.
 * 아래: 계정 카드 — 화면 모드 · UI 바꾸기는 그 메뉴 안(NavParts).
 * 접힘(68px) 여부는 admix와 같은 값(useLnb · 쿠키). 모바일은 지금처럼 위 띠 · 아래 탭 바(PartnersMobileNav).
 */
export function PartnersSideNav({ member = false }: { member?: boolean }) {
  const collapsed = useLnbCollapsed();
  const { me, meLoading, menuLoading, menu, activeKey, logoHref, onMenuClick } =
    usePartnersNav(member);

  const row = (item: PartnersMenuItem) => {
    const active = item.key === activeKey;
    const { Icon } = item;
    return (
      <li key={item.key}>
        <Link
          href={item.href}
          onClick={(e) => onMenuClick(e, item.href)}
          aria-current={active ? "page" : undefined}
          aria-label={item.label}
          title={collapsed ? item.label : undefined}
          className={cn(NEXT_ROW, active ? NEXT_ROW_ACTIVE : NEXT_ROW_IDLE)}
        >
          <span className="relative flex shrink-0">
            <Icon className={cn("size-[18px] shrink-0", nextIconTone(active))} />
            {/* 접혔을 때는 아이콘 오른쪽 위 점으로 숫자가 있다는 것만. */}
            {collapsed && !!item.badge && (
              <span className="absolute -top-[3px] -right-[4px] size-[7px] rounded-full bg-red-500 ring-2 ring-white/80" />
            )}
          </span>
          <span className={nextFade(collapsed)}>{item.label}</span>
          {!!item.badge && (
            <span
              aria-label={item.badgeLabel}
              className={cn(
                "ml-auto flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-[5px] text-[11px] leading-none font-bold text-white",
                nextFade(collapsed),
              )}
            >
              {item.badge}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <nav
      aria-label="콜라보 사이드바"
      className={cn(NEXT_NAV, nextNavWidth(collapsed))}
    >
      <div className="flex flex-col">
        <div className="relative flex items-center">
          <PartnersLogo collapsed={collapsed} href={logoHref} small />
          <NextCollapseToggle collapsed={collapsed} />
        </div>

        {/* 회원 정보 · 매장 여부를 받는 동안은 메뉴를 통째로 비워 두고, 다 받으면 한 번에 그린다(지금 UI 사이드바와 같다). */}
        {!menuLoading && (
          <>
            {/* 광고주 브랜드 전환 — 메뉴 내용을 정하는 고르기라 로고 바로 아래. */}
            <BrandSwitchButton collapsed={collapsed} next className="mt-[18px]" />
            {/* 제휴사 매장 전환(매장 둘 이상) — 같은 자리. 페이지 위 매장 고르기(StorePicker)는 새 UI에서 그리지 않는다. */}
            <StoreSwitchButton collapsed={collapsed} className="mt-[18px]" />
            <ul className="mt-[18px] flex flex-col gap-[2px]">{menu.map(row)}</ul>

            <NextGroupDivider />
            <Link
              href="/"
              aria-label="admix로 돌아가기"
              title={collapsed ? "admix로 돌아가기" : undefined}
              className={cn(NEXT_ROW, NEXT_ROW_IDLE, "group/admix")}
            >
              <span className={cn("flex size-[18px] shrink-0 items-center justify-center", nextIconTone(false))}>
                <ArrowLeftIcon className="size-[16px] transition-transform duration-200 ease-out group-hover/admix:-translate-x-[3px]" />
              </span>
              <span className={nextFade(collapsed)}>admix로 돌아가기</span>
            </Link>
          </>
        )}
      </div>

      <div className="mt-[24px] flex flex-col">
        <NextAccount
          collapsed={collapsed}
          me={me}
          loading={meLoading}
          profileHref="/partners/profile"
          helpHref="/partners/help"
        />
      </div>
    </nav>
  );
}
