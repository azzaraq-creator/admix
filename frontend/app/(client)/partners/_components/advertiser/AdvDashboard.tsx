"use client";

import { Button, Link } from "@heroui/react";
import { ArrowRight, Plus } from "lucide-react";
import { useRouter } from "next/navigation";

import { BrandAvatar } from "@/components/common/BrandAvatar";
import { MaskIcon } from "@/components/common/MaskIcon";
import { SquareCheck } from "@/components/common/SquareCheck";
import { LoadingState } from "@/components/common/RouteStates";
import {
  PREVIEW_TODAY,
  diffDays,
  md,
  periodDays,
} from "@/lib/partnersPreview";
import {
  BOARD_STEPS,
  boardStepOf,
  canConfirmProceed,
  contractStepOf,
  isUnderwayStep,
  endOfDay,
  kstDate,
  mdw,
  paymentOf,
  phaseOf,
  progressAtOf,
  reportsOf,
  scheduleOf,
  stageOf,
  statsOf,
  todoOf,
  type AdvCollab,
  type BoardStep,
} from "@/lib/advertiserPreview";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { LifeSteps, PeriodTicket } from "../workspace/CollabDetail";
import {
  ADV_LOCK_COPY,
  PROFILE_BIZ_HREF,
  useAdvBizLock,
} from "../workspace/ProvisionalGate";
import {
  EmptyBox,
  LinkCard,
  PageHead,
  PanelCard,
  SHADOW_FLOAT,
  SHADOW_LIFT,
  SectionHead,
  StatusChip,
} from "../workspace/workspaceUi";
import { useBrandCollabs } from "./advBrandSelect";
import { useAdvServerSync } from "./advStore";
import {
  ADV_FIND_HREF,
  InfoChip,
  useNewRequestStart,
  MoreLink,
  advCollabHref,
} from "./advUi";

/*
 * /partners/dashboard (광고주) — 의뢰 및 매장 모집 · 확인할 일 · 진행 중 콜라보(admix 대화는 11-09에 없앴다).
 * 관심 매장은 대시보드에 두지 않는다(11-11 사용자: "대시보드에서 관심 매장 안 뜨게") — 왼쪽 메뉴 "관심 매장"에서만 본다.
 * 프로토타입 "내 콜라보" 첫 화면을 제휴사 대시보드 모양(구역 머리 · 유리 카드)으로 옮겼다.
 * 맨 위 숫자 4칸(확인할 일 · 모집·확정 · 진행 · 완료)은 단계 칸으로 바꿨다(11-09 사용자: 의뢰 검토 중 ·
 * 매장 모집 · 매장 검토 · 진행 확정 대기 · 준비 · 진행 중을 대시보드에서 보이게). 같은 날 이름을 "의뢰 및 매장 모집"으로("매장 정보"가 애매해서 바꿈),
 * 칸은 앞 네 단계만(준비 · 진행 중은 "진행 중인 콜라보"에), 흰 바탕 없이 단계 머리 아래 카드만 두었다(11-09 사용자).
 */

/** 확인할 일 종류 이름 — 줄 오른쪽 작은 칩. */
export const TODO_LABEL = {
  proceed: "진행 확정",
  // 진행 확정 뒤 계약서(110, 12-01).
  contract: "계약서",
  decide: "진행 방법",
  review: "신청 매장 검토",
  pay: "입금",
  report: "보고서",
  returned: "기획안 확인",
  change: "대체 매장",
} as const;

/** 할 일이 급한 순서 — 진행 확정 · 입금 · 보완 요청이 먼저. */
const TODO_ORDER = ["proceed", "contract", "pay", "change", "returned", "decide", "review", "report"] as const;

export function todosOf(collabs: AdvCollab[]) {
  return collabs
    .map((c) => ({ c, todo: todoOf(c) }))
    .filter((x): x is { c: AdvCollab; todo: NonNullable<ReturnType<typeof todoOf>> & { kind: keyof typeof TODO_LABEL } } => !!x.todo?.kind)
    .filter((x) => !(x.todo.until && PREVIEW_TODAY > x.todo.until))
    .sort((a, b) => TODO_ORDER.indexOf(a.todo.kind) - TODO_ORDER.indexOf(b.todo.kind));
}

const untilText = (until: string) => (until === PREVIEW_TODAY ? "오늘까지 표시" : `${mdw(until)}까지 표시`);

/** D-n — 오늘이면 "오늘", 지났으면 빈칸. */
const dDay = (date: string) => {
  const n = diffDays(date, PREVIEW_TODAY);
  return n > 0 ? `D-${n}` : n === 0 ? "오늘" : "";
};

