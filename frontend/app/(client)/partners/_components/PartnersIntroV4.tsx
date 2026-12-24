"use client";

import { Button } from "@heroui/react";
import Image from "next/image";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { ArrowDownIcon, PlusIcon } from "@/components/icons";
import { MaskIcon } from "@/components/common/MaskIcon";
import type { CollabScopeKey } from "@/lib/partners";
import { cn } from "@/lib/utils";

import {
  BackToTop,
  CTA_BUTTON_RESET,
  CtaArrow,
  ctaClass,
  FORMAT_COPY,
  ImageSlot,
  Reveal,
  scrollBehavior,
  useCollabStart,
} from "./landingKit";
import {
  MiniInstall,
  MiniPlan,
  MiniReport,
  MiniRequest,
  MiniRun,
  MiniStores,
  SEONGSU_CAFE_COUNT,
  StoreMap,
  useCountUp,
  useStorePoints,
} from "./PartnersIntroV2";
import { useRequestStart } from "./PartnersLanding";

/*
 * 콜라보 소개 넷째 판(/partners/intro4) — 브랜드에게 육하원칙(누가 · 언제 · 어디서 · 무엇을 · 어떻게 · 왜)으로.
 * 첫 화면: 흰 바탕에 옅은 색 번짐, 짧은 큰 제목(끝 낱말이 바뀜) · 한 줄 · 버튼, 아래로 콜라보 사진 띠가 흐른다. 육하원칙은 첫 화면에 넣지 않는다.
 * 둘째: 한 화면 무대가 붙어 있고 스크롤하면 여섯 항목이 하나씩 넘어간다(위 진행 막대, PC는 왼쪽 글자 | 오른쪽 그림, 휴대폰은 글자 아래 그림).
 *   그림은 대부분 바탕 판 없이 흰 바탕 위 사진 · 카드 · 지도, 색은 페이지의 회색과 보라.
 * 마무리: 첫 화면을 옅게 되받음 — 같은 색 번짐 · 격자를 아래쪽에 깔고 가운데 글자 로고 "시작하기"와 의뢰 버튼.
 */

const SIX_ID = "intro4-six";

/** 육하원칙 순서 — 이름표는 영어 대문자, 항목 글자 · 그림은 PANEL. */
const SIX = [
  { key: "who", w: "WHO" },
  { key: "when", w: "WHEN" },
  { key: "where", w: "WHERE" },
  { key: "what", w: "WHAT" },
  { key: "how", w: "HOW" },
  { key: "why", w: "WHY" },
] as const;

/** 콜라보 구성 여섯 — 사진은 콜라보 구성(FORMAT_COPY)과 같다. */
const FORMATS: { key: CollabScopeKey; name: string }[] = [
  { key: "print", name: "홍보물" },
  { key: "goods", name: "굿즈와 샘플" },
  { key: "supplies", name: "소모품" },
  { key: "dp", name: "전시와 체험" },
  { key: "menu", name: "협업 메뉴" },
  { key: "space", name: "공간 연출" },
];

/** 진행 순서 — brand: 브랜드가 하는 일(보라). */
const STEPS: { name: string; note: string; brand?: boolean }[] = [
  { name: "의뢰", note: "원하는 기간과 구성을 적어 보냅니다.", brand: true },
  { name: "기획안 확정", note: "admix가 보낸 기획안을 확인합니다.", brand: true },
  { name: "매장 모집", note: "admix가 매장을 모으고 확정합니다." },
  { name: "제작과 설치", note: "제작물을 매장마다 설치합니다." },
  { name: "진행", note: "중간 보고로 현장을 확인합니다." },
  { name: "결과 보고", note: "현장 사진과 배포 수량을 받아 봅니다.", brand: true },
];

export function PartnersIntroV4({ member = false }: { member?: boolean }) {
  const { collabMember, otherMember, modal } = useCollabStart(member);
  const startRequest = useRequestStart(collabMember || otherMember);
  const top = useRef<HTMLDivElement>(null);
  useStepScroll(top);
  return (
    <div
      ref={top}
      data-partners-landing=""
      className="flex touch-pinch-zoom flex-col"
    >
      <Hero
        onRequest={startRequest}
        onMore={() => {
          // 무대가 꼭 한 화면이라 맨 위에 맞추면 첫 화면은 안 보이고 첫 항목이 바로 보인다.
          const el = document.getElementById(SIX_ID);
          if (el) glideTo(el, 0);
        }}
      />
      {/* 아래 여백 없이 — 끝의 먹색 띠가 본문 맨 아래까지 닿는다(휴대폰 아래 탭 바 자리도 띠 안에서 띄움). */}
      <div className="flex flex-col bg-surface">
        <Six />
        <Closing onRequest={startRequest} />
        <BackToTop target={top} compact />
      </div>
      {modal}
    </div>
  );
}

/** el 을 담은 세로 스크롤 칸(콜라보 틀에선 main). */
function scrollerOf(el: HTMLElement) {
  let s: HTMLElement | null = el.parentElement;
  while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) {
    s = s.parentElement;
  }
  return s;
}

/**
 * 스크롤 칸을 el 윗변이 칸 위에서 gap 만큼 내려온 자리까지 부드럽게 옮긴다 — 브라우저의 smooth 스크롤 대신 직접 움직인다.
 * smooth 스크롤은 도중에 사용자가 휠 · 터치로 스크롤해도 끝까지 목표로 끌고 가서, 누르고 바로 내린 첫 스크롤이 먹힌 것처럼 보인다.
 * 여기선 휠 · 터치 · 키 · 누르기가 들어오면 그 자리에서 멈추고 사용자 스크롤을 그대로 따른다.
 */
function glideTo(el: HTMLElement, gap: number) {
  const scroller = scrollerOf(el);
  if (!scroller) {
    el.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    return;
  }
  const box = scroller.getBoundingClientRect();
  const offset = el.getBoundingClientRect().top - box.top - gap;
  glideScroll(scroller, scroller.scrollTop + offset);
}

/** 지금 움직이는 중인 glideScroll 을 멈춘다 — 새로 움직이기 전에 앞의 것을 끊어 둘이 다투지 않게. */
let stopGlide: (() => void) | null = null;

/**
 * 스크롤 칸을 to 까지 부드럽게 옮기고 걸리는 시간(ms)을 돌려준다.
 * yieldToWheel=false 는 한 칸씩 넘기기(useStepScroll)가 부를 때 — 휠은 그쪽이 막아 두므로 휠로는 멈추지 않는다.
 */
