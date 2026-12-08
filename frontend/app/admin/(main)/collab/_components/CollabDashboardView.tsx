"use client";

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
import { cn } from "@/lib/utils";

import { CollabCalendar } from "./CollabCalendar";
import { COLLAB_REQUESTS_HREF, collabsHref } from "./collabStage";
import { CollabPageHead } from "./collabUi";
import { admixTodoKinds, type TodoKind } from "./dealTurns";
import { PRODUCTION_HREF, makeTodoCount } from "../production/_components/makeState";

type Stat = {
  label: string;
  hint: string;
  value: number;
  /** 숫자 뒤 단위 — 명 · 건 · 곳(11-30 "더 보기 편하게": 숫자만 있으면 무엇을 센 건지 한 번 더 생각하게 된다). */
  unit: string;
  href: string;
  /** 처리할 일 — 0보다 크면 숫자만 보라로(은은하게). 가입 수처럼 현황 숫자는 검정 그대로. */
  todo?: boolean;
};

type Group = { title: string; stats: Stat[]; className: string };

const PREP = collabsHref("prepare");
const RUN = collabsHref("run");

/**
 * 대시보드 숫자 묶음 — 위 두 줄은 콜라보 흐름 순서(의뢰 → 매장 모집 → 계약 · 준비 → 콜라보 진행), 그 아래 회원 · 매장 · 제휴사 가입.
 * 의뢰 숫자는 "콜라보 의뢰" 메뉴, 나머지는 "콜라보 진행" 목록의 그 단계 탭으로 간다.
 * 계약 · 준비 · 콜라보 진행 숫자는 사이드 메뉴 숫자와 같은 할 일 줄을 종류별로 센다("건" = 그 일이 있는 콜라보 수).
 * xl 은 8칸 격자 — 2 · 1 · 5 / 5 · 3 / 3, 묶음이 달라도 숫자 칸 폭이 같다.
 */
const groupsOf = (
  s: CollabAdminSummary,
  k: Partial<Record<TodoKind, number>>,
  makeTodo: number | undefined,
): Group[] => [
  {
    title: "의뢰",
    className: "xl:col-span-2",
    stats: [
      {
        label: "기획안 차례",
        unit: "건",
        hint: "접수됐거나 광고주가 고쳐 보낸 의뢰 — 기획안을 보낼 차례",
        value: s.collabRequestsSubmitted ?? 0,
        href: COLLAB_REQUESTS_HREF,
        todo: true,
      },
      {
        label: "모집 시작 전",
        unit: "건",
        hint: "광고주가 확정했는데 아직 매장 모집을 열지 않은 의뢰",
        value: s.recruitReady ?? 0,
        href: COLLAB_REQUESTS_HREF,
        todo: true,
      },
    ],
  },
  {
    title: "매장 모집",
    className: "xl:col-span-1",
    stats: [
      {
        label: "매장 확정 대기",
        unit: "곳",
        hint: "확정 요청을 받고 아직 확정 전인 매장",
        value: s.confirmWaiting,
        href: collabsHref("recruit"),
        todo: true,
      },
    ],
  },
  {
    title: "계약 · 준비",
    className: "md:col-span-2 xl:col-span-5",
    stats: [
      { label: "계약서 보내기", unit: "건", hint: "진행을 확정했거나 매장이 바뀌어 금액 · 입금 기한을 정해 계약서를 보낼 콜라보", value: (k.notice ?? 0) + (k.resend ?? 0), href: PREP, todo: true },
      { label: "계약서 확인", unit: "건", hint: "광고주가 보낸 계약서(스캔본 · 원본)를 확인할 콜라보", value: k.brandReview ?? 0, href: PREP, todo: true },
      { label: "입금 지연", unit: "건", hint: "입금 기한이 지났는데 입금 확인 전인 콜라보", value: k.overdue ?? 0, href: PREP, todo: true },
      { label: "제작 시작", unit: "건", hint: "입금을 확인했는데 아직 시작하지 않은 admix 제작 항목이 있는 콜라보", value: makeTodo ?? 0, href: PRODUCTION_HREF, todo: true },
      { label: "대체 매장 제안", unit: "건", hint: "진행 불가 매장의 대체 매장을 다시 제안할 콜라보", value: k.storeChange ?? 0, href: PREP, todo: true },
    ],
  },
  {
    title: "설치 · 진행",
    className: "md:col-span-2 xl:col-span-5",
    stats: [
      { label: "설치 사진 없음", unit: "건", hint: "설치일이 지났는데 설치 사진이 없는 매장이 있는 콜라보", value: k.install ?? 0, href: RUN, todo: true },
      { label: "점검 사진 검토", unit: "건", hint: "매장이 올린 점검 사진을 검토해 광고주에게 공개할 콜라보", value: k.photoReview ?? 0, href: RUN, todo: true },
      { label: "점검 사진 늦음", unit: "건", hint: "점검일이 지났는데 사진이 없는 매장이 있는 콜라보", value: k.photoDue ?? 0, href: RUN, todo: true },
      { label: "재입고 요청", unit: "건", hint: "매장이 재입고를 누른 콜라보", value: k.restock ?? 0, href: RUN, todo: true },
      { label: "철수 기록", unit: "건", hint: "철수일이 됐는데 철수 완료를 적지 않은 매장이 있는 콜라보", value: k.removal ?? 0, href: RUN, todo: true },
    ],
  },
  {
    title: "회원 · 매장",
    className: "xl:col-span-3",
    stats: [
      {
        label: "제휴사 등록증",
        unit: "명",
        hint: "제휴사 회원이 올린 사업자등록증 — 보고 인증 완료 · 반려",
        value: s.members.bizReviewing,
        href: "/admin/collab/members?biz=reviewing",
        todo: true,
      },
      {
        label: "광고주 등록증",
        unit: "명",
        hint: "광고주 회원이 올린 사업자등록증 — 보고 인증 완료 · 반려",
        value: s.advertisers.bizReviewing,
        href: "/admin/collab/advertisers?biz=reviewing",
        todo: true,
      },
      {
        label: "매장 수정 요청",
        unit: "건",
        hint: "제휴사가 보낸 매장 수정 요청",
        value: s.requestsPending,
        href: "/admin/collab/requests",
        todo: true,
      },
    ],
  },
  {
    title: "제휴사 가입",
    className: "xl:col-span-3",
    stats: [
      {
        label: "오늘 가입",
        unit: "명",
        hint: "오늘(0시부터) 가입한 제휴사 회원",
        value: s.members.newToday ?? 0,
        href: "/admin/collab/members",
      },
      {
        label: "누적 가입",
        unit: "명",
        hint: "탈퇴한 회원을 뺀 제휴사 회원 전체",
        value: s.members.total,
        href: "/admin/collab/members",
      },
      {
        label: "협약 매장",
        unit: "곳",
        hint: "협약한 제휴사 회원과 연결된 매장(회원 하나에 여러 곳일 수 있어요)",
        value: s.members.agreedStores ?? 0,
        href: "/admin/collab/stores",
      },
    ],
  },
];

