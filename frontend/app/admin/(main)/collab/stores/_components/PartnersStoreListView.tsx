"use client";

import {
  Button,
  Chip,
  Link,
  ListBox,
  SearchField,
  Select,
  Table,
  Tag,
  TagGroup,
} from "@heroui/react";
import { Download, Plus, RotateCcw } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { ErrorState, LoadingState } from "@/components/common/RouteStates";
import { useStoreTypes } from "@/hooks/adminCollab";
import {
  adminPartnersApi,
  useAdminPartnersStores,
} from "@/hooks/adminPartners";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import {
  COLLAB_GRADES,
  wonLabel,
  type AdminPartnersStore,
} from "@/lib/partners";
import { isOptimizable, mediaSrc } from "@/lib/media";
import { todayKst } from "@/lib/partnersPreview";
import { saveBlob } from "@/lib/saveBlob";
import { cn } from "@/lib/utils";

import { CollabPageHead, PageNav } from "../../_components/collabUi";
import { STORES_HREF, StoresTabs } from "./StoresTabs";

/** 제휴사 회원 상세 — 연결 회원을 누르면 새 탭으로. */
const MEMBERS_HREF = "/admin/collab/members";

/** 표 한 줄 — 순번(no)만 덧붙인다. */
type Row = AdminPartnersStore & { no: number };

const STATUS_LABEL: Record<AdminPartnersStore["status"], string> = {
  active: "공개",
  hidden: "비공개",
};

/**
 * 공개/비공개 칩 — 비공개 매장은 매체 찾기·광고주 매장 찾기에 보이지 않는다.
 * 연결 회원 칸 칩(보라 · 회색)과 다르게 공개는 연한 초록, 비공개는 연한 빨강(12-01 사용자).
 */
export function PartnersStatusBadge({
  status,
}: {
  status: AdminPartnersStore["status"];
}) {
  return (
    <Chip
      size="sm"
      variant="soft"
      color={status === "active" ? "success" : "danger"}
      className="whitespace-nowrap"
    >
      {STATUS_LABEL[status]}
    </Chip>
  );
}

const muted = (text: string) => <span className="text-disabled">{text}</span>;

/** 표 칸 하나. */
interface StoreTableColumn {
  id: string;
  label: string;
  isRowHeader?: boolean;
  render: (store: Row) => ReactNode;
}

/**
 * 칸 순서 — No · 매장 ID · 등급 · 대표 사진 · 매장명 · 유형 · 주소 · 콜라보 금액 · 연결 회원 · 콜라보 응답 · 공개 상태 ·
 * 생성 · 업데이트 일시(2026-11-12 사용자, 공개 상태는 12-01 "콜라보 응답 다음 컬럼으로 공개, 비공개 여부도 보여줘").
 * 매체 찾기 ID는 목록에서 뺐다(매장 상세에서 본다). 매장명 옆 흐린 "비공개"는 공개 상태 칸이 생겨 뺐다.
 */