function glideScroll(scroller: HTMLElement, to: number, yieldToWheel = true) {
  stopGlide?.();
  const from = scroller.scrollTop;
  const end = Math.max(
    0,
    Math.min(to, scroller.scrollHeight - scroller.clientHeight),
  );
  if (scrollBehavior() === "auto" || Math.abs(end - from) < 2) {
    scroller.scrollTop = end;
    return 0;
  }
  const duration = Math.min(700, Math.max(380, Math.abs(end - from) * 0.55));
  let frame = 0;
  let start: number | null = null;
  const stopEvents = yieldToWheel
    ? (["wheel", "touchstart", "pointerdown"] as const)
    : (["touchstart", "pointerdown"] as const);
  const stop = () => {
    cancelAnimationFrame(frame);
    stopEvents.forEach((t) => scroller.removeEventListener(t, stop));
    window.removeEventListener("keydown", stop);
    if (stopGlide === stop) stopGlide = null;
  };
  stopEvents.forEach((t) =>
    scroller.addEventListener(t, stop, { passive: true }),
  );
  window.addEventListener("keydown", stop);
  stopGlide = stop;
  const step = (now: number) => {
    start ??= now;
    const p = Math.min(1, (now - start) / duration);
    const ease = 1 - Math.pow(1 - p, 3);
    scroller.scrollTop = from + (end - from) * ease;
    if (p < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  frame = requestAnimationFrame(step);
  return duration;
}

/**
 * 한 칸씩 넘기기 — 이 화면은 자리가 정해져 있다: 첫 화면 · 육하원칙 여섯 항목 · 끝.
 * 휠 한 번(굴린 한 동작) · 손가락 한 번 밀기 · 방향키 한 번에 다음(앞) 자리로 부드럽게 옮긴다. 조금만 굴려도 바로 넘어간다.
 * - 휠: 한 동작에서 이어지는 휠(트랙패드 관성으로 점점 줄어드는 값)은 삼켜 한 칸만. 계속 굴리면 옮겨 간 뒤 다음 칸으로.
 * - 손가락: 조금(32px) 밀면 손을 떼기 전에 바로 민 방향 다음 자리로 옮겨 간다. 짧고 빠르게 튕겨도 넘어간다.
 *   손가락을 따라 화면을 끌지 않는다 — 버튼 위에서 시작한 밀기가 버튼째 끌려 다니다 손을 떼면 눌림으로 처리되기 때문.
 * - 두 자리 사이가 한 화면보다 길면 중간 자리를 끼워 건너뛰는 내용이 없게.
 * 움직임 줄이기면 부드럽게 옮기지 않고 바로 간다(glideScroll).
 */
function useStepScroll(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    const scroller = el ? scrollerOf(el) : null;
    if (!el || !scroller) return;

    const points = () => {
      const h = scroller.clientHeight;
      const max = scroller.scrollHeight - h;
      const six = document.getElementById(SIX_ID);
      const sixTop = six
        ? scroller.scrollTop +
          six.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top
        : 0;
      const raw = [0, ...SIX.map((_, i) => sixTop + i * h * STEP_RATIO), max];
      const out: number[] = [];
      for (const v of raw.map((v) => Math.round(Math.min(max, Math.max(0, v))))) {
        const prev = out[out.length - 1];
        if (prev !== undefined) {
          if (v - prev < 2) continue;
          for (let q = prev + h * 0.85; q < v - h * 0.2; q += h * 0.85) {
            out.push(Math.round(q));
          }
        }
        out.push(v);
      }
      return out;
    };
    /** from 에서 dir 쪽 다음 자리. dir 0 = 가장 가까운 자리. 없으면 null. */
    const pointFrom = (from: number, dir: number) => {
      const pts = points();
      if (dir > 0) return pts.find((v) => v > from + 2) ?? null;
      if (dir < 0) {
        for (let i = pts.length - 1; i >= 0; i--) {
          if (pts[i] < from - 2) return pts[i];
        }
        return null;
      }
      return pts.reduce((a, b) =>
        Math.abs(b - from) < Math.abs(a - from) ? b : a,
      );
    };
    const move = (dir: number) => {
      const to = pointFrom(scroller.scrollTop, dir);
      return to === null ? -1 : glideScroll(scroller, to, false);
    };

    // 휠 — 한 동작에 한 칸.
    let lastT = -Infinity;
    let prevMag = 0;
    let peak = 0;
    let acc = 0;
    let busyUntil = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.defaultPrevented) return;
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroller.clientHeight : 1;
      const mag = Math.abs(e.deltaY) * unit;
      const now = e.timeStamp;
      const gap = now - lastT;
      lastT = now;
      if (gap > 200) {
        peak = 0;
        prevMag = 0;
        acc = 0;
      }
      // 새 동작(잠깐 멈췄다 다시) · 관성 중에 다시 민 것 · 같은 세기로 계속 굴리는 중이면 받는다. 줄어드는 관성 꼬리는 버린다.
      const ready =
        now >= busyUntil &&
        (gap > 200 || mag > prevMag * 1.5 + 2 || mag >= peak * 0.7);
      peak = Math.max(peak, mag);
      prevMag = mag;
      if (!ready) return;
      acc += Math.sign(e.deltaY) * mag;
      if (Math.abs(acc) < 4) return;
      const took = move(Math.sign(acc));
      acc = 0;
      peak = mag;
      if (took >= 0) busyUntil = now + took + 120;
    };

    // 손가락 — 조금 밀면 바로 다음 자리로.
    let touch: { x: number; y: number; top: number; t: number } | null = null;
    let axis: "x" | "y" | null = null;
    let moved = false;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touch = null;
        return;
      }
      stopGlide?.();
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, top: scroller.scrollTop, t: e.timeStamp };
      axis = null;
      moved = false;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!touch || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - touch.x;
      const dy = touch.y - t.clientY;
      if (!axis && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
      }
      if (axis === "x") return;
      if (e.cancelable) e.preventDefault();
      if (axis === "y" && !moved && Math.abs(dy) > 32) {
        moved = true;
        const to = pointFrom(touch.top, Math.sign(dy));
        if (to !== null) glideScroll(scroller, to, false);
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      const start = touch;
      touch = null;
      if (!start || axis !== "y" || moved) return;
      const t = e.changedTouches[0];
      const dy = t ? start.y - t.clientY : 0;
      const speed = Math.abs(dy) / Math.max(1, e.timeStamp - start.t);
      if (Math.abs(dy) < 12 || speed < 0.3) return;
      const to = pointFrom(start.top, Math.sign(dy));
      if (to !== null) glideScroll(scroller, to, false);
    };

    // 방향키 · Page Up/Down · 스페이스 — 글을 쓰는 칸 · 창 · 버튼 위에서는 그대로 둔다.
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable], [role=dialog]",
        )
      )
        return;
      let dir = 0;
      if (e.key === "ArrowDown" || e.key === "PageDown") dir = 1;
      else if (e.key === "ArrowUp" || e.key === "PageUp") dir = -1;
      else if (e.key === " " && !target?.closest("button, a, [role=button]")) {
        dir = e.shiftKey ? -1 : 1;
      }
      if (!dir) return;
      e.preventDefault();
      move(dir);
    };

    scroller.addEventListener("wheel", onWheel, { passive: false });
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd, { passive: true });
    scroller.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("keydown", onKey);
      stopGlide?.();
    };
  }, [root]);
}

/* ── 첫 화면 ─────────────────────────────────────────────────────────── */

/** 첫 제목 끝에서 돌아가며 바뀌는 낱말 — 고객이 매장에서 브랜드를 만나는 방법. 모두 "~고 가는 브랜드"로 이어진다. 뜻이 비슷한 낱말(받고 · 들고 · 담고)은 떨어뜨려 둔다. */
const HERO_WORDS = [
  "보고",
  "맛보고",
  "써 보고",
  "찍고",
  "받고",
  "마시고",
  "즐기고",
  "느끼고",
  "들고",
  "만나고",
  "발견하고",
  "알고",
  "반하고",
  "담고",
  "공유하고",
  "소문내고",
  "기억하고",
];

/** 콜라보 구성 사진(세로 4:5 안팎) — 원본 비율은 FORMAT_COPY 사진마다 다르다. */
const formatShot = (k: CollabScopeKey, w = 4, h = 5): MarqueeShot => ({
  src: FORMAT_COPY[k].image,
  position: FORMAT_COPY[k].position,
  w,
  h,
});

type MarqueeShot = { src: string; position?: string; w: number; h: number };

const CP = "/images/collab_photos/";

/**
 * 첫 화면 아래 흐르는 사진 — 실제 콜라보 현장(collab_photos) + 콜라보 구성 사진 + 매장 선반. 칸 높이는 같고 폭은 사진 원본 비율대로.
 * 현장 사진은 { src, w, h }(원본 픽셀 크기)로. 같은 브랜드가 붙지 않게 섞은 순서(끝과 처음도 이어 보인다).
 */
const MARQUEE: MarqueeShot[] = [
  formatShot("print"),
  { src: `${CP}fila-1.jpg`, w: 2600, h: 1898 },
  { src: `${CP}darkmoon-3.jpg`, w: 2600, h: 1950 },
  formatShot("menu"),
  { src: `${CP}gucci-2.jpg`, w: 1328, h: 1389 },
  { src: `${CP}fila-5.jpg`, w: 2600, h: 2044 },
  formatShot("goods", 3, 4),
  { src: `${CP}darkmoon-1.jpg`, w: 2600, h: 2351 },
  { src: `${CP}fila-3.jpg`, w: 2600, h: 1809 },
  { src: "/images/partners_2.png", w: 1536, h: 1024 },
  { src: `${CP}darkmoon-5.jpg`, w: 2600, h: 1950 },
  { src: `${CP}fila-6.jpg`, w: 2600, h: 1950 },
  formatShot("dp"),
  { src: `${CP}gucci-1.jpg`, w: 2526, h: 1419 },
  { src: `${CP}darkmoon-4.jpg`, w: 2452, h: 2600 },
  formatShot("supplies"),
  { src: `${CP}fila-2.jpg`, w: 2600, h: 1950 },
  { src: `${CP}darkmoon-2.jpg`, w: 2600, h: 1950 },
  { src: `${CP}fila-4.jpg`, w: 2600, h: 2237 },
  formatShot("space"),
];

