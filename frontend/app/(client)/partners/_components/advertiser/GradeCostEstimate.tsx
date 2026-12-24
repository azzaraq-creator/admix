"use client";

import { Button, Popover, Tooltip } from "@heroui/react";
import { Dices, Plus } from "lucide-react";
import { useState } from "react";

import { estimateText, wonText, type StoreRef } from "@/lib/advertiserPreview";
import { closedDaysIn, openPeriodFee } from "@/lib/closedDays";
import { feeOffFor, gradeDayFee, periodFee, storeDayFee, type GradeFees } from "@/lib/collabFee";
import { COLLAB_GRADE_TONE, COLLAB_GRADES, type CollabGrade } from "@/lib/partners";
import { cn } from "@/lib/utils";

/** 나머지 매장 등급 — 칸 번호 → 등급(고르지 않은 칸은 없음). 처음엔 비어 있고, 랜덤 · 전부 S… · 칸 누르기로 채운다. */
export type GradeSim = Record<number, CollabGrade>;

const gradesOf = (sim: GradeSim, count: number): (CollabGrade | null)[] =>
  Array.from({ length: count }, (_, i) => sim[i] ?? null);

/**
 * 의뢰서 예상 비용 — 지정 매장은 매장 유형의 등급 금액, 나머지(최대 집행 매장 수 − 지정 매장)는 고른 등급으로 하루 금액을 더해
 * 진행 일수 · 기간 할인(periodFee)으로 센다. 지정 매장은 기간 중 휴무일만큼 뺀다(closedCut).
 * 등급 없는 지정 매장 · 등급을 안 고른 칸은 금액 협의(negotiable).
 * 서버에 보내는 값(total · preferred · rest · avg · negotiable)과 같은 모양 — avg 는 나머지 매장 평균.
 */
export function gradeEstimateOf(
  preferred: StoreRef[],
  count: number,
  sim: GradeSim,
  days: number,
  /** 나머지 매장 등급 하루 금액 — 맨 앞 매장 유형의 금액(서버), 없으면 기본 금액. */
  base?: GradeFees | null,
  /** 진행 기간 — 있으면 지정 매장의 기간 중 휴무일을 센다. */
  period?: { start: string; end: string },
) {
  const restGrades = gradesOf(sim, Math.max(0, count - preferred.length));
  const prefDay = preferred.reduce((a, s) => a + storeDayFee(s), 0);
  const restDay = restGrades.reduce((a, g) => a + (g ? gradeDayFee(g, base) : 0), 0);
  // 지정 매장 휴무일 — 기간 금액에서 그 날만큼 뺀다(등급 없는 매장은 금액 협의라 빼지 않는다).
  const closed = preferred.reduce(
    (a, s) => {
      if (!s.grade || !days || !period) return a;
      const n = closedDaysIn(s.closed, period.start, period.end).length;
      const fee = storeDayFee(s);
      return { days: a.days + n, cut: a.cut + periodFee(fee, days) - openPeriodFee(fee, days, n) };
    },
    { days: 0, cut: 0 },
  );
  const total = periodFee(prefDay + restDay, days) - closed.cut;
  const pref = periodFee(prefDay, days) - closed.cut;
  const rest = restGrades.length;
  return {
    total,
    closedDays: closed.days,
    preferred: pref,
    rest,
    avg: rest ? Math.round((total - pref) / rest) : 0,
    negotiable: preferred.filter((s) => !s.grade).length + restGrades.filter((g) => !g).length,
    restGrades,
    dayTotal: prefDay + restDay,
  };
}

function GradeTile({ grade, className }: { grade: CollabGrade; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-bold leading-none text-white",
        COLLAB_GRADE_TONE[grade],
        className,
      )}
    >
      {grade}
    </span>
  );
}

/**
 * 의뢰서 매장 모집 단계의 예상 비용 — 최대 집행 매장 수를 적기 전엔 안내만. 적으면 지정 매장(매장 등급 그대로, 바꿀 수 없음)
 * 뒤에 나머지 칸이 비어 나오고, 랜덤 · 전부 S/A/B/C · 칸 누르기로 등급을 정해 등급별 하루 금액 × 진행 일수로 센다.
 * 보내는 예상 비용 · 확인 창도 같은 값(gradeEstimateOf).
 */
