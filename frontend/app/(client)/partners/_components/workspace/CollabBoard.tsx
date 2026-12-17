"use client";

import { Button, Card, Link } from "@heroui/react";
import { type ReactNode } from "react";

import { KakaoChannelAdd } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { LoadingState } from "@/components/common/RouteStates";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { MaskIcon } from "@/components/common/MaskIcon";
import {
  categoryOf,
  diffDays,
  heldSpanOf,
  md,
  recruitBadgeOf,
  recruitKindOf,
  removalDayOf,
  storeInstallLabelOf,
  storeInstallSpanOf,
  todayKst,
  type PreviewCollab,
} from "@/lib/partnersPreview";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { collabToast } from "./collabToast";
import { useCollabCommands, usePartnerWorkspace } from "./partnerState";
import { useProvisionalGate } from "./ProvisionalGate";
import {
  CARD_CLASS,
  EmptyBox,
  LinkCard,
  PageHead,
  PartnerOnly,
  PressCard,
  RECRUIT_TONE,
  RecruitBadge,
  SHADOW_FLOAT,
  SHADOW_LIFT,
  StorePicker,
} from "./workspaceUi";

/*
 * /partners/collabs — 콜라보 참여: 지금 모집 중인 콜라보만(2026-11-09 사용자 — 진행 중 · 확정 요청은 대시보드).
 * 누르면 /partners/collabs/[id] 상세(신청 · 진행 안내함).
 */

/**
 * 콜라보 목록 밖에서 상세를 열 때 붙이는 출발 화면(?from=) — 상세 맨 위 버튼이 "목록으로" 대신 "뒤로가기"가 된다.
 * 값은 돌아갈 기록이 없을 때(새 탭 등) 대신 갈 주소. 알림은 사이드바에서 열려 대시보드로.
 */
export const COLLAB_FROM = {
  dashboard: "/partners/dashboard",
  notifications: "/partners/dashboard",
  history: "/partners/history",
  documents: "/partners/documents",
} as const;
export type CollabFrom = keyof typeof COLLAB_FROM;
export const collabHref = (id: string, from?: CollabFrom) =>
  `/partners/collabs/${id}${from ? `?from=${from}` : ""}`;

/** 콜라보 참여(모집 중 목록) 주소 — 상세의 "목록으로"가 쓴다. */
export function collabListHref(): string {
  return "/partners/collabs";
}

/**
 * 막대 칸 색 — 광고주 일정 달력(advertiser/ScheduleCalendar PHASE_TONE)과 같은 색 계열(범례와 같이 쓴다).
 * 11-26 사용자 "준비기간이랑 구분이 잘 안 돼" → "광고주에게 보이는 일정 색깔과 동일하게".
 *   모집 하늘 · 설치 초록 · 진행 보라(primary-500, 달력과 같음) · 철수 분홍
 * 달력은 글자를 얹는 100 단계 파스텔이지만, 8px 막대에선 빈 막대(준비 기간)와 안 갈려 300 단계로 한층 진하게.
 */
const BAR = {
  recruit: { label: "모집", color: "bg-sky-300 dark:bg-sky-400/70" },
  install: { label: "설치", color: "bg-emerald-300 dark:bg-emerald-400/70" },
  run: { label: "진행", color: "bg-primary-500" },
  removal: { label: "철수", color: "bg-rose-300 dark:bg-rose-400/70" },
} as const;

/**
 * 모집 → (준비) → 설치 → 진행 → 철수를 한 막대에(오늘 위치 포함). 아래 범례로 칸마다 무엇인지 알려 준다.
 * 칸끼리 맞닿는 쪽은 둥글리지 않아 한 줄로 이어 보이고, 떨어진 끝만 둥글다.
 */
