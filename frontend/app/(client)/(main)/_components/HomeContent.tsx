"use client";

import { Breadcrumbs, Button, ScrollShadow } from "@heroui/react";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  ChevronDoubleDownIcon,
  InfoIcon,
  MixieIcon,
  ScrollMouseIcon,
  SearchDuotoneIcon,
} from "@/components/icons";
import {
  useActivePageTourStep,
  usePageTour,
  useShownPageTourStep,
  type TourStep,
} from "@/components/common/PageTour";
import { SpinningSymbol } from "@/components/common/SpinningSymbol";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { AiSearchBox } from "./AiSearchBox";
import { HomeChat } from "./HomeChat";
import { MIXIE_TAB_STEP_ID } from "./MobileTabBar";
import { ModeToggle, type Mode } from "./ModeToggle";
import { HomeHero } from "./next/HomeHero";
import { NewChatButton } from "./NewChatButton";
import { useMixieChat } from "./useMixieChat";

/**
 * 홈 아래 "더 있어요" 스크롤 안내(마우스·겹화살표) — 대시보드 아래 콘텐츠가 아직 없어 잠시 숨긴다.
 * 콘텐츠가 생기면 true로 바꾸면 다시 보인다.
 */
const SHOW_SCROLL_HINT = false;

const SUGGESTIONS = [
  "강남에서 빌보드 광고 1억 예산으로 화장품 브랜딩하고 싶어요",
  "홍대에서 5,000만원 예산으로 광고 매체를 추천받고 싶어요",
  "잠실역에서 20대 여성을 타겟한 인기 광고 매체를 추천받고 싶어요",
  "500만원 이하 매체를 찾아주세요",
];

// 검색 모드는 자연어 질문 대신, 검색어로 그대로 넣을 수 있는 지역·매체명을 권한다.
// rows: 모바일에서 칩을 몇 줄로 나눠 좌우로 넘길지.
const SEARCH_SUGGESTIONS: { title: string; items: string[]; rows: 1 | 2 }[] = [
  {
    title: "추천 지역",
    rows: 1,
    items: ["강남", "홍대입구", "성수", "명동", "광화문"],
  },
  {
    title: "추천 매체",
    rows: 2,
    items: [
      "H-LIVE 현대백화점 무역센터점 전광판",
      "명동 K파이낸스빌딩",
      "서울역 부양빌딩",
      "이태원 스크린LED 전광판",
    ],
  },
];

// 추천 칩. HeroUI sm 버튼은 높이 32px이고, 이 프로젝트의 곡률 규칙이
// "높이/2 - 3px"(전송 버튼 40px→17px, 모드 탭 32px→13px)이라 13px이 된다.
// 모바일에선 긴 문구가 화면 밖으로 넘치지 않게 칩 안에서 줄바꿈한다.
const SUGGESTION_CHIP_CLASS =
  "max-w-full rounded-[13px] border-tone-ececef bg-surface text-zinc-500 transition-colors hover:text-black max-sm:h-full max-sm:min-h-[36px] max-sm:w-full max-sm:justify-start max-sm:py-[8px] max-sm:text-left max-sm:text-[14px] max-sm:leading-[20px] max-sm:break-keep max-sm:whitespace-normal";

// 모바일은 칩 목록을 좌우로 넘기게 한다. 화면 끝까지 붙여(-mx) 다음 칩이
// 살짝 걸쳐 보이게 하고, 넘길 게 남은 쪽 가장자리는 흐리게(HeroUI ScrollShadow) 한다.
// 스크롤·그림자는 ScrollShadow가 맡고, 이 클래스는 여백·스냅만 준다.
const SUGGESTION_SCROLL_CLASS =
  "mt-[10px] max-sm:-mx-[20px] max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-px-[20px] max-sm:px-[20px]";
// 긴 문구는 240px 칸에 두 줄로 쌓아 넘기고,
const SUGGESTION_LIST_CLASS =
  "flex flex-wrap gap-x-[10px] gap-y-[8px] sm:justify-center max-sm:grid max-sm:auto-cols-[240px] max-sm:grid-flow-col max-sm:grid-rows-2";
