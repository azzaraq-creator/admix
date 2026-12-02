"use client";

import { Chip, Tabs } from "@heroui/react";
import Link from "next/link";
import { useState } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { useAdminStoreCollabs } from "@/hooks/adminPartners";
import { dotDateTime, shortDate } from "@/lib/adminCollab";
import type { AdminStoreCollabs } from "@/lib/partners";

type Item = AdminStoreCollabs["items"][number];

/**
 * 응답 · 참여 · 미참여 · 무응답 — 모집 중이라 아직 답 안 한 콜라보는 보이지 않는다.
 * 응답 = 참여 · 미참여로 답한 콜라보 전부. 신청했지만 안 됐거나 확정 뒤 콜라보가 취소돼도 응답에 남는다.
 * 참여 = 확정까지 됐고 콜라보가 취소되지 않은 것만.
 */
type View = "answered" | "joined" | "passed" | "silent";

const VIEWS: { key: View; label: string; empty: string }[] = [
  { key: "answered", label: "응답", empty: "응답한 콜라보가 없어요." },
  { key: "joined", label: "참여", empty: "확정까지 된 콜라보가 없어요." },
  { key: "passed", label: "미참여", empty: "미참여로 답한 콜라보가 없어요." },
  { key: "silent", label: "무응답", empty: "무응답으로 끝난 콜라보가 없어요." },
];

function inView(it: Item, view: View): boolean {
  switch (view) {
    case "answered":
      return it.response === "joined" || it.response === "passed";
    case "joined":
      return (
        it.response === "joined" &&
        it.status === "confirmed" &&
        it.phase !== "cancelled"
      );
    default:
      return it.response === view;
  }
}

/** 참여한 콜라보가 어떻게 됐는지 — 참여 줄 상태 · 콜라보 단계로. */
function outcomeOf(it: Item): {
  label: string;
  color: "default" | "accent" | "success" | "warning" | "danger";
} {
  if (it.phase === "cancelled")
    return { label: "콜라보 취소", color: "danger" };
  switch (it.status) {
    case "requested":
      return { label: "확정 요청", color: "warning" };
    case "confirmed":
      if (it.phase === "done") return { label: "진행 완료", color: "success" };
      if (it.phase === "running") return { label: "진행 중", color: "success" };
      return { label: "확정", color: "success" };
    case "declined":
      return { label: "확정 전 빠짐", color: "default" };
    case "cancelled":
      return { label: "취소", color: "danger" };
    default:
      return { label: "신청함", color: "accent" };
  }
}

/**
 * 매장 상세 "콜라보 참여"(2026-11-12 사용자) — 새 콜라보마다 물은 참여 / 미참여, 모집이 끝날 때까지 답이 없으면 무응답.
 * 위에 수, 아래 탭마다 콜라보 기록(참여는 그 뒤 어떻게 됐는지까지). 끝난 콜라보는 결과 보고서로, 나머지는 콜라보 상세로 간다.
 */
export function StoreCollabResponses({ storeId }: { storeId: string }) {
  const { data, isLoading } = useAdminStoreCollabs(storeId);
  const [tab, setTab] = useState<View>("answered");
  const all = data?.items ?? [];
  const count = (v: View) => all.filter((it) => inView(it, v)).length;
  const items = all.filter((it) => inView(it, tab));

  return (
    <AdminPanel title="콜라보 참여">
      {isLoading || !data ? (
        <p className="text-sm text-disabled">불러오는 중…</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-[8px] md:max-w-[640px]">
            {VIEWS.map((v) => (
              <div
                key={v.key}
                className="flex flex-col gap-[2px] rounded-[12px] bg-gray-50 px-[14px] py-[10px]"
              >
                <span className="text-xs text-disabled">{v.label}</span>
                <span className="text-xl font-bold text-black">
                  {count(v.key)}
                </span>
              </div>
            ))}
          </div>

          <Tabs
            selectedKey={tab}
            onSelectionChange={(key) => setTab(key as View)}
          >
            <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto">
              <Tabs.List aria-label="응답">
                {VIEWS.map((v) => (
                  <Tabs.Tab
                    key={v.key}
                    id={v.key}
                    className="gap-[4px] px-[12px] whitespace-nowrap"
                  >
                    {v.label}
                    <span className="text-disabled">{count(v.key)}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>

          {items.length ? (
            <ul className="flex flex-col">
              {items.map((it, i) => (
                <li
                  key={it.collabId}
                  className={i ? "border-t border-gray-100" : undefined}
                >
                  <Row it={it} passChip={tab === "answered"} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-[12px] text-sm text-disabled">
              {VIEWS.find((v) => v.key === tab)?.empty}
            </p>
          )}
        </>
      )}
    </AdminPanel>
  );
}

/** passChip — 응답 탭에선 미참여 줄에도 칩을 붙여 참여 줄과 나눠 본다. */
function Row({ it, passChip }: { it: Item; passChip: boolean }) {
  const ended = it.phase === "done" || it.phase === "cancelled";
  const outcome =
    it.response === "joined"
      ? outcomeOf(it)
      : it.response === "passed" && passChip
        ? { label: "미참여", color: "default" as const }
        : null;
  return (
    <Link
      href={
        ended
          ? `/admin/collab/results/${it.collabId}`
          : `/admin/collab/collabs/${it.collabId}`
      }
      className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[4px] py-[12px] no-underline"
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-xs text-disabled">{it.brandName}</span>
        <span className="truncate text-sm font-semibold text-black hover:underline">
          {it.title}
        </span>
        <span className="text-xs text-disabled">
          콜라보 {shortDate(it.startDate)} ~ {shortDate(it.endDate)} · 모집 마감{" "}
          {shortDate(it.recruitEnd)}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-[4px] text-xs text-disabled">
        {outcome && (
          <Chip size="sm" variant="soft" color={outcome.color}>
            {outcome.label}
          </Chip>
        )}
        {it.response === "joined" && (
          <span>
            {it.confirmNo
              ? `확정서 ${it.confirmNo}`
              : `신청 ${dotDateTime(it.appliedAt)}`}
          </span>
        )}
        {it.response === "passed" && (
          <span>미참여 답 {dotDateTime(it.answeredAt)}</span>
        )}
        {it.response === "silent" && (
          <span>{shortDate(it.recruitEnd)} 모집 마감까지 답 없음</span>
        )}
      </span>
    </Link>
  );
}