const COLUMNS: StoreTableColumn[] = [
  {
    id: "no",
    label: "No",
    render: (s) => <span className="text-disabled">{s.no}</span>,
  },
  {
    id: "storeCode",
    label: "매장 ID",
    render: (s) => <span className="font-semibold">{s.storeCode ?? "-"}</span>,
  },
  {
    id: "collabGrade",
    label: "등급",
    render: (s) =>
      s.collabGrade ? (
        <span className="font-semibold">{s.collabGrade}</span>
      ) : (
        muted("미정")
      ),
  },
  {
    id: "image",
    label: "대표 사진",
    render: (s) => {
      const first = s.imageUrls[0];
      if (!first) return muted("-");
      const src = mediaSrc(first);
      return (
        <span className="relative block size-[48px] overflow-hidden rounded-[8px] bg-zinc-100">
          <Image
            src={src}
            alt=""
            fill
            sizes="48px"
            unoptimized={!isOptimizable(src)}
            className="object-cover"
          />
        </span>
      );
    },
  },
  {
    id: "name",
    label: "매장명",
    isRowHeader: true,
    render: (s) => (
      <span className="font-medium text-black">{s.name}</span>
    ),
  },
  {
    id: "storeType",
    label: "유형",
    render: (s) => s.storeType ?? muted("미지정"),
  },
  {
    id: "address",
    label: "주소",
    render: (s) => (
      <span className="block max-w-[320px] truncate" title={s.address}>
        {s.address}
      </span>
    ),
  },
  {
    id: "collabFee",
    label: "콜라보 금액",
    render: (s) => (s.collabFee ? wonLabel(s.collabFee) : muted("미정")),
  },
  {
    id: "owner",
    label: "연결 회원",
    // 연결 회원이 여럿이면(094) 먼저 연결한 회원과 "외 N명". 사업자 상태 칩은 뺐고, 회원을 누르면 새 탭에 회원 정보
    // (12-01 사용자 "미등록, 검토 완료 이런 건 빼고 … 누르면 새탭으로 회원 정보"). 밑줄은 늘(같은 날 "기본으로 밑줄을 그어줘").
    // HeroUI Link — 눌러도 표 줄 열기(onRowAction)로 번지지 않는다(영업 기록 표 링크와 같다).
    render: (s) =>
      s.members.length ? (
        <span className="whitespace-nowrap">
          <Link
            href={`${MEMBERS_HREF}/${s.members[0].userId}`}
            target="_blank"
            rel="noreferrer"
            // HeroUI .link 는 inline-flex 라 글자 덩어리마다 밑줄이 끊긴다 — inline 으로 한 줄 밑줄.
            className="inline text-sm text-inherit underline underline-offset-2"
          >
            <span className="font-semibold">
              {s.members[0].partnerCode ?? "-"}&nbsp;
            </span>
            {s.members[0].name || s.members[0].loginId}
          </Link>
          {s.members.length > 1 && (
            <span className="text-disabled"> 외 {s.members.length - 1}명</span>
          )}
        </span>
      ) : (
        muted("연결 전")
      ),
  },
  // 새 콜라보마다 물은 참여 / 미참여, 모집이 끝날 때까지 답이 없으면 무응답(11-12 사용자). 매장 상세에 기록.
  // 상세와 같은 기준: 참여는 확정까지 된 것(확정 뒤 콜라보가 취소돼도 센다).
  {
    id: "collabResponses",
    label: "콜라보 응답",
    render: (s) => {
      const r = s.collabResponses;
      if (!s.members.length || !r) return muted("-");
      return (
        <span className="whitespace-nowrap">
          참여 <b>{r.participated}</b> · 미참여 {r.passed} · 무응답 {r.silent}
        </span>
      );
    },
  },
  {
    id: "status",
    label: "공개 상태",
    render: (s) => <PartnersStatusBadge status={s.status} />,
  },
  // 맨 끝에 생성 · 업데이트 일시(2026-11-12 사용자).
  {
    id: "createdAt",
    label: "생성일시",
    render: (s) => dotDateTime(s.createdAt),
  },
  {
    id: "updatedAt",
    label: "업데이트일시",
    render: (s) => dotDateTime(s.updatedAt),
  },
];

/** 고르기 칩의 "전체" — 값은 비움(서버에 안 보냄), 칩 id 는 빈 문자열을 못 써서 따로. */
const ALL = "";
const ALL_KEY = "__all__";
const GRADE_OPTIONS = [
  ...COLLAB_GRADES.map((g) => ({ value: g, label: g })),
  { value: "none", label: "미정" },
];
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/**
 * 콜라보 어드민 "매장 관리" → 협업 확정 매장 — 연결 회원이 있거나 회원 없이 협업 확정한 매장(130). 그 밖의 매장은 영업 기록 탭에 있다
 * (매장 등록으로 만들면 영업 기록에 남고, 회원을 이으면 여기로 온다). 매장은 어드민에서만 등록한다(069).
 * 위는 검색 + 고르기 칩(유형 · 등급 — admix 매체 찾기 필터 칩과 같은 모양).
 */
