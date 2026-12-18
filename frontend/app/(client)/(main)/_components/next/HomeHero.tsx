"use client";

import { Button } from "@heroui/react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AddToProposalModal } from "@/components/common/AddToProposalModal";
import { MediaDetailModal } from "@/components/common/MediaDetailModal";
import { MediaThumbnail } from "@/components/common/MediaThumbnail";
import { useOpenPartners } from "@/components/common/PartnersAccessNotice";
import { InfoIcon, Logo, MixieIcon } from "@/components/icons";
import { useMe } from "@/hooks/auth";
import { useFavoriteIds } from "@/hooks/favorites";
import { useFixedMediaInfinite, type MediaCardRow } from "@/hooks/media";
import { isDraftProposal, useMyProposals } from "@/hooks/proposals";
import { formatAdFee } from "@/lib/media";
import { PARTNERS_MEDIA_CATEGORY } from "@/lib/partners";
import { cn } from "@/lib/utils";

import { AiSearchBox } from "../AiSearchBox";
import type { Mode } from "../ModeToggle";

const TITLE: Record<Mode, [string, string]> = {
  ai: ["어디에 광고할지", "믹시에게 질문"],
  search: ["찾는 매체", "바로 검색"],
};

const SUBTITLE: Record<Mode, string> = {
  ai: "지역 · 예산 · 타겟을 적으면 맞는 옥외광고 매체를 골라 드립니다.",
  search: "지역이나 매체 이름을 넣으면 매체 찾기에서 바로 보여 드립니다.",
};

/** 큰 제목 — 앞줄은 먹색, 뒷줄은 옅은 회색(두 톤). */
const HERO_TITLE =
  "text-[36px] leading-[1.12] font-semibold tracking-[-0.04em] text-black sm:text-[64px] sm:leading-[1.05]";

/** 카드 모양 — 곡률 20px. */
const CARD_SHAPE =
  "group relative flex flex-col overflow-hidden rounded-[20px] p-[24px] sm:p-[28px]";
/** 카드 공통 — 유리(옅은 가장자리 + 짧은 그림자). 올리면 불투명해지며 살짝 떠오른다. */
const CARD = `${CARD_SHAPE} ui-glass ui-glass-hover hover:-translate-y-[2px]`;

/** 카드의 화살표 칸(모서리 12px) — 올리면 메인 색(보라)으로 차오른다. accent(콜라보 카드)는 처음부터 보라. */
function ArrowDot({ accent = false }: { accent?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-[40px] shrink-0 items-center justify-center rounded-[12px] transition-colors duration-300",
        accent
          ? "bg-primary-500 text-white group-hover:bg-primary-600"
          : "bg-black/[0.05] text-black group-hover:bg-primary-500 group-hover:text-white dark:bg-white/10",
      )}
    >
      <ArrowUpRight className="size-[18px]" strokeWidth={1.8} />
    </span>
  );
}

/** 카드 머리 — 작은 이름표 + 두 톤 제목. */
function CardHead({
  eyebrow,
  title,
  sub,
  accent = false,
}: {
  eyebrow: string;
  title: string;
  sub?: string;
  /** 이름표를 보라로(콜라보 카드). */
  accent?: boolean;
}) {
  return (
    <div className="flex flex-col gap-[10px]">
      <span
        className={cn(
          "text-[13px] font-medium",
          accent ? "text-primary-600" : "text-gray-500",
        )}
      >
        {eyebrow}
      </span>
      <p
        className="text-[26px] leading-[1.15] font-semibold tracking-[-0.035em] text-black sm:text-[30px]"
      >
        {title}
        {sub && (
          <>
            <br />
            <span className="text-gray-400">
              {sub}
            </span>
          </>
        )}
      </p>
    </div>
  );
}