const SUGGESTION_ITEM_CLASS = "max-w-full max-sm:snap-start";
// 검색 추천(지역·매체명)은 칩을 글자 폭 그대로 한 줄 문구로 두고, 모바일에선 줄마다
// 따로 흐르게 해 윗줄·아랫줄 칩 너비가 서로 맞춰지지 않게 한다. 데스크톱에선 줄
// 묶음(ul)을 contents로 풀어 기존처럼 한데 섞어 가운데로 감싼다.
const SEARCH_SUGGESTION_ROWS_CLASS = `${SUGGESTION_SCROLL_CLASS} flex flex-wrap gap-x-[10px] gap-y-[8px] sm:justify-center max-sm:flex-col max-sm:flex-nowrap`;
const SEARCH_SUGGESTION_ROW_CLASS =
  "flex gap-x-[10px] max-sm:w-max sm:contents";
const SEARCH_SUGGESTION_ITEM_CLASS = "shrink-0 sm:max-w-full max-sm:snap-start";
const SEARCH_SUGGESTION_CHIP_CLASS =
  "sm:max-w-full rounded-[13px] border-tone-ececef bg-surface text-zinc-500 transition-colors hover:text-black max-sm:h-[36px] max-sm:px-[14px] max-sm:text-[14px]";

const MODE_LABEL: Record<Mode, string> = {
  ai: "AI 믹시",
  search: "검색",
};

const TITLE: Record<Mode, string> = {
  ai: "어떤 도움이 필요하십니까?",
  search: "어디에 광고하고 싶으십니까?",
};

const SUBTITLE: Record<Mode, string> = {
  ai: "옥외광고, AI 믹시에게 질문",
  search: "원하는 옥외광고 매체 검색",
};

// 대시보드 온보딩 — AI로 묻기 → 패널에서 이어 묻기 → 검색으로 매체 찾기.
// 곡률은 대상 곡률 + 밝힌 자리 여백(6px).
const TOUR_STEPS: TourStep[] = [
  {
    id: "input",
    target: "home-input",
    title: "AI 믹시에게 물어보기",
    body: "지역·예산·타겟을 입력하면 믹시가 매체를 추천해 줍니다.",
    radius: 33,
  },
  {
    // 패널이 열린 것처럼 예시 대화(MixiePanelPreview)를 띄우고, 여는 버튼과 함께 밝힌다.
    // PC는 LNB의 AI 믹시 버튼(모바일은 MOBILE_TOUR_STEPS에서 예시 시트만 밝힌다).
    id: "panel",
    target: ["mixie-panel", "mixie-panel-demo"],
    targetAll: true,
    title: "어디서든 이어서 대화",
    body: "AI 믹시 패널에서 다른 화면을 보면서도 대화를 이어갑니다.",
    radius: 22,
  },
  {
    // 검색 탭으로 바꿔 둔 채 보여 준다(가이드가 끝나면 원래 탭으로).
    id: "search",
    target: "mode-toggle",
    title: "검색으로 바로 찾기",
    body: "검색으로 바꿔 입력하면 매체 찾기에서 결과를 보여 줍니다.",
    radius: 23,
  },
];

// 모바일 — 입력바 다음에 하단 탭 바 가운데의 AI 믹시 버튼(MobileTabBar)을 먼저 알려 주고,
// 그 버튼(아이콘 + 글자)으로 여는 시트(예시 대화)를 보여 준다.
const MOBILE_TOUR_STEPS: TourStep[] = [
  TOUR_STEPS[0],
  {
    id: MIXIE_TAB_STEP_ID,
    target: MIXIE_TAB_STEP_ID,
    title: "AI 믹시 버튼",
    body: "아래 가운데 AI 믹시를 누르면 어느 화면에서든 채팅이 열립니다.",
    // 곡률은 칸(20px) + 여백(6px).
    radius: 26,
  },
  {
    ...TOUR_STEPS[1],
    // 모바일은 아래에서 올라온 예시 시트만 밝힌다(화면 전체). 카드는 시트 머리말(손잡이 + 제목 줄,
    // 72px) 바로 아래에 겹쳐 띄운다.
    target: "mixie-panel-demo",
    targetAll: false,
    mobileBody: "어느 화면에서든 아래에서 올라오는 창으로 대화를 이어갑니다.",
    radius: 20,
    overlayCardTop: 84,
  },
  TOUR_STEPS[2],
];

