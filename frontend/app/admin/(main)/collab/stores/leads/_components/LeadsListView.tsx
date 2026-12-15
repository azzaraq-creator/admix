"use client";

import { Button, Chip, Input, ListBox, Select, Table } from "@heroui/react";
import { Plus, Search, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { HeroSelect } from "@/app/admin/(main)/media/_components/heroFields";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { ErrorState, LoadingState } from "@/components/common/RouteStates";
import { useCollabLeadMeta, useCollabLeads } from "@/hooks/adminCollab";
import { dotDate } from "@/lib/adminCollab";
import {
  isLeadClosed,
  LEAD_LOT_ADDRESS_KEY,
  LEAD_SORT_OPTIONS,
  lotAddressOf,
  type CollabLead,
  type LeadFacetKey,
} from "@/lib/collabLeads";
import { cn } from "@/lib/utils";

import { CollabPageHead, PageNav } from "../../../_components/collabUi";
import {
  LEADS_HREF,
  STORES_HREF,
  StoresTabs,
} from "../../_components/StoresTabs";
import { baseCell, columnsOf, customCell, labelOf } from "./leadCells";

type Row = CollabLead & { no: number };

/** 폐업한 줄 — 글자만 흐리게(칸 안에서 색을 따로 준 글자는 그대로). */
const CLOSED_ROW = "[&>td]:text-disabled";

const ClosedChip = () => (
  <Chip size="sm" variant="soft" color="danger">
    폐업
  </Chip>
);

/** 표 칸 하나 — 칸 설정(원본 sales_settings)의 기본 칸 · 추가 항목에서 만든다. */
interface LeadTableColumn {
  id: string;
  label: string;
  isRowHeader?: boolean;
  render: (lead: Row) => ReactNode;
}

/** 목록 조건 — 칸 설정의 이름표를 쓰고, 고를 값은 지금 들어 있는 값(많은 순). */
const FILTER_KEYS: LeadFacetKey[] = [
  "status",
  "potential",
  "grade",
  "region",
  "type",
  "owner",
];
type Filters = Partial<Record<LeadFacetKey, string>>;

const PAGE_SIZE_OPTIONS = [20, 50, 100, 200];
const DEFAULT_SORT = LEAD_SORT_OPTIONS[0].value;

/**
 * 매장 관리 → 영업 기록 — 매장 영업 기록(원본 영업 앱에서 가져옴, 071). HeroUI Table · Pagination.
 * 칸은 칸 설정의 순서 · 이름표 · 보이기 그대로: 기본 칸 다음에 추가 항목(권역명 · 인스타그램 …).
 * PC 는 가로로 긴 표(옆으로 밀어 봄, 머리줄은 위에 붙어 있음), 휴대폰은 카드.
 */
export function LeadsListView() {
  const router = useRouter();
  const { data: meta, isError: metaError } = useCollabLeadMeta();
  const [filters, setFilters] = useState<Filters>({});
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { data, isFetching, isError } = useCollabLeads({
    page,
    page_size: pageSize,
    keyword: keyword || undefined,
    ...filters,
    sort: sort === DEFAULT_SORT ? undefined : sort,
  });

  const columns = useMemo<LeadTableColumn[]>(() => {
    const base = columnsOf(meta).filter((c) => c.visible);
    const custom = (meta?.customFields ?? []).filter((f) => f.visible);
    const hasName = base.some((c) => c.key === "name");
    return [
      {
        id: "no",
        label: "No",
        isRowHeader: !hasName,
        render: (lead) => <span className="text-disabled">{lead.no}</span>,
      },
      {
        // 매장 ID — 매장이 있으면(매장 등록 · 회원 연결로 생김) 누르면 그 매장으로(버튼이 누르기를 잡아 줄 상세로 안 감).
        // 협업 확정 전이면 옆에 "확정 전", 회원 없이 협업 확정했으면(130) "회원 연결 전".
        id: "store",
        label: "매장 ID",
        render: (lead) =>
          lead.storeId ? (
            <span className="inline-flex items-center gap-[6px]">
              <Button
                size="sm"
                variant="tertiary"
                aria-label={`매장 ${lead.storeCode} 보기`}
                onPress={() => router.push(`${STORES_HREF}/${lead.storeId}`)}
              >
                <Store className="size-[14px]" />
                {lead.storeCode || "매장"}
              </Button>
              {!lead.storeLinked ? (
                <span className="text-xs text-disabled">확정 전</span>
              ) : (
                !lead.storeMembers && (
                  <span className="text-xs text-disabled">회원 연결 전</span>
                )
              )}
            </span>
          ) : (
            <span className="text-disabled">-</span>
          ),
      },
      ...base.map((c): LeadTableColumn => ({
        id: `base:${c.key}`,
        label: c.label,
        isRowHeader: c.key === "name",
        render: (lead) =>
          // 폐업 — 진행 상태 칸은 표 오른쪽 끝이라 업체명 옆에도 칩을 붙인다.
          c.key === "name" && isLeadClosed(lead) ? (
            <span className="inline-flex items-center gap-[6px]">
              {baseCell(lead, c.key)}
              <ClosedChip />
            </span>
          ) : c.key === "status" && lead.status ? (
            <Chip
              size="sm"
              variant="soft"
              color={isLeadClosed(lead) ? "danger" : "accent"}
            >
              {lead.status}
            </Chip>
          ) : (
            baseCell(lead, c.key)
          ),
      })),
      ...custom.map((f): LeadTableColumn => ({
        id: `custom:${f.key}`,
        label: f.label,
        // 지번주소는 기본 + 상세를 한 줄로(상세는 같은 추가 항목 안 따로 둔 키).
        render: (lead) =>
          customCell(
            f,
            f.key === LEAD_LOT_ADDRESS_KEY
              ? lotAddressOf(lead.custom)
              : lead.custom[f.key],
          ),
      })),
    ];
  }, [meta, router]);

  const rows = useMemo<Row[]>(
    () =>
      (data?.items ?? []).map((lead, i) => ({
        ...lead,
        no: (page - 1) * pageSize + i + 1,
      })),
    [data, page, pageSize],
  );

  const total = data?.total ?? 0;
  const filtered = FILTER_KEYS.some((key) => !!filters[key]);
  const searching = filtered || !!keyword;

  const submitKeyword = () => {
    setKeyword(keywordInput.trim());
    setPage(1);
  };
  const resetAll = () => {
    setFilters({});
    setKeywordInput("");
    setKeyword("");
    setPage(1);
  };
  const setFilter = (key: LeadFacetKey, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value || undefined }));
    setPage(1);
  };

  const ready = !!meta && !!data;

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      {/* 두 탭 모두 "매장 등록" 하나 — 회원 없이 등록하면 영업 기록에, 연결 회원이 있으면 협업 확정 매장에 남는다. */}
      <CollabPageHead title="매장 관리">
        <Button
          variant="primary"
          size="sm"
          onPress={() => router.push(`${STORES_HREF}/new`)}
        >
          <Plus className="size-[16px]" />
          매장 등록
        </Button>
      </CollabPageHead>
      <StoresTabs current="leads" />

      {metaError || isError ? (
        <ErrorState
          title="영업 기록을 불러오지 못했어요"
          message="잠시 후 다시 시도해 주세요."
          homeHref={LEADS_HREF}
        />
      ) : !ready ? (
        <LoadingState />
      ) : (
        <>
          {/* PC: 조건 · 표 · 쪽 넘기기 */}
          <div className="hidden flex-col gap-[20px] md:flex md:gap-[24px]">
            <AdminPanel contentClassName="gap-[12px]">
              <div className="grid grid-cols-3 gap-[12px] xl:grid-cols-6">
                {FILTER_KEYS.map((key) => (
                  <div key={key} className="flex min-w-0 flex-col gap-[6px]">
                    <span className="text-xs font-semibold text-tone-4a5565">
                      {labelOf(meta, key)}
                    </span>
                    <HeroSelect
                      ariaLabel={labelOf(meta, key)}
                      value={filters[key] ?? ""}
                      onChange={(v) => setFilter(key, v)}
                      options={meta.facets[key].map((v) => ({
                        value: v,
                        label: v,
                      }))}
                      placeholder="전체"
                      emptyLabel="전체"
                    />
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-[8px]">
                <Input
                  aria-label="영업 기록 검색"
                  variant="secondary"
                  className="min-w-0 flex-1"
                  placeholder="업체명 · 주소 · 매장 담당자 · 연락처 · 메모 · 추가 항목(권역 · 인스타그램 …)으로 검색"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing)
                      submitKeyword();
                  }}
                />
                <Button variant="primary" onPress={submitKeyword}>
                  <Search className="size-[16px]" />
                  검색
                </Button>
                {(searching || keywordInput) && (
                  <Button variant="tertiary" onPress={resetAll}>
                    초기화
                  </Button>
                )}
              </div>
            </AdminPanel>
            <AdminPanel contentClassName="gap-[16px]">
              <div className="flex flex-wrap items-center justify-between gap-[12px]">
                <p className="text-sm font-medium text-tone-4a5565">
                  {searching ? "조건에 맞는 " : "모두 "}
                  <span className="font-bold text-black">
                    {total.toLocaleString()}
                  </span>
                  곳
                  {searching && (
                    <span className="ml-[6px] text-disabled">
                      / 전체 {meta.total.toLocaleString()}곳
                    </span>
                  )}
                </p>
                <div className="flex items-center gap-[8px]">
                  <div className="w-[140px]">
                    <HeroSelect
                      ariaLabel="정렬"
                      value={sort}
                      onChange={(v) => {
                        setSort(v || DEFAULT_SORT);
                        setPage(1);
                      }}
                      options={LEAD_SORT_OPTIONS}
                      allowEmpty={false}
                    />
                  </div>
                  <Select
                    aria-label="한 쪽에 보일 개수"
                    className="w-[140px]"
                    variant="secondary"
                    selectedKey={String(pageSize)}
                    onSelectionChange={(key) => {
                      if (key == null) return;
                      setPageSize(Number(key));
                      setPage(1);
                    }}
                  >
                    <Select.Trigger>
                      <Select.Value />
                      <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        {PAGE_SIZE_OPTIONS.map((n) => (
                          <ListBox.Item
                            key={n}
                            id={String(n)}
                            textValue={`${n}개씩 보기`}
                          >
                            {n}개씩 보기
                            <ListBox.ItemIndicator />
                          </ListBox.Item>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                </div>
              </div>

              <Table
                className={cn("transition-opacity", isFetching && "opacity-60")}
              >
                {/* 칸이 많아 옆으로 밀어 보고, 길면 표 안에서 위아래로 — 가로 막대가 늘 화면 안에 있다. */}
                <Table.ScrollContainer className="max-h-[calc(100dvh-240px)] overflow-y-auto">
                  <Table.Content
                    aria-label="영업 기록 목록"
                    className="min-w-max"
                    onRowAction={(key) =>
                      router.push(`${LEADS_HREF}/${String(key)}`)
                    }
                  >
                    <Table.Header
                      columns={columns}
                      className="sticky top-0 z-10"
                    >
                      {(col) => (
                        <Table.Column
                          id={col.id}
                          isRowHeader={col.isRowHeader}
                          className="whitespace-nowrap"
                        >
                          {col.label}
                        </Table.Column>
                      )}
                    </Table.Header>
                    <Table.Body
                      items={rows}
                      dependencies={[columns]}
                      renderEmptyState={() => (
                        <p className="py-[48px] text-center text-sm font-medium text-disabled">
                          {searching
                            ? "조건에 맞는 영업 기록이 없어요."
                            : "영업 기록이 없어요."}
                        </p>
                      )}
                    >
                      {(lead) => (
                        <Table.Row
                          id={lead.id}
                          columns={columns}
                          // 폐업 — 줄 글자를 흐리게(진행 상태 칩만 빨강).
                          className={cn(
                            "cursor-pointer",
                            isLeadClosed(lead) && CLOSED_ROW,
                          )}
                        >
                          {(col) => (
                            <Table.Cell className="whitespace-nowrap">
                              {col.render(lead)}
                            </Table.Cell>
                          )}
                        </Table.Row>
                      )}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>

              <PageNav
                page={page}
                pageSize={pageSize}
                total={total}
                onChange={setPage}
                className="self-center"
              />
            </AdminPanel>
          </div>

          {/* 휴대폰: 검색 한 칸 + 카드 + 쪽 넘기기 */}
          <div className="flex flex-col gap-[12px] md:hidden">
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                submitKeyword();
              }}
            >
              <Input
                type="search"
                variant="primary"
                fullWidth
                aria-label="영업 기록 검색"
                placeholder="업체명 · 주소 · 연락처"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                className="h-[48px] pr-[44px] text-base"
              />
              <Button
                type="submit"
                isIconOnly
                variant="ghost"
                aria-label="검색"
                className="absolute right-[4px] top-1/2 size-[40px] -translate-y-1/2 text-tone-4a5565"
              >
                <Search className="size-[20px]" />
              </Button>
            </form>
            {filtered && (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  setFilters({});
                  setPage(1);
                }}
                className="h-auto self-start p-0 text-xs font-medium text-primary-800 underline data-[hovered=true]:bg-transparent"
              >
                조건 풀고 전체 보기
              </Button>
            )}
            <p className="text-xs text-disabled">
              {isFetching ? "불러오는 중…" : `${total.toLocaleString()}곳`}
            </p>
            <ul className="flex flex-col gap-[10px]">
              {rows.length === 0 && (
                <li className="rounded-[16px] bg-surface py-[40px] text-center shadow-surface text-sm text-disabled">
                  영업 기록이 없어요.
                </li>
              )}
              {rows.map((lead) => (
                <li
                  key={lead.id}
                  className="flex flex-col overflow-hidden rounded-[16px] bg-surface shadow-surface"
                >
                  <Link
                    href={`${LEADS_HREF}/${lead.id}`}
                    className="flex flex-col gap-[8px] p-[16px] active:bg-tone-f5f6f8"
                  >
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="min-w-0 truncate text-base font-semibold text-black">
                        {lead.name}
                      </span>
                      {lead.status && (
                        <Chip
                          size="sm"
                          variant="soft"
                          color={isLeadClosed(lead) ? "danger" : "accent"}
                        >
                          {lead.status}
                        </Chip>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-sm text-tone-4a5565">
                      {[
                        lead.region,
                        lead.type,
                        lead.grade && `${lead.grade}등급`,
                      ]
                        .filter(Boolean)
                        .map((v) => (
                          <span key={String(v)}>{v}</span>
                        ))}
                      {lead.potential && (
                        <span className="text-disabled">
                          가능성 {lead.potential}
                        </span>
                      )}
                    </div>
                    {(lead.contactPhone || lead.date) && (
                      <div className="flex flex-wrap gap-x-[8px] text-xs text-disabled">
                        {lead.contactPhone && <span>{lead.contactPhone}</span>}
                        {lead.date && <span>방문 {dotDate(lead.date)}</span>}
                      </div>
                    )}
                  </Link>
                  {lead.storeId && (
                    <div className="border-t border-gray-100 px-[16px] py-[10px]">
                      <Button
                        size="sm"
                        variant="tertiary"
                        fullWidth
                        onPress={() =>
                          router.push(`${STORES_HREF}/${lead.storeId}`)
                        }
                      >
                        <Store className="size-[14px]" />
                        {lead.storeLinked ? "협업 확정 매장 보기" : "매장 보기"}
                        {lead.storeCode && ` · ${lead.storeCode}`}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <PageNav
              page={page}
              pageSize={pageSize}
              total={total}
              onChange={setPage}
              className="self-center"
            />
          </div>
        </>
      )}
    </div>
  );
}