/** 매체 찾기 카드의 그림 — 점 격자 위에 핀 몇 개. 지도를 그대로 그리지 않고 "지도에서 고른다"는 느낌만. */
function MapSketch() {
  const pins = [
    { left: "22%", top: "58%", size: 10 },
    { left: "46%", top: "34%", size: 14, pulse: true },
    { left: "68%", top: "62%", size: 10 },
    { left: "80%", top: "28%", size: 8 },
  ];
  return (
    <div
      aria-hidden
      className="relative mt-[28px] min-h-[150px] flex-1 overflow-hidden rounded-[14px] bg-black/[0.03] [background-image:radial-gradient(circle,rgb(0_0_0/0.12)_1px,transparent_1.2px)] [background-size:14px_14px] dark:bg-white/[0.04] dark:[background-image:radial-gradient(circle,rgb(255_255_255/0.12)_1px,transparent_1.2px)] sm:min-h-[190px]"
    >
      {/* 길 — 판을 가로지르는 옅은 곡선 두 줄. */}
      <svg
        viewBox="0 0 400 190"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full text-black/[0.08] dark:text-white/[0.1]"
      >
        <path
          d="M-10 140 C 90 120, 140 40, 240 60 S 380 120, 420 70"
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M60 -10 C 90 60, 150 120, 140 200"
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
      {pins.map((pin) => (
        <span
          key={pin.left}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: pin.left, top: pin.top }}
        >
          {pin.pulse && (
            <span className="absolute inset-0 -m-[10px] animate-ping rounded-full bg-primary-500/20 [animation-duration:2.4s]" />
          )}
          <span
            className="relative block rounded-full bg-primary-500 ring-4 ring-surface"
            style={{ width: pin.size, height: pin.size }}
          />
        </span>
      ))}
    </div>
  );
}

/** 숫자 카드(기획안 · 관심 매체) — 큰 숫자 + 설명. 비회원 · 불러오는 중엔 숫자 대신 안내. */
function CountCard({
  href,
  eyebrow,
  count,
  unit,
  note,
  className,
}: {
  href: string;
  eyebrow: string;
  count: number | null;
  unit: string;
  note: string;
  className?: string;
}) {
  return (
    <Link href={href} className={cn(CARD, "justify-between", className)}>
      <span className="text-[13px] font-medium text-gray-500">{eyebrow}</span>
      <div className="mt-[28px] flex items-end justify-between gap-[12px]">
        <div className="flex flex-col gap-[6px]">
          <p className="flex items-baseline gap-[6px] text-black">
            <span className="text-[52px] leading-none font-semibold tracking-[-0.05em]">
              {count ?? "–"}
            </span>
            <span className="text-[15px] text-gray-500">{unit}</span>
          </p>
          <span className="text-[13px] text-gray-500">{note}</span>
        </div>
        <ArrowDot />
      </div>
    </Link>
  );
}

/** 사진 없는 매체 — 점 무늬 판에 카테고리 이름. 흐린 로고보다 무엇인지 먼저 읽히게. */
function NoPhoto({ label }: { label: string }) {
  return (
    <div className="flex aspect-[4/3] w-full flex-col justify-between rounded-[14px] bg-black/[0.04] p-[18px] [background-image:radial-gradient(circle,rgb(0_0_0/0.1)_1px,transparent_1.2px)] [background-size:12px_12px] transition-colors duration-300 group-hover:bg-black/[0.07] dark:bg-white/[0.05] dark:[background-image:radial-gradient(circle,rgb(255_255_255/0.1)_1px,transparent_1.2px)]">
      <Logo className="size-[22px] opacity-40" />
      <span className="text-[28px] leading-none font-medium tracking-[-0.04em] text-gray-400">
        {label}
      </span>
    </div>
  );
}

/** 인기 매체 카드 한 장 — 사진(4:3) · 이름 · 주소 · 광고비 알약. 누르면 매체 정보 창. */
function PopularCard({
  row,
  onOpen,
}: {
  row: MediaCardRow;
  onOpen: (id: string) => void;
}) {
  const photo = row.thumbnailUrl ?? row.images[0];
  return (
    // HeroUI 버튼 기본 모양(크기 · 가운데 정렬 · 글자 · 바탕 · 누를 때 줄어듦 · 아이콘 여백)을 끄고 격자 칸을 채우는 카드 그대로.
    <Button
      variant="ghost"
      onPress={() => onOpen(row.id)}
      className="group flex h-auto w-auto min-w-0 transform-none flex-col items-stretch justify-start gap-[14px] bg-transparent px-0 text-left font-[weight:inherit] leading-[inherit] whitespace-normal text-inherit [&_svg]:m-0 [&_svg]:self-auto"
    >
      {photo ? (
        <MediaThumbnail
          src={photo}
          sizes="(min-width: 1024px) 280px, 50vw"
          className="aspect-[4/3] w-full rounded-[14px]"
          imageClassName="group-hover:scale-[1.04]"
          fallback={<NoPhoto label={row.categoryLarge ?? "매체"} />}
        />
      ) : (
        <NoPhoto label={row.categoryLarge ?? "매체"} />
      )}
      <div className="flex items-start justify-between gap-[10px] px-[4px]">
        <div className="flex min-w-0 flex-col gap-[4px]">
          <span className="truncate text-[15px] font-semibold text-black">
            {row.name}
          </span>
          <span className="truncate text-[13px] text-gray-500">
            {row.address ?? row.categorySmall ?? row.categoryLarge ?? ""}
          </span>
        </div>
        <span className="shrink-0 rounded-[8px] bg-black/[0.05] px-[10px] py-[5px] text-[12px] font-semibold whitespace-nowrap text-black dark:bg-white/10">
          {formatAdFee(row.minAdvertisementFeeKrw)}
        </span>
      </div>
    </Button>
  );
}

