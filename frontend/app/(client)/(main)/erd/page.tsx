"use client";

import { Button } from "@heroui/react";
import { useState } from "react";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const STEP = 0.25;

export default function ErdPage() {
  const [zoom, setZoom] = useState(1);

  const clamp = (value: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(2))));

  return (
    <div className="relative h-dvh w-full bg-surface">
      <div className="absolute right-[24px] top-[24px] z-10 flex items-center gap-[4px] rounded-[8px] border border-stroke bg-surface/90 p-[4px] shadow-md backdrop-blur">
        <Button
          isIconOnly
          variant="ghost"
          aria-label="축소"
          onPress={() => setZoom((z) => clamp(z - STEP))}
          className="flex size-[32px] transform-none items-center justify-center rounded-[13px] bg-transparent text-[20px] leading-[inherit] font-[weight:inherit] text-black hover:bg-gray-100"
        >
          −
        </Button>
        <span className="min-w-[52px] text-center text-sm font-medium text-black">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          isIconOnly
          variant="ghost"
          aria-label="확대"
          onPress={() => setZoom((z) => clamp(z + STEP))}
          className="flex size-[32px] transform-none items-center justify-center rounded-[13px] bg-transparent text-[20px] leading-[inherit] font-[weight:inherit] text-black hover:bg-gray-100"
        >
          +
        </Button>
        {/* 곡률 ! — 새 UI의 .button 곡률(12px)에 덮이지 않게. */}
        <Button
          variant="ghost"
          onPress={() => setZoom(1)}
          className="ml-[4px] h-auto transform-none rounded-[6px] bg-transparent px-[10px] py-[6px] text-sm font-medium text-black hover:bg-gray-100"
        >
          원본
        </Button>
      </div>

      <div className="h-full w-full overflow-auto p-[24px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/admix-erd.svg"
          alt="Admix ERD"
          style={{ width: `${zoom * 100}%` }}
          className="max-w-none"
        />
      </div>
    </div>
  );
}
