"use client";

import { Tabs } from "@heroui/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { LoadingState } from "@/components/common/RouteStates";
import {
  CommonTable,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import { useAdminCollabProgress, useAdminCollabResults } from "@/hooks/adminCollab";
import { useAdminDeals } from "@/hooks/collabContract";
import { type AdminCollabProgress, shortDate } from "@/lib/adminCollab";
import { todayKst } from "@/lib/partnersPreview";

import {
  LIST_STAGES,
  PHASES_OF_STAGE,
  STAGE_OF_PHASE,
  collabHref,
  type ListStage,
} from "../../_components/collabStage";
import {
  CollabPageHead,
  PhaseChip,
  TestChip,
  dLabel,
  dayDiff,
} from "../../_components/collabUi";
import { admixTodoTotal, admixTodosOf } from "../../_components/dealTurns";
import { BrandThumb } from "../../advertisers/_components/CollabAdvertisersListView";
import { RecruitBoardView } from "../../recruiting/_components/RecruitBoardView";
import { ResultListView } from "../../results/_components/ResultListView";
import { CollabProgressView } from "./CollabProgressView";

type BoardTab = "all" | ListStage;
const BOARD_TABS: BoardTab[] = ["all", ...LIST_STAGES.map((s) => s.key)];
const STAGE_LABEL = Object.fromEntries(LIST_STAGES.map((s) => [s.key, s.label])) as Record<
  ListStage,
  string
>;
const STAGE_ORDER = Object.fromEntries(LIST_STAGES.map((s, i) => [s.key, i])) as Record<
  ListStage,
  number
>;

type Row = AdminCollabProgress & { todos: string[] };

/**
 * 콜라보 진행 — 매장 모집을 연 콜라보 전부를 한 메뉴에서. 탭으로 단계를 거르고, 줄을 누르면 콜라보 상세(지금 단계 탭부터).
 * 전체 = 끝나지 않은 콜라보를 흐름 순서(매장 모집 → 계약 · 준비 → 진행)로, 끝난 콜라보는 결과 탭.
 * 탭 숫자는 콜라보 수, 보라 점은 그 단계에 admix 할 일이 있다는 표시(사이드 메뉴 숫자와 같은 기준).
 */
export function CollabsBoardView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const q = searchParams.get("stage");
  const tab: BoardTab = BOARD_TABS.includes(q as BoardTab) ? (q as BoardTab) : "all";
  const setTab = (next: BoardTab) => {
    const sp = new URLSearchParams(searchParams.toString());
    if (next === "all") sp.delete("stage");
    else sp.set("stage", next);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const progressQ = useAdminCollabProgress();
  const dealsQ = useAdminDeals();
  // 결과 탭 숫자 — 끝난 콜라보 + 모집 전에 취소한 의뢰 수만 받는다.
  const endedQ = useAdminCollabResults({ page: 1, page_size: 1 });
  const progress = progressQ.data;
  const deals = dealsQ.data;
  const ended = endedQ.data;
  // 탭 흰 바탕은 처음 그릴 때 폭을 재고 머문다 — 숫자 · 점이 늦게 붙으면 바탕 밖으로 나가서, 다 받은 뒤에 탭을 그린다.
  const loading = progressQ.isPending || dealsQ.isPending || endedQ.isPending;
  const today = todayKst();

  const countOf = (stage: ListStage) =>
    stage === "result"
      ? ended?.total
      : progress?.filter((c) => PHASES_OF_STAGE[stage].includes(c.phase)).length;
  const todoOf = (stage: ListStage) =>
    stage === "result"
      ? 0
      : (admixTodoTotal(progress, deals?.items, today, PHASES_OF_STAGE[stage]) ?? 0);
  const tabs: { id: BoardTab; label: string; n?: number; todo: number }[] = [
    {
      id: "all",
      label: "전체",
      n: progress?.length,
      todo: admixTodoTotal(progress, deals?.items, today) ?? 0,
    },
    ...LIST_STAGES.map((s) => ({
      id: s.key,
      label: s.label,
      n: countOf(s.key),
      todo: todoOf(s.key),
    })),
  ];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead title="콜라보 진행" />
      {loading ? (
        <LoadingState />
      ) : (
      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key) as BoardTab)}>
        <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px]">
          <Tabs.List aria-label="콜라보 단계">
            {tabs.map((t) => (
              <Tabs.Tab
                key={t.id}
                id={t.id}
                className="gap-[4px] whitespace-nowrap rounded-[13px]"
              >
                {/* 전체 | 단계 탭 사이에만 세로선. */}
                {t.id === "recruit" && <Tabs.Separator />}
                {t.label}
                {!!t.n && <span className="text-xs font-medium text-disabled">{t.n}</span>}
                {/* 할 일 있음 — 숫자 바로 뒤 가운데 높이의 작은 보라 점. */}
                {!!t.todo && (
                  <span
                    role="img"
                    aria-label={`admix 할 일 ${t.todo}건`}
                    className="ml-[2px] size-[6px] shrink-0 rounded-full bg-primary-500"
                  />
                )}
                <Tabs.Indicator className="rounded-[13px]" />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="all" className="px-0 pt-[16px] pb-0 md:pt-[20px]">
          <AllCollabs rows={progress} deals={deals?.items} today={today} />
        </Tabs.Panel>
        <Tabs.Panel id="recruit" className="px-0 pt-[16px] pb-0 md:pt-[20px]">
          <RecruitBoardView />
        </Tabs.Panel>
        <Tabs.Panel id="prepare" className="px-0 pt-[16px] pb-0 md:pt-[20px]">
          <CollabProgressView stage="prepare" />
        </Tabs.Panel>
        <Tabs.Panel id="run" className="px-0 pt-[16px] pb-0 md:pt-[20px]">
          <CollabProgressView stage="run" />
        </Tabs.Panel>
        <Tabs.Panel id="result" className="px-0 pt-[16px] pb-0 md:pt-[20px]">
          <ResultListView />
        </Tabs.Panel>
      </Tabs>
      )}
    </div>
  );
}