/**
 * 지금 많이 보는 매체 — 광고비가 정해진 매체의 인기순 첫 4개. 콜라보 매장은 빼고(별도 문의라 이미 빠지지만 한 번 더),
 * 사진이 있는 매체를 먼저 고른다.
 */
function PopularMedia() {
  const { data, isLoading } = useFixedMediaInfinite({
    sort: "popular",
    excludePriceInquiry: true,
  });
  const rows = (data?.pages[0]?.items ?? [])
    .filter(
      (row) => !row.partners && row.categoryLarge !== PARTNERS_MEDIA_CATEGORY,
    )
    .sort(
      (a, b) =>
        Number(!!(b.thumbnailUrl ?? b.images[0])) -
        Number(!!(a.thumbnailUrl ?? a.images[0])),
    )
    .slice(0, 4);
  const [openId, setOpenId] = useState<string | null>(null);
  const [addId, setAddId] = useState<{
    mediaId: string;
    planNo?: number;
    options?: { months: number; productionCount: number };
  } | null>(null);

  if (!isLoading && rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-[24px]">
      <div className="flex items-end justify-between gap-[16px]">
        <h2 className="text-[26px] leading-[1.2] font-semibold tracking-[-0.035em] text-black sm:text-[32px]">
          지금 많이 보는 매체
          <span className="text-gray-400"> · 인기순</span>
        </h2>
        <Link
          href="/fixed"
          className="flex h-[40px] shrink-0 items-center gap-[6px] rounded-[17px] px-[16px] text-[14px] font-medium text-gray-600 transition-colors hover:bg-black/[0.05] hover:text-black dark:hover:bg-white/[0.07]"
        >
          전체 보기
          <ArrowRight className="size-[15px]" strokeWidth={1.8} />
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-x-[16px] gap-y-[28px] lg:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex flex-col gap-[14px]">
                <div className="aspect-[4/3] w-full animate-pulse rounded-[14px] bg-black/[0.05] dark:bg-white/[0.06]" />
                <div className="h-[16px] w-2/3 animate-pulse rounded-full bg-black/[0.05] dark:bg-white/[0.06]" />
              </div>
            ))
          : rows.map((row) => (
              <PopularCard key={row.id} row={row} onOpen={setOpenId} />
            ))}
      </div>
      {openId && (
        <MediaDetailModal
          mediaId={openId}
          onClose={() => setOpenId(null)}
          onAddProposal={(mediaId, planNo, options) =>
            setAddId({ mediaId, planNo, options })
          }
        />
      )}
      {addId && (
        <AddToProposalModal
          mediaId={addId.mediaId}
          planNo={addId.planNo}
          options={addId.options}
          onClose={() => setAddId(null)}
        />
      )}
    </section>
  );
}

