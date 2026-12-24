"use client";

import {
  Accordion,
  Button,
  Card,
  Chip,
  Label,
  Link,
  Modal,
  Separator,
  Tabs,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  FileText,
  Package,
  Plus,
  Trash2,
  CircleCheck,
  TriangleAlert,
} from "lucide-react";
import { useQueries } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
} from "react";

import { KakaoChannelAdd } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { ImageLightbox } from "@/components/common/ImageLightbox";
import { LoadingState } from "@/components/common/RouteStates";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { CALL_FAB_AVOID } from "@/components/common/CallFab";
import { MaskIcon } from "@/components/common/MaskIcon";
import { SquareCheck } from "@/components/common/SquareCheck";
import { useMe } from "@/hooks/auth";
import {
  partnersApi,
  partnersKeys,
  useSelectedPartnerStore,
} from "@/hooks/partners";
import { TOAST_TIMEOUT } from "@/hooks/useSonner";
import {
  STEP_LABEL,
  activityOf,
  addDays,
  benefitWhenOf,
  categoryOf,
  checkPhotoOf,
  chipOf,
  confirmItemsOf,
  diffDays,
  dow,
  dueStepOf,
  installSpanOf,
  storeInstallSpanOf,
  kstStamp,
  doneByText,
  md,
  nextActionOf,
  periodDays,
  removalDayOf,
  stepDoneOf,
  STORE_ACT_LABEL,
  todayKst,
  type PhotoStep,
  type PreviewCollab,
  type PreviewPhoto,
  type Tone,
} from "@/lib/partnersPreview";
import { type BaseItem, ITEM_HINT, ITEM_LABEL } from "@/lib/advertiserPreview";
import { storeContractPath } from "@/lib/collabContract";
import { visitWithinDays, type VisitNotice } from "@/lib/collabVisit";
import { mediaSrc } from "@/lib/media";
import { MARKETING_ANCHOR } from "@/lib/partners";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { COLLAB_FROM, collabListHref, type CollabFrom } from "./CollabBoard";
import {
  ConfirmPlan,
  DaySpan,
  flowStepsOf,
  kstDate,
  runItemIconOf,
  runItemsOf,
  type FlowTask,
} from "./collabFlow";
import { ConfirmDocModal } from "./ConfirmDocModal";
import { StoreContractSignedRow } from "./StoreContractCard";
import { useCollabCommands, usePartnerWorkspace } from "./partnerState";
import {
  BIZ_LOCK_COPY,
  PROFILE_BIZ_HREF,
  useBizLock,
  useOpenProvisionalGateOnMount,
  type BizLock,
} from "./ProvisionalGate";
import { collabToast } from "./collabToast";
import { markCollabSeen } from "./seenActivity";
import {
  GLASS_CARD,
  PanelCard,
  PartnerOnly,
  SectionHead,
  VIEWING_STORE_LABEL,
} from "./workspaceUi";
import { ModalKind } from "@/components/common/ModalKind";

/*
 * /partners/collabs/[id] — 콜라보 상세(프로토타입의 기획 보기 · 진행 안내함 흉내).
 * 위에서부터 모양이 다른 칸으로 나눈다 — 브랜드 사진 · 제목(바탕 위) → 지금 상황(상태 색 카드 + 진행 흐름)
 * → 진행 안내함(확정 매장만, 흰 카드) → 콜라보 내용(누가 무엇을: 매장이 할 일 · admix가 해줘요 · 받는 것 → 일정 → 참여 안내 회색 상자).
 * 단계마다 아래 고정 줄에 버튼 하나(신청 · 최종 확정 · 사진 올리기 · 재입고 요청).
 * 누른 결과는 서버에 남는다(069, 고른 매장 기준 — partnerState). 문의 탭(대화)은 없앴다(2026-11-09 사용자). 화면은 모두 HeroUI 컴포넌트.
 */

// "자료" 탭은 뺐다(11-30 사용자 "일단 자료 탭을 없애줘") — 어드민에서 자료를 보낼 길이 없어 고정 문구만 있었다.
type InboxTab = "checklist" | "notices";

/**
 * 진행 체크리스트 날짜 칸 — 달력처럼 두 줄(날짜 굵게 / 요일 작게)로 표시 옆에 세운다. 알약·괄호 없이.
 * 사진 낼 날이 지났으면 주황, 끝난 줄은 흐리게, 오늘이면 요일 대신 "오늘".
 */
function DateCol({
  date,
  state,
}: {
  date: string;
  state: "done" | "due" | "todo";
}) {
  return (
    <time dateTime={date} className="flex w-[42px] shrink-0 flex-col">
      <span
        className={cn(
          "text-[14px] leading-[20px] font-bold",
          state === "due"
            ? "text-warning"
            : state === "done"
              ? "text-gray-400"
              : "text-gray-900",
        )}
      >
        {md(date)}
      </span>
      <span
        className={cn(
          "text-[12px] leading-[18px]",
          state === "due" ? "font-semibold text-warning" : "text-gray-400",
        )}
      >
        {date === todayKst() ? "오늘" : `${dow(date)}요일`}
      </span>
    </time>
  );
}

/**
 * 진행 체크리스트 한 줄 — [표시] [날짜 칸(날짜 / 요일)] | [제목 / 설명] [버튼(세로 가운데)].
 * 표시: 끝남 초록 square-check · 사진 낼 차례 주황 camera.svg · 아직 회색 점선 네모.
 * 표시(18px)는 첫 두 줄(20 + 18 = 38px) 가운데에 — 위 여백 10px. 사진 줄이 붙어 길어져도 두 줄 기준 그대로.
 */
function CheckRow({
  date,
  title,
  who,
  state,
  action,
  last = false,
  strongWho = false,
  chip,
  aside,
  children,
}: {
  date: string;
  title: string;
  /** 제목 옆(점검 n일차 칩 · 설치 방문 일시). */
  chip?: ReactNode;
  who: string;
  state: "done" | "due" | "todo";
  action?: ReactNode;
  last?: boolean;
  /** 점검 줄의 촬영 조건 — 매장이 지켜야 해서 한 단계 진하고 크게. */
  strongWho?: boolean;
  /** 오른쪽, 버튼 앞(올린 사진). */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li>
      <div className="flex items-start gap-[10px] py-[14px] sm:gap-[12px]">
        {state === "due" ? (
          <span role="img" aria-label="사진 낼 차례" className="mt-[10px] flex">
            <MaskIcon
              src="/icons/camera.svg"
              className="size-[18px] text-amber-500"
            />
          </span>
        ) : (
          <SquareCheck
            on={state === "done"}
            label={state === "done" ? "끝남" : "아직"}
            className="mt-[10px]"
          />
        )}
        <DateCol date={date} state={state} />
        {/* 날짜 칸과 내용 사이 가는 세로선. */}
        <div className="flex min-w-0 flex-1 flex-col border-l border-gray-100 pl-[10px] sm:pl-[12px]">
          <span className="flex flex-wrap items-center gap-x-[6px] gap-y-[2px]">
            <b className="text-[14px] leading-[20px] text-gray-900">{title}</b>
            {chip}
          </span>
          <small
            className={cn(
              "max-sm:break-keep",
              strongWho
                ? "text-[13px] leading-[20px] text-gray-700"
                : "text-[12px] leading-[18px] text-gray-500",
            )}
          >
            {who}
          </small>
          {children}
        </div>
        {(aside || action) && (
          <div className="flex shrink-0 items-center gap-[8px] self-center">
            {aside}
            {action}
          </div>
        )}
      </div>
      {!last && <Separator />}
    </li>
  );
}

/** 체크리스트 제목 옆 칩 — 높이 20 → 곡률 7. 방문 일시는 옅은 보라에 한 단계 크게(22 → 곡률 8). */
function RowChip({
  tone = "gray",
  children,
}: {
  tone?: "gray" | "primary";
  children: ReactNode;
}) {
  return (
    <Chip
      size="sm"
      variant="soft"
      className={cn(
        "shrink-0 font-semibold",
        tone === "primary"
          ? "h-[22px] rounded-[8px] bg-primary-50 px-[7px] text-[12px] text-primary-600"
          : "h-[20px] rounded-[7px] bg-gray-100 px-[6px] text-[11px] text-gray-600",
      )}
    >
      {children}
    </Chip>
  );
}

/** 설치 · 철수 방문 안내 — 제목 옆 "3일 이내 방문 예정" 칩. */
function VisitChip({ v }: { v: VisitNotice }) {
  // 휴대폰은 제목 아래 줄로(basis-full).
  return (
    <span className="flex items-center max-sm:basis-full max-sm:pt-[2px]">
      <RowChip tone="primary">{visitWithinDays(v)}일 이내 방문 예정</RowChip>
    </span>
  );
}

/** 매장이 한 점검 단계에 올릴 수 있는 사진 수(서버 STORE_PHOTOS_PER_STEP). */
const STORE_PHOTOS_PER_STEP = 10;

/** 사진 한 장의 상태 — 크게 볼 때 아래 글로. */
const photoStatus = (p: PreviewPhoto) =>
  p.by === "admix"
    ? "admix 촬영"
    : p.published
      ? "admix 확인 완료"
      : "제출함 · admix 확인 중";

/**
 * 체크리스트 한 단계의 사진 — 줄 오른쪽에 작은 사진(셋까지, 휴대폰은 하나, 넘으면 +n).
 * 누가 찍었는지 · 올린 때는 눌러서 크게 볼 때 아래 글로.
 */
