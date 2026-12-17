"use client";

import { Button, ScrollShadow } from "@heroui/react";
import { type ReactNode, useEffect, useRef } from "react";

import { ChevronLeftIcon, XIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

export type Slide = { id: string; name: string };

export function SlideLightbox({
  slides,
  index,
  onIndexChange,
  onClose,
  renderSlide,
}: {
  slides: Slide[];
  index: number;
  onIndexChange: (updater: (i: number) => number) => void;
  onClose: () => void;
  renderSlide: (slide: Slide, mapEnabled: boolean) => ReactNode;
}) {
  const activeThumbRef = useRef<HTMLButtonElement>(null);

  // Esc 닫기 / 좌우 화살표로 슬라이드 이동
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft")
        onIndexChange((i) => Math.max(0, i - 1));
      else if (event.key === "ArrowRight")
        onIndexChange((i) => Math.min(slides.length - 1, i + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slides.length, onClose, onIndexChange]);

  // 하단 스트립: 현재 슬라이드를 보이게 스크롤
  useEffect(() => {
    activeThumbRef.current?.scrollIntoView({
      block: "nearest",
      inline: "center",
    });
  }, [index]);

  if (!slides[index]) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] flex flex-col gap-[16px] bg-scrim/90 p-[36px]"
    >
      <div className="flex items-center justify-end">
        <Button
          isIconOnly
          variant="ghost"
          onPress={onClose}
          aria-label="닫기"
          className="flex size-[48px] items-center justify-center bg-transparent text-white transform-none [&_svg]:m-0"
        >
          <XIcon className="size-[32px]" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-[16px]">
        <div className="flex min-h-0 flex-1 items-center gap-[24px]">
          <Button
            isIconOnly
            variant="ghost"
            onPress={() => onIndexChange((i) => Math.max(0, i - 1))}
            isDisabled={index === 0}
            aria-label="이전 슬라이드"
            className="flex size-[48px] shrink-0 items-center justify-center bg-transparent text-white transform-none disabled:pointer-events-auto disabled:opacity-30 [&_svg]:m-0"
          >
            <ChevronLeftIcon className="size-[48px]" />
          </Button>
          <div className="flex h-full min-w-0 flex-1 items-center justify-center">
            <div
              className="relative aspect-[1920/1080] max-h-full overflow-hidden rounded-[8px] bg-surface"
              style={{ width: "min(100%, calc((100vh - 320px) * 16 / 9))" }}
            >
              {renderSlide(slides[index], true)}
            </div>
          </div>
          <Button
            isIconOnly
            variant="ghost"
            onPress={() =>
              onIndexChange((i) => Math.min(slides.length - 1, i + 1))
            }
            isDisabled={index === slides.length - 1}
            aria-label="다음 슬라이드"
            className="flex size-[48px] shrink-0 items-center justify-center bg-transparent text-white transform-none disabled:pointer-events-auto disabled:opacity-30 [&_svg]:m-0"
          >
            <ChevronLeftIcon className="size-[48px] rotate-180" />
          </Button>
        </div>

        <div className="flex justify-center">
          <div className="rounded-full bg-scrim/60 px-[16px] py-[6px] text-[18px] font-semibold leading-[28px] tracking-[-0.04px]">
            <span className="text-white">{index + 1} </span>
            <span className="text-tone-767676">/ {slides.length}</span>
          </div>
        </div>
      </div>

      {/* 썸네일 줄 — 넘치면 넘치는 쪽을 흐리게(HeroUI ScrollShadow). 가운데 정렬은 safe로 해 넘칠 때 앞쪽이 잘리지 않게. */}
      <ScrollShadow
        orientation="horizontal"
        hideScrollBar
        size={24}
        className="flex [justify-content:safe_center] gap-[8px]"
      >
        {slides.map((slide, idx) => (
          // 안에 그리는 슬라이드가 HeroUI 버튼의 글꼴 · 줄바꿈 막기 · 글자색을 물려받지 않게 되돌린다.
          // 너비는 aspect 로 정해지게 w-auto(HeroUI 기본 w-fit 이면 비율이 안 먹는다).
          <Button
            key={slide.id}
            ref={idx === index ? activeThumbRef : undefined}
            variant="ghost"
            onPress={() => onIndexChange(() => idx)}
            className={cn(
              "relative block aspect-[1920/1080] h-[68px] w-auto shrink-0 overflow-hidden rounded-[4px] bg-surface px-0 whitespace-normal text-inherit [font:inherit] transition-opacity transform-none [:where(&)_svg]:m-0 [:where(&)_svg]:self-auto",
              idx === index
                ? "ring-2 ring-white"
                : "opacity-50 hover:opacity-80",
            )}
          >
            {renderSlide(slide, false)}
          </Button>
        ))}
      </ScrollShadow>
    </div>
  );
}
