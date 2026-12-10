"use client";

import { Accordion, Button, Label, Radio, RadioGroup } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { HEROUI_ACCENT_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { cn } from "@/lib/utils";

/** 메일 · 카카오톡 탭이 같이 쓰는 조각 — 상황 목록 · 편집 줄. */

export interface SituationItem {
  key: string;
  label: string;
  group: string;
  when: string;
  /** 꺼져 있어 흐리게 */
  muted?: boolean;
  /** 오른쪽 상태 칩(광고 · 꺼짐) */
  chips?: ReactNode;
  /** 받는 회원 유형 칩 — 때 아래 줄에 */
  tags?: ReactNode;
}

/** 상황 목록 — 묶음(콜라보 소식 · 콜라보 안내 · 회원 · 매장 안내)마다 접고 펴는 칸(처음엔 모두 펼침). */
export function SituationList({
  items,
  current,
  onPick,
}: {
  items: SituationItem[];
  current: string;
  onPick: (key: string) => void;
}) {
  const groups = [...new Set(items.map((t) => t.group))];
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  return (
    <AdminPanel
      className="lg:sticky lg:top-[24px] lg:w-[280px] lg:shrink-0"
      contentClassName="gap-0"
    >
      <Accordion
        allowsMultipleExpanded
        expandedKeys={groups.filter((g) => !collapsed.has(g))}
        onExpandedChange={(keys) =>
          setCollapsed(new Set(groups.filter((g) => !(keys as Set<string>).has(g))))
        }
      >
        {groups.map((g) => {
          const list = items.filter((t) => t.group === g);
          return (
            <Accordion.Item key={g} id={g}>
              <Accordion.Heading>
                <Accordion.Trigger className="gap-[8px] rounded-[10px] px-[10px] py-[12px] hover:bg-transparent">
                  <span className="flex items-center gap-[6px]">
                    <span className="text-sm font-bold text-black">{g}</span>
                    <span className="text-xs text-disabled">{list.length}</span>
                  </span>
                  <Accordion.Indicator className="size-[16px] text-gray-400" />
                </Accordion.Trigger>
              </Accordion.Heading>
              <Accordion.Panel>
                <Accordion.Body className="flex flex-col gap-[4px] px-0 pt-0 pb-[12px]">
                  {list.map((t) => (
                    <Button
                      key={t.key}
                      variant="ghost"
                      onPress={() => onPick(t.key)}
                      className={cn(
                        "h-auto w-full justify-between gap-[8px] rounded-[14px] px-[10px] py-[9px] text-left",
                        t.key === current && "bg-gray-100",
                      )}
                    >
                      <span className="flex min-w-0 flex-col gap-[2px]">
                        <span
                          className={cn(
                            "truncate text-sm font-semibold",
                            t.muted ? "text-disabled" : "text-black",
                          )}
                        >
                          {t.label}
                        </span>
                        <span className="truncate text-xs font-normal text-disabled">
                          {t.when}
                        </span>
                        {t.tags && (
                          <span className="mt-[4px] flex gap-[4px]">{t.tags}</span>
                        )}
                      </span>
                      {t.chips && (
                        <span className="flex shrink-0 gap-[4px]">{t.chips}</span>
                      )}
                    </Button>
                  ))}
                </Accordion.Body>
              </Accordion.Panel>
            </Accordion.Item>
          );
        })}
      </Accordion>
    </AdminPanel>
  );
}

/** 하나 고르기 라디오 — 안내/광고에 쓴다. */
export function ChoiceRadios({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { key: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className={HEROUI_ACCENT_SCOPE}>
      <RadioGroup
        aria-label={label}
        orientation="horizontal"
        value={value}
        onChange={onChange}
        className="flex flex-wrap gap-x-[20px] gap-y-[8px]"
      >
        {options.map((o) => (
          <Radio key={o.key} value={o.key} className="mt-0">
            <Radio.Content className="flex cursor-pointer items-center gap-[8px]">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label className="cursor-pointer text-sm text-gray-900">{o.label}</Label>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
    </div>
  );
}

const KINDS = [
  { key: "info", label: "안내" },
  { key: "ad", label: "광고" },
];

/** 종류 — 안내 | 광고. help 는 광고일 때만 아래에 작게. */
export function KindField({
  ad,
  onChange,
  help,
}: {
  ad: boolean;
  onChange: (ad: boolean) => void;
  help: string;
}) {
  return (
    <div className="flex flex-col gap-[8px]">
      <ChoiceRadios
        label="종류"
        value={ad ? "ad" : "info"}
        options={KINDS}
        onChange={(v) => onChange(v === "ad")}
      />
      {ad && <p className="text-xs leading-[18px] text-disabled">{help}</p>}
    </div>
  );
}

/** 버튼 주소 — 상황마다 코드에서 정해 보기만 한다. #{값}은 보낼 때 그 값으로 바뀐다. */
export function LinkInfo({ url }: { url: string }) {
  return (
    <EditRow label="버튼 주소">
      <p className="rounded-[14px] bg-gray-50 px-[14px] py-[10px] text-sm break-all text-gray-700">
        {url.split(/(#\{[^{}\s]+\})/g).map((part, i) =>
          i % 2 ? (
            <span key={i} className="rounded-[5px] bg-primary-50 px-[2px] text-primary-700">
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </p>
    </EditRow>
  );
}

/** 편집 칸 — 이름 위 · 값 아래. help 는 이름 줄 오른쪽에 작게(본문 칸과 같은 모양). */
export function EditRow({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
        <span className="text-sm font-semibold text-black">{label}</span>
        {help && <span className="text-xs text-disabled">{help}</span>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** 상황 정보(보내는 때 · 받는 사람 …) — 항목마다 칸 하나, 이름은 위에 작게 · 값은 아래에. */
export function InfoList({ rows }: { rows: [string, ReactNode, ReactNode?][] }) {
  return (
    <dl
      className={cn(
        "grid gap-[8px]",
        rows.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
      )}
    >
      {rows.map(([dt, dd, sub]) => (
        <div
          key={dt}
          className="flex flex-col gap-[2px] rounded-[14px] bg-gray-50 px-[14px] py-[10px]"
        >
          <dt className="text-xs text-disabled">{dt}</dt>
          <dd className="break-keep text-sm font-medium text-gray-900">{dd}</dd>
          {sub && <dd className="text-xs text-disabled">{sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** 값이 멈추고 ms 가 지나면 따라온다(미리보기 요청을 줄이려고). */
export function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}