export function GradeCostEstimate({
  count,
  days,
  preferred,
  sim,
  onChange,
  makeExtra = false,
  base,
  period,
}: {
  /** 최대 집행 매장 수 — 0(안 적음)이면 안내만. */
  count: number;
  /** 진행 일수 — 아직 안 골랐으면 0(하루 기준). */
  days: number;
  preferred: StoreRef[];
  sim: GradeSim;
  onChange: (next: GradeSim) => void;
  /** admix 제작 대행 항목이 있으면 별도 견적 줄. */
  makeExtra?: boolean;
  /** 나머지 매장 등급 하루 금액(원) — 맨 앞 매장 유형의 금액. */
  base?: GradeFees | null;
  /** 진행 기간 — 지정 매장 휴무일을 센다. */
  period?: { start: string; end: string };
}) {
  const [open, setOpen] = useState<number | null>(null);
  const est = gradeEstimateOf(preferred, count, sim, days, base, period);
  const off = days ? feeOffFor(days) : 0;

  const pick = (i: number, g: CollabGrade) => {
    onChange({ ...sim, [i]: g });
    setOpen(null);
  };
  // 나머지 칸 전부 — 랜덤은 칸마다 S · A · B · C 중 하나.
  const fillAll = (g: CollabGrade | "random") =>
    onChange(
      Object.fromEntries(
        Array.from({ length: est.rest }, (_, i) => [
          i,
          g === "random" ? COLLAB_GRADES[Math.floor(Math.random() * COLLAB_GRADES.length)] : g,
        ]),
      ),
    );
  // 바탕 없는 흰 버튼 + 회색 테두리(회색 바탕은 등급 칸 · 고르는 칸에만).
  const fillButton =
    "h-[32px] min-w-0 shrink-0 gap-[5px] rounded-[11px] border-gray-200 bg-surface px-[10px] text-[12px] font-semibold text-gray-700 data-[hovered=true]:bg-gray-50";

  if (!count)
    return (
      <div className="flex flex-col gap-[10px] border-t border-gray-200 pt-[18px] sm:col-span-2">
        <h3 className="text-[15px] font-bold text-gray-900">예상 비용</h3>
        <p className="rounded-[14px] border border-dashed border-gray-300 px-[14px] py-[18px] text-center text-[13px] break-keep text-gray-500">
          최대 집행 매장 수를 입력하면 매장 등급을 골라 예상 비용을 확인할 수 있습니다.
        </p>
      </div>
    );

  return (
    <div className="flex flex-col gap-[14px] border-t border-gray-200 pt-[18px] sm:col-span-2">
      <div className="flex flex-wrap items-end justify-between gap-x-[12px] gap-y-[8px]">
        <div className="flex min-w-0 flex-col gap-[2px]">
          <h3 className="text-[15px] font-bold text-gray-900">예상 비용</h3>
          <p className="text-[12px] break-keep text-gray-500">칸을 누르면 등급을 직접 고를 수 있습니다.</p>
        </div>
        {est.rest > 0 && (
          <div className="flex flex-wrap items-center gap-[6px]">
            <Button size="sm" variant="outline" onPress={() => fillAll("random")} className={fillButton}>
              <Dices aria-hidden className="size-[14px]" />
              랜덤
            </Button>
            {COLLAB_GRADES.map((g) => (
              <Button key={g} size="sm" variant="outline" aria-label={`전부 ${g}등급`} onPress={() => fillAll(g)} className={fillButton}>
                전부
                <GradeTile grade={g} className="size-[16px] rounded-[5px] text-[10px]" />
              </Button>
            ))}
          </div>
        )}
      </div>

      <ul aria-label="매장 등급" className="flex flex-wrap items-center gap-[6px]">
        {/* 지정 매장 — 매장 등급(없으면 "-"), 바꿀 수 없다. 이름은 마우스를 올리면. */}
        {preferred.map((s) => (
          <li key={s.id}>
            <Tooltip delay={200} closeDelay={0}>
              <Tooltip.Trigger
                tabIndex={0}
                aria-label={`지정 매장 ${s.name} ${s.grade ? `${s.grade}등급` : "등급 미정"}`}
                className="flex rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
              >
                {s.grade ? (
                  <GradeTile grade={s.grade} className="size-[32px] rounded-[10px] text-[13px]" />
                ) : (
                  <span className="inline-flex size-[32px] items-center justify-center rounded-[10px] border border-gray-300 bg-surface text-[13px] font-bold text-gray-400">
                    -
                  </span>
                )}
              </Tooltip.Trigger>
              <Tooltip.Content placement="top" className="whitespace-nowrap">
                지정 매장 · {s.name}
              </Tooltip.Content>
            </Tooltip>
          </li>
        ))}
        {preferred.length > 0 && est.rest > 0 && <li aria-hidden className="mx-[4px] h-[22px] w-px bg-gray-300" />}
        {est.restGrades.map((g, i) => (
          <li key={i}>
            <Popover isOpen={open === i} onOpenChange={(o) => setOpen(o ? i : null)}>
              {/* 안 고른 칸은 점선 테두리 + "+". */}
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label={g ? `나머지 ${i + 1}번째 매장 ${g}등급, 등급 바꾸기` : `나머지 ${i + 1}번째 매장 등급 고르기`}
                className={cn(
                  "size-[32px] min-w-0 rounded-[10px] p-0 text-[13px] font-bold",
                  g
                    ? cn("text-white data-[hovered=true]:opacity-85", COLLAB_GRADE_TONE[g])
                    : "border border-dashed border-gray-300 text-gray-400 data-[hovered=true]:border-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-gray-600",
                )}
              >
                {g ?? <Plus aria-hidden className="size-[14px]" />}
              </Button>
              <Popover.Content placement="top" className="rounded-[14px]">
                <Popover.Dialog aria-label={`나머지 ${i + 1}번째 매장 등급 고르기`} className="flex gap-[4px] p-[6px]">
                  {COLLAB_GRADES.map((x) => (
                    <Button
                      key={x}
                      size="sm"
                      variant="ghost"
                      onPress={() => pick(i, x)}
                      className={cn(
                        "flex h-auto min-w-0 flex-col gap-[4px] rounded-[10px] px-[8px] py-[6px] data-[hovered=true]:bg-gray-100",
                        x === g && "bg-gray-100",
                      )}
                    >
                      <GradeTile grade={x} className="size-[24px] rounded-[8px] text-[12px]" />
                      <span className="text-[11px] font-medium text-gray-600">{gradeDayFee(x, base) / 10_000}만 원</span>
                    </Button>
                  ))}
                </Popover.Dialog>
              </Popover.Content>
            </Popover>
          </li>
        ))}
      </ul>

      {/* 등급별 풀이 — 고르는 칸이 아니라 바탕 없이 세로선으로만 나눈다(휴대폰은 두 칸씩). 곳 수 · 금액을 굵게. */}
      <dl className="grid grid-cols-2 gap-y-[12px] sm:grid-cols-4">
        {COLLAB_GRADES.map((g) => {
          // 고른 매장은 그 매장 유형의 금액, 나머지 칸은 기본 금액 — 금액이 섞이면 "× 금액"은 뺀다.
          const fees = [
            ...preferred.filter((s) => s.grade === g).map(storeDayFee),
            ...est.restGrades.filter((x) => x === g).map(() => gradeDayFee(g, base)),
          ];
          const n = fees.length;
          const unit = !n ? gradeDayFee(g, base) : fees.every((f) => f === fees[0]) ? fees[0] : null;
          return (
            <div
              key={g}
              className={cn(
                "flex flex-col gap-[4px] border-l border-gray-200 px-[14px] first:border-l-0 first:pl-0 max-sm:[&:nth-child(3)]:border-l-0 max-sm:[&:nth-child(3)]:pl-0",
                !n && "opacity-40",
              )}
            >
              <dt className="flex items-center gap-[6px]">
                <GradeTile grade={g} className="size-[18px] rounded-[6px] text-[11px]" />
                <b className="text-[14px] font-bold text-gray-900">{n}곳</b>
                {unit != null && <span className="text-[12px] text-gray-500">× {unit / 10_000}만 원</span>}
              </dt>
              <dd className="text-[17px] leading-[24px] font-extrabold text-gray-900">
                {wonText(fees.reduce((a, f) => a + f, 0))}
              </dd>
            </div>
          );
        })}
      </dl>

      <div className="flex items-end justify-between gap-[12px] border-t border-dashed border-gray-300 pt-[12px]">
        {/* 등급을 하나도 안 정했으면 풀이 줄 없이 오른쪽 안내만. */}
        <span className={cn("flex flex-col gap-[1px] text-[12px] text-gray-600", !est.dayTotal && "invisible")}>
          <span>
            하루 {wonText(est.dayTotal)}
            {days ? ` × ${days}일` : ""}
          </span>
          {off > 0 && <b className="font-bold text-primary-600 dark:text-primary-300">{off}% 할인 적용</b>}
          {est.closedDays > 0 && <span>지정 매장 휴무 {est.closedDays}일 제외</span>}
          {!days && <span className="font-medium text-gray-700">일정 선택 후 기간 금액</span>}
          {est.negotiable > 0 && <span>등급 미정 {est.negotiable}곳은 금액 협의</span>}
          {makeExtra && <span>admix 제작 대행은 별도 견적</span>}
        </span>
        {/* 등급을 하나도 안 정했으면 금액 대신 안내. */}
        {est.dayTotal ? (
          <strong aria-live="polite" className="text-[24px] leading-none font-extrabold text-gray-900">
            {estimateText(est.total, est.negotiable)}
          </strong>
        ) : (
          <span aria-live="polite" className="text-[13px] font-medium text-gray-500">
            등급을 고르면 금액이 나옵니다.
          </span>
        )}
      </div>
    </div>
  );
}
