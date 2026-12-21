"use client";

import { Button, Dropdown, Spinner } from "@heroui/react";
import { ChevronsUpDown, Settings2 } from "lucide-react";

import { ChevronLeftIcon, ProfileAvatarIcon } from "@/components/icons";
import type { MeResponse } from "@/hooks/auth/apis";
import { avatarColorClass } from "@/lib/avatarColor";
import type { MemberCategory } from "@/lib/memberCategory";
import { UI_MODE_SWITCHABLE } from "@/lib/uiMode";
import { cn } from "@/lib/utils";

import { GUEST_AVATAR_CLASS, ProfileMenu } from "../ProfileMenu";
import { ThemeSubmenu } from "../ThemeMenu";
import { UI_TOGGLE_KEY, UiModeMenuItem, useToggleUiMode } from "../UiModeSwitch";
import { openLoginModal } from "../useLoginModal";
import { setLnbCollapsed } from "../useLnb";
import { NEXT_SOFT_PILL, NEXT_SUB_ROW, nextFade } from "./navStyles";

/** HeroUI Button 기본 모양(가운데 정렬 · 바탕 · 눌림 축소 · 아이콘 여백)을 끈다. 곡률은 부르는 쪽이 클래스로 정한다. */
const BUTTON_RESET = "transform-none justify-start bg-transparent [&_svg]:m-0";

/** 접기 · 펼치기 단추 모양 — 지금 UI 사이드바 단추와 같다(24px 흰 네모 · 회색 테두리 · 옅은 그림자 · 왼쪽 꺾쇠, 접히면 뒤집힘). */
const COLLAPSE_CHIP =
  "flex size-[24px] items-center justify-center rounded-[9px] border border-gray-200 bg-surface text-gray-500 shadow-[0_2px_6px_rgba(0,0,0,0.08)] transition-colors";

/**
 * 메뉴 접기 · 펼치기 — 펼쳤을 땐 로고 줄 오른쪽 작은 단추, 접혔을 땐 로고 심볼 위에 마우스를 올리면 펼치기 단추가 덮인다.
 * 로고 줄을 relative 로 감싸고 그 안에 둔다.
 */
export function NextCollapseToggle({ collapsed }: { collapsed: boolean }) {
  if (collapsed)
    return (
      <span title="메뉴 펼치기" className="contents">
        <Button
          variant="ghost"
          isIconOnly
          aria-label="메뉴 펼치기"
          aria-expanded={false}
          onPress={() => setLnbCollapsed(false)}
          className="group/expand absolute top-1/2 left-0 -mt-[22px] size-[44px] min-w-0 transform-none rounded-[12px] bg-white opacity-0 transition-opacity hover:opacity-100 data-[focus-visible=true]:opacity-100 dark:bg-gray-100 [&_svg]:m-0"
        >
          <span className={cn(COLLAPSE_CHIP, "group-hover/expand:text-gray-900")}>
            <ChevronLeftIcon aria-hidden className="size-[14px] rotate-180" />
          </span>
        </Button>
      </span>
    );
  return (
    <span title="메뉴 접기" className="contents">
      <Button
        variant="ghost"
        isIconOnly
        aria-label="메뉴 접기"
        aria-expanded
        onPress={() => setLnbCollapsed(true)}
        // 평소엔 꺾쇠만 옅게(눈에 띄지 않게) — 올리면 지금 UI 단추 모양(흰 네모 · 테두리 · 그림자)이 나타난다.
        className={cn(
          COLLAPSE_CHIP,
          "ml-auto min-w-0 shrink-0 transform-none border-transparent bg-transparent p-0 text-gray-400 shadow-none transition-[color,background-color,border-color,box-shadow] hover:border-gray-200 hover:bg-surface hover:text-gray-700 hover:shadow-[0_2px_6px_rgba(0,0,0,0.08)] data-[focus-visible=true]:border-gray-200 data-[focus-visible=true]:bg-surface [&_svg]:m-0",
        )}
      >
        <ChevronLeftIcon aria-hidden className="size-[14px]" />
      </Button>
    </span>
  );
}

const CATEGORY_LABEL: Record<MemberCategory, string> = {
  general: "일반 회원",
  advertiser: "광고주",
  agency: "대행사",
  media_owner: "매체사",
  partner: "제휴사",
};

