"use client";

import { Tabs } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, type ReactNode } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import { useAdminProductionList } from "@/hooks/collabContract";
import type { AdminProductionCollab } from "@/lib/collabContract";
import { todayKst } from "@/lib/partnersPreview";

import { CollabPageHead, DayText } from "../../_components/collabUi";
import { BrandThumb } from "../../advertisers/_components/CollabAdvertisersListView";
import {
  PRODUCTION_TABS,
  type ProductionState,
  type ProductionTab,
  makeQuantity,
  makeStateOf,
  productionHref,
  productionStateOf,
  productionTabOf,
} from "./makeState";
import { DateBlock, InstallDateBlock, MakeRow } from "./makeUi";

type Row = AdminProductionCollab & { id: string; tab: ProductionTab; state: ProductionState };

const byInstall = (a: Row, b: Row) => a.collab.installDate.localeCompare(b.collab.installDate);
/** 마지막 항목을 끝낸 때 — 모두 끝났을 때만. */
const doneAtOf = (r: Row) =>
  r.makes.every((m) => m.doneAt)
    ? r.makes.reduce((d, m) => ((m.doneAt ?? "") > d ? (m.doneAt ?? "") : d), "")
    : null;

/**
 * admix 제작 — 콜라보마다 카드 하나. 할 일 | 진행 중 | 완료 탭.
 * 할 일은 지금 시작할 수 있는 콜라보(입금 확인)와 입금을 기다리는 콜라보(옅은 카드)를 나눠 보인다.
 * 카드를 누르면 제작 과정 상세.
 */
export function ProductionBoardView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const q = searchParams.get("tab");
  const tab: ProductionTab = q === "making" || q === "done" ? q : "todo";
  const setTab = (next: ProductionTab) =>
    router.replace(next === "todo" ? pathname : `${pathname}?tab=${next}`, { scroll: false });

  const { data, isPending } = useAdminProductionList();
  const today = todayKst();
  const rows = useMemo<Row[]>(
    () =>
      (data ?? []).map((r) => ({
        ...r,
        id: r.collab.id,
        tab: productionTabOf(r.makes, r.collab.phase),
        state: productionStateOf(r.makes, r.paidAt, r.collab.proceededAt),
      })),
    [data],
  );
  const todo = rows.filter((r) => r.tab === "todo");
  const startable = todo.filter((r) => r.paidAt).sort(byInstall);
  const waiting = todo.filter((r) => !r.paidAt).sort(byInstall);
  const making = rows.filter((r) => r.tab === "making").sort(byInstall);
  const done = rows
    .filter((r) => r.tab === "done")
    .sort((a, b) => (doneAtOf(b) ?? b.collab.installDate).localeCompare(doneAtOf(a) ?? a.collab.installDate));
  const countOf: Record<ProductionTab, number> = {
    todo: todo.length,
    making: making.length,
    done: done.length,
  };

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead title="admix 제작" />
      {/* 탭 흰 바탕은 처음 잰 폭에 머물러 — 숫자를 다 받은 뒤에 그린다. */}
      {isPending ? (
        <LoadingState />
      ) : (
        <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key) as ProductionTab)}>
          <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px]">
            <Tabs.List aria-label="admix 제작">
              {PRODUCTION_TABS.map((t) => (
                <Tabs.Tab key={t.id} id={t.id} className="gap-[4px] whitespace-nowrap rounded-[13px]">
                  {t.label}
                  {!!countOf[t.id] && (
                    <span className="text-xs font-medium text-disabled">{countOf[t.id]}</span>
                  )}
                  {/* 지금 시작할 제작이 있음 — 콜라보 진행 목록 탭과 같은 작은 보라 점. */}
                  {t.id === "todo" && startable.length > 0 && (
                    <span
                      role="img"
                      aria-label={`시작할 제작 ${startable.length}건`}
                      className="ml-[2px] size-[6px] shrink-0 rounded-full bg-primary-500"
                    />
                  )}
                  <Tabs.Indicator className="rounded-[13px]" />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>

          <Tabs.Panel id="todo" className="flex flex-col gap-[28px] px-0 pt-[16px] pb-0 md:pt-[20px]">
            {!todo.length && <Empty>시작할 제작이 없어요.</Empty>}
            {startable.length > 0 && (
              <Group title="지금 시작할 수 있어요" n={startable.length}>
                {startable.map((r) => (
                  <MakeCard key={r.id} r={r} today={today} />
                ))}
              </Group>
            )}
            {waiting.length > 0 && (
              <Group title="입금을 기다려요" n={waiting.length} desc="입금을 확인하면 위로 올라가요.">
                {waiting.map((r) => (
                  <WaitingCard key={r.id} r={r} today={today} />
                ))}
              </Group>
            )}
          </Tabs.Panel>

          <Tabs.Panel id="making" className="flex flex-col gap-[12px] px-0 pt-[16px] pb-0 md:pt-[20px]">
            {!making.length && <Empty>만들고 있는 콜라보가 없어요.</Empty>}
            {making.map((r) => (
              <MakeCard key={r.id} r={r} today={today} />
            ))}
          </Tabs.Panel>

          <Tabs.Panel id="done" className="flex flex-col gap-[8px] px-0 pt-[16px] pb-0 md:pt-[20px]">
            {!done.length && <Empty>완료한 제작이 없어요.</Empty>}
            {done.map((r) => (
              <DoneCard key={r.id} r={r} />
            ))}
          </Tabs.Panel>
        </Tabs>
      )}
    </div>
  );
}

