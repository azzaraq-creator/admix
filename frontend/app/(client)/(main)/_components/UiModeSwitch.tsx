"use client";

import { Button, Dropdown, Spinner } from "@heroui/react";
import { LayoutTemplate, Sparkles } from "lucide-react";

import { UI_MODE_SWITCHABLE, type UiMode } from "@/lib/uiMode";
import { useSwitchUiMode, useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

/** 프로필 메뉴의 UI 바꾸기 줄 키 — ProfileMenu · GuestMenu의 onAction이 받는다. */
export const UI_TOGGLE_KEY = "ui-toggle";

/** 지금 UI ↔ 새 UI 를 바꾸는 함수 — 메뉴 onAction에서 부른다. */
export function useToggleUiMode() {
  const mode = useUiMode();
  const { switchTo, pending } = useSwitchUiMode();
  return {
    mode,
    pending,
    toggle: () => switchTo(mode === "next" ? "classic" : "next"),
  };
}

/**
 * 사이드바의 UI 바꾸기 줄 — 화면 모드 줄과 같은 보조 줄. 지금 UI에선 "새 UI 보기", 새 UI에선 "지금 UI로".
 * labelClassName — 접힌 사이드바에서 글자를 숨기는 데 쓴다(아이콘만 남는다). 운영에선 그리지 않는다(UI_MODE_SWITCHABLE).
 */
export function UiModeSidebarRow({
  to = "next",
  className,
  labelClassName,
  title,
}: {
  to?: UiMode;
  className?: string;
  labelClassName?: string;
  title?: string;
}) {
  const { switchTo, pending } = useSwitchUiMode();
  const label = to === "next" ? "새 UI 보기" : "지금 UI로";
  const Icon = to === "next" ? Sparkles : LayoutTemplate;
  if (!UI_MODE_SWITCHABLE) return null;
  return (
    // HeroUI Button은 title을 넘기지 않아 감싼 칸(contents)에 둔다.
    <span title={title} className="contents">
      <Button
        variant="ghost"
        aria-label={label}
        isDisabled={pending}
        onPress={() => switchTo(to)}
        // 앞 클래스 — HeroUI 버튼 기본 모양(크기 · 가운데 정렬 · 바탕 · 누를 때 줄어듦 · 흐린 비활성 · 아이콘 여백)을 끄고,
        // 줄 모양은 부르는 쪽 className이 정한다.
        className={cn(
          "h-auto w-auto transform-none justify-start gap-0 rounded-none bg-transparent px-0 disabled:pointer-events-auto disabled:opacity-100 [&_svg]:m-0",
          className,
        )}
      >
        {pending ? (
          <Spinner size="sm" className="size-[18px] shrink-0" />
        ) : (
          <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.8} />
        )}
        <span className={cn("whitespace-nowrap", labelClassName)}>{label}</span>
      </Button>
    </span>
  );
}

/**
 * 모바일 프로필 · 비회원 메뉴의 UI 바꾸기 줄 — 지금 UI에선 "새 UI 보기", 새 UI에선 "지금 UI로".
 * 메뉴 항목이라 부르는 쪽에서 UI_MODE_SWITCHABLE일 때만 넣는다.
 */
export function UiModeMenuItem() {
  const mode = useUiMode();
  const label = mode === "next" ? "지금 UI로" : "새 UI 보기";
  const Icon = mode === "next" ? LayoutTemplate : Sparkles;
  return (
    <Dropdown.Item id={UI_TOGGLE_KEY} textValue={label}>
      <Icon className="size-[16px] shrink-0 text-gray-500" strokeWidth={1.8} />
      <span className="text-sm font-medium text-black">{label}</span>
    </Dropdown.Item>
  );
}
