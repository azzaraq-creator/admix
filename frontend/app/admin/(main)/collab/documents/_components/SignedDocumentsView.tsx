"use client";

import { Button, Tabs } from "@heroui/react";
import { Download } from "lucide-react";
import { useMemo, useState } from "react";

import {
  CommonTable,
  type SearchOption,
  type SearchParams,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import { adminCollabApi, useSignedDocuments } from "@/hooks/adminCollab";
import { useSonner } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import type {
  SignedDocumentExportParams,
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
import { downloadDocuments } from "./documentExport";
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

/** 남는 너비를 이 칸이 다 받고, 그래도 길면 칸 끝에서 줄인다(칸 안 글자는 block truncate). */
const FILL_CELL = "w-2/3 min-w-[120px] max-w-0";

/** 내려받는 중 — 어느 버튼으로(고른 것 · 전체) · 몇 장째. */
type Saving = { mode: "selected" | "all"; done: number; total: number };

/**
 * 협약서 · 계약서 보관 — 콜라보 관리자. 서명한 기본협약서 · 콜라보 매장 계약서를 탈퇴 · 매장 삭제와 상관없이 모아 둔다.
 * 문서는 기간 없이, 담당자 정보(서명자 · 대표자 · 연락처 · 서명 · IP)는 끝난 날부터 10년 뒤 서버가 지운다.
 * 줄을 골라 그것만, 또는 지금 조건에 맞는 것 전부를 PDF 로 내려받는다(여러 장이면 zip). 고른 줄은 쪽을 넘겨도 남는다.
 */
export function SignedDocumentsView() {
  const [kind, setKind] = useState<SignedDocumentKind>("agreement");
  const [opened, setOpened] = useState<string | null>(null);
  const [search, setSearch] = useState<SearchParams>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selected, setSelected] = useState<Row[]>([]);
  const [saving, setSaving] = useState<Saving | null>(null);
  const { error } = useSonner();
  const { data, isPlaceholderData } = useSignedDocuments({
    kind,
    page,
    page_size: pageSize,
    state: (search.state as SignedDocumentState) || undefined,
    keyword: search.keyword || undefined,
  });
  const counts = data?.counts;
  const total = data?.total ?? 0;
  const state = (search.state as SignedDocumentState) || undefined;
  const keyword = search.keyword || undefined;
  const searching = !!(state || keyword);

  const save = async (
    mode: Saving["mode"],
    params: SignedDocumentExportParams,
  ) => {
    setSaving({ mode, done: 0, total: 0 });
    try {
      const docs = await adminCollabApi.exportDocuments(params);
      if (docs.length === 0) {
        error("받을 문서가 없어요");
        return;
      }
      setSaving({ mode, done: 0, total: docs.length });
      const { failed } = await downloadDocuments(docs, kind, (done, n) =>
        setSaving({ mode, done, total: n }),
      );
      if (failed > 0)
        error(`${failed}장은 PDF를 만들지 못했어요`, "나머지는 내려받았어요.");
    } catch (err) {
      error("다운로드하지 못했어요", extractApiError(err) || undefined);
    } finally {
      setSaving(null);
    }
  };
  const savingLabel = (s: Saving) =>
    s.total ? `PDF 만드는 중 ${s.done}/${s.total}` : "불러오는 중";

  const downloadBar = (
    <>
      {selected.length > 0 && !saving && (
        <Button
          variant="ghost"
          size="sm"
          className="text-disabled"
          onPress={() => setSelected([])}
        >
          선택 풀기
        </Button>
      )}
      <Button
        variant="outline"
        isDisabled={selected.length === 0 || !!saving}
        isPending={saving?.mode === "selected"}
        onPress={() =>
          void save("selected", { kind, ids: selected.map((r) => r.id) })
        }
      >
        <Download className="size-[16px]" />
        {saving?.mode === "selected"
          ? savingLabel(saving)
          : selected.length > 0
            ? `선택 ${selected.length.toLocaleString()}건 다운로드`
            : "선택 다운로드"}
      </Button>
      <Button
        variant="outline"
        isDisabled={total === 0 || !!saving || isPlaceholderData}
        isPending={saving?.mode === "all"}
        onPress={() => void save("all", { kind, state, keyword })}
      >
        <Download className="size-[16px]" />
        {saving?.mode === "all"
          ? savingLabel(saving)
          : searching
            ? `${total.toLocaleString()}건 다운로드`
            : "전체 다운로드"}
      </Button>
    </>
  );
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
    className: "w-1/3 min-w-[96px] max-w-0",
    renderer: (r) =>
      r.signerName ? (
        <span
          className="block truncate text-left font-semibold text-black"
          title={r.signerName}
        >
          {r.signerName}
        </span>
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
            className: FILL_CELL,
            renderer: (r) => {
              const name = r.businessName || r.storeName;
              return name ? (
                <span className="block truncate text-left" title={name}>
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
            className: FILL_CELL,
            renderer: (r) => (
              <span
                className="block truncate text-left"
                title={[r.brandName, r.collabTitle].filter(Boolean).join(" · ")}
              >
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
          setSelected([]);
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
                {/* 흰 판은 불러오는 동안 숫자 없던 너비가 칸에 박혀 남아 숫자를 덜 덮는다 — 늘 탭 너비 그대로. */}
                <Tabs.Indicator className="w-full! rounded-[13px]" />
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
        totalCount={total}
        useCheckbox
        selected={selected}
        onChangeSelected={setSelected}
        topRightContent={downloadBar}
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
