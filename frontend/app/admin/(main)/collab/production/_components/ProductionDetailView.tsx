"use client";

import { Button, Chip } from "@heroui/react";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import { useAdminCollab } from "@/hooks/adminCollab/queries";
import { useAdminDeals, useAdminProduction } from "@/hooks/collabContract";
import { dotDateTime } from "@/lib/adminCollab";
import { todayKst } from "@/lib/partnersPreview";

import { collabHref } from "../../_components/collabStage";
import { CollabPageHead, CollabSection, DayText, dayDiff } from "../../_components/collabUi";
import { BrandThumb } from "../../advertisers/_components/CollabAdvertisersListView";
import {
  PRODUCTION_HREF,
  PRODUCTION_STATE_COLOR,
  PRODUCTION_STATE_LABEL,
  makeQuantity,
  productionStateOf,
  productionTabOf,
} from "./makeState";
import { installLabel } from "./makeUi";
import { ProductionItems } from "./ProductionItems";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/**
 * 제작 과정 상세 — 콜라보 하나의 admix 제작. 위에 한눈에 보는 다섯 칸(설치 · 입금 · 진행 · 수량 · 제작비),
 * 아래에 항목마다 시작 · 시안 · 과정 · 완료 네 칸.
 */
export function ProductionDetailView({ id }: { id: string }) {
  const router = useRouter();
  const collabQ = useAdminCollab(id);
  const prodQ = useAdminProduction(id);
  const { data: deals } = useAdminDeals();
  const c = collabQ.data;
  const v = prodQ.data;
  if (collabQ.isLoading || prodQ.isPending) return <LoadingState />;
  if (!c || !v)
    return (
      <div className="flex flex-col items-center gap-[12px] py-[80px]">
        <p className="text-sm text-disabled">제작 기록을 찾을 수 없습니다.</p>
        <Button variant="tertiary" onPress={() => router.push(PRODUCTION_HREF)}>
          목록
        </Button>
      </div>
    );

  const current = v.items.filter((it) => it.current);
  const doneCount = current.filter((it) => it.doneAt).length;
  const state = productionStateOf(current, v.paidAt, c.proceededAt);
  // 뒤로가기는 이 콜라보가 있는 목록 탭으로.
  const tab = productionTabOf(current, c.phase);
  const dueDate = deals?.items.find((d) => d.collabId === id)?.payment.dueDate;
  const qty = makeQuantity(c);
  const costs = current.filter((it) => it.cost != null);
  const costSum = costs.reduce((n, it) => n + (it.cost ?? 0), 0);

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <Link
        href={tab === "todo" ? PRODUCTION_HREF : `${PRODUCTION_HREF}?tab=${tab}`}
        className="flex w-fit items-center gap-[2px] text-sm font-medium text-tone-4a5565 hover:text-black"
      >
        <ChevronLeft className="size-[16px]" />
        admix 제작
      </Link>

      <CollabPageHead
        title={
          <span className="flex items-center gap-[12px]">
            <BrandThumb brand={{ name: c.brandName, imageUrl: c.brandImageUrl }} size={44} />
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium text-disabled">{c.brandName}</span>
              <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
                {c.title}
                <Chip size="sm" variant="soft" color={PRODUCTION_STATE_COLOR[state]}>
                  {PRODUCTION_STATE_LABEL[state]}
                </Chip>
              </span>
            </span>
          </span>
        }
      >
        {/* 계약 · 입금은 콜라보 상세 계약 · 준비 탭에서. 흰 바탕 · 테두리 없이(콜라보 상세 "수정"과 같은 모양). */}
        <Button
          size="sm"
          variant="outline"
          onPress={() => router.push(collabHref(id, "prepare"))}
          className="border-0 [--button-bg:var(--color-surface)]"
        >
          콜라보 상세
        </Button>
      </CollabPageHead>

      {/* 한눈에 — 대시보드 숫자 칸과 같은 모양(이름 → 큰 값 → 작은 설명), 칸 사이는 옅은 세로선. */}
      <AdminPanel contentClassName="gap-0">
        <dl className="grid grid-cols-2 gap-y-[16px] md:flex md:divide-x md:divide-gray-100">
          <Stat
            label="설치"
            value={tab === "done" ? <DayText d={v.installDate} /> : installLabel(dayDiff(todayKst(), v.installDate))}
            sub={
              tab === "done" ? (
                "설치 날짜"
              ) : (
                <>
                  <DayText d={v.installDate} /> 설치
                </>
              )
            }
          />
          <Stat
            label="입금"
            value={v.paidAt ? "완료" : state === "unpaid" ? "대기" : "확정 전"}
            muted={!v.paidAt}
            sub={
              v.paidAt ? (
                `${dotDateTime(v.paidAt).slice(5)} 확인`
              ) : state === "unpaid" ? (
                dueDate ? (
                  <>
                    <DayText d={dueDate} />까지
                  </>
                ) : (
                  "계약서를 보내면 기한이 생깁니다"
                )
              ) : (
                "진행 확정 뒤 계약서 · 입금"
              )
            }
          />
          <Stat
            label="진행"
            value={
              <>
                {doneCount}
                <span className="text-[16px] font-semibold text-tone-4a5565"> / {current.length}</span>
              </>
            }
            sub={
              v.doneAt
                ? `${dotDateTime(v.doneAt).slice(5)} 모두 완료`
                : v.startedAt
                  ? `${dotDateTime(v.startedAt).slice(5)} 시작`
                  : "항목 완료"
            }
          />
          <Stat label="수량" value={qty.text} sub={`${qty.basis} 매장`} />
          {costs.length > 0 && (
            <Stat label="제작비" value={won(costSum)} sub={`항목 ${costs.length}개`} />
          )}
        </dl>
      </AdminPanel>

      <CollabSection title="제작 과정">
        <ProductionItems collabId={id} v={v} />
      </CollabSection>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  muted = false,
}: {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  /** 아직 아닌 값(입금 대기 · 확정 전)은 회색. */
  muted?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[4px] md:px-[20px] md:first:pl-0 md:last:pr-0">
      <dt className="text-[13px] font-medium text-tone-4a5565">{label}</dt>
      <dd className={muted ? "text-[22px] leading-[28px] font-bold text-gray-400" : "text-[22px] leading-[28px] font-bold text-black"}>
        {value}
      </dd>
      <dd className="truncate text-[12px] font-medium text-tone-4a5565">{sub}</dd>
    </div>
  );
}
