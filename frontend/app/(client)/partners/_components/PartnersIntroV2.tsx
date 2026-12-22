"use client";

import { Button } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Image from "next/image";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  ArrowDownIcon,
  ChevronDoubleDownIcon,
  ScrollMouseIcon,
} from "@/components/icons";
import { MaskIcon } from "@/components/common/MaskIcon";
import { api } from "@/lib/api";
import { COLLAB_SCOPE_ITEMS } from "@/lib/partners";
import { cn } from "@/lib/utils";

import {
  BackToTop,
  CTA_BUTTON_RESET,
  CtaArrow,
  ctaClass,
  FORMAT_COPY,
  H2,
  ImageSlot,
  LEAD,
  Reveal,
  scrollBehavior,
  StartActions,
  StartBand,
  useCollabStart,
  useReveal,
} from "./landingKit";
import {
  ADMIX_PART,
  FLOW,
  FLOW_SIDES,
  FlowCell,
  flowCovered,
  FlowLabel,
  flowNo,
  FormatActions,
  useRequestStart,
} from "./PartnersLanding";

/*
 * 콜라보 소개 둘째 판(/partners/intro) — 브랜드가 admix 콜라보를 쓰는 이유를 앞세운 소개.
 * 위에서 아래로: 첫 화면(보라 바탕을 꽉 채운 글 + 흐린 사진 위 admix 카드, 아래 스크롤 표시) → 콜라보 구성
 *   → 쓰는 이유(직접 진행 → admix 카드 다섯 장) → 협업 매장 수(스크롤하면 숫자가 올라감) + 성수 일대 지도에 협업 매장 점
 *   → 진행 방식 → 지금 시작 띠 → 맨 위로. admix가 맡는 일은 첫 화면 카드 · 쓰는 이유 admix 판에서만 보여 준다(따로 구역 없음).
 * 콜라보 구성 · 진행 방식 · 지금 시작 · 첫 화면 카드 이름(ADMIX_PART)은 첫 판(PartnersLanding)의 것을 그대로 가져온다.
 * 말투는 첫 판과 같다 — 제목은 명사로 맺고 설명은 합니다체, 이 화면 용어는 브랜드 · 매장. 숫자는 협업 매장 수만 쓴다.
 */

/** 협업 매장 수 — 화면에 고정한 값. 매장 수가 바뀌면 여기만 고친다. 지도 점은 서버의 실제 협업 확정 매장 좌표. */
const PARTNER_STORE_COUNT = 54;
/**
 * 성수동 카페 판(소개 3) — 지도 범위(서울숲 · 뚝섬 · 성수) 안 협업 매장과 영업 기록 카페(매장과 이어진 줄 · 폐업 뺌)를 합친 수.
 * 운영 숫자를 세어 넣은 고정값이라 바뀌면 여기만 고친다. 지도 점은 서버 좌표.
 */
export const SEONGSU_CAFE_COUNT = 147;

const FORMATS_ID = "partners-intro-formats";

/** 이 화면의 체크 — 첫 화면 카드 · 쓰는 이유 · 협업 매장 정보 모두 같은 초록 square-check. */
const CHECK_ICON = "/icons/square-check.svg";
/** 쓰는 이유 "직접 진행하면" 판의 X — square-check와 같은 둥근 네모(회색). */
const X_ICON = "/icons/square-x.svg";

function scrollToSection(id: string) {
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
}

/**
 * 구역 머리 작은 이름(콜라보 구성 · 진행 방식 …) — 첫 판의 보라 대신 회색. 아래 제목 둘째 줄이 보라라 같은 색이 겹치지 않게.
 * 협업 매장 머리("admix 협업 매장")도 같은 색(EYEBROW_TEXT).
 */
const EYEBROW_TEXT = "font-semibold text-gray-500";

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <span
      className={cn(
        "mb-[12px] block text-[14px] sm:mb-[16px] sm:text-[15px]",
        EYEBROW_TEXT,
      )}
    >
      {children}
    </span>
  );
}

