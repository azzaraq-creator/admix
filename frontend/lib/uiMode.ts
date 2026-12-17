/**
 * admix 화면 UI — 지금 UI(classic)와 새 UI(next)를 버튼으로 오가며 본다.
 * 고른 값은 쿠키에 둔다 — 서버가 첫 화면부터 그 UI의 틀(사이드바 / 위 메뉴)로 그리게.
 * 새 UI의 공통 모양은 <html data-ui="next">에 걸리는 app/ui-next.css가 맡는다.
 * 서버 화면(루트 layout · ClientShell)도 쓰는 값이라 React 훅은 lib/uiModeClient.tsx에 둔다.
 */
export type UiMode = "classic" | "next";

export const UI_MODE_COOKIE = "admix-ui";

export function parseUiMode(value: string | undefined | null): UiMode {
  return value === "next" ? "next" : "classic";
}

/**
 * 새 UI를 걸지 않는 화면 — 어드민 · 덱 · 가입 · 계정 찾기 · 비밀번호 재설정 · 소셜 로그인.
 * 첫 그림 스크립트가 쓴다. admix 화면(ClientShell)과 콜라보 화면(PartnersShell)은 쿠키대로.
 */
const EXCLUDED_PREFIXES = [
  "/admin",
  "/deck",
  "/signup",
  "/find-account",
  "/reset-password",
  "/oauth",
];

/**
 * 콜라보 소개(/partners 첫 화면 · /partners/about) — 새 UI여도 틀(사이드 메뉴 · 본문 판)만 새 UI이고,
 * 본문은 지금 UI 모양 그대로 둔다(PartnersShell이 본문에 data-ui-ignore).
 */
export function isPartnersIntro(pathname: string) {
  return (
    pathname === "/partners" ||
    pathname === "/partners/about" ||
    pathname.startsWith("/partners/about/")
  );
}

/**
 * 첫 그림 전에 <html data-ui="next">를 거는 스크립트 — 루트 layout의 <head>에 넣는다.
 * 지금 UI 모양이 잠깐 보였다 바뀌지 않게 한다.
 */
export const UI_MODE_BOOT_SCRIPT = `(function(){try{var p=location.pathname,x=${JSON.stringify(
  EXCLUDED_PREFIXES,
)};for(var i=0;i<x.length;i++){if(p===x[i]||p.indexOf(x[i]+"/")===0)return}if(/(?:^|;\\s*)${UI_MODE_COOKIE}=next(?:;|$)/.test(document.cookie))document.documentElement.setAttribute("data-ui","next")}catch(e){}})();`;
