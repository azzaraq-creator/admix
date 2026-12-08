"use client";

import { Chip } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import Image from "next/image";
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
import { isOptimizable, mediaSrc } from "@/lib/media";
import type { CollabPhase } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import { collabHref } from "../../_components/collabStage";
import {
  DayText,
  PhaseChip,
  dLabel,
  dayDiff,
} from "../../_components/collabUi";
import {
  DEAL_WHO_LABEL,
  TODO_TAB_LABEL,
  admixTodosOf,
  dealTurnsOf,
} from "../../_components/dealTurns";

/** "콜라보 진행" 목록 탭 — 계약 · 준비 = 진행 확정 ~ 설치 전, 진행 = 설치 ~ 철수. */
type ProgressStage = "prepare" | "run";
const STAGE: Record<ProgressStage, { phase: CollabPhase; empty: string }> = {
  prepare: { phase: "preparing", empty: "계약 · 준비 중인 콜라보가 없어요." },
  run: { phase: "running", empty: "진행 중인 콜라보가 없어요." },
};

/** 다른 쪽이 할 차례 — 계약 · 입금의 광고주 · 제휴사 차례 · 제작 중. */
function waitingOf(deal: CollabDeal | undefined): string[] {
  if (!deal) return [];
  return dealTurnsOf(deal)
    .filter((t) => !t.todo)
    .map((t) => `${DEAL_WHO_LABEL[t.who]} · ${t.text}`);
}

/**
 * "콜라보 진행" 목록 계약 · 준비 / 진행 탭 — 그 단계 콜라보만, 카드마다 admix 할 일을 먼저.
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
            <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-2">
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

/** 브랜드 사진 — 둥근 사각, 없으면 옅은 회색 칸. */
function BrandThumb({ url, size }: { url: string | null; size: number }) {
  const src = url ? mediaSrc(url) : null;
  return (
    <span
      className="relative shrink-0 overflow-hidden rounded-[10px] bg-zinc-100"
      style={{ width: size, height: size }}
    >
      {src && (
        <Image
          src={src}
          alt=""
          fill
          sizes={`${size}px`}
          unoptimized={!isOptimizable(src)}
          className="object-cover"
        />
      )}
    </span>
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

/** 이름 · 값 한 줄 — 이름은 고정 폭 회색, 값은 본문 글자. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-[12px]">
      <dt className={cn(LABEL, "w-[76px] shrink-0")}>{label}</dt>
      <dd className="min-w-0 flex-1 text-black">{children}</dd>
    </div>
  );
}

/**
 * 콜라보 한 장 — 머리(브랜드 · 캠페인명 · 단계) → admix 할 일(있을 때만, 회색 칸 하나에 모음) → 이름 · 값 줄 → (계약 · 준비만) 준비할 것.
 * 줄은 그 단계에 필요한 것만 — 계약 · 준비는 설치 · 매장 · admix 제작, 콜라보 진행은 다음 일정 · 매장 · 설치 사진 · 철수.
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

  return (
    <AdminPanel contentClassName="gap-0">
      <Link href={detail} className="group flex items-center gap-[12px] pb-[16px]">
        <BrandThumb url={c.brandImageUrl} size={44} />
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className={LABEL}>
            {c.brandName} · {COLLAB_TYPE_LABEL[c.type] ?? c.type}
          </span>
          <span className="truncate text-[16px] font-bold text-black group-hover:underline">
            {c.title}
          </span>
        </span>
        <PhaseChip phase={c.phase} />
        <ChevronRight className="size-[18px] shrink-0 text-tone-4a5565" />
      </Link>

      {/* admix 할 일 — 카드에서 먼저 볼 것만 한곳에. 줄을 누르면 처리할 상세 탭으로. */}
      {todos.length > 0 && (
        <section className="flex flex-col gap-[2px] rounded-[12px] bg-gray-50 p-[6px]">
          <span className="flex items-center gap-[6px] px-[10px] pt-[6px] pb-[2px]">
            <span className="text-[13px] font-semibold text-tone-4a5565">admix 할 일</span>
            <Chip
              size="sm"
              aria-label={`${todos.length}건`}
              className="h-[18px] min-w-[18px] justify-center rounded-full bg-primary-400 px-[5px] text-[11px] leading-none font-bold text-white"
            >
              {todos.length}
            </Chip>
          </span>
          {todos.map((t) => (
            <Link
              key={t.text}
              href={`${detail}?tab=${t.tab}`}
              className="flex items-center gap-[8px] rounded-[8px] px-[10px] py-[7px] transition-colors hover:bg-gray-100"
            >
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-black">{t.text}</span>
              <span className="shrink-0 text-[13px] text-tone-4a5565">{TODO_TAB_LABEL[t.tab]}</span>
              <ChevronRight className="size-[14px] shrink-0 text-tone-4a5565" />
            </Link>
          ))}
        </section>
      )}

      {/* 나머지는 이름 · 값 한 줄씩 — 큰 숫자 칸을 늘어놓지 않는다. */}
      <dl
        className={cn(
          "flex flex-col gap-[10px] py-[16px] text-[15px]",
          !todos.length && "border-t border-gray-100",
          stage === "run" && "pb-0",
        )}
      >
        {stage === "prepare" ? (
          <>
            <Row label="설치">
              <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px]">
                <span className="font-semibold text-black">
                  <DayText d={c.installDate} />
                </span>
                <Dday n={dayDiff(today, c.installDate)} />
              </span>
            </Row>
            <Row label="매장">
              확정 <b className="font-semibold text-black">{c.counts.confirmed}</b>
              <span className="text-tone-4a5565"> / 목표 {c.targetStores}곳</span>
            </Row>
            {hasMake && (
              <Row label="admix 제작">
                <MakeChip d={deal} className="" />
              </Row>
            )}
          </>
        ) : (
          <>
            <Row label="다음 일정">
              {p.nextDate ? (
                <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px]">
                  <span className="font-semibold text-black">
                    {p.nextLabel} · <DayText d={p.nextDate} />
                  </span>
                  <Dday n={dayDiff(today, p.nextDate)} />
                </span>
              ) : (
                "-"
              )}
            </Row>
            <Row label="매장">
              진행 <b className="font-semibold text-black">{c.counts.confirmed}</b>곳
            </Row>
            {c.counts.confirmed > 0 && (
              <Row label="설치 사진">
                {p.installed}/{c.counts.confirmed}곳
              </Row>
            )}
            <Row label="철수">
              <DayText d={c.removalDate} />
            </Row>
          </>
        )}
        {waiting.length > 0 && (
          <Row label="기다리는 중">
            <span className="flex flex-col gap-[2px] text-tone-4a5565">
              {waiting.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </span>
          </Row>
        )}
      </dl>

      {/* 준비할 것은 설치 전까지만 — 진행 중엔 이미 끝난 일이다. */}
      {stage === "prepare" && (
        <section className="flex flex-col gap-[10px] border-t border-gray-100 pt-[16px]">
          <span className={LABEL}>준비할 것</span>
          {items.length ? (
            <ul className="flex flex-col gap-[8px]">
              {items.map((it) => (
                <li
                  key={it.label}
                  className="flex items-center gap-[10px] text-[15px]"
                >
                  <span className="shrink-0 font-semibold text-black">{it.label}</span>
                  <span className="min-w-0 flex-1 truncate text-tone-4a5565">
                    {it.note}
                  </span>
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
            <span className="text-[15px] text-tone-4a5565">진행 항목이 없어요.</span>
          )}
        </section>
      )}
    </AdminPanel>
  );
}