function StepPhotos({
  title,
  photos,
  onDelete,
}: {
  title: string;
  photos: PreviewPhoto[];
  /** 매장이 올린 검토 전 사진 지우기(크게 볼 때 캡션 옆 버튼) — 없으면 버튼을 안 그린다. */
  onDelete?: (photoId: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = photos.filter((p) => p.thumb);
  const head = shown.slice(0, 3);
  const more = shown.length - head.length;
  if (!head.length) return null;
  return (
    <span className="flex items-center gap-[6px]">
      {head.map((p, i) => (
        <Button
          key={p.id ?? `${p.step}-${i}`}
          variant="ghost"
          aria-label={`${title} 사진 크게 보기`}
          onPress={() => setOpen(i)}
          className={cn(
            "relative size-[44px] min-w-0 overflow-hidden rounded-[10px] p-0",
            i > 0 && "max-sm:hidden",
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- 올린 사진(/uploads/collab/…) 작은 미리보기 */}
          <img src={mediaSrc(p.thumb ?? "")} alt="" className="size-full object-cover" />
          {i === head.length - 1 && more > 0 && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[12px] font-semibold text-white max-sm:hidden">
              +{more}
            </span>
          )}
          {i === 0 && shown.length > 1 && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[12px] font-semibold text-white sm:hidden">
              +{shown.length - 1}
            </span>
          )}
        </Button>
      ))}
      {open !== null && (
        <ImageLightbox
          images={shown.map((p) => p.thumb ?? "")}
          initialIndex={open}
          captionAt="bottom"
          captions={shown.map((p) => (
            <span key={p.id ?? p.at} className="flex items-center gap-[6px]">
              {/* 높이 28 → 곡률 11. 검은 바탕 위라 닫기 · 넘기기 버튼과 같은 흰 유리. */}
              <Chip
                size="sm"
                variant="soft"
                className="h-[28px] rounded-[11px] bg-white/15 px-[10px] text-[13px] font-medium text-white backdrop-blur-sm"
              >
                <b className="font-semibold">{photoStatus(p)}</b>
                <span className="text-white/75">
                  · {p.byName && `${p.byName} · `}
                  {kstStamp(p.at)}
                </span>
              </Chip>
              {onDelete && p.id && p.by === "cafe" && !p.published && (
                <DeletePhotoButton
                  onDelete={async () => {
                    if (await onDelete(p.id!)) setOpen(null);
                  }}
                />
              )}
            </span>
          ))}
          onClose={() => setOpen(null)}
        />
      )}
    </span>
  );
}

/** 크게 보기 캡션 옆 "지우기" — 한 번 누르면 "정말 지울까요?"로 바뀌고 한 번 더 눌러야 지운다(3초 지나면 되돌림). */
function DeletePhotoButton({ onDelete }: { onDelete: () => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <Button
      size="sm"
      variant="ghost"
      isPending={busy}
      onPress={async () => {
        if (!armed) return setArmed(true);
        setBusy(true);
        await onDelete();
        setBusy(false);
        setArmed(false);
      }}
      // 높이 28 → 곡률 11(옆 칩과 같다).
      className={cn(
        "h-[28px] gap-[4px] rounded-[11px] px-[10px] text-[13px] font-semibold text-white backdrop-blur-sm",
        armed
          ? "bg-red-500 data-[hovered=true]:bg-red-600"
          : "bg-white/15 data-[hovered=true]:bg-white/30",
      )}
    >
      <Trash2 className="size-[14px]" />
      {armed ? "정말 지우시겠습니까?" : "지우기"}
    </Button>
  );
}

/** 역할 카드 안 한 줄 — 앞에 작은 점(dotClassName 으로 첫 줄 가운데에 맞춘다, 기본은 14px 글자). */
export function RoleItem({
  dotClassName = "mt-[9px]",
  children,
}: {
  dotClassName?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-[10px]">
      <span
        aria-hidden
        className={cn(
          "size-[5px] shrink-0 rounded-full bg-gray-400",
          dotClassName,
        )}
      />
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/**
 * 일정 머리 오른쪽 진행 기간 — 한 줄 알약 [11.03 (화)] ─ 12일 ─ [11.14 (토)] (높이 30px → 곡률 12px).
 * 처음엔 시작·종료 글자를 단 두 줄 표였는데 "너무 크다"(11-08 사용자)고 해서 줄였다.
 * 다크 모드의 "n일" 알약은 진한 보라가 튀어 옆 날짜가 묻혀 보여 옅은 보라 바탕 + 연보라 글자로(11-08 사용자).
 * (11-08 사용자: "진행 2026.08.18 — 08.29 · 12일" 한 줄 글자는 성의 없어 보인다.)
 */
export function PeriodTicket({ start, end }: { start: string; end: string }) {
  const day = (d: string) => (
    <span>
      {md(d)} <span className="font-medium text-gray-500">({dow(d)})</span>
    </span>
  );
  return (
    <div
      aria-label={`진행 ${md(start)}부터 ${md(end)}까지 ${periodDays(start, end)}일`}
      className="flex h-[30px] items-center gap-[8px] rounded-[12px] bg-gray-50 px-[12px] text-[13px] font-semibold text-gray-900 ring-1 ring-gray-100"
    >
      {day(start)}
      <span aria-hidden className="flex items-center">
        <span className="h-[1.5px] w-[10px] bg-primary-200" />
        <span className="flex h-[18px] items-center rounded-[6px] bg-primary-500 px-[6px] text-[11px] font-bold text-white dark:bg-primary-100 dark:text-primary-700">
          {periodDays(start, end)}일
        </span>
        <span className="h-[1.5px] w-[10px] bg-primary-200" />
      </span>
      {day(end)}
    </div>
  );
}

/**
 * 콜라보 내용 맨 위 한눈에 — 진행 기간 · 설치 자리 · 받는 것 세 가지만 크게. 넓으면 세 칸을 세로 선으로, 좁으면 가로 선으로 나눈다.
 * (11-30 사용자 "콜라보 내용을 보기 쉽게, 읽히기 쉽게 … 구조도 바뀌어도 돼" — 예전엔 받는 것이 오른쪽 좁은 칸에 따로.
 * 같은 날 "7일 동안"은 "Chip으로" → 날짜 옆 "7일" 칩.)
 */
function CollabGlance({ c }: { c: PreviewCollab }) {
  const benefit = c.benefit?.trim();
  const facts: { label: string; value: ReactNode; sub?: string }[] = [
    {
      label: "진행 기간",
      value: (
        <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
          <span>
            <DaySpan a={c.startDate} b={c.endDate} />
          </span>
          {/* 높이 22 → 곡률 8. */}
          <Chip
            size="sm"
            variant="soft"
            className="h-[22px] shrink-0 rounded-[8px] bg-surface px-[7px] text-[12px] font-bold text-gray-700"
          >
            {periodDays(c.startDate, c.endDate)}일
          </Chip>
        </span>
      ),
    },
    { label: "설치 자리", value: c.space?.trim() || null },
    {
      label: "받는 것",
      value: benefit || null,
      sub: benefit ? benefitWhenOf(c) : undefined,
    },
  ];
  return (
    // 흰 카드 대신 옅은 회색 판 — 아래 진행 순서(흰 카드)와 갈린다(11-30 사용자 "전체적으로 너무 하얘!" → 회색 판 →
    // "다양하게"로 하늘 판 → "이거 색깔 없는 게 나을 듯!"로 다시 회색). 색은 진행 순서의 보라(admix · 지금)에만.
    <PanelCard className="grid gap-0 border-transparent bg-gray-100 px-[18px] py-[4px] backdrop-blur-none hover:border-transparent sm:grid-cols-3 sm:px-0 sm:py-[20px] dark:border-transparent dark:hover:border-transparent">
      {facts.map((f) => (
        <div
          key={f.label}
          className="flex min-w-0 flex-col gap-[4px] border-gray-200 py-[14px] not-first:border-t sm:px-[24px] sm:py-[2px] sm:not-first:border-t-0 sm:not-first:border-l"
        >
          <span className="text-[13px] font-medium text-gray-500">{f.label}</span>
          {f.value ? (
            <span className="text-[17px] leading-[1.45] font-bold break-keep text-gray-900">
              {f.value}
            </span>
          ) : (
            <span className="text-[15px] leading-[1.6] text-gray-500">
              정해지면 알려 드립니다.
            </span>
          )}
          {f.sub && <span className="text-[13px] text-gray-500">{f.sub}</span>}
        </div>
      ))}
    </PanelCard>
  );
}

/**
 * 진행 순서(새 UI) 할 일 한 줄 — 이름(head)이 있으면 굵은 이름 아래 내용, 없으면 내용이 첫 줄. 풀이(note)는 맨 아래 작게.
 * 점검(title)은 이름 · 날짜가 첫 줄, 그 아래 할 일 이름과 내용.
 */
function FlowRow({ t }: { t: FlowTask }) {
  const sub = "text-[13px] leading-[1.6] text-gray-500";
  if (t.title) {
    return (
      <li className="flex min-w-0 flex-col gap-[2px]">
        <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px]">
          <b className="font-semibold text-gray-900">{t.title}</b>
          <span className="text-[13px] font-medium text-gray-600">{t.when}</span>
        </span>
        <span className="flex min-w-0 items-start gap-[6px] text-[13px] leading-[1.6]">
          <MaskIcon src="/icons/camera.svg" className="mt-[3px] size-[14px] shrink-0 text-gray-400" />
          <span className="min-w-0">
            {t.head && <b className="mr-[6px] font-semibold text-gray-700">{t.head}</b>}
            <span className="text-gray-500">{t.body}</span>
          </span>
        </span>
      </li>
    );
  }
  return (
    <li className="flex min-w-0 flex-col gap-[2px]">
      {t.head ? (
        <>
          <b className="font-semibold text-gray-900">{t.head}</b>
          <div className="min-w-0 text-[13px] leading-[1.6] text-gray-600">{t.body}</div>
        </>
      ) : (
        <div className="min-w-0 font-medium text-gray-900">{t.body}</div>
      )}
      {t.note && <span className={sub}>{t.note}</span>}
    </li>
  );
}

/**
 * 할 일 묶음 앞 이름표 — 높이 20 → 곡률 7. 두 이름표 폭을 맞춰 글자 시작이 줄마다 같다.
 * 매장은 옅은 보라 바탕(지금 단계 점 · 칩의 진한 보라와 같은 계열로 화면 색을 맞춘다), admix는 회색.
 */
function WhoTag({ store }: { store: boolean }) {
  return (
    <span
      className={cn(
        "mt-[2px] flex h-[20px] w-[44px] shrink-0 items-center justify-center rounded-[7px] text-[11px] font-bold",
        store
          ? "bg-primary-100/70 text-primary-700 dark:bg-primary-500/15 dark:text-primary-300"
          : "bg-gray-200/70 text-gray-600",
      )}
    >
      {store ? "매장" : "admix"}
    </span>
  );
}

/** 이어지는 같은 사람(매장 · admix) 일은 한 묶음 — 이름표는 묶음마다 한 번. */
function groupByWho(tasks: FlowTask[]): FlowTask[][] {
  const out: FlowTask[][] = [];
  for (const t of tasks) {
    const last = out[out.length - 1];
    if (last && last[0].who === t.who) last.push(t);
    else out.push([t]);
  }
  return out;
}

/**
 * 진행 항목(새 UI) — 콜라보 기간 동안 매장이 하는 일을 상세 위에 따로 자세히. 진행 순서에는 이름 칩만 남는다.
 * 항목마다 흰 카드(옅은 그림자로 띄움 — 회색 바탕 판은 화면에 이미 많다): 옅은 따뜻한 회색 칸 아이콘(먹색 칸은 너무 쨍하고 흰 칸은 카드에 묻힌다, 그림은 의뢰서 기본안 타일)
 * + 번호 · 이름 · 기본안 예시, 가는 선 아래 흰 칩 "조건" + 내용(비었으면 "없음"). 조건이 예시와 같은 글이면 예시는 뺀다.
 * 색은 쓰지 않는다. 넓으면 여러 장, 하나면 한 줄 가득.
 */
function RunItemsCard({ items }: { items: { label: string; note: string }[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-[12px]">
      {items.map((i, n) => {
        const key = (Object.keys(ITEM_LABEL) as BaseItem[]).find((k) => ITEM_LABEL[k] === i.label);
        const note = i.note?.trim();
        // 예시 끝 "등"만 다른 같은 글도 겹친 것으로 본다(기본안을 고르면 조건 칸에 예시가 그대로 들어오는 경우가 많다).
        const hint = key && ITEM_HINT[key].replace(/\s*등$/, "") !== note?.replace(/\s*등$/, "") ? ITEM_HINT[key] : null;
        return (
          <li
            key={i.label}
            className="flex min-w-0 flex-col rounded-[20px] bg-surface px-[18px] shadow-[0_1px_2px_rgb(20_18_14/0.05),0_12px_28px_-16px_rgb(20_18_14/0.22)] ring-1 ring-gray-100 dark:ring-gray-200"
          >
            {/* 위 칸이 남는 높이를 채워 한 줄 카드들의 "조건" 선이 같은 높이에 온다. */}
            <div className="flex min-w-0 flex-1 items-start gap-[12px] py-[16px]">
              <span className="flex size-[44px] shrink-0 items-center justify-center rounded-[14px] bg-gray-100 text-gray-700 dark:bg-gray-200">
                <MaskIcon src={runItemIconOf(i.label)} className="size-[20px]" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-[12px] font-medium text-gray-500">항목 {n + 1}</span>
                <b className="text-[16px] leading-[1.4] font-bold break-keep text-gray-900">{i.label}</b>
                {hint && <span className="text-[12px] break-keep text-gray-500">{hint}</span>}
              </span>
            </div>
            <div className="flex min-w-0 items-start gap-[10px] border-t border-gray-100 py-[12px]">
              <span className="flex h-[22px] shrink-0 items-center rounded-[8px] bg-surface px-[8px] text-[12px] font-semibold text-gray-700 shadow-[0_1px_2px_rgb(20_18_14/0.06)] ring-1 ring-gray-200 ring-inset">
                조건
              </span>
              {note ? (
                <span className="min-w-0 text-[14px] leading-[22px] break-keep whitespace-pre-wrap text-gray-800">{note}</span>
              ) : (
                <span className="text-[14px] leading-[22px] text-gray-400">없음</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** 진행 순서 점선과 점 사이 틈(px) — 위 · 아래 같게. */
const LINE_GAP = 6;

/**
 * 타임라인 한 단계(새 UI) — 왼쪽 점(지금 = 보라 + 링, 지남 = 옅은 보라, 남음 = 빈 원)과 다음 점까지 회색 점선(참여 이력과 같은 결).
 * 점선은 이 점 아래 · 다음 점 위와 같은 틈(LINE_GAP). 점 가운데는 줄 위에서 12px — 오른쪽 첫 줄 높이를 24px로.
 * 제휴사 진행 순서(FlowTimeline) · 광고주 상세 일정이 같이 쓴다.
 */
export function TimelineItem({
  now,
  past,
  last,
  nextNow,
  top = 0,
  gapClass = "pb-[22px]",
  children,
}: {
  now: boolean;
  past: boolean;
  last: boolean;
  /** 다음 단계가 지금이면 그 점(링 포함)이 커서 점선을 더 일찍 끊는다. */
  nextNow: boolean;
  /** 점을 내리는 만큼(px) — 오른쪽이 카드라 첫 줄이 카드 안쪽 여백만큼 아래에 있을 때. */
  top?: number;
  /** 다음 단계까지 띄우는 아래 여백 클래스. */
  gapClass?: string;
  children: ReactNode;
}) {
  // 반지름 — 지금 점(12 + 링 4)은 10, 나머지는 5.
  const radius = (isNow: boolean) => (isNow ? 10 : 5);
  return (
    <li
      aria-current={now ? "step" : undefined}
      className={cn(
        "relative grid grid-cols-[16px_minmax(0,1fr)] gap-x-[14px]",
        !last && gapClass,
      )}
    >
      {!last && (
        <span
          aria-hidden
          className="absolute left-[8px] w-px -translate-x-1/2 bg-[repeating-linear-gradient(to_bottom,var(--color-gray-300)_0_2px,transparent_2px_4px)]"
          style={{
            top: top + 12 + radius(now) + LINE_GAP,
            bottom: radius(nextNow) + LINE_GAP - 12 - top,
          }}
        />
      )}
      <span aria-hidden className="flex h-[24px] items-center justify-center" style={top ? { marginTop: top } : undefined}>
        <span
          className={cn(
            "rounded-full",
            now
              ? "size-[12px] bg-primary-500 ring-4 ring-primary-100"
              : past
                ? "size-[10px] bg-primary-200 dark:bg-primary-500/40"
                : "size-[10px] border-2 border-gray-300 bg-surface",
          )}
        />
      </span>
      <div className="flex min-w-0 flex-col gap-[10px]">{children}</div>
    </li>
  );
}

/** 진행 순서 단계 카드 안쪽 위 여백(px) — 왼쪽 점을 카드 첫 줄(단계 이름)에 맞춰 내린다. */
const STEP_PAD = 16;

/**
 * 진행 순서(새 UI) — 왼쪽 점선 + 점, 단계마다 카드 한 장(머리: 이름 · 지금 칩 | 날짜, 그 아래 할 일 묶음).
 * 지금 단계만 흰 카드 + 옅은 그림자 · 보라 테두리, 매장 할 일이 있는 단계는 옅은 회색 카드 + 회색 테두리, admix 일만 있는 단계(설치 · 철수)와
 * 완료는 바탕 없이(여백은 같아 글자 줄이 맞는다). 지난 단계는 흐리게.
 * 할 일은 같은 사람(매장 · admix) 일끼리 묶어 이름표는 한 번, 줄마다 바탕 상자는 두지 않는다.
 */
function FlowTimeline({ c, today }: { c: PreviewCollab; today: string }) {
  const steps = flowStepsOf(c, today, { next: true });
  const open = steps.findIndex((st) => st.end && st.end >= today);
  const cur =
    categoryOf(c, today) === "done"
      ? steps.length - 1
      : open >= 0
        ? open
        : steps.length - 2;
  return (
    <PanelCard className="p-[18px] sm:p-[24px]">
      <ol aria-label="진행 순서" className="flex flex-col">
        {steps.map((st, i) => {
          const now = i === cur;
          const past = i < cur;
          return (
            <TimelineItem
              key={st.label}
              now={now}
              past={past}
              last={i === steps.length - 1}
              nextNow={i + 1 === cur}
              top={STEP_PAD}
              gapClass="pb-[10px]"
            >
              <div
                className={cn(
                  "flex min-w-0 flex-col gap-[12px] rounded-[18px] px-[16px] pb-[16px] sm:px-[20px]",
                  now
                    ? "bg-surface shadow-[0_10px_28px_-14px_rgba(17,17,26,0.22)] ring-1 ring-primary-200 ring-inset dark:ring-primary-500/40"
                    : st.tasks.some((t) => t.who === "store") &&
                        "bg-gray-50 ring-1 ring-gray-200 ring-inset dark:bg-gray-100 dark:ring-gray-200/60",
                )}
                style={{ paddingTop: STEP_PAD }}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[2px]">
                  <span className="flex items-center gap-[6px]">
                    <span
                      className={cn(
                        "text-[16px] leading-[24px] font-bold",
                        past ? "text-gray-400" : "text-gray-900",
                      )}
                    >
                      {st.label}
                    </span>
                    {st.note && (
                      <span className="text-[13px] font-medium text-gray-500">{st.note}</span>
                    )}
                    {now && (
                      // 높이 18 → 곡률 6.
                      <span className="flex h-[18px] items-center rounded-[6px] bg-primary-500 px-[5px] text-[10px] font-bold text-white">
                        {st.start && today < st.start ? "다음" : "지금"}
                      </span>
                    )}
                  </span>
                  {st.when && (
                    <span
                      className={cn(
                        "text-[13px] font-semibold whitespace-nowrap",
                        past ? "text-gray-400 [&_*]:text-gray-400" : "text-gray-700",
                      )}
                    >
                      {st.planned && (
                        <span className="mr-[6px] font-medium text-gray-500">예정일</span>
                      )}
                      {st.when}
                    </span>
                  )}
                </div>
                {st.tasks.length > 0 && (
                  <div
                    className={cn(
                      "flex flex-col gap-[14px] text-[14px] leading-[1.6] break-keep",
                      past && "opacity-60",
                    )}
                  >
                    {groupByWho(st.tasks).map((g, j) => (
                      // 휴대폰은 이름표를 묶음 위에 — 옆에 두면 할 일 글 칸이 너무 좁다.
                      <div
                        key={j}
                        className="flex min-w-0 flex-col items-start gap-[8px] sm:flex-row sm:gap-[12px]"
                      >
                        <WhoTag store={g[0].who === "store"} />
                        <ul className="flex w-full min-w-0 flex-1 flex-col gap-[12px]">
                          {g.map((t, k) => (
                            <FlowRow key={k} t={t} />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </TimelineItem>
          );
        })}
      </ol>
    </PanelCard>
  );
}

/**
 * 할 일 한 줄 — 첫 줄(작은 이름, 없으면 내용) 앞에 작은 점, 내용은 점 오른쪽 글자 줄에 맞춘다.
 * (11-30 사용자 "해야 할 일의 타이틀에 점 같은 거 넣는 게 좋을 거 같아" — 이름 없는 줄도 같은 자리에 점.)
 */
function FlowTaskLine({
  t,
  tone,
  dot = "bg-gray-400",
}: {
  t: FlowTask;
  tone: string;
  /** 점 색 — 매장 줄(보라 띠 위)은 보라. */
  dot?: string;
}) {
  // 단계 안의 하루 일(점검) — 테두리 칸으로 묶어 위 줄들과 가른다. 이름 · 날짜가 머리, 할 일은 그 아래.
  if (t.title) {
    return (
      <li
        className={cn(
          "mt-[4px] flex w-fit max-w-full min-w-0 flex-col gap-[8px] rounded-[12px] border border-gray-200 px-[14px] py-[12px] sm:min-w-[280px]",
          tone,
        )}
      >
        <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-[14px] leading-[1.5]">
          <b className="font-bold">{t.title}</b>
          <span className="font-medium">{t.when}</span>
        </span>
        <span className="flex min-w-0 flex-col gap-[2px]">
          {t.head && (
            <span className="text-[13px] leading-[1.5] font-medium text-gray-500">
              {t.head}
            </span>
          )}
          <span className="min-w-0">{t.body}</span>
        </span>
      </li>
    );
  }
  return (
    <li className={cn("relative flex min-w-0 flex-col gap-[2px] pl-[13px]", tone)}>
      <span
        aria-hidden
        className={cn(
          "absolute left-0 size-[5px] rounded-full",
          dot,
          // 첫 줄 가운데 — 이름(13px · 줄 높이 19.5)이면 7px, 내용(15px · 줄 높이 24)이면 10px.
          t.head ? "top-[7px]" : "top-[10px]",
        )}
      />
      {t.head && (
        <span className="text-[13px] leading-[1.5] font-medium text-gray-500">
          {t.head}
        </span>
      )}
      <div className="min-w-0">{t.body}</div>
    </li>
  );
}

/**
 * 진행 순서 — 모집부터 완료까지 위에서 아래로. 넓으면 표처럼 세 칸: 단계(이름 · 날짜) | 매장이 할 일 | admix가 해줘요.
 * 매장 칸은 위아래로 이어진 옅은 보라 띠(머리는 위가 둥근 보라)라 매장이 할 일이 먼저 눈에 들어온다. admix 칸은 흰 바탕 그대로.
 * 좁으면 단계마다 매장 줄을 옅은 보라 상자에, 그 아래 admix 줄은 바탕 없이 — 넓을 때와 같은 규칙(매장 = 보라).
 * 지난 단계는 옅게, 지금(또는 다음) 단계는 진한 점 + "지금" · "다음".
 */
function CollabFlow({ c, today }: { c: PreviewCollab; today: string }) {
  const steps = flowStepsOf(c, today);
  // 지금 단계 — 끝나지 않은 첫 단계. 완료(날짜 없음)는 admix가 철수를 기록해야 — 철수 날이 지나도 기록 전엔 철수 단계.
  const open = steps.findIndex((st) => st.end && st.end >= today);
  const cur =
    categoryOf(c, today) === "done"
      ? steps.length - 1
      : open >= 0
        ? open
        : steps.length - 2;
  const COLS = "md:grid md:grid-cols-[200px_minmax(0,1.3fr)_minmax(0,1fr)]";
  return (
    <PanelCard className="gap-[14px] p-[18px] sm:p-[24px]">
      <h3 className="text-[16px] font-bold text-gray-900">진행 순서</h3>
      <div className="flex flex-col">
        {/*
         * 칸 이름 — 넓을 때만. 단계 · 매장 칸은 글자 + 아래 선, admix 칸은 위가 둥근 보라 머리라 아래 보라 띠와 한 덩어리
         * (맨 아래 둥근 끝까지 세로 카드 하나처럼). 칸 이름 앞 작은 점은 줄마다 붙는 점과 같은 색(매장 회색 · admix 보라).
         * (11-30 사용자 "테이블 헤더?가 안 예쁜 것 같아" — 예전엔 세 칸을 덮는 둥근 회색 띠라 아래 보라 띠와 따로 놀았다.)
         */}
        <div
          className={cn(
            COLS,
            "hidden",
          )}
        >
          <span className="flex items-center border-b border-gray-200 pt-[12px] pb-[10px] pl-[28px] text-[13px] font-semibold text-gray-500">
            단계
          </span>
          <span className="flex items-center rounded-t-[16px] bg-primary-100 px-[20px] pt-[12px] pb-[10px] text-[15px] font-bold text-primary-700 dark:text-primary-300">
            매장이 할 일
          </span>
          <span className="flex items-center border-b border-gray-200 px-[20px] pt-[12px] pb-[10px] text-[15px] font-bold text-gray-900">
            admix가 할 일
          </span>
        </div>
        <ol className="flex flex-col">
          {steps.map((st, i) => {
            const now = i === cur;
            const past = i < cur;
            const first = i === 0;
            const last = i === steps.length - 1;
            const mine = st.tasks.filter((t) => t.who === "store");
            const ours = st.tasks.filter((t) => t.who === "admix");
            const storeTone = past ? "text-gray-500" : "text-gray-900";
            const admixTone = past ? "text-gray-500" : "text-gray-700";
            return (
              <li
                key={st.label}
                aria-current={now ? "step" : undefined}
                className={cn(COLS, "relative flex flex-col")}
              >
                {/* 왼쪽 세로 선 — 단계 사이를 잇는다(첫 단계는 점부터, 마지막 단계는 점까지). */}
                {!(first && last) && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-[5px] w-[2px] bg-gray-100",
                      first ? "top-[16px] md:top-[28px]" : "top-0",
                      last ? "h-[28px]" : "bottom-0",
                    )}
                  />
                )}
                <span
                  aria-hidden
                  className={cn(
                    "absolute left-0 size-[12px] rounded-full",
                    first ? "top-[10px] md:top-[22px]" : "top-[22px]",
                    now
                      ? "bg-primary-500 ring-4 ring-primary-100"
                      : past
                        ? "bg-gray-300"
                        : "border-2 border-gray-300 bg-surface",
                  )}
                />
                {/* 단계 — 이름 · 날짜. */}
                <div
                  className={cn(
                    "flex flex-col gap-[2px] pt-[16px] pb-[12px] pl-[28px] md:pb-[16px]",
                    first && "pt-[4px] md:pt-[16px]",
                    !first && "border-t border-gray-100 max-md:ml-[28px] max-md:pl-0",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-x-[6px] gap-y-[2px]">
                    <span
                      className={cn(
                        "text-[16px] leading-[24px] font-bold",
                        past ? "text-gray-400" : "text-gray-900",
                      )}
                    >
                      {st.label}
                    </span>
                    {st.note && (
                      <span className="text-[13px] font-medium text-gray-500">
                        {st.note}
                      </span>
                    )}
                    {now && (
                      // 작게 · 보라 채움(11-30 사용자 "다른 스타일, 색깔로 작게" — 예전 회색 20px). 높이 18 → 곡률 6.
                      <span className="flex h-[18px] items-center rounded-[6px] bg-primary-500 px-[5px] text-[10px] font-bold text-white">
                        {st.start && today < st.start ? "다음" : "지금"}
                      </span>
                    )}
                  </span>
                  {st.when && (
                    // 날짜 칩 — 흰 바탕 + 옅은 테두리(11-30 사용자 "날짜는 Chip이 나으려나?" → 회색 칩은 "다른 스타일로").
                    // 높이 26 → 곡률 10.
                    <Chip
                      size="sm"
                      variant="soft"
                      className={cn(
                        "mt-[4px] h-[26px] w-fit max-w-full rounded-[10px] border border-gray-200 bg-surface px-[8px] text-[13px] font-semibold",
                        past ? "text-gray-400 [&_*]:text-gray-400" : "text-gray-800",
                      )}
                    >
                      <span className="truncate">{st.when}</span>
                    </Chip>
                  )}
                </div>
                {/* 매장이 할 일 — 넓으면 이어진 보라 띠, 좁으면 보라 상자. */}
                <div
                  className={cn(
                    "md:bg-primary-50 md:px-[20px] md:py-[16px]",
                    !first && "md:border-t md:border-primary-100",
                    last && "md:rounded-b-[16px]",
                    !mine.length && "max-md:hidden",
                    ours.length ? "max-md:mb-[10px]" : "max-md:mb-[16px]",
                    "max-md:ml-[28px]",
                  )}
                >
                  {mine.length > 0 && (
                    <div className="max-md:rounded-[14px] max-md:bg-primary-50 max-md:px-[14px] max-md:py-[12px]">
                      <span className="mb-[4px] block text-[12px] font-semibold text-primary-600 md:hidden dark:text-primary-300">
                        매장이 할 일
                      </span>
                      <ul className="flex flex-col gap-[10px] text-[15px] leading-[1.6] break-keep">
                        {mine.map((t, j) => (
                          <FlowTaskLine
                            key={j}
                            t={t}
                            tone={storeTone}
                            dot="bg-primary-300"
                          />
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                {/* admix가 해줘요 — 바탕 없이. 좁으면 매장 상자 아래 작은 칸 이름 + 줄. */}
                <div
                  className={cn(
                    "md:px-[20px] md:py-[16px]",
                    !first && "md:border-t md:border-gray-100",
                    !ours.length && "max-md:hidden",
                    "max-md:mb-[16px] max-md:ml-[28px]",
                  )}
                >
                  {ours.length > 0 && (
                    <>
                      <span className="mb-[4px] block text-[12px] font-semibold text-gray-500 md:hidden">
                        admix가 할 일
                      </span>
                      <ul className="flex flex-col gap-[10px] text-[15px] leading-[1.6] break-keep">
                        {ours.map((t, j) => (
                          <FlowTaskLine key={j} t={t} tone={admixTone} />
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </PanelCard>
  );
}

/**
 * 상세의 큰 구역 사이 — 선 없이 여백만(11-30 사용자 "여기 구분선 다 없애줘", 예전엔 가는 회색 선).
 * 부모 간격(16px) 둘에 더해 넓으면 16px, 모바일은 4px(세로로 길어 구역 사이가 너무 벌어져 보인다) — 선 있을 때와 거의 같은 간격.
 */
function SectionGap() {
  return <div aria-hidden className="h-[4px] sm:h-[16px]" />;
}

/** 지금 상황 제목 색 — 상태 칩 톤(chipOf)을 따른다. 카드 바탕은 상태와 상관없이 흰색. */
export const STATUS_TONE: Record<Tone, { title: string }> = {
  purple: { title: "text-gray-900" },
  blue: { title: "text-gray-900" },
  amber: { title: "text-gray-900" },
  green: { title: "text-gray-900" },
  gray: { title: "text-gray-700" },
  red: { title: "text-error" },
};

type LifeStep = {
  label: string;
  date: ReactNode;
  /** 좁은 화면(sm 미만)에서 대신 쓰는 짧은 이름 — 칸이 좁아 옆 칸 이름과 붙을 때. */
  short?: string;
};

/**
 * 이 매장 기준 콜라보 흐름 — 신청 → 최종 확정 → 준비 중 → 설치 → 진행 → 완료와 지금 단계(at — 앞은 끝남, 6이면 모두 끝남).
 * 기간 겹침 · 미참여 · 광고주 취소는 흐름 밖이라 그리지 않는다(null).
 */
function lifeOf(c: PreviewCollab): { steps: LifeStep[]; at: number } | null {
  const t = todayKst();
  const inst = storeInstallSpanOf(c);
  let at: number;
  switch (c.standing) {
    case "none":
      at = 0;
      break;
    case "candidate":
    case "requested":
      at = 1;
      break;
    case "confirmed": {
      // 설치는 날짜가 아니라 admix 설치 사진으로 끝난다(설치 기간 안엔 그날이 와도 아직 설치 단계). 시작일이 지나면 끝난 셈.
      // 완료는 admix 철수 기록으로 — 기록 전엔 철수일이 지나도 철수 단계.
      const installed = t >= c.startDate || c.photos.some((p) => p.step === "install");
      at = c.removedAt ? 6 : installed ? (t <= c.endDate ? 4 : 5) : t >= inst.start ? 3 : 2;
      break;
    }
    default:
      return null;
  }
  // 매장 계약서(110, 12-01) — 브랜드가 진행을 확정한 확정 매장만 "계약서" 칸이 최종 확정과 설치 사이에 생긴다.
  // 서명 전이면 그 칸이 지금 단계. 진행 순서 표(collabFlow)와 확정서는 확정 때 본 그대로 둔다.
  const k = c.standing === "confirmed" ? c.contract : null;
  if (k) at = k.status === "pending" ? 2 : at + 1;
  const contractStep: LifeStep[] = k
    ? [
        {
          label: "계약서",
          // 서명한 날(KST).
          date: k.signedAt ? md(new Date(Date.parse(k.signedAt) + 9 * 3_600_000).toISOString()) : "서명 전",
        },
      ]
    : [];
  // 준비 중 — 최종 확정 다음 날부터 설치 전날까지(제작은 admix · 광고주 쪽 일이라 매장엔 준비로만).
  const confirmDay = kstDate(c.confirmedAt ?? c.confirmDue);
  const prepStart = addDays(confirmDay, 1);
  const prepEnd = addDays(inst.start, -1);
  const steps: LifeStep[] = [
    { label: "신청", date: `~${md(c.recruitEnd)}` },
    {
      label: "최종 확정",
      date: c.confirmedAt ? md(c.confirmedAt) : `~${md(c.confirmDue)}`,
    },
    ...contractStep,
    {
      label: "준비 중",
      // 좁은 화면은 첫날만(설치 · 진행 칸처럼).
      // 확정과 설치 사이에 비는 날이 없으면(같은 날 확정 · 설치 등) 확정한 날 하루 — 설치일보다 늦게 적히지 않게.
      date:
        prepStart < prepEnd ? (
          <>
            {md(prepStart)}
            <span className="max-sm:hidden">~{md(prepEnd)}</span>
          </>
        ) : prepStart === prepEnd ? (
          md(prepEnd)
        ) : (
          md(confirmDay < inst.start ? confirmDay : inst.start)
        ),
    },
    {
      label: "설치",
      // 설치 기간(5곳당 하루, 11-26 사용자 "설치일이 달라") — 좁은 화면은 첫날만(진행 칸처럼). 설치 방문 안내를 받았으면 그 날.
      date: (() => {
        const s = inst;
        return s.start === s.end ? (
          md(s.start)
        ) : (
          <>
            {md(s.start)}
            <span className="max-sm:hidden">~{md(s.end)}</span>
          </>
        );
      })(),
    },
    {
      label: "진행",
      // 좁은 화면은 시작일만(여섯 칸 — 계약서가 있으면 일곱 칸이 한 줄에 들어가게).
      date: (
        <>
          {md(c.startDate)}
          <span className="max-sm:hidden">~{md(c.endDate)}</span>
        </>
      ),
    },
    { label: "완료", date: md(removalDayOf(c)) },
  ];
  return { steps, at };
}

/**
 * 진행 흐름 — 대시보드 진행 카드의 사진 보고와 같은 모양(끝남 초록 square-check · 지금 보라 네모 · 아직 회색 점선 네모).
 * 끝남 → 끝남 사이 선은 그라데이션 없이 초록 한 색, 끝남 → 지금만 초록에서 보라로.
 */
export function LifeSteps({
  steps,
  at,
  className,
}: {
  steps: LifeStep[];
  at: number;
  /** 바탕 바꾸기 — 흰 카드 안(광고주 상세 지금 상황)에선 옅은 회색. */
  className?: string;
}) {
  return (
    <ol
      aria-label="진행 흐름"
      className={cn(
        "flex rounded-[18px] bg-surface/80 px-[4px] py-[14px] sm:px-[12px]",
        className,
      )}
    >
      {steps.map((s, i) => {
        const done = i < at;
        const now = i === at;
        return (
          <li
            key={s.label}
            aria-current={now ? "step" : undefined}
            className="relative flex flex-1 flex-col items-center gap-[6px] text-center"
          >
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  "absolute right-1/2 z-0 w-full",
                  done
                    ? "top-[8.5px] h-[3px] rounded-full bg-emerald-500"
                    : now
                      ? "top-[8.5px] h-[3px] rounded-full bg-linear-to-r from-emerald-500 to-primary-500"
                      : "top-[9px] h-[2px] bg-[repeating-linear-gradient(to_right,var(--color-gray-300)_0_2px,transparent_2px_4px)]",
                )}
              />
            )}
            {/* 끝남 초록 square-check · 지금 보라 네모 · 아직 회색 점선 네모(흰 바탕을 깔아 뒤 선을 가린다). */}
            <span className="relative z-10 flex rounded-[6px] bg-surface">
              <SquareCheck
                on={done}
                now={now}
                label={done ? "끝남" : now ? "지금" : "아직"}
                className="size-[20px]"
              />
            </span>
            <span
              className={cn(
                "text-[12px] font-semibold whitespace-nowrap",
                now
                  ? "text-primary-700"
                  : done
                    ? "text-gray-900"
                    : "text-gray-500",
              )}
            >
              {s.short ? (
                <>
                  <span className="max-sm:hidden">{s.label}</span>
                  <span className="sm:hidden">{s.short}</span>
                </>
              ) : (
                s.label
              )}
            </span>
            <span
              className={cn(
                "-mt-[4px] text-[11px] whitespace-nowrap",
                now ? "font-semibold text-primary-600" : "text-gray-400",
              )}
            >
              {s.date}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 지금 상황의 진행 흐름 — 단계마다 위에 가는 막대 + 이름 · 날짜. 끝난 단계는 옅은 보라, 지금 단계는 진한 보라, 남은 단계는 회색.
 * 바탕 상자 · 점선 없이 한 줄(대시보드 "의뢰 및 매장 모집" 머리 막대와 같은 결).
 * note — 지금 단계 아래 흰 말풍선 + 그림자(꼬리가 지금 단계 가운데를 가리킨다). 앞쪽 단계면 그 칸 왼쪽에서, 뒤쪽이면 그 칸 오른쪽에서 맞춘다.
 */
/**
 * 말풍선 글 — "고른 매장 2곳 · 12.30 (수)까지 변경 가능"처럼 두 덩이면 점 대신 나눠 보인다:
 * 앞(무엇)은 굵게, 뒤(기한 · 덧붙임)는 옅게, 사이는 세로 가는 선(휴대폰은 두 줄).
 */
function TrackNote({ text }: { text: string }) {
  const m = /\s(?:·|—)\s/.exec(text);
  if (!m) return text;
  const head = text.slice(0, m.index);
  const rest = text.slice(m.index + m[0].length);
  return (
    <span className="flex flex-col gap-[1px] sm:flex-row sm:items-center sm:gap-[10px]">
      <b className="font-semibold text-gray-900">{head}</b>
      <span aria-hidden className="h-[12px] w-px shrink-0 bg-gray-200 max-sm:hidden" />
      <span className="text-gray-500">{rest}</span>
    </span>
  );
}

export function StatusTrack({ steps, at, note }: { steps: LifeStep[]; at: number; note?: string }) {
  const n = steps.length;
  const fromLeft = at < n / 2;
  const track = (
    <ol
      aria-label="진행 흐름"
      className="grid gap-x-[6px]"
      style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
    >
      {steps.map((s, i) => {
        const done = i < at;
        const now = i === at;
        return (
          <li
            key={s.label}
            aria-current={now ? "step" : undefined}
            className="flex min-w-0 flex-col gap-[8px]"
          >
            <span
              aria-hidden
              className={cn(
                "h-[4px] rounded-full",
                done ? "bg-primary-200 dark:bg-primary-500/40" : now ? "bg-primary-500" : "bg-gray-200",
              )}
            />
            <span className="flex min-w-0 flex-col gap-[1px]">
              <span
                className={cn(
                  "text-[12px] leading-[1.4] font-semibold break-keep sm:text-[13px]",
                  now ? "text-primary-600 dark:text-primary-300" : done ? "text-gray-700" : "text-gray-400",
                )}
              >
                <span className="sr-only">{done ? "끝남 " : now ? "지금 " : "아직 "}</span>
                {s.short ? (
                  <>
                    <span className="max-sm:hidden">{s.label}</span>
                    <span className="sm:hidden">{s.short}</span>
                  </>
                ) : (
                  s.label
                )}
              </span>
              <span
                className={cn(
                  "text-[11px] leading-[1.4] whitespace-nowrap sm:text-[12px]",
                  now ? "font-semibold text-primary-500" : "text-gray-400",
                )}
              >
                {s.date}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
  if (!note) return track;
  const cur = Math.min(at, n - 1);
  // 말풍선이 지금 칸 바깥쪽 끝에서 시작하도록 비우는 폭(%).
  const gap = ((fromLeft ? cur : n - 1 - cur) / n) * 100;
  return (
    <div className="flex flex-col">
      {track}
      {/* 그림자는 꼬리까지 한 모양으로 지게 묶음에 drop-shadow. */}
      <div
        className="relative mt-[14px] flex drop-shadow-[0_1px_4px_rgba(17,17,26,0.08)] dark:drop-shadow-[0_1px_4px_rgba(0,0,0,0.4)]"
        style={{ justifyContent: fromLeft ? "flex-start" : "flex-end" }}
      >
        <span
          aria-hidden
          className="absolute -top-[5px] size-[10px] -translate-x-1/2 rotate-45 rounded-[2px] bg-surface"
          style={{ left: `${((cur + 0.5) / n) * 100}%` }}
        />
        <p
          // 휴대폰은 칸이 좁아 말풍선을 줄 전체로, 넓으면 지금 칸 끝에서 시작.
          className={cn(
            "relative rounded-[12px] bg-surface px-[12px] py-[8px] text-[13px] leading-[1.5] break-keep text-gray-700 max-sm:w-full sm:max-w-[calc(100%-var(--note-gap))]",
            fromLeft ? "sm:ml-(--note-gap)" : "sm:mr-(--note-gap)",
          )}
          style={{ "--note-gap": `${gap}%` } as CSSProperties}
        >
          <TrackNote text={note} />
        </p>
      </div>
    </div>
  );
}

/**
 * 지금 상황 — 상태 이름(크게, 상태 색) · 진행 흐름 · 확정서.
 * 새 UI는 카드 틀 없이 화면 폭에 그대로(양옆 여백 없음) + StatusTrack, 지금 UI는 유리 카드 + LifeSteps.
 * 설명 한 줄(showSub)은 아래 고정 줄이 없을 때만 — 고정 줄이 있으면 할 일을 거기서 말하므로 겹치지 않게 뺀다.
 */
/** chipOf 의 모집 중 라벨 머리 — "모집 중 · D-1" · "모집 중 · 오늘 마감". */
const RECRUIT_PREFIX = "모집 중 · ";

function StatusPanel({ c, showSub }: { c: PreviewCollab; showSub: boolean }) {
  const nextUi = useUiMode() === "next";
  const [docOpen, setDocOpen] = useState(false);
  const chip = chipOf(c);
  // 모집 중이면 "모집 중 · D-1" → 제목 "모집 중" + D-day 칩.
  const dday = chip.label.startsWith(RECRUIT_PREFIX)
    ? chip.label.slice(RECRUIT_PREFIX.length)
    : null;
  const cat = categoryOf(c);
  // 확정 · 시작 전이면 제목 "설치 예정" + 설치 날짜 칩 — 큰 제목 안 날짜("설치 01.23 ~ 01.24")가 못생겨 보였다(11-30 사용자).
  const install =
    c.standing === "confirmed" && cat !== "ongoing" && cat !== "done"
      ? installSpanOf(c)
      : null;
  const tone = STATUS_TONE[chip.tone];
  const life = lifeOf(c);
  const total = periodDays(c.startDate, c.endDate);
  const day = diffDays(todayKst(), c.startDate) + 1;
  // 진행 중이면 며칠째, 모집 중이면 "마감 D-3".
  const meta =
    cat === "ongoing" && day >= 1 && day <= total
      ? `${day}일차 / ${total}일`
      : dday
        ? `마감 ${dday === "오늘 마감" ? "오늘" : dday}`
        : null;
  const sub =
    cat === "done"
      ? "남은 물품은 admix가 회수했습니다"
      : nextActionOf(c);
  // 매장 하나에 회원이 여럿이라 누가 · 언제 했는지 — 머리 오른쪽(이름표 · 값). 확정은 확정서 줄에.
  // 관리자가 대신 했으면 이름 자리에 "admix(대신)".
  const act =
    c.storeAct && c.standing !== "confirmed"
      ? {
          labels: STORE_ACT_LABEL[c.storeAct.kind],
          who: c.storeAct.byAdmix ? "admix(대신)" : c.storeAct.by,
          at: c.storeAct.at ? kstStamp(c.storeAct.at) : null,
        }
      : null;
  const confirmedBy = c.storeAct?.kind === "confirmed" ? c.storeAct.by : null;
  return (
    <section
      aria-label="지금 상황"
      className={
        nextUi
          ? "flex flex-col gap-[20px] pt-[4px] pb-[12px] sm:pb-[20px]"
          : cn("flex flex-col gap-[14px] rounded-[24px] border p-[16px] sm:gap-[16px] sm:p-[22px]", GLASS_CARD)
      }
    >
      {/* 머리 — 왼쪽 상태 제목 · 설명, 오른쪽 신청자 · 신청일시(이름표 위 값)와 마감 · 며칠째 칩. 좁으면 신청자 칸이 아래 줄로. */}
      <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[12px]">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
            <h2
              className={cn(
                "leading-[1.35] font-bold break-keep",
                nextUi ? "text-[22px] sm:text-[24px]" : "text-[20px] sm:text-[22px]",
                tone.title,
              )}
            >
              {dday ? "모집 중" : install ? "설치 예정" : chip.label}
            </h2>
            {install && (
              // 설치 날짜 칩 — 대시보드 "다음 일정" 날짜 칩과 같은 모양(흰 바탕 + 옅은 테두리). 높이 26 → 곡률 10.
              <Chip
                size="sm"
                variant="soft"
                className="h-[26px] shrink-0 rounded-[10px] border border-gray-200 bg-surface px-[8px] text-[13px] font-semibold whitespace-nowrap text-gray-800"
              >
                {/* 방문 안내를 받았으면 "n일 이내 방문", 아니면 설치 기간. */}
                {c.installVisit ? (
                  <span>{visitWithinDays(c.installVisit)}일 이내 방문</span>
                ) : (
                  <span>
                    <DaySpan a={install.start} b={install.end} />
                  </span>
                )}
              </Chip>
            )}
          </div>
          {/* 새 UI에서 진행 흐름이 있으면 설명은 흐름의 지금 단계 아래 말풍선으로(StatusTrack note). */}
          {showSub && !(nextUi && life) && (
            <p className="mt-[2px] text-[14px] leading-[1.5] break-keep text-gray-700">
              {sub}
            </p>
          )}
          {c.standing === "cancelled" && c.cancelReason && (
            <p className="mt-[4px] text-[13px] leading-[1.5] break-keep text-gray-500">
              사유: {c.cancelReason}
            </p>
          )}
        </div>
        {act && (act.who || act.at) && (
          <dl className="flex shrink-0 gap-x-[20px] max-sm:order-last max-sm:basis-full max-sm:border-t max-sm:border-gray-100 max-sm:pt-[12px]">
            {act.who && (
              <div className="flex min-w-0 flex-col gap-[2px]">
                <dt className="text-[12px] text-gray-500">{act.labels[0]}</dt>
                <dd className="truncate text-[14px] font-semibold text-gray-900">{act.who}</dd>
              </div>
            )}
            {act.at && (
              <div className="flex shrink-0 flex-col gap-[2px]">
                <dt className="text-[12px] text-gray-500">{act.labels[1]}</dt>
                <dd className="text-[14px] font-semibold whitespace-nowrap text-gray-900">{act.at}</dd>
              </div>
            )}
          </dl>
        )}
        {meta && (
          // 높이 26px → 곡률 26/2 - 3 = 10px. 모집 마감 남은 날은 광고주 상세와 같게 옅은 빨강.
          <span
            className={cn(
              "flex h-[26px] shrink-0 items-center rounded-[10px] px-[10px] text-[12px] font-bold",
              meta.startsWith("마감") ? "bg-tone-fff1f0 text-red" : "bg-gray-100 text-gray-800",
            )}
          >
            {meta}
          </span>
        )}
      </div>
      {life &&
        (nextUi ? (
          <StatusTrack steps={life.steps} at={life.at} note={showSub ? sub : undefined} />
        ) : (
          <LifeSteps steps={life.steps} at={life.at} className="bg-gray-50" />
        ))}
      {c.confirmNo &&
        (c.standing === "confirmed" || c.standing === "cancelled") && (
          <div className="flex flex-col gap-[8px] border-t border-gray-100 pt-[14px]">
            <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
              <p className="flex min-w-0 flex-1 items-start gap-[8px] text-[12px] leading-[1.55] break-keep text-gray-600">
                <FileText className="mt-[2px] size-[14px] shrink-0 text-gray-500" />
                <span>
                  {/* 모바일은 "확정서" 글자를 빼고 번호만(옆 버튼이 "확정서 보기") — 번호는 중간에서 꺾이지 않게. */}
                  <b className="font-semibold text-gray-800">
                    <span className="max-sm:hidden">확정서 </span>
                    <span className="whitespace-nowrap">{c.confirmNo}</span>
                  </b>
                  {" · "}
                  {/* 모바일은 번호 · 확정일만, 넓으면 확정 일시까지 — 확인자 · 항목 수는 뺐다(11-30 사용자 "확정 일시만"). */}
                  <span className="sm:hidden">
                    {c.confirmedAt ? kstStamp(c.confirmedAt).slice(0, 5) : ""}{" "}
                    {confirmedBy && `${confirmedBy} `}확정
                  </span>
                  <span className="max-sm:hidden">
                    {c.confirmedAt ? kstStamp(c.confirmedAt) : ""}{" "}
                    {confirmedBy && `${confirmedBy} `}확정
                  </span>
                </span>
              </p>
              {/* 눈에 띌 필요 없는 보조 동작 — 작은 글자 버튼(높이 24px → 곡률 9px). 마우스를 올리면 옅은 회색 바탕. */}
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setDocOpen(true)}
                className="h-[24px] min-w-0 shrink-0 gap-[2px] rounded-[9px] px-[6px] text-[12px] font-medium text-gray-500 hover:text-gray-900 data-[hovered=true]:bg-gray-100 data-[pressed=true]:bg-gray-200"
              >
                확정서 보기
                <ChevronRight className="size-[12px]" />
              </Button>
              <ConfirmDocModal c={c} isOpen={docOpen} onOpenChange={setDocOpen} />
            </div>
            <StoreContractSignedRow c={c} />
          </div>
        )}
    </section>
  );
}

/** 이 문서를 처음 연 주소가 지금 주소인지 — 앱 안에서 넘어온 게 아니면 true. */
export function openedHere() {
  const nav = performance.getEntriesByType("navigation")[0];
  return !nav || nav.name === window.location.href;
}

function Detail({
  c,
  from,
  initialTab,
}: {
  c: PreviewCollab;
  from?: CollabFrom;
  initialTab?: InboxTab;
}) {
  const router = useRouter();
  const { data: me } = useMe();
  const { state, today, store, stores } = usePartnerWorkspace();
  const multiStore = stores.length > 1;
  const nextUi = useUiMode() === "next";
  const commands = useCollabCommands();
  const [tab, setTab] = useState<InboxTab | null>(initialTab ?? null);
  // 바로가기(?tab=notices)로 왔으면 진행 안내함까지 내려간다.
  const inboxRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (initialTab)
      inboxRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [initialTab]);
  // 상세를 보면 이 콜라보의 지금까지 활동은 본 것 — 대시보드 최근 활동 N이 사라진다(공지는 "확인했어요"로 따로).
  const lastActivityAt = useMemo(
    () =>
      activityOf({ ...state, collabs: [c] }).find((e) => e.kind !== "notice")
        ?.at,
    [state, c],
  );
  useEffect(() => {
    markCollabSeen(store?.id, c.id, lastActivityAt);
  }, [store?.id, c.id, lastActivityAt]);
  const [dialogOpen, setDialogOpen] = useState(false);
  // 최종 확정 요청 거절 창 · 사유(선택, 105).
  const [declineOpen, setDeclineOpen] = useState(false);
  // 참여 취소 확인 창(새 UI 아래 고정 줄의 "참여 취소").
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadStep = useRef<PhotoStep | null>(null);

  const cat = categoryOf(c, today);
  const confirmed = c.standing === "confirmed";
  const dueStep = dueStepOf(c, today);
  const items = confirmItemsOf(c);
  const unread = c.notices.filter((n) => !state.reads.includes(n.id)).length;
  const restockPending = state.restocks.includes(c.id);
  const inboxTab: InboxTab =
    tab ?? (dueStep ? "checklist" : unread ? "notices" : "checklist");
  // 콜라보 목록에서 왔으면 "목록으로"(보던 칸으로), 그 밖(대시보드 · 알림 · 참여 이력 · 문서함)에서 왔으면 "뒤로가기".
  const goBack = () => {
    if (!from) router.push(collabListHref());
    // 이 상세를 바로 열었으면(새 탭 · 새로고침 — 문서를 처음 연 주소가 지금 주소) 앱 안에 돌아갈 화면이 없어
    // 브라우저 뒤로가기는 admix 밖으로 나간다 → 온 화면 주소로.
    else if (openedHere()) router.push(COLLAB_FROM[from]);
    else router.back();
  };

  // 여러 장 고르기 — 올린 사진에 더한다(지우기는 크게 볼 때).
  const openPhoto = (step: PhotoStep) => {
    uploadStep.current = step;
    fileInput.current?.click();
  };
  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    const step = uploadStep.current;
    uploadStep.current = null;
    if (!files.length || !step) return;
    if (!(await commands.addPhoto(c.id, step, files))) return;
    setTab("checklist");
    collabToast.photo(
      `${STEP_LABEL[step]} 사진 ${files.length}장을 올렸습니다. admix가 남은 수량을 확인합니다.`,
    );
  };
  const finalConfirm = async () => {
    // 항목을 하나씩 체크하던 화면을 없애 확인 창에서 확정하면 진행 항목을 모두 본 것으로 남긴다(확정서 "확인한 진행 항목").
    const no = await commands.confirm(
      c.id,
      me?.name?.trim() || "매장 담당자",
      items.length,
    );
    if (!no) return;
    setDialogOpen(false);
    // 초록 체크(성공 토스트) + 문구 한 줄만(11-30 사용자 — 예전엔 "최종 확정했어요. 확정서 번호").
    toast.success("최종 확정 완료", { timeout: TOAST_TIMEOUT });
  };

  // 아래 고정 줄 — 단계별 버튼 하나. 누를 게 없는 상태(취소 · 미참여 · 기간 겹침 · 신청함 · 확정 대기 · 완료)는
  // 위 "지금 상황" 카드가 알려 주므로 줄을 띄우지 않는다.
  type Kind =
    | "confirmDialog"
    | "declineDialog"
    | "apply"
    | "pass"
    | "photo"
    | "restock"
    | "withdraw"
    | null;
  const canWithdraw =
    c.standing === "candidate" && today <= c.recruitEnd && !c.recruitClosed;
  // 참여 안내의 중요한 말 — 새 UI만 굵게.
  const em = (t: string) =>
    nextUi ? <b className="font-semibold text-gray-900">{t}</b> : t;
  let action: {
    title: string;
    sub?: string;
    /** 이 줄이 떠 있어도 지금 상황 설명(말풍선)을 남긴다 — 줄이 다음 할 일을 말하지 않을 때. */
    keepSub?: boolean;
    button?: string;
    kind: Kind;
    /** 큰 버튼 왼쪽 작은 버튼 — 참여 여부를 물을 때 "미참여", 확정 요청엔 "거절". */
    secondary?: { button: string; kind: Kind };
  } | null = null;
  // 새로 열린 콜라보 — 참여 / 미참여를 묻는다(11-12 사용자). 마감까지 답이 없으면 어드민에 무응답으로 남는다.
  if (cat === "recruiting" && c.standing === "none")
    action = {
      title: "이 콜라보에 참여하시겠습니까?",
      // 11-26 사용자: 선착순 · 예비 순번을 뺐다 — 광고주가 신청 매장을 직접 고른다.
      sub: `${md(c.recruitEnd)}까지 답변 필요`,
      button: "참여",
      kind: "apply",
      secondary: { button: "미참여", kind: "pass" },
    };
  else if (cat === "recruiting" && c.standing === "passed")
    action = {
      title: "미참여 응답 완료",
      sub: `${md(c.recruitEnd)} 마감 전까지 참여로 변경 가능`,
      button: "참여로 바꾸기",
      kind: "apply",
    };
  // 새 UI — 신청한 뒤엔 참여 취소를 아래 고정 줄로(지금 UI는 참여 안내 상자 안 버튼).
  else if (nextUi && canWithdraw)
    action = {
      title: "참여 신청 완료",
      sub: `${md(c.recruitEnd)} 마감 전까지 취소 가능`,
      kind: null,
      keepSub: true,
      secondary: { button: "참여 취소", kind: "withdraw" },
    };
  else if (c.standing === "requested")
    action = {
      title: "최종 확정 요청 도착",
      sub: `${kstStamp(c.confirmDue)}까지`,
      button: "최종 확정하기",
      // 누르면 기간 · 해야 할 일 확인 창(11-30 — 예전엔 진행 항목을 하나씩 체크하는 화면을 거쳤다).
      kind: "confirmDialog",
      // 확정 대신 거절도(11-30 사용자 "거절하는 버튼도 추가해 줘. 그리고 선택 입력으로 사유를") — 누르면 사유 창.
      secondary: { button: "거절", kind: "declineDialog" },
    };
  else if (confirmed && dueStep && cat === "ongoing")
    action = {
      title: `${STEP_LABEL[dueStep.step]} · ${dueStep.day}일차`,
      // 기획안 "매장 운영"에 적은 점검 사진 요청(11-27), 없으면 예전 문구.
      sub: c.checkPhoto?.trim() || "남은 수량이 보이게 사진 한 장이면 됩니다",
      button: "사진 올리기",
      kind: "photo",
    };
  // 재입고는 진행 기간에만 — 설치 기간엔 아직 나간 수량이 없고, 종료 뒤(철수 전)엔 더 나갈 수량이 없다.
  else if (confirmed && cat === "ongoing" && today >= c.startDate && today <= c.endDate)
    action = restockPending
      ? {
          title: "재입고 요청함",
          sub:
            doneByText(c.restockBy, c.restockAt, "요청했습니다") ??
            "admix가 확인하고 방문합니다",
          kind: null,
        }
      : {
          title: "남은 수량이 부족합니까?",
          sub: "누르면 admix가 확인 후 재입고합니다",
          button: "재입고 요청",
          kind: "restock",
        };

  const runAction = async (kind: Kind) => {
    if (kind === "confirmDialog") setDialogOpen(true);
    else if (kind === "declineDialog") setDeclineOpen(true);
    else if (kind === "apply") {
      const view = await commands.apply(c.id);
      if (view) collabToast.joined("참여했습니다. 광고주가 고르면 확정 요청을 드립니다.");
    } else if (kind === "pass") {
      if (await commands.pass(c.id))
        collabToast.passed("미참여로 답했습니다. 마감 전까지는 참여로 바꿀 수 있습니다.");
    } else if (kind === "photo" && dueStep) openPhoto(dueStep.step);
    else if (kind === "restock") {
      if (await commands.restock(c.id))
        collabToast.restock("재입고를 요청했습니다. admix가 확인 후 방문합니다.");
    } else if (kind === "withdraw") setWithdrawOpen(true);
  };

  const photosOf = (step: PhotoStep) => c.photos.filter((p) => p.step === step);
  const checklist = [
    {
      step: "install" as const,
      date: c.installDate,
      title: photosOf("install").length ? "설치 완료" : "설치",
      who: "admix 방문 세팅",
      day: undefined as number | undefined,
    },
    ...c.checks.map((k, i) => ({
      step: k.step,
      date: k.date,
      title: `${i + 1}차 점검`,
      who: checkPhotoOf(c),
      day: k.day as number | undefined,
    })),
  ];
  // 매장 계약서(광고주 진행 확정 뒤) — 진행 체크리스트 맨 위 줄.
  const contract = confirmed ? c.contract : null;
  const contractToken = contract?.token;
  const tabs: [InboxTab, string][] = [
    ["checklist", "진행 체크리스트"],
    ["notices", `진행 안내${unread ? ` ${unread}` : ""}`],
  ];
  return (
    <div className="flex flex-col gap-[16px] pb-[24px]">
      {/* 여러 장이라 capture 없이 — 휴대폰에서 카메라 · 사진 보관함을 고를 수 있다. */}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => void onPhoto(e)}
      />

      <div className="flex items-center justify-between gap-[12px]">
        <Button
          size="sm"
          variant="ghost"
          onPress={goBack}
          className="-ml-[8px] font-semibold text-gray-500"
        >
          <ArrowLeft className="size-[16px]" />
          {from ? "뒤로가기" : "목록으로"}
        </Button>
        {/* 매장이 여러 곳이면 어느 매장 기준으로 보는지(확정 · 사진 · 계약서가 모두 이 매장 것). */}
        {multiStore && store && (
          <span className="inline-flex min-w-0 items-center gap-[6px] rounded-full bg-surface px-[12px] py-[6px] text-[13px] text-gray-500 ring-1 ring-gray-200">
            <MaskIcon src="/icons/store.svg" className="size-[14px] shrink-0" />
            {/* 새 UI는 이름표 없이 매장 이름만(화면 읽기 도구에는 남김). */}
            <span className={nextUi ? "sr-only" : "shrink-0 font-semibold"}>{VIEWING_STORE_LABEL}</span>
            <span className="min-w-0 truncate font-semibold text-gray-900">{store.name}</span>
          </span>
        )}
      </div>

      {/* 브랜드 사진(없으면 기본 C) · 브랜드 · 제목 — 카드 없이 바탕 위에. */}
      {/*
       * PC: 왼쪽 브랜드 사진(두 줄 차지) | 오른쪽 브랜드 · 제목 → 말풍선.
       * 모바일: 사진 | 브랜드 · 제목 한 줄, 말풍선은 아래 줄을 꽉 채운다(오른쪽 칸에 끼우면 좁아 세 줄로 꺾였다).
       */}
      <header className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-[14px] gap-y-[12px] sm:gap-x-[18px] sm:gap-y-[10px]">
        <BrandAvatar
          src={c.brandImage}
          name={c.brand}
          // 회색 바탕 위라 흰 칸 + 테두리로 또렷하게(사진이 없을 때의 기본 C도).
          className="size-[52px] rounded-[16px] border border-gray-200 bg-surface text-[28px] sm:row-span-2 sm:size-[64px] sm:rounded-[20px] sm:text-[34px]"
        />
        <div className="flex min-w-0 flex-col gap-[4px] max-sm:self-center">
          <p className="flex flex-wrap items-center gap-[6px] text-[14px] font-semibold text-gray-700">
            {c.brand}
          </p>
          <h1 className="text-[20px] leading-[1.3] font-bold break-keep text-gray-900 sm:text-[26px]">
            {c.title}
          </h1>
        </div>
        {/* 한 줄 소개는 브랜드가 매장에 건네는 말처럼 — 말풍선(브랜드 사진 쪽 왼쪽 위 모서리만 덜 둥글게) + 따옴표.
            소개가 비면 말풍선째 그리지 않는다(11-26 사용자 — 빈 따옴표만 떠 있었다). */}
        {c.summary?.trim() && (
          <p className="col-span-2 w-fit max-w-full rounded-[18px] rounded-tl-[6px] bg-surface px-[14px] py-[9px] text-[14px] leading-[1.55] break-keep text-gray-700 shadow-[0_1px_3px_rgba(16,24,40,0.06)] ring-1 ring-gray-200 sm:col-span-1 sm:col-start-2">
            <span aria-hidden className="mr-[3px] font-bold text-primary-400">
              “
            </span>
            {c.summary}
            <span aria-hidden className="ml-[3px] font-bold text-primary-400">
              ”
            </span>
          </p>
        )}
      </header>

      {/* 확정 전 "진행 내용을 하나씩 확인" 화면은 없앴다(11-30 사용자 "이런 페이지는 따로 안 필요할 거 같은데. 해봐야 기간, 해야 할 일 정도?")
          — "최종 확정하기"를 누르면 기간 · 해야 할 일만 담은 확인 창이 바로 뜬다. */}
      <>
          <div className="flex flex-col gap-[16px] py-[2px] sm:py-[6px]">
            <StatusPanel c={c} showSub={!action || !!action.keepSub} />
          </div>

          {confirmed && (
            <section
              ref={inboxRef}
              className="flex scroll-mt-[16px] flex-col gap-[14px]"
            >
              <SectionHead icon="/icons/open-folder.svg" title="진행 안내함" />
              <PanelCard
                className="gap-[12px] p-[14px] sm:p-[20px]"
                aria-label="진행 안내함"
              >
                <Tabs
                  selectedKey={inboxTab}
                  onSelectionChange={(k) => setTab(k as InboxTab)}
                >
                  {/*
                   * 모바일은 너비를 꽉 채운다. 칸 폭은 글자 길이대로 + 남는 폭을 나눠(flex-auto) —
                   * 같은 폭으로 나누면 "체크리스트"가 320px 화면에서 넘친다. 체크리스트는 "진행"을 뺀다.
                   */}
                  <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px] max-sm:w-full">
                    <Tabs.List aria-label="진행 안내함">
                      {tabs.map(([id, label]) => (
                        <Tabs.Tab
                          key={id}
                          id={id}
                          className="rounded-[13px] whitespace-nowrap max-sm:w-auto max-sm:min-w-0 max-sm:flex-auto max-sm:px-[10px] max-sm:text-[13px]"
                        >
                          {id === "checklist" ? (
                            <>
                              <span className="max-sm:hidden">진행&nbsp;</span>
                              체크리스트
                            </>
                          ) : (
                            label
                          )}
                          <Tabs.Indicator className="rounded-[13px]" />
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                  </Tabs.ListContainer>

                  <Tabs.Panel id="checklist" className="pt-[4px]">
                    <ol className="flex flex-col">
                      {contract && contractToken && contract.requestedAt && (
                        <CheckRow
                          date={kstDate(contract.requestedAt)}
                          title="매장 계약서 서명"
                          who={
                            contract.signedAt
                              ? `${contract.signedBy ? `${contract.signedBy} ` : ""}전자 서명함 · ${kstStamp(contract.signedAt)}`
                              : "요청 후 2일 이내 · 전자 서명"
                          }
                          state={contract.status === "signed" ? "done" : "todo"}
                          action={
                            contract.status !== "signed" && (
                              // 높이 32px → 곡률 13px.
                              <Button
                                size="sm"
                                onPress={() =>
                                  router.push(storeContractPath(contractToken))
                                }
                                className="h-[32px] rounded-[13px] font-bold"
                              >
                                서명하기
                              </Button>
                            )
                          }
                        />
                      )}
                      {checklist.map((k) => {
                        const list = photosOf(k.step);
                        const p = list[0];
                        const mine = list.filter((x) => x.by === "cafe").length;
                        // 체크는 admix가 올렸거나 확인했을 때 — 매장이 올리기만 했으면 아직 올릴 차례(카메라 버튼).
                        const done = stepDoneOf(c, k.step);
                        // 올리기 · 더 올리기는 점검일 당일에만(서버와 같은 기준), 10장까지.
                        const due =
                          !done && k.step !== "install" && k.date === today;
                        const open =
                          k.step !== "install" &&
                          k.date === today &&
                          mine < STORE_PHOTOS_PER_STEP;
                        // 확인 뒤에도 + 로 더 올리기 — 새 사진은 다시 검토 대기.
                        const canAdd = done && open && cat !== "done";
                        // 설치 방문 안내 — 설치 전까지 제목 옆에.
                        const visit =
                          k.step === "install" && c.installVisit && !p
                            ? c.installVisit
                            : null;
                        return (
                          <CheckRow
                            key={k.step}
                            date={k.date}
                            title={k.title}
                            chip={
                              k.day ? (
                                <RowChip>{k.day}일차</RowChip>
                              ) : visit ? (
                                <VisitChip v={visit} />
                              ) : undefined
                            }
                            who={k.who}
                            strongWho={k.step !== "install"}
                            state={done ? "done" : due ? "due" : "todo"}
                            action={
                              due && open ? (
                                <Button
                                  size="sm"
                                  isIconOnly
                                  aria-label="사진 올리기"
                                  onPress={() => openPhoto(k.step)}
                                  // 카메라 아이콘만 — 32px 네모, 곡률 32/2 - 3 = 13px(+ 버튼과 같다).
                                  className="size-[32px] min-w-0 rounded-[13px] px-0"
                                >
                                  <MaskIcon
                                    src="/icons/camera.svg"
                                    className="size-[15px]"
                                  />
                                </Button>
                              ) : canAdd ? (
                                <Button
                                  size="sm"
                                  variant="tertiary"
                                  isIconOnly
                                  aria-label="사진 더 올리기"
                                  onPress={() => openPhoto(k.step)}
                                  className="size-[32px] min-w-0 rounded-[13px] px-0"
                                >
                                  <Plus className="size-[15px]" />
                                </Button>
                              ) : null
                            }
                            aside={
                              p ? (
                                <StepPhotos
                                  title={k.day ? `${k.title} · ${k.day}일차` : k.title}
                                  photos={list}
                                  onDelete={
                                    cat !== "done"
                                      ? async (photoId) => {
                                          if (!(await commands.deletePhoto(c.id, photoId)))
                                            return false;
                                          collabToast.photoDeleted("사진 삭제 완료");
                                          return true;
                                        }
                                      : undefined
                                  }
                                />
                              ) : undefined
                            }
                          />
                        );
                      })}
                      <CheckRow
                        last
                        date={removalDayOf(c)}
                        title="종료·철수"
                        chip={
                          c.removalVisit && cat !== "done" ? (
                            <VisitChip v={c.removalVisit} />
                          ) : undefined
                        }
                        who="admix 철수, 남은 물품 전량 회수"
                        state={cat === "done" ? "done" : "todo"}
                      />
                    </ol>
                  </Tabs.Panel>

                  <Tabs.Panel id="notices" className="pt-[12px]">
                    {c.notices.length ? (
                      // 확인 안 한 공지는 펼쳐 두고, 확인한 공지는 접어 둔다.
                      <Accordion
                        allowsMultipleExpanded
                        hideSeparator
                        defaultExpandedKeys={c.notices
                          .filter((n) => !state.reads.includes(n.id))
                          .map((n) => n.id)}
                        className="flex flex-col gap-[8px]"
                      >
                        {[...c.notices]
                          .sort((a, b) => b.at.localeCompare(a.at))
                          .map((n) => {
                            const read = state.reads.includes(n.id);
                            const readBy = c.noticeReads?.[n.id];
                            const readText =
                              read && readBy
                                ? doneByText(readBy.by, readBy.at, "확인했습니다")
                                : null;
                            return (
                              <Accordion.Item
                                key={n.id}
                                id={n.id}
                                className="rounded-[18px] bg-gray-50 dark:bg-gray-100"
                              >
                                <Accordion.Heading>
                                  {/* 2줄 2칸 — 제목 | 확인함(접어도 보인다), 보낸 곳 · 시각 | 화살표. */}
                                  <Accordion.Trigger className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] gap-y-[2px] rounded-[18px] px-[16px] py-[16px] hover:bg-transparent sm:px-[20px]">
                                    <span className="col-start-1 row-start-1 flex flex-wrap items-center gap-x-[6px] gap-y-[2px]">
                                      {!read && (
                                        // 높이 20 → 곡률 7.
                                        <Chip
                                          size="sm"
                                          className="h-[20px] rounded-[7px] bg-red-500 px-[6px] text-[11px] font-bold text-white"
                                        >
                                          NEW
                                        </Chip>
                                      )}
                                      <span
                                        className={cn(
                                          "text-[15px] leading-[1.45] font-bold break-keep",
                                          read ? "text-gray-700" : "text-gray-900",
                                        )}
                                      >
                                        {n.title}
                                      </span>
                                    </span>
                                    <Accordion.Indicator className="col-start-2 row-start-2 ms-0 size-[16px] justify-self-end text-gray-400" />
                                    <small className="col-start-1 row-start-2 text-[12px] font-normal text-gray-500">
                                      {n.author} · {kstStamp(n.at)}
                                    </small>
                                    {read && (
                                      <span className="col-start-2 row-start-1 flex items-center gap-[4px] justify-self-end text-[12px] font-semibold text-gray-400">
                                        <MaskIcon
                                          src="/icons/square-check.svg"
                                          className="size-[13px] text-emerald-500/60 dark:text-emerald-600/60"
                                        />
                                        확인함
                                      </span>
                                    )}
                                  </Accordion.Trigger>
                                </Accordion.Heading>
                                <Accordion.Panel>
                                  <Accordion.Body className="flex flex-col gap-[10px] px-[16px] pt-0 pb-[16px] sm:px-[20px]">
                                    <p className="border-t border-gray-200 pt-[10px] text-[14px] leading-[1.65] break-keep whitespace-pre-line text-gray-700">
                                      {n.body}
                                    </p>
                                    {readText && (
                                      <p className="text-right text-[12px] text-gray-500">
                                        {readText}
                                      </p>
                                    )}
                                    {!read && (
                                      <div className="flex justify-end">
                                        {/* 높이 32 → 곡률 13. */}
                                        <Button
                                          size="sm"
                                          onPress={() => {
                                            // 안 읽은 공지가 없어지면 기본 탭이 체크리스트로 바뀌어서 — 공지 탭에 머문다.
                                            setTab("notices");
                                            commands.readNotice(c.id, n.id);
                                          }}
                                          className="h-[32px] rounded-[13px] px-[14px] text-[13px] font-bold"
                                        >
                                          확인
                                        </Button>
                                      </div>
                                    )}
                                  </Accordion.Body>
                                </Accordion.Panel>
                              </Accordion.Item>
                            );
                          })}
                      </Accordion>
                    ) : (
                      <div className="flex flex-col items-start gap-[10px] py-[12px] text-[13px]">
                        <p className="text-gray-500">진행 안내 없음</p>
                        <KakaoChannelAdd />
                        {/* 공지 메일은 확정 매장 회원 모두에게, 카카오톡은 마케팅 수신에서 카카오톡을 고른 채널 친구에게만 간다. */}
                        {me && !(me.marketing_consent && me.marketing_sms) && (
                          <Link
                            href={`/partners/profile#${MARKETING_ANCHOR}`}
                            className="inline-flex items-center gap-[2px] text-[12px] font-medium text-gray-500 underline decoration-gray-400 decoration-1 underline-offset-2"
                          >
                            [내 정보]에서 카카오톡 받기 켜기
                            <ChevronRight className="size-[12px] shrink-0" />
                          </Link>
                        )}
                      </div>
                    )}
                  </Tabs.Panel>
                </Tabs>
              </PanelCard>
            </section>
          )}
          {confirmed && <SectionGap />}

          {nextUi && runItemsOf(c).length > 0 && (
            <>
              <section className="flex flex-col gap-[14px]">
                <SectionHead icon="/icons/list.svg" title="진행 항목" />
                <RunItemsCard items={runItemsOf(c)} />
              </section>
              <SectionGap />
            </>
          )}

          {/*
           * 콜라보 내용 — 한눈에(진행 기간 · 설치 자리 · 받는 것) → 진행 순서(모집부터 완료까지 한 줄 흐름,
           * 줄마다 "매장" · "admix" 이름표) → 참여 안내(회색 상자).
           * 11-30 사용자 "콜라보 내용을 보기 쉽게, 읽히기 쉽게 … 구조도 바뀌어도 돼" — 예전: 매장이 할 일 | admix가 해줘요 | 받는 것
           * 세 칸 + 따로 일정 카드. "누가 무엇을"(11-08 사용자 선택)은 이름표로 남겼다.
           */}
          <section className="flex flex-col gap-[14px]">
            <SectionHead icon="/icons/note.svg" title={nextUi ? "콜라보 진행" : "콜라보 내용"} />
            {/* 새 UI는 한눈에 판 없이 진행 순서만 — 설치 자리는 진행 순서 설치 단계 줄로. */}
            {nextUi ? (
              <FlowTimeline c={c} today={today} />
            ) : (
              <>
                <CollabGlance c={c} />
                <CollabFlow c={c} today={today} />
              </>
            )}

            {/* 새 UI는 글자를 한 단계 크고 진하게 + 중요한 말은 굵게. 참여 취소는 아래 고정 줄로. */}
            <div className="flex flex-col items-start gap-[10px] rounded-[20px] bg-gray-100 px-[18px] py-[16px] sm:px-[24px]">
              <h3
                className={cn(
                  "flex items-center gap-[6px] font-bold",
                  nextUi ? "text-[16px] text-gray-900" : "text-[14px] text-gray-700",
                )}
              >
                <MaskIcon src="/icons/info.svg" className={nextUi ? "size-[18px]" : "size-[16px]"} />
                참여 안내
              </h3>
              <ul
                className={cn(
                  "flex list-disc flex-col pl-[18px] leading-[1.6] break-keep",
                  nextUi ? "gap-[6px] text-[14px] text-gray-700" : "gap-[4px] text-[13px] text-gray-600",
                )}
              >
                <li>
                  매장 한 곳은 한 번에 {em("콜라보 1건")}을 진행합니다. 기간(설치~철수)이
                  {" "}{em("겹치는 모집에는 신청할 수 없습니다.")}
                </li>
                <li>
                  {em("신청한 순서대로")} 광고주에게 보입니다. 광고주가 고른 매장에
                  최종 확정 요청을 드립니다.
                </li>
                <li>
                  {em("모집 마감까지")} 참여 · 미참여를 알려 주시기 바랍니다. {em("확정 요청 전까지는")}
                  {" "}부담 없이 참여를 취소하거나 다시 참여할 수 있습니다.
                </li>
                <li>
                  확정은 진행 항목을 모두 확인한 뒤 {em("매장이 직접")} 합니다. 확정 후
                  진행이 어려우면 {em("금전 책임은 없지만 이후 매칭에 참고됩니다.")}
                </li>
              </ul>
              {canWithdraw && !nextUi && (
                // 높이 36 → 곡률 15.
                <Button
                  size="sm"
                  variant="tertiary"
                  isPending={commands.pending}
                  className="h-[36px] rounded-[15px] border border-gray-300/60 bg-gray-200 px-[14px] text-[13px] font-semibold text-gray-800 data-[hovered=true]:bg-gray-300 data-[pressed=true]:bg-gray-300"
                  onPress={async () => {
                    if (await commands.withdraw(c.id))
                      collabToast.undone(
                        "참여를 취소했습니다. 미참여로 바뀌었고, 마감 전까지 다시 참여할 수 있습니다.",
                      );
                  }}
                >
                  참여 취소
                </Button>
              )}
            </div>
          </section>
      </>

      {/* 아래 고정 줄 — 관심 매체 선택 요약 줄(FavoritesView)과 같은 짙은 바탕 · 흰 글자 · 보라 버튼.
          위 칸들이 밝은 색이라, 지금 할 일이 짙은 줄로 떠서 눈에 먼저 들어온다. */}
      {action && (
        // 모바일은 한 단계 작게(글자 14 · 12px, 버튼 40px) — 아래 탭 바와 겹쳐 쌓여 화면을 많이 가렸다.
        <Card {...CALL_FAB_AVOID} className="sticky bottom-[12px] z-10 mt-[8px] flex-row flex-wrap items-center gap-[12px] rounded-[24px] border-0 bg-gray-800 px-[18px] py-[14px] shadow-[0px_4px_10px_0px_rgba(31,41,55,0.4)] max-sm:bottom-[calc(10px+var(--partners-tabbar-space,0px))] max-sm:flex-nowrap max-sm:gap-[10px] max-sm:rounded-[22px] max-sm:py-[12px] max-sm:pr-[12px] max-sm:pl-[16px] dark:bg-gray-200">
          <div className="flex min-w-0 flex-1 flex-col">
            <Card.Title className="text-[15px] font-bold text-white max-sm:text-[14px]">
              {action.title}
            </Card.Title>
            {action.sub && (
              <Card.Description className="text-[13px] break-keep text-white/60 max-sm:text-[12px]">
                {action.sub}
              </Card.Description>
            )}
          </div>
          {action.secondary && (
            <Button
              variant="ghost"
              isPending={commands.pending}
              onPress={() => void runAction(action.secondary?.kind ?? null)}
              // 짙은 줄 위 — 옅은 흰 바탕 · 흰 글자로 "참여"(보라)보다 한 단계 약하게.
              className="h-[46px] shrink-0 rounded-[20px] bg-white/10 px-[18px] text-[14px] font-semibold text-white data-[hovered=true]:bg-white/20 max-sm:h-[40px] max-sm:rounded-[17px] max-sm:px-[12px] max-sm:text-[13px]"
            >
              {action.secondary.button}
            </Button>
          )}
          {action.button && (
            <Button
              isDisabled={!action.kind}
              isPending={commands.pending}
              onPress={() => void runAction(action.kind)}
              // 높이 46px → 곡률 20px · 모바일 40px → 17px.
              className="h-[46px] shrink-0 rounded-[20px] bg-primary-500 px-[20px] text-[14px] font-bold text-white max-sm:h-[40px] max-sm:rounded-[17px] max-sm:px-[14px] max-sm:text-[13px]"
            >
              {action.kind === "photo" ? (
                // 대시보드 "사진 올리기"와 같은 camera.svg(11-08 사용자).
                <MaskIcon src="/icons/camera.svg" className="size-[16px]" />
              ) : action.kind === "restock" ? (
                <Package className="size-[16px]" />
              ) : action.kind === "apply" ? (
                <ArrowRight className="size-[16px]" />
              ) : (
                <CheckCircle2 className="size-[16px]" />
              )}
              {action.button}
            </Button>
          )}
        </Card>
      )}

      <Modal.Backdrop isOpen={dialogOpen} onOpenChange={setDialogOpen}>
        <Modal.Container placement="center" size="md">
          <Modal.Dialog aria-label="최종 확정">
            <ModalKind icon={CircleCheck}>최종 확정</ModalKind>
            <Modal.Header>
              <Modal.Heading className="text-[18px] font-bold break-keep text-gray-900">
                최종 확정하시겠습니까?
              </Modal.Heading>
            </Modal.Header>
            {/*
              기간 · 해야 할 일만(11-30 사용자 "해봐야 기간, 해야 할 일 정도?").
              11-30 사용자 "한 눈에" → 이름 | 내용 표 → "일정과 해야 할 일 보는 거 불편해! 깔끔하게" →
              일정은 설치 → 진행 → 철수 세 칸 흐름(점 · 선, 진행만 보라 점 + n일), 해야 할 일은 내용 먼저 한 줄 + 옆에 옅은 종류.
              약속 문장은 i 아이콘 옆 두 줄(사용자 "개행해 줘").
            */}
            <Modal.Body className="flex flex-col gap-[18px] break-keep">
              <ConfirmPlan c={c} />
              {/* 위 구분선 — 해야 할 일과 약속 문장을 나눈다(11-30 사용자 "위에 구분선 넣어줘"). */}
              <p className="flex items-start gap-[6px] border-t border-gray-100 pt-[16px] text-[13px] leading-[1.6] text-gray-500">
                <MaskIcon
                  src="/icons/info.svg"
                  className="mt-[3px] size-[15px] shrink-0 text-gray-400"
                />
                <span className="flex flex-col">
                  <b className="font-semibold text-gray-800">
                    확정은 브랜드와의 약속입니다.
                  </b>
                  {/* 11-30 사용자 "위에는 요체인데 밑에는 합니다체 … 하나로 통일" — 창에선 해요체로. 확정서 문서(ConfirmDocModal)는 합니다체 CONFIRM_SENTENCE 그대로. */}
                  확정하면 브랜드가 바로 매장별 물량을 정하고 준비를 시작합니다.
                </span>
              </p>
            </Modal.Body>
            <Modal.Footer className="flex gap-[8px]">
              <Button
                variant="tertiary"
                onPress={() => setDialogOpen(false)}
                className="h-[48px] shrink-0 rounded-[21px] px-[20px] text-[15px] font-semibold"
              >
                돌아가기
              </Button>
              <Button
                onPress={() => void finalConfirm()}
                isPending={commands.pending}
                className="h-[48px] flex-1 rounded-[21px] text-[15px] font-bold"
              >
                최종 확정
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* 참여 취소 확인 — 누르면 바로 미참여로 바뀌어서 한 번 더 묻는다. */}
      <Modal.Backdrop isOpen={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog aria-label="참여 취소">
            <ModalKind icon={TriangleAlert} danger>참여 취소</ModalKind>
            <Modal.Header>
              <Modal.Heading className="text-[18px] font-bold break-keep text-gray-900">
                참여를 취소하시겠습니까?
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <p className="text-[14px] leading-[1.6] break-keep text-gray-700">
                취소하면 미참여로 바뀝니다. {md(c.recruitEnd)} 마감 전까지는 다시 참여할 수 있습니다.
              </p>
            </Modal.Body>
            <Modal.Footer className="flex gap-[8px]">
              <Button
                variant="tertiary"
                onPress={() => setWithdrawOpen(false)}
                className="h-[48px] shrink-0 rounded-[21px] px-[20px] text-[15px] font-semibold"
              >
                돌아가기
              </Button>
              <Button
                variant="danger"
                isPending={commands.pending}
                onPress={async () => {
                  if (await commands.withdraw(c.id)) {
                    setWithdrawOpen(false);
                    collabToast.undone(
                      "참여를 취소했습니다. 미참여로 바뀌었고, 마감 전까지 다시 참여할 수 있습니다.",
                    );
                  }
                }}
                className="h-[48px] flex-1 rounded-[21px] text-[15px] font-bold"
              >
                참여 취소
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* 최종 확정 요청 거절 — 사유는 선택(11-30 사용자). 거절하면 미참여로 닫히고 어드민에 사유가 남는다. */}
      <Modal.Backdrop isOpen={declineOpen} onOpenChange={setDeclineOpen}>
        <Modal.Container placement="center" size="md">
          <Modal.Dialog aria-label="최종 확정 요청 거절">
            <ModalKind icon={TriangleAlert} danger>확정 요청 거절</ModalKind>
            <Modal.Header>
              <Modal.Heading className="text-[18px] font-bold break-keep text-gray-900">
                최종 확정 요청을 거절하시겠습니까?
              </Modal.Heading>
            </Modal.Header>
            {/* 위 설명 문단은 뺐다 — "다시 참여하려면 …"만 사유 칸 아래 i 아이콘과(11-30 사용자). */}
            <Modal.Body className="flex flex-col gap-[8px]">
              <TextField
                value={declineReason}
                onChange={setDeclineReason}
                maxLength={DECLINE_REASON_MAX}
                className="flex flex-col gap-[6px]"
              >
                <Label className="text-[13px] font-semibold text-gray-700">
                  거절 사유
                  <span className="ml-[4px] font-medium text-gray-400">선택</span>
                </Label>
                <TextArea
                  variant="secondary"
                  rows={3}
                  placeholder="예) 그 주에 매장 공사 예정"
                  className="resize-none"
                />
              </TextField>
              <div className="flex items-start justify-between gap-[12px]">
                <p className="flex items-start gap-[6px] text-[13px] leading-[1.5] break-keep text-gray-500">
                  <MaskIcon
                    src="/icons/info.svg"
                    className="mt-[2px] size-[15px] shrink-0 text-gray-400"
                  />
                  다시 참여하려면 담당자에게 알려 주시기 바랍니다.
                </p>
                <span className="shrink-0 text-[12px] leading-[19.5px] text-gray-400">
                  {declineReason.length} / {DECLINE_REASON_MAX}
                </span>
              </div>
            </Modal.Body>
            <Modal.Footer className="flex gap-[8px]">
              <Button
                variant="tertiary"
                onPress={() => setDeclineOpen(false)}
                className="h-[48px] shrink-0 rounded-[21px] px-[20px] text-[15px] font-semibold"
              >
                돌아가기
              </Button>
              <Button
                // 다른 창의 삭제 · 거절 버튼과 같은 빨강 채움(11-30 사용자 "다른 팝업과 동일한 버튼의 색으로 … red로" — 잠깐 옅은 빨강이었다).
                variant="danger"
                isPending={commands.pending}
                onPress={async () => {
                  if (await commands.decline(c.id, declineReason)) {
                    setDeclineOpen(false);
                    setDeclineReason("");
                    collabToast.declined("최종 확정 요청 거절 완료");
                  }
                }}
                className="h-[48px] flex-1 rounded-[21px] text-[15px] font-bold"
              >
                거절하기
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}

/** 거절 사유 최대 글자 수 — 서버 CollabDeclineIn.reason 과 같게. */
const DECLINE_REASON_MAX = 500;

/** 임시 승인으로 들어와 인증 전 — 주소로 바로 들어와도 상세는 그리지 않고, 안내 창을 띄운다(링크로 올 땐 ProvisionalGate 가 미리 막는다). */
function ProvisionalLocked({ lock }: { lock: BizLock }) {
  useOpenProvisionalGateOnMount();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
      <p className="text-[15px] font-semibold break-keep text-gray-900">
        {BIZ_LOCK_COPY[lock].inline}
      </p>
      <Link href={PROFILE_BIZ_HREF} className="text-[14px] font-semibold">
        {BIZ_LOCK_COPY[lock].link}
      </Link>
    </div>
  );
}

/**
 * 고른 매장에서 볼 수 없는 콜라보 — 매장이 여러 곳이면 이 콜라보가 보이는 다른 매장으로 바꾸는 버튼.
 * 메일 · 알림톡 바로가기 주소엔 매장 ID를 넣지 않아(주소에 드러나지 않게) 지금 고른 매장으로 열린다.
 */
function OtherStoreSwitch({ id }: { id: string }) {
  const { stores, store, setStore } = useSelectedPartnerStore();
  const others = stores.filter((s) => s.id !== store?.id);
  const lists = useQueries({
    queries: others.map((s) => ({
      queryKey: partnersKeys.storeCollabs(s.id),
      queryFn: () => partnersApi.storeCollabs(s.id),
      staleTime: 0,
    })),
  });
  const seen = others.filter((_, i) =>
    lists[i]?.data?.items.some((c) => c.id === id),
  );
  if (seen.length === 0) return null;
  return (
    <div className="mt-[4px] flex flex-col items-center gap-[10px]">
      <p className="text-[14px] break-keep text-gray-600">
        다른 매장에서 볼 수 있습니다. 매장을 바꿔 주시기 바랍니다.
      </p>
      <div className="flex flex-wrap justify-center gap-[8px]">
        {seen.map((s) => (
          <Button
            key={s.id}
            variant="tertiary"
            onPress={() => setStore(s.id)}
            className="h-[36px] rounded-[15px] border border-gray-300/60 bg-gray-200 px-[14px] text-[13px] font-semibold text-gray-800 data-[hovered=true]:bg-gray-300 data-[pressed=true]:bg-gray-300"
          >
            <ArrowLeftRight className="size-[14px]" aria-hidden />
            {s.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

function DetailById({
  id,
  from,
  tab,
}: {
  id: string;
  from?: CollabFrom;
  tab?: InboxTab;
}) {
  const { state, agreed, stores, store, isLoading } = usePartnerWorkspace();
  const bizLock = useBizLock();
  if (isLoading) return <LoadingState />;
  // 협약 · 매장 연결이 먼저 — 그다음 임시 승인(11-16 사용자: 목록만 보고 상세 · 신청 · 확정은 어드민 인증 완료 뒤).
  if (bizLock && agreed && stores.length > 0)
    return <ProvisionalLocked lock={bizLock} />;
  const c = state.collabs.find((x) => x.id === id);
  if (!c) {
    // 협약 전 · 매장 연결 전이면 콜라보를 볼 수 없다 — 대시보드(StartGate)와 같은 안내.
    const locked = !agreed || stores.length === 0;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold break-keep text-gray-900">
          {!agreed
            ? "협약서를 작성해야 볼 수 있습니다."
            : stores.length === 0
              ? "매장을 연결하면 볼 수 있습니다."
              : `${store?.name ?? "이 매장"}에서 볼 수 있는 콜라보가 아닙니다.`}
        </p>
        {agreed && stores.length > 1 && <OtherStoreSwitch id={id} />}
        <Link
          href={
            !agreed
              ? "/partners/join/agreement"
              : locked
                ? "/partners/join/store"
                : "/partners/collabs"
          }
          className="text-[14px] font-semibold"
        >
          {!agreed
            ? "협약서 작성하러 가기"
            : locked
              ? "매장 연결하러 가기"
              : "콜라보 참여로"}
        </Link>
      </div>
    );
  }
  return <Detail key={c.id} c={c} from={from} initialTab={tab} />;
}

export function CollabDetail({
  id,
  from,
  tab,
}: {
  id: string;
  from?: string;
  tab?: string;
}) {
  // 모르는 값(?from=abc)은 무시 — 콜라보 목록에서 온 것처럼 "목록으로".
  const known =
    from && Object.hasOwn(COLLAB_FROM, from) ? (from as CollabFrom) : undefined;
  // ?tab=notices(공지 알림 바로가기)만 받는다.
  const inbox: InboxTab | undefined = tab === "notices" ? "notices" : undefined;
  return (
    <PartnerOnly>
      <DetailById id={id} from={known} tab={inbox} />
    </PartnerOnly>
  );
}
