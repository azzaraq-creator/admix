"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { LoadingState } from "@/components/common/RouteStates";
import {
  useAdminCollabProgress,
  useCollabAdminSummary,
} from "@/hooks/adminCollab";
import { useAdminDeals, useAdminProductionList } from "@/hooks/collabContract";
import { dotDateTime } from "@/lib/adminCollab";
import type { CollabAdminSummary } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";

import { CollabCalendar } from "./CollabCalendar";
import { COLLAB_REQUESTS_HREF, collabsHref } from "./collabStage";
import { CollabPageHead } from "./collabUi";
import { admixTodoKinds, type TodoKind } from "./dealTurns";
import { PRODUCTION_HREF, makeTodoCount } from "../production/_components/makeState";

type Todo = {
  label: string;
  /** 마우스를 올리면 보이는 설명. */
  hint: string;
  value: number;
  /** 숫자 뒤 단위 — 명 · 건 · 곳. */
  unit: string;
  href: string;
};

type Group = { title: string; todos: Todo[] };

const PREP = collabsHref("prepare");
const RUN = collabsHref("run");

/**
 * 대시보드 할 일 묶음 — 콜라보 흐름 순서(의뢰 → 매장 모집 → 계약 · 준비 → 설치 · 진행), 그 뒤 회원 · 매장.
 * 화면에는 0보다 큰 줄만 보인다. 의뢰 숫자는 "콜라보 의뢰" 메뉴, 나머지는 "콜라보 진행" 목록의 그 단계 탭으로 간다.
 * 계약 · 준비 · 설치 · 진행 숫자는 사이드 메뉴 숫자와 같은 할 일 줄을 종류별로 센다("건" = 그 일이 있는 콜라보 수).
 */
const groupsOf = (
  s: CollabAdminSummary,
  k: Partial<Record<TodoKind, number>>,
  makeTodo: number | undefined,
): Group[] => [
  {
    title: "의뢰",
    todos: [
      { label: "새 의뢰", unit: "건", hint: "접수됐거나 광고주가 고쳐 보낸 의뢰 — 기획안을 보낼 차례", value: s.collabRequestsSubmitted ?? 0, href: COLLAB_REQUESTS_HREF },
    ],
  },
  {
    title: "매장 모집",
    todos: [
      { label: "모집 시작", unit: "건", hint: "광고주가 확정했는데 아직 매장 모집을 열지 않은 의뢰", value: s.recruitReady ?? 0, href: COLLAB_REQUESTS_HREF },
      { label: "매장 확정 대기", unit: "곳", hint: "확정 요청을 받고 아직 확정 전인 매장", value: s.confirmWaiting, href: collabsHref("recruit") },
    ],
  },
  {
    title: "계약 · 준비",
    todos: [
      { label: "계약서 보내기", unit: "건", hint: "진행을 확정했거나 매장이 바뀌어 금액 · 입금 기한을 정해 계약서를 보낼 콜라보", value: (k.notice ?? 0) + (k.resend ?? 0), href: PREP },
      { label: "계약서 확인", unit: "건", hint: "광고주가 보낸 계약서(스캔본 · 원본)를 확인할 콜라보", value: k.brandReview ?? 0, href: PREP },
      { label: "입금 지연", unit: "건", hint: "입금 기한이 지났는데 입금 확인 전인 콜라보", value: k.overdue ?? 0, href: PREP },
      { label: "제작 시작", unit: "건", hint: "입금을 확인했는데 아직 시작하지 않은 admix 제작 항목이 있는 콜라보", value: makeTodo ?? 0, href: PRODUCTION_HREF },
      { label: "대체 매장 제안", unit: "건", hint: "진행 불가 매장의 대체 매장을 다시 제안할 콜라보", value: k.storeChange ?? 0, href: PREP },
    ],
  },
  {
    title: "설치 · 진행",
    todos: [
      { label: "설치 사진 올리기", unit: "건", hint: "설치일이 지났는데 설치 사진이 없는 매장이 있는 콜라보", value: k.install ?? 0, href: RUN },
      { label: "점검 사진 검토", unit: "건", hint: "매장이 올린 점검 사진을 검토해 광고주에게 공개할 콜라보", value: k.photoReview ?? 0, href: RUN },
      { label: "점검 사진 늦음", unit: "건", hint: "점검일이 지났는데 사진이 없는 매장이 있는 콜라보", value: k.photoDue ?? 0, href: RUN },
      { label: "재입고 요청", unit: "건", hint: "매장이 재입고를 누른 콜라보", value: k.restock ?? 0, href: RUN },
      { label: "철수 기록", unit: "건", hint: "철수일이 됐는데 철수 완료를 적지 않은 매장이 있는 콜라보", value: k.removal ?? 0, href: RUN },
    ],
  },
  {
    title: "회원 · 매장",
    todos: [
      { label: "제휴사 등록증 검토", unit: "명", hint: "제휴사 회원이 올린 사업자등록증 — 보고 인증 완료 · 반려", value: s.members.bizReviewing, href: "/admin/collab/members?biz=reviewing" },
      { label: "광고주 등록증 검토", unit: "명", hint: "광고주 회원이 올린 사업자등록증 — 보고 인증 완료 · 반려", value: s.advertisers.bizReviewing, href: "/admin/collab/advertisers?biz=reviewing" },
      { label: "매장 수정 요청", unit: "건", hint: "제휴사가 보낸 매장 수정 요청", value: s.requestsPending, href: "/admin/collab/requests" },
    ],
  },
];

