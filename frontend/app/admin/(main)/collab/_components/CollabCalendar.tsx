"use client";

import { Button, Popover, Spinner, Tooltip } from "@heroui/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { useCollabCalendar } from "@/hooks/adminCollab";
import { useCanHover } from "@/hooks/useCanHover";
import { shortDate, type CollabCalendarItem } from "@/lib/adminCollab";
import { visitParts } from "@/lib/collabVisit";
import { holidayName } from "@/lib/krHolidays";
import { addDays } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

/*
 * 콜라보 일정 달력(어드민 대시보드 "처리할 일" 밑, 2026-11-12 사용자: "콜라보 일정들이 다 보이게").
 * - 한 달씩 넘겨 본다(처음엔 오늘이 있는 달). 앞뒤 달 날짜도 회색으로 채워 주가 끊기지 않게 하고, 막대도 이어 그린다.
 * - 콜라보 하나 = 주마다 막대 하나(모집 시작 ~ 철수). 막대 안을 단계 색으로 나눈다 — 색은 광고주 의뢰서
 *   "예상 일정" 달력(ScheduleCalendar)과 같다. 진행만 진한 보라, 나머지는 옅은 파스텔.
 * - 칸마다 단계 이름 뒤에 브랜드 · 콜라보 이름 — 어느 칸만 봐도 어떤 콜라보인지 알게.
 *   단계별 기간은 PC에선 올리면 Tooltip(막대를 누르면 상세로), 터치 기기에선 누르면 Popover(그 안을 누르면 상세로).
 * - 먼저 시작한 콜라보가 위 줄, 날짜가 겹치지 않으면 한 줄에 같이 둔다. 개수 제한 없이 모두 보인다.
 * - 비공개(초안)는 옅게, 취소는 서버가 뺀다.
 * - 일요일 · 한국 공휴일은 빨간 날짜, 공휴일은 이름도 작게. 화면 읽기 도구는 막대(링크)의 단계별 날짜 글을 읽는다.
 * - 2026-11-16 사용자 "달력 예쁘게": 요일 줄 회색 띠 · 다른 달 회색 칸을 없애고(날짜 글자만 옅게) 선은 더 옅게,
 *   요일 글자는 날짜 숫자 위에 맞춤, 막대는 조금 두껍게 · 단계 사이 2px 틈 · 단계마다 둥근 모서리, 색 안내는 둥근 알약.
 * - 설치 · 철수는 확정 매장 모두에 방문 안내를 보냈으면 방문일(시각과 함께)로 그린다. 하나라도 안 보냈으면 콜라보 설치일 · 철수일에
 *   방문일을 더한다. 설치 · 철수가 모집 · 진행 같은 날과 겹치면 그 콜라보 막대 바로 아래 줄에 따로 그린다.
 */

type Seg = "recruit" | "review" | "prep" | "install" | "run" | "removal";

const SEG_LABEL: Record<Seg, string> = {
  recruit: "모집",
  review: "검토 · 확정",
  prep: "준비",
  install: "설치",
  run: "진행",
  removal: "철수",
};
const SEG_ORDER: Seg[] = [
  "recruit",
  "review",
  "prep",
  "install",
  "run",
  "removal",
];
/** 단계 색 — 의뢰서 예상 일정 달력(ScheduleCalendar)과 같다. */
const SEG_TONE: Record<Seg, string> = {
  recruit: "bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200",
  review:
    "bg-indigo-100 text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-200",
  prep: "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200",
  install:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200",
  run: "bg-primary-500 text-white",
  removal: "bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-200",
};
const WEEK = "일월화수목금토";

const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const monthOf = (d: string) => d.slice(0, 7);
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + n, 1));
  return t.toISOString().slice(0, 7);
};

/** 날짜 목록 from ~ to(포함). */
function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

type Visit = { date: string; time: string; storeName: string | null };

