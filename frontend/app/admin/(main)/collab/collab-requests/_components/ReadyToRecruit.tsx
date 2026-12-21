"use client";

import { Button } from "@heroui/react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { MaskIcon } from "@/components/common/MaskIcon";
import { useRecruitBoard } from "@/hooks/adminCollab";
import { kstDate, mdw, mdwRange } from "@/lib/advertiserPreview";
import type { RecruitReadyRow } from "@/lib/collabRecruit";
import { cn } from "@/lib/utils";

import { COLLAB_REQUESTS_HREF } from "../../_components/collabStage";
import { BrandThumb } from "../../advertisers/_components/CollabAdvertisersListView";
import { recruitPlanOf, useStartRecruitingFlow } from "./StartRecruiting";

const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * 모집 시작 전 — 광고주가 확정했는데 아직 매장 모집을 열지 않은 의뢰. "콜라보 의뢰" 목록 맨 위에, 있을 때만.
 * 모집을 열면 이 줄은 빠지고 그 콜라보는 "콜라보 진행" 목록 매장 모집 탭으로 간다.
 */
export function ReadyToRecruitPanel() {
  const { data } = useRecruitBoard();
  const flow = useStartRecruitingFlow();
  const ready = data?.ready ?? [];
  if (!ready.length) return flow.dialog;
  return (
    <>
      <AdminPanel title="모집 시작 전" desc={`${ready.length}건`}>
        <ul className="flex flex-col gap-[12px]">
          {ready.map((r) => (
            <ReadyRow
              key={r.id}
              r={r}
              pending={flow.pendingId === r.id}
              onStart={() =>
                r.confirmedAt &&
                void flow.run({
                  id: r.id,
                  createdAt: r.createdAt,
                  confirmedAt: r.confirmedAt,
                  content: r.content,
                })
              }
            />
          ))}
        </ul>
      </AdminPanel>
      {flow.dialog}
    </>
  );
}

/** ISO 시각 → KST "HH:mm". */
const kstHm = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(11, 16);

/**
 * 모집 시작 전 한 장(11-26 사용자: "좀 더 보기 편하게" → "더 보기 편하게 못 바꾸나?" · "최소 매장도 보여줘").
 * 위: 캠페인 · 브랜드 · 문서 번호(누르면 의뢰서) + 모집 시작.
 * 아래: 광고주 확정 · 매장 모집 · 콜라보 진행 · 매장(최소 · 목표)을 같은 크기 흰 칸에 하나씩.
 * 모집 · 진행은 확정 일정으로 센 날짜, 칸 오른쪽 위에 며칠인지. 점 · 선 진행바는 뺐다(11-26 사용자: "맘에 안 들어").
 */
function ReadyRow({
  r,
  pending,
  onStart,
}: {
  r: RecruitReadyRow;
  pending: boolean;
  onStart: () => void;
}) {
  const plan = r.confirmedAt
    ? recruitPlanOf({
        id: r.id,
        createdAt: r.createdAt,
        confirmedAt: r.confirmedAt,
        content: r.content,
      })
    : null;
  const days = (a: string, b: string) => `${dayDiff(a, b) + 1}일`;
  const facts: {
    label: string;
    days?: string;
    value: ReactNode;
    late?: boolean;
  }[] = [
    {
      label: "광고주 확정",
      // 날짜 + 시각(KST)(12-01 사용자 "광고주 확정 일시 뜨게 해줘") — "12.01 (화) 18:34".
      value: r.confirmedAt ? `${mdw(kstDate(r.confirmedAt))} ${kstHm(r.confirmedAt)}` : "-",
    },
    {
      label: "매장 모집",
      days: plan ? days(plan.recruitStart, plan.recruitEnd) : undefined,
      value: plan ? `${mdwRange(plan.recruitStart, plan.recruitEnd)}` : "-",
      late: plan?.late,
    },
    {
      label: "콜라보 진행",
      days: plan ? days(plan.startDate, plan.endDate) : undefined,
      value: plan ? `${mdwRange(plan.startDate, plan.endDate)}` : "-",
    },
    {
      label: "매장",
      value: (
        <>
          <span className="font-normal text-tone-4a5565">
            최소 {r.content.minStores}곳 /{" "}
          </span>
          목표 {r.content.targetStores}곳
        </>
      ),
    },
  ];
  return (
    <li className="flex flex-col gap-[20px] rounded-[12px] bg-gray-50 p-[16px] md:p-[20px]">
      <div className="flex items-center justify-between gap-[12px]">
        {/* 누르면 의뢰서를 새 탭으로 · 캠페인명은 늘 밑줄(12-01 사용자 "새탭으로 열리게 해줘. 그리고 캠페인명에 밑줄"). */}
        <Link
          href={`${COLLAB_REQUESTS_HREF}/${r.id}`}
          target="_blank"
          rel="noreferrer"
          className="flex min-w-0 items-center gap-[12px]"
        >
          <BrandThumb
            brand={{ name: r.brandName, imageUrl: r.brandImageUrl }}
            size={40}
          />
          <span className="flex min-w-0 flex-col gap-[2px]">
            <span className="truncate text-base font-semibold text-black underline underline-offset-2">
              {r.title}
            </span>
            <span className="truncate text-xs text-disabled">
              {r.brandName} · {r.code}
            </span>
          </span>
        </Link>
        <Button
          size="sm"
          variant="primary"
          isPending={pending}
          isDisabled={!plan}
          onPress={onStart}
          className="shrink-0"
        >
          {/* 채운 확성기(11-26 사용자: "아이콘을 fill-megaphone.svg로 바꿔줘"). */}
          <MaskIcon src="/icons/fill-megaphone.svg" className="size-[16px]" />
          모집 시작
        </Button>
      </div>

      {/* 같은 크기 흰 칸 넷(11-26 사용자: 점 · 선 진행바는 "맘에 안 들어") — 넓으면 한 줄, 중간은 둘씩.
          휴대폰은 한 줄에 하나(이름표 왼쪽 · 값 오른쪽) — 두 칸씩이면 날짜가 꺾인다. */}
      <dl className="grid grid-cols-1 gap-[8px] sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div
            key={f.label}
            className="flex min-w-0 items-center justify-between gap-[12px] rounded-[10px] bg-surface px-[14px] py-[12px] sm:flex-col sm:items-stretch sm:justify-start sm:gap-[4px]"
          >
            <dt className="flex shrink-0 items-center gap-[6px] text-xs text-tone-4a5565 sm:justify-between">
              {f.label}
              {f.days && <span className="text-disabled">{f.days}</span>}
            </dt>
            <dd
              className={cn(
                "text-right text-sm font-semibold whitespace-nowrap sm:text-left",
                f.late ? "text-danger" : "text-black",
              )}
            >
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
