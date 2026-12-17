"use client";

import { Button } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import {
  CommonTable,
  type SearchParams,
} from "@/components/common/Table/CommonTable";
import { FileDownIcon } from "@/components/icons";
import { adminAccountsApi, useAdminAccounts } from "@/hooks/adminAccounts";
import { useSonner } from "@/hooks/useSonner";

import {
  accountColumnList,
  accountSearchOptionList,
  type Account,
  type AccountStatus,
  type AccountType,
} from "./index";

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function RolesListView() {
  const router = useRouter();
  const [search, setSearch] = useState<SearchParams>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const { data } = useAdminAccounts({
    page,
    page_size: pageSize,
    date_from: search.periodFrom,
    date_to: search.periodTo,
    keyword: search.keyword,
    type: search.type,
    status: search.status,
  });
  const { error } = useSonner();

  const handleExport = async () => {
    try {
      triggerDownload(await adminAccountsApi.exportExcel(), "계정_목록.xlsx");
    } catch {
      error("다운로드에 실패했습니다. 잠시 후 다시 시도해 주시기 바랍니다.");
    }
  };

  const rows = useMemo<Account[]>(
    () =>
      (data?.items ?? []).map((r, i) => ({
        id: r.no,
        no: String((page - 1) * pageSize + i + 1),
        name: r.name,
        email: r.email,
        type: r.type as AccountType,
        role: r.role,
        status: (r.status === "active" ? "활성" : "비활성") as AccountStatus,
        createdAt: r.createdAt,
      })),
    [data, page, pageSize],
  );

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <h1 className="text-2xl font-bold leading-[32px] text-black">
        계정 관리
      </h1>

      <CommonTable<Account>
        columnList={accountColumnList}
        data={rows}
        idKey="id"
        searchOptionList={accountSearchOptionList}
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
        onRowClick={(item) => router.push(`/admin/roles/${item.id}`)}
        topRightContent={
          <>
            <Button
              variant="outline"
              onPress={handleExport}
              className="border-[#4CA452] text-[#4CA452] data-[hovered]:bg-[#4CA452]/10"
            >
              <FileDownIcon className="size-[16px]" />
              엑셀 다운로드
            </Button>
            <Button
              variant="primary"
              onPress={() => router.push("/admin/roles/create")}
            >
              계정 생성
            </Button>
          </>
        }
      />
    </div>
  );
}