export function PeriodBar({
  c,
  today = todayKst(),
}: {
  c: PreviewCollab;
  today?: string;
}) {
  const from = c.recruitStart;
  // 설치 · 철수는 이 매장이 받은 방문 안내(철수 기록)를 따라간다.
  const removal = removalDayOf(c);
  const total = Math.max(1, diffDays(removal, from) + 1);
  const pct = (d: string) =>
    Math.min(100, Math.max(0, (diffDays(d, from) / total) * 100));
  // 설치는 목표 매장 5곳당 하루, 진행 시작 전날까지(11-26 사용자 "5개당 하루씩 추가야" — 상세와 같은 storeInstallSpanOf).
  const { start: installStart, end: installEnd } = storeInstallSpanOf(c);
  const installLabel = storeInstallLabelOf(c);
  const segs = (
    [
      ["recruit", c.recruitStart, c.recruitEnd],
      ["install", installStart, installEnd],
      ["run", c.startDate, c.endDate],
      ["removal", removal, removal],
    ] as const
  ).map(([key, a, b]) => {
    const left = pct(a);
    const right = Math.min(100, pct(b) + 100 / total);
    return { key, left, right };
  });
  // 0.01% 안쪽이면 맞닿은 것으로 본다(날짜를 % 로 바꿀 때 생기는 소수 오차).
  const touches = (x?: { right: number }, y?: { left: number }) =>
    !!x && !!y && y.left <= x.right + 0.01;
  const todayIn = today >= from && today <= removal;
  return (
    <div
      className="flex flex-col gap-[8px]"
      aria-label={`모집 ${md(c.recruitStart)}~${md(c.recruitEnd)}, 설치 ${installLabel}, 진행 ${md(c.startDate)}~${md(c.endDate)}, 철수 ${md(removal)}`}
    >
      {/* "오늘"은 표시 위에 글자로 단다 — 그 자리(14px)를 위에 비워 둔다. */}
      <div
        className={cn(
          "relative h-[8px] rounded-full bg-gray-50",
          todayIn && "mt-[16px]",
        )}
      >
        {segs.map((g, i) => {
          const last = i === segs.length - 1;
          // 하루짜리(설치 · 철수)도 칸으로 보이게 최소 8px. 다음 칸과 맞닿거나 막대 맨 끝이면
          // 오른쪽 끝을 고정해 왼쪽으로 늘린다(맨 끝 칸이 막대 밖으로 삐져나가지 않게).
          const anchorRight = last || touches(g, segs[i + 1]);
          const width = `max(${g.right - g.left}%, 8px)`;
          return (
            <span
              key={g.key}
              className={cn(
                "absolute inset-y-0",
                BAR[g.key].color,
                // 막대 맨 앞(첫 칸 왼쪽) · 맨 끝(마지막 칸 오른쪽)만 둥글게, 나머지 모서리는 반듯하게.
                // 둥근 정도는 막대 높이의 반(4px) — full 은 좁은 칸을 통째로 반원으로 깎는다.
                i === 0 && "rounded-l-[4px]",
                last && "rounded-r-[4px]",
              )}
              style={
                anchorRight
                  ? { right: `${100 - g.right}%`, width }
                  : { left: `${g.left}%`, width }
              }
            />
          );
        })}
        {todayIn && (
          <>
            <span
              title={`오늘 ${md(today)}`}
              className="absolute -top-[3px] h-[14px] w-[2px] -translate-x-1/2 rounded-full bg-gray-900 ring-2 ring-surface"
              style={{ left: `${pct(today)}%` }}
            />
            <span
              aria-hidden
              className="absolute bottom-[calc(100%+5px)] -translate-x-1/2 text-[10px] leading-none font-bold text-gray-900"
              style={{ left: `${pct(today)}%` }}
            >
              오늘
            </span>
          </>
        )}
      </div>
      {/*
       * 범례 — 한 줄에 한 단계씩(색 점 · 이름 · 날짜), 날짜 줄을 맞춘다.
       * 11-26 사용자 "좀 더 보기 편하게, 카드 길어져도 상관없어" — 예전엔 11px 글자가 한 줄로 흘러 꺾였다.
       */}
      <ul className="mt-[4px] flex flex-col gap-[6px] text-[12px] leading-[16px]">
        <LegendItem color={BAR.recruit.color} label="모집">
          {md(c.recruitStart)} ~ {md(c.recruitEnd)}
        </LegendItem>
        <LegendItem color={BAR.install.color} label="설치">
          {installLabel}
        </LegendItem>
        <LegendItem color={BAR.run.color} label="진행">
          {md(c.startDate)} ~ {md(c.endDate)}
        </LegendItem>
        <LegendItem color={BAR.removal.color} label="철수">
          {md(removal)}
        </LegendItem>
      </ul>
    </div>
  );
}

