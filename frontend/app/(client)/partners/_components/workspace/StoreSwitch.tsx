"use client";

import { Dropdown, Separator } from "@heroui/react";
import { Check, ChevronsUpDown } from "lucide-react";

import { NEXT_SOFT_PILL } from "@/app/(client)/(main)/_components/next/navStyles";
import { MaskIcon } from "@/components/common/MaskIcon";
import { useSelectedPartnerStore } from "@/hooks/partners";
import { mediaSrc } from "@/lib/media";
import { cn } from "@/lib/utils";

import { fadeLabel } from "../partnersNav";

/*
 * 제휴사 매장 전환(새 UI) — 광고주 브랜드 전환(BrandSwitch)과 같은 자리 · 모양.
 * 매장이 둘 이상인 제휴사만 보인다. 고르면 대시보드 · 내 매장 · 콜라보 참여 · 참여 이력이 그 매장 기준(useSelectedPartnerStore).
 * PC는 새 UI 사이드 메뉴 로고 아래, 모바일은 프로필 메뉴 화면 모드 줄 위.
 */

/** 모바일 프로필 메뉴 안 키 — ProfileMenu 의 onAction 은 "brand"로 시작하는 키를 건너뛴다. */
const KEY_PREFIX = "brand-store-";

type StoreLite = { id: string; name: string; imageUrls: string[] };

/** 매장 표시 — 첫 사진, 없으면 회색 칸에 매장 아이콘. */
function Mark({ store, className }: { store: StoreLite; className: string }) {
  const src = store.imageUrls[0];
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- /uploads·S3 주소를 그대로 쓴다
      <img
        src={mediaSrc(src)}
        alt=""
        className={cn("shrink-0 border border-gray-100 bg-surface object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center bg-gray-200 text-gray-600 dark:bg-white/[0.12]",
        className,
      )}
    >
      <MaskIcon src="/icons/store.svg" className="size-[60%]" />
    </span>
  );
}

/** 메뉴 칸 — 표시 · 이름 · 고른 것이면 체크. */
function Row({ store, checked }: { store: StoreLite; checked: boolean }) {
  return (
    <>
      <Mark store={store} className="size-[20px] rounded-[6px]" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-black">
        {store.name}
      </span>
      {checked && (
        <Check className="size-[14px] shrink-0 text-primary-500" strokeWidth={2.2} />
      )}
    </>
  );
}

function useOptions() {
  const { stores, store, setStore } = useSelectedPartnerStore();
  const pick = (key: string) =>
    setStore(key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : key);
  return { canSwitch: stores.length > 1 && !!store, stores, store, pick };
}

/**
 * PC 새 UI 사이드 메뉴 — 로고 아래 지금 매장(사진 · 이름 · ⇅). 누르면 아래로 매장 목록(접혔을 땐 오른쪽으로).
 * 접히면 사진만 아이콘 열(x=34px)에 남는다.
 */
export function StoreSwitchButton({
  collapsed,
  className,
}: {
  collapsed: boolean;
  className?: string;
}) {
  const { canSwitch, stores, store, pick } = useOptions();
  if (!canSwitch || !store) return null;
  return (
    <div className={className}>
      <Dropdown>
        <Dropdown.Trigger
          aria-label={`매장 전환: ${store.name}`}
          className={cn(
            NEXT_SOFT_PILL,
            "flex h-[36px] w-full items-center gap-[10px] overflow-hidden rounded-[10px] pr-[12px] pl-[11px] text-left outline-none data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-primary-200",
          )}
        >
          <Mark store={store} className="size-[22px] rounded-[7px]" />
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[13px] font-semibold text-gray-900",
              fadeLabel(collapsed),
            )}
          >
            {store.name}
          </span>
          <ChevronsUpDown
            aria-hidden
            className={cn("size-[14px] shrink-0 text-gray-400", fadeLabel(collapsed))}
          />
        </Dropdown.Trigger>
        <Dropdown.Popover
          placement={collapsed ? "right top" : "bottom start"}
          className="max-w-[260px] min-w-[200px]"
        >
          <Dropdown.Menu aria-label="매장 전환" onAction={(key) => pick(String(key))}>
            {stores.map((s) => (
              <Dropdown.Item key={s.id} id={s.id} textValue={s.name}>
                <Row store={s} checked={s.id === store.id} />
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </div>
  );
}

/** 모바일 콜라보 프로필 메뉴 — 화면 모드 줄 위에 지금 매장, 누르면 옆으로 매장 목록. 아래에 구분선. */
export function StoreSwitchSubmenu() {
  const { canSwitch, stores, store, pick } = useOptions();
  if (!canSwitch || !store) return null;
  return (
    <>
      <Dropdown.SubmenuTrigger>
        <Dropdown.Item id="brand-store" textValue={`매장 전환: ${store.name}`}>
          <Mark store={store} className="size-[16px] rounded-[5px]" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-black">
            {store.name}
          </span>
          <Dropdown.SubmenuIndicator />
        </Dropdown.Item>
        <Dropdown.Popover className="max-w-[220px] min-w-[160px]">
          <Dropdown.Menu aria-label="매장 전환" onAction={(key) => pick(String(key))}>
            {stores.map((s) => (
              <Dropdown.Item key={s.id} id={KEY_PREFIX + s.id} textValue={s.name}>
                <Row store={s} checked={s.id === store.id} />
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown.SubmenuTrigger>
      <Separator className="my-[4px] bg-gray-200" />
    </>
  );
}