/**
 * 맨 아래 계정 카드 — 아바타 30px(가운데를 아이콘 열 x=34px에) · 이름 · 회원 유형(· 회사명) 두 줄.
 * 누르면 프로필 메뉴(화면 모드 · UI 바꾸기 · 내 정보 · 약관 · 로그아웃).
 */
const ACCOUNT_CARD = cn(
  NEXT_SOFT_PILL,
  "flex h-[52px] w-full items-center gap-[10px] overflow-hidden rounded-[14px] pr-[12px] pl-[7px] outline-none data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-primary-300",
);

export function NextAccount({
  collapsed,
  me,
  loading,
  profileHref,
  helpHref,
}: {
  collapsed: boolean;
  me: MeResponse | undefined;
  loading: boolean;
  profileHref?: string;
  helpHref?: string;
}) {
  if (loading)
    return (
      <div role="status" aria-label="회원 정보를 불러오는 중" className="flex h-[52px] items-center pl-[14px]">
        <Spinner size="sm" />
      </div>
    );
  if (!me) return <GuestAccount collapsed={collapsed} />;
  const name = me.name?.trim() || "회원";
  const sub = [CATEGORY_LABEL[me.member_category], me.company_name?.trim()].filter(Boolean).join(" · ");
  return (
    <Dropdown>
      <Dropdown.Trigger aria-label="프로필 메뉴" className={ACCOUNT_CARD}>
        <ProfileAvatarIcon className={cn("size-[30px] shrink-0", avatarColorClass(me.sns_provider))} />
        <span className={cn("flex min-w-0 flex-1 flex-col text-left", nextFade(collapsed))}>
          <span className="truncate text-[13px] leading-[18px] font-semibold text-gray-900">{name}</span>
          {sub && <span className="truncate text-[11px] leading-[16px] text-gray-500">{sub}</span>}
        </span>
        <ChevronsUpDown aria-hidden className={cn("size-[14px] shrink-0 text-gray-400", nextFade(collapsed))} />
      </Dropdown.Trigger>
      <Dropdown.Popover
        placement={collapsed ? "right bottom" : "top start"}
        className="w-(--trigger-width) min-w-[200px]"
      >
        <ProfileMenu profileHref={profileHref} helpHref={helpHref} withTheme withUiToggle />
      </Dropdown.Popover>
    </Dropdown>
  );
}

/**
 * 비회원 — 위에 화면 설정 줄(화면 모드 · UI 바꾸기, 가이드와 같은 보조 줄 모양) + 아래 폭 전체 로그인 카드.
 * 설정을 로그인 카드 옆에 두면 196px 메뉴에서 "로그인 / 회원가입"이 잘린다. 접히면 둘 다 아이콘만.
 */
function GuestAccount({ collapsed }: { collapsed: boolean }) {
  const { toggle } = useToggleUiMode();
  return (
    <div className="flex flex-col gap-[6px]">
      <Dropdown>
        <Dropdown.Trigger
          aria-label="화면 설정"
          className={cn(
            NEXT_SUB_ROW,
            "aria-expanded:bg-white/80 aria-expanded:text-black data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-primary-300 dark:aria-expanded:bg-white/[0.07]",
          )}
        >
          <Settings2 aria-hidden className="h-[16px] w-[18px] shrink-0" strokeWidth={1.8} />
          <span className={nextFade(collapsed)}>화면 설정</span>
        </Dropdown.Trigger>
        <Dropdown.Popover placement={collapsed ? "right bottom" : "top start"} className="min-w-[160px]">
          <Dropdown.Menu
            aria-label="화면 설정"
            onAction={(key) => {
              if (key === UI_TOGGLE_KEY) toggle();
            }}
          >
            <ThemeSubmenu />
            {UI_MODE_SWITCHABLE ? <UiModeMenuItem /> : null}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <Button
        variant="ghost"
        aria-label="로그인 / 회원가입"
        onPress={openLoginModal}
        className={cn(BUTTON_RESET, ACCOUNT_CARD, "min-w-0")}
      >
        <ProfileAvatarIcon className={cn("size-[30px] shrink-0", GUEST_AVATAR_CLASS)} />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-gray-900",
            nextFade(collapsed),
          )}
        >
          로그인 / 회원가입
        </span>
      </Button>
    </div>
  );
}
