"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { AdminPanel } from "@/components/admin/AdminPanel";
import {
  CommonTable,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import { LoadingState } from "@/components/common/RouteStates";
import { useAdminCollabProgress, useRecruitBoard } from "@/hooks/adminCollab";
import { shortDate } from "@/lib/adminCollab";
import { kstDate, mdw } from "@/lib/advertiserPreview";
import type { RecruitCollabRow } from "@/lib/collabRecruit";
import { todayKst } from "@/lib/partnersPreview";

import { collabHref } from "../../_components/collabStage";
import { PhaseChip } from "../../_components/collabUi";
import { BrandThumb } from "../../advertisers/_components/CollabAdvertisersListView";

const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const dLabel = (n: number) => (n === 0 ? "오늘" : n > 0 ? `D-${n}` : `D+${-n}`);

/** 신청한 매장 — 아직 고르기 전 · 확정 요청 · 확정(빠진 매장은 뺀다). 콜라보 진행 화면과 같은 기준. */
const appliedOf = (c: RecruitCollabRow) =>
  c.counts.applied + c.counts.requested + c.counts.confirmed;

/** 단계 옆 날짜 — 모집 중은 마감까지, 모집 전은 시작까지, 선정 · 확정 중은 확정 기한까지. */
function dueOf(c: RecruitCollabRow, today: string) {
  if (c.phase === "recruiting")
    return `마감 ${dLabel(dayDiff(today, c.recruitEnd))}`;
  if (c.phase === "scheduled")
    return `시작 ${dLabel(dayDiff(today, c.recruitStart))}`;
  const due = c.confirmDue ? kstDate(c.confirmDue) : c.recruitEnd;
  return `확정 기한 ${dLabel(dayDiff(today, due))}`;
}

/**
 * "콜라보 진행" 목록 매장 모집 탭 — 모집 전 · 모집 중 · 선정 · 확정 중 콜라보의 신청 · 확정 매장 수 + 비공개 콜라보.
 * 모집을 열기 전 확정 의뢰(모집 시작)는 "콜라보 의뢰" 목록 맨 위(ReadyToRecruitPanel).
 */
export function RecruitBoardView() {
  const router = useRouter();
  const { data, isLoading } = useRecruitBoard();
  const today = todayKst();
  const collabs = data?.collabs ?? [];
  // 비공개로 돌린 콜라보 — 모집 현황엔 공개 콜라보만 와서 진행 목록에서 따로 모은다. 있을 때만 보인다.
  const { data: progress } = useAdminCollabProgress();
  const drafts = (progress ?? []).filter((c) => c.phase === "draft");

  const columns: TableColumn<RecruitCollabRow>[] = [
    {
      name: "phase",
      label: "상태",
      renderer: (c) => (
        <span className="flex flex-col items-start gap-[4px] whitespace-nowrap">
          <PhaseChip phase={c.phase} />
          <span className="text-xs text-tone-4a5565">{dueOf(c, today)}</span>
        </span>
      ),
    },
    {
      name: "title",
      label: "브랜드 · 캠페인",
      renderer: (c) => (
        <span className="flex max-w-[300px] items-center gap-[10px]">
          <BrandThumb
            brand={{ name: c.brandName, imageUrl: c.brandImageUrl }}
            size={32}
          />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold text-black" title={c.title}>
              {c.title}
            </span>
            <span className="truncate text-xs text-disabled">
              {c.brandName}
              {c.requestCode && ` · ${c.requestCode}`}
            </span>
          </span>
        </span>
      ),
    },
    {
      name: "recruit",
      label: "모집 기간",
      className: "whitespace-nowrap",
      renderer: (c) =>
        `${shortDate(c.recruitStart)} ~ ${shortDate(c.recruitEnd)}`,
    },
    {
      name: "applied",
      label: "신청",
      className: "whitespace-nowrap",
      renderer: (c) => `${appliedOf(c)}곳`,
    },
    {
      name: "requested",
      label: "확정 요청",
      className: "whitespace-nowrap",
      renderer: (c) => `${c.counts.requested}곳`,
    },
    {
      name: "confirmed",
      label: "확정 / 목표",
      className: "whitespace-nowrap",
      renderer: (c) => (
        <span>
          <span className="font-semibold text-black">
            {c.counts.confirmed}
          </span>
          <span className="text-disabled"> / {c.targetStores}곳</span>
        </span>
      ),
    },
    {
      name: "confirmDue",
      label: "확정 기한",
      className: "whitespace-nowrap",
      renderer: (c) => (c.confirmDue ? mdw(kstDate(c.confirmDue)) : "-"),
    },
    {
      name: "start",
      label: "진행 기간",
      className: "whitespace-nowrap",
      renderer: (c) => `${shortDate(c.startDate)} ~ ${shortDate(c.endDate)}`,
    },
  ];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      {isLoading ? (
        <LoadingState />
      ) : (
        <>
          <AdminPanel
            title="모집 현황"
            desc={collabs.length ? `${collabs.length}건` : undefined}
          >
            {collabs.length ? (
              <>
                <div className="hidden md:block">
                  <CommonTable<RecruitCollabRow>
                    ariaLabel="모집 현황"
                    columnList={columns}
                    data={collabs}
                    idKey="id"
                    pageSize={collabs.length}
                    useSearch={false}
                    framed={false}
                    onRowClick={(c) => router.push(collabHref(c.id))}
                  />
                </div>
                <ul className="flex flex-col md:hidden">
                  {collabs.map((c, i) => (
                    <CollabCard key={c.id} c={c} today={today} first={i === 0} />
                  ))}
                </ul>
              </>
            ) : (
              <p className="py-[24px] text-center text-sm text-disabled">
                모집 중인 콜라보가 없어요.
              </p>
            )}
          </AdminPanel>
          {drafts.length > 0 && (
            <AdminPanel title="비공개" desc={`${drafts.length}건`}>
              <ul className="flex flex-col divide-y divide-gray-100">
                {drafts.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={collabHref(c.id)}
                      className="-mx-[8px] flex items-center gap-[12px] rounded-[12px] px-[8px] py-[12px] no-underline transition-colors hover:bg-gray-50"
                    >
                      <BrandThumb
                        brand={{ name: c.brandName, imageUrl: c.brandImageUrl }}
                        size={32}
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold text-black">
                          {c.title}
                        </span>
                        <span className="truncate text-xs text-disabled">
                          {c.brandName} · 모집 {shortDate(c.recruitStart)} ~{" "}
                          {shortDate(c.recruitEnd)}
                        </span>
                      </span>
                      <ChevronRight className="size-[16px] shrink-0 text-tone-4a5565" />
                    </Link>
                  </li>
                ))}
              </ul>
            </AdminPanel>
          )}
        </>
      )}
    </div>
  );
}