const MARQUEE_UNITS = MARQUEE.reduce((sum, m) => sum + m.w / m.h + 0.06, 0);

/**
 * 띠 한 줄(반복 단위) — 사진이 적으면 넓은 화면보다 짧아 끝이 비어 보이므로, 칸 폭 합이 높이의 14배를 넘을 때까지 이어 붙인다
 * (높이 300px이면 4,200px — 아주 넓은 화면보다 길다).
 */
const MARQUEE_LOOP: MarqueeShot[] = Array.from(
  { length: Math.max(1, Math.ceil(14 / MARQUEE_UNITS)) },
  () => MARQUEE,
).flat();

/** 한 바퀴 시간 — 한 줄의 칸 폭 합에 비례해, 사진 수와 상관없이 흐르는 빠르기는 같다. */
const MARQUEE_SECONDS = Math.round(
  (MARQUEE_UNITS * MARQUEE_LOOP.length * 7) / MARQUEE.length,
);

/**
 * 첫 화면 — 가운데 큰 두 줄 제목(끝 낱말이 보고 → 맛보고 → 써 보고 …로 빠르게 바뀌고, 제목에 마우스를 올리면 멈춤) · 짧은 한 줄 · 버튼 둘,
 * 아래 끝에서 끝까지 콜라보 사진이 천천히 흐른다.
 * 바탕은 흰 판 위에 새 UI 바깥 바탕과 같은 결의 색 번짐(살구 · 하늘 · 라벤더)을 조금 더 진하게 — 사이드 메뉴 · 바깥 바탕과 어울리게.
 */
function Hero({
  onRequest,
  onMore,
}: {
  onRequest: () => void;
  onMore: () => void;
}) {
  const [hold, setHold] = useState(false);
  return (
    <section className="relative flex min-h-[calc(100cqh-var(--partners-tabbar-space,0px))] flex-col overflow-hidden bg-surface text-gray-900">
      <HeroBackdrop />
      <div className="relative mx-auto flex w-full max-w-[1200px] flex-1 flex-col items-center justify-center px-[16px] pt-[64px] pb-[40px] text-center sm:px-[24px] sm:pt-[min(80px,8cqh)] sm:pb-[min(56px,5cqh)]">
        <Reveal className="flex flex-col items-center">
          {/* 휴대폰 크기는 폭에서 거꾸로 잡는다 — 가장 긴 둘째 줄("발견하고 가는 브랜드")이 약 8em이라 /8.4면 좌우 여백 안에 한 줄로 들어간다. */}
          <h1
            onMouseEnter={() => setHold(true)}
            onMouseLeave={() => setHold(false)}
            className="text-[clamp(28px,calc((100cqw_-_32px)/8.4),50px)] leading-[1.15] font-semibold tracking-[-0.045em] sm:text-[min(108px,8.8cqw,11cqh)]"
          >
            <span className="sr-only">
              매장에서 {HERO_WORDS.join(", ")} 가는 브랜드
            </span>
            <span aria-hidden className="flex flex-col items-center">
              <span>매장에서</span>
              <span>
                <RotatingWord paused={hold} /> 가는 브랜드
              </span>
            </span>
          </h1>
          <HeroProof />
        </Reveal>
        <Reveal
          delay={160}
          className="mt-[28px] flex flex-wrap justify-center gap-[8px] sm:mt-[min(40px,4cqh)] sm:gap-[10px]"
        >
          <Button
            variant="ghost"
            onPress={onRequest}
            className={cn(
              ctaClass(true, false),
              CTA_BUTTON_RESET,
              "shadow-[0_10px_24px_-10px_rgba(38,42,61,0.55)]",
            )}
          >
            콜라보 의뢰하기
            <CtaArrow />
          </Button>
          <Button
            variant="ghost"
            onPress={onMore}
            className={cn(
              ctaClass(false, false),
              CTA_BUTTON_RESET,
              "border-transparent bg-white/80 shadow-[0_1px_2px_rgba(20,18,14,0.06),0_8px_20px_-12px_rgba(20,18,14,0.25)] ring-1 ring-black/[0.06] backdrop-blur",
            )}
          >
            한눈에 보기
            <ArrowDownIcon className="size-[14px] sm:size-[16px]" />
          </Button>
        </Reveal>
      </div>
      <Reveal delay={240}>
        <Marquee />
      </Reveal>
    </section>
  );
}

/** 첫 화면 한 줄 앞 동그라미 사진 — 성수동 카페. */
const HERO_FACES = [
  "/images/collab_cafe/cafe_3.jpg",
  "/images/collab_cafe/cafe_2.jpg",
  "/images/collab_cafe/cafe_1.jpg",
];

/**
 * 제목 아래 한 줄 — 겹친 매장 사진 + 한 문장(매장 수는 0에서 세어 올라감).
 * 숫자 칸은 마지막 숫자 폭으로 미리 잡아 둬서, 세는 동안 줄이 흔들리지 않는다.
 */
function HeroProof() {
  return (
    <p className="mt-[18px] sm:mt-[min(30px,3cqh)]">
      <span className="sr-only">
        성수동 {SEONGSU_CAFE_COUNT}매장+, 의뢰 한 번으로
      </span>
      <span
        aria-hidden
        className="inline-flex items-center gap-[10px] text-[15px] text-gray-500 sm:gap-[12px] sm:text-[20px]"
      >
        <span className="flex">
          {HERO_FACES.map((src, i) => (
            <span
              key={src}
              className={cn(
                "relative size-[28px] overflow-hidden rounded-full bg-gray-100 ring-2 ring-white sm:size-[36px] dark:ring-gray-900",
                i > 0 && "-ml-[9px] sm:-ml-[11px]",
              )}
            >
              <Image
                src={src}
                alt=""
                fill
                sizes="72px"
                className="object-cover"
              />
            </span>
          ))}
        </span>
        <span>
          성수동{" "}
          <StoreTotal className="font-semibold text-gray-900" />
          , 의뢰 한 번으로.
        </span>
      </span>
    </p>
  );
}

/**
 * 성수동 매장 수 "147매장+" — 화면에 들어오면 0부터 세어 올라간다.
 * 칸은 마지막 숫자 폭으로 미리 잡아 둬서(보이지 않는 겹), 세는 동안 줄이 흔들리지 않는다. 읽어 주는 글은 쓰는 쪽에서 따로.
 */
function StoreTotal({ className }: { className?: string }) {
  const [ref, value] = useCountUp(SEONGSU_CAFE_COUNT);
  return (
    <span ref={ref} className={cn("inline-grid", className)}>
      <span className="invisible [grid-area:1/1]">
        {SEONGSU_CAFE_COUNT}매장+
      </span>
      <span className="text-right [grid-area:1/1]">{value}매장+</span>
    </span>
  );
}

/**
 * 첫 화면 바탕 — 흰 판 위에 (1) 가운데만 보이고 가장자리로 사라지는 옅은 격자, (2) 라벤더 · 살구 · 하늘 색 덩어리 셋이 아주 천천히 떠다닌다.
 * 색은 새 UI 바깥 바탕과 같은 결. 덩어리는 가장자리에서 완전히 투명해지고(closest-side) 사진 띠 위에서 다 옅어져, 아래 흰 내용과 이음매가 없다.
 */
function HeroBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(20,18,14,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(20,18,14,0.045)_1px,transparent_1px)] bg-size-[64px_64px] [mask-image:radial-gradient(ellipse_62%_52%_at_50%_34%,black,transparent_78%)] dark:opacity-0" />
      <span className="absolute top-[-14%] left-1/2 size-[min(78cqw,980px)] -translate-x-1/2 animate-[intro4-drift-a_19s_ease-in-out_infinite_alternate] rounded-full bg-[radial-gradient(closest-side,rgba(158,118,255,0.30),transparent)] motion-reduce:animate-none dark:opacity-60" />
      <span className="absolute -top-[18%] -right-[8%] size-[min(56cqw,760px)] animate-[intro4-drift-b_23s_ease-in-out_infinite_alternate] rounded-full bg-[radial-gradient(closest-side,rgba(255,168,128,0.30),transparent)] motion-reduce:animate-none dark:opacity-50" />
      <span className="absolute top-[14%] -left-[12%] size-[min(50cqw,660px)] animate-[intro4-drift-c_21s_ease-in-out_infinite_alternate] rounded-full bg-[radial-gradient(closest-side,rgba(128,168,255,0.26),transparent)] motion-reduce:animate-none dark:opacity-50" />
    </div>
  );
}