/**
 * 콜라보 어드민 첫 화면 — 묶음별 숫자, 그 밑에 콜라보 일정 달력(2026-11-12 사용자, 예전 회원 · 매장 · 콜라보 현황 숫자를 바꿈).
 * 숫자를 누르면 그 목록으로, 일정 막대를 누르면 콜라보 상세로.
 * 2026-11-16 사용자: 달력이 잘 보이게 숫자 칸은 작게(설명은 마우스를 올리면) · 머리에 최근 업데이트 일시
 * (숫자를 마지막으로 불러온 시각 — 창으로 돌아오면 다시 불러와 바뀐다).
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
        desc="숫자를 누르면 해당 목록으로, 일정을 누르면 콜라보 상세로 가요."
      >
        <span className="text-sm font-medium text-disabled">
          최근 업데이트 {dotDateTime(new Date(dataUpdatedAt).toISOString())}
        </span>
      </CollabPageHead>

      <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2 xl:grid-cols-8">
        {groupsOf(s, kinds, makeTodoCount(makes)).map((g) => (
          /*
           * 묶음 하나 = 테두리 없는 흰 칸(회색 바탕 위). 11-30 "더 보기 편하게": 묶음 이름을 가장 진하게(예전엔 이름이 13px 회색이라
           * 칸 이름보다 흐렸다) → 칸 이름은 회색 → 숫자 + 단위. 숫자 칸 사이는 옅은 세로선 하나로만 가른다.
           */
          <section
            key={g.title}
            aria-label={g.title}
            className={cn(
              "flex flex-col gap-[12px] rounded-[16px] bg-surface px-[18px] py-[16px] shadow-surface",
              g.className,
            )}
          >
            <h2 className="text-[15px] leading-[22px] font-bold text-black">
              {g.title}
            </h2>
            <div className="flex divide-x divide-gray-100">
              {g.stats.map((t) => (
                <Link
                  key={t.label}
                  href={t.href}
                  title={t.hint}
                  className="group flex min-w-0 flex-1 flex-col gap-[4px] px-[14px] first:pl-0 last:pr-0"
                >
                  <span className="truncate text-[13px] font-medium text-tone-4a5565 underline-offset-2 group-hover:underline">
                    {t.label}
                  </span>
                  <span className="flex items-baseline gap-[2px]">
                    <span
                      className={cn(
                        "text-[24px] leading-[30px] font-bold",
                        t.todo && t.value === 0
                          ? "text-gray-400"
                          : t.todo
                            ? "text-primary-800"
                            : "text-black",
                      )}
                    >
                      {t.value.toLocaleString()}
                    </span>
                    <span className="text-[14px] font-semibold text-tone-4a5565">
                      {t.unit}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>

      <CollabCalendar today={s.today} />
    </div>
  );
}
