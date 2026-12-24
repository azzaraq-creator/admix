"use client";

import { Chip } from "@heroui/react";
import type { ReactNode } from "react";

import {
  checkPhotoOf,
  dow,
  installSpanOf,
  kstStamp,
  md,
  periodDays,
  type PreviewCollab,
  removalDayOf,
  storeInstallSpanOf,
} from "@/lib/partnersPreview";
import { MaskIcon } from "@/components/common/MaskIcon";
import { type BaseItem, ITEM_LABEL } from "@/lib/advertiserPreview";
import { cn } from "@/lib/utils";

/*
 * 콜라보 일정 · 진행 순서 데이터와 확정 내용 — 콜라보 상세(CollabDetail)와 확정서(ConfirmDocModal)가 같이 쓴다.
 * (11-30 확정서도 확정 창과 같은 일정 · 해야 할 일을 보여 주려고 CollabDetail 에서 옮겼다.)
 */

/** 날짜 한 칸 — "01.23 (토)", 요일은 옅게. */
export function DayText({ d }: { d: string }) {
  return (
    <span className="whitespace-nowrap">
      {md(d)} <span className="font-medium text-gray-500">({dow(d)})</span>
    </span>
  );
}

/** 기간 — 하루면 날짜 하나, 아니면 "01.23 (토) ~ 01.24 (일)". */
export function DaySpan({ a, b }: { a: string; b: string }) {
  if (a === b) return <DayText d={a} />;
  return (
    <>
      <DayText d={a} /> <span className="font-medium text-gray-400">~</span>{" "}
      <DayText d={b} />
    </>
  );
}

/** ISO 일시 → KST 날짜 "2026-12-03". */
export const kstDate = (iso: string) =>
  new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 진행 순서 한 줄 — 누가(매장 · admix) · 작은 이름(있으면) · 내용.
 * title · when 이 있으면 진행 순서에서 테두리 칸으로 따로 묶는다(단계 안의 하루 일 — 점검). 확정서엔 안 쓴다.
 */
export type FlowTask = {
  who: "store" | "admix";
  head?: string;
  body: ReactNode;
  title?: string;
  when?: ReactNode;
  /** 본문 아래 작은 풀이(새 UI 진행 순서). */
  note?: string;
};
/** 진행 순서 한 단계 — start · end 가 있으면 오늘과 견줘 지난 · 지금 · 다음을 가린다. */
export type FlowStep = {
  label: string;
  note?: string;
  start?: string;
  end?: string;
  when?: ReactNode;
  /** 날짜가 확정이 아닌 예정(설치 · 철수 — 준비가 빨리 되면 앞당겨지고, 방문 전에 n일 이내로 알려 준다). */
  planned?: boolean;
  tasks: FlowTask[];
};

/**
 * 새 UI 진행 순서 최종 확정 — 첫 줄 아래 확인할 것을 번호 순서로. 넓으면 이름 칸 폭을 맞춰 풀이가 줄마다 같은 자리에서 시작하고,
 * 휴대폰은 이름 아래 풀이(옆에 두면 풀이 칸이 너무 좁다).
 */
