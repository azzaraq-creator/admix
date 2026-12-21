"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useTransition,
  type ReactNode,
} from "react";

import { UI_MODE_COOKIE, type UiMode } from "./uiMode";

const UiModeContext = createContext<UiMode>("classic");

/** 지금 UI(classic) / 새 UI(next) — ClientShell이 쿠키로 정해 넘긴다. 바깥 화면은 늘 classic. */
export function useUiMode(): UiMode {
  return useContext(UiModeContext);
}

/**
 * ClientShell 안 — UI 값을 화면들에 나눠 주고, 붙어 있는 동안 <html data-ui>를 그 값으로 둔다.
 * 떨어지면(어드민 · 콜라보 등으로 가면) 뗀다.
 */
export function UiModeProvider({
  mode,
  children,
}: {
  mode: UiMode;
  children: ReactNode;
}) {
  useEffect(() => {
    const root = document.documentElement;
    if (mode === "next") root.setAttribute("data-ui", "next");
    else root.removeAttribute("data-ui");
    return () => root.removeAttribute("data-ui");
  }, [mode]);
  return (
    <UiModeContext.Provider value={mode}>{children}</UiModeContext.Provider>
  );
}

/**
 * UI 바꾸기(로컬 개발 서버만) — 쿠키를 고치고 서버 화면을 다시 받는다(틀이 사이드바 ↔ 위 메뉴로 바뀐다).
 * 새 UI가 기본이라 지금 UI를 고를 때만 쿠키를 남긴다. pending: 다시 받는 동안 true.
 */
export function useSwitchUiMode() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const switchTo = useCallback(
    (mode: UiMode) => {
      document.cookie =
        mode === "classic"
          ? `${UI_MODE_COOKIE}=classic; path=/; max-age=31536000; samesite=lax`
          : `${UI_MODE_COOKIE}=; path=/; max-age=0; samesite=lax`;
      startTransition(() => router.refresh());
    },
    [router],
  );
  return { switchTo, pending };
}