const TITLE_CLASS =
  "text-left text-[18px] leading-[26px] font-bold text-black sm:mt-[16px] sm:text-center sm:text-[36px] sm:leading-[1.5]";

/**
 * AI·검색 화면의 한 겹 — 두 모드를 같은 칸([grid-area:1/1])에 겹쳐 두고, 탭 순서(왼쪽 AI ·
 * 오른쪽 검색)대로 옆으로 밀어 바꾼다. 숨은 겹은 자기 쪽(AI는 왼쪽, 검색은 오른쪽)에 비켜 있어서
 * - AI → 검색: AI는 왼쪽으로 빠지고, 검색은 오른쪽에서 들어온다.
 * - 검색 → AI: 검색은 오른쪽으로 빠지고, AI는 왼쪽에서 들어온다.
 * 숨은 쪽은 inert로 누르거나 포커스되지 않는다. 칸 크기는 늘 두 겹 중 큰 쪽이라 입력바가 움직이지 않는다.
 */
function ModeLayer({
  active,
  side,
  className,
  children,
}: {
  active: boolean;
  /** 숨었을 때 비켜 있는 쪽 — 탭에서의 자리(AI 왼쪽, 검색 오른쪽). */
  side: "left" | "right";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden={!active}
      inert={!active}
      className={cn(
        // min-w-0 — 격자 칸은 기본 최소 폭이 내용 폭이라, 없으면 추천 질문 줄(모바일 2열 240px 칸)만큼
        // 화면보다 넓어져 줄 안에서 넘길 게 없어진다(넘친 부분은 바깥에서 잘려 좌우로 안 움직였다).
        "min-w-0 [grid-area:1/1] transition-[opacity,translate] duration-300 ease-out motion-reduce:transition-none",
        active
          ? "translate-x-0 opacity-100"
          : cn(
              "pointer-events-none opacity-0",
              side === "left" ? "-translate-x-[48px]" : "translate-x-[48px]",
            ),
        className,
      )}
    >
      {children}
    </div>
  );
}

const noopSubscribe = () => () => {};

/**
 * chatActive — 믹시와 나눈 대화가 있다는 쿠키(서버가 읽어 넘긴다). 있으면 대화를 불러올 때까지
 * 검색 첫 화면 대신 불러오는 중 화면을 보여 준다(새로고침 때 첫 화면이 잠깐 보였다가 바뀌지 않게).
 */