function FlowChecks({ lead, rows }: { lead: string; rows: [string, string][] }) {
  return (
    <div className="flex flex-col gap-[10px]">
      <span className="font-semibold text-gray-900">{lead}</span>
      <ol className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-[8px] gap-y-[8px] sm:grid-cols-[18px_auto_minmax(0,1fr)] sm:gap-x-[10px]">
        {rows.map(([label, text], n) => (
          <li key={label} className="contents">
            <span className="mt-[3px] flex size-[18px] items-center justify-center rounded-full bg-gray-200/70 text-[11px] font-bold text-gray-600">
              {n + 1}
            </span>
            <span className="flex min-w-0 flex-col sm:contents">
              <b className="font-semibold whitespace-nowrap text-gray-900">{label}</b>
              <span className="min-w-0 text-gray-600">{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 이름 칩 — 흰 바탕 + 옅은 테두리라 흰 카드(지금 단계) · 회색 카드 어디서나 보인다. 높이 26 → 곡률 9. */
function FlowChip({ icon, children }: { icon?: string; children: ReactNode }) {
  return (
    <span className="flex h-[26px] items-center gap-[5px] rounded-[9px] bg-surface px-[9px] text-[13px] font-semibold whitespace-nowrap text-gray-800 ring-1 ring-gray-200 ring-inset dark:ring-gray-200/60">
      {icon && <MaskIcon src={icon} className="size-[14px] shrink-0 text-gray-500" />}
      {children}
    </span>
  );
}

/** 새 UI 진행 순서 콜라보 진행 단계 — 진행 항목은 이름만 칩으로(자세한 내용은 상세 위 "진행 항목" 칸). */
function ItemNames({ labels }: { labels: string[] }) {
  return (
    <span className="mt-[4px] flex flex-wrap gap-[6px]">
      {labels.map((l) => (
        <FlowChip key={l} icon={runItemIconOf(l)}>
          {l}
        </FlowChip>
      ))}
    </span>
  );
}

/** 기본안마다 아이콘 — 의뢰서 기본안 고르기 타일과 같은 그림. 기본안 이름이 아닌 항목은 목록 아이콘. */
const BASE_ITEM_ICON: Record<BaseItem, string> = {
  promo: "/icons/megaphone.svg",
  consumable: "/icons/stroke-sticker.svg",
  goods: "/icons/gift.svg",
  display: "/icons/box.svg",
  menu: "/icons/stroke-coffee.svg",
  space: "/icons/stroke-store.svg",
};
export const runItemIconOf = (label: string) => {
  const key = (Object.keys(ITEM_LABEL) as BaseItem[]).find((k) => ITEM_LABEL[k] === label);
  return key ? BASE_ITEM_ICON[key] : "/icons/list.svg";
};

/** 시작 전에 끝내 두는 준비 항목 — 포스터 · 안내물 부착. 나머지(샘플링 · 증정 · DP 유지 등)는 진행 중에 한다. */
export const isSetupItem = (i: { label: string }) => i.label.includes("부착");

/** 콜라보 기간 동안 하는 진행 항목(준비 항목 뺀 것) — 새 UI 상세 위 "진행 항목" 칸과 진행 순서 이름 칩이 같이 쓴다. */
export const runItemsOf = (c: PreviewCollab) => c.items.filter((i) => !isSetupItem(i));

/**
 * 모집부터 완료까지 때 순서대로 — 한 단계 안에 매장 줄 먼저, admix 줄 다음. today 를 주면 오늘 점검에 "오늘"을 붙인다.
 * next — 새 UI 진행 순서(FlowTimeline): 설치 단계 맨 앞에 설치 자리 줄(정해졌을 때만), 설치 · 철수 방문은 미리 알려 준다는 말까지.
 */
export function flowStepsOf(
  c: PreviewCollab,
  today?: string,
  opts?: { next?: boolean },
): FlowStep[] {
  const next = !!opts?.next;
  const store = (body: ReactNode, head?: string): FlowTask => ({
    who: "store",
    head,
    body,
  });
  const admix = (body: ReactNode, note?: string): FlowTask => ({ who: "admix", body, note });
  const inst = storeInstallSpanOf(c);
  const due = kstDate(c.confirmDue);
  const checks = c.checks;
  const removal = removalDayOf(c);
  return [
    {
      label: "모집",
      start: c.recruitStart,
      end: c.recruitEnd,
      when: <DaySpan a={c.recruitStart} b={c.recruitEnd} />,
      tasks: [
        store(
          next ? (
            "참여, 미참여 선택"
          ) : (
            "마감까지 참여 · 미참여 응답"
          ),
        ),
      ],
    },
    {
      label: "최종 확정",
      start: due,
      end: due,
      when: (
        <>
          <DayText d={due} /> {kstStamp(c.confirmDue).slice(6)}까지
        </>
      ),
      tasks: [
        store(
          next ? (
            <FlowChecks
              lead="광고주가 매장을 고르면 최종 확정 요청이 옵니다."
              rows={[
                ["일정 확인", "설치부터 철수까지 날짜에 매장 운영이 가능한지 확인"],
                ["매장 상황 확인", "진행 항목과 설치 자리가 매장 상황에 맞는지 확인"],
                ["직접 확정", "문제가 없으면 최종 확정, 어려우면 거절(사유는 선택)"],
              ]}
            />
          ) : (
            "확정 요청이 오면 진행 항목을 보고 직접 확정"
          ),
        ),
      ],
    },
    {
      label: "설치",
      start: inst.start,
      end: inst.end,
      when: <DaySpan a={inst.start} b={inst.end} />,
      planned: true,
      tasks: [
        ...(next && c.space?.trim() ? [store(c.space.trim(), "설치 자리")] : []),
        ...c.items.filter(isSetupItem).map((i) => store(i.note, i.label)),
        ...(c.staffScript
          ? [
              store(
                // 제목 "직원 안내 멘트" + 멘트만 — 말풍선 아이콘은 뺐다(11-30 사용자 "아이콘 빼줘").
                <q className="[quotes:none]">{c.staffScript}</q>,
                "직원 안내 멘트",
              ),
            ]
          : []),
        // "직원용 안내 카드를 출력해 계산대 · 서빙대에 둬요."(직원 안내 멘트가 있으면 붙던 줄)는 뺐다 —
        // 처음 예시 화면 때 코드에 박은 문구라 실제로 하는 일과 상관없이 보였다(11-30 사용자 "이거 빼줘").
        admix(
          "방문 설치",
          next
            ? "준비가 빨리 끝나면 더 일찍 방문할 수 있습니다. 방문 전에 며칠 이내에 갈지 미리 알려 드립니다."
            : undefined,
        ),
      ],
    },
    {
      label: "콜라보 진행",
      note: `${periodDays(c.startDate, c.endDate)}일`,
      start: c.startDate,
      end: c.endDate,
      when: <DaySpan a={c.startDate} b={c.endDate} />,
      tasks: [
        // 할 일(task)이 비면 줄째 뺀다 — 의뢰에서 연 콜라보는 비어 있다(11-26).
        ...(c.task?.trim()
          ? [store(<b className="font-semibold">{c.task}</b>)]
          : []),
        ...(next
          ? runItemsOf(c).length
            ? [
                store(<ItemNames labels={runItemsOf(c).map((i) => i.label)} />, "진행 항목"),
              ]
            : []
          : c.items.filter((i) => !isSetupItem(i)).map((i) => store(i.note, i.label))),
        // 점검은 진행 기간 안의 하루라 따로 단계로 두지 않고 진행 안에 — 점검 날도 진행이 "지금"이다.
        ...(checks.length
          ? [
              {
                ...store(checkPhotoOf(c), "사진 올리기"),
                title: "점검",
                when: (
                  <span className="flex flex-wrap items-center gap-x-[10px] gap-y-[2px]">
                    {checks.map((k) => (
                      <span
                        key={k.date}
                        className="flex items-center gap-[4px] whitespace-nowrap"
                      >
                        {k.day}일차 <DayText d={k.date} />
                        {k.date === today && (
                          <span className="flex h-[18px] items-center rounded-[6px] bg-primary-500 px-[5px] text-[10px] font-bold text-white">
                            오늘
                          </span>
                        )}
                      </span>
                    ))}
                  </span>
                ),
              },
            ]
          : []),
      ],
    },
    {
      label: "철수",
      start: removal,
      end: removal,
      when: <DayText d={removal} />,
      planned: true,
      tasks: [
        admix(
          "남은 물품 모두 회수",
          next ? "방문 전에 며칠 이내에 갈지 미리 알려 드립니다." : undefined,
        ),
      ],
    },
    // 결과 보고서는 브랜드와 admix 사이 일이라 매장 흐름은 완료에서 끝낸다.
    { label: "완료", tasks: [] },
  ];
}

/**
 * 최종 확정 창 일정 — 설치 → 진행 → 철수 세 칸을 점과 선으로 잇는다. 진행만 보라 점 · 진한 글자 + "n일" 칩.
 * 칸이 좁아(휴대폰 약 100px) 요일은 빼고 날짜만 칩 하나에.
 */
export function ConfirmSchedule({
  steps,
}: {
  steps: { label: string; a: string; b: string; days?: number }[];
}) {
  return (
    <ol className="grid grid-cols-3 rounded-[16px] bg-gray-50 px-[2px] pt-[16px] pb-[14px] dark:bg-gray-100">
      {steps.map((st, i) => {
        const main = st.days != null;
        return (
          <li
            key={st.label}
            className="relative flex min-w-0 flex-col items-center gap-[2px] px-[2px] text-center"
          >
            {/* 다음 칸 점까지 잇는 선 — 점 가운데 높이. */}
            {i < steps.length - 1 && (
              <span
                aria-hidden
                className="absolute top-[5px] left-1/2 h-[2px] w-full bg-gray-200"
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative size-[12px] rounded-full ring-[3px] ring-gray-50 dark:ring-gray-100",
                main ? "bg-primary-500" : "bg-gray-300",
              )}
            />
            <span
              className={cn(
                // 높이 20px 고정 — "n일" 칩(20px)이 있는 진행 칸만 날짜 칩이 내려가지 않게.
                "mt-[8px] flex h-[20px] items-center gap-[4px] text-[13px]",
                main ? "font-semibold text-gray-900" : "font-medium text-gray-500",
              )}
            >
              {st.label}
              {main && (
                // 보라 채움 · 흰 글자(11-30 사용자 "Chip이 눈에 잘 안 띄어" — 예전 옅은 보라 바탕). 높이 20 → 곡률 7.
                <Chip
                  size="sm"
                  className="h-[20px] rounded-[7px] bg-primary-500 px-[6px] text-[11px] font-bold text-white"
                >
                  {st.days}일
                </Chip>
              )}
            </span>
            {/* 날짜도 칩(11-30 사용자 "날짜도 Chip으로") — 흰 바탕 + 테두리, 진행만 진한 테두리 · 굵은 글자.
                휴대폰 칸이 약 100px 이라 12px, 넓으면 13px. 높이 26 → 곡률 10. */}
            <Chip
              size="sm"
              variant="soft"
              className={cn(
                "mt-[4px] h-[26px] max-w-full rounded-[10px] border bg-surface px-[7px] text-[12px] whitespace-nowrap sm:px-[9px] sm:text-[13px]",
                main
                  ? "border-gray-300 font-bold text-gray-900"
                  : "border-gray-200 font-semibold text-gray-700",
              )}
            >
              {md(st.a)}
              {st.a !== st.b && (
                <>
                  {" "}
                  <span className="font-medium text-gray-400">~</span>{" "}
                  {md(st.b)}
                </>
              )}
            </Chip>
          </li>
        );
      })}
    </ol>
  );
}

/** 확정 창 · 확정서의 해야 할 일 — 진행 순서에서 모집 · 최종 확정 단계 밖의 매장 줄. */
export function confirmTasksOf(c: PreviewCollab) {
  return flowStepsOf(c)
    .filter((st) => st.label !== "모집" && st.label !== "최종 확정")
    .flatMap((st) => st.tasks.filter((t) => t.who === "store"));
}

/**
 * 확정 내용 — 일정(설치 → 진행 → 철수) + 해야 할 일(번호 | 종류 | 내용).
 * 최종 확정 창과 확정서가 같은 모양을 쓴다(11-30 사용자: 확정서 "확인한 진행 항목 7 / 7"은 "이거 안 했는데! 다른 걸로 대체" —
 * 체크리스트 화면을 없앤 뒤라 확정 때 본 그대로를 남긴다).
 */
export function ConfirmPlan({ c }: { c: PreviewCollab }) {
  const inst = installSpanOf(c);
  const tasks = confirmTasksOf(c);
  return (
    <>
      <ConfirmSchedule
        steps={[
          { label: "설치", a: inst.start, b: inst.end },
          {
            label: "진행",
            a: c.startDate,
            b: c.endDate,
            days: periodDays(c.startDate, c.endDate),
          },
          { label: "철수", a: c.removalDate, b: c.removalDate },
        ]}
      />
      {tasks.length > 0 && (
        <section className="flex flex-col gap-[10px]">
          {/* 제목 옆 개수는 뺐다(11-30 사용자 "이거 빼줘") — 줄 앞 번호로 보인다. */}
          <h3 className="text-[14px] font-bold text-gray-900">
            해야 할 일
          </h3>
          {/* 표처럼 — 번호 | 종류(직원 안내 멘트 · 브랜딩 홍보물 …) | 내용(11-30 사용자 "직원 안내 멘트, 브랜딩 홍보물
              이런 게 앞으로 … 약간 표 형식으로"). 위 · 줄 사이 선은 같은 날 "줄을 빼고, 앞에 숫자를"로 빼고 번호.
              종류 없는 줄은 "할 일". */}
          <ol className="flex flex-col gap-[12px]">
            {tasks.map((t, i) => (
              <li
                key={i}
                className="grid grid-cols-[20px_88px_minmax(0,1fr)] items-start gap-x-[10px] sm:grid-cols-[20px_100px_minmax(0,1fr)]"
              >
                {/* 번호 동그라미 — 내용 첫 줄(15px · 줄 높이 22.5px) 가운데. */}
                <span className="mt-[1px] flex size-[20px] items-center justify-center rounded-full bg-gray-100 text-[11px] font-bold text-gray-600 dark:bg-gray-200">
                  {i + 1}
                </span>
                <span className="pt-[2px] text-[13px] leading-[1.5] font-medium text-gray-500">
                  {t.head ?? "할 일"}
                </span>
                <span className="text-[15px] leading-[1.5] font-semibold text-gray-900">
                  {t.body}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
