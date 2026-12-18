"use client";

import { ToggleButton, Tooltip } from "@heroui/react";

import { useStorePin } from "@/hooks/partners";
import { cn } from "@/lib/utils";

/*
 * 매장 고정 — 광고주 매장 찾기(카드 · 지도 말풍선 · 매장 정보 팝업)에서 누른다(132).
 * 고정한 매장은 매장 찾기 목록과 의뢰서 지정 매장 목록 맨 위에 최근에 고정한 순으로 온다. 개수 제한 없음.
 * 아이콘은 늘 fill-pin.svg — 켜짐은 파일 색 그대로(빨간 머리 · 옅은 바늘), 꺼짐은 같은 모양을 짙은 회색으로.
 * 켜진 버튼 바탕은 예전 하트 켜짐과 같은 연분홍.
 */

/** 핀 아이콘 — pinned 면 파일 색 그대로, 아니면 글자색(text-*)으로 칠한다. pop 이면 켜질 때 살짝 튄다(누른 버튼만). */
export function PinGlyph({
  pinned,
  pop = false,
  className,
}: {
  pinned: boolean;
  pop?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      key={pinned ? "on" : "off"}
      className={cn(
        "shrink-0",
        pinned
          ? "bg-[url(/icons/fill-pin.svg)] bg-contain bg-center bg-no-repeat"
          : "bg-current [mask:url(/icons/fill-pin.svg)_center/contain_no-repeat]",
        pinned && pop && "animate-[admix-like-pop_280ms_ease-out]",
        className,
      )}
    />
  );
}

type Variant = "card" | "compact" | "footer";

export function StorePinButton({
  mediaId,
  name,
  variant,
  isDisabled = false,
  onHoverChange,
  className,
}: {
  mediaId: string;
  /** 위쪽 알림에 보일 매장 이름. */
  name?: string;
  /** card: 큰 카드 사진 오른쪽 위 · compact: 간략히 보기 · 지도 말풍선 · footer: 매장 정보 팝업 아래 버튼. */
  variant: Variant;
  /** 승인 전 광고주 — 고정을 못 누른다. */
  isDisabled?: boolean;
  /** 핀 위에 마우스가 있는 동안 — 카드의 자물쇠 툴팁과 같이 뜨지 않게. */
  onHoverChange?: (hovered: boolean) => void;
  className?: string;
}) {
  const { pinned, setPinned } = useStorePin(mediaId, name);
  const label = pinned ? "고정 해제" : "매장 고정";

  if (variant === "footer")
    return (
      <ToggleButton
        variant="ghost"
        aria-label={label}
        isSelected={pinned}
        onChange={setPinned}
        isDisabled={isDisabled}
        className={cn(
          "h-auto gap-[8px] rounded-[18px] border px-[14px] py-[10px] text-[13px] transition-colors max-sm:text-[12px]",
          "w-[120px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:gap-[6px] max-sm:px-[8px]",
          pinned
            ? "border-tone-ffccc7 bg-tone-fff1f0 font-semibold text-red data-[hovered=true]:bg-tone-ffe7e5 data-[selected=true]:bg-tone-fff1f0 data-[selected=true]:data-[hovered=true]:bg-tone-ffe7e5"
            : "border-tone-ececef bg-surface font-medium text-zinc-900 data-[hovered=true]:bg-zinc-50",
          className,
        )}
      >
        <PinGlyph pinned={pinned} pop className="size-[14px] text-gray-500 max-sm:size-[13px]" />
        {pinned ? "고정됨" : "고정"}
      </ToggleButton>
    );

  const compact = variant === "compact";
  return (
    <Tooltip delay={300} closeDelay={0}>
      <ToggleButton
        isIconOnly
        variant="ghost"
        aria-label={label}
        isSelected={pinned}
        onChange={setPinned}
        isDisabled={isDisabled}
        onHoverChange={onHoverChange}
        className={cn(
          compact
            ? "size-[28px] min-w-0 shrink-0 rounded-[11px] p-0"
            : "absolute top-[11px] right-[11px] size-[30px] min-w-0 rounded-[12px] p-0",
          pinned
            ? "bg-tone-fff1f0 data-[selected=true]:bg-tone-fff1f0"
            : compact
              ? "bg-gray-100 data-[hovered=true]:bg-gray-200"
              : "bg-surface data-[hovered=true]:bg-surface",
          className,
        )}
      >
        <PinGlyph
          pinned={pinned}
          pop
          className={cn("text-gray-500", compact ? "size-[14px]" : "size-[16px]")}
        />
      </ToggleButton>
      <Tooltip.Content placement="top" className="whitespace-nowrap">
        {pinned ? "고정 해제" : "목록 맨 위에 고정"}
      </Tooltip.Content>
    </Tooltip>
  );
}