export function HomeContent({ chatActive = false }: { chatActive?: boolean }) {
  const [query, setQuery] = useState("");
  const [selectedMode, setMode] = useState<Mode>("ai");
  // 대화는 이 화면에서 이어진다(시안 "01-1. 믹시 대화"). 대화 상태는 레이아웃에
  // 한 벌만 있어(useMixieChat) 다른 메뉴에 다녀와도, LNB 패널에서 이어 말해도 그대로다.
  const { chat, setPanelPreview } = useMixieChat();
  // 첫 단계가 AI 입력바라 AI 모드로 돌려 두고 시작한다.
  const isDesktop = useIsDesktop();
  usePageTour("dashboard", isDesktop ? TOUR_STEPS : MOBILE_TOUR_STEPS, {
    onStart: () => setMode("ai"),
  });
  const tourStep = useActivePageTourStep();
  // 예시 화면(패널·검색 탭)은 밝힌 자리가 옮겨 갈 때(보이는 단계) 바꾼다.
  const shownStep = useShownPageTourStep();
  // 가이드 중엔 단계에 맞춘 탭을 보여 준다 — 3단계(검색)는 검색, 나머지는 AI. 고른 탭은 그대로 둔다.
  const mode: Mode =
    shownStep === "search" ? "search" : tourStep ? "ai" : selectedMode;
  // 2단계(AI 믹시 패널)에선 패널이 열린 것처럼 예시 대화를 띄운다(MixieChatPanel이 그린다).
  const previewPanel = tourStep === "panel";
  useEffect(() => {
    setPanelPreview(
      previewPanel ? (shownStep === "panel" ? "shown" : "hidden") : null,
    );
    return () => setPanelPreview(null);
  }, [previewPanel, shownStep, setPanelPreview]);
  // 대화 중에도 입력바의 전환 탭으로 검색 화면에 갈 수 있고, AI로 돌아오면 대화가 다시 보인다.
  const hasConversation = mode === "ai" && chat.messages.length > 0;
  // 서버·첫 하이드레이션에선 쿠키만 보고(둘이 같아야 화면이 어긋나지 않는다), 그 뒤엔 복원이 끝날 때까지.
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const restoringChat =
    mode === "ai" &&
    chatActive &&
    chat.messages.length === 0 &&
    (!hydrated || !chat.restored);

  // 새 UI — 대화 전 첫 화면만 새로 그린다(대화 · 불러오는 중 화면은 지금 UI와 같다).
  const ui = useUiMode();
  if (ui === "next" && !hasConversation && !restoringChat)
    return (
      <HomeHero
        mode={mode}
        onModeChange={setMode}
        query={query}
        onQueryChange={setQuery}
        onAiSubmit={(text) => chat.submit(text, { allowShort: true })}
        suggestions={SUGGESTIONS}
        searchSuggestions={SEARCH_SUGGESTIONS.flatMap((g) => g.items)}
      />
    );

  return (
    // 첫 화면은 화면 높이를 꽉 채우고, 그 아래로 대시보드 콘텐츠가 이어진다(스크롤해서 본다).
    // 대화 중엔 높이를 화면에 고정해 대화 목록이 안에서 스크롤되고, 목록 끝에서 더 내리면
    // 바깥(홈 화면)이 이어서 스크롤돼 아래 콘텐츠가 보인다.
    <div
      className={`flex shrink-0 flex-col px-[20px] sm:px-[50px] ${
        hasConversation
          ? "h-full pb-[12px] sm:pb-[16px]"
          : "min-h-full pb-[24px]"
      }`}
    >
      <div className="relative flex shrink-0 items-center justify-between gap-[12px] pt-[16px] sm:pt-[52px]">
        <Breadcrumbs
          aria-label="현재 위치"
          separator="/"
          className="admix-breadcrumbs text-[13px] text-[#64748b]"
        >
          {/* 아직 이동할 대시보드 페이지가 없어 두 항목 모두 표시 전용이다. */}
          <Breadcrumbs.Item isDisabled>대시보드</Breadcrumbs.Item>
          <Breadcrumbs.Item isDisabled>{MODE_LABEL[mode]}</Breadcrumbs.Item>
        </Breadcrumbs>
        {/* 시안엔 없지만, 대화가 시작되면 처음 화면으로 돌아갈 길이 필요하다.
            패널은 헤더에 같은 버튼이 있다. PC는 브레드크럼과 같은 줄에 두되, 가운데 놓인
            채팅 영역(최대 860px)의 오른쪽 끝에 맞춘다. */}
        {hasConversation && (
          <div className="flex justify-end sm:pointer-events-none sm:absolute sm:inset-x-0 sm:top-[52px] sm:bottom-0 sm:mx-auto sm:max-w-[860px] sm:items-center">
            <div className="sm:pointer-events-auto">
              <NewChatButton />
            </div>
          </div>
        )}
      </div>

      {restoringChat ? (
        // 대화를 불러오는 중 — 대화 화면이 들어설 자리 가운데에 스피너.
        <div
          role="status"
          className="flex min-h-[60vh] w-full flex-1 flex-col items-center justify-center gap-[12px]"
        >
          <SpinningSymbol className="size-[40px]" />
          <p className="text-[14px] text-zinc-500">대화를 불러오는 중…</p>
        </div>
      ) : hasConversation ? (
        <div className="flex min-h-0 w-full flex-1 flex-col pt-[16px] sm:pt-[24px] sm:pb-[8px]">
          <HomeChat
            modeToggle={<ModeToggle value={mode} onChange={setMode} />}
          />
        </div>
      ) : (
        <div className="flex w-full flex-1 flex-col items-start justify-start py-[24px] sm:items-center sm:justify-center sm:py-[40px]">
          {/* 아이콘·제목·부제 — 두 모드를 같은 칸에 겹쳐 두고 옆으로 밀어 바꾼다(ModeLayer).
              밀리는 부분은 잘라 가로 스크롤을 막되, 아이콘 그림자가 잘리지 않게 양옆을 16px 넓혀 자른다. */}
          <div className="-mx-[16px] grid overflow-x-clip px-[16px] sm:justify-items-center">
            {(["ai", "search"] as const).map((m) => (
              <ModeLayer
                key={m}
                active={mode === m}
                side={m === "ai" ? "left" : "right"}
              >
                {/* 모바일은 아이콘 옆에 제목·부제를 두고, 데스크톱은 세로로 가운데 쌓는다. */}
                <div className="flex items-center gap-[12px] sm:flex-col sm:gap-0">
                  {m === "search" ? (
                    // 돋보기는 옆 부제(#888)와 어울리는 연한 회색.
                    <SearchDuotoneIcon className="size-[36px] shrink-0 text-tone-8c8c94 sm:size-[70px]" />
                  ) : (
                    <MixieIcon className="size-[36px] shrink-0 sm:size-[70px] drop-shadow-[0_4px_12px_rgba(163,59,209,0.2)]" />
                  )}
                  <div className="flex flex-col sm:items-center">
                    {m === mode ? (
                      <h1 className={TITLE_CLASS}>{TITLE[m]}</h1>
                    ) : (
                      <p className={TITLE_CLASS}>{TITLE[m]}</p>
                    )}
                    <p className="text-left text-[15px] leading-[22px] text-tone-888888 sm:mt-[12px] sm:text-center sm:text-base">
                      {SUBTITLE[m]}
                    </p>
                  </div>
                </div>
              </ModeLayer>
            ))}
          </div>

          {/* 모바일은 입력바가 남는 세로 공간을 채운다(최소 180px). */}
          <div className="mt-[20px] flex w-full justify-center max-sm:min-h-[180px] max-sm:flex-1">
            <AiSearchBox
              value={query}
              onValueChange={setQuery}
              mode={mode}
              onModeChange={setMode}
              onAiSubmit={(text) => chat.submit(text, { allowShort: true })}
            />
          </div>

          {/* 입력바 아래 — AI(안내 + 추천 질문)와 검색(추천 지역·매체)을 같은 칸에 겹쳐 둔다.
              칸 높이가 늘 둘 중 큰 쪽이라 모드를 바꿔도 입력바가 움직이지 않는다.
              모바일은 자르는 영역을 화면 끝까지 넓힌다(-mx·px 20px) — 칩 목록(ScrollShadow)이 화면 끝까지
              붙어 있어, 본문 폭에서 자르면 좌우 흐림(24px)이 거의 다 잘려 칩이 뚝 끊겨 보였다. */}
          <div className="mt-[10px] grid w-full max-w-[860px] overflow-x-clip max-sm:-mx-[20px] max-sm:w-auto max-sm:self-stretch max-sm:px-[20px] sm:mt-[20px] sm:justify-items-center">
            <ModeLayer
              active={mode === "ai"}
              side="left"
              className="flex w-full flex-col sm:items-center"
            >
              <p className="max-w-[860px] text-left text-xs text-[#64748b] max-sm:text-[13px] max-sm:leading-[18px] sm:text-center">
                {/* 모바일은 좌측 패널이 없고 하단 탭 바 가운데 AI 믹시로 연다. */}
                <span className="flex items-start gap-[4px] sm:hidden">
                  {/* 글자(13px/18px) 첫 줄 가운데에 맞춰 2px 내린다. */}
                  <InfoIcon
                    aria-hidden
                    className="mt-[2px] size-[14px] shrink-0"
                  />
                  아래 AI 믹시에서 언제든 대화를 이어갈 수 있습니다.
                </span>
                <span className="hidden items-start gap-[4px] sm:inline-flex">
                  {/* 글자(12px/16px) 첫 줄 가운데에 맞춰 1px 내린다. */}
                  <InfoIcon
                    aria-hidden
                    className="mt-[1px] size-[14px] shrink-0"
                  />
                  AI 믹시 채팅은 좌측 패널 및 상세 매체 탐색 과정에서도
                  지속적으로 지원됩니다.
                </span>
              </p>
              <section className="mt-[20px] w-full max-w-[860px] text-left sm:mt-[28px] sm:text-center">
                <h2 className="text-[15px] font-semibold text-black sm:hidden">
                  추천 질문
                </h2>
                {/* 스크롤 틀이 flex여야 오른쪽 여백까지 넘겨 볼 수 있다(모바일). */}
                <ScrollShadow
                  orientation="horizontal"
                  hideScrollBar
                  size={24}
                  className={`${SUGGESTION_SCROLL_CLASS} max-sm:flex sm:mt-0`}
                >
                  <ul className={SUGGESTION_LIST_CLASS}>
                    {SUGGESTIONS.map((suggestion) => (
                      <li key={suggestion} className={SUGGESTION_ITEM_CLASS}>
                        <Button
                          variant="outline"
                          size="sm"
                          className={SUGGESTION_CHIP_CLASS}
                          onPress={() => setQuery(suggestion)}
                        >
                          {suggestion}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </ScrollShadow>
              </section>
            </ModeLayer>
            <ModeLayer
              active={mode === "search"}
              side="right"
              className="flex w-full flex-col sm:items-center"
            >
              <div className="flex w-full max-w-[860px] flex-col gap-[20px]">
                {SEARCH_SUGGESTIONS.map(({ title, items, rows }) => {
                  const half = Math.ceil(items.length / 2);
                  const itemRows =
                    rows === 2
                      ? [items.slice(0, half), items.slice(half)]
                      : [items];
                  return (
                    <section
                      key={title}
                      className="w-full text-left sm:text-center"
                    >
                      <h2 className="text-sm font-semibold text-black max-sm:text-[15px]">
                        {title}
                      </h2>
                      <ScrollShadow
                        orientation="horizontal"
                        hideScrollBar
                        size={24}
                        className={SEARCH_SUGGESTION_ROWS_CLASS}
                      >
                        {itemRows.map((row) => (
                          <ul
                            key={row[0]}
                            className={SEARCH_SUGGESTION_ROW_CLASS}
                          >
                            {row.map((item) => (
                              <li
                                key={item}
                                className={SEARCH_SUGGESTION_ITEM_CLASS}
                              >
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className={SEARCH_SUGGESTION_CHIP_CLASS}
                                  onPress={() => setQuery(item)}
                                >
                                  {item}
                                </Button>
                              </li>
                            ))}
                          </ul>
                        ))}
                      </ScrollShadow>
                    </section>
                  );
                })}
              </div>
            </ModeLayer>
          </div>
        </div>
      )}

      {/* 아래에 콘텐츠가 더 있다는 표시 — 대화 중에도 유지한다. 지금은 숨김(SHOW_SCROLL_HINT). */}
      {SHOW_SCROLL_HINT && (
        <div
          aria-hidden
          className={`flex shrink-0 flex-col items-center gap-[2px] text-tone-888888 ${
            hasConversation ? "mt-[12px]" : ""
          }`}
        >
          <ScrollMouseIcon className="size-[18px] sm:size-[24px]" />
          {/* 지금까지 보이던 그대로 8×9px(아이콘이 크기 지정을 무시해 원본 크기로 보였다). 색은 위 #888. */}
          <ChevronDoubleDownIcon className="h-[9px] w-[8px]" />
        </div>
      )}
    </div>
  );
}
