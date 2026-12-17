/*
 * 새 UI 사이드 메뉴 공용 모양 — admix(SideNav)와 콜라보(PartnersSideNav)가 같이 쓴다.
 * 접고 펼칠 때 아이콘이 좌우로 움직이지 않게, 모든 아이콘 가운데를 x=34px 열에 맞춘다.
 * (메뉴 여백 12px + 줄 왼쪽 여백 13px + 아이콘 18px의 절반 9px = 34px — 접힌 폭 68px의 가운데)
 */

/** 메뉴 칸 — 바탕 위에 그대로 놓인다(흰 판 없음). 펼침 196px · 접힘 68px, PC만. */
export const NEXT_NAV =
  "flex h-dvh shrink-0 flex-col justify-between overflow-x-hidden overflow-y-auto px-[12px] pt-[20px] pb-[16px] transition-[width] duration-300 ease-in-out [scrollbar-width:none] max-sm:hidden";
export const nextNavWidth = (collapsed: boolean) =>
  collapsed ? "w-[68px]" : "w-[196px]";

/**
 * 메뉴 줄 — 모서리 10px. 고른 줄은 바탕보다 한 단계 진한 회색 판(테두리 없음) + 보라 글자 · 아이콘,
 * 나머지는 마우스를 올리면 옅은 흰 판. 연보라 판은 따뜻한 회색 바탕과 안 어울려 쓰지 않는다.
 */
export const NEXT_ROW =
  "group/row flex h-[38px] w-full items-center gap-[10px] overflow-hidden rounded-[10px] pr-[12px] pl-[13px] text-[13px] whitespace-nowrap transition-colors";
export const NEXT_ROW_IDLE =
  "font-medium text-gray-700 hover:bg-white/80 hover:text-black dark:hover:bg-white/[0.07]";
export const NEXT_ROW_ACTIVE =
  "bg-black/[0.065] font-semibold text-primary-700 dark:bg-white/[0.09] dark:text-primary-200";

/** 메뉴 줄 아이콘 색 — 글자보다 한 단계 옅게(채운 아이콘이 무거워 보이지 않게), 고른 줄은 보라. */
export const nextIconTone = (active: boolean) =>
  active
    ? "text-primary-500 dark:text-primary-300"
    : "text-gray-500 transition-colors group-hover/row:text-gray-900 dark:group-hover/row:text-white";

/** 보조 줄(가이드) — 메뉴보다 낮고 옅게. */
export const NEXT_SUB_ROW =
  "flex h-[32px] w-full items-center gap-[10px] overflow-hidden rounded-[10px] pr-[12px] pl-[13px] text-[12px] font-medium whitespace-nowrap text-gray-500 outline-none transition-colors hover:bg-white/80 hover:text-black dark:hover:bg-white/[0.07]";

/** 브랜드 전환 · 계정 카드 바탕 — 반투명 흰색, 그림자 없이 바탕에 묻히게. 올리거나 열면 진해진다. */
export const NEXT_SOFT_PILL =
  "bg-white/55 transition-colors hover:bg-white/90 aria-expanded:bg-white/90 dark:bg-white/[0.05] dark:hover:bg-white/[0.09] dark:aria-expanded:bg-white/[0.09]";

/** 접으면 글자는 바로 투명해지고, 펼치면 폭이 커지는 동안 서서히 나타난다. */
export const nextFade = (collapsed: boolean) =>
  collapsed ? "opacity-0 transition-none" : "opacity-100 transition-opacity duration-300";

/** 묶음 사이 구분선(메뉴 | 서비스) — 묶음 이름 없이 선만. 접혀도 그대로 남는다. */
export function NextGroupDivider() {
  return <hr aria-hidden className="mx-[13px] my-[12px] border-t border-black/[0.08] dark:border-white/[0.08]" />;
}