/** 단계 칸 카드 아래 한 줄 — 그 칸 안에서 어디쯤인지(모집 마감 · 신청 · 확정 수 · 입금 기한).
 *  모집 중은 글 한 줄 대신 마감 칩 + 신청 막대(recruit, 11-30 사용자 "마감을 Chip으로, 신청 1/10은 다른 UI로"). */
function boardNoteOf(
  c: AdvCollab,
  step: BoardStep,
): {
  text: string;
  warn?: boolean;
  recruit?: { due: string; applied: number; target: number };
  /** 새 UI 매장 검토 칸 — 모집 칸처럼 칩(검토 · 확정 남은 날) + 확정 막대(목표 대비, 확정 요청 보낸 곳은 옅게). */
  confirm?: ProgressNoteProps;
  /** 새 UI — text 대신 할 일(main) + 회색 칩(note). */
  split?: { main: string; note: string };
} {
  const s = scheduleOf(c);
  const p = phaseOf(s);
  const st = statsOf(c);
  switch (step) {
    case "request":
      return c.status === "returned"
        ? c.plan
          ? { text: "admix 기획안 확인" }
          : { text: "보완 요청 받음", warn: true }
        : { text: "admix 검토 중" };
    case "recruit":
      return p === "upcoming"
        ? { text: `${md(s.noticeDate)} 모집 시작` }
        : {
            text: `마감 ${dDay(s.recruitEnd)} · 신청 ${st.applied}/${c.targetStores}`,
            recruit: { due: dDay(s.recruitEnd), applied: st.applied, target: c.targetStores },
          };
    case "review": {
      const due = p === "review" ? dDay(s.reviewEnd) : dDay(s.confirmDue);
      const confirm: ProgressNoteProps = {
        chip: due ? `${p === "review" ? "검토" : "확정"} ${due}` : undefined,
        label: "확정",
        value: st.confirmed,
        pending: st.requested,
        target: c.targetStores,
      };
      return p === "review"
        ? { text: `신청 ${st.applied}곳 · 검토 ${dDay(s.reviewEnd)}`, confirm }
        : { text: `매장 확정 중 · ${st.confirmed}/${st.selected}곳`, confirm };
    }
    case "proceed": {
      if (canConfirmProceed(c))
        return {
          text: `확정 ${st.confirmed}곳 · 진행 확정 필요`,
          split: { main: "진행 확정 필요", note: `매장 ${st.confirmed}곳 확정` },
        };
      const pay = paymentOf(c, endOfDay(PREVIEW_TODAY));
      if (pay === "overdue") return { text: "입금 기한 지남 · 위약금", warn: true };
      // 계약서(110) — admix 준비 중 · 보낼 차례 · admix 확인 중.
      if (pay === "contract" && c.billing) {
        const step = contractStepOf(c.billing);
        return step === "sign"
          ? { text: "계약서 발송 필요", warn: true }
          : { text: step === "review" ? "admix 계약서 확인 중" : "admix 계약서 준비 중" };
      }
      if (pay === "awaiting" && c.billing) return { text: `${md(kstDate(c.billing.dueAt))}까지 입금`, warn: true };
      return { text: "admix 확인 중" };
    }
    default:
      // 준비 · 진행 중은 칸이 없다("진행 중인 콜라보" 카드).
      return { text: stageOf(c).label };
  }
}

type ProgressNoteProps = {
  chip?: string;
  label: string;
  value: number;
  /** 막대에 옅게 더 칠할 수 — 확정 요청을 보내고 답을 기다리는 곳. */
  pending?: number;
  target: number;
};

/** 모집 중 카드 아래 — 마감 칩(D-day) + 신청 막대(목표 대비, 넘으면 꽉 참). 칩 · 막대는 은은하게 보라 한 가지. */
function RecruitNote({ due, applied, target }: { due: string; applied: number; target: number }) {
  return <ProgressNote chip={`마감 ${due}`} label="신청" value={applied} target={target} />;
}