/** 구역 띠 — tint 가 있으면 본문 폭 전체에 그 바탕, 없으면 흰 바탕. 안은 1120px 본문 칸. */
export function Band({
  tint,
  className,
  children,
}: {
  tint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("w-full", tint ?? "bg-surface")}>
      <div
        className={cn(
          "mx-auto w-full max-w-[1120px] px-[16px] py-[88px] sm:px-[24px] sm:py-[136px]",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function PartnersIntroV2({ member = false }: { member?: boolean }) {
  const { collabMember, otherMember, openCategory, modal } =
    useCollabStart(member);
  const signedIn = collabMember || otherMember;
  const startRequest = useRequestStart(signedIn);
  const top = useRef<HTMLDivElement>(null);
  return (
    <div ref={top} data-partners-landing="" className="flex flex-col">
      <Hero
        onRequest={startRequest}
        onFormats={() => scrollToSection(FORMATS_ID)}
        otherMember={otherMember}
      />
      {/* 구역마다 바탕 없음 · 있음을 번갈아(있는 띠는 본문 폭 전체). 맨 위로는 모든 띠를 감싼 칸 안에서 아래에 붙는다.
          감싼 칸 바탕 = 마지막 띠 색 — 맨 위로 줄 · 아래 여백이 마지막 띠와 이어지게(바탕 없는 띠는 흰 바탕을 직접 깐다). */}
      <div className="flex flex-col bg-surface pb-[calc(32px+var(--partners-tabbar-space,0px))] sm:pb-[40px]">
        {/* 콜라보 구성이 맨 위 — 첫 화면 "콜라보 구성 보기"로 내려와도 건너뛰는 구역이 없게. */}
        <Band className="pt-[48px] sm:pt-[64px]">
          <Formats signedIn={signedIn} />
        </Band>
        <Band tint="bg-gray-50">
          <Why />
        </Band>
        <Band>
          <StoreCount />
        </Band>
        <Band tint="bg-gray-50">
          <Flow />
        </Band>
        {/* 지금 시작 띠는 바로 위 회색 띠와 바탕으로 나뉘어 위 선을 뺀다. 아래 여백은 맨 위로가 끌어올려 앉을 자리. */}
        <Band
          className="pb-[96px] sm:pb-[160px] [&_section]:border-t-0 [&_section]:pt-0"
        >
          <StartBand
            actions={
              <StartActions
                onPhoto={false}
                collabMember={collabMember}
                otherMember={otherMember}
                onChangeCategory={openCategory}
              />
            }
          />
        </Band>
        <BackToTop target={top} compact />
      </div>
      {modal}
    </div>
  );
}

/* ── 첫 화면 ─────────────────────────────────────────────────────────── */

/**
 * 본문 폭 · 보이는 높이를 꽉 채운 연보라 판 — 오른쪽 위 파랑 · 왼쪽 아래 노랑 빛이 옅게 번져 가운데서 섞이고, 아래 끝은 페이지 바탕으로 풀린다.
 * 맨 아래 가운데 스크롤 표시.
 * 왼쪽 글로고 + Collaboration · 제목 · 버튼, 오른쪽 흐린 콜라보 사진 세 장 위에 admix가 맡는 일 카드 넷이 위아래로 떠 있다.
 * xl보다 좁으면 글 아래 사진 — 제목 둘째 줄이 꺾이지 않게.
 */
function Hero({
  onRequest,
  onFormats,
  otherMember,
}: {
  onRequest: () => void;
  onFormats: () => void;
  otherMember: boolean;
}) {
  return (
    <section className="relative flex min-h-[calc(100cqh-var(--partners-tabbar-space,0px))] flex-col overflow-hidden bg-primary-100">
      <span
        aria-hidden
        className="pointer-events-none absolute -top-[200px] -right-[200px] size-[440px] rounded-full sm:-top-[260px] sm:-right-[220px] sm:size-[820px] bg-sky-200/70 blur-[160px] dark:bg-sky-400/20"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-[220px] -left-[200px] size-[440px] rounded-full sm:-bottom-[300px] sm:-left-[240px] sm:size-[820px] bg-amber-100 blur-[160px] dark:bg-amber-400/15"
      />
      {/* 아주 옅은 회색 막 — 파스텔이 하얗게 뜨지 않게 명도만 살짝 낮춘다(글 · 사진 · 카드는 위에). */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-black/[0.04] dark:hidden"
      />
      {/* 아래 끝은 색이 번지듯 페이지 바탕으로 풀린다 — 다음 구역과 경계선이 생기지 않게. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[200px] bg-linear-to-b from-transparent via-surface/55 to-surface sm:h-[280px]"
      />
      <div className="relative mx-auto grid w-full max-w-[1120px] flex-1 items-center gap-[56px] px-[16px] pt-[48px] pb-[112px] sm:px-[24px] sm:pt-[72px] xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:gap-[56px] xl:py-[112px]">
        <Reveal>
          <span className="mb-[18px] flex items-center gap-[10px] sm:mb-[24px]">
            <Image
              src="/service/admix-text-logo.svg"
              alt="admix"
              width={85}
              height={24}
              priority
              className="h-[20px] w-auto sm:h-[24px] dark:brightness-0 dark:invert"
            />
            {/* 글로고는 낮은 글자(a · m · x)가 아래쪽에 몰려 있어, 상자 가운데끼리 맞추면 글이 떠 보인다 — 살짝 내려 눈으로 가운데를 맞춘다. */}
            <span className="translate-y-[1.5px] text-[16px] leading-none font-medium tracking-[0.04em] text-gray-600 sm:translate-y-[2px] sm:text-[19px]">
              Collaboration
            </span>
          </span>
          <h1 className="text-[34px] leading-[1.3] font-bold tracking-[-0.04em] break-keep text-gray-900 sm:text-[48px] xl:text-[52px]">
            고객이 머무는 매장에서
            <br />
            <span className="text-primary">브랜드를 경험하는 콜라보</span>
          </h1>
          <p
            className={cn(
              LEAD,
              "mt-[20px] text-gray-700 sm:mt-[24px] sm:text-[17px]",
            )}
          >
            매장 모집부터 제작 · 설치, 결과 보고까지 admix가 진행합니다.
          </p>
          <div className="mt-[28px] flex flex-row flex-wrap items-center gap-[8px] sm:mt-[36px] sm:gap-[10px]">
            <Button
              variant="ghost"
              onPress={onRequest}
              className={cn(ctaClass(true, false), CTA_BUTTON_RESET)}
            >
              콜라보 의뢰하기
              <CtaArrow />
            </Button>
            <Button
              variant="ghost"
              onPress={onFormats}
              className={cn(
                ctaClass(false, false),
                CTA_BUTTON_RESET,
                "border-transparent",
              )}
            >
              콜라보 구성 보기
              <CtaArrow />
            </Button>
          </div>
          {otherMember && (
            <p className="mt-[14px] text-[13px] leading-[1.6] break-keep text-gray-600">
              콜라보는 브랜드 · 매장 회원만 이용할 수 있습니다.
            </p>
          )}
        </Reveal>
        <HeroPhotos />
      </div>
      <Button
        variant="ghost"
        isIconOnly
        onPress={onFormats}
        aria-label="아래로 스크롤"
        className="absolute bottom-[20px] left-1/2 flex h-auto w-auto -translate-x-1/2 cursor-pointer transform-none bg-transparent text-gray-600 transition-colors hover:text-primary sm:bottom-[28px] data-[hovered=true]:bg-transparent [&_svg]:m-0"
      >
        <span
          aria-hidden
          className="flex animate-[partners-scroll-bob_1.6s_ease-in-out_infinite] flex-col items-center gap-[2px] motion-reduce:animate-none"
        >
          <ScrollMouseIcon className="size-[28px] sm:size-[32px] [&_path]:stroke-current [&_path:first-child]:fill-current" />
          <ChevronDoubleDownIcon className="h-[11px] w-[10px] sm:h-[13px] sm:w-[12px]" />
        </span>
      </Button>
    </section>
  );
}

/**
 * 사진 위에 떠 있는 카드 — admix가 맡는 일 넷(첫 판 ADMIX_PART 이름). 자리는 사진 묶음 기준(휴대폰은 안쪽으로).
 * float — 위아래로 뜨는 움직임을 카드마다 어긋나게 시작한다.
 */
const HERO_TAGS: { at: string; float: string }[] = [
  { at: "top-[6%] left-[2%] sm:-left-[28px]", float: "0s" },
  { at: "top-[34%] right-[2%] sm:-right-[28px]", float: "-1.2s" },
  { at: "bottom-[30%] left-[6%] sm:-left-[12px]", float: "-2.4s" },
  { at: "bottom-[5%] right-[4%] sm:-right-[8px]", float: "-3.6s" },
];

/**
 * 사진 세 장 — 왼쪽 세로 한 장이 오른쪽 정사각형 두 장 높이를 채운다. 사진은 흐리게(뒤 배경 역할), 그 위 admix 카드가 주인공.
 */
function HeroPhotos() {
  const photos = [
    { src: FORMAT_COPY.print.image, className: "row-span-2" },
    {
      src: FORMAT_COPY.supplies.image,
      position: FORMAT_COPY.supplies.position,
      className: "aspect-square",
    },
    { src: FORMAT_COPY.dp.image, className: "aspect-square" },
  ];
  return (
    <div className="relative w-full max-w-[560px] xl:max-w-none">
      <div
        aria-hidden
        className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-[10px] sm:gap-[14px]"
      >
        {photos.map((p, i) => (
          <HeroPhoto key={p.src} delay={120 + i * 120} {...p} />
        ))}
      </div>
      {ADMIX_PART.map((p, i) => (
        <HeroTag
          key={p.title}
          delay={520 + i * 140}
          float={HERO_TAGS[i].float}
          className={HERO_TAGS[i].at}
        >
          {p.title}
        </HeroTag>
      ))}
    </div>
  );
}

function HeroPhoto({
  src,
  position,
  className,
  delay,
}: {
  src: string;
  position?: string;
  className: string;
  delay: number;
}) {
  const [revealRef, reveal] = useReveal<HTMLDivElement>(delay);
  return (
    <div
      ref={revealRef}
      style={reveal.style}
      className={cn(className, reveal.className)}
    >
      {/* 사진만 흐리게 — 칸 모서리는 또렷하게 두려고 안쪽 사진에 blur(살짝 키워 가장자리 번짐을 가린다) + 옅은 흰 막. */}
      <ImageSlot
        src={src}
        position={position}
        priority
        sizes="(min-width: 1024px) 300px, 50vw"
        className="size-full rounded-[20px] opacity-90 shadow-[0_24px_48px_-28px_rgba(22,19,31,0.45)] after:absolute after:inset-0 after:bg-white/25 sm:rounded-[24px] [&_img]:scale-110 [&_img]:blur-[3px] dark:after:bg-black/25"
      />
    </div>
  );
}

function HeroTag({
  delay,
  float,
  className,
  children,
}: {
  delay: number;
  float: string;
  className: string;
  children: string;
}) {
  const [revealRef, reveal] = useReveal<HTMLSpanElement>(delay);
  return (
    // 바깥은 자리 · 등장(translate), 안쪽은 위아래로 뜨는 움직임(transform) — 둘이 섞이지 않게 나눈다.
    <span
      ref={revealRef}
      style={reveal.style}
      className={cn("absolute", reveal.className, className)}
    >
      <span
        style={{ animationDelay: float }}
        className="flex animate-[partners-float_4.8s_ease-in-out_infinite] items-center gap-[10px] rounded-[16px] bg-surface px-[14px] py-[11px] text-[14px] font-bold whitespace-nowrap text-gray-900 shadow-[0_18px_40px_-14px_rgba(60,36,140,0.4)] sm:px-[18px] sm:py-[14px] sm:text-[17px] motion-reduce:animate-none"
      >
        <MaskIcon
          src={CHECK_ICON}
          className="size-[22px] shrink-0 text-emerald-500 sm:size-[26px]"
        />
        {children}
      </span>
    </span>
  );
}

/* ── 쓰는 이유 ───────────────────────────────────────────────────────── */

/** 브랜드가 매장 콜라보를 직접 진행할 때 → admix 콜라보로 진행할 때 — 일 순서대로, 짧게. */
const WHY_ROWS: { label: string; self: string; admix: string }[] = [
  { label: "매장 찾기", self: "하나씩 찾아 연락", admix: "협업 매장 중에서 고르기" },
  { label: "일정 조율", self: "매장마다 일정 맞추기", admix: "매장 모집 · 일정 조율을 admix가 진행" },
  { label: "제작 · 설치 · 철수", self: "직접 보내고 설치 · 철수 확인", admix: "제작부터 설치 · 철수까지 admix가 담당" },
  { label: "결과 확인", self: "사진 받아 직접 정리", admix: "현장 사진 · 배포 수량을 보고서로 정리" },
];

/**
 * 가운데 제목 + 직접 진행하면 · admix 콜라보로 하면 전후 두 판.
 */
export function Why() {
  return (
    <section>
      <Reveal className="mx-auto flex max-w-[640px] flex-col items-center text-center">
        <Eyebrow>admix 콜라보를 쓰는 이유</Eyebrow>
        <h2 className={H2}>
          여러 매장과 하는 콜라보,
          <br />
          <span className="text-primary">의뢰 한 번으로 진행</span>
        </h2>
        <p className={cn(LEAD, "mt-[16px] sm:mt-[20px]")}>
          찾고 맞추는 일은 admix가 맡습니다.
        </p>
      </Reveal>
      <WhyBeforeAfter />
    </section>
  );
}

/**
 * 전후 두 판. 왼쪽 회색 판 "직접 진행하면"(회색 X · 옅은 글), 오른쪽 흰 판 "admix 콜라보로 하면"(검정 체크 · 진한 글).
 * 두 판 경계에 검정 원 화살표가 걸친다(휴대폰은 위아래로 쌓고 화살표는 아래 방향).
 */
function WhyBeforeAfter() {
  return (
    <Reveal className="relative mx-auto mt-[40px] flex max-w-[980px] flex-col sm:mt-[64px] lg:grid lg:grid-cols-2 lg:gap-[16px]">
      <div className="rounded-[28px] bg-gray-100 px-[24px] pt-[28px] pb-[36px] sm:px-[36px] sm:pt-[36px] lg:pb-[36px]">
        <span className="text-[15px] font-semibold text-gray-400">
          직접 진행하면
        </span>
        <ul className="mt-[24px] flex flex-col gap-[20px]">
          {WHY_ROWS.map((r) => (
            <li key={r.label} className="flex gap-[12px]">
              <MaskIcon
                src={X_ICON}
                className="mt-[2px] size-[20px] shrink-0 text-gray-300"
              />
              {/* 일 이름이 먼저 읽히게 — 이름은 크고 굵게, 설명은 작게. */}
              <span className="min-w-0">
                <span className="block text-[17px] leading-[1.4] font-bold text-gray-500">
                  {r.label}
                </span>
                <span className="mt-[3px] block text-[14px] leading-[1.5] break-keep text-gray-400 sm:text-[15px]">
                  {r.self}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <span
        aria-hidden
        className="relative z-[1] mx-auto -my-[22px] flex size-[44px] shrink-0 items-center justify-center rounded-full bg-gray-900 text-white ring-[6px] ring-gray-50 lg:absolute lg:top-1/2 lg:left-1/2 lg:m-0 lg:-translate-x-1/2 lg:-translate-y-1/2"
      >
        <ArrowDownIcon className="size-[18px] lg:-rotate-90" />
      </span>
      <div className="rounded-[28px] bg-surface px-[24px] pt-[36px] pb-[28px] shadow-[0_30px_70px_-40px_rgba(22,19,31,0.45)] ring-1 ring-gray-100 sm:px-[36px] lg:pt-[36px] lg:pb-[36px]">
        <span className="flex items-center gap-[8px]">
          <Image
            src="/service/admix-text-logo.svg"
            alt="admix"
            width={64}
            height={18}
            className="h-[17px] w-auto dark:brightness-0 dark:invert"
          />
          <span className="translate-y-[1px] text-[15px] font-semibold text-gray-900">
            콜라보로 하면
          </span>
        </span>
        <ul className="mt-[24px] flex flex-col gap-[20px]">
          {WHY_ROWS.map((r) => (
            <li key={r.label} className="flex gap-[12px]">
              <MaskIcon
                src={CHECK_ICON}
                className="mt-[2px] size-[20px] shrink-0 text-emerald-500"
              />
              <span className="min-w-0">
                <span className="block text-[17px] leading-[1.4] font-bold text-gray-900">
                  {r.label}
                </span>
                <span className="mt-[3px] block text-[14px] leading-[1.5] font-medium break-keep text-gray-600 sm:text-[15px]">
                  {r.admix}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Reveal>
  );
}

/* ── 협업 매장 수 · 지도 ─────────────────────────────────────────────── */

/**
 * 화면에 들어오면 0부터 목표 숫자까지 올라간다(처음 빠르고 끝에서 느려짐). 한 번만. 움직임 줄이기면 바로 목표 숫자.
 * started — 지도 점도 같은 때 나타나게 넘겨준다.
 */
export function useCountUp(target: number, duration = 1600) {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [value, setValue] = useState(0);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setStarted(true);
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          setValue(target);
          return;
        }
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / duration);
          setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
          if (t < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [el, target, duration]);
  return [ref, value, started] as const;
}

/** 매장마다 보는 정보 — 매장 찾기 · 매장 정보 창에 있는 것. 제휴사 회원도 보는 페이지라 금액은 넣지 않는다. */
const STORE_INFO = [
  "매장 사진",
  "위치와 운영 시간",
  "가능한 구성",
  "좌석 규모",
];

type Point = { lat: number; lng: number };

/** 협업 확정 매장 좌표(로그인 없이) — 이름 등 다른 정보는 받지 않는다. leads면 영업 기록 카페 좌표도. */
export function useStorePoints(leads = false) {
  return useQuery({
    queryKey: ["collabStorePoints", leads],
    queryFn: () =>
      api
        .get<{ items: Point[]; leads?: Point[] }>("/partners/store-points", {
          params: leads ? { leads: true } : undefined,
        })
        .then((r) => ({ items: r.data.items, leads: r.data.leads ?? [] })),
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * 판 없이 — 왼쪽 큰 숫자(협업 매장 수) · 제목 · 설명 · 매장마다 보는 정보(2×2 옅은 칸), 오른쪽 성수 일대 지도 그림 + 협업 매장 점.
 * 왼쪽은 한 덩이로 지도 높이 가운데에 둔다(위아래 끝에 나눠 붙이면 사이가 비어 보임).
 * 숫자가 올라가는 동안 "곳"이 흔들리지 않게 최종 숫자 폭을 자리로 잡고 오른쪽에 맞춘다.
 * plus — 숫자 뒤에 "+"(이보다 많음). cafes — 성수동 카페 판: 협업 매장과 영업 기록 카페를 나누지 않고 하나로 세고, 지도에도 같은 점(조금 크게).
 * zoomed — 지도를 매장이 모인 곳으로 당겨 본다.
 */
export function StoreCount({
  plus = false,
  cafes = false,
  zoomed = false,
}: {
  plus?: boolean;
  cafes?: boolean;
  zoomed?: boolean;
}) {
  const total = cafes ? SEONGSU_CAFE_COUNT : PARTNER_STORE_COUNT;
  const [countRef, value, started] = useCountUp(total);
  const { data } = useStorePoints(cafes);
  return (
    <section
      ref={countRef}
      className="grid items-center gap-[40px] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-[64px]"
    >
      <Reveal className="flex flex-col">
        <span className={cn("block text-[15px] sm:text-[16px]", EYEBROW_TEXT)}>
          {cafes ? "성수동 카페" : "admix 협업 매장"}
        </span>
        <p className="mt-[6px] flex items-end gap-[6px] font-bold tracking-[-0.04em] text-primary">
          <span className="sr-only">
            {total}곳{plus && " 이상"}
          </span>
          <span aria-hidden className="inline-grid text-[88px] leading-none sm:text-[120px]">
            <span className="invisible col-start-1 row-start-1">{total}</span>
            <span className="col-start-1 row-start-1 text-right">{value}</span>
          </span>
          {plus && (
            <span
              aria-hidden
              className="-ml-[4px] self-center text-[56px] leading-none sm:text-[76px]"
            >
              +
            </span>
          )}
          <span
            aria-hidden
            className="pb-[10px] text-[28px] leading-none sm:pb-[16px] sm:text-[36px]"
          >
            곳
          </span>
        </p>
        <h2 className="mt-[24px] text-[24px] leading-[1.4] font-bold tracking-[-0.03em] break-keep text-gray-900 sm:text-[30px]">
          {cafes ? "admix가 연결하는 매장" : "admix가 직접 확인한 매장"}
        </h2>
        <p className={cn(LEAD, "mt-[8px] sm:mt-[10px]")}>
          {cafes
            ? "매장 찾기에서 아래 정보를 미리 볼 수 있습니다."
            : "매장마다 아래 정보를 미리 볼 수 있습니다."}
        </p>
        {/* 넷을 흘리면 마지막 하나가 혼자 떨어져, 2×2 칸으로 고정. */}
        <ul className="mt-[28px] grid max-w-[440px] grid-cols-2 gap-[8px] sm:mt-[32px]">
          {STORE_INFO.map((t) => (
            <li
              key={t}
              className="flex items-center gap-[10px] rounded-[16px] bg-gray-50 px-[14px] py-[13px] text-[14px] font-semibold break-keep text-gray-800 sm:text-[15px]"
            >
              <MaskIcon
                src={CHECK_ICON}
                className="size-[18px] shrink-0 text-emerald-500"
              />
              {t}
            </li>
          ))}
        </ul>
      </Reveal>
      <Reveal delay={120}>
        <StoreMap
          points={
            cafes
              ? [...(data?.items ?? []), ...(data?.leads ?? [])]
              : (data?.items ?? [])
          }
          cafes={cafes}
          zoomed={zoomed}
          shown={started}
        />
      </Reveal>
    </section>
  );
}

/*
 * 지도 그림 — 성동구 서울숲 · 뚝섬 · 성수 일대. 위도 · 경도를 그대로 평면에 옮긴다(경도는 위도 37.54°의 cos 만큼 줄임).
 * 한강 · 중랑천 · 서울숲 · 큰길은 대략의 모양, 지하철역은 실제 좌표(transit_station). 범위 밖 매장은 그리지 않는다.
 * 지도처럼 — 비스듬한 골목 바둑판 · 흰 큰길(이름은 길 위) · 철길 점선 · 글자 테두리.
 */
type MapBox = { west: number; east: number; south: number; north: number };
const MAP_BOX: MapBox = { west: 127.026, east: 127.074, south: 37.528, north: 37.557 };
/**
 * 당겨 본 범위(소개 3) — 매장 점이 모인 서울숲 ~ 성수역 일대에 꼭 맞게(약 1.75배). 가로세로 비율은 MAP_BOX와 거의 같다.
 * 글자 · 선 굵기는 그대로라 실제 지도를 확대한 것처럼 길 · 블록만 커진다.
 */
const MAP_BOX_ZOOMED: MapBox = { west: 127.0375, east: 127.0651, south: 37.5357, north: 37.5523 };
const MAP_W = 640;
const COS_LAT = Math.cos((37.542 * Math.PI) / 180);

type LatLng = [number, number];

/** 범위 하나의 그림 좌표 — 위도 · 경도를 그림 위 x · y로, 선 경로로, 범위 안인지. */
function mapFrame(box: MapBox) {
  const scale = MAP_W / ((box.east - box.west) * COS_LAT);
  const project = ([lat, lng]: LatLng) =>
    [(lng - box.west) * COS_LAT * scale, (box.north - lat) * scale] as const;
  const pathOf = (pts: LatLng[], close = false) =>
    pts
      .map((p, i) => {
        const [x, y] = project(p);
        return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ") + (close ? " Z" : "");
  const inBox = ({ lat, lng }: Point) =>
    lat > box.south && lat < box.north && lng > box.west && lng < box.east;
  return {
    height: Math.round((box.north - box.south) * scale),
    project,
    pathOf,
    inBox,
  };
}
const WIDE_MAP = mapFrame(MAP_BOX);
const ZOOMED_MAP = mapFrame(MAP_BOX_ZOOMED);

const HAN_NORTH: LatLng[] = [
  [37.5395, 127.016],
  [37.5385, 127.026],
  [37.5378, 127.031],
  [37.5386, 127.038],
  [37.5388, 127.045],
  [37.5375, 127.052],
  [37.5352, 127.059],
  [37.5322, 127.065],
  [37.5296, 127.072],
  [37.527, 127.082],
];
const HAN_SOUTH: LatLng[] = [
  [37.5295, 127.016],
  [37.5288, 127.03],
  [37.529, 127.04],
  [37.5275, 127.05],
  [37.525, 127.058],
  [37.5215, 127.066],
  [37.519, 127.074],
  [37.517, 127.082],
];
const JUNGNANG: LatLng[] = [
  [37.566, 127.053],
  [37.5605, 127.0475],
  [37.5565, 127.045],
  [37.552, 127.0405],
  [37.547, 127.037],
  [37.542, 127.034],
  [37.5382, 127.0312],
];
const SEOUL_FOREST: LatLng[] = [
  [37.5478, 127.0385],
  [37.5483, 127.0423],
  [37.5463, 127.045],
  [37.5432, 127.0457],
  [37.5406, 127.0442],
  [37.5398, 127.0402],
  [37.5418, 127.0366],
  [37.5455, 127.0369],
];

/** 지하철 — 화면 밖 역은 선만 이어 그린다. */
const STATIONS: Record<string, LatLng> = {
  한양대: [37.555273, 127.043655],
  뚝섬: [37.547184, 127.047367],
  성수: [37.544581, 127.055961],
  건대입구: [37.5405795, 127.070101],
  서울숲: [37.543617, 127.044707],
  뚝섬유원지: [37.53154, 127.066704],
};
const SUBWAY_LINES: LatLng[][] = [
  // 2호선 — 왕십리 쪽에서 건대입구 너머까지
  [[37.561635, 127.037455], STATIONS.한양대, STATIONS.뚝섬, STATIONS.성수, STATIONS.건대입구, [37.5385, 127.0825]],
  // 2호선 성수지선 — 용답 쪽으로
  [STATIONS.성수, [37.561904, 127.050899]],
  // 수인분당선 — 왕십리 · 서울숲 · 압구정로데오
  [[37.561635, 127.037455], STATIONS.서울숲, [37.527381, 127.040534]],
  // 7호선 — 건대입구 · 뚝섬유원지 · 청담
  [[37.552, 127.0745], STATIONS.건대입구, STATIONS.뚝섬유원지, [37.519365, 127.05335]],
];
/** 역 이름 놓는 쪽 — 선과 겹치지 않게. */
const STATION_LABEL: Record<string, { dx: number; dy: number; anchor: "start" | "end" | "middle" }> = {
  한양대: { dx: 10, dy: 4, anchor: "start" },
  뚝섬: { dx: 0, dy: -12, anchor: "middle" },
  성수: { dx: 0, dy: -12, anchor: "middle" },
  건대입구: { dx: 0, dy: -12, anchor: "middle" },
  서울숲: { dx: 10, dy: 14, anchor: "start" },
  뚝섬유원지: { dx: 10, dy: 4, anchor: "start" },
};

/** 큰길 — 대략의 모양(지도처럼 보이게 하는 배경). 이름은 길 위에 작게. 철길과 겹치지 않게 조금씩 비켜 그린다. */
const ROADS: { name: string; pts: LatLng[]; major?: boolean }[] = [
  { name: "강변북로", major: true, pts: HAN_NORTH.map(([la, ln]) => [la + 0.0014, ln] as LatLng) },
  {
    name: "아차산로",
    major: true,
    pts: [
      [37.5482, 127.0418],
      [37.5466, 127.0473],
      [37.5438, 127.0559],
      [37.5398, 127.0701],
      [37.5378, 127.0825],
    ],
  },
  {
    name: "뚝섬로",
    pts: [
      [37.5412, 127.026],
      [37.5396, 127.0355],
      [37.5392, 127.0468],
      [37.5418, 127.0532],
      [37.5404, 127.0605],
      [37.5362, 127.0745],
    ],
  },
  {
    name: "왕십리로",
    pts: [
      [37.5612, 127.0352],
      [37.5528, 127.0388],
      [37.5484, 127.0416],
    ],
  },
  {
    name: "성수이로",
    pts: [
      [37.5585, 127.0583],
      [37.5446, 127.0575],
      [37.5385, 127.0578],
    ],
  },
  {
    name: "동일로",
    pts: [
      [37.5585, 127.0652],
      [37.5468, 127.0676],
      [37.5402, 127.0716],
      [37.531, 127.0735],
    ],
  },
];
/** 길 이름 놓을 자리(길 시작에서 몇 %). */
const ROAD_NAME_AT: Record<string, string> = {
  강변북로: "34%",
  아차산로: "52%",
  뚝섬로: "6%",
  왕십리로: "22%",
  성수이로: "12%",
  동일로: "10%",
};
/** 카페 묶음 원 — 이 거리(지도 단위, 당겨 본 지도에서 170m쯤) 안의 카페를 한 원으로. */
const BUBBLE_GROUP = 45;
/** 지도 글자 테두리 — 길 · 선 위에서도 읽히게 바탕색 테두리를 글자 뒤에 깐다. */
const MAP_HALO =
  "[paint-order:stroke] stroke-(--map-land) stroke-[3.5px] [stroke-linejoin:round] dark:stroke-[#1b1a20]";
/** 지도 색(땅 · 물 · 숲 · 큰길 테두리) — 기본은 따뜻한 종이색, bubbles 지도는 페이지 회색 · 보라에 맞춘 차분한 색. */
const MAP_TONE_WARM =
  "[--map-land:#f2f1ed] [--map-water:#cfe4f4] [--map-forest:#d5ebd2] [--map-case:#e1ded6]";
const MAP_TONE_PAGE =
  "[--map-land:#f4f5fa] [--map-water:#dde4f2] [--map-forest:#e0eae3] [--map-case:#e3e6ef]";

type XY = readonly [number, number];

/** 가까운 점끼리 묶음 — 이웃이 많은 점부터 중심으로 잡고 반경 안의 남은 점을 넣는다(자리는 묶인 점의 평균). 큰 묶음부터. */
function clusterPoints(xy: XY[], radius: number) {
  const r2 = radius * radius;
  const near = (a: XY, b: XY) =>
    (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= r2;
  const order = xy
    .map((p, i) => ({ i, n: xy.filter((q) => near(p, q)).length }))
    .sort((a, b) => b.n - a.n);
  const taken = new Set<number>();
  const out: { x: number; y: number; count: number }[] = [];
  for (const { i } of order) {
    if (taken.has(i)) continue;
    const members: XY[] = [];
    xy.forEach((q, j) => {
      if (taken.has(j) || !near(xy[i], q)) return;
      taken.add(j);
      members.push(q);
    });
    out.push({
      x: members.reduce((t, q) => t + q[0], 0) / members.length,
      y: members.reduce((t, q) => t + q[1], 0) / members.length,
      count: members.length,
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

/**
 * cafes(성수동 카페 판) — 범례 이름만 바꾸고 점 대신 열지도. zoomed — 매장이 모인 곳을 당겨 본 범위(MAP_BOX_ZOOMED).
 * bubbles(cafes와 함께) — 열지도 대신 가까운 매장을 묶어 살구색 원 하나로: 많이 모인 곳일수록 크고 진하게, 가장자리는 살짝 번지게.
 *   지도 바탕도 페이지 색(회색 땅 · 옅은 물 · 숲)으로 차분하게, 이름은 "성수동 매장".
 */
export function StoreMap({
  points,
  cafes = false,
  bubbles = false,
  zoomed = false,
  shown,
}: {
  points: Point[];
  cafes?: boolean;
  bubbles?: boolean;
  zoomed?: boolean;
  shown: boolean;
}) {
  const { project, pathOf, inBox, height: mapH } = zoomed
    ? ZOOMED_MAP
    : WIDE_MAP;
  const dots = points.filter(inBox);
  // 점이 하나씩 톡톡 — 많아도 다 뜨는 데 1.2초 안쪽(한 점 사이 최대 45ms).
  const dotStep = Math.min(45, 1200 / Math.max(dots.length, 1));
  const place = bubbles ? "성수동 매장" : cafes ? "성수동 카페" : "협업 매장";
  const pop = (order: number) => ({
    style: {
      transitionDelay: shown ? `${300 + order * dotStep}ms` : undefined,
    },
    className: cn(
      "origin-center transition-[opacity,scale] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] [transform-box:fill-box] motion-reduce:transition-none",
      shown ? "scale-100 opacity-100" : "scale-0 opacity-0",
    ),
  });
  const [forestX, forestY] = project([37.5442, 127.041]);
  const [seongsuX, seongsuY] = project([37.5475, 127.0585]);
  // 한강 이름 — 당겨 본 범위는 아래 끝이 강 가운데보다 위라, 강 북쪽 물 위로 올린다.
  const [hanX, hanY] = project(zoomed ? [37.5367, 127.047] : [37.5318, 127.0445]);
  const [streamX, streamY] = project([37.5525, 127.0378]);
  return (
    // 휴대폰은 정사각형 칸에 가운데만 크게(양옆을 잘라 글자가 읽히게), sm부터 지도 전체.
    // 당겨 본 지도는 양옆 끝까지 매장이라 휴대폰도 덜 자른다(5:4).
    <figure
      className={cn(
        "relative overflow-hidden rounded-[28px] bg-(--map-land) ring-1 ring-black/[0.04] lg:h-full dark:bg-[#1b1a20] dark:ring-white/10",
        bubbles ? MAP_TONE_PAGE : MAP_TONE_WARM,
        zoomed ? "max-sm:aspect-[5/4]" : "max-sm:aspect-square",
      )}
    >
      <svg
        viewBox={`0 0 ${MAP_W} ${mapH}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label={`서울숲 · 뚝섬 · 성수 일대 ${place} ${cafes ? "분포" : "위치"} ${dots.length}곳`}
        className="block size-full"
      >
        <defs>
          {/* 성수동 카페 판 열지도 — 겹칠수록 진해지는 빛을 흐리고, 진한 곳은 더 진하게 당긴다(바깥 노랑 · 안쪽 주황 두 겹). */}
          <filter id="partners-map-heat-soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="14" />
            <feComponentTransfer>
              <feFuncA type="linear" slope="1.6" />
            </feComponentTransfer>
          </filter>
          <filter id="partners-map-heat-core" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="10" />
            <feComponentTransfer>
              <feFuncA type="linear" slope="2" intercept="-0.3" />
            </feComponentTransfer>
          </filter>
          {/* 매장 묶음 원 — 첫 화면 바탕의 살구 빛과 같은 결(산호 → 살구), 가운데는 진하고 가장자리로 갈수록 옅어진다(원 크기에 맞춰 늘어남). */}
          <radialGradient id="partners-map-bubble">
            <stop offset="0%" style={{ stopColor: "#ff7a57", stopOpacity: 0.62 }} />
            <stop offset="70%" style={{ stopColor: "#ff9a72", stopOpacity: 0.44 }} />
            <stop offset="90%" style={{ stopColor: "#ffb894", stopOpacity: 0.16 }} />
            <stop offset="100%" style={{ stopColor: "#ffb894", stopOpacity: 0 }} />
          </radialGradient>
          {/* 골목 — 비스듬한 바둑판. 물 · 숲은 위에 덮어 그린다. */}
          <pattern id="partners-map-streets" width="30" height="21" patternUnits="userSpaceOnUse" patternTransform="rotate(-17)">
            <path d="M0 0.6H30M0.6 0V21" fill="none" strokeWidth={1.2} className="stroke-white dark:stroke-white/[0.05]" />
          </pattern>
        </defs>
        <rect width={MAP_W} height={mapH} fill="url(#partners-map-streets)" />
        <path
          d={`${pathOf(HAN_NORTH)} ${pathOf([...HAN_SOUTH].reverse()).replace(/^M/, "L")} Z`}
          className="fill-(--map-water) dark:fill-sky-400/15"
        />
        <path
          d={pathOf(JUNGNANG)}
          fill="none"
          strokeWidth={9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-(--map-water) dark:stroke-sky-400/15"
        />
        <path
          d={pathOf(SEOUL_FOREST, true)}
          strokeWidth={10}
          strokeLinejoin="round"
          className="fill-(--map-forest) stroke-(--map-forest) dark:fill-emerald-400/15 dark:stroke-emerald-400/15"
        />
        {/* 큰길 — 회색 테두리 위에 흰 길. */}
        {ROADS.map((r) => (
          <path
            key={`case-${r.name}`}
            d={pathOf(r.pts)}
            fill="none"
            strokeWidth={r.major ? 10 : 7.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-(--map-case) dark:stroke-white/[0.08]"
          />
        ))}
        {ROADS.map((r, i) => (
          <path
            key={`road-${r.name}`}
            id={`partners-map-road-${i}`}
            d={pathOf(r.pts)}
            fill="none"
            strokeWidth={r.major ? 7.5 : 5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-white dark:stroke-white/[0.12]"
          />
        ))}
        {/* 철길 — 회색 선 안에 흰 점선. */}
        {SUBWAY_LINES.map((line, i) => (
          <Fragment key={i}>
            <path
              d={pathOf(line)}
              fill="none"
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="stroke-gray-400/70"
            />
            <path
              d={pathOf(line)}
              fill="none"
              strokeWidth={2}
              strokeDasharray="5 5"
              className="stroke-(--map-land) dark:stroke-[#1b1a20]"
            />
          </Fragment>
        ))}
        {ROADS.map((r, i) => (
          <text key={`name-${r.name}`} className={cn("fill-gray-400 text-[10.5px] font-semibold", MAP_HALO)} dy={3.5}>
            <textPath href={`#partners-map-road-${i}`} startOffset={ROAD_NAME_AT[r.name] ?? "10%"}>
              {r.name}
            </textPath>
          </text>
        ))}
        <text x={forestX} y={forestY} textAnchor="middle" className={cn("fill-emerald-700 text-[17px] font-bold dark:fill-emerald-300", MAP_HALO)}>
          서울숲
        </text>
        <text x={seongsuX} y={seongsuY} textAnchor="middle" className={cn("fill-gray-500 text-[24px] font-bold tracking-[0.3em]", MAP_HALO)}>
          성수동
        </text>
        <text x={hanX} y={hanY} textAnchor="middle" className="fill-sky-700/60 text-[17px] font-bold tracking-[0.4em] dark:fill-sky-300/70">
          한강
        </text>
        {/* 중랑천 — 당겨 본 범위에선 물길이 왼쪽 끝 밖이라 이름을 뺀다. */}
        {!zoomed && (
          <text
            x={streamX}
            y={streamY}
            textAnchor="middle"
            transform={`rotate(-48 ${streamX} ${streamY})`}
            className="fill-sky-700/60 text-[13px] font-semibold dark:fill-sky-300/60"
          >
            중랑천
          </text>
        )}
        {Object.entries(STATIONS).map(([name, at]) => {
          const [x, y] = project(at);
          return (
            <circle key={name} cx={x} cy={y} r={5} strokeWidth={2.5} className="fill-surface stroke-gray-500" />
          );
        })}
        {/* 성수동 카페 판 — 점 대신 열지도: 카페가 뭉친 곳일수록 진하게 번진다(점을 촘촘히 찍으면 구멍 무더기처럼 보여서). */}
        {cafes && bubbles && (
          <g aria-hidden>
            {clusterPoints(
              dots.map((p) => project([p.lat, p.lng])),
              BUBBLE_GROUP,
            ).map((c, i) => (
              <g key={`${c.x},${c.y}`} {...pop(i)}>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={4 + 9 * Math.sqrt(c.count)}
                  fill="url(#partners-map-bubble)"
                  opacity={0.5 + (0.5 * Math.min(c.count, 12)) / 12}
                />
              </g>
            ))}
          </g>
        )}
        {cafes && !bubbles && (
          <g
            aria-hidden
            className={cn(
              "transition-opacity duration-[1600ms] ease-out motion-reduce:transition-none",
              shown ? "opacity-100" : "opacity-0",
            )}
            style={{ transitionDelay: shown ? "300ms" : undefined }}
          >
            <g filter="url(#partners-map-heat-soft)">
              {dots.map((p, i) => {
                const [x, y] = project([p.lat, p.lng]);
                return <circle key={i} cx={x} cy={y} r={20} className="fill-amber-400/30" />;
              })}
            </g>
            <g filter="url(#partners-map-heat-core)">
              {dots.map((p, i) => {
                const [x, y] = project([p.lat, p.lng]);
                return <circle key={i} cx={x} cy={y} r={13} className="fill-orange-400/30" />;
              })}
            </g>
          </g>
        )}
        {!cafes && dots.map((p, i) => {
          const [x, y] = project([p.lat, p.lng]);
          return (
            <g key={`${p.lat},${p.lng},${i}`} {...pop(i)}>
              {/* 매장 색 — 첫 판에서 매장 쪽을 노랑(amber)으로 칠한 것과 맞춘다. 운영은 점이 촘촘히 모여 작게. */}
              <circle cx={x} cy={y} r={7} className="fill-amber-500/20" />
              <circle cx={x} cy={y} r={3.75} strokeWidth={1.5} className="fill-amber-500 stroke-surface" />
            </g>
          );
        })}
        {/* 역 이름은 매장 점 · 열지도 위에 — 점이 촘촘해도 읽히게. */}
        {Object.entries(STATIONS).map(([name, at]) => {
          const [x, y] = project(at);
          const l = STATION_LABEL[name];
          return (
            <text key={name} x={x + l.dx} y={y + l.dy} textAnchor={l.anchor} className={cn("fill-gray-700 text-[14px] font-semibold", MAP_HALO)}>
              {name}역
            </text>
          );
        })}
      </svg>
      <figcaption className="absolute top-[14px] left-[14px] flex items-center gap-[8px] rounded-full bg-surface/90 px-[12px] py-[6px] text-[12px] font-semibold text-gray-700 shadow-[0_2px_8px_rgba(22,19,31,0.08)] backdrop-blur-sm sm:top-[18px] sm:left-[18px] sm:text-[13px]">
        {cafes ? (
          <span
            aria-hidden
            className={cn(
              "size-[12px] rounded-full",
              bubbles
                ? "bg-[radial-gradient(circle,#ff7a57_0%,#ffb894_50%,transparent_74%)]"
                : "bg-[radial-gradient(circle,var(--color-orange-500)_0%,var(--color-amber-400)_45%,transparent_72%)]",
            )}
          />
        ) : (
          <span aria-hidden className="size-[7px] rounded-full bg-amber-500 ring-[2.5px] ring-amber-500/20" />
        )}
        {cafes ? `${place} 분포` : `${place} 위치`}
      </figcaption>
    </figure>
  );
}

/* ── 콜라보 구성 ─────────────────────────────────────────────────────── */

/**
 * 첫 판과 같은 제목 · 설명 · 구성 여섯 가지 · 의뢰서 작성하기 버튼.
 * PC — 왼쪽 구성 목록(이름 · 설명), 오른쪽 큰 사진 한 장. 목록에 마우스를 올리거나 누르면 그 구성 사진으로 바뀐다.
 * PC보다 좁으면 사진 카드를 가로로 넘긴다(카드 왼쪽 끝에 맞춰 멈춤).
 */
function Formats({ signedIn }: { signedIn: boolean }) {
  const [active, setActive] = useState(0);
  return (
    <section id={FORMATS_ID} className="scroll-mt-[32px]">
      <Reveal className="mx-auto flex max-w-[640px] flex-col items-center text-center">
        <Eyebrow>콜라보 구성</Eyebrow>
        <h2 className={H2}>
          브랜드와 매장이 함께하는
          <br />
          <span className="text-primary">여섯 가지 콜라보</span>
        </h2>
        <p className={cn(LEAD, "mt-[16px] text-balance sm:mt-[20px]")}>
          의뢰서에서 원하는 구성을 담으면 됩니다.
        </p>
      </Reveal>
      <Reveal className="mt-[64px] hidden items-center gap-[48px] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ul className="flex flex-col gap-[4px]">
          {COLLAB_SCOPE_ITEMS.map((item, i) => {
            const on = i === active;
            return (
              <li key={item.key}>
                <Button
                  variant="ghost"
                  aria-pressed={on}
                  onPress={() => setActive(i)}
                  onHoverStart={() => setActive(i)}
                  className={cn(
                    "flex h-auto w-full flex-col items-start justify-start gap-[4px] rounded-[20px] px-[24px] py-[16px] text-left whitespace-normal transition-colors",
                    CTA_BUTTON_RESET,
                    on
                      ? "bg-gray-50 data-[hovered=true]:bg-gray-50"
                      : "bg-transparent data-[hovered=true]:bg-transparent",
                  )}
                >
                  <span
                    className={cn(
                      "text-[20px] leading-[1.4] font-bold tracking-[-0.02em] transition-colors",
                      on ? "text-gray-900" : "text-gray-400",
                    )}
                  >
                    {FORMAT_COPY[item.key].label}
                  </span>
                  <span
                    className={cn(
                      "text-[15px] leading-[1.6] font-normal break-keep transition-colors",
                      on ? "text-gray-600" : "text-gray-400",
                    )}
                  >
                    {FORMAT_COPY[item.key].desc}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
        <div
          aria-hidden
          className="relative aspect-[4/5] max-h-[620px] w-full justify-self-center overflow-hidden rounded-[28px] bg-gray-100"
        >
          {COLLAB_SCOPE_ITEMS.map((item, i) => (
            <ImageSlot
              key={item.key}
              src={FORMAT_COPY[item.key].image}
              position={FORMAT_COPY[item.key].position}
              sizes="520px"
              className={cn(
                "absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none",
                i === active ? "opacity-100" : "opacity-0",
              )}
            />
          ))}
        </div>
      </Reveal>
      <ul className="mt-[40px] -mx-[16px] flex snap-x snap-mandatory scroll-px-[16px] gap-[12px] overflow-x-auto px-[16px] pb-[4px] [scrollbar-width:none] sm:-mx-[24px] sm:mt-[56px] sm:scroll-px-[24px] sm:px-[24px] lg:hidden [&::-webkit-scrollbar]:hidden">
        {COLLAB_SCOPE_ITEMS.map((item) => (
          <li
            key={item.key}
            className="flex w-[min(78vw,300px)] shrink-0 snap-start flex-col gap-[16px] rounded-[24px] bg-gray-50 p-[20px] ring-1 ring-gray-100 ring-inset"
          >
            <div>
              <h3 className="text-[18px] leading-[1.4] font-bold tracking-[-0.02em] text-gray-900">
                {FORMAT_COPY[item.key].label}
              </h3>
              <p className="mt-[6px] text-[14px] leading-[1.6] break-keep text-gray-500">
                {FORMAT_COPY[item.key].desc}
              </p>
            </div>
            <ImageSlot
              src={FORMAT_COPY[item.key].image}
              position={FORMAT_COPY[item.key].position}
              sizes="300px"
              className="mt-auto aspect-[4/5] w-full rounded-[16px]"
            />
          </li>
        ))}
      </ul>
      <FormatActions signedIn={signedIn} />
    </section>
  );
}

/* ── 진행 방식 ───────────────────────────────────────────────────────── */

/**
 * 첫 판과 같은 제목 · 설명 · 단계 × 브랜드 · 매장 표.
 * 좁은 화면은 위에서 아래로 읽는 세로 타임라인(왼쪽 번호를 잇는 세로줄이 스크롤을 따라 보라로 차오름),
 * PC(lg)는 단계 카드 여섯 장이 한 줄로 — 카드마다 작은 그림 + 번호 · 단계 이름 + 브랜드 · 매장 할 일.
 */
export function Flow() {
  return (
    <section>
      <Reveal className="mx-auto flex max-w-[640px] flex-col items-center text-center">
        <Eyebrow>진행 방식</Eyebrow>
        <h2 className={H2}>
          콜라보 진행 과정,
          <br />
          <span className="text-primary">한눈에 보기</span>
        </h2>
        <p className={cn(LEAD, "mt-[16px] sm:mt-[20px]")}>
          브랜드는 의뢰하고 확인만 하면 됩니다.
        </p>
      </Reveal>
      {/* 좁은 화면 — 회색 띠 위 흰 판(칸 연보라가 회색 바탕에 묻히지 않게). PC는 카드마다 흰 판이라 판을 걷는다. */}
      <Reveal className="mx-auto mt-[40px] max-w-[1040px] rounded-[28px] bg-surface px-[12px] py-[24px] sm:mt-[64px] sm:px-[40px] sm:py-[44px] lg:rounded-none lg:bg-transparent lg:p-0">
        <FlowTimeline />
        <FlowCards />
      </Reveal>
    </section>
  );
}

const SIDE_NAME = { brand: "브랜드", partner: "매장" } as const;

/** 화면에 한 번 들어오면 true — 그 뒤로는 그대로. */
function useSeenOnce<T extends HTMLElement>(threshold = 0.35) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

/** 오르내림 — 단계 순서대로 늦게 켜진다. 움직임 줄이기면 바로. */
const RISE =
  "transition-[opacity,translate] duration-500 ease-out motion-reduce:transition-none";
const risen = (on: boolean) =>
  on ? "translate-y-0 opacity-100" : "translate-y-[8px] opacity-0";

/* ── 단계 카드: 여섯 장 한 줄, 카드마다 작은 그림 + 브랜드 · 매장 할 일 ── */

/** 단계마다 켜지는 간격(ms) — 카드가 01부터 차례로. */
const FLOW_STEP_MS = 140;
const SIDE_DOT = { brand: "bg-primary", partner: "bg-amber-500" } as const;

/** 작은 그림 — 글자 없이 모양만. 흰 쪽지 한 장. */
const MINI_CARD =
  "w-[108px] rounded-[10px] bg-surface p-[8px] shadow-[0_8px_20px_-10px_rgba(42,20,89,0.3)] ring-1 ring-black/[0.03] dark:ring-white/10";

/** 그림 속 글자 자리 — 회색 줄. */
function Bar({ w, className }: { w: string; className?: string }) {
  return (
    <span
      aria-hidden
      style={{ width: w }}
      className={cn("block h-[3px] rounded-full bg-gray-200 dark:bg-white/15", className)}
    />
  );
}

/** 의뢰서 — 입력 칸 셋 + 보라 보내기 단추. */
export function MiniRequest() {
  return (
    <div className={MINI_CARD}>
      <div className="flex flex-col gap-[4px]">
        {["70%", "46%", "60%"].map((w) => (
          <span key={w} className="flex h-[11px] items-center rounded-[4px] bg-gray-100 px-[4px] dark:bg-white/[0.06]">
            <Bar w={w} className="bg-gray-300" />
          </span>
        ))}
      </div>
      <div className="mt-[6px] flex justify-end">
        <span className="h-[10px] w-[34px] rounded-full bg-primary" />
      </div>
    </div>
  );
}

/** 기획안 — 제목 줄 + 보라 체크(확정) + 글 줄. */
export function MiniPlan() {
  return (
    <div className={MINI_CARD}>
      <div className="flex items-center justify-between">
        <Bar w="42%" className="h-[4px] bg-gray-400" />
        <MaskIcon src={CHECK_ICON} className="size-[11px] text-primary" />
      </div>
      <div className="mt-[8px] flex flex-col gap-[5px]">
        <Bar w="86%" />
        <Bar w="62%" />
        <Bar w="76%" />
      </div>
    </div>
  );
}

/** 매장 목록 — 모집은 노랑 신청 칩, 확정은 초록 체크. */
export function MiniStores({ done }: { done: boolean }) {
  return (
    <div className={cn(MINI_CARD, "p-[6px]")}>
      <div className="flex flex-col gap-[3px]">
        {["58%", "74%", "46%"].map((w) => (
          <div key={w} className="flex items-center gap-[4px] rounded-[5px] bg-gray-50 px-[4px] py-[3px] dark:bg-white/[0.04]">
            <span className="size-[8px] shrink-0 rounded-full bg-amber-200 dark:bg-amber-400/30" />
            <span className="min-w-0 flex-1">
              <Bar w={w} />
            </span>
            {done ? (
              <MaskIcon src={CHECK_ICON} className="size-[9px] shrink-0 text-emerald-500" />
            ) : (
              <span className="h-[7px] w-[14px] shrink-0 rounded-full bg-amber-300" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 사진 자리 그림 — 하늘 · 해 · 산. */
const PHOTO_TILES = [
  { sky: "bg-sky-100", hill: "bg-sky-300" },
  { sky: "bg-primary-100", hill: "bg-primary-300" },
  { sky: "bg-emerald-100", hill: "bg-emerald-300" },
] as const;

/** 중간 보고 — 현장 사진 자리 세 칸 + 글 줄. */
export function MiniRun() {
  return (
    <div className={MINI_CARD}>
      <div className="grid grid-cols-3 gap-[3px]">
        {PHOTO_TILES.map((t) => (
          <span key={t.hill} className={cn("relative h-[26px] overflow-hidden rounded-[4px]", t.sky)}>
            <span aria-hidden className="absolute top-[3px] right-[4px] size-[4px] rounded-full bg-white/90" />
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-0 bottom-0 h-[62%] [clip-path:polygon(0_100%,0_70%,32%_18%,52%_60%,72%_32%,100%_78%,100%_100%)]",
                t.hill,
              )}
            />
          </span>
        ))}
      </div>
      <div className="mt-[7px] flex flex-col gap-[4px]">
        <Bar w="80%" />
        <Bar w="52%" />
      </div>
    </div>
  );
}

/** 제작과 설치 — 매장 한쪽: 벽에 붙인 포스터, 테이블 위 안내 카드 · 굿즈 상자 + 초록 체크(설치 끝). */
export function MiniInstall() {
  return (
    <div className={MINI_CARD}>
      <div className="flex h-[46px] items-end gap-[8px] rounded-[5px] bg-gray-50 px-[8px] dark:bg-white/[0.04]">
        <span className="relative mb-[9px] h-[30px] w-[24px] shrink-0 overflow-hidden rounded-[3px] bg-primary-100 shadow-[0_2px_5px_-1px_rgba(42,20,89,0.2)]">
          <span className="absolute top-[4px] left-1/2 size-[9px] -translate-x-1/2 rounded-full bg-primary-300" />
          <span className="absolute inset-x-[5px] bottom-[8px] h-[2px] rounded-full bg-primary-300" />
          <span className="absolute inset-x-[4px] bottom-[4px] h-[2px] rounded-full bg-primary-200" />
        </span>
        <span className="flex flex-1 flex-col items-center">
          <span className="flex items-end gap-[5px]">
            <span className="h-[14px] w-[15px] bg-primary [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
            <span className="h-[9px] w-[12px] rounded-[2px] bg-amber-300" />
          </span>
          <span className="h-[3px] w-full rounded-full bg-gray-300 dark:bg-white/20" />
          <span className="h-[11px] w-[3px] bg-gray-300 dark:bg-white/20" />
        </span>
      </div>
      <div className="mt-[7px] flex items-center justify-between">
        <Bar w="58%" />
        <MaskIcon src={CHECK_ICON} className="size-[11px] text-emerald-500" />
      </div>
    </div>
  );
}

/** 결과 보고서 — 막대가 화면에 들어오면 아래에서 자란다. */
export function MiniReport({ on }: { on: boolean }) {
  const bars = [
    { h: 36, tone: "bg-primary-100" },
    { h: 54, tone: "bg-primary-200" },
    { h: 44, tone: "bg-primary-200" },
    { h: 72, tone: "bg-primary-300" },
    { h: 96, tone: "bg-primary" },
  ];
  return (
    <div className={MINI_CARD}>
      <div className="flex h-[34px] items-end gap-[4px]">
        {bars.map((b, i) => (
          <span
            key={i}
            style={{ height: `${b.h}%`, transitionDelay: on ? `${900 + i * 80}ms` : "0ms" }}
            className={cn(
              "flex-1 origin-bottom rounded-t-[3px] transition-transform duration-500 ease-out motion-reduce:transition-none",
              b.tone,
              on ? "scale-y-100" : "scale-y-0",
            )}
          />
        ))}
      </div>
      <div className="mt-[7px] flex flex-col gap-[4px]">
        <Bar w="82%" />
        <Bar w="54%" />
      </div>
    </div>
  );
}

function flowMini(i: number, on: boolean) {
  switch (i) {
    case 0:
      return <MiniRequest />;
    case 1:
      return <MiniPlan />;
    case 2:
      return <MiniStores done={false} />;
    case 3:
      return <MiniStores done />;
    case 4:
      return <MiniRun />;
    default:
      return <MiniReport on={on} />;
  }
}

/** 할 일 칸 — 옅은 바탕만으론 흰 카드와 잘 안 갈려 브랜드 · 매장 모두 같은 굵기 테두리를 두른다. */
const CARD_TASK = {
  brand: "border border-primary-200 bg-primary-50 dark:border-primary-400/30 dark:bg-primary-500/15",
  partner: "border border-amber-200 bg-amber-50 dark:border-amber-300/30 dark:bg-amber-400/10",
} as const;
const CARD_TASK_LABEL = {
  brand: "text-primary-600 dark:text-primary-300",
  partner: "text-amber-700 dark:text-amber-300",
} as const;

/**
 * PC — 회색 띠 위에 단계마다 흰 카드 한 장, 여섯 장이 한 줄로 흐른다(카드 사이 작은 화살표).
 * 카드 위는 그 단계를 보여 주는 작은 그림(의뢰서 · 기획안 · 신청 매장 · 확정 매장 · 중간 보고 · 보고서, 글자 없이 모양만),
 * 아래는 번호 · 단계 이름 → 브랜드 칸(연보라 + 테두리) → 매장 칸(연노랑 + 테두리). 두 칸은 카드마다 같은 높이에 있고, 할 일이 없으면 점선 빈 칸.
 * 굵은 글씨는 단계 이름만 — 할 일은 보통 굵기라 읽기 쉽게.
 * 카드 바탕과 내용을 한 격자(머리 · 브랜드 · 매장 세 줄)에 겹쳐, 여러 단계에 걸친 일은 카드 사이를 건너 한 칸으로 이어진다.
 * xl보다 좁으면 그림을 조금 줄인다. 화면에 들어오면 한 번 01부터 차례로 떠오른다(움직임 줄이기면 바로).
 */
function FlowCards() {
  const [ref, on] = useSeenOnce<HTMLDivElement>();
  const delay = (i: number) => ({
    transitionDelay: on ? `${i * FLOW_STEP_MS}ms` : "0ms",
  });
  const last = FLOW.length - 1;
  return (
    <div
      ref={ref}
      className="hidden grid-cols-6 grid-rows-[auto_auto_auto] gap-x-[14px] lg:grid"
    >
      {FLOW.map((s, i) => (
        <div
          key={`bg-${s.title}`}
          aria-hidden
          style={{ ...delay(i), gridColumn: i + 1, gridRow: "1 / 4" }}
          className={cn(
            "rounded-[24px] bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_28px_-16px_rgba(42,20,89,0.16)] dark:shadow-none",
            RISE,
            risen(on),
          )}
        />
      ))}
      {FLOW.map((s, i) => (
        <div
          key={`head-${s.title}`}
          style={{ ...delay(i), gridColumn: i + 1, gridRow: 1 }}
          className={cn("relative px-[10px] pt-[10px] pb-[16px]", RISE, risen(on))}
        >
          <div
            aria-hidden
            className="flex h-[92px] items-center justify-center overflow-hidden rounded-[16px] bg-gray-50 dark:bg-white/[0.04]"
          >
            <div className="scale-[0.8] xl:scale-100">{flowMini(i, on)}</div>
          </div>
          {/* 번호 · 단계 이름 한 줄 — 좁은 PC에선 글자를 줄여 카드 폭 안에 둔다. */}
          <p className="mt-[16px] flex items-baseline gap-[6px] px-[6px] whitespace-nowrap xl:gap-[8px] xl:px-[8px]">
            <span className="text-[13px] font-semibold text-primary xl:text-[15px]">{flowNo(i)}</span>
            <span className="text-[16px] leading-[1.35] font-bold tracking-[-0.02em] text-gray-900 xl:text-[19px]">
              {s.title}
            </span>
          </p>
          {i < last && (
            <span
              aria-hidden
              className="absolute top-[45px] -right-[18px] z-10 flex size-[22px] items-center justify-center rounded-full bg-surface text-gray-400 ring-1 ring-gray-200 dark:ring-white/10"
            >
              <ChevronRight className="size-[13px]" strokeWidth={2.4} />
            </span>
          )}
        </div>
      ))}
      {FLOW_SIDES.map((side, row) =>
        FLOW.map((s, i) => {
          if (flowCovered(side, i)) return null;
          const text = s[side];
          const span = s.span?.[side] ?? 1;
          return (
            <div
              key={`${side}-${s.title}`}
              style={{
                ...delay(i),
                gridColumn: `${i + 1} / span ${span}`,
                gridRow: row + 2,
              }}
              className={cn(
                "mx-[8px] mb-[8px] flex flex-col gap-[3px] rounded-[14px] px-[10px] py-[11px] xl:mx-[10px] xl:px-[12px]",
                row === FLOW_SIDES.length - 1 && "mb-[10px]",
                text ? CARD_TASK[side] : "border border-dashed border-gray-200 dark:border-white/10",
                RISE,
                risen(on),
              )}
            >
              <span
                className={cn(
                  "flex items-center gap-[5px] text-[12px] font-medium",
                  text ? CARD_TASK_LABEL[side] : "text-gray-300 dark:text-gray-600",
                )}
              >
                <span
                  aria-hidden
                  className={cn("size-[6px] rounded-full", text ? SIDE_DOT[side] : "bg-gray-200 dark:bg-white/10")}
                />
                {SIDE_NAME[side]}
              </span>
              <span
                className={cn(
                  "text-[14px] leading-[1.45] font-medium break-keep xl:text-[15px]",
                  text ? "text-gray-800" : "text-gray-300 dark:text-gray-600",
                )}
              >
                {text ?? "—"}
              </span>
            </div>
          );
        }),
      )}
    </div>
  );
}

function FlowTimeline() {
  const wrap = useRef<HTMLDivElement>(null);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  // 번호 동그라미 가운데의 세로 위치(판 위에서부터) — 줄 길이 · 차오른 길이를 정한다.
  const [centers, setCenters] = useState<number[]>([]);
  // 단계마다 화면 아래에서 15% 선을 지났는지 — 단계가 화면에 들어오자마자 켜진다.
  const [reached, setReached] = useState<boolean[]>(() => FLOW.map(() => false));

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const base = el.getBoundingClientRect().top;
      setCenters(
        dots.current.map((d) =>
          d ? d.getBoundingClientRect().top - base + d.offsetHeight / 2 : 0,
        ),
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const els = dots.current.filter((d): d is HTMLSpanElement => !!d);
    const io = new IntersectionObserver(
      (entries) => {
        setReached((prev) => {
          const next = [...prev];
          for (const e of entries) {
            const i = els.indexOf(e.target as HTMLSpanElement);
            if (i < 0) continue;
            next[i] =
              e.isIntersecting ||
              (!!e.rootBounds && e.boundingClientRect.top < e.rootBounds.top);
          }
          return next;
        });
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    els.forEach((d) => io.observe(d));
    return () => io.disconnect();
  }, []);

  const active = reached.lastIndexOf(true);
  const first = centers[0] ?? 0;
  const lineHeight = centers.length ? centers[centers.length - 1] - first : 0;
  const fillHeight = active > 0 && centers[active] ? centers[active] - first : 0;
  const lit = (i: number) => i <= active;

  return (
    <div
      ref={wrap}
      className="relative mx-auto grid max-w-[840px] lg:hidden grid-cols-[32px_minmax(0,72px)_minmax(0,1fr)_minmax(0,1fr)] gap-x-[8px] gap-y-[16px] sm:grid-cols-[44px_minmax(0,140px)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-x-[14px] sm:gap-y-[22px]"
    >
      <span
        aria-hidden
        className="absolute left-[15px] w-[2px] rounded-full bg-gray-200 sm:left-[21px]"
        style={{ top: first, height: lineHeight }}
      />
      <span
        aria-hidden
        className="absolute left-[15px] w-[2px] rounded-full bg-primary transition-[height] duration-500 ease-out sm:left-[21px] motion-reduce:transition-none"
        style={{ top: first, height: fillHeight }}
      />
      <div />
      <div />
      {FLOW_SIDES.map((side) => (
        <FlowLabel
          key={side}
          side={side}
          className="h-[36px] text-[13px] sm:h-[44px] sm:text-[15px]"
        />
      ))}
      {FLOW.map((s, i) => (
        <Fragment key={s.title}>
          <div className="relative flex items-center justify-center">
            <span
              ref={(d) => {
                dots.current[i] = d;
              }}
              className={cn(
                "flex size-[32px] items-center justify-center rounded-full text-[11px] font-bold ring-1 transition-colors duration-300 sm:size-[44px] sm:text-[13px] motion-reduce:transition-none",
                lit(i)
                  ? "bg-primary text-white ring-primary"
                  : "bg-surface text-gray-400 ring-gray-200",
              )}
            >
              {flowNo(i)}
            </span>
          </div>
          <div
            className={cn(
              "flex min-w-0 items-center text-[14px] leading-[1.35] font-bold break-keep transition-colors duration-300 sm:text-[18px] motion-reduce:transition-none",
              lit(i) ? "text-gray-900" : "text-gray-400",
            )}
          >
            {s.title}
          </div>
          {FLOW_SIDES.map((side) =>
            flowCovered(side, i) ? null : (
              <FlowCell
                key={side}
                side={side}
                text={s[side]}
                className={cn(
                  "min-h-[52px] px-[8px] py-[10px] text-[12px] leading-[1.4] transition-opacity duration-500 sm:min-h-[60px] sm:text-[15px] motion-reduce:transition-none",
                  !lit(i) && "opacity-40",
                )}
                style={
                  s.span?.[side]
                    ? { gridRow: `span ${s.span[side]}` }
                    : undefined
                }
              />
            ),
          )}
        </Fragment>
      ))}
    </div>
  );
}
