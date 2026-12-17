"use client";

import { Button, ScrollShadow } from "@heroui/react";
import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { ChevronDownIcon, RotateCwIcon } from "@/components/icons";

import {
  EMPTY_MEDIA_FILTER,
  FILTER_DIMS,
  dimSelectionCount,
  type ChipDimKey,
  type FilterOption,
  type FilterPanelKey,
  type MediaFilterState,
  type PriceMeta,
} from "./filterConfig";
import { PriceRangeFilter } from "./PriceRangeFilter";

function CountBadge({ count }: { count: number }) {
  return (
    <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-surface p-[3px] text-[9px] font-semibold leading-[12px] text-primary">
      {count}
    </span>
  );
}

export function MediaSearchFilter({
  value,
  onChange,
  onReset,
  optionsByKey,
  price,
}: {
  value: MediaFilterState;
  onChange: (next: MediaFilterState) => void;
  onReset?: () => void;
  optionsByKey: Record<ChipDimKey, FilterOption[]>;
  price: PriceMeta;
}) {
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState<FilterPanelKey>("category");

  const chipOptions = (key: ChipDimKey): FilterOption[] => optionsByKey[key];

  // 가격은 선택이 아니라 범위 설정 → 전체(최저~최대)가 아닐 때만 활성.
  const priceActive =
    price != null
      ? (value.priceMin != null && value.priceMin > price.min) ||
        (value.priceMax != null && value.priceMax < price.max)
      : value.priceMin != null || value.priceMax != null;

  // 접힘 바 가로 스크롤 그랩-드래그.
  // 임계값을 넘겨 "드래그"로 판정된 뒤에만 포인터 캡처 → 순수 클릭(버튼)은
  // 캡처 없이 그대로 click 이 발동하고, 드래그였을 때만 trailing click 을 억제.
  const DRAG_THRESHOLD = 5;
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef({
    down: false,
    dragging: false,
    startX: 0,
    startScroll: 0,
    pointerId: 0,
  });

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    drag.current = {
      down: true,
      dragging: false,
      startX: event.clientX,
      startScroll: el.scrollLeft,
      pointerId: event.pointerId,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || !drag.current.down) return;
    const dx = event.clientX - drag.current.startX;
    if (!drag.current.dragging) {
      if (Math.abs(dx) <= DRAG_THRESHOLD) return;
      drag.current.dragging = true;
      el.setPointerCapture(drag.current.pointerId);
    }
    el.scrollLeft = drag.current.startScroll - dx;
  };

  const onPointerUp = () => {
    const el = scrollRef.current;
    if (el && drag.current.dragging) {
      try {
        el.releasePointerCapture(drag.current.pointerId);
      } catch {
        // 캡처가 이미 해제된 경우 무시
      }
    }
    drag.current.down = false;
    // dragging 값은 직후 onClickCapture 가 읽고 리셋 (다음 pointerdown 에서도 초기화)
  };

  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (drag.current.dragging) {
      event.preventDefault();
      event.stopPropagation();
      drag.current.dragging = false;
    }
  };

  const toggleChip = (key: ChipDimKey, optValue: string) => {
    const cur = value[key];
    const next = cur.includes(optValue)
      ? cur.filter((v) => v !== optValue)
      : [...cur, optValue];
    onChange({ ...value, [key]: next });
  };

  // onReset 있으면 검색어까지 포함한 전체 초기화, 없으면 칩 필터만 비운다.
  const reset = () => (onReset ? onReset() : onChange(EMPTY_MEDIA_FILTER));

  const openWith = (key: FilterPanelKey) => {
    setActiveKey(key);
    setOpen(true);
  };

  if (!open) {
    return (
      <div className="flex items-center gap-[16px] border-b border-stroke py-[12px]">
        <ScrollShadow
          orientation="horizontal"
          hideScrollBar
          size={24}
          ref={scrollRef}
          // 안의 HeroUI 버튼이 pointerdown 전파를 막아서 캡처 단계에서 받는다.
          onPointerDownCapture={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={onClickCapture}
          className="flex flex-1 cursor-grab select-none items-center gap-[6px] px-[16px] active:cursor-grabbing"
        >
          <Button
            variant="ghost"
            onPress={reset}
            className="flex h-auto shrink-0 transform-none items-center gap-[4px] rounded-[15px] bg-gray-100 px-[12px] py-[8px] text-sm font-medium text-black"
          >
            <RotateCwIcon className="m-0 size-[20px] text-primary" />
            초기화
          </Button>
          {FILTER_DIMS.map(({ key, label }) => {
            const isPrice = key === "price";
            const count = isPrice ? 0 : dimSelectionCount(key, value);
            const active = isPrice ? priceActive : count > 0;
            return (
              <Button
                key={key}
                variant="ghost"
                onPress={() => openWith(key)}
                className={`flex h-auto shrink-0 transform-none items-center gap-[4px] whitespace-nowrap rounded-[15px] px-[12px] py-[8px] text-sm font-medium ${
                  active
                    ? "bg-primary text-white"
                    : "bg-gray-100 text-black"
                }`}
              >
                {label}
                {count > 0 && <CountBadge count={count} />}
              </Button>
            );
          })}
        </ScrollShadow>
        <div className="pr-[16px]">
          <Button
            variant="ghost"
            isIconOnly
            aria-label="필터 펼치기"
            onPress={() => setOpen(true)}
            className="flex size-auto transform-none items-center rounded-[11px] border border-stroke bg-transparent p-[6px] text-black"
          >
            <ChevronDownIcon className="m-0 size-[24px]" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[16px] border-b border-stroke bg-surface pt-[12px] drop-shadow-[0px_4px_2px_rgba(0,0,0,0.16)]">
      <div className="flex flex-col gap-[6px] px-[16px] py-[2px]">
        {[0, 2, 4].map((start) => (
          <div key={start} className="flex gap-[6px]">
            {FILTER_DIMS.slice(start, start + 2).map(({ key, label }) => {
              const isPrice = key === "price";
              const count = isPrice ? 0 : dimSelectionCount(key, value);
              // 현재 보는 필터이거나, 안에 선택한 요소가 있으면 활성 유지
              const active =
                activeKey === key || (isPrice ? priceActive : count > 0);
              return (
                <Button
                  key={key}
                  variant="ghost"
                  onPress={() => setActiveKey(key)}
                  className={`flex h-auto w-auto flex-1 transform-none items-center justify-center gap-[4px] whitespace-normal rounded-[15px] px-[12px] py-[8px] text-sm font-medium ${
                    active
                      ? "bg-primary text-white"
                      : "bg-gray-100 text-black"
                  }`}
                >
                  {label}
                  {count > 0 && <CountBadge count={count} />}
                </Button>
              );
            })}
          </div>
        ))}
      </div>

      {activeKey === "price" ? (
        price ? (
          <PriceRangeFilter
            key={`${value.priceMin}-${value.priceMax}`}
            min={price.min}
            max={price.max}
            histogram={price.histogram}
            valueMin={value.priceMin}
            valueMax={value.priceMax}
            onChange={(lo, hi) =>
              onChange({ ...value, priceMin: lo, priceMax: hi })
            }
          />
        ) : (
          <p className="px-[16px] py-[8px] text-sm text-gray-500">
            가격 정보를 불러오는 중...
          </p>
        )
      ) : (
        <div className="flex flex-wrap content-start items-start gap-[8px] px-[16px]">
          {chipOptions(activeKey).map((opt) => {
            const selected = value[activeKey].includes(opt.value);
            return (
              <Button
                key={opt.value}
                variant="ghost"
                onPress={() => toggleChip(activeKey, opt.value)}
                className={`flex h-auto transform-none items-center justify-center gap-[4px] whitespace-normal rounded-[15px] px-[12px] py-[6px] text-base font-medium ${
                  selected
                    ? "bg-primary text-white"
                    : "bg-gray-100 text-black"
                }`}
              >
                {opt.label}
              </Button>
            );
          })}
          {chipOptions(activeKey).length === 0 && (
            <p className="py-[8px] text-sm text-gray-500">옵션이 없습니다.</p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between bg-gray-50 px-[16px] py-[12px]">
        <Button
          variant="ghost"
          onPress={reset}
          className="flex h-auto transform-none items-center gap-[4px] rounded-[16px] border border-primary bg-surface px-[12px] py-[8px] text-sm font-medium text-primary"
        >
          <RotateCwIcon className="m-0 size-[18px] text-primary" />
          초기화
        </Button>
        <Button
          variant="ghost"
          isIconOnly
          aria-label="필터 접기"
          onPress={() => setOpen(false)}
          className="flex size-auto transform-none items-center rounded-[11px] border border-stroke bg-transparent p-[6px] text-black"
        >
          <ChevronDownIcon className="m-0 size-[24px] rotate-180" />
        </Button>
      </div>
    </div>
  );
}
