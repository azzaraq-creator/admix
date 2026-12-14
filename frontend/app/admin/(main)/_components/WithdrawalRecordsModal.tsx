"use client";

import { Button, Modal, Spinner, Tabs } from "@heroui/react";
import type { UseQueryResult } from "@tanstack/react-query";
import { X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { dotDateTime, LOGIN_METHOD_LABEL } from "@/lib/adminCollab";
import type { WithdrawalItem, WithdrawalRecords } from "@/lib/withdrawal";

type RecordsTab = "inquiries" | "logins";

const INQUIRY_STATUS: Record<string, string> = {
  pending: "답변 대기",
  answered: "답변 완료",
};

/**
 * 탈퇴 회원 한 명 — 탈퇴 정보 + 문의 기록 · 접속 로그. 탈퇴 회원 목록에서 줄을 누르면 뜬다.
 * 보관 기간(개인정보 처리방침 제3조): 접속 로그 3개월 뒤 삭제, 문의는 3년 뒤 이름 · 연락처를 가리고 회사명만.
 */
export function WithdrawalRecordsModal({
  item,
  categoryLabel,
  dateText,
  useRecords,
  detailHref,
  onClose,
}: {
  item: WithdrawalItem | null;
  categoryLabel: string;
  /** 탈퇴 신청 · 확정(예정) 날짜 글 — 목록과 같은 모양 */
  dateText: { requested: ReactNode; confirmed: ReactNode; confirmedLabel: string };
  useRecords: (userId: string | null) => UseQueryResult<WithdrawalRecords>;
  /** 탈퇴 중(계정이 아직 있음)이면 회원 상세 주소 */
  detailHref?: string;
  onClose: () => void;
}) {
  return (
    <Modal.Backdrop
      isOpen={!!item}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="탈퇴 회원 기록"
          className="flex h-[min(680px,calc(100dvh-48px))] w-full max-w-[640px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[24px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          {item && (
            <Body
              item={item}
              categoryLabel={categoryLabel}
              dateText={dateText}
              useRecords={useRecords}
              detailHref={detailHref}
            />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function Body({
  item,
  categoryLabel,
  dateText,
  useRecords,
  detailHref,
}: {
  item: WithdrawalItem;
  categoryLabel: string;
  dateText: { requested: ReactNode; confirmed: ReactNode; confirmedLabel: string };
  useRecords: (userId: string | null) => UseQueryResult<WithdrawalRecords>;
  detailHref?: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<RecordsTab>("inquiries");
  const { data, isLoading, isError } = useRecords(item.userId);

  return (
    <>
      <Modal.Header className="flex flex-col gap-[6px] p-0 pr-[36px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
            {item.name || "-"}
          </Modal.Heading>
          {item.companyName && (
            <span className="rounded-[8px] bg-primary-50 px-[10px] py-[3px] text-sm font-bold text-primary-800">
              {item.companyName}
            </span>
          )}
        </div>
        <p className="flex flex-wrap gap-x-[10px] gap-y-[2px] text-xs text-disabled">
          <span>{categoryLabel}</span>
          <span>{item.phone || "전화번호 없음"}</span>
        </p>
      </Modal.Header>

      <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-[12px] gap-y-[8px] rounded-[14px] bg-gray-50 px-[16px] py-[14px] text-sm">
        <dt className="text-disabled">탈퇴 신청일</dt>
        <dd className="text-black">{dateText.requested}</dd>
        <dt className="text-disabled">{dateText.confirmedLabel}</dt>
        <dd className="text-black">{dateText.confirmed}</dd>
        <dt className="text-disabled">탈퇴 사유</dt>
        <dd className="whitespace-pre-line break-words text-black">
          {item.reason ?? <span className="text-disabled">적지 않음</span>}
        </dd>
      </dl>

      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => setTab(String(key) as RecordsTab)}
      >
        <Tabs.ListContainer className="w-fit rounded-[17px]">
          <Tabs.List aria-label="기록 종류">
            {(
              [
                ["inquiries", "문의 기록", data?.inquiries.length],
                ["logins", "접속 로그", data?.logins.length],
              ] as const
            ).map(([id, label, count]) => (
              <Tabs.Tab
                key={id}
                id={id}
                className="gap-[4px] whitespace-nowrap rounded-[13px]"
              >
                {label}
                {!!count && (
                  <span className="text-xs font-medium text-disabled">
                    {count}
                  </span>
                )}
                <Tabs.Indicator className="rounded-[13px]" />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-1 flex-col gap-[10px] overflow-y-auto p-0 px-[4px]">
        {isLoading ? (
          <div className="flex justify-center py-[48px]">
            <Spinner />
          </div>
        ) : isError || !data ? (
          <Empty>기록을 불러오지 못했어요.</Empty>
        ) : tab === "inquiries" ? (
          <Inquiries items={data.inquiries} />
        ) : (
          <Logins items={data.logins} />
        )}
      </Modal.Body>

      {detailHref && (
        <Modal.Footer className="p-0">
          <Button
            variant="tertiary"
            className="rounded-[15px]"
            onPress={() => router.push(detailHref)}
          >
            회원 상세 보기
          </Button>
        </Modal.Footer>
      )}
    </>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-[14px] bg-gray-50 px-[16px] py-[18px] text-center text-sm text-disabled">
      {children}
    </p>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-disabled">{children}</p>;
}

function Inquiries({ items }: { items: WithdrawalRecords["inquiries"] }) {
  return (
    <>
      <Note>
        문의 기록은 3년 동안 남아요. 그 뒤엔 이름 · 연락처를 가리고 회사명만
        남겨요.
      </Note>
      {items.length === 0 ? (
        <Empty>남은 문의 기록이 없어요.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-100 rounded-[14px] bg-gray-50 px-[16px]">
          {items.map((q) => (
            <li key={q.id} className="flex flex-col gap-[4px] py-[12px]">
              <div className="flex items-start justify-between gap-[12px]">
                <Link
                  href={`/admin/inquiries/${q.id}`}
                  className="min-w-0 truncate text-sm font-semibold text-black hover:underline"
                >
                  {q.subject}
                </Link>
                <span
                  className={
                    q.status === "answered"
                      ? "shrink-0 text-xs text-disabled"
                      : "shrink-0 text-xs font-semibold text-primary"
                  }
                >
                  {INQUIRY_STATUS[q.status] ?? q.status}
                </span>
              </div>
              <p className="flex flex-wrap gap-x-[10px] gap-y-[2px] text-xs text-tone-4a5565">
                <span>{dotDateTime(q.createdAt)}</span>
                <span>{q.name || "-"}</span>
                {(q.phone || q.email) && (
                  <span>{[q.phone, q.email].filter(Boolean).join(" · ")}</span>
                )}
                {q.company && <span>{q.company}</span>}
                {q.masked && <span className="text-disabled">3년 지나 가림</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Logins({ items }: { items: WithdrawalRecords["logins"] }) {
  return (
    <>
      <Note>접속 로그는 3개월 동안만 남고 그 뒤엔 지워져요.</Note>
      {items.length === 0 ? (
        <Empty>남은 접속 로그가 없어요.</Empty>
      ) : (
        <div className="flex flex-col rounded-[14px] bg-gray-50 px-[16px] py-[4px]">
          <div
            aria-hidden
            className="hidden grid-cols-[136px_104px_minmax(0,1fr)_120px] gap-x-[12px] border-b border-gray-100 py-[8px] text-xs font-medium text-disabled sm:grid"
          >
            <span>일시</span>
            <span>방법</span>
            <span>기기</span>
            <span>IP</span>
          </div>
          <ul className="flex flex-col divide-y divide-gray-100">
            {items.map((log) => (
              <li
                key={log.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-[12px] gap-y-[2px] py-[10px] text-sm sm:grid-cols-[136px_104px_minmax(0,1fr)_120px] sm:items-center"
              >
                <span className="text-black">{dotDateTime(log.at)}</span>
                <span className="font-medium text-black max-sm:text-right">
                  {LOGIN_METHOD_LABEL[log.method] ?? log.method}
                </span>
                <span className="truncate text-tone-4a5565 max-sm:text-xs">
                  {log.device ?? "-"}
                </span>
                <span className="truncate text-tone-4a5565 max-sm:text-right max-sm:text-xs">
                  {log.ip ?? "-"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