function LegendItem({
  color,
  label,
  children,
}: {
  color: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-center gap-[8px] whitespace-nowrap">
      <span aria-hidden className={cn("size-[8px] shrink-0 rounded-full", color)} />
      <span className="w-[28px] shrink-0 text-gray-500">{label}</span>
      <span className="font-medium text-gray-800">{children}</span>
    </li>
  );
}

/**
 * 모집 중 콜라보 — 마감 D-day · 신청 현황이 먼저 보이는 작은 카드(대시보드 · 콜라보 목록 공용).
 * withPeriod — 콜라보 목록에서는 "진행 ~" 한 줄 대신 기간 막대(모집 · 설치 · 진행 범례)를 보여 준다.
 */
export function RecruitCard({
  c,
  withPeriod = false,
  withAnswer = false,
  from,
  today = todayKst(),
  onLockedPress,
}: {
  c: PreviewCollab;
  withPeriod?: boolean;
  /** 아직 답하지 않은 콜라보면 카드 아래에 참여 · 미참여 버튼(콜라보 목록, 11-30 사용자). */
  withAnswer?: boolean;
  /** 콜라보 목록 밖(대시보드)에서 쓸 때 — 상세 위 버튼이 "뒤로가기"가 된다. */
  from?: CollabFrom;
  today?: string;
  /** 협약 전 · 매장 연결 전 — 상세로 가지 않고 이 함수(안내 창)를 부른다. */
  onLockedPress?: () => void;
}) {
  const kind = recruitKindOf(c, today);
  const tone = RECRUIT_TONE[kind];
  // 미참여로 답한 카드(콜라보 목록) — 아래 줄 "미참여로 답했어요" + 오른쪽 끝 "미참여 취소" 버튼(11-30 사용자).
  const passRow = withAnswer && !onLockedPress && kind === "passed";
  // 배지는 짧게 — "모집 중 · " 없이 D-day 만.
  const left = diffDays(c.recruitEnd, today);
  const badge = kind === "open" ? `D-${left}` : recruitBadgeOf(c, today);
  const cardClass = cn(
    "gap-[12px] p-[18px]",
    kind !== "blocked" && kind !== "passed" && [SHADOW_FLOAT, SHADOW_LIFT],
    tone.card,
  );
  const body = (
    <>
      <div className="flex items-center justify-between gap-[8px]">
        <RecruitBadge kind={kind}>{badge}</RecruitBadge>
        {/* 모집 마감일 — 배지(D-day)와 같은 줄 오른쪽. 시계 아이콘 + "11.12 마감"으로 짧게(진행 기간 · 철수일과 헷갈리지 않게 "마감"). */}
        <span className="flex shrink-0 items-center gap-[4px] text-[12px] text-gray-500">
          <MaskIcon
            src="/icons/clock.svg"
            className="size-[12px] text-gray-400"
          />
          <b className="font-semibold text-gray-700">{md(c.recruitEnd)}</b>
          마감
        </span>
      </div>
      <div
        className={cn(
          "min-w-0",
          (kind === "blocked" || kind === "passed") && "opacity-60",
        )}
      >
        {/* 브랜드 — 작은 브랜드 사진(없으면 기본 C) + 이름. */}
        <span className="flex items-center gap-[6px] text-[12px] font-semibold text-gray-500">
          <BrandAvatar
            src={c.brandImage}
            name={c.brand}
            className="size-[18px] rounded-[6px] text-[12px]"
          />
          {c.brand}
        </span>
        <b className="mt-[6px] block truncate text-[15px] text-gray-900">
          {c.title}
        </b>
        {withPeriod ? (
          <div className="mt-[12px]">
            <PeriodBar c={c} today={today} />
          </div>
        ) : (
          <span className="mt-[2px] flex items-center gap-[4px] text-[12px] text-gray-500">
            <MaskIcon src="/icons/calendar.svg" className="size-[12px]" />
            진행 {md(c.startDate)} ~ {md(c.endDate)}
          </span>
        )}
      </div>
      {/* 참여 매장 수(n / 목표)는 제휴사에게 보이지 않는다(11-26 사용자) — 겹침 · 미참여 안내만 남김. */}
      {(kind === "blocked" || (kind === "passed" && !passRow)) && (
        <div className="mt-auto flex flex-col gap-[6px]">
          {kind === "blocked" ? (
            <span className="text-[12px] break-keep text-gray-500">
              진행 중인 콜라보와 기간 겹침
            </span>
          ) : (
            // 미참여로 답함(11-12). "· 마감 전까지 바꿀 수 있어요"는 뺐다(11-30 사용자 — 대신 목록에선 "미참여 취소" 버튼).
            <span className="text-[12px] break-keep text-gray-500">
              미참여로 답함
            </span>
          )}
        </div>
      )}
    </>
  );
  // 참여 · 미참여 버튼이 붙는 카드 — 버튼은 링크 밖이어야 해서 카드(div) 안에 링크(본문) + 버튼 줄로 나눈다.
  // 미참여로 답한 카드도 같은 틀에 "미참여 취소" 줄(11-30).
  const answerRow =
    withAnswer && !onLockedPress && c.standing === "none" ? (
      <AnswerRow c={c} />
    ) : passRow ? (
      <UnpassRow c={c} />
    ) : null;
  if (answerRow)
    return (
      <Card className={cn(CARD_CLASS, "h-full w-full", cardClass)}>
        <Link
          href={collabHref(c.id, from)}
          aria-label={`${c.brand} ${c.title}`}
          className="-m-[4px] flex h-auto w-auto flex-1 flex-col items-stretch justify-start gap-[12px] rounded-[16px] p-[4px] text-inherit no-underline outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-primary-200"
        >
          {body}
        </Link>
        {answerRow}
      </Card>
    );
  return onLockedPress ? (
    <PressCard
      onPress={onLockedPress}
      label={`${c.brand} ${c.title}`}
      className={cardClass}
    >
      {body}
    </PressCard>
  ) : (
    <LinkCard
      href={collabHref(c.id, from)}
      label={`${c.brand} ${c.title}`}
      className={cardClass}
    >
      {body}
    </LinkCard>
  );
}

