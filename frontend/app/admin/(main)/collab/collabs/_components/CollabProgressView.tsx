"use client";

import { Chip, Meter } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import { useAdminCollabProgress } from "@/hooks/adminCollab";
import { useAdminDeals } from "@/hooks/collabContract";
import type { CollabDeal } from "@/lib/collabContract";
import {
  type AdminCollabProgress,
  COLLAB_TYPE_LABEL,
  ITEM_PREP_LABEL,
} from "@/lib/adminCollab";
import type { CollabPhase } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import { collabHref } from "../../_components/collabStage";
import {
  DayText,
  PhaseChip,
  TestChip,
  dLabel,
  dayDiff,
} from "../../_components/collabUi";
import {
  DEAL_WHO_LABEL,
  TODO_TAB_LABEL,
  admixTodosOf,
  dealTurnsOf,
} from "../../_components/dealTurns";
import { BrandThumb } from "../../advertisers/_components/CollabAdvertisersListView";

/** "콜라보 진행" 목록 탭 — 계약 · 준비 = 진행 확정 ~ 설치 전, 진행 = 설치 ~ 철수. */
type ProgressStage = "prepare" | "run";
const STAGE: Record<ProgressStage, { phase: CollabPhase; empty: string }> = {
  prepare: { phase: "preparing", empty: "계약 · 준비 중인 콜라보 없음" },
  run: { phase: "running", empty: "진행 중인 콜라보 없음" },
};

/** 다른 쪽이 할 차례 — 계약 · 입금의 광고주 · 제휴사 차례 · 제작 중. */
function waitingOf(deal: CollabDeal | undefined): string[] {
  if (!deal) return [];
  return dealTurnsOf(deal)
    .filter((t) => !t.todo)
    .map((t) => `${DEAL_WHO_LABEL[t.who]} · ${t.text}`);
}

/**
 * "콜라보 진행" 목록 계약 · 준비 / 진행 탭 — 그 단계 콜라보만, 콜라보 하나가 가로 카드 한 장(한 줄에 하나).
 * 계약 · 준비는 설치일이 가까운 순, 진행은 다음 일정이 가까운 순. 만들 것은 "admix 제작" 메뉴에서 모아 본다.
 */
export function CollabProgressView({ stage }: { stage: ProgressStage }) {
  const { data, isLoading } = useAdminCollabProgress();
  // 계약 · 입금(110) — 콜라보마다 지금 할 일. 메뉴 숫자와 같은 목록이라 따로 메뉴를 두지 않는다.
  const { data: deals } = useAdminDeals();
  const dealOf = useMemo(
    () => new Map((deals?.items ?? []).map((d) => [d.collabId, d])),
    [deals],
  );
  const conf = STAGE[stage];
  const today = todayKst();
  const rows = useMemo(
    () =>
      (data ?? [])
        .filter((c) => c.phase === conf.phase)
        .sort((a, b) =>
          stage === "prepare"
            ? a.installDate.localeCompare(b.installDate)
            : (a.progress.nextDate ?? "9999").localeCompare(b.progress.nextDate ?? "9999"),
        ),
    [data, conf.phase, stage],
  );

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      {isLoading ? (
        <LoadingState />
      ) : (
        <>
          {rows.length ? (
            <div className="flex flex-col gap-[16px]">
              {rows.map((c) => (
                <ProgressCard
                  key={c.id}
                  c={c}
                  stage={stage}
                  today={today}
                  deal={dealOf.get(c.id)}
                />
              ))}
            </div>
          ) : (
            <AdminPanel>
              <p className="py-[32px] text-center text-sm text-disabled">
                {conf.empty}
              </p>
            </AdminPanel>
          )}
        </>
      )}
    </div>
  );
}

/**
 * D-day 칩(11-30 사용자 "이건 Chip으로") — 상세 일정의 "지금" 칩과 같은 옅은 회색 바탕, 사흘 안이면 글자만 검정(강조는 은은하게).
 * 세로로 쌓는 자리(admix 제작 표)에서도 늘어나지 않게 self-start.
 */
export function Dday({ n }: { n: number }) {
  return (
    <Chip
      size="sm"
      variant="soft"
      className={cn(
        "h-[22px] shrink-0 self-start rounded-[7px] bg-gray-100 px-[7px] text-[12px] font-bold",
        n <= 3 ? "text-black" : "text-tone-4a5565",
      )}
    >
      {dLabel(n)}
    </Chip>
  );
}

/** 작은 이름표 — 13px 짙은 회색(11-30 사용자 "글씨가 작고 흐려" — 예전 12px 옅은 회색). */
const LABEL = "text-[13px] font-medium text-tone-4a5565";