/** 칩 + 이름 + 막대 + 수/목표 — 모집 칸(신청)과 새 UI 매장 검토 칸(확정)이 같이 쓴다. */
function ProgressNote({ chip, label, value, pending = 0, target }: ProgressNoteProps) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  const pendingPct = target > 0 ? Math.min(100, ((value + pending) / target) * 100) : 0;
  // 새 UI는 한 줄(18px)로 — 다른 카드의 상태 줄과 높이를 맞춰 "없음" 칸과 카드 높이가 같다. 지금 UI는 칩 · 막대 두 줄.
  const nextUi = useUiMode() === "next";
  return (
    <span className={nextUi ? "flex h-[18px] min-w-0 items-center gap-[6px]" : "mt-[4px] flex flex-col gap-[8px]"}>
      {chip && (
        <StatusChip
          tone="purple"
          className={nextUi ? "h-[18px] rounded-[6px] px-[6px] text-[10px]" : "self-start"}
        >
          {chip}
        </StatusChip>
      )}
      <span
        className={cn(
          "flex items-center text-[11px] text-gray-500",
          nextUi ? "min-w-0 flex-1 gap-[6px]" : "gap-[8px]",
        )}
        aria-label={`목표 ${target}곳 중 ${label} ${value}곳${pending ? `, 답을 기다리는 곳 ${pending}곳` : ""}`}
      >
        <span aria-hidden className="shrink-0">{label}</span>
        <span aria-hidden className="relative h-[4px] min-w-0 flex-1 overflow-hidden rounded-full bg-gray-100">
          {pending > 0 && (
            <span className="absolute inset-y-0 left-0 rounded-full bg-primary-200 dark:bg-primary-500/40" style={{ width: `${pendingPct}%` }} />
          )}
          <span className="absolute inset-y-0 left-0 rounded-full bg-primary-500" style={{ width: `${pct}%` }} />
        </span>
        <span aria-hidden className="shrink-0">
          <b className="font-bold text-gray-900">{value}</b>/{target}
        </span>
      </span>
    </span>
  );
}

/**
 * 의뢰 및 매장 모집 — 의뢰 검토 → 매장 모집 → 매장 검토 → 진행 확정 네 단계, 단계마다 머리(막대 · 번호 · 이름 · 건수)
 * 아래에 그 단계 콜라보 카드를 쌓는다. 흰 바탕 상자 없이 화면 바탕 위에 바로 둔다(11-09 사용자).
 * 머리 막대: 콜라보가 있으면 보라, 그중 광고주가 확인할 일이 있으면 주황, 비었으면 회색.
 * 넓은 화면은 한 줄 4칸, 그보다 좁으면(모바일 포함) 2칸 × 2줄.
 */