/**
 * 모집 카드 아래 참여 · 미참여(11-30 사용자 "여기에 참여, 미참여 버튼을 누를 수 있게 해줘.
 * 버튼을 안 누르면 미응답 처리 된다는 작은 설명도") — 상세 아래 고정 줄과 같은 명령 · 같은 알림 문구.
 * 사업자 인증 전이면 상세처럼 안내 창부터(ProvisionalGate).
 */
/** 참여 · 미참여 답하기 — 카드 아래 줄(AnswerRow)과 목록 한 줄(RecruitRow)이 같이 쓴다. */
function useAnswer(c: PreviewCollab) {
  const commands = useCollabCommands();
  const gate = useProvisionalGate();
  const answer = async (kind: "apply" | "pass") => {
    if (gate.block()) return;
    if (kind === "apply") {
      if (await commands.apply(c.id))
        collabToast.joined("참여했습니다. 광고주가 고르면 확정 요청을 드립니다.");
    } else if (await commands.pass(c.id))
      collabToast.passed("미참여로 답했습니다. 마감 전까지는 참여로 바꿀 수 있습니다.");
  };
  const unpass = async () => {
    if (await commands.unpass(c.id))
      collabToast.undone("미참여를 취소했습니다. 참여 · 미참여를 다시 골라 주시기 바랍니다.");
  };
  return { pending: commands.pending, answer, unpass };
}

function AnswerRow({ c }: { c: PreviewCollab }) {
  const commands = useAnswer(c);
  const { answer } = commands;
  return (
    <div className="mt-auto flex flex-col gap-[8px] border-t border-black/5 pt-[12px] dark:border-white/10">
      <div className="flex gap-[8px]">
        {/* 높이 36px → 곡률 15px. */}
        <Button
          variant="tertiary"
          isDisabled={commands.pending}
          onPress={() => void answer("pass")}
          className="h-[36px] flex-1 rounded-[15px] text-[14px]"
        >
          미참여
        </Button>
        <Button
          variant="primary"
          isDisabled={commands.pending}
          onPress={() => void answer("apply")}
          className="h-[36px] flex-1 rounded-[15px] text-[14px]"
        >
          참여
        </Button>
      </div>
      <p className="text-[12px] leading-[1.5] break-keep text-gray-500">
        {/* 11-30 사용자 "짧고 간결하게" — 예전 "마감까지 누르지 않으면 미응답으로 처리돼요." */}
        마감까지 안 누르면 미응답입니다.
      </p>
    </div>
  );
}

