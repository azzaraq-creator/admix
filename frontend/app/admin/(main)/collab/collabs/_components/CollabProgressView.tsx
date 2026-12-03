"use client";

import { Chip, Tabs } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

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
import { COLLAB_PHASE_LABEL, type CollabPhase } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import {
  CollabPageHead,
  DayText,
  PhaseChip,
  dLabel,
  dayDiff,
} from "../../_components/collabUi";
import { DEAL_WHO_LABEL, dealTurnsOf } from "../../_components/dealTurns";

/** 진행 화면에 오는 단계 — 탭 순서(지금 돌아가는 것부터). 완료 · 취소는 콜라보 결과. */
const PHASES: CollabPhase[] = [
  "running",
  "preparing",
  "selecting",
  "recruiting",
  "scheduled",
  "draft",
];
type Tab = "all" | CollabPhase;


type DetailTabId = "stores" | "deal" | "production";
const TAB_LABEL: Record<DetailTabId, string> = {
  stores: "참여 매장",
  deal: "계약 · 입금",
  production: "admix 제작",
};

/** admix가 처리할 일 — 계약 · 입금 차례 + 설치 · 점검 사진 · 재입고. 줄마다 처리할 상세 탭. */
function todosOf(
  c: AdminCollabProgress,
  today: string,
  deal: CollabDeal | undefined,
): { text: string; tab: DetailTabId }[] {
  const p = c.progress;
  const confirmed = c.counts.confirmed;
  const out: { text: string; tab: DetailTabId }[] = [];
  if (deal)
    for (const t of dealTurnsOf(deal))
      if (t.todo)
        out.push({ text: t.text, tab: deal.stage === "production" ? "production" : "deal" });
  if (deal?.storeChangeTodo)
    out.push({ text: `대체 매장 다시 제안 ${deal.storeChangeTodo}곳`, tab: "stores" });
  if (today >= c.installDate && confirmed > p.installed)
    out.push({ text: `설치 사진 없음 ${confirmed - p.installed}곳`, tab: "stores" });
  if (p.photoDue > 0) out.push({ text: `점검 사진 늦음 ${p.photoDue}곳`, tab: "stores" });
  if (p.restock > 0) out.push({ text: `재입고 요청 ${p.restock}곳`, tab: "stores" });
  return out;
}

/** 다른 쪽이 할 차례 — 계약 · 입금의 광고주 · 제휴사 차례 · 제작 중. 거래가 없으면 확정 요청 답. */
function waitingOf(c: AdminCollabProgress, deal: CollabDeal | undefined): string[] {
  if (!deal)
    return c.counts.requested > 0 ? [`제휴사 · 확정 요청에 답하기 ${c.counts.requested}곳`] : [];
  return dealTurnsOf(deal)
    .filter((t) => !t.todo)
    .map((t) => `${DEAL_WHO_LABEL[t.who]} · ${t.text}`);
}

/**
 * 콜라보 진행(어드민 "콜라보 관리 → 콜라보 진행", 2026-11-12 사용자) — 끝나지 않은 콜라보를 보면서
 * 뭘 준비해야 하는지(맨 위 "admix가 만들 것" + 콜라보마다 준비할 것) · 지금 뭘 하고 있는지 본다.
 * 다음 일정이 가까운 순. 끝난(완료 · 취소) 콜라보는 콜라보 결과로 옮겨 간다.
 */