/**
 * 콜라보 어드민 첫 화면 — 묶음별 할 일(있는 것만), 그 밑에 콜라보 일정 달력.
 * 할 일을 누르면 그 목록으로, 일정 막대를 누르면 콜라보 상세로. 머리의 최근 업데이트는 숫자를 마지막으로 불러온 시각.
 */
export function CollabDashboardView() {
  const { data: s, isLoading, dataUpdatedAt } = useCollabAdminSummary();
  const { data: deals } = useAdminDeals();
  const { data: progress } = useAdminCollabProgress();
  const kinds = admixTodoKinds(progress, deals?.items, todayKst()) ?? {};
  // 제작 시작 — 사이드 메뉴 "admix 제작" 숫자와 같은 콜라보 수.
  const { data: makes } = useAdminProductionList();
  if (isLoading || !s) return <LoadingState />;

  return (
    <div className="flex flex-col gap-[24px] md:gap-[32px]">
      <CollabPageHead
        title="콜라보 대시보드"
        desc="할 일을 누르면 해당 목록으로, 일정을 누르면 콜라보 상세로 갑니다."
      >
        <span className="text-sm font-medium text-disabled">
          최근 업데이트 {dotDateTime(new Date(dataUpdatedAt).toISOString())}
        </span>
      </CollabPageHead>

      <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2 xl:grid-cols-5">
        {groupsOf(s, kinds, makeTodoCount(makes)).map((g) => {
          const todos = g.todos.filter((t) => t.value > 0);
          return (
            <section
              key={g.title}
              aria-label={g.title}
              className="flex flex-col rounded-[16px] bg-surface px-[18px] pt-[16px] pb-[8px] shadow-surface"
            >
              <h2 className="pb-[6px] text-[15px] leading-[22px] font-bold text-black">
                {g.title}
              </h2>
              {todos.length === 0 ? (
                <p className="py-[10px] text-sm text-disabled">할 일 없음</p>
              ) : (
                <ul className="flex flex-col divide-y divide-gray-100">
                  {todos.map((t) => (
                    <li key={t.label}>
                      <Link
                        href={t.href}
                        title={t.hint}
                        className="group flex items-center gap-[8px] py-[10px]"
                      >
                        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-black underline-offset-2 group-hover:underline">
                          {t.label}
                        </span>
                        <span className="shrink-0 text-[14px] font-bold text-primary-800">
                          {t.value.toLocaleString()}
                          {t.unit}
                        </span>
                        <ChevronRight
                          aria-hidden
                          className="size-[14px] shrink-0 text-gray-400"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <CollabCalendar today={s.today} />
    </div>
  );
}