/**
 * 미참여로 답한 카드 아래 줄 — 왼쪽 "미참여로 답했어요", 오른쪽 끝 "미참여 취소"(11-30 사용자).
 * 취소하면 아직 답하지 않은 상태로 돌아가 카드에 참여 · 미참여 버튼이 다시 나온다(서버 unpass, 모집 기간 안에만).
 */
function UnpassRow({ c }: { c: PreviewCollab }) {
  const commands = useAnswer(c);
  return (
    <div className="mt-auto flex items-center justify-between gap-[8px]">
      <span className="text-[12px] break-keep text-gray-500">
        미참여로 답함
      </span>
      {/* 높이 32px → 곡률 13px. */}
      <Button
        size="sm"
        variant="tertiary"
        isDisabled={commands.pending}
        onPress={() => void commands.unpass()}
        className="h-[32px] shrink-0 rounded-[13px] px-[12px] text-[13px] font-semibold"
      >
        미참여 취소
      </Button>
    </div>
  );
}

/** 목록 한 줄의 일정 칸 — 칸 폭을 고정해 줄끼리 날짜가 나란히 선다. 이름표는 글자만(색 점 없음). */
const ROW_PHASES = [
  { key: "recruit", width: "@[880px]:w-[108px]" },
  { key: "install", width: "@[880px]:w-[108px]" },
  { key: "run", width: "@[880px]:w-[108px]" },
  { key: "removal", width: "@[880px]:w-[56px]" },
] as const;

/**
 * 콜라보 참여 목록 한 줄 — 마감(D-day · 마감일) · 브랜드 · 콜라보 이름 · 일정(모집 · 설치 · 진행 · 철수) · 참여 답을 한 줄에.
 * 기간 막대는 없이 날짜만. 줄 전체가 상세로 가는 링크이고(제목 링크의 ::after 를 줄 크기로 넓힘 — 링크는 static 이어야
 * 줄(relative)을 기준으로 잡는다), 답 버튼만 그 위에 올린다. 흐린 줄의 일정 칸은 opacity 로 링크 위에 그려져서 누름을 흘려보낸다.
 * 좁으면(@container 880px 미만) 일정 · 답이 아래 줄로 내려가고, 아주 좁으면 일정이 두 칸씩.
 */