/** 바로 가기 카드 묶음 — 매체 찾기(크게) · 기획안 · 관심 매체 · 콜라보(먹색) · 문의. */
function Shortcuts() {
  const { data: me } = useMe();
  const { data: proposals } = useMyProposals();
  const { data: favoriteIds } = useFavoriteIds();
  const openPartners = useOpenPartners();
  const drafts = (proposals ?? []).filter((p) => isDraftProposal(p.status));

  return (
    <section className="grid grid-cols-1 gap-[16px] md:grid-cols-12">
      <Link href="/fixed" className={cn(CARD, "md:col-span-6 md:row-span-2")}>
        <div className="flex items-start justify-between gap-[16px]">
          <CardHead eyebrow="매체 찾기" title="지도에서" sub="매체 선택" />
          <ArrowDot />
        </div>
        <MapSketch />
        <p className="pt-[20px] text-[14px] leading-[1.6] text-gray-500">
          유동인구 · 실시간 인구 · 도로 현황을 겹쳐 보며 자리를 고를 수 있습니다.
        </p>
      </Link>

      <CountCard
        href="/proposals"
        eyebrow="기획안"
        count={proposals ? proposals.length : null}
        unit="개"
        note={
          drafts.length > 0
            ? `작성 중 ${drafts.length}개`
            : "매체를 담으면 기획안이 만들어집니다"
        }
        className="md:col-span-3"
      />
      <CountCard
        href="/favorites"
        eyebrow="관심 매체"
        count={me ? (favoriteIds?.length ?? null) : null}
        unit="개"
        note={
          me ? "하트를 누른 매체가 모입니다" : "로그인하면 모아 둘 수 있습니다"
        }
        className="md:col-span-3"
      />

      {/* 콜라보 — 새 탭으로 여는 다른 서비스라 옅은 보라 카드로 한 번 끊는다(어두운 판은 홈 전체를 무겁게 보이게 한다). */}
      <a
        href="/partners"
        target="_blank"
        rel="noopener"
        onClick={(e) => {
          e.preventDefault();
          openPartners();
        }}
        className={cn(
          CARD_SHAPE,
          "justify-between bg-gradient-to-br from-primary-100 to-primary-50 [box-shadow:var(--ui-glass-edge),var(--ui-glass-shadow)] transition-[translate,box-shadow] duration-300 ease-out hover:-translate-y-[2px] hover:[box-shadow:var(--ui-glass-edge),var(--ui-glass-shadow-hover)] md:col-span-4",
        )}
      >
        <CardHead eyebrow="새 서비스" title="콜라보" sub="매장과 브랜드를 잇는 광고" accent />
        <div className="mt-[28px] flex items-end justify-between gap-[12px]">
          <span className="text-[13px] text-gray-500">새 탭에서 열림</span>
          <ArrowDot accent />
        </div>
      </a>
      <Link
        href="/contact"
        className={cn(CARD, "justify-between md:col-span-2")}
      >
        <div className="flex items-start justify-between gap-[8px]">
          <span className="text-[13px] font-medium text-gray-500">
            문의하기
          </span>
          <ArrowDot />
        </div>
        <p className="mt-[28px] text-[20px] leading-[1.3] font-semibold tracking-[-0.03em] text-black">
          도움이 필요하십니까?
        </p>
      </Link>
    </section>
  );
}

/** 홈 아래 묶음(바로 가기 카드 · 지금 많이 보는 매체) — 실제 내용이 준비될 때까지 숨긴다. */
const SHOW_HOME_SECTIONS = false;

/**
 * 새 UI 홈 — 대화를 시작하기 전 첫 화면. HomeContent가 상태(검색어 · 모드 · 가이드)를 쥐고 넘긴다.
 * 위: 이름표 · 두 톤 큰 제목 · 입력창 · 추천 알약. 아래: 바로 가기 카드 묶음 · 지금 많이 보는 매체(SHOW_HOME_SECTIONS).
 * 대화가 시작되면 HomeContent가 지금 UI와 같은 대화 화면으로 바꾼다.
 */