function Group({
  title,
  n,
  desc,
  children,
}: {
  title: string;
  n: number;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-[10px]">
      <div className="flex flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
        <h2 className="text-[15px] font-bold text-black">
          {title} <span className="ml-[2px] text-[13px] font-medium text-disabled">{n}</span>
        </h2>
        {desc && <span className="text-[13px] text-tone-4a5565">{desc}</span>}
      </div>
      <div className="flex flex-col gap-[12px]">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <AdminPanel>
      <p className="py-[32px] text-center text-sm text-disabled">{children}</p>
    </AdminPanel>
  );
}

/** 카드 머리 — 브랜드 사진 · 캠페인명 · 브랜드 · 수량. */
function CollabTitle({ r, size = 36 }: { r: Row; size?: number }) {
  const qty = makeQuantity(r.collab);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-[10px]">
      <BrandThumb brand={{ name: r.collab.brandName, imageUrl: r.collab.brandImageUrl }} size={size} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[16px] font-bold text-black" title={r.collab.title}>
          {r.collab.title}
        </span>
        <span className="truncate text-[13px] text-tone-4a5565">
          {r.collab.brandName} · {qty.text} {qty.basis}
        </span>
      </span>
    </span>
  );
}

const CARD_LINK =
  "group block rounded-[20px] outline-none focus-visible:ring-2 focus-visible:ring-primary-500";

/** 시작할 수 있는 · 만들고 있는 콜라보 — 설치까지 남은 날 | 머리 + 항목마다 단계 막대. */
function MakeCard({ r, today }: { r: Row; today: string }) {
  const doneN = r.makes.filter((m) => m.doneAt).length;
  return (
    <Link href={productionHref(r.id)} className={CARD_LINK}>
      <AdminPanel className="transition-shadow group-hover:shadow-md" contentClassName="gap-0">
        <div className="flex flex-col gap-[14px] sm:flex-row sm:gap-[20px]">
          <InstallDateBlock installDate={r.collab.installDate} today={today} />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-[12px]">
              <CollabTitle r={r} />
              <span className="shrink-0 text-[13px] font-medium text-tone-4a5565">
                {r.makes.length}개 중 <b className="font-bold text-black">{doneN}개</b> 완료
              </span>
            </div>
            <ul className="mt-[12px] flex flex-col divide-y divide-gray-100 border-t border-gray-100">
              {r.makes.map((m) => (
                <MakeRow key={m.label} label={m.label} kind={m.kind} state={makeStateOf(m)} photos={m.photos} />
              ))}
            </ul>
            <span className="mt-[6px] flex items-center justify-end gap-[2px] text-[13px] font-medium text-tone-4a5565 group-hover:text-black">
              제작 과정 보기
              <ChevronRight className="size-[14px]" />
            </span>
          </div>
        </div>
      </AdminPanel>
    </Link>
  );
}

/** 입금을 기다리는 콜라보 — 옅은 한 줄 카드. 무엇을 만들지만 미리 보인다. */
function WaitingCard({ r, today }: { r: Row; today: string }) {
  return (
    <Link href={productionHref(r.id)} className={CARD_LINK}>
      <div className="flex flex-col gap-[10px] rounded-[20px] bg-white/60 px-[20px] py-[16px] transition-colors group-hover:bg-white dark:bg-[var(--surface)]/60 dark:group-hover:bg-[var(--surface)] sm:flex-row sm:items-center sm:gap-[20px] md:px-[24px]">
        <InstallDateBlock installDate={r.collab.installDate} today={today} compact />
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="flex min-w-0 items-baseline gap-[8px]">
            <span className="truncate text-[15px] font-semibold text-black">{r.collab.title}</span>
            <span className="shrink-0 text-[13px] text-tone-4a5565">{r.collab.brandName}</span>
          </span>
          <span className="truncate text-[13px] text-tone-4a5565">
            {r.makes.map((m) => m.label).join(" · ")}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-[4px] text-[13px] font-medium text-tone-4a5565">
          {r.state === "unpaid" ? (
            r.payDue ? (
              <span>
                <DayText d={r.payDue} />까지 입금
              </span>
            ) : (
              "입금 대기"
            )
          ) : (
            "진행 확정 전"
          )}
          <ChevronRight className="size-[14px]" />
        </span>
      </div>
    </Link>
  );
}

/** 끝난 제작 — 한 줄 카드. 끝낸 날 | 머리 · 항목 | 사진 수. */
function DoneCard({ r }: { r: Row }) {
  const doneAt = doneAtOf(r);
  const photos = r.makes.reduce((n, m) => n + m.photos, 0);
  return (
    <Link href={productionHref(r.id)} className={CARD_LINK}>
      <div className="flex flex-col gap-[10px] rounded-[20px] bg-white px-[20px] py-[16px] transition-shadow group-hover:shadow-md dark:bg-[var(--surface)] sm:flex-row sm:items-center sm:gap-[20px] md:px-[24px]">
        {doneAt ? (
          <DateBlock compact big={<DayText d={doneAt.slice(0, 10)} />} small="제작 완료" />
        ) : (
          // 다 만들기 전에 콜라보가 끝난 경우 — 설치 날짜로.
          <DateBlock compact big={<DayText d={r.collab.installDate} />} small="콜라보 끝남" />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="flex min-w-0 items-baseline gap-[8px]">
            <span className="truncate text-[15px] font-semibold text-black">{r.collab.title}</span>
            <span className="shrink-0 text-[13px] text-tone-4a5565">{r.collab.brandName}</span>
          </span>
          <span className="truncate text-[13px] text-tone-4a5565">
            {r.makes.map((m) => m.label).join(" · ")}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-[4px] text-[13px] font-medium text-tone-4a5565">
          {photos > 0 && `사진 ${photos}장`}
          <ChevronRight className="size-[14px]" />
        </span>
      </div>
    </Link>
  );
}