/** 콜라보 하나를 달력에 그리기 위한 날짜들 — 한 번 계산해 주마다 쓴다. */
type Model = {
  c: CollabCalendarItem;
  recruitEnd: string;
  reviewEnd: string;
  /** 설치 · 철수 날 → 그날 방문 시각들(방문 안내가 없으면 빈 목록). */
  installDays: Map<string, string[]>;
  removalDays: Map<string, string[]>;
  installStart: string;
  /** 막대 마지막 날 — 철수(방문)일 · 종료일 중 늦은 날. */
  last: string;
};

/** 설치 · 철수 날 — 확정 매장 모두 방문 안내를 받았으면 방문일만, 아니면 콜라보 날짜에 방문일을 더한다. */
function eventDays(
  c: CollabCalendarItem,
  kind: "install" | "removal",
  fallback: string[],
): Map<string, string[]> {
  const visits: Visit[] = (c.visits ?? [])
    .filter((v) => v.kind === kind)
    .map((v) => ({ ...visitParts(v.at), storeName: v.storeName }));
  const all = (c.confirmedStores ?? 0) > 0 && visits.length >= (c.confirmedStores ?? 0);
  const out = new Map<string, string[]>();
  if (!all) for (const d of fallback) out.set(d, []);
  for (const v of visits) out.set(v.date, [...(out.get(v.date) ?? []), v.time].sort());
  return out;
}

function modelOf(c: CollabCalendarItem): Model {
  const installDays = eventDays(
    c,
    "install",
    daysBetween(c.installDate, c.startDate > c.installDate ? addDays(c.startDate, -1) : c.installDate),
  );
  const removalDays = eventDays(c, "removal", [c.removalDate]);
  const installKeys = [...installDays.keys()].sort();
  return {
    c,
    recruitEnd:
      c.recruitClosedOn && c.recruitClosedOn < c.recruitEnd ? c.recruitClosedOn : c.recruitEnd,
    reviewEnd: c.proceededOn ?? c.confirmDue,
    installDays,
    removalDays,
    installStart: installKeys[0] ?? c.installDate,
    last: [c.endDate, ...installKeys, ...removalDays.keys()].sort().at(-1) ?? c.endDate,
  };
}

/**
 * 그날 콜라보의 큰 흐름(모집 → 검토 · 확정 → 준비 → 진행) — 모집 마감 다음 날 ~ 확정 마감은 검토 · 확정, 그 뒤 ~ 설치 전날은 준비.
 * 실제로 일어난 날이 먼저: 모집을 일찍 마감했으면 그날 모집이 끝나고, 진행을 확정했으면 그날 검토 · 확정이 끝난다.
 */
function baseOn(m: Model, day: string): Seg | null {
  const { c } = m;
  if (day >= c.startDate && day <= c.endDate) return "run";
  if (day >= c.recruitStart && day <= m.recruitEnd) return "recruit";
  if (day > m.recruitEnd && day < m.installStart && day < c.startDate) {
    return day > m.reviewEnd ? "prep" : "review";
  }
  return null;
}

/** 같은 key 끼리 한 조각으로 잇는다 — 방문 시각이 있는 날은 하루씩 따로(시각을 적으려고). */
type Cell = { seg: Seg; key: string; label?: string };

const timesText = (times: string[]) => {
  const t = [...new Set(times)];
  return t.length > 2 ? `${t[0]} 외 ${t.length - 1}` : t.join(" · ");
};

function eventOn(m: Model, day: string): Cell | null {
  for (const [seg, days] of [
    ["removal", m.removalDays],
    ["install", m.installDays],
  ] as const) {
    const times = days.get(day);
    if (!times) continue;
    return times.length
      ? { seg, key: `${seg}:${day}`, label: `${SEG_LABEL[seg]} ${timesText(times)}` }
      : { seg, key: seg };
  }
  return null;
}