/** 전체 — 끝나지 않은 콜라보를 한 표에. 단계 순서 → 단계 안에선 다음 일정이 가까운 순. */
function AllCollabs({
  rows,
  deals,
  today,
}: {
  rows: AdminCollabProgress[] | undefined;
  deals: Parameters<typeof admixTodoTotal>[1];
  today: string;
}) {
  const router = useRouter();
  const data = useMemo<Row[]>(() => {
    const dealOf = new Map((deals ?? []).map((d) => [d.collabId, d]));
    return (rows ?? [])
      .map((c) => ({
        ...c,
        todos: admixTodosOf(c, today, dealOf.get(c.id)).map((t) => t.text),
      }))
      .sort(
        (a, b) =>
          STAGE_ORDER[STAGE_OF_PHASE[a.phase]] - STAGE_ORDER[STAGE_OF_PHASE[b.phase]] ||
          (a.progress.nextDate ?? "9999").localeCompare(b.progress.nextDate ?? "9999"),
      );
  }, [rows, deals, today]);

  const columns: TableColumn<Row>[] = [
    {
      name: "stage",
      label: "단계",
      renderer: (c) => (
        <span className="flex flex-col items-start gap-[4px] whitespace-nowrap">
          <span className="text-[13px] font-semibold text-black">
            {STAGE_LABEL[STAGE_OF_PHASE[c.phase]]}
          </span>
          <PhaseChip phase={c.phase} />
        </span>
      ),
    },
    {
      name: "title",
      label: "브랜드 · 캠페인",
      renderer: (c) => (
        <span className="flex max-w-[320px] items-center gap-[10px]">
          <BrandThumb brand={{ name: c.brandName, imageUrl: c.brandImageUrl }} size={32} />
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-[6px]">
              <span className="truncate font-semibold text-black" title={c.title}>
                {c.title}
              </span>
              {c.testUserIds && <TestChip />}
            </span>
            <span className="truncate text-xs text-disabled">{c.brandName}</span>
          </span>
        </span>
      ),
    },
    {
      name: "next",
      label: "다음 일정",
      className: "whitespace-nowrap",
      renderer: (c) =>
        c.progress.nextDate ? (
          <span className="flex flex-col">
            <span className="text-black">
              {c.progress.nextLabel} {shortDate(c.progress.nextDate)}
            </span>
            <span className="text-xs text-disabled">
              {dLabel(dayDiff(today, c.progress.nextDate))}
            </span>
          </span>
        ) : (
          <span className="text-disabled">-</span>
        ),
    },
    {
      name: "stores",
      label: "확정 / 목표",
      className: "whitespace-nowrap",
      renderer: (c) => (
        <span>
          <span className="font-semibold text-black">{c.counts.confirmed}</span>
          <span className="text-disabled"> / {c.targetStores}곳</span>
        </span>
      ),
    },
    {
      name: "todos",
      label: "admix 할 일",
      renderer: (c) =>
        c.todos.length ? (
          <span className="flex flex-col gap-[2px] text-[13px] font-semibold text-black">
            {c.todos.slice(0, 2).map((t) => (
              <span key={t} className="whitespace-nowrap">
                {t}
              </span>
            ))}
            {c.todos.length > 2 && (
              <span className="text-xs font-medium text-disabled">외 {c.todos.length - 2}건</span>
            )}
          </span>
        ) : (
          <span className="text-disabled">-</span>
        ),
    },
  ];

  if (!rows) return <LoadingState />;
  return (
    <div className="flex flex-col gap-[10px]">
      <CommonTable<Row>
        ariaLabel="콜라보 전체"
        columnList={columns}
        data={data}
        idKey="id"
        useSearch={false}
        pageSize={Math.max(data.length, 1)}
        emptyMessage="진행 중인 콜라보가 없어요."
        onRowClick={(c) => router.push(collabHref(c.id))}
      />
      <p className="text-xs text-disabled">끝난 콜라보는 결과 탭에서 봐요.</p>
    </div>
  );
}