export function PartnersStoreListView() {
  const router = useRouter();
  const [storeType, setStoreType] = useState("");
  const [grade, setGrade] = useState("");
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const { data, isFetching, isError } = useAdminPartnersStores({
    page,
    page_size: pageSize,
    keyword: keyword || undefined,
    store_type: storeType ? Number(storeType) : undefined,
    grade: grade || undefined,
    linked: "yes",
  });
  const { data: storeTypes = [] } = useStoreTypes();
  const { error } = useSonner();
  const [exporting, setExporting] = useState(false);

  const rows = useMemo<Row[]>(
    () =>
      (data?.items ?? []).map((s, i) => ({
        ...s,
        no: (page - 1) * pageSize + i + 1,
      })),
    [data, page, pageSize],
  );

  const total = data?.total ?? 0;
  const searching = !!(storeType || grade || keyword);

  const submitKeyword = () => {
    setKeyword(keywordInput.trim());
    setPage(1);
  };
  /** 엑셀 — 지금 조건(검색 · 유형 · 등급)에 맞는 매장 전부. 쪽 나눔과 상관없다. */
  const exportExcel = async () => {
    setExporting(true);
    try {
      const blob = await adminPartnersApi.exportExcel({
        keyword: keyword || undefined,
        store_type: storeType ? Number(storeType) : undefined,
        grade: grade || undefined,
      });
      saveBlob(blob, `협업_확정_매장_${todayKst().replaceAll("-", "")}.xlsx`);
    } catch {
      error("엑셀 다운로드 실패", "잠시 후 다시 시도해 주시기 바랍니다.");
    } finally {
      setExporting(false);
    }
  };
  const resetAll = () => {
    setStoreType("");
    setGrade("");
    setKeywordInput("");
    setKeyword("");
    setPage(1);
  };

  const filters = [
    {
      key: "storeType",
      label: "유형",
      value: storeType,
      set: setStoreType,
      options: storeTypes.map((t) => ({ value: String(t.id), label: t.name })),
    },
    {
      key: "grade",
      label: "등급",
      value: grade,
      set: setGrade,
      options: GRADE_OPTIONS,
    },
  ];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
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
      <StoresTabs current="stores" />

      {isError ? (
        <ErrorState
          title="매장 목록을 불러오지 못했습니다"
          message="잠시 후 다시 시도해 주시기 바랍니다."
          homeHref={STORES_HREF}
        />
      ) : !data ? (
        <LoadingState />
      ) : (
        <div className="flex flex-col gap-[20px] md:gap-[24px]">
          {/* 검색 + 고르기 칩 — 흰 카드 하나에 줄마다 이름 | 칩(테두리 · 줄 구분선 없이). 칩을 누르면 바로 거른다. */}
          <AdminPanel contentClassName="gap-[6px]">
            <FilterRow label="검색">
              <SearchField
                aria-label="매장 검색"
                variant="secondary"
                className="w-full max-w-[560px]"
                value={keywordInput}
                onChange={setKeywordInput}
                onSubmit={submitKeyword}
                onClear={() => {
                  setKeyword("");
                  setPage(1);
                }}
              >
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input placeholder="매장명 · 주소 · 매장 ID · 회원 고유번호로 검색" />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
            </FilterRow>
            {filters.map((f) => (
              <FilterRow key={f.key} label={f.label}>
                <FilterChips
                  label={f.label}
                  value={f.value}
                  options={f.options}
                  onChange={(v) => {
                    f.set(v);
                    setPage(1);
                  }}
                />
              </FilterRow>
            ))}
          </AdminPanel>
          <AdminPanel contentClassName="gap-[16px]">
            <div className="flex flex-wrap items-center justify-between gap-[12px]">
              <div className="flex items-center gap-[8px]">
                <p className="text-sm font-medium text-tone-4a5565">
                  {searching ? "조건에 맞는 " : "모두 "}
                  <span className="font-bold text-black">
                    {total.toLocaleString()}
                  </span>
                  곳
                </p>
                {(searching || keywordInput) && (
                  <Button size="sm" variant="tertiary" onPress={resetAll}>
                    <RotateCcw className="size-[14px]" />
                    초기화
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-[8px]">
                <Button
                  variant="outline"
                  isDisabled={total === 0}
                  isPending={exporting}
                  onPress={() => void exportExcel()}
                >
                  <Download className="size-[16px]" />
                  엑셀 다운로드
                </Button>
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
                  aria-label="협업 확정 매장 목록"
                  className="min-w-max"
                  onRowAction={(key) =>
                    router.push(`${STORES_HREF}/${String(key)}`)
                  }
                >
                  <Table.Header columns={COLUMNS} className="sticky top-0 z-10">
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
                    renderEmptyState={() => (
                      <p className="py-[48px] text-center text-sm font-medium text-disabled">
                        {searching
                          ? "조건에 맞는 매장 없음"
                          : "협업 확정 매장 없음"}
                      </p>
                    )}
                  >
                    {(store) => (
                      <Table.Row
                        id={store.id}
                        columns={COLUMNS}
                        className="cursor-pointer"
                      >
                        {(col) => (
                          <Table.Cell className="whitespace-nowrap">
                            {col.render(store)}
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
      )}
    </div>
  );
}

/** 조건 한 줄 — 왼쪽 이름(고정 폭) | 오른쪽 칸. 모바일은 이름을 위로. */
function FilterRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[8px] py-[6px] sm:flex-row sm:items-center sm:gap-[16px]">
      <span className="w-[72px] shrink-0 text-sm font-semibold text-tone-4a5565">
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const FILTER_TAG = cn(
  "flex h-[32px] shrink-0 items-center rounded-[13px] border border-gray-200 bg-surface px-[14px] text-[13px] font-medium text-gray-600 transition-colors",
  "hover:border-gray-300",
  "data-[selected=true]:border-gray-400 data-[selected=true]:bg-surface data-[selected=true]:font-bold data-[selected=true]:text-gray-900",
);

/** 하나 고르기 칩 — 맨 앞 "전체"(값 비움). admix 매체 찾기 필터 칩과 같은 모양(HeroUI TagGroup). */
function FilterChips({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <TagGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={new Set([value || ALL_KEY])}
      onSelectionChange={(keys) => {
        const next = [...keys][0];
        if (next == null) return;
        onChange(next === ALL_KEY ? ALL : String(next));
      }}
    >
      <TagGroup.List className="flex flex-wrap gap-[8px]">
        <Tag id={ALL_KEY} className={FILTER_TAG}>
          전체
        </Tag>
        {options.map((o) => (
          <Tag key={o.value} id={o.value} className={FILTER_TAG}>
            {o.label}
          </Tag>
        ))}
      </TagGroup.List>
    </TagGroup>
  );
}