/** 제작 상태 칩 — 입금 전 · 시작 전 · 제작 중 · 완료(은은하게, 시작할 차례만 노랑). */
function MakeChip({ d, className = "mt-[4px]" }: { d: CollabDeal | undefined; className?: string }) {
  const paid = Boolean(d?.payment.paidAt);
  const m = d?.production;
  const [label, color] = m?.doneAt
    ? (["제작 완료", "success"] as const)
    : m?.startedAt
      ? (["제작 중", "accent"] as const)
      : paid
        ? (["제작 시작 전", "warning"] as const)
        : (["입금 전", "default"] as const);
  return (
    <Chip size="sm" variant="soft" color={color} className={cn("w-fit", className)}>
      {label}
    </Chip>
  );
}

/** 숫자 칸 하나 — 이름 위 · 값 아래(그 아래 D-day · 막대). 옆으로 놓일 땐 칸 사이에 옅은 세로선. */
function Stat({
  label,
  children,
  sub,
}: {
  label: string;
  children: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-[6px] sm:border-l sm:border-gray-100 sm:px-[16px] sm:first:border-l-0 sm:first:pl-0 xl:px-[20px]">
      <dt className={LABEL}>{label}</dt>
      <dd className="flex min-w-0 flex-col gap-[6px]">
        <span className="flex flex-wrap items-baseline gap-x-[6px] gap-y-[2px] text-[16px] font-semibold text-black">
          {children}
        </span>
        {sub}
      </dd>
    </div>
  );
}

/** 몇 곳 중 몇 곳 — 가는 막대. 셀 곳이 없으면 그리지 않는다. */
function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  if (max <= 0) return null;
  return (
    <Meter aria-label={label} value={Math.min(value, max)} maxValue={max} size="sm" color="accent" className="max-w-[120px]">
      <Meter.Track>
        <Meter.Fill />
      </Meter.Track>
    </Meter>
  );
}

/**
 * 콜라보 한 줄(가로 카드) — 왼쪽 브랜드 · 캠페인명 · 단계 | 가운데 숫자 칸 | 오른쪽 admix 할 일 · 기다리는 중.
 * 계약 · 준비는 아래에 준비할 것을 한 줄로 더한다. 좁은 화면에선 세 칸이 위아래로 쌓인다.
 * 숫자 칸은 그 단계에 필요한 것만 — 계약 · 준비는 설치 · 철수 · 매장 · admix 제작, 진행은 다음 일정 · 매장 · 설치 사진 · 철수.
 */