function RecruitRow({ c, today }: { c: PreviewCollab; today: string }) {
  const commands = useAnswer(c);
  const kind = recruitKindOf(c, today);
  const left = diffDays(c.recruitEnd, today);
  const badge = kind === "open" ? `D-${left}` : recruitBadgeOf(c, today);
  const faded = kind === "blocked" || kind === "passed";
  const removal = removalDayOf(c);
  const phaseText: Record<(typeof ROW_PHASES)[number]["key"], string> = {
    recruit: `${md(c.recruitStart)} ~ ${md(c.recruitEnd)}`,
    install: storeInstallLabelOf(c),
    run: `${md(c.startDate)} ~ ${md(c.endDate)}`,
    removal: md(removal),
  };
  return (
    <Card
      className={cn(
        CARD_CLASS,
        "relative flex-row flex-wrap items-center gap-x-[20px] gap-y-[14px] rounded-[20px] px-[18px] py-[16px] @[880px]:flex-nowrap",
        !faded && [SHADOW_FLOAT, SHADOW_LIFT],
        RECRUIT_TONE[kind].card,
      )}
    >
      <div className="flex min-w-[76px] shrink-0 flex-col items-start gap-[5px]">
        <RecruitBadge kind={kind}>{badge}</RecruitBadge>
        <span className="text-[12px] whitespace-nowrap text-gray-500">
          <b className="font-semibold text-gray-700">{md(c.recruitEnd)}</b> 마감
        </span>
      </div>
      <div className={cn("flex min-w-0 flex-1 flex-col gap-[4px]", faded && "opacity-60")}>
        <span className="flex min-w-0 items-center gap-[6px] text-[12px] font-semibold text-gray-500">
          <BrandAvatar
            src={c.brandImage}
            name={c.brand}
            className="size-[18px] shrink-0 rounded-[6px] text-[12px]"
          />
          <span className="truncate">{c.brand}</span>
        </span>
        <Link
          href={collabHref(c.id)}
          aria-label={`${c.brand} ${c.title}`}
          className="static block w-full min-w-0 truncate text-[15px] font-bold text-gray-900 no-underline outline-none after:absolute after:inset-0 after:rounded-[20px] hover:no-underline focus-visible:after:ring-2 focus-visible:after:ring-primary-200"
        >
          {c.title}
        </Link>
      </div>
      <dl
        aria-label="일정"
        className={cn(
          "pointer-events-none order-3 grid basis-full grid-cols-2 gap-x-[16px] gap-y-[10px] border-t border-black/5 pt-[12px] @[520px]:grid-cols-4 @[880px]:order-none @[880px]:flex @[880px]:basis-auto @[880px]:gap-x-[12px] @[880px]:border-t-0 @[880px]:border-l @[880px]:pt-0 @[880px]:pl-[20px] dark:border-white/10",
          faded && "opacity-60",
        )}
      >
        {ROW_PHASES.map((ph) => (
          <div key={ph.key} className={cn("flex min-w-0 flex-col gap-[3px]", ph.width)}>
            <dt className="text-[12px] text-gray-500">{BAR[ph.key].label}</dt>
            <dd className="text-[14px] font-medium whitespace-nowrap text-gray-900">
              {phaseText[ph.key]}
            </dd>
          </div>
        ))}
      </dl>
      <div className="relative z-10 order-4 flex basis-full flex-col gap-[6px] @[880px]:order-none @[880px]:w-[176px] @[880px]:shrink-0 @[880px]:basis-auto">
        {c.standing === "none" ? (
          // 중간 폭은 버튼을 오른쪽에 작게 · 설명은 왼쪽, 휴대폰은 버튼을 꽉 채우고 설명은 아래.
          <div className="flex flex-col gap-[6px] @[520px]:flex-row-reverse @[520px]:items-center @[520px]:justify-between @[880px]:flex-col @[880px]:items-stretch">
            <div className="flex gap-[8px] @[520px]:w-[200px] @[880px]:w-auto">
              {/* 높이 36px → 곡률 15px. */}
              <Button
                variant="tertiary"
                isDisabled={commands.pending}
                onPress={() => void commands.answer("pass")}
                className="h-[36px] flex-1 rounded-[15px] text-[14px]"
              >
                미참여
              </Button>
              <Button
                variant="primary"
                isDisabled={commands.pending}
                onPress={() => void commands.answer("apply")}
                className="h-[36px] flex-1 rounded-[15px] text-[14px]"
              >
                참여
              </Button>
            </div>
            <p className="text-[11px] leading-[1.4] break-keep text-gray-500 @[880px]:text-center">
              마감까지 안 누르면 미응답입니다.
            </p>
          </div>
        ) : kind === "passed" ? (
          <div className="flex items-center justify-between gap-[8px] @[880px]:flex-col @[880px]:items-stretch @[880px]:gap-[6px]">
            <span className="text-[12px] break-keep text-gray-500 @[880px]:text-center">
              미참여로 답함
            </span>
            {/* 높이 32px → 곡률 13px. */}
            <Button
              size="sm"
              variant="tertiary"
              isDisabled={commands.pending}
              onPress={() => void commands.unpass()}
              className="h-[32px] shrink-0 rounded-[13px] px-[12px] text-[13px] font-semibold"
            >
              미참여 취소
            </Button>
          </div>
        ) : kind === "blocked" ? (
          <span className="text-[12px] break-keep text-gray-500 @[880px]:text-center">
            진행 중인 콜라보와 기간 겹침
          </span>
        ) : kind === "applied" ? (
          // 신청한 뒤엔 버튼 자리에 누를 수 없는 연한 회색 "참여 신청함"(버튼 폭 그대로).
          <div className="flex @[520px]:justify-end">
            <Button
              variant="tertiary"
              isDisabled
              className="h-[36px] w-full rounded-[15px] text-[14px] @[520px]:w-[200px] @[880px]:w-full"
            >
              참여 신청함
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function Board() {
  const { state, today, isLoading } = usePartnerWorkspace();
  const nextUi = useUiMode() === "next";
  if (isLoading) return <LoadingState />;
  // 참여 신청한 콜라보도 모집이 끝날 때까지 목록에 남는다.
  const answered = (c: PreviewCollab) =>
    c.standing === "blocked" || c.standing === "passed" || c.standing === "candidate";
  const recruiting = state.collabs
    .filter(
      (c) =>
        categoryOf(c, today) === "recruiting" ||
        (c.standing === "candidate" && today <= c.recruitEnd && !c.recruitClosed),
    )
    .sort(
      (a, b) =>
        // 답할 것 먼저 — 기간 겹침 · 미참여 · 참여 신청한 콜라보는 뒤로.
        Number(answered(a)) - Number(answered(b)) ||
        a.recruitEnd.localeCompare(b.recruitEnd),
    );
  // 지금 잡힌 콜라보 — 확정 요청 · 확정했고 아직 철수 전(방문 안내 · 철수 기록으로 바뀐 날 기준).
  const held = state.collabs
    .filter(
      (c) =>
        (c.standing === "confirmed" || c.standing === "requested") &&
        today <= heldSpanOf(c).end,
    )
    .sort((a, b) => heldSpanOf(a).start.localeCompare(heldSpanOf(b).start))[0];
  const heldSpan = held ? heldSpanOf(held) : null;

  return (
    <div className="flex flex-col gap-[12px] sm:gap-[16px]">
      {/* 모바일은 제목을 감춘다 — 아래 탭 바가 "콜라보 참여"를 켜 보여 준다(대시보드와 같다). */}
      <PageHead title="콜라보 참여" className="max-sm:sr-only" />
      <StorePicker />
      {/*
       * 한 번에 1건 규칙(회색 한 줄) · 지금 잡힌 콜라보(옅은 보라 알약으로 살짝 또렷하게).
       * 모바일은 규칙 문구를 빼고 맨 위에 알약만(11-08 사용자). 잡힌 콜라보가 없으면 모바일은 줄째 감춘다.
       */}
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-[10px] gap-y-[6px] text-[12px] break-keep text-gray-500",
          !held && "max-sm:hidden",
        )}
      >
        <span className="flex items-center gap-[6px] max-sm:hidden">
          <MaskIcon
            src="/icons/info.svg"
            className="size-[13px] shrink-0 text-gray-400"
          />
          진행 기간이 겹치는 콜라보는 한 건만 신청할 수 있습니다.
        </span>
        {held && heldSpan && (
          <Link
            href={collabHref(held.id)}
            aria-label={`지금 잡힌 콜라보 ${held.brand}, ${md(heldSpan.start)} ~ ${md(heldSpan.end)}`}
            className="flex max-w-full items-center gap-[6px] rounded-full bg-primary-50 py-[3px] pr-[10px] pl-[4px] text-[12px] font-medium whitespace-nowrap text-primary-700 no-underline transition-colors hover:bg-primary-100 hover:no-underline"
          >
            <BrandAvatar
              src={held.brandImage}
              name={held.brand}
              className="size-[18px] shrink-0 rounded-full text-[11px]"
            />
            <span className="shrink-0">지금 잡힌 콜라보</span>
            <b className="min-w-0 truncate font-bold text-gray-900">
              {held.brand}
            </b>
            <span
              aria-hidden
              className="h-[10px] w-px shrink-0 bg-primary-200"
            />
            <span className="flex shrink-0 items-center gap-[4px] font-semibold text-gray-700">
              <MaskIcon
                src="/icons/calendar.svg"
                className="size-[12px] text-gray-500 max-sm:hidden"
              />
              {md(heldSpan.start)} ~ {md(heldSpan.end)}
            </span>
          </Link>
        )}
      </div>
      {recruiting.length ? (
        // 한 줄 목록은 새 UI에만 — 지금 UI는 카드 바둑판 그대로.
        nextUi ? (
          <ul className="flex flex-col gap-[10px]">
            {recruiting.map((c) => (
              <li key={c.id} className="@container min-w-0">
                <RecruitRow c={c} today={today} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="grid gap-[12px] md:grid-cols-2 xl:grid-cols-3">
            {recruiting.map((c) => (
              <RecruitCard
                key={c.id}
                c={c}
                withPeriod
                withAnswer
                today={today}
              />
            ))}
          </div>
        )
      ) : (
        <EmptyBox
          icon={
            <MaskIcon src="/icons/face-sleep.svg" className="size-[26px]" />
          }
        >
          <b className="text-gray-700">지금 모집 중인 콜라보 없음</b>새
          모집이 열리면 알려 드립니다.
          <KakaoChannelAdd className="mt-[2px]" />
        </EmptyBox>
      )}
    </div>
  );
}

export function CollabBoard() {
  return (
    <PartnerOnly>
      <Board />
    </PartnerOnly>
  );
}