/** 그날 두 줄 — 위는 큰 흐름(없으면 설치 · 철수), 아래는 큰 흐름과 겹친 설치 · 철수. */
function cellsOn(m: Model, day: string): [Cell | null, Cell | null] {
  if (day < m.c.recruitStart || day > m.last) return [null, null];
  const base = baseOn(m, day);
  const event = eventOn(m, day);
  return base ? [{ seg: base, key: base }, event] : [event, null];
}

/** 단계별 기간 — 막대 툴팁 · 화면 읽기 도구용 목록. */
function scheduleOf(m: Model): { seg: Seg; text: string }[] {
  const { c } = m;
  const ranges: { seg: Seg; from: string; to: string }[] = [];
  const push = (seg: Seg, d: string) => {
    const last = [...ranges].reverse().find((r) => r.seg === seg);
    if (last && addDays(last.to, 1) === d) last.to = d;
    else ranges.push({ seg, from: d, to: d });
  };
  for (const d of daysBetween(c.recruitStart, m.last)) {
    const base = baseOn(m, d);
    if (base) push(base, d);
    if (m.installDays.has(d)) push("install", d);
    if (m.removalDays.has(d)) push("removal", d);
  }
  ranges.sort((a, b) => a.from.localeCompare(b.from));
  return ranges.map((r) => ({ seg: r.seg, text: rangeText(r.from, r.to) }));
}

const nameOf = (c: CollabCalendarItem) =>
  `${c.brandName} · ${c.title}${c.status === "draft" ? " (비공개)" : ""}`;

/** 화면 읽기 도구용 한 줄. */
function scheduleText(m: Model): string {
  return [nameOf(m.c), ...scheduleOf(m).map((r) => `${SEG_LABEL[r.seg]} ${r.text}`)].join(", ");
}

