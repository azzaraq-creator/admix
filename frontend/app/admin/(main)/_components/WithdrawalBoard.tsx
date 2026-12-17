"use client";

import { Tabs } from "@heroui/react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import {
  CommonTable,
  type SearchOption,
  type SearchParams,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import { dotDate } from "@/lib/adminCollab";
import { kstDate } from "@/lib/advertiserPreview";
import {
  MEMBER_CATEGORY_LABEL,
  type MemberCategory,
} from "@/lib/memberCategory";
import type {
  WithdrawalItem,
  WithdrawalPage,
  WithdrawalParams,
  WithdrawalRecords,
  WithdrawalState,
} from "@/lib/withdrawal";

import { CollabPageHead } from "../collab/_components/collabUi";
import { WithdrawalRecordsModal } from "./WithdrawalRecordsModal";

type Row = WithdrawalItem & { no: string };

const NONE = <span className="text-disabled">-</span>;

const TABS: { id: WithdrawalState; label: string }[] = [
  { id: "pending", label: "탈퇴 중" },
  { id: "done", label: "탈퇴 확정" },
];

const categoryLabel = (r: WithdrawalItem) =>
  MEMBER_CATEGORY_LABEL[r.memberCategory as MemberCategory] ??
  r.memberCategory ??
  "-";

/** 오늘부터 남은 날(한국 날짜) — 지우는 날이 오늘이면 0. */
function daysLeft(iso: string) {
  const kst = (t: number) => Math.floor((t + 9 * 3_600_000) / 86_400_000);
  return kst(Date.parse(iso)) - kst(Date.now());
}

/** 서버 시각(UTC) → 한국 날짜 2026.12.14 */
const kstDot = (iso: string) => dotDate(kstDate(iso));
const day = (iso: string | null) => (iso ? kstDot(iso) : NONE);

/** 확정 예정일 — 날짜 · D-n(오늘이면 "오늘") */
const dueText = (iso: string) => (
  <span>
    {kstDot(iso)}
    <span className="text-disabled">
      {" · "}
      {daysLeft(iso) > 0 ? `D-${daysLeft(iso)}` : "오늘"}
    </span>
  </span>
);

/**
 * 탈퇴 회원 — admix(모든 회원 유형) · 콜라보(제휴사만) 관리자가 같이 쓴다. 줄을 누르면 문의 기록 · 접속 로그 창.
 * 탈퇴 중: 탈퇴를 신청하고 30일 유예 중인 회원(계정이 그대로라 정보도 그대로). 확정이 가까운 순.
 * 탈퇴 확정: 30일이 지나 계정을 지운 회원 — 이름 · 연락처는 가려서 10년 남긴다. 최근 순.
 */
export function WithdrawalBoard({
  categoryOptions,
  useWithdrawals,
  useRecords,
  hrefOf,
}: {
  /** 회원 유형 조건 — 없으면 한 유형만 보는 화면(콜라보 제휴사)이라 뺀다. */
  categoryOptions?: { value: string; label: string }[];
  useWithdrawals: (params: WithdrawalParams) => UseQueryResult<WithdrawalPage>;
  useRecords: (userId: string | null) => UseQueryResult<WithdrawalRecords>;
  /** 탈퇴 중 회원의 상세 주소 */
  hrefOf: (item: WithdrawalItem) => string;
}) {
  const [state, setState] = useState<WithdrawalState>("pending");
  const [opened, setOpened] = useState<WithdrawalItem | null>(null);
  const [search, setSearch] = useState<SearchParams>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { data } = useWithdrawals({
    state,
    page,
    page_size: pageSize,
    category: search.category || undefined,
    keyword: search.keyword || undefined,
  });
  const counts = data?.counts;
  const rows = useMemo<Row[]>(
    () =>
      (data?.items ?? []).map((item, i) => ({
        ...item,
        no: String((page - 1) * pageSize + i + 1),
      })),
    [data, page, pageSize],
  );

  const searchOptionList: SearchOption[] = [
    ...(categoryOptions
      ? [
          {
            type: "select" as const,
            name: "category",
            label: "회원 유형",
            row: 1,
            optionList: categoryOptions,
          },
        ]
      : []),
    {
      type: "text",
      name: "keyword",
      label: "",
      placeholder:
        state === "pending"
          ? "이름 · 회사 · 전화번호로 검색"
          : "회사 · 탈퇴 사유로 검색",
      row: 1,
    },
  ];

  const columnList: TableColumn<Row>[] = [
    { name: "no", label: "No", className: "text-disabled" },
    {
      name: "category",
      label: "회원 유형",
      className: "whitespace-nowrap",
      renderer: categoryLabel,
    },
    {
      name: "name",
      label: "회원명",
      className: "whitespace-nowrap",
      renderer: (r) => (
        <span className="font-semibold text-black">{r.name || "-"}</span>
      ),
    },
    {
      name: "phone",
      label: "전화번호",
      className: "whitespace-nowrap",
      renderer: (r) => r.phone || NONE,
    },
    {
      name: "company",
      label: "회사 · 상호",
      renderer: (r) => r.companyName || NONE,
    },
    {
      name: "requested",
      label: "탈퇴 신청일",
      className: "whitespace-nowrap",
      renderer: (r) => day(r.requestedAt),
    },
    state === "pending"
      ? {
          name: "due",
          label: "확정 예정일",
          className: "whitespace-nowrap",
          renderer: (r) => (r.dueAt ? dueText(r.dueAt) : NONE),
        }
      : {
          name: "completed",
          label: "확정일",
          className: "whitespace-nowrap",
          renderer: (r) => day(r.completedAt),
        },
    {
      name: "reason",
      label: "탈퇴 사유",
      renderer: (r) =>
        r.reason ? (
          <span
            className="block max-w-[260px] truncate text-left"
            title={r.reason}
          >
            {r.reason}
          </span>
        ) : (
          NONE
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead
        title="탈퇴 회원"
        desc="탈퇴를 신청하면 30일 뒤에 확정되어 계정이 지워집니다. 그 전에 회원이 로그인하면 복구됩니다. 확정 뒤엔 이름 · 연락처를 가려 10년 동안 남깁니다."
      />
      <Tabs
        selectedKey={state}
        onSelectionChange={(key) => {
          setState(String(key) as WithdrawalState);
          setPage(1);
        }}
      >
        <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px]">
          <Tabs.List aria-label="탈퇴 상태">
            {TABS.map((t) => (
              <Tabs.Tab
                key={t.id}
                id={t.id}
                className="gap-[4px] whitespace-nowrap rounded-[13px]"
              >
                {t.label}
                {!!counts?.[t.id] && (
                  <span className="text-xs font-medium text-disabled">
                    {counts[t.id]}
                  </span>
                )}
                <Tabs.Indicator className="rounded-[13px]" />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
      <CommonTable<Row>
        key={state}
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
        emptyMessage={
          state === "pending"
            ? "탈퇴를 신청한 회원이 없습니다."
            : "탈퇴가 확정된 회원이 없습니다."
        }
        onRowClick={setOpened}
      />
      <WithdrawalRecordsModal
        item={opened}
        categoryLabel={opened ? categoryLabel(opened) : ""}
        dateText={{
          requested: day(opened?.requestedAt ?? null),
          confirmed:
            state === "pending"
              ? opened?.dueAt
                ? dueText(opened.dueAt)
                : NONE
              : day(opened?.completedAt ?? null),
          confirmedLabel: state === "pending" ? "확정 예정일" : "확정일",
        }}
        useRecords={useRecords}
        detailHref={
          opened && state === "pending" ? hrefOf(opened) : undefined
        }
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
