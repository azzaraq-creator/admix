"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import {
  CommonTable,
  type SearchOption,
  type SearchParams,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import { useAdminCollabResults } from "@/hooks/adminCollab";
import {
  COLLAB_TYPE_LABEL,
  shortDate,
  type AdminCollabResult,
} from "@/lib/adminCollab";
import { kstDate } from "@/lib/advertiserPreview";
import { isOptimizable, mediaSrc } from "@/lib/media";

import { collabHref } from "../../_components/collabStage";
import { PhaseChip } from "../../_components/collabUi";

type Row = AdminCollabResult & { no: string };

const NONE = <span className="text-disabled">-</span>;

const columnList: TableColumn<Row>[] = [
  { name: "no", label: "No", className: "text-disabled" },
  {
    name: "phase",
    label: "단계",
    renderer: (c) => (
      <span className="flex items-center gap-[6px] whitespace-nowrap">
        <PhaseChip phase={c.phase} />
        {/* 매장 모집을 열기 전에 취소해 콜라보가 없는 의뢰. */}
        {c.kind === "request" && (
          <span className="text-xs text-disabled">
            {c.confirmedBefore ? "모집 전" : "의뢰 단계"}
          </span>
        )}
      </span>
    ),
  },
  {
    name: "title",
    label: "콜라보",
    renderer: (c) => (
      <span className="flex items-center gap-[10px] text-left">
        <span className="relative size-[40px] shrink-0 overflow-hidden rounded-[8px] bg-zinc-100">
          {c.brandImageUrl && (
            <Image
              src={mediaSrc(c.brandImageUrl)}
              alt=""
              fill
              sizes="40px"
              unoptimized={!isOptimizable(mediaSrc(c.brandImageUrl))}
              className="object-cover"
            />
          )}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-xs text-disabled">{c.brandName}</span>
          <span className="max-w-[240px] truncate" title={c.title}>
            {c.title}
          </span>
        </span>
      </span>
    ),
  },
  {
    name: "type",
    label: "유형",
    renderer: (c) => (c.type ? (COLLAB_TYPE_LABEL[c.type] ?? c.type) : NONE),
  },
  {
    name: "period",
    label: "콜라보 기간",
    className: "whitespace-nowrap",
    renderer: (c) => `${shortDate(c.startDate)} ~ ${shortDate(c.endDate)}`,
  },
  {
    name: "removal",
    label: "철수",
    className: "whitespace-nowrap",
    renderer: (c) => (c.removalDate ? shortDate(c.removalDate) : NONE),
  },
  {
    name: "stores",
    label: "진행 매장 / 목표",
    renderer: (c) =>
      c.kind === "request" ? (
        NONE
      ) : (
        <span className="whitespace-nowrap">
          <b>{c.confirmedStores}곳</b>
          <span className="text-disabled"> / {c.targetStores}곳</span>
        </span>
      ),
  },
  {
    name: "cancelled",
    label: "취소",
    className: "whitespace-nowrap",
    renderer: (c) =>
      c.cancelledAt ? (
        <span>
          {shortDate(kstDate(c.cancelledAt))}
          <span className="text-disabled">
            {" · "}
            {c.cancelledBy === "admix" ? "관리자" : "광고주"}
          </span>
        </span>
      ) : (
        NONE
      ),
  },
  {
    name: "reportFiles",
    label: "보고서 파일",
    className: "whitespace-nowrap",
    renderer: (c) =>
      c.reportFileCount ? `${c.reportFileCount}개` : NONE,
  },
];

const searchOptionList: SearchOption[] = [
  {
    type: "select",
    name: "phase",
    label: "단계",
    row: 1,
    optionList: [
      { label: "완료", value: "done" },
      { label: "취소", value: "cancelled" },
    ],
  },
  {
    type: "text",
    name: "keyword",
    label: "",
    placeholder: "브랜드 · 콜라보 이름으로 검색",
    row: 1,
  },
];

/**
 * "콜라보 진행" 목록 결과 탭 — 끝난(완료 · 취소) 콜라보와 매장 모집 전에 취소한 의뢰. 끝난 때가 늦은 것부터.
 * 콜라보 줄을 누르면 그 콜라보 상세 결과 탭(보고서 파일 · 결과 보고서 PDF), 의뢰 줄은 의뢰 상세.
 */
export function ResultListView() {
  const router = useRouter();
  const [search, setSearch] = useState<SearchParams>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { data } = useAdminCollabResults({
    page,
    page_size: pageSize,
    // 단계를 안 고르면 완료 · 취소 둘 다.
    phase: search.phase || undefined,
    keyword: search.keyword || undefined,
  });
  const rows = useMemo<Row[]>(
    () =>
      (data?.items ?? []).map((c, i) => ({
        ...c,
        no: String((page - 1) * pageSize + i + 1),
      })),
    [data, page, pageSize],
  );

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CommonTable<Row>
        columnList={columnList}
        data={rows}
        idKey="id"
        searchOptionList={searchOptionList}
        initialSearch={search}
        onSearch={(params) => {
          setSearch(params);
          setPage(1);
        }}
        totalCount={data?.total ?? 0}
        usePageSizeSelect
        pageSize={pageSize}
        manualPagination
        page={page}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        emptyMessage="끝난 콜라보가 없습니다."
        onRowClick={(c) =>
          router.push(
            c.kind === "request"
              ? `/admin/collab/collab-requests/${c.id}`
              : collabHref(c.id, "result"),
          )
        }
      />
    </div>
  );
}