/** 전체 일정 — PC Tooltip · 휴대폰 Popover 안. 단계마다 색 점 + 이름 + 기간(매장별 방문 시각은 막대에만). */
function ScheduleCard({ m }: { m: Model }) {
  const { c } = m;
  return (
    <div className="flex min-w-[200px] flex-col gap-[8px] text-left">
      <p className="text-[13px] leading-[18px] font-bold break-keep">
        {c.brandName}
        <span className="font-medium"> {c.title}</span>
        {c.status === "draft" && <span className="font-medium opacity-70"> (비공개)</span>}
      </p>
      <ul className="flex flex-col gap-[4px]">
        {scheduleOf(m).map((r) => (
          <li key={`${r.seg}-${r.text}`} className="flex items-center gap-[8px] text-[12px] leading-[16px]">
            <span aria-hidden className={cn("h-[8px] w-[14px] shrink-0 rounded-full", SEG_TONE[r.seg])} />
            <span className="w-[56px] shrink-0 font-semibold">{SEG_LABEL[r.seg]}</span>
            <span>{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const rangeText = (from: string, to: string) =>
  from === to ? shortDate(from) : `${shortDate(from)} ~ ${shortDate(to)}`;

type Piece = { cell: Cell | null; col: number; len: number };
type Bar = {
  m: Model;
  /** 0 = 큰 흐름 줄, 1 = 겹친 설치 · 철수 줄. */
  row: 0 | 1;
  first: number;
  last: number;
  pieces: Piece[];
  /** 지난주 · 다음 주로 이어지면 그쪽 모서리를 둥글리지 않는다. */
  fromPrev: boolean;
  toNext: boolean;
};

/** 한 주(7일)에 걸친 막대들을 줄로 나눈다. */
function lanesOf(days: string[], models: Model[]): Bar[][] {
  const blocks: Bar[][] = [];
  for (const m of models) {
    const cells = days.map((d) => cellsOn(m, d));
    const block: Bar[] = [];
    for (const row of [0, 1] as const) {
      const rowCells = cells.map((x) => x[row]);
      const first = rowCells.findIndex((x) => x !== null);
      if (first < 0) continue;
      const last = rowCells.length - 1 - [...rowCells].reverse().findIndex((x) => x !== null);
      const pieces: Piece[] = [];
      for (let col = first; col <= last; col++) {
        const p = pieces[pieces.length - 1];
        const cell = rowCells[col];
        if (p && (p.cell?.key ?? null) === (cell?.key ?? null)) p.len += 1;
        else pieces.push({ cell, col, len: 1 });
      }
      const edge = (d: string) => cellsOn(m, d)[row];
      block.push({
        m,
        row,
        first,
        last,
        pieces,
        fromPrev: first === 0 && edge(addDays(days[0], -1))?.key === rowCells[0]?.key,
        toNext: last === 6 && edge(addDays(days[6], 1))?.key === rowCells[6]?.key,
      });
    }
    if (block.length) blocks.push(block);
  }
  // 콜라보 순서(모집 시작 순, 서버가 정렬)대로 위 줄부터 — 먼저 시작한 콜라보가 주가 바뀌어도 늘 위쪽 줄에 있어 따라가기 쉽다.
  // 그 줄의 다른 막대와 날짜가 겹치지 않으면 같은 줄에 넣는다. 한 콜라보의 두 줄(겹친 설치 · 철수)은 늘 위아래로 붙여 둔다.
  const lanes: Bar[][] = [];
  const free = (lane: Bar[] | undefined, bar: Bar) =>
    !lane || lane.every((o) => o.last < bar.first || bar.last < o.first);
  for (const block of blocks) {
    let at = 0;
    while (!block.every((bar, i) => free(lanes[at + i], bar))) at += 1;
    block.forEach((bar, i) => (lanes[at + i] ??= []).push(bar));
  }
  return lanes;
}

export function CollabCalendar({ today }: { today: string }) {
  const [month, setMonth] = useState(monthOf(today));
  const firstDay = `${month}-01`;
  const lastDay = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const gridStart = addDays(firstDay, -dow(firstDay));
  const gridEnd = addDays(lastDay, 6 - dow(lastDay));
  const { data, isFetching } = useCollabCalendar(gridStart, gridEnd);
  const models = useMemo(() => (data ?? []).map(modelOf), [data]);
  const [y, mo] = month.split("-").map(Number);

  const weeks: string[][] = [];
  for (let w = gridStart; w <= gridEnd; w = addDays(w, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
  }
  // 이 달 날짜에 걸친 콜라보 — 비었을 때 안내.
  const inMonth = models.filter(
    (m) => m.c.recruitStart <= lastDay && m.last >= firstDay,
  );

  return (
    // 흰 카드(AdminPanel) 하나 — 제목 · 달 넘기기는 카드 머리, 단계 색 안내 · 달력은 안에(2026-11-12 회색 바탕 + 흰 카드).
    <AdminPanel
      title={
        <span className="flex items-center gap-[8px]">
          콜라보 일정
          {isFetching && <Spinner size="sm" />}
        </span>
      }
      right={
        <div className="flex items-center gap-[4px]">
          <Button
            size="sm"
            variant="secondary"
            isDisabled={month === monthOf(today)}
            onPress={() => setMonth(monthOf(today))}
            className="mr-[6px]"
          >
            오늘
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="이전 달"
            onPress={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft aria-hidden className="size-[18px]" />
          </Button>
          <span
            aria-live="polite"
            className="min-w-[96px] text-center text-base font-bold text-black"
          >
            {y}년 {mo}월
          </span>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="다음 달"
            onPress={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight aria-hidden className="size-[18px]" />
          </Button>
        </div>
      }
      contentClassName="gap-[14px]"
    >
      {/* 단계 색 안내 */}
      <ul
        aria-hidden
        className="flex flex-wrap items-center gap-x-[16px] gap-y-[6px]"
      >
        {SEG_ORDER.map((seg) => (
          <li
            key={seg}
            className="flex items-center gap-[6px] text-xs font-medium text-tone-4a5565"
          >
            <span
              className={cn("h-[8px] w-[16px] rounded-full", SEG_TONE[seg])}
            />
            {SEG_LABEL[seg]}
          </li>
        ))}
        <li className="flex items-center gap-[6px] text-xs font-medium text-tone-4a5565">
          <span className="h-[8px] w-[16px] rounded-full bg-primary-500 opacity-40" />
          비공개(초안)
        </li>
      </ul>

      {/* 바깥 테두리 없이 — 요일 글자는 날짜 숫자 위에 맞추고, 주 · 날짜 사이엔 옅은 선만. */}
      <div>
        <div aria-hidden className="grid grid-cols-7 border-b border-stroke">
          {WEEK.split("").map((w, i) => (
            <span key={w} className="px-[6px] pb-[8px]">
              <span
                className={cn(
                  "block w-[26px] text-center text-xs font-semibold text-disabled",
                  i === 0 && "text-error",
                )}
              >
                {w}
              </span>
            </span>
          ))}
        </div>
        {weeks.map((days, i) => (
          <Week
            key={days[0]}
            days={days}
            month={month}
            today={today}
            models={models}
            first={i === 0}
          />
        ))}
      </div>

      {data && inMonth.length === 0 && (
        <p className="text-sm text-disabled">이 달에는 콜라보 일정이 없어요.</p>
      )}
    </AdminPanel>
  );
}

function Week({
  days,
  month,
  today,
  models,
  first,
}: {
  days: string[];
  month: string;
  today: string;
  models: Model[];
  /** 첫 주 — 요일 줄 바로 아래라 위 선을 긋지 않는다. */
  first?: boolean;
}) {
  const lanes = lanesOf(days, models);
  return (
    <div className={cn("relative", !first && "border-t border-gray-100")}>
      {/* 날짜 칸 바탕 — 옅은 세로 선, 오늘만 옅은 보라(다른 달은 날짜 글자만 옅게). */}
      <div aria-hidden className="absolute inset-0 grid grid-cols-7">
        {days.map((day, i) => (
          <div
            key={day}
            className={cn(
              i > 0 && "border-l border-gray-100",
              day === today && "bg-primary-50/50",
            )}
          />
        ))}
      </div>
      <div className="relative flex min-h-[116px] flex-col gap-[4px] pb-[10px]">
        <div aria-hidden className="grid grid-cols-7">
          {days.map((day) => {
            const holiday = holidayName(day);
            const outside = monthOf(day) !== month;
            return (
              <div
                key={day}
                className="flex min-w-0 items-center gap-[4px] px-[6px] pt-[8px] pb-[2px]"
              >
                <span
                  className={cn(
                    "flex size-[26px] shrink-0 items-center justify-center rounded-full text-[13px] font-medium",
                    outside ? "text-gray-300" : "text-gray-800",
                    !outside && (holiday || dow(day) === 0) && "text-error",
                    day === today && "bg-primary font-bold text-white",
                  )}
                >
                  {Number(day.slice(8, 10))}
                </span>
                {/* 공휴일 이름 — 폰 폭에선 칸이 좁아 첫 글자 조각만 남으므로 숨기고 빨간 날짜만. */}
                {holiday && !outside && (
                  <span className="hidden min-w-0 truncate text-[10px] text-error sm:inline">
                    {holiday}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {lanes.map((lane, i) => (
          <div key={i} className="grid h-[24px] grid-cols-7">
            {lane.map((bar) => (
              <CalendarBar key={`${bar.m.c.id}-${bar.row}`} bar={bar} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 막대 — 단계 조각마다 날짜 칸에 딱 맞춰 그린다(2026-11-26 사용자: "칸이 잘 안 맞아"). 예전엔 막대 전체 폭을 일수 비율로
 * 나눠(flex-grow) 양끝 여백 · 조각 사이 틈만큼 경계가 날짜 선에서 밀렸다. 이제 막대가 걸친 날짜 수만큼 같은 폭 칸을 다시 나누고
 * (주 격자와 같은 폭) 조각을 그 칸에 놓는다. 조각 사이 틈 · 막대 양끝 여백을 같은 3px로(11-26 사용자: "끝과 끝에 살짝 여백을 동일하게 줘.
 * 2~3px 정도?") — 틈은 날짜 선 양쪽 1.5px씩, 양끝은 3px 안쪽(앞뒤 주로 이어지면 0).
 */
function CalendarBar({ bar }: { bar: Bar }) {
  const canHover = useCanHover();
  const { m, first, last, pieces, fromPrev, toNext } = bar;
  const { c } = m;
  const span = last - first + 1;
  const href = `/admin/collab/collabs/${c.id}`;
  const place = { gridColumn: `${first + 1} / span ${span}` };
  const inner = { gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))` };
  const look = cn(
    "grid min-w-0 text-[11px] leading-none font-semibold transition-[filter] hover:brightness-95",
    c.status === "draft" && "opacity-40",
  );
  const body = pieces.map((p, i) => (
    <span
      key={p.col}
      style={{ gridColumn: `${p.col - first + 1} / span ${p.len}` }}
      className={cn(
        "flex min-w-0 items-center rounded-[6px] px-[8px]",
        p.cell ? SEG_TONE[p.cell.seg] : "bg-transparent",
        i === 0 ? (fromPrev ? "ml-0" : "ml-[3px]") : "ml-[1.5px]",
        i === pieces.length - 1 ? (toNext ? "mr-0" : "mr-[3px]") : "mr-[1.5px]",
        i === 0 && fromPrev && "rounded-l-none",
        i === pieces.length - 1 && toNext && "rounded-r-none",
      )}
    >
      {p.cell && (
        <span className="truncate">
          {p.cell.label ?? SEG_LABEL[p.cell.seg]}
          <span className="opacity-80"> · {c.brandName}</span>
          <span className="font-medium opacity-80"> {c.title}</span>
        </span>
      )}
    </span>
  ));

  // PC(마우스) — 올리면 Tooltip 으로 전체 일정, 막대를 누르면 콜라보 상세로.
  if (canHover)
    return (
      <Tooltip delay={150} closeDelay={0}>
        <Tooltip.Trigger className="flex min-w-0" style={place}>
          <Link href={href} aria-label={scheduleText(m)} style={inner} className={cn(look, "w-full")}>
            {body}
          </Link>
        </Tooltip.Trigger>
        <Tooltip.Content placement="bottom start" showArrow className="max-w-[320px] px-[12px] py-[10px]">
          <Tooltip.Arrow />
          <ScheduleCard m={m} />
        </Tooltip.Content>
      </Tooltip>
    );
  // 휴대폰 · 태블릿(터치) — 누르면 Popover 로 전체 일정, 그 안을 누르면 콜라보 상세로.
  return (
    <Popover>
      <Popover.Trigger
        aria-label={`${nameOf(c)} 일정 보기`}
        style={{ ...place, ...inner }}
        className={cn(look, "cursor-pointer outline-none")}
      >
        {body}
      </Popover.Trigger>
      <Popover.Content placement="bottom start" offset={8} className="max-w-[min(320px,calc(100vw-32px))] rounded-[14px]">
        <Popover.Arrow />
        <Popover.Dialog aria-label={`${nameOf(c)} 일정`} className="p-0 outline-none">
          <Link href={href} className="flex flex-col gap-[10px] px-[14px] py-[12px] text-gray-800">
            <ScheduleCard m={m} />
            <span className="flex items-center gap-[2px] text-[12px] font-semibold text-primary-700">
              콜라보 상세 보기
              <ChevronRight aria-hidden className="size-[14px]" />
            </span>
          </Link>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