function StageBoard({ collabs }: { collabs: AdvCollab[] }) {
  const nextUi = useUiMode() === "next";
  const steps = BOARD_STEPS.map((step) => ({
    ...step,
    items: collabs
      .filter((c) => boardStepOf(c) === step.id)
      .sort((a, b) => a.startDate.localeCompare(b.startDate)),
  }));
  return (
    <ol className="grid grid-cols-2 gap-x-[12px] gap-y-[24px] lg:grid-cols-4 lg:gap-x-[16px]">
      {steps.map((step, i) => {
        const attention = step.items.some((c) => todoOf(c)?.kind);
        return (
          <li key={step.id} className="flex min-w-0 flex-col gap-[10px]">
            <span
              aria-hidden
              className={cn(
                "h-[3px] rounded-full",
                attention ? "bg-amber-400" : step.items.length ? "bg-primary-500" : "bg-gray-200",
              )}
            />
            <span className="flex items-baseline justify-between gap-[6px] px-[2px]">
              <span className="flex min-w-0 items-baseline gap-[6px]">
                <small className="text-[12px] font-bold text-gray-400">{i + 1}</small>
                <span className="truncate text-[14px] font-bold text-gray-800">{step.label}</span>
              </span>
              <b
                aria-label={`${step.items.length}건`}
                className={cn(
                  "text-[17px] leading-none font-extrabold",
                  step.items.length ? "text-gray-900" : "text-gray-300",
                )}
              >
                {step.items.length}
              </b>
            </span>
            {step.items.length ? (
              <ul className="flex flex-col gap-[8px]">
                {step.items.map((c) => {
                  const note = boardNoteOf(c, step.id);
                  const todo = todoOf(c)?.kind;
                  return (
                    <li key={c.id}>
                      <Link
                        href={advCollabHref(c.id, "dashboard")}
                        aria-label={`${c.brand} ${c.title} ${stageOf(c).label}`}
                        className={cn(
                          "relative flex w-full flex-col items-stretch gap-[4px] rounded-[16px] bg-surface px-[12px] py-[11px] text-left no-underline ring-1 ring-gray-100 hover:no-underline dark:ring-gray-200",
                          SHADOW_FLOAT,
                          SHADOW_LIFT,
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-[6px] pr-[10px]">
                          <BrandAvatar
                            src={c.brandImage}
                            name={c.brand}
                            className="size-[20px] rounded-[7px] border border-gray-200 bg-surface text-[11px]"
                          />
                          <span className="truncate text-[11px] font-semibold text-gray-500">{c.brand}</span>
                        </span>
                        <b title={c.title} className="truncate text-[13px] font-bold text-gray-900">{c.title}</b>
                        {note.recruit ? (
                          <RecruitNote {...note.recruit} />
                        ) : nextUi && note.confirm ? (
                          <ProgressNote {...note.confirm} />
                        ) : nextUi && note.split ? (
                          // 한 줄(18px) — 모집 · 검토 칸 칩과 같은 크기라 카드 높이가 같다.
                          <span className="flex h-[18px] min-w-0 items-center gap-[6px]">
                            <span className="truncate text-[12px] font-semibold text-gray-800">{note.split.main}</span>
                            <InfoChip className="h-[18px] rounded-[6px] px-[6px] text-[10px]">{note.split.note}</InfoChip>
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "truncate text-[12px]",
                              note.warn ? "font-semibold text-red-500" : "text-gray-500",
                            )}
                          >
                            {note.text}
                          </span>
                        )}
                        {todo && (
                          <span
                            aria-label="확인할 일 있음"
                            className="absolute top-[12px] right-[12px] size-[7px] rounded-full bg-amber-400"
                          />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              // 높이는 콜라보 카드와 같게 — 위아래 여백 22 + 브랜드 줄 20 + 제목 19.5 + 상태 18 + 사이 8.
              <span className="flex h-[87.5px] items-center justify-center rounded-[16px] border border-dashed border-gray-200 text-[12px] text-gray-400">
                없음
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** 진행 중 카드 — 브랜드 · 제목 · 기간 · 진행 흐름(설치 → 중간 1~3 → 결과, 끝난 칸은 progressAtOf). */
function RunningCard({ c }: { c: AdvCollab }) {
  const stage = stageOf(c);
  const reports = reportsOf(c);
  const at = progressAtOf(c);
  const total = periodDays(c.startDate, c.endDate);
  const day = diffDays(PREVIEW_TODAY, c.startDate) + 1;
  const confirmed = c.entries.filter((e) => e.status === "confirmed").length;
  return (
    <LinkCard
      href={advCollabHref(c.id, "dashboard")}
      label={`${c.brand} ${c.title} ${stage.label}`}
      className={cn(
        "gap-[16px] p-[18px] sm:p-[22px]",
        "shadow-[0_2px_8px_rgba(16,24,40,0.05),0_20px_48px_rgba(16,24,40,0.09)]",
        SHADOW_LIFT,
      )}
    >
      {/* 모바일은 칩 줄을 맨 위로 — 브랜드 · 제목 옆에 두면 좁아 꺾였다. */}
      <div className="flex items-start gap-[12px] max-sm:flex-col-reverse">
        <div className="flex min-w-0 flex-1 items-center gap-[12px]">
          <BrandAvatar
            src={c.brandImage}
            name={c.brand}
            className="size-[44px] rounded-[14px] border border-gray-200 bg-surface text-[24px]"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
            <span className="flex items-center gap-[6px] text-[12px] font-semibold whitespace-nowrap text-gray-500">
              <span className="truncate">{c.brand}</span>
              <span aria-hidden className="h-[10px] w-px shrink-0 bg-gray-200" />
              확정 매장 {confirmed}곳
            </span>
            <b className="truncate text-[16px] text-gray-900">{c.title}</b>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-[8px]">
          <StatusChip tone={stage.tone}>{stage.label}</StatusChip>
          {day >= 1 && day <= total && (
            <span className="flex h-[22px] items-center rounded-[8px] bg-gray-100 px-[8px] text-[12px] font-bold text-gray-700">
              {day}일차 / {total}일
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <PeriodTicket start={c.startDate} end={c.endDate} />
        <span className="text-[12px] text-gray-500">
          {todoOf(c)?.text}
        </span>
      </div>
      <LifeSteps
        steps={reports.map((r) => ({
          label: r.kind === "install" ? "설치" : r.label.replace("중간 보고 ", "중간 ").replace(" 보고서", ""),
          date: md(r.date),
        }))}
        at={at}
      />
    </LinkCard>
  );
}

function Overview() {
  const router = useRouter();
  // 새 콜라보 의뢰 — 브랜드가 없으면 먼저 등록 안내(11-11 사용자).
  const newRequest = useNewRequestStart();
  // 사이드바에서 고른 브랜드 것만(11-12 사용자) — "모든 브랜드"면 전부.
  const collabs = useBrandCollabs();
  // 서버에 보낸 의뢰를 합친다 — 다른 탭 · 다시 로그인해도 보이게(11-12).
  const synced = useAdvServerSync();
  const todos = todosOf(collabs);
  const nextUi = useUiMode() === "next";
  // 진행 중인 콜라보 = 입금을 마친 준비 · 진행 단계(위 네 칸과 겹치지 않게 boardStepOf 로 나눈다).
  const running = collabs
    .filter((c) => isUnderwayStep(boardStepOf(c)))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const boardIds = new Set(BOARD_STEPS.map((step) => step.id));
  const live = collabs.filter((c) => {
    const step = boardStepOf(c);
    return step !== null && boardIds.has(step);
  });

  if (!synced && !collabs.length) return <LoadingState />;

  return (
    <div className="flex flex-col gap-[32px] sm:gap-[44px]">
      {newRequest.dialog}
      <section className="flex flex-col gap-[16px]">
        <SectionHead icon="/icons/layer.svg" title="의뢰 및 매장 모집" count={live.length} />
        <StageBoard collabs={collabs} />
        <div className="flex gap-[8px] sm:hidden">
          <Button onPress={newRequest.start} className="h-[44px] flex-1 rounded-[19px] font-bold">
            <Plus className="size-[16px]" />
            새 콜라보 의뢰
          </Button>
          <Button
            variant="tertiary"
            onPress={() => router.push(ADV_FIND_HREF)}
            className="h-[44px] flex-1 rounded-[19px] font-semibold"
          >
            <MaskIcon src="/icons/store.svg" className="size-[16px]" />
            매장 찾기
          </Button>
        </div>
      </section>

      {/* 확인할 일 — 진행 확정 · 입금 · 보완 요청처럼 광고주가 눌러야 다음 단계로 가는 일. */}
      <section className="flex flex-col gap-[16px]">
        <SectionHead icon="/icons/ringing.svg" title="확인할 일" count={todos.length} />
        {todos.length ? (
          <PanelCard className={cn("gap-0 p-[6px]", SHADOW_FLOAT)}>
            <ul className="flex flex-col">
              {todos.map(({ c, todo }, i) => (
                <li
                  key={c.id}
                  // 새 UI는 구분선 위아래로 여백 — 누를 때 회색 바탕이 선에 붙지 않게.
                  className={cn(i > 0 && "border-t border-gray-100", i > 0 && nextUi && "mt-[6px] pt-[6px]")}
                >
                  <Link
                    href={advCollabHref(c.id, "dashboard")}
                    className="flex w-full items-center gap-[12px] rounded-[18px] px-[12px] py-[12px] no-underline transition-colors hover:bg-gray-50 hover:no-underline"
                  >
                    <BrandAvatar
                      src={c.brandImage}
                      name={c.brand}
                      className="size-[36px] rounded-[12px] border border-gray-200 bg-surface text-[20px]"
                    />
                    {/* 어느 콜라보 일인지 — 캠페인명을 할 일 앞에 회색으로(새 UI는 위 줄에 따로). 브랜드는 화면 읽기 도구에만. */}
                    <span className={cn("flex min-w-0 flex-1 flex-col", nextUi ? "gap-[4px]" : "gap-[2px]")}>
                      <span className="sr-only">{c.brand}</span>
                      {nextUi ? (
                        <>
                          <span className="truncate text-[12px] leading-[1.4] font-medium text-gray-500">{c.title}</span>
                          <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
                            {todo.warn && (
                              <StatusChip tone="red" className="h-[20px] rounded-[7px] px-[7px] text-[11px]">
                                {todo.warn.label}
                              </StatusChip>
                            )}
                            <b className="text-[14px] leading-[1.45] font-semibold break-keep text-gray-900">
                              {todo.warn ? todo.warn.rest : (todo.brief ?? todo.text)}
                            </b>
                            {todo.note && <InfoChip>{todo.note}</InfoChip>}
                            {todo.until && <InfoChip>{untilText(todo.until)}</InfoChip>}
                          </span>
                        </>
                      ) : (
                        <>
                          <b className="text-[14px] leading-[1.45] font-semibold break-keep text-gray-900">
                            <span className="text-gray-500">{c.title} · </span>
                            {todo.text}
                          </b>
                          {todo.until && <InfoChip className="self-start">{untilText(todo.until)}</InfoChip>}
                        </>
                      )}
                    </span>
                    <StatusChip
                      tone={todo.kind === "returned" && !c.plan ? "red" : todo.kind === "report" ? "green" : "amber"}
                      className="max-sm:hidden"
                    >
                      {TODO_LABEL[todo.kind]}
                    </StatusChip>
                    <ArrowRight className="size-[16px] shrink-0 text-gray-400" />
                  </Link>
                </li>
              ))}
            </ul>
          </PanelCard>
        ) : (
          // 아이콘 = 종(stroke-notification)에 face-sleep 의 zZ 를 얹은 것.
          <EmptyBox icon={<MaskIcon src="/icons/stroke-notification-sleep.svg" className="size-[26px]" />}>
            <b className="text-gray-700">지금 확인할 일 없음</b>
          </EmptyBox>
        )}
      </section>

      <section className="flex flex-col gap-[16px]">
        <SectionHead
          icon="/icons/stroke-clap.svg"
          title="진행 중인 콜라보"
          more={<MoreLink href="/partners/collabs?tab=running">전체 보기</MoreLink>}
        />
        {running.length ? (
          <div className="flex flex-col gap-[12px]">
            {running.map((c) => (
              <RunningCard key={c.id} c={c} />
            ))}
          </div>
        ) : (
          <EmptyBox icon={<MaskIcon src="/icons/face-sleep.svg" className="size-[26px]" />}>
            <b className="text-gray-700">진행 중인 콜라보 없음</b>
            입금을 마친 콜라보가 준비 · 설치에 들어가면 이곳에 보입니다.
            {/* 빈 칸 아래 새 콜라보 의뢰(11-11 사용자 — 머리 오른쪽 버튼을 없애며 여기로). 모바일은 위 "의뢰 및 매장 모집"
                아래에 같은 버튼이 있어 PC 에서만. */}
            <Button
              onPress={newRequest.start}
              className="mt-[8px] h-[42px] rounded-[18px] px-[18px] font-bold max-sm:hidden"
            >
              <Plus className="size-[16px]" />
              새 콜라보 의뢰
            </Button>
          </EmptyBox>
        )}
      </section>
    </div>
  );
}

export function AdvDashboard() {
  return (
    <div className="flex flex-1 flex-col gap-[16px] sm:gap-[24px]">
      {/* 머리 오른쪽 "매장 찾기 · 새 콜라보 의뢰" 버튼은 11-11 사용자가 없앴다(PC) — 매장 찾기는 왼쪽 메뉴,
          새 콜라보 의뢰는 "진행 중인 콜라보"가 비었을 때 그 칸 아래에. */}
      <PageHead title="대시보드" className="max-sm:sr-only" />
      <BizNotice />
      <Overview />
    </div>
  );
}

/**
 * 사업자등록증 승인 전 광고주 — 대시보드 맨 위 안내(11-17 사용자: "사업자등록증 승인 받을 경우에만 콜라보를 진행할 수 있다고 안내").
 * 흰 카드 한 장 — 아이콘 · 지금 상태 · 승인을 받으면 할 수 있는 것, 오른쪽에 할 일 버튼(내 정보의 사업자등록증 칸).
 */
function BizNotice() {
  const router = useRouter();
  const lock = useAdvBizLock();
  if (!lock) return null;
  const copy = ADV_LOCK_COPY[lock];
  return (
    <PanelCard
      className={cn(
        "flex-row items-center gap-[14px] p-[16px] max-sm:flex-col max-sm:items-stretch sm:p-[20px]",
        SHADOW_FLOAT,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-[12px]">
        {/* 점선으로 비어 있는 체크(SquareCheck 아직 칸 — 아직 승인 전, 11-17 사용자). */}
        <span className="flex size-[40px] shrink-0 items-center justify-center rounded-[14px] bg-primary-50">
          <SquareCheck on={false} label="승인 전" className="size-[18px] text-primary-400" />
        </span>
        <div className="flex min-w-0 flex-col gap-[3px]">
          <p className="text-[15px] font-bold break-keep text-gray-900">{copy.title}</p>
          <p className="text-[13px] leading-[1.6] break-keep text-gray-600">{copy.body}</p>
        </div>
      </div>
      <Button
        onPress={() => router.push(PROFILE_BIZ_HREF)}
        className="h-[42px] shrink-0 rounded-[18px] px-[18px] font-bold max-sm:w-full"
      >
        {copy.action}
      </Button>
    </PanelCard>
  );
}
