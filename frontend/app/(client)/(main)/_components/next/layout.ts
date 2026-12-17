/**
 * 새 UI 틀의 치수 — ClientShell · 사이드 메뉴 · AI 믹시 패널이 같이 쓴다.
 * PC: 왼쪽 사이드 메뉴(펼침 196px · 접힘 68px)는 바탕 위에 그대로 놓이고, 본문 판은 그 오른쪽에
 * 화면 가장자리에서 12px 떨어져 놓인다. 모바일은 판 모양 없이 꽉 채운다.
 * 재질(유리)은 app/ui-next.css의 .ui-glass · .ui-sheet-glass.
 */

/** 본문 판 — 곡률 20px · 짧은 그림자. 바탕은 안에 까는 유리 층(NEXT_SHEET_GLASS_CLASS). */
export const NEXT_SHEET_CLASS =
  "sm:my-[12px] sm:mr-[12px] sm:overflow-hidden sm:rounded-[20px] sm:shadow-[0_1px_2px_rgba(20,18,14,0.05),0_10px_28px_-18px_rgba(20,18,14,0.18)]";

/** 본문 판 뒤 유리 층 — 판 안 첫 자식. 화면(ShellContent)은 그 위에 놓인다. */
export const NEXT_SHEET_GLASS_CLASS =
  "ui-sheet-glass pointer-events-none absolute inset-0";

/**
 * AI 믹시 패널 자리(PC) — 사이드 메뉴 바로 오른쪽, 본문 판 안 12px에 떠 있는 카드. 테두리 대신 유리 가장자리.
 * 접힘에 따라 왼쪽 자리가 바뀐다. 가이드 예시 패널(MixiePanelPreview)도 같은 자리.
 */
export function nextPanelClass(collapsed: boolean) {
  return `ui-glass-edge sm:top-[24px] sm:bottom-[24px] sm:w-[400px] sm:overflow-hidden sm:rounded-[18px] sm:border-0 ${
    collapsed ? "sm:left-[80px]" : "sm:left-[208px]"
  }`;
}
