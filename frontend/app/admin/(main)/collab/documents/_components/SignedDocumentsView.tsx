"use client";

import { Tabs } from "@heroui/react";
import { useMemo, useState } from "react";

import {
  CommonTable,
  type SearchOption,
  type SearchParams,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import { useSignedDocuments } from "@/hooks/adminCollab";
import type {
  SignedDocumentItem,
  SignedDocumentKind,
  SignedDocumentState,
} from "@/lib/signedDocument";

import { CollabPageHead } from "../../_components/collabUi";
import {
  KeepText,
  kstDot,
  MemberCell,
  NONE,
  StateText,
} from "./documentUi";
import { SignedDocumentModal } from "./SignedDocumentModal";

type Row = SignedDocumentItem & { no: string };

const TABS: { id: SignedDocumentKind; label: string }[] = [
  { id: "agreement", label: "협약서" },
  { id: "store_contract", label: "매장 계약서" },
];

const STATE_OPTIONS: { value: SignedDocumentState; label: string }[] = [
  { value: "active", label: "진행 중" },
  { value: "ended", label: "끝남" },
  { value: "purged", label: "담당자 정보 지움" },
];

/**
 * 협약서 · 계약서 보관 — 콜라보 관리자. 서명한 기본협약서 · 콜라보 매장 계약서를 탈퇴 · 매장 삭제와 상관없이 모아 둔다.
 * 문서는 기간 없이, 담당자 정보(서명자 · 대표자 · 연락처 · 서명 · IP)는 끝난 날부터 10년 뒤 서버가 지운다.
 */
export function SignedDocumentsView() {
  const [kind, setKind] = useState<SignedDocumentKind>("agreement");
  const [opened, setOpened] = useState<string | null>(null);
  const [search, setSearch] = useState<SearchParams>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { data } = useSignedDocuments({
    kind,
    page,
    page_size: pageSize,
    state: (search.state as SignedDocumentState) || undefined,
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
    {
      type: "select",
      name: "state",
      label: "상태",
      row: 1,
      optionList: STATE_OPTIONS,
    },
    {
      type: "text",
      name: "keyword",
      label: "",
      placeholder:
        kind === "agreement"
          ? "문서번호 · 상호 · 매장 · 고유번호 · 서명자로 검색"
          : "콜라보 · 브랜드 · 매장 · 고유번호 · 서명자로 검색",
      row: 1,
    },
  ];

  const signer: TableColumn<Row> = {
    name: "signer",
    label: "서명자",
    className: "whitespace-nowrap",
    renderer: (r) =>
      r.signerName ? (
        <span className="font-semibold text-black">{r.signerName}</span>
      ) : (
        NONE
      ),
  };
  const tail: TableColumn<Row>[] = [
    {
      name: "state",
      label: "상태",
      className: "whitespace-nowrap",
      renderer: (r) => <StateText item={r} />,
    },
    {
      name: "keep",
      label: "담당자 정보 보관",
      className: "whitespace-nowrap",
      renderer: (r) => <KeepText item={r} />,
    },
  ];

  const columnList: TableColumn<Row>[] =
    kind === "agreement"
      ? [
          { name: "no", label: "No", className: "text-disabled" },
          {
            name: "docNo",
            label: "문서번호",
            className: "whitespace-nowrap",
            renderer: (r) => r.docNo || NONE,
          },
          {
            name: "business",
            label: "상호",
            renderer: (r) => {
              const name = r.businessName || r.storeName;
              return name ? (
                <span
                  className="block max-w-[200px] truncate text-left"
                  title={name}
                >
                  {name}
                </span>
              ) : (
                NONE
              );
            },
          },
          {
            name: "member",
            label: "회원",
            renderer: (r) => <MemberCell item={r} />,
          },
          signer,
          {
            name: "signed",
            label: "체결일",
            className: "whitespace-nowrap",
            renderer: (r) => kstDot(r.signedAt),
          },
          ...tail,
        ]
      : [
          { name: "no", label: "No", className: "text-disabled" },
          {
            name: "collab",
            label: "콜라보",
            renderer: (r) => (
              <span className="block max-w-[240px] truncate text-left">
                {r.brandName && (
                  <span className="text-disabled">{r.brandName} · </span>
                )}
                {r.collabTitle || "-"}
              </span>
            ),
          },
          {
            name: "store",
            label: "매장",
            className: "whitespace-nowrap",
            renderer: (r) => r.storeName || NONE,
          },
          {
            name: "member",
            label: "회원",
            renderer: (r) => <MemberCell item={r} />,
          },
          signer,
          {
            name: "signed",
            label: "서명일",
            className: "whitespace-nowrap",
            renderer: (r) => kstDot(r.signedAt),
          },
          ...tail,
        ];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead
        title="협약서 · 계약서"
        desc="서명한 협약서 · 계약서는 탈퇴하거나 매장 · 콜라보를 지워도 남겨요. 담당자 정보(서명자 · 대표자 · 연락처 · 서명 · IP)는 협약 · 계약이 끝난 날부터 10년 뒤 지우고, 문서는 계속 보관해요."
      />
      <Tabs
        selectedKey={kind}
        onSelectionChange={(key) => {
          setKind(String(key) as SignedDocumentKind);
          setPage(1);
        }}
      >
        <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px]">
          <Tabs.List aria-label="문서 종류">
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
        key={kind}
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
          kind === "agreement"
            ? "서명한 협약서가 없습니다."
            : "서명한 매장 계약서가 없습니다."
        }
        onRowClick={(r) => setOpened(r.id)}
      />
      <SignedDocumentModal id={opened} onClose={() => setOpened(null)} />
    </div>
  );
}