export function CollabProgressView() {
  const searchParams = useSearchParams();
  const { data, isLoading } = useAdminCollabProgress();
  // 계약 · 입금(110) — 콜라보마다 지금 할 일. 메뉴 숫자와 같은 목록이라 따로 메뉴를 두지 않는다.
  const { data: deals } = useAdminDeals();
  const dealOf = useMemo(
    () => new Map((deals?.items ?? []).map((d) => [d.collabId, d])),
    [deals],
  );
  const [tab, setTab] = useState<Tab>(() => {
    const p = searchParams.get("phase") as CollabPhase | null;
    return p && PHASES.includes(p) ? p : "all";
  });
  const today = todayKst();
  const rows = useMemo(() => data ?? [], [data]);
  const countOf = (t: Tab) =>
    t === "all" ? rows.length : rows.filter((c) => c.phase === t).length;
  const shown = tab === "all" ? rows : rows.filter((c) => c.phase === tab);

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      {/* 안내 문구 · "새 콜라보" 버튼은 뺐다(11-26 사용자: "없애줘" · "이 버튼과 기능을 없애줘"). */}
      <CollabPageHead title="콜라보 진행" />

      {isLoading ? (
        <LoadingState />
      ) : (
        <>
          <AdmixMakes rows={rows} today={today} />

          <Tabs
            selectedKey={tab}
            onSelectionChange={(key) => setTab(key as Tab)}
          >
            <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto">
              <Tabs.List aria-label="단계">
                {(["all", ...PHASES] as Tab[]).map((t) => (
                  <Tabs.Tab
                    key={t}
                    id={t}
                    className="gap-[4px] px-[12px] whitespace-nowrap"
                  >
                    {t === "all" ? "전체" : COLLAB_PHASE_LABEL[t]}
                    <span className="text-disabled">{countOf(t)}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>

          {shown.length ? (
            <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-2">
              {shown.map((c) => (
                <ProgressCard
                  key={c.id}
                  c={c}
                  today={today}
                  deal={dealOf.get(c.id)}
                />
              ))}
            </div>
          ) : (
            <AdminPanel>
              <p className="py-[32px] text-center text-sm text-disabled">
                {tab === "all"
                  ? "진행 중인 콜라보가 없어요."
                  : `${COLLAB_PHASE_LABEL[tab]} 콜라보가 없어요.`}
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
function Dday({ n }: { n: number }) {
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

/**
 * admix가 만들 것 — 진행 항목 중 준비 주체가 "admix 제작"인 것만, 콜라보마다 한 줄로 설치일 순.
 * 표처럼 설치 기한 | 콜라보 | 만들 것 | 수량 네 칸(2026-11-30 사용자 "보기 좋게" → 같은 날 "보기 어려워 · 글씨가 작고 흐려 ·
 * 칸이 많아 복잡해 · 배치가 헷갈려": 회색 칸 안 흰 칸 대신 칸 없는 줄 + 옅은 구분선, 글자는 크고 진하게).
 */
function AdmixMakes({
  rows,
  today,
}: {
  rows: AdminCollabProgress[];
  today: string;
}) {
  // 입금 · 제작 상태(110, 12-01 사용자 "admix 제작 있으면 제작 시작") — 입금 확인 뒤에만 시작한다.
  const { data: deals } = useAdminDeals();
  const dealOf = new Map((deals?.items ?? []).map((d) => [d.collabId, d]));
  const groups = rows
    .map((c) => ({ c, items: c.items.filter((it) => it.prep === "admix") }))
    .filter((g) => g.items.length > 0)
    .sort((a, b) => a.c.installDate.localeCompare(b.c.installDate));
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const COLS =
    "md:grid md:grid-cols-[150px_minmax(0,1fr)_minmax(0,1.2fr)_110px] md:items-start md:gap-x-[20px]";

  return (
    <AdminPanel
      title="admix가 만들 것"
      desc={total ? `${total}건 · 설치일 순` : undefined}
    >
      {groups.length ? (
        <div className="flex flex-col">
          <div className={cn(COLS, "hidden pb-[10px]", LABEL)}>
            <span>설치 기한</span>
            <span>콜라보</span>
            <span>만들 것</span>
            <span className="text-right">수량</span>
          </div>
          <ul className="flex flex-col divide-y divide-gray-100 border-t border-gray-100">
            {groups.map(({ c, items }) => {
              const d = dayDiff(today, c.installDate);
              // 확정 매장이 생기면 그 수로, 아직이면 목표 매장 수로 만든다.
              const stores = c.counts.confirmed || c.targetStores;
              return (
                <li key={c.id}>
                  <Link
                    href={`/admin/collab/collabs/${c.id}`}
                    className={cn(
                      COLS,
                      "-mx-[8px] flex flex-col gap-[8px] rounded-[12px] px-[8px] py-[14px] transition-colors hover:bg-gray-50",
                    )}
                  >
                    <span className="flex items-baseline gap-[8px] md:flex-col md:gap-[2px]">
                      <span className="text-[15px] font-bold text-black">
                        <DayText d={c.installDate} />
                      </span>
                      <Dday n={d} />
                    </span>
                    <span className="flex min-w-0 flex-col gap-[2px]">
                      <span className="truncate text-[15px] font-semibold text-black">
                        {c.title}
                      </span>
                      <span className={cn(LABEL, "truncate")}>{c.brandName}</span>
                      <MakeChip d={dealOf.get(c.id)} />
                    </span>
                    <ul className="flex flex-col gap-[4px]">
                      {items.map((it) => (
                        <li key={it.label} className="text-[15px] text-black">
                          <b className="font-semibold">{it.label}</b>
                          {it.note && (
                            <span className="text-tone-4a5565"> · {it.note}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    <span className="text-[15px] font-bold text-black md:text-right">
                      {c.quantity
                        ? `${c.quantity.toLocaleString()}개 × ${stores}곳`
                        : `${stores}곳`}
                      <span className={cn(LABEL, "ml-[4px]")}>
                        {c.counts.confirmed ? "확정" : "목표"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        // 없으면 짧게(11-26 사용자: "없으면 그냥 없다 … 짧고 간결하게" → 같은 날 "없어요."도 "- 로 바꿔줘").
        <p className="text-sm text-disabled">-</p>
      )}
    </AdminPanel>
  );
}

/** 제작 상태 칩 — 입금 전 · 시작 전 · 제작 중 · 완료(은은하게, 시작할 차례만 노랑). */
function MakeChip({ d }: { d: CollabDeal | undefined }) {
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
    <Chip size="sm" variant="soft" color={color} className="mt-[4px] w-fit">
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
 * 콜라보 한 장 — 머리(브랜드 · 캠페인명 · 단계) → admix 할 일(있을 때만, 회색 칸 하나에 모음) → 이름 · 값 줄(다음 일정 ·
 * 매장 · 응답 · 설치 사진 · 기다리는 중) → 준비할 것. 할 일이 카드 곳곳에 흩어지지 않게 위 한곳에만 둔다.
 */
function ProgressCard({
  c,
  today,
  deal,
}: {
  c: AdminCollabProgress;
  today: string;
  deal: CollabDeal | undefined;
}) {
  const p = c.progress;
  const todos = todosOf(c, today, deal);
  const waiting = waitingOf(c, deal);
  // admix 제작 → 브랜드 제작 → 브랜드 보유 → 미정 순.
  const order = { admix: 0, made: 1, ready: 2 } as const;
  const items = [...c.items].sort(
    (a, b) => (a.prep ? order[a.prep] : 3) - (b.prep ? order[b.prep] : 3),
  );
  const showPhotos = today >= c.installDate && c.counts.confirmed > 0;
  const showResponses = c.phase !== "draft" && c.phase !== "scheduled";
  const detail = `/admin/collab/collabs/${c.id}`;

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
              <span className="shrink-0 text-[13px] text-tone-4a5565">{TAB_LABEL[t.tab]}</span>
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
        )}
      >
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
        {/* 좁은 화면에선 묶음 사이에서만 줄을 바꾼다. */}
        <Row label="매장">
          <span className="flex flex-wrap gap-x-[5px]">
            <span className="whitespace-nowrap">
              확정 <b className="font-semibold text-black">{c.counts.confirmed}</b>
              <span className="text-tone-4a5565"> / 목표 {c.targetStores}곳</span>
            </span>
            <span className="whitespace-nowrap text-tone-4a5565">· 신청 {c.counts.applied}</span>
            <span className="whitespace-nowrap text-tone-4a5565">
              · 확정 요청 {c.counts.requested}
            </span>
          </span>
        </Row>
        {/* 매장 응답 — 모집 중엔 아직 답 안 한 수, 끝나면 무응답. */}
        {showResponses && (
          <Row label="응답">
            <span className="text-tone-4a5565">
              참여 {p.responses.joined} · 미참여 {p.responses.passed} ·{" "}
              {c.phase === "recruiting"
                ? `아직 ${p.responses.waiting}`
                : `무응답 ${p.responses.silent}`}
            </span>
          </Row>
        )}
        {showPhotos && (
          <Row label="설치 사진">
            {p.installed}/{c.counts.confirmed}곳
          </Row>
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
    </AdminPanel>
  );
}