/** 바뀌는 낱말 + 끝에 첫 낱말을 한 번 더(마지막 → 처음도 같은 방향으로 올라가게). */
const ROLL_WORDS = [...HERO_WORDS, HERO_WORDS[0]];
/** 낱말 칸 높이(em) — 제목 줄 높이(leading-[1.15])와 같아야 옆 글자와 바닥선이 맞는다. */
const ROLL_STEP = 1.15;
/** 낱말이 바뀌는 간격 · 굴러 올라가는 시간(ms). */
const ROLL_EVERY_MS = 850;
const ROLL_MOVE_MS = 360;

/**
 * 바뀌는 낱말 — 칸 안에서 낱말이 위로 굴러 올라가며 바뀐다(나가는 낱말과 들어오는 낱말이 함께 움직이고 칸이 자른다).
 * 칸 폭도 낱말 폭으로 부드럽게 줄고 늘어, 뒤 "가는 브랜드"가 튀지 않고 미끄러진다. 폭은 글자 크기가 바뀔 때마다 다시 잰다.
 * paused(제목에 마우스를 올림)면 지금 낱말에 멈춘다. 움직임 줄이기 설정이면 "보고"에 머문다.
 */
function RotatingWord({ paused }: { paused: boolean }) {
  const [i, setI] = useState(0);
  const [jump, setJump] = useState(false);
  const [widths, setWidths] = useState<number[]>([]);
  const words = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const els = words.current;
    // 낱말마다 지켜본다 — 웹 글꼴은 글자 묶음별로 늦게 받아져서(예: "만" · "견"), 첫 낱말 폭은 그대로인데
    // 다른 낱말만 넓어질 수 있다. 처음 지켜볼 때 한 번 불리므로 따로 재지 않아도 된다.
    const ro = new ResizeObserver(() =>
      setWidths(els.map((e) => e?.offsetWidth ?? 0)),
    );
    els.forEach((e) => e && ro.observe(e));
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setI((v) => v + 1), ROLL_EVERY_MS);
    return () => window.clearInterval(t);
  }, [paused]);

  // 첫 낱말 복사본에 닿으면, 움직임이 끝난 뒤 움직임 없이 진짜 첫 낱말 자리로 돌린다.
  useEffect(() => {
    if (i < ROLL_WORDS.length - 1) return;
    const t = window.setTimeout(() => {
      setJump(true);
      setI(0);
    }, ROLL_MOVE_MS + 60);
    return () => window.clearTimeout(t);
  }, [i]);
  useEffect(() => {
    if (!jump) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setJump(false));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [jump]);

  return (
    <span
      style={{
        width: widths[i] ? `${widths[i]}px` : undefined,
        height: `${ROLL_STEP}em`,
        transitionDuration: jump ? undefined : `${ROLL_MOVE_MS}ms`,
      }}
      className={cn(
        "relative inline-block overflow-clip align-top",
        !jump && "transition-[width] ease-[cubic-bezier(0.22,1,0.36,1)]",
      )}
    >
      <span
        style={{
          transform: `translateY(-${i * ROLL_STEP}em)`,
          transitionDuration: jump ? undefined : `${ROLL_MOVE_MS}ms`,
        }}
        className={cn(
          "relative flex flex-col items-center",
          !jump &&
            "transition-transform ease-[cubic-bezier(0.22,1,0.36,1)]",
        )}
      >
        {ROLL_WORDS.map((w, k) => (
          <span
            key={k}
            ref={(el) => {
              words.current[k] = el;
            }}
            style={{ height: `${ROLL_STEP}em`, lineHeight: `${ROLL_STEP}em` }}
            className="block px-[0.14em] font-bold whitespace-nowrap text-primary"
          >
            {w}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * 사진 띠 — 같은 줄을 두 번 이어 붙여 절반만큼 왼쪽으로 민다. 두 줄이 똑같아야(칸 폭 · 간격 · 높이) 절반 지점이 처음과 겹쳐 이음매 없이 돈다.
 * 그래서 칸마다 엇갈리게 내리지 않고, 간격은 칸 오른쪽 여백으로 둔다. 사진은 처음부터 모두 받아 둔다(밀려 들어올 때 빈 칸이 보이지 않게).
 * 양 끝은 흐려지고, 마우스를 올리면 멈추고, 움직임 줄이기 설정이면 서 있다.
 */
function Marquee() {
  const row = [...MARQUEE_LOOP, ...MARQUEE_LOOP];
  return (
    <div
      aria-hidden
      className="relative w-full overflow-hidden pb-[40px] [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)] sm:pb-[min(64px,6cqh)]"
    >
      <ul
        style={{ animationDuration: `${MARQUEE_SECONDS}s` }}
        className="flex w-max animate-[intro4-marquee_linear_infinite] will-change-transform hover:[animation-play-state:paused] motion-reduce:animate-none"
      >
        {row.map((m, i) => (
          <li
            key={`${m.src}-${i}`}
            className="shrink-0 pr-[10px] sm:pr-[16px]"
          >
            <div
              style={{ aspectRatio: `${m.w} / ${m.h}` }}
              className="relative h-[184px] overflow-hidden rounded-[18px] bg-gray-100 shadow-[0_14px_30px_-18px_rgba(20,18,14,0.45)] sm:h-[min(300px,29cqh)] sm:rounded-[24px]"
            >
              <Image
                src={m.src}
                alt=""
                fill
                loading="eager"
                sizes={`${Math.ceil((m.w / m.h) * 300)}px`}
                className="object-cover"
                style={m.position ? { objectPosition: m.position } : undefined}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── 육하원칙: 한 장면에 하나씩 넘겨 보는 무대 ───────────────────────── */

/** 한 항목이 차지하는 스크롤 길이(스크롤 칸 높이에 대한 비율). 무대 칸 높이 h-[400cqh] = 100 + 다섯 번 × 60. */
const STEP_RATIO = 0.6;

type Item = { answer: ReactNode; note: ReactNode; visual: ReactNode };

/** 큰 답이 줄을 바꿀 때 함께 있어야 하는 말 묶음 — "알리고 / 싶을 때"처럼 뜻 단위로만 꺾인다. */
function Keep({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

const PANEL: Record<(typeof SIX)[number]["key"], Item> = {
  who: {
    answer: "브랜드",
    note: "고객을 직접 만나고 싶은 브랜드라면 누구나.",
    visual: <BrandKinds />,
  },
  when: {
    answer: (
      <>
        알리고 <Keep>싶을 때</Keep>
      </>
    ),
    note: "기간만 고르면 일정은 admix가 맞춥니다.",
    visual: <MonthCalendar />,
  },
  where: {
    answer: <WhereAnswer />,
    note: "고객이 머무는 매장에서 브랜드를 선보입니다.",
    visual: <WhereMapCard />,
  },
  what: {
    answer: "콜라보 구성",
    note: "필요한 것만 골라 매장마다 조합합니다.",
    visual: <FormatsBoard />,
  },
  how: {
    answer: (
      <>
        의뢰 <Keep>한 번으로</Keep>
      </>
    ),
    note: (
      <>
        제작물은 직접 보내셔도, <Keep>맡기셔도 됩니다.</Keep>
      </>
    ),
    visual: <Steps />,
  },
  why: {
    answer: "고객이 직접 경험하도록",
    note: "광고판이 아니라 고객이 머무는 공간에서 브랜드를 만납니다.",
    visual: <WhyPhoto />,
  },
};

/**
 * 육하원칙 — 한 화면짜리 무대가 붙어 있고, 스크롤하면 항목이 하나씩 넘어간다(휴대폰도 같다).
 * 휠 한 번 · 한 번 밀기 · 방향키 한 번에 한 항목씩 넘어간다(useStepScroll — 첫 화면과 끝도 한 자리).
 * 위: 제목 + 진행 길(흰 알약이 지금 항목, 누르면 그 항목으로). 아래: PC는 왼쪽 글자 | 오른쪽 그림 판, 휴대폰은 글자 위 · 그림 판이 남은 높이를 채운다.
 * 바뀔 때 글자는 가림막 안에서 밀려 올라오고 그림 판은 살짝 커지며 나타난다. 그림 판은 모두 같은 회색 판(Stage) 안에서 판 크기에 맞춰 줄고 는다.
 */
function Six() {
  const root = useRef<HTMLElement>(null);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const el = root.current;
    const scroller = el ? scrollerOf(el) : null;
    if (!el || !scroller) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const step = scroller.clientHeight * STEP_RATIO;
      const passed =
        scroller.getBoundingClientRect().top - el.getBoundingClientRect().top;
      // 한 항목 길이의 40%만 내려도 다음으로 — 한두 번 굴리면 바로 넘어간다.
      const next = Math.floor((passed + step * 0.6) / step);
      setIdx(Math.max(0, Math.min(SIX.length - 1, next)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  const go = (i: number) => {
    const el = root.current;
    const scroller = el ? scrollerOf(el) : null;
    if (!el || !scroller) return;
    glideTo(el, -i * scroller.clientHeight * STEP_RATIO);
  };

  const s = SIX[idx];
  const item = PANEL[s.key];
  return (
    <section id={SIX_ID} ref={root} className="relative h-[400cqh]">
      {/* lg 미만은 아래 여백을 넉넉히 — 맨 위로 · 전화 버튼이 그림 판을 가리지 않게. */}
      <div className="sticky top-0 flex h-[calc(100cqh-var(--partners-tabbar-space,0px))] flex-col overflow-hidden">
        <div className="mx-auto flex min-h-0 w-full max-w-[1200px] flex-1 flex-col px-[16px] pt-[18px] pb-[76px] sm:px-[24px] sm:pt-[28px] sm:pb-[84px] lg:px-[40px] lg:pt-[min(56px,6cqh)] lg:pb-[min(48px,5cqh)]">
          <div className="flex flex-col gap-[14px] lg:flex-row lg:items-end lg:justify-between lg:gap-[48px]">
            {/* 제목 — 작은 심볼 + "admix 콜라보" 위 줄, 아래 큰 물음(굵지 않게). 키 작은 휴대폰은 위 줄을 뺀다. */}
            <div className="flex flex-col">
              <p className="flex items-center gap-[6px] text-[12px] font-semibold tracking-[-0.01em] text-gray-500 sm:text-[14px] lg:gap-[8px] lg:text-[15px] max-lg:[@media(max-height:700px)]:hidden">
                <Image
                  src="/service/symbol.svg"
                  alt=""
                  width={18}
                  height={18}
                  className="size-[14px] sm:size-[16px] lg:size-[18px]"
                />
                admix 콜라보
              </p>
              <h2 className="mt-[4px] text-[20px] leading-[1.2] font-medium tracking-[-0.03em] text-gray-900 sm:text-[24px] lg:mt-[6px] lg:text-[28px]">
                왜 해야 할까?
              </h2>
            </div>
            {/* 진행 — 옅은 회색 길 위로 지나온 만큼 조금 짙게 차오르고, 그 끝의 흰 알약이 지금 항목으로 미끄러진다. */}
            <div className="relative w-full rounded-full bg-black/[0.04] p-[4px] lg:w-[min(560px,50%)] dark:bg-white/[0.06]">
              <span
                aria-hidden
                style={{ width: `calc((100% - 8px) / ${SIX.length} * ${idx + 1})` }}
                className="absolute inset-y-[4px] left-[4px] rounded-full bg-black/[0.045] transition-[width] duration-500 ease-[cubic-bezier(0.2,0.9,0.2,1)] motion-reduce:transition-none dark:bg-white/[0.06]"
              />
              <span
                aria-hidden
                style={{ transform: `translateX(${idx * 100}%)` }}
                className="absolute inset-y-[4px] left-[4px] w-[calc((100%-8px)/6)] rounded-full bg-surface shadow-[0_1px_2px_rgba(20,18,14,0.08),0_6px_14px_-6px_rgba(20,18,14,0.24)] transition-transform duration-500 ease-[cubic-bezier(0.2,0.9,0.2,1)] motion-reduce:transition-none"
              />
              <ol className="relative grid grid-cols-6">
                {SIX.map((v, i) => (
                  <li key={v.key}>
                    <Button
                      variant="ghost"
                      onPress={() => go(i)}
                      aria-current={i === idx ? "step" : undefined}
                      className={cn(
                        CTA_BUTTON_RESET,
                        "h-[30px] w-full min-w-0 rounded-full bg-transparent px-0 text-[11px] font-semibold tracking-[0.01em] transition-colors hover:bg-transparent data-[hovered=true]:bg-transparent data-[pressed=true]:bg-transparent sm:h-[36px] sm:text-[13px] sm:tracking-[0.04em]",
                        i === idx
                          ? "text-gray-900"
                          : i < idx
                            ? "text-gray-600 hover:text-gray-900"
                            : "text-gray-400 hover:text-gray-600",
                      )}
                    >
                      {v.w}
                    </Button>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <div className="mt-[22px] flex min-h-0 flex-1 flex-col lg:mt-0 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-x-[64px]">
            {/* 휴대폰은 글자 칸 높이를 두 줄 제목에 맞춰 고정 — 항목마다 그림 판 크기가 흔들리지 않게. 키 작은 휴대폰은 설명 줄을 빼 그림 판 자리를 남긴다. */}
            <div
              key={`t-${s.key}`}
              className="flex h-[164px] shrink-0 flex-col items-start sm:h-[200px] lg:h-auto max-lg:[@media(max-height:700px)]:h-[96px]"
            >
              <Rise delay={0}>
                <p className="flex items-center gap-[12px] text-[13px] font-semibold tracking-[0.06em] text-primary sm:text-[14px] lg:text-[15px]">
                  {s.w}
                  <span aria-hidden className="h-px w-[28px] bg-current lg:w-[32px]" />
                </p>
              </Rise>
              <Rise delay={60} className="mt-[10px] lg:mt-[18px]">
                <h3 className="text-[32px] leading-[1.12] font-bold tracking-[-0.05em] break-keep text-gray-900 sm:text-[44px] lg:text-[min(84px,6.2cqw)] lg:leading-[1.08]">
                  {item.answer}
                </h3>
              </Rise>
              <Rise delay={140} className="mt-[10px] lg:mt-[22px] max-lg:[@media(max-height:700px)]:hidden">
                <p className="max-w-[440px] text-[14px] leading-[1.55] break-keep text-gray-500 sm:text-[16px] lg:text-[18px] lg:leading-[1.6]">
                  {item.note}
                </p>
              </Rise>
            </div>
            <div
              key={`v-${s.key}`}
              className="flex min-h-0 flex-1 items-center animate-[intro4-pop_0.6s_cubic-bezier(0.2,0.9,0.2,1)_both] motion-reduce:animate-none lg:flex-none"
            >
              {item.visual}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** 글자 한 덩이 — 바뀔 때 가림막 안에서 아래에서 밀려 올라온다. */
function Rise({
  children,
  delay,
  className,
}: {
  children: ReactNode;
  delay: number;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden pb-[0.08em]", className)}>
      <div
        style={{ animationDelay: `${delay}ms` }}
        className="animate-[intro4-rise_0.7s_cubic-bezier(0.2,0.9,0.1,1)_both] motion-reduce:animate-none"
      >
        {children}
      </div>
    </div>
  );
}

/** 판이 화면에 들어왔는지 — 한 번 들어오면 그대로. 그림 속 움직임을 시작하는 데 쓴다. */
function useInView<T extends HTMLElement>(threshold = 0.35) {
  const [el, ref] = useState<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setInView(true);
        io.disconnect();
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, threshold]);
  return [ref, inView] as const;
}

/* ── 항목 그림 — 회색 판 위 흰 카드, 초록 체크, 작은 화면 그림(소개 3과 같은 결) ── */

const CHECK_ICON = "/icons/square-check.svg";

/**
 * 그림 판 — 모든 항목이 같은 회색 판(bare면 바탕 없이 자리만): 태블릿 · PC는 5:4(태블릿은 남은 높이를 넘지 않게), 휴대폰은 남은 높이를 채운다.
 * 판이 크기 기준(container-type: size)이라 안쪽 글자 · 여백은 cqw로 판 크기에 맞춰 줄고 는다.
 */
function Stage({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  return (
    <div
      className={cn(
        "relative h-full w-full [container-type:size] sm:aspect-[5/4] sm:h-auto sm:max-h-full lg:max-h-none",
        !bare && "overflow-hidden rounded-[24px] bg-gray-50 lg:rounded-[28px] dark:bg-white/[0.04]",
      )}
    >
      <div className={cn("absolute inset-0 flex flex-col", !bare && "p-[3.6cqw]")}>{children}</div>
    </div>
  );
}

/** 흰 카드 · 칩 · 글자 크기 — 판 크기에 맞춰 줄고 는다. */
const CARD =
  "rounded-[clamp(12px,2.8cqw,20px)] bg-surface shadow-[0_24px_56px_-36px_rgba(22,19,31,0.45)] ring-1 ring-gray-100 dark:ring-white/10";
const CHIP =
  "flex items-center gap-[clamp(6px,1.4cqw,10px)] rounded-[clamp(10px,2.2cqw,16px)] px-[clamp(9px,2cqw,14px)] py-[clamp(7px,1.8cqw,12px)] text-[clamp(12px,2.4cqw,15px)] font-semibold break-keep text-gray-800";
const LABEL = "text-[clamp(11px,2.2cqw,14px)] font-semibold text-gray-500";

/** 판이 바뀌면 안쪽 줄이 차례로 살짝 떠오른다. */
const RISE =
  "transition-[opacity,translate] duration-500 ease-out motion-reduce:transition-none";
function rise(on: boolean, i: number) {
  return {
    className: on ? "translate-y-0 opacity-100" : "translate-y-[8px] opacity-0",
    style: { transitionDelay: on ? `${120 + i * 70}ms` : "0ms" },
  };
}

function Tick({ className }: { className?: string }) {
  return (
    <MaskIcon
      src={CHECK_ICON}
      className={cn("size-[clamp(15px,3cqw,20px)] shrink-0 text-emerald-500", className)}
    />
  );
}

/** 누가 — 콜라보를 한 업종 넷, 사진은 실제 매장 콜라보 현장(칸에 덜 잘리게 정사각형에 가까운 사진). */
const BRAND_KINDS = [
  {
    kind: "뷰티",
    note: "선물 가방과 디저트",
    src: "/images/collab_photos/gucci-2.jpg",
    position: "50% 62%",
  },
  {
    kind: "패션",
    note: "매장 앞 포스터",
    src: "/images/collab_photos/fila-1.jpg",
    position: "45% 50%",
  },
  {
    kind: "엔터테인먼트",
    note: "창가 포스터",
    src: "/images/collab_photos/darkmoon-3.jpg",
    position: "50% 40%",
  },
  {
    kind: "식음료",
    note: "협업 메뉴",
    src: FORMAT_COPY.menu.image,
    position: FORMAT_COPY.menu.position,
  },
];

/**
 * 누가 — 바탕 없이 업종 사진 넷을 2 × 2로 크게, 오른쪽 줄은 조금 내려 위 · 아래로 엇갈리게.
 * 업종 · 한 일은 사진 아래쪽 어두운 그늘 위 흰 글자. 칸 크기는 판 높이를 나눠 채운다(휴대폰 · PC 같은 짜임).
 */
function BrandKinds() {
  const [ref, on] = useInView<HTMLUListElement>(0.3);
  return (
    <Stage bare>
      <ul
        ref={ref}
        className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-[3cqw] pb-[7cqw]"
      >
        {BRAND_KINDS.map((v, i) => {
          const r = rise(on, i);
          return (
            <li key={v.kind} className={cn("flex min-h-0", i % 2 === 1 && "translate-y-[7cqw]")}>
              <div
                style={r.style}
                className={cn(
                  "relative isolate flex min-h-0 w-full flex-col justify-end overflow-hidden rounded-[clamp(14px,3cqw,22px)] shadow-[0_18px_40px_-20px_rgba(22,19,31,0.5)]",
                  RISE,
                  r.className,
                )}
              >
                <ImageSlot
                  src={v.src}
                  position={v.position}
                  sizes="(min-width: 1024px) 320px, 50vw"
                  className="absolute inset-0 -z-10 h-full w-full"
                />
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 -z-10 h-[62%] bg-linear-to-t from-black/70 via-black/25 to-transparent"
                />
                <span className="p-[clamp(10px,2.8cqw,20px)]">
                  <span className="block text-[clamp(15px,3.8cqw,24px)] leading-[1.25] font-bold tracking-[-0.03em] text-white">
                    {v.kind}
                  </span>
                  <span className="mt-[2px] block truncate text-[clamp(12px,2.5cqw,15px)] text-white/80 [@container(max-height:300px)]:hidden">
                    {v.note}
                  </span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </Stage>
  );
}

type Phase = "prep" | "install" | "run" | "removal";

/** 달력 예시 — 6월 1일이 화요일인 달, 콜라보는 토요일부터 2주, 앞뒤로 설치 · 철수 이틀, 그 앞은 준비. */
const CAL = { month: 6, lead: 2, days: 30 };
function phaseOf(d: number): Phase | null {
  if (d >= 12 && d <= 25) return "run";
  if (d >= 10 && d <= 11) return "install";
  if (d >= 26 && d <= 27) return "removal";
  if (d >= 1 && d <= 9) return "prep";
  return null;
}
const PHASE_CELL: Record<Phase, string> = {
  prep: "bg-gray-100 text-gray-600 dark:bg-white/[0.07]",
  install: "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200",
  run: "bg-primary-100 text-primary-700 dark:bg-primary-500/20 dark:text-primary-200",
  removal: "bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200",
};
const PHASE_LEGEND: { key: Phase; label: string; dot: string }[] = [
  { key: "prep", label: "준비", dot: "bg-gray-300" },
  { key: "install", label: "설치 2일", dot: "bg-amber-400" },
  { key: "run", label: "콜라보 14일", dot: "bg-primary" },
  { key: "removal", label: "철수 2일", dot: "bg-sky-400" },
];

/**
 * 언제 — 바탕 판 없이 흰 카드 하나: 콜라보 기간(토요일부터 2주), 달력(준비 → 설치 → 콜라보 → 철수 순서로 하루씩 칠해짐), 아래 범례.
 * 흰 바탕에 묻히지 않게 카드는 옅은 테두리 + 넓은 그림자. 구간마다 따로 둥근 띠, 다른 구간과 붙는 곳은 살짝 띄운다. 콜라보 첫날 · 마지막 날만 진한 보라.
 */
function MonthCalendar() {
  const [ref, on] = useInView<HTMLDivElement>(0.3);
  const R = "clamp(6px,1.4cqw,10px)";
  return (
    <Stage bare>
      <div
        ref={ref}
        className="flex min-h-0 flex-1 flex-col rounded-[clamp(14px,3cqw,22px)] bg-surface px-[4.4cqw] py-[3.8cqw] shadow-[0_22px_50px_-24px_rgba(22,19,31,0.28)] ring-1 ring-gray-200/80 dark:ring-white/10"
      >
        <div className="flex items-start justify-between gap-[12px]">
          <span>
            <span className={cn(LABEL, "block")}>콜라보 기간</span>
            <span className="mt-[2px] block text-[clamp(14px,3.2cqw,20px)] font-bold tracking-[-0.03em] text-gray-900">
              {CAL.month}월 12일(토) ~ {CAL.month}월 25일(금)
            </span>
          </span>
          <span className="rounded-[clamp(8px,1.8cqw,12px)] bg-primary-50 px-[clamp(8px,1.8cqw,12px)] py-[clamp(4px,1cqw,6px)] text-[clamp(12px,2.6cqw,16px)] font-bold text-primary dark:bg-primary-500/20 dark:text-primary-200">
            2주
          </span>
        </div>
        <div
          aria-hidden
          className="mt-[2.4cqw] grid min-h-0 flex-1 grid-cols-7 gap-y-[clamp(2px,0.8cqh,5px)] text-center text-[clamp(10px,2cqw,13px)] font-medium text-gray-500 [align-content:safe_center]"
        >
          {["일", "월", "화", "수", "목", "금", "토"].map((d) => (
            <span key={d} className="pb-[clamp(2px,1cqh,6px)] text-gray-400">
              {d}
            </span>
          ))}
          {Array.from({ length: CAL.lead }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length: CAL.days }, (_, i) => {
            const d = i + 1;
            const p = phaseOf(d);
            const col = (CAL.lead + i) % 7;
            const first = p && (phaseOf(d - 1) !== p || col === 0);
            const last = p && (phaseOf(d + 1) !== p || col === 6);
            const edge = p === "run" && (d === 12 || d === 25);
            return (
              <span
                key={d}
                style={{
                  borderTopLeftRadius: first ? R : undefined,
                  borderBottomLeftRadius: first ? R : undefined,
                  borderTopRightRadius: last ? R : undefined,
                  borderBottomRightRadius: last ? R : undefined,
                  transitionDelay: p && on ? `${d * 22}ms` : undefined,
                }}
                className={cn(
                  "flex h-[clamp(18px,8.6cqh,42px)] items-center [@container(max-height:300px)]:h-[18px] justify-center transition-colors duration-300 motion-reduce:transition-none",
                  // 다른 구간 바로 뒤에 붙는 날은 살짝 띄워 구간이 갈리게.
                  first && col !== 0 && phaseOf(d - 1) && "ml-[3px]",
                  p && on && (edge ? "bg-primary font-bold text-white" : PHASE_CELL[p]),
                )}
              >
                {d}
              </span>
            );
          })}
        </div>
        <ul className="mt-[2.4cqw] flex flex-wrap gap-x-[clamp(10px,2.6cqw,20px)] gap-y-[6px] border-t border-gray-100 pt-[2.4cqw] dark:border-white/10">
          {PHASE_LEGEND.map((v, i) => {
            const r = rise(on, 2 + i);
            return (
              <li
                key={v.key}
                style={r.style}
                className={cn(
                  "flex items-center gap-[clamp(5px,1.2cqw,8px)] text-[clamp(11px,2.3cqw,14px)] font-semibold text-gray-700",
                  RISE,
                  r.className,
                )}
              >
                <span aria-hidden className={cn("size-[clamp(7px,1.4cqw,9px)] rounded-full", v.dot)} />
                {v.label}
              </li>
            );
          })}
          <li
            style={rise(on, 2 + PHASE_LEGEND.length).style}
            className={cn(
              "ml-auto self-center text-[clamp(10px,1.9cqw,12px)] font-medium text-gray-400",
              RISE,
              rise(on, 2 + PHASE_LEGEND.length).className,
            )}
          >
            기획에 따라 달라질 수 있습니다.
          </li>
        </ul>
      </div>
    </Stage>
  );
}

/** 어디서 답 — "성수동 147매장+", 숫자는 보라로 세어 올라간다. 좁으면 숫자가 다음 줄로. */
function WhereAnswer() {
  return (
    <>
      <span className="sr-only">성수동 {SEONGSU_CAFE_COUNT}매장 이상</span>
      <span aria-hidden>
        성수동 <StoreTotal className="text-primary" />
      </span>
    </>
  );
}

const STORE_INFO = ["매장 사진", "위치와 운영 시간", "가능한 구성", "좌석 규모"];

/**
 * 어디서 — 바탕 판 없이 지도가 자리 대부분, 아래에 매장 찾기에서 미리 보는 정보 넷(옅은 회색 칩 + 초록 체크).
 * 지도는 매장이 모인 곳일수록 큰 원(bubbles).
 */
function WhereMapCard() {
  const [ref, , started] = useCountUp(SEONGSU_CAFE_COUNT);
  const { data } = useStorePoints(true);
  return (
    <Stage bare>
      <div
        ref={ref}
        className="relative min-h-0 flex-1 [&_figure]:absolute [&_figure]:inset-0 [&_figure]:aspect-auto [&_figure]:h-full [&_figure]:rounded-[clamp(12px,2.8cqw,20px)]"
      >
        <StoreMap
          points={[...(data?.items ?? []), ...(data?.leads ?? [])]}
          cafes
          bubbles
          zoomed
          shown={started}
        />
      </div>
      <ul className="mt-[2cqw] grid shrink-0 grid-cols-2 gap-[1.6cqw]">
        {STORE_INFO.map((v, i) => {
          const r = rise(started, i);
          return (
            <li
              key={v}
              style={r.style}
              className={cn(CHIP, "bg-gray-50 dark:bg-white/[0.05]", RISE, r.className)}
            >
              <Tick />
              {v}
            </li>
          );
        })}
      </ul>
    </Stage>
  );
}

/** 구성마다 해시태그 · 사진 기울기 — 소개 3 첫 화면과 같은 짜임. */
const FORMAT_TAG: Record<CollabScopeKey, string> = {
  print: "#브랜드홍보물",
  goods: "#굿즈와샘플",
  supplies: "#브랜드소모품",
  dp: "#전시와체험",
  menu: "#협업메뉴",
  space: "#공간연출",
};
const TILT = ["-rotate-2", "rotate-[1.5deg]", "-rotate-[1.5deg]", "rotate-2", "-rotate-[1.5deg]", "rotate-[1.5deg]"];

/**
 * 무엇을 — 흰 바탕에 구성 사진 여섯(3 × 2)을 살짝 기울여 놓고, 사진 아래 끝에 해시태그 알약이 반쯤 걸친다.
 * 알약은 먹색 — 흰 알약은 흰 바탕에 반이 묻혀 잘려 보인다. 맨 아래 회색 알약 하나로 여섯 말고도 할 수 있음을 알린다.
 */
function FormatsBoard() {
  const [ref, on] = useInView<HTMLUListElement>(0.3);
  return (
    <Stage bare>
      <ul
        ref={ref}
        className="grid min-h-0 flex-1 grid-cols-3 grid-rows-2 gap-x-[3cqw] gap-y-[5.6cqw] px-[1.2cqw] pt-[1.2cqw] pb-[3.6cqw]"
      >
        {FORMATS.map((f, i) => {
          const r = rise(on, i);
          return (
            <li key={f.key} style={r.style} className={cn("relative min-h-0", RISE, r.className)}>
              <ImageSlot
                src={FORMAT_COPY[f.key].image}
                position={FORMAT_COPY[f.key].position}
                sizes="(min-width: 1024px) 260px, 33vw"
                className={cn(
                  "h-full w-full rounded-[clamp(12px,2.6cqw,20px)] shadow-[0_14px_32px_-10px_rgba(22,19,31,0.3)]",
                  TILT[i],
                )}
              />
              <span className="absolute -bottom-[clamp(10px,2cqw,14px)] left-1/2 -translate-x-1/2 rounded-full bg-gray-900 px-[clamp(8px,1.8cqw,13px)] py-[clamp(4px,0.9cqw,7px)] text-[clamp(10px,2.1cqw,14px)] font-bold whitespace-nowrap text-surface shadow-[0_6px_16px_-6px_rgba(0,0,0,0.45)]">
                {FORMAT_TAG[f.key]}
              </span>
            </li>
          );
        })}
      </ul>
      <p
        style={rise(on, FORMATS.length).style}
        className={cn(
          "mx-auto mt-[clamp(14px,3cqw,22px)] flex shrink-0 items-center gap-[clamp(6px,1.2cqw,8px)] rounded-full bg-gray-100 py-[clamp(5px,1.2cqw,8px)] pr-[clamp(12px,2.6cqw,18px)] pl-[clamp(5px,1.2cqw,8px)] text-[clamp(12px,2.5cqw,16px)] font-bold whitespace-nowrap text-gray-800 dark:bg-white/[0.08]",
          RISE,
          rise(on, FORMATS.length).className,
        )}
      >
        <span className="grid size-[clamp(18px,3.4cqw,24px)] shrink-0 place-items-center rounded-full bg-gray-900 text-surface">
          <PlusIcon className="size-[62%]" />
        </span>
        그 외의 콜라보
      </p>
    </Stage>
  );
}

function stepMini(i: number, on: boolean) {
  switch (i) {
    case 0:
      return <MiniRequest />;
    case 1:
      return <MiniPlan />;
    case 2:
      return <MiniStores done={false} />;
    case 3:
      return <MiniInstall />;
    case 4:
      return <MiniRun />;
    default:
      return <MiniReport on={on} />;
  }
}

/** 어떻게 — 단계마다 흰 카드(위 작은 화면 그림 · 번호와 이름 · 누가 하는지), 넓은 판은 3 × 2 · 좁은 판은 2 × 3. 브랜드가 하는 일은 연보라 칸. */
function Steps() {
  const [ref, on] = useInView<HTMLOListElement>(0.3);
  return (
    <Stage>
      <ol
        ref={ref}
        className="grid min-h-0 flex-1 grid-cols-2 grid-rows-3 gap-[1.8cqw] @min-[560px]:grid-cols-3 @min-[560px]:grid-rows-2"
      >
        {STEPS.map((s, i) => {
          const r = rise(on, i);
          return (
            <li
              key={s.name}
              style={r.style}
              className={cn(CARD, "flex min-h-0 flex-col p-[clamp(6px,1.4cqw,10px)]", RISE, r.className)}
            >
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[clamp(8px,1.8cqw,12px)] bg-gray-50 dark:bg-white/[0.04]">
                <div className="[zoom:0.72] @min-[560px]:[zoom:1.2]">{stepMini(i, on)}</div>
              </div>
              <div className="mt-[clamp(6px,1.4cqw,10px)] flex items-center justify-between gap-[6px] px-[2px] pb-[2px]">
                <span className="min-w-0 truncate text-[clamp(12px,2.6cqw,16px)] font-bold tracking-[-0.02em] text-gray-900">
                  <span className="mr-[4px] font-semibold text-primary">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {s.name}
                </span>
                <span
                  className={cn(
                    "flex shrink-0 items-center gap-[4px] rounded-[6px] border px-[clamp(5px,1cqw,7px)] py-[1px] text-[clamp(10px,1.8cqw,12px)] font-semibold @max-[340px]:hidden",
                    s.brand
                      ? "border-primary-200 bg-primary-50 text-primary-600 dark:border-primary-400/30 dark:bg-primary-500/15 dark:text-primary-300"
                      : "border-gray-200 bg-gray-50 text-gray-500 dark:border-white/10 dark:bg-white/[0.04]",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn("size-[5px] rounded-full", s.brand ? "bg-primary" : "bg-gray-400")}
                  />
                  {s.brand ? "브랜드" : "admix"}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </Stage>
  );
}

/** 왜 — 고객이 브랜드를 만나는 방법 셋, 사진은 그 장면(벽 포스터 · 브랜드 음료 · 테스터). 세로 칸이라 가로 사진은 피한다. */
const EXPERIENCE = [
  {
    name: "봅니다",
    note: "포스터와 공간 연출",
    src: "/images/partners_2.png",
    position: "22% 50%",
  },
  {
    name: "맛봅니다",
    note: "협업 메뉴와 샘플",
    src: FORMAT_COPY.supplies.image,
    position: "50% 60%",
  },
  {
    name: "써 봅니다",
    note: "테스터와 굿즈",
    src: FORMAT_COPY.dp.image,
    position: "55% 50%",
  },
];

/** 왜 — 바탕 없이 세로 사진 셋을 나란히, 방법 이름 · 무엇으로는 사진 아래쪽 그늘 위 흰 글자(누가와 같은 짜임). */
function WhyPhoto() {
  const [ref, on] = useInView<HTMLUListElement>(0.3);
  return (
    <Stage bare>
      <ul ref={ref} className="grid min-h-0 flex-1 grid-cols-3 gap-[2.4cqw]">
        {EXPERIENCE.map((v, i) => {
          const r = rise(on, i);
          return (
            <li
              key={v.name}
              style={r.style}
              className={cn(
                "relative isolate flex min-h-0 flex-col justify-end overflow-hidden rounded-[clamp(14px,3cqw,22px)] shadow-[0_18px_40px_-20px_rgba(22,19,31,0.5)]",
                RISE,
                r.className,
              )}
            >
              <ImageSlot
                src={v.src}
                position={v.position}
                sizes="(min-width: 1024px) 240px, 34vw"
                className="absolute inset-0 -z-10 h-full w-full"
              />
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0 -z-10 h-[50%] bg-linear-to-t from-black/70 via-black/25 to-transparent"
              />
              <span className="p-[clamp(10px,2.8cqw,20px)]">
                <span className="block text-[clamp(15px,3.8cqw,24px)] leading-[1.25] font-bold tracking-[-0.03em] whitespace-nowrap text-white">
                  {v.name}
                </span>
                <span className="mt-[2px] block text-[clamp(11px,2.4cqw,15px)] leading-[1.4] break-keep text-white/80 [@container(max-height:300px)]:hidden">
                  {v.note}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </Stage>
  );
}

/* ── 마무리 ──────────────────────────────────────────────────────────── */

/**
 * 끝 — 첫 화면을 옅게 되받는 마무리: 본문 너비 전체 · 맨 아래까지, 첫 화면과 같은 색 번짐(라벤더 · 살구 · 하늘) · 옅은 격자를 아래쪽에 깔고
 * 위로 갈수록 흰 바탕에 스며들게(위 가장자리에 색 경계가 생기지 않게). 가운데 한 줄 — 글자 로고 + "시작하기" · 먹색 의뢰 버튼(첫 화면 버튼과 같음).
 * 좁으면 버튼이 아래 줄로. 아래 여백은 맨 위로가 끌어올려 앉을 자리(휴대폰은 아래 탭 바 높이만큼 더).
 */
function Closing({ onRequest }: { onRequest: () => void }) {
  return (
    <section className="relative w-full overflow-hidden pt-[88px] pb-[calc(112px+var(--partners-tabbar-space,0px))] sm:pt-[136px] sm:pb-[176px]">
      <ClosingBackdrop />
      <Reveal className="relative flex flex-wrap items-center justify-center gap-x-[20px] gap-y-[14px] px-[16px] sm:gap-x-[28px]">
        <h2 className="flex items-center gap-[8px] text-[20px] leading-none font-medium tracking-[-0.03em] text-gray-900 sm:gap-[12px] sm:text-[28px]">
          <Image
            src="/service/admix-text-logo.svg"
            alt="admix"
            width={85}
            height={24}
            className="h-[18px] w-auto sm:h-[24px] dark:brightness-0 dark:invert"
          />
          시작하기
        </h2>
        <Button
          variant="ghost"
          onPress={onRequest}
          className={cn(
            ctaClass(true, false),
            CTA_BUTTON_RESET,
            "shadow-[0_10px_24px_-10px_rgba(38,42,61,0.55)]",
          )}
        >
          콜라보 의뢰하기
          <CtaArrow />
        </Button>
      </Reveal>
    </section>
  );
}

/** 끝 바탕 — 첫 화면 바탕(HeroBackdrop)과 같은 색 덩어리 셋 · 격자를 아래쪽에 두고, 위쪽은 투명하게 걷어 낸다. */
function ClosingBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_45%)]"
    >
      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(20,18,14,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(20,18,14,0.045)_1px,transparent_1px)] bg-size-[64px_64px] [mask-image:radial-gradient(ellipse_60%_70%_at_50%_80%,black,transparent_78%)] dark:opacity-0" />
      <span className="absolute -bottom-[38%] left-1/2 size-[min(78cqw,980px)] -translate-x-1/2 animate-[intro4-drift-a_19s_ease-in-out_infinite_alternate] rounded-full bg-[radial-gradient(closest-side,rgba(158,118,255,0.30),transparent)] motion-reduce:animate-none dark:opacity-60" />
      <span className="absolute -right-[8%] -bottom-[22%] size-[min(56cqw,760px)] animate-[intro4-drift-b_23s_ease-in-out_infinite_alternate] rounded-full bg-[radial-gradient(closest-side,rgba(255,168,128,0.30),transparent)] motion-reduce:animate-none dark:opacity-50" />
      <span className="absolute -bottom-[18%] -left-[12%] size-[min(50cqw,660px)] animate-[intro4-drift-c_21s_ease-in-out_infinite_alternate] rounded-full bg-[radial-gradient(closest-side,rgba(128,168,255,0.26),transparent)] motion-reduce:animate-none dark:opacity-50" />
    </div>
  );
}