function ProgressCard({
  c,
  stage,
  today,
  deal,
}: {
  c: AdminCollabProgress;
  stage: ProgressStage;
  today: string;
  deal: CollabDeal | undefined;
}) {
  const p = c.progress;
  const todos = admixTodosOf(c, today, deal);
  const waiting = waitingOf(deal);
  // admix 제작 → 브랜드 제작 → 브랜드 보유 → 미정 순.
  const order = { admix: 0, made: 1, ready: 2 } as const;
  const items = [...c.items].sort(
    (a, b) => (a.prep ? order[a.prep] : 3) - (b.prep ? order[b.prep] : 3),
  );
  const hasMake = c.items.some((it) => it.prep === "admix");
  const detail = collabHref(c.id);
  const confirmed = c.counts.confirmed;

  return (
    <AdminPanel contentClassName="gap-0">
      <div className="grid grid-cols-1 gap-[18px] xl:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)_minmax(260px,1.1fr)] xl:items-center xl:gap-[24px]">
        {/* 브랜드 · 캠페인 — 누르면 상세 */}
        <Link href={detail} className="group flex min-w-0 items-center gap-[12px]">
          <BrandThumb brand={{ name: c.brandName, imageUrl: c.brandImageUrl }} size={48} className="rounded-[12px]" />
          <span className="flex min-w-0 flex-1 flex-col gap-[4px]">
            <span className={cn(LABEL, "truncate")}>
              {c.brandName} · {COLLAB_TYPE_LABEL[c.type] ?? c.type}
            </span>
            <span className="line-clamp-2 break-keep text-[17px] leading-[24px] font-bold text-black group-hover:underline">
              {c.title}
            </span>
            <span className="flex flex-wrap items-center gap-[6px]">
              <PhaseChip phase={c.phase} />
              {c.testUserIds && <TestChip />}
            </span>
          </span>
          <ChevronRight className="size-[18px] shrink-0 text-tone-4a5565 xl:hidden" />
        </Link>

        {/* 숫자 칸 — 한 줄에 나란히(휴대폰은 두 칸씩). */}
        <dl className="grid grid-cols-2 gap-[16px] border-t border-gray-100 pt-[18px] sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:gap-0 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-[24px]">
          {stage === "prepare" ? (
            <>
              <Stat label="설치" sub={<Dday n={dayDiff(today, c.installDate)} />}>
                <DayText d={c.installDate} />
              </Stat>
              <Stat label="철수">
                <DayText d={c.removalDate} />
              </Stat>
              <Stat
                label="확정 매장"
                sub={<Bar value={confirmed} max={c.targetStores} label="목표 대비 확정 매장" />}
              >
                <span className="whitespace-nowrap">
                  {confirmed}
                  <span className="ml-[4px] text-[14px] font-medium text-tone-4a5565">/ 목표 {c.targetStores}곳</span>
                </span>
              </Stat>
              {hasMake && (
                <Stat label="admix 제작">
                  <MakeChip d={deal} className="" />
                </Stat>
              )}
            </>
          ) : (
            <>
              <Stat
                label="다음 일정"
                sub={p.nextDate ? <Dday n={dayDiff(today, p.nextDate)} /> : undefined}
              >
                {p.nextDate ? (
                  <>
                    <span className="whitespace-nowrap">{p.nextLabel}</span>
                    <DayText d={p.nextDate} />
                  </>
                ) : (
                  <span className="font-medium text-disabled">-</span>
                )}
              </Stat>
              <Stat label="진행 매장">{confirmed}곳</Stat>
              <Stat
                label="설치 사진"
                sub={<Bar value={p.installed} max={confirmed} label="설치 사진을 올린 매장" />}
              >
                <span className="whitespace-nowrap">
                  {p.installed}
                  <span className="ml-[4px] text-[14px] font-medium text-tone-4a5565">/ {confirmed}곳</span>
                </span>
              </Stat>
              <Stat label="철수" sub={<Dday n={dayDiff(today, c.removalDate)} />}>
                <DayText d={c.removalDate} />
              </Stat>
            </>
          )}
        </dl>

        {/* admix 할 일 · 기다리는 중 — 줄을 누르면 처리할 상세 탭으로. */}
        <section className="flex min-w-0 flex-col gap-[2px] rounded-[14px] bg-gray-50 p-[6px]">
          <span className="flex items-center gap-[6px] px-[10px] pt-[6px] pb-[2px]">
            <span className="text-[13px] font-semibold text-tone-4a5565">admix 할 일</span>
            {todos.length > 0 && (
              <Chip
                size="sm"
                aria-label={`${todos.length}건`}
                className="h-[18px] min-w-[18px] justify-center rounded-full bg-primary-400 px-[5px] text-[11px] leading-none font-bold text-white"
              >
                {todos.length}
              </Chip>
            )}
          </span>
          {todos.length ? (
            todos.map((t) => (
              <Link
                key={t.text}
                href={`${detail}?tab=${t.tab}`}
                className="flex items-center gap-[8px] rounded-[8px] px-[10px] py-[6px] transition-colors hover:bg-gray-100"
              >
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-black">{t.text}</span>
                <span className="shrink-0 text-[12px] text-tone-4a5565">{TODO_TAB_LABEL[t.tab]}</span>
                <ChevronRight className="size-[14px] shrink-0 text-tone-4a5565" />
              </Link>
            ))
          ) : (
            <span className="px-[10px] py-[6px] text-[14px] text-disabled">없음</span>
          )}
          {waiting.length > 0 && (
            <span className="flex flex-col gap-[2px] border-t border-gray-100 px-[10px] pt-[8px] pb-[4px] text-[13px] text-tone-4a5565">
              <span className="font-semibold">기다리는 중</span>
              {waiting.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </span>
          )}
        </section>
      </div>

      {/* 준비할 것은 설치 전까지만 — 진행 중엔 이미 끝난 일이다. 항목을 옆으로 잇는다. */}
      {stage === "prepare" && (
        <section className="mt-[18px] flex flex-col gap-[10px] border-t border-gray-100 pt-[16px] md:flex-row md:items-start md:gap-[16px]">
          <span className={cn(LABEL, "shrink-0 md:w-[72px] md:pt-[6px]")}>준비할 것</span>
          {items.length ? (
            <ul className="flex min-w-0 flex-1 flex-wrap gap-[8px]">
              {items.map((it) => (
                <li
                  key={it.label}
                  className="flex max-w-full items-center gap-[8px] rounded-[12px] bg-gray-50 py-[5px] pr-[6px] pl-[12px] text-[14px]"
                >
                  <span className="shrink-0 font-semibold text-black">{it.label}</span>
                  {it.note && (
                    <span className="max-w-[240px] truncate text-tone-4a5565" title={it.note}>
                      {it.note}
                    </span>
                  )}
                  <Chip
                    size="sm"
                    variant="soft"
                    color={it.prep === "admix" ? "accent" : "default"}
                    className="shrink-0 font-semibold"
                  >
                    {it.prep ? ITEM_PREP_LABEL[it.prep] : "미정"}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-[14px] text-tone-4a5565 md:pt-[6px]">진행 항목 없음</span>
          )}
        </section>
      )}
    </AdminPanel>
  );
}