/** 휴대폰 모집 현황 — 표 대신 카드 한 장씩(누르면 콜라보 상세). */
function CollabCard({
  c,
  today,
  first,
}: {
  c: RecruitCollabRow;
  today: string;
  first: boolean;
}) {
  return (
    <li className={first ? "pb-[14px]" : "border-t border-gray-100 py-[14px]"}>
      <Link href={collabHref(c.id)} className="flex flex-col gap-[8px]">
        <span className="flex items-center justify-between gap-[8px]">
          <span className="flex items-center gap-[8px]">
            <PhaseChip phase={c.phase} />
            <span className="text-xs text-tone-4a5565">{dueOf(c, today)}</span>
          </span>
          <ChevronRight className="size-[16px] text-disabled" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-black">
            {c.title}
          </span>
          <span className="truncate text-xs text-disabled">
            {c.brandName} · 모집 {shortDate(c.recruitStart)} ~{" "}
            {shortDate(c.recruitEnd)}
          </span>
        </span>
        <span className="text-sm text-tone-4a5565">
          신청 {appliedOf(c)} · 확정 요청 {c.counts.requested} · 확정{" "}
          <span className="font-semibold text-black">{c.counts.confirmed}</span>{" "}
          / {c.targetStores}곳
        </span>
      </Link>
    </li>
  );
}
