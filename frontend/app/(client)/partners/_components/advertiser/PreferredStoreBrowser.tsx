"use client";

import {
  Button,
  Checkbox,
  Label,
  ListBox,
  ScrollShadow,
  SearchField,
  Select,
  Tabs,
  Tooltip,
} from "@heroui/react";
import { useMemo, useState } from "react";

import { HEROUI_CHECKBOX_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { StoreDetailModal } from "@/app/(client)/(main)/fixed/_components/StoreDetailModal";
import { PinGlyph } from "@/app/(client)/(main)/fixed/_components/StorePinButton";
import { CollabScopeLines } from "@/components/common/CollabScope";
import { MaskIcon } from "@/components/common/MaskIcon";
import { SpinningSymbol } from "@/components/common/SpinningSymbol";
import { useStoreTypeNames } from "@/hooks/partners";
import { refOfStore, type StoreRef } from "@/lib/advertiserPreview";
import { closedText } from "@/lib/closedDays";
import { COLLAB_GRADES, type PartnersStore } from "@/lib/partners";
import { cn } from "@/lib/utils";

import { GradeMark, StoreThumb } from "./advUi";

/*
 * 의뢰서 "지정 희망 매장" 아래 매장 목록 — 협업 확정 매장만, 검색 · 매장 유형 탭 · 지역 · 등급으로 좁혀 눌러서 고른다(누르는 즉시 반영).
 * 매장 찾기에서 고정한 매장(pinnedIds, 최근에 고정한 순)이 맨 위, 나머지는 받은 순서.
 * 고르기 전은 흰 바탕 + 옅은 테두리, 고른 줄은 옅은 보라. 금액은 위 고른 매장 줄에만(지금은 모든 매장 같은 가안 금액).
 */

const ALL = "__all";

export function PreferredStoreBrowser({
  stores,
  loading,
  pinnedIds,
  picked,
  onToggle,
  showInfo = false,
}: {
  /** 고를 수 있는 매장(매장 찾기와 같은 실제 매장). */
  stores: PartnersStore[];
  loading: boolean;
  /** 고정한 매장의 매체 ID(최근에 고정한 순) — 없으면(어드민) 받은 순서 그대로. */
  pinnedIds?: string[];
  /** 지금 지정 희망 매장. */
  picked: StoreRef[];
  onToggle: (store: StoreRef, on: boolean) => void;
  /** 줄 끝 세로 점 버튼 — 누르면 매장 찾기와 같은 매장 정보 팝업(광고주만, 어드민은 회원 API가 없어 뺀다). */
  showInfo?: boolean;
}) {
  const { data: typeNames } = useStoreTypeNames();
  const [q, setQ] = useState("");
  const [type, setType] = useState<string>(ALL);
  const [area, setArea] = useState<string>(ALL);
  const [grade, setGrade] = useState<string>(ALL);
  const [tabPressed, setTabPressed] = useState(false);
  // 매장 정보 팝업으로 연 매장(매체 ID) — 닫으면 언마운트.
  const [infoId, setInfoId] = useState<string | null>(null);

  const pinOrder = useMemo(
    () => new Map((pinnedIds ?? []).map((id, i) => [id, i])),
    [pinnedIds],
  );
  // 협업 확정 매장만(영업 기록 · 회원 없는 등록 줄은 빼고) — 매장 찾기 지도엔 다 보이지만 지정 매장은 확정 매장에서만.
  const pool = useMemo(() => stores.filter((s) => s.partnered), [stores]);
  // 고정한 매장 먼저(최근에 고정한 순), 나머지는 받은 순서.
  const ordered = useMemo(() => {
    const rank = (s: PartnersStore) =>
      (s.mediaId != null ? pinOrder.get(s.mediaId) : undefined) ?? Infinity;
    return pool
      .map((s, i) => ({ s, i }))
      .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
      .map(({ s }) => s);
  }, [pool, pinOrder]);

  const areaOf = (s: PartnersStore) =>
    [s.city, s.district].filter(Boolean).join(" ");
  const areas = useMemo(
    () =>
      [...new Set(pool.map(areaOf).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ko"),
      ),
    [pool],
  );
  // 매장 유형 탭 — 어드민 "매장 유형 관리" 순서, 매장이 있는 유형만.
  const types = useMemo(() => {
    const has = new Set(pool.map((s) => s.storeType).filter(Boolean));
    const named = (typeNames ?? []).filter((t) => has.has(t));
    const rest = [...has].filter((t): t is string => !!t && !named.includes(t));
    return [...named, ...rest];
  }, [pool, typeNames]);

  const word = q.trim().toLowerCase();
  // 탭 숫자는 고른 탭과 무관하게 검색어 · 지역 · 등급으로 센다(매장 찾기 탭과 같다).
  const filtered = ordered.filter(
    (s) =>
      (!word ||
        `${s.name} ${s.address} ${areaOf(s)}`.toLowerCase().includes(word)) &&
      (area === ALL || areaOf(s) === area) &&
      (grade === ALL || s.collabGrade === grade),
  );
  const shown =
    type === ALL ? filtered : filtered.filter((s) => s.storeType === type);
  const countOf = (t: string) =>
    t === ALL
      ? filtered.length
      : filtered.filter((s) => s.storeType === t).length;
  const narrowed = !!word || type !== ALL || area !== ALL || grade !== ALL;
  const pickedIds = new Set(picked.map((p) => p.id));

  return (
    <div className="flex min-w-0 flex-col gap-[10px]">
      <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
        {/* 글을 적으면 오른쪽에 지우기(×) — Esc 로도 지운다(HeroUI SearchField). */}
        <SearchField
          aria-label="매장 이름 · 주소로 찾기"
          value={q}
          onChange={setQ}
          className="min-w-[200px] flex-1 max-sm:basis-full"
        >
          <SearchField.Group className="h-[40px]">
            <MaskIcon src="/icons/search.svg" className="ml-[14px] size-[16px] shrink-0 text-gray-400" />
            <SearchField.Input placeholder="매장 이름 · 주소로 찾기" />
            <SearchField.ClearButton aria-label="지우기" />
          </SearchField.Group>
        </SearchField>
        <FilterSelect
          label="지역"
          value={area}
          onChange={setArea}
          options={areas.map((a) => ({ id: a, label: a }))}
        />
        <FilterSelect
          label="등급"
          value={grade}
          onChange={setGrade}
          options={COLLAB_GRADES.map((g) => ({ id: g, label: `${g}등급` }))}
        />
      </div>

      {types.length > 0 && (
        <Tabs
          className="min-w-0"
          selectedKey={type}
          onSelectionChange={(key) => {
            setTabPressed(true);
            setType(String(key));
          }}
        >
          <Tabs.ListContainer className="w-fit max-w-full rounded-[17px]">
            <Tabs.List aria-label="매장 유형">
              {[{ key: ALL, label: "전체" }, ...types.map((t) => ({ key: t, label: t }))].map(
                ({ key, label }) => (
                  <Tabs.Tab
                    key={key}
                    id={key}
                    className="gap-[4px] rounded-[13px] whitespace-nowrap"
                  >
                    {label}
                    <span>{countOf(key).toLocaleString()}</span>
                    {/* 첫 화면에서 알약 폭이 숫자 붙기 전 폭에 굳는 일을 막는다(매장 찾기 탭과 같은 처리). */}
                    <Tabs.Indicator
                      className={cn(
                        "rounded-[13px]",
                        !tabPressed && "h-full! w-full! translate-none!",
                      )}
                    />
                  </Tabs.Tab>
                ),
              )}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      )}

      {loading ? (
        <div className="flex justify-center py-[32px]">
          <SpinningSymbol className="size-[32px]" />
        </div>
      ) : shown.length ? (
        <ScrollShadow
          hideScrollBar={false}
          className="max-h-[max(240px,min(520px,calc(100dvh-420px)))] overflow-y-auto pr-[2px]"
        >
          <ul className="flex flex-col gap-[6px]">
            {shown.map((s) => {
              const ref = refOfStore(s);
              const on = pickedIds.has(s.id);
              const isPinned = s.mediaId != null && pinOrder.has(s.mediaId);
              return (
                <li key={s.id} className="relative">
                  <Checkbox
                    isSelected={on}
                    onChange={(v) => onToggle(ref, v)}
                    className={cn(HEROUI_CHECKBOX_SCOPE, "flex w-full")}
                  >
                    <Checkbox.Content
                      className={cn(
                        "w-full cursor-pointer items-start gap-[10px] rounded-[16px] px-[10px] py-[10px] transition-colors",
                        showInfo && s.mediaId && "pr-[44px]",
                        // 위 검색칸 · 탭이 회색 채움이라 목록은 흰 바탕 + 옅은 테두리(ring — 새 UI 유리 규칙이 border 를 지우지 않게).
                        on
                          ? "bg-primary-50 ring-1 ring-primary-200 ring-inset dark:bg-primary-500/15 dark:ring-primary-500/40"
                          : "bg-surface ring-1 ring-gray-200 ring-inset data-[hovered=true]:bg-gray-50",
                      )}
                    >
                      <Checkbox.Control className="mt-[9px] border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <StoreThumb store={ref} className="size-[36px]" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex min-w-0 items-center gap-[6px]">
                          <GradeMark grade={ref.grade} showEmpty />
                          <Label className="truncate text-[14px] font-semibold text-gray-900">
                            {s.name}
                          </Label>
                          {isPinned && (
                            <span className="flex shrink-0 items-center">
                              <PinGlyph pinned className="size-[12px]" />
                              <span className="sr-only">고정한 매장</span>
                            </span>
                          )}
                        </span>
                        <span className="truncate text-[12px] text-gray-500">
                          {[s.storeType, ref.area].filter(Boolean).join(" · ")}
                        </span>
                        {/* 휴무일은 고를 때 꼭 볼 것이라 유형 · 지역 줄보다 한 단계 진하게, "휴무"는 굵게. */}
                        {closedText(ref.closed) && (
                          <span className="truncate text-[12px] text-gray-700">
                            <b className="font-semibold text-gray-900">휴무</b> {closedText(ref.closed)}
                          </span>
                        )}
                        <CollabScopeLines
                          onFill={on}
                          scope={ref.scope}
                          empty={null}
                          className="mt-[6px] text-[12px] leading-[18px]"
                        />
                      </span>
                    </Checkbox.Content>
                  </Checkbox>
                  {/* 체크 칸(label) 밖 형제로 둔다 — 눌러도 고르기가 바뀌지 않게. */}
                  {showInfo && s.mediaId && (
                    // 정보 아이콘 — 마우스를 올리면 "자세히 보기".
                    <Tooltip delay={300} closeDelay={0}>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        aria-label={`${s.name} 자세히 보기`}
                        onPress={() => setInfoId(s.mediaId)}
                        className="absolute top-1/2 right-[8px] size-[30px] min-w-0 -translate-y-1/2 rounded-[10px] text-gray-400 data-[hovered=true]:bg-gray-100 data-[hovered=true]:text-gray-700"
                      >
                        <MaskIcon src="/icons/info.svg" className="size-[17px]" />
                      </Button>
                      <Tooltip.Content placement="top" className="whitespace-nowrap">
                        자세히 보기
                      </Tooltip.Content>
                    </Tooltip>
                  )}
                </li>
              );
            })}
          </ul>
        </ScrollShadow>
      ) : (
        <p className="rounded-[16px] bg-gray-50 px-[14px] py-[20px] text-center text-[13px] break-keep text-gray-500">
          {narrowed ? "조건에 맞는 매장 없음" : "매장 없음"}
        </p>
      )}
      {infoId && <StoreDetailModal mediaId={infoId} onClose={() => setInfoId(null)} />}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; label: string }[];
}) {
  return (
    <Select
      aria-label={label}
      className="w-[148px] max-sm:min-w-0 max-sm:flex-1"
      selectedKey={value}
      onSelectionChange={(key) => key != null && onChange(String(key))}
    >
      <Select.Trigger className="h-[40px] px-[12px]">
        <Select.Value className="truncate" />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {[{ id: ALL, label: `${label} 전체` }, ...options].map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