export function HomeHero({
  mode,
  onModeChange,
  query,
  onQueryChange,
  onAiSubmit,
  suggestions,
  searchSuggestions,
}: {
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  query: string;
  onQueryChange: (value: string) => void;
  onAiSubmit: (text: string) => void;
  suggestions: string[];
  searchSuggestions: string[];
}) {
  const [line1, line2] = TITLE[mode];
  const chips = mode === "ai" ? suggestions : searchSuggestions;
  // AI ↔ 검색을 바꾸면 제목 · 설명과 추천 알약이 한 몸처럼 같은 때 옆으로 밀려 들어온다(흐려지기 없이,
  // 토글 순서대로 검색은 오른쪽, AI는 왼쪽에서). 처음 열 때는 그냥 서서히 나타난다.
  const [switched, setSwitched] = useState(false);
  const changeMode = (next: Mode) => {
    if (next !== mode) setSwitched(true);
    onModeChange(next);
  };
  const enter = !switched
    ? "animate-[admix-fade-in_300ms_ease-out]"
    : mode === "search"
      ? "animate-[admix-slide-from-right_380ms_cubic-bezier(0.25,1,0.5,1)]"
      : "animate-[admix-slide-from-left_380ms_cubic-bezier(0.25,1,0.5,1)]";

  return (
    // 한국어는 낱말 중간에서 끊지 않는다(break-keep) — 좁은 카드에서 "광 / 고"처럼 갈리지 않게.
    <div className="flex min-h-full flex-col break-keep">
      <section className="mx-auto flex w-full max-w-[1180px] flex-col overflow-x-clip px-[20px] pt-[28px] pb-[48px] sm:px-[56px] sm:pt-[72px] sm:pb-[72px]">
        <span className="ui-glass inline-flex w-fit items-center gap-[8px] rounded-[17px] py-[6px] pr-[14px] pl-[10px] text-[13px] font-medium text-gray-600">
          <MixieIcon className="size-[15px]" />
          AI 믹시 · 옥외광고 추천
        </span>
        {/* 모드를 바꾸면 key로 다시 그려 enter 애니메이션을 한 번 더 돈다. */}
        <div key={mode} className={cn(enter, "motion-reduce:animate-none")}>
          <h1 className={cn("mt-[20px] sm:mt-[28px]", HERO_TITLE)}>
            {line1}
            <br />
            <span className="text-gray-400">{line2}</span>
          </h1>
          <p className="mt-[16px] max-w-[460px] text-[15px] leading-[1.6] text-gray-500 sm:mt-[20px] sm:text-[16px]">
            {SUBTITLE[mode]}
          </p>
        </div>

        <div className="mt-[28px] w-full max-w-[860px] sm:mt-[44px]">
          <AiSearchBox
            value={query}
            onValueChange={onQueryChange}
            mode={mode}
            onModeChange={changeMode}
            onAiSubmit={onAiSubmit}
          />
        </div>

        {/* AI 믹시 안내 — AI일 때만 보이고, 검색일 땐 자리만 남겨 아래 알약이 위아래로 움직이지 않게 한다.
            휴대폰은 왼쪽 패널이 없어 아래 탭 바의 AI 믹시로 안내한다. */}
        <p
          key={`hint-${mode}`}
          aria-hidden={mode !== "ai"}
          className={cn(
            "mt-[12px] max-w-[860px] text-[12px] leading-[16px] text-gray-500 max-sm:text-[13px] max-sm:leading-[18px] motion-reduce:animate-none",
            mode === "ai" ? enter : "invisible",
          )}
        >
          <span className="flex items-start gap-[4px] sm:hidden">
            <InfoIcon aria-hidden className="mt-[2px] size-[14px] shrink-0" />
            아래 AI 믹시에서 언제든 대화를 이어갈 수 있습니다.
          </span>
          <span className="hidden items-start gap-[4px] sm:inline-flex">
            <InfoIcon aria-hidden className="mt-[1px] size-[14px] shrink-0" />
            AI 믹시 채팅은 좌측 패널 및 상세 매체 탐색 과정에서도 지속적으로 지원됩니다.
          </span>
        </p>

        <ul
          key={`chips-${mode}`}
          className={cn("mt-[14px] flex max-w-[860px] flex-wrap gap-[8px] motion-reduce:animate-none", enter)}
        >
          {chips.map((chip) => (
            <li key={chip} className="max-w-full">
              {/* 추천 문장 칩 — 칩 곡률(17px)과 같게. 글이 길면 두 줄로 내려가서 justify-start · text-left라 공통 곡률(ui-next.css)이 빠진다. */}
              <Button
                variant="ghost"
                onPress={() => onQueryChange(chip)}
                className="ui-glass ui-glass-hover flex h-auto min-h-[36px] w-auto max-w-full transform-none items-center justify-start rounded-[17px] bg-transparent px-[14px] py-[7px] text-left text-[13px] leading-[1.4] font-[weight:inherit] whitespace-normal text-gray-600 hover:text-black"
              >
                {chip}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {SHOW_HOME_SECTIONS && (
        <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-[64px] px-[20px] pb-[72px] sm:px-[56px] sm:pb-[96px]">
          <Shortcuts />
          <PopularMedia />
        </div>
      )}
    </div>
  );
}
