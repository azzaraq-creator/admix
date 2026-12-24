"use client";

import { Button, Card, Link, Modal, SuccessIcon, toast } from "@heroui/react";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";

import { CALL_FAB_AVOID } from "@/components/common/CallFab";
import { MediaImage } from "@/components/common/MediaImage";
import { ModalKind } from "@/components/common/ModalKind";
import { useMyBrands } from "@/hooks/partners";
import { COLLAB_GRADE_TONE } from "@/lib/partners";
import { TOAST_TIMEOUT } from "@/hooks/useSonner";
import { mdw, type StoreRef } from "@/lib/advertiserPreview";
import { mediaSrc } from "@/lib/media";
import { addDays } from "@/lib/partnersPreview";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { openBizGate, useAdvBizLock } from "../workspace/ProvisionalGate";
import { StatusChip } from "../workspace/workspaceUi";

/*
 * 광고주 콜라보 화면 공용 — 주소 · 매장 사진 · 아래 고정 줄 · 확인 창(브랜드는 내 브랜드, useMyBrands).
 * 제휴사 화면(workspace/*)과 같은 유리 카드 · HeroUI 컴포넌트로 그린다.
 */

/**
 * 콜라보 상세를 목록 밖에서 열 때 붙이는 출발 화면(?from=) — 상세 맨 위 버튼이 "목록으로" 대신 "뒤로가기"가 된다.
 * 값은 돌아갈 기록이 없을 때(새 탭 등) 대신 갈 주소.
 */
export const ADV_FROM = {
  dashboard: "/partners/dashboard",
} as const;
export type AdvFrom = keyof typeof ADV_FROM;
export const advCollabHref = (id: string, from?: AdvFrom) =>
  `/partners/collabs/${id}${from ? `?from=${from}` : ""}`;
export const ADV_NEW_HREF = "/partners/collabs/new";
export const ADV_FIND_HREF = "/partners/find";
export const ADV_BRANDS_HREF = "/partners/brands";
/** 내 브랜드 — 들어가자마자 브랜드 등록 창을 열고, 등록하면 새 의뢰서로 간다(브랜드 없이 새 의뢰를 누른 때 · 11-23). */
export const ADV_BRANDS_NEW_HREF = `${ADV_BRANDS_HREF}?new=1`;

/**
 * 목적격 조사 — "참 커피를" · "예시 카페 R을". 끝 글자 받침으로 고르고, 영문 · 숫자는 읽는 소리로(엘 · 엠 · 엔 · 알 / 영 · 일 · 삼 · 육 · 칠 · 팔).
 */
export function eulReul(word: string) {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0);
  const batchim =
    code >= 0xac00 && code <= 0xd7a3
      ? (code - 0xac00) % 28 !== 0
      : /[LMNRlmnr013678]/.test(last);
  return `${word}${batchim ? "을" : "를"}`;
}

/** 짧은 알림(예시 화면이라 결과는 이 탭에만 남는다). */
export const say = (text: string) => toast(text, { timeout: TOAST_TIMEOUT });

/** 끝난 일 알림 — 아이콘만 체크(글자 색은 say 와 같음). 11-26 사용자 "아이콘을 체크로". */
export const sayDone = (text: string) =>
  toast(text, { timeout: TOAST_TIMEOUT, indicator: <SuccessIcon data-slot="toast-default-icon" /> });

/** 매장 사진 — 없으면 이름 첫 글자. 크기 · 곡률은 className 으로. */
export function StoreThumb({
  store,
  className,
}: {
  store: Pick<StoreRef, "name" | "image"> | undefined;
  className?: string;
}) {
  const base =
    "relative flex size-[40px] shrink-0 items-center justify-center overflow-hidden rounded-[12px] bg-gray-100 text-[15px] font-bold text-gray-500";
  if (store?.image)
    return (
      <span className={cn(base, className)}>
        <MediaImage
          src={mediaSrc(store.image)}
          alt={store.name}
          fill
          sizes="64px"
          className="object-cover"
        />
      </span>
    );
  return (
    <span aria-hidden className={cn(base, className)}>
      {/* 예시 매장("예시 카페 R")은 끝 글자, 실제 매장은 첫 글자. */}
      {(store?.name ?? "?").replace(/^예시\s*(카페|베이커리)\s*/, "").slice(0, 1)}
    </span>
  );
}

export { StepNum } from "@/components/collabPlan/NumberedSections";

/** 등급 글자 칸 — S · A · B · C. 없으면 그리지 않거나(기본) showEmpty 면 흰 바탕 · 테두리에 "-". */
export function GradeMark({
  grade,
  showEmpty = false,
  className,
}: {
  grade: StoreRef["grade"];
  showEmpty?: boolean;
  className?: string;
}) {
  if (!grade)
    return showEmpty ? (
      <span
        aria-label="등급 미정"
        className={cn(
          "inline-flex size-[18px] shrink-0 items-center justify-center rounded-[6px] border border-gray-300 bg-surface text-[11px] leading-none font-bold text-gray-400",
          className,
        )}
      >
        -
      </span>
    ) : null;
  return (
    <span
      aria-label={`${grade}등급`}
      className={cn(
        "inline-flex size-[18px] shrink-0 items-center justify-center rounded-[6px] text-[11px] leading-none font-bold text-white",
        COLLAB_GRADE_TONE[grade] ?? COLLAB_GRADE_TONE.C,
        className,
      )}
    >
      {grade}
    </span>
  );
}

export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="group/more flex shrink-0 items-center gap-[2px] text-[13px] font-semibold text-gray-500 no-underline hover:text-gray-900"
    >
      {children}
      <ArrowRight className="size-[14px] transition-transform duration-200 ease-out group-hover/more:translate-x-[4px] motion-reduce:transition-none" />
    </Link>
  );
}

/** 할 일 줄의 덧말(지금 상태 · 남는 마지막 날) — 새 UI 경고 칩과 같은 크기의 회색 칩. */
export function InfoChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <StatusChip tone="gray" className={cn("h-[20px] shrink-0 rounded-[7px] px-[7px] text-[11px] text-gray-700", className)}>
      {children}
    </StatusChip>
  );
}

/** DayStrip 휴무일 칸 — 옅은 바탕에 진행 칸과 같은 회색 빗금. */
const OFF_DAY = "bg-gray-100 bg-[repeating-linear-gradient(135deg,var(--color-gray-400)_0_1px,transparent_1px_3px)]";

/**
 * 콜라보 기간을 날마다 한 칸씩 — 진행하는 날은 중간 회색, 매장 휴무일은 옅은 바탕에 빗금(빈 칸처럼 보이지 않게, 색은 하나만). 칸마다 마우스를 올리면 날짜.
 * 옆 글("5일 진행")이 같은 내용을 말해 화면 읽기 도구에는 숨긴다.
 * 10일이 넘으면 틈 있는 칸으로는 한 칸이 1px 아래로 줄어 한 줄 막대로 붙이고, 휴무일만 옅은 눈금으로 남긴다.
 */
export function DayStrip({
  start,
  end,
  closed,
  className,
}: {
  start: string;
  end: string;
  /** 쉬는 날(YYYY-MM-DD). */
  closed: readonly string[];
  className?: string;
}) {
  if (!start || !end || end < start) return null;
  const off = new Set(closed);
  const days: string[] = [];
  for (let d = start; d <= end && days.length < 120; d = addDays(d, 1)) days.push(d);
  const solid = days.length > 10;
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-[6px] w-[72px] shrink-0",
        solid ? "overflow-hidden rounded-[2px]" : "gap-[2px]",
        className,
      )}
    >
      {days.map((d) => (
        <span
          key={d}
          title={`${mdw(d)}${off.has(d) ? " 휴무" : ""}`}
          className={cn("flex-1", !solid && "rounded-[2px]", off.has(d) ? OFF_DAY : "bg-gray-400")}
        />
      ))}
    </span>
  );
}

/** 이름 · 값 두 칸 목록 — 의뢰 내용 · 계산서 정보. 모바일은 이름 위 · 값 아래. */
export function InfoRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid text-[14px] sm:grid-cols-[120px_minmax(0,1fr)]">
      {rows.map(([k, v], i) => (
        <div key={k} className="contents">
          <dt
            className={cn(
              "pt-[10px] text-[13px] font-medium text-gray-500 sm:py-[11px]",
              i > 0 && "border-t border-gray-100",
            )}
          >
            {k}
          </dt>
          <dd
            className={cn(
              "pb-[10px] leading-[1.6] break-keep whitespace-pre-wrap text-gray-900 sm:py-[11px]",
              i > 0 && "sm:border-t sm:border-gray-100",
            )}
          >
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * 아래 고정 줄 — 제휴사 상세와 같은 짙은 바탕 · 흰 글자 · 보라 버튼. 지금 할 일이 짙은 줄로 떠서 먼저 보인다.
 * 모바일은 아래 탭 바 위로(--partners-tabbar-space).
 * 새 UI는 내용이 짧아도 늘 화면 맨 아래 — 부모(상세 칸 · flex-1)의 남는 높이를 mt-auto 로 밀고, 줄 아래 여백(상세 pb 24 + 본문 pb)을
 * 음수 mb 로 덮어 스크롤 끝에서도 붙어 있을 때(bottom)와 같은 자리에 선다. 이 줄은 상세 칸의 마지막 칸이어야 한다.
 */
export function ActionBar({
  title,
  sub,
  icon,
  iconClassName,
  stack = false,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  /** 제목 앞 동그라미 아이콘(12-01 광고주 진행 여부 줄). */
  icon?: ReactNode;
  /** 아이콘 동그라미 색(기본 반투명 흰색). */
  iconClassName?: string;
  /** 휴대폰에서 버튼을 제목 아래 한 줄로 반씩 — 제목이 길어 옆에 두면 여러 줄로 접힐 때. */
  stack?: boolean;
  children?: ReactNode;
}) {
  const nextUi = useUiMode() === "next";
  return (
    <Card
      {...CALL_FAB_AVOID}
      className={cn(
        "sticky bottom-[12px] z-10 mt-[8px] flex-row flex-wrap items-center gap-[12px] rounded-[24px] border-0 bg-gray-800 px-[18px] py-[14px] shadow-[0px_4px_10px_0px_rgba(31,41,55,0.4)] max-sm:bottom-[calc(10px+var(--partners-tabbar-space,0px))] max-sm:flex-nowrap max-sm:gap-[10px] max-sm:rounded-[22px] max-sm:py-[12px] max-sm:pr-[12px] max-sm:pl-[16px] dark:bg-gray-200",
        stack && "max-sm:flex-wrap max-sm:pr-[16px]",
        nextUi && "mt-auto max-sm:-mb-[30px] sm:-mb-[44px]",
      )}
    >
      {icon && (
        <span
          aria-hidden
          className={cn(
            "flex size-[40px] shrink-0 items-center justify-center rounded-full bg-white/10 text-white max-sm:size-[34px] dark:bg-black/10",
            iconClassName,
          )}
        >
          {icon}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Card.Title className="text-[15px] font-bold break-keep text-white max-sm:text-[14px]">
          {title}
        </Card.Title>
        {sub && (
          <Card.Description className="text-[13px] break-keep text-white/60 max-sm:text-[12px]">
            {sub}
          </Card.Description>
        )}
      </div>
      {stack ? <div className="flex shrink-0 gap-[8px] max-sm:w-full max-sm:*:flex-1">{children}</div> : children}
    </Card>
  );
}

/** 고정 줄 안 버튼 — 높이 46px → 곡률 20px · 모바일 40px → 17px. */
export const BAR_BUTTON =
  "h-[46px] shrink-0 rounded-[20px] bg-primary-500 px-[20px] text-[14px] font-bold text-white max-sm:h-[40px] max-sm:rounded-[17px] max-sm:px-[14px] max-sm:text-[13px]";
export const BAR_GHOST =
  "h-[46px] shrink-0 rounded-[20px] bg-white/10 px-[16px] text-[14px] font-semibold text-white data-[hovered=true]:bg-white/20 max-sm:h-[40px] max-sm:rounded-[17px] max-sm:px-[12px] max-sm:text-[13px] dark:bg-black/10 dark:text-gray-900";

/**
 * 확인 창 — 제목 · 본문 · [닫기 | 확인]. danger 면 확인 버튼이 빨강.
 * 새 UI는 "띠" 모양 — 위 머리 띠에 무슨 창인지(kind, 없으면 확인 버튼 글자)와 닫기 X, 선 아래 질문과 설명, 아래 회색 바닥 띠에 버튼.
 */
export function ConfirmModal({
  isOpen,
  onOpenChange,
  title,
  kind,
  icon,
  children,
  confirmLabel,
  onConfirm,
  danger = false,
  isDisabled = false,
  example = true,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** 새 UI 머리 띠 이름 — 확인 버튼 글자("취소" · "보내기")만으론 무슨 창인지 모를 때. */
  kind?: string;
  /** 새 UI 머리 띠 아이콘 — 없으면 보내기(빨강 창은 경고). */
  icon?: ComponentProps<typeof ModalKind>["icon"];
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  danger?: boolean;
  isDisabled?: boolean;
  /** 예시 데이터 안내 한 줄 — 실제 동작(브랜드 등록 안내 등)이면 false. */
  example?: boolean;
}) {
  const nextUi = useUiMode() === "next";
  const exampleNote = example && (
    <small className="text-[12px] text-gray-400">예시 화면 — 이 탭에만 기록되고 실제 발행 · 결제 · 전송은 없습니다.</small>
  );
  if (nextUi)
    return (
      <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <Modal.Container placement="center" size="md">
          <Modal.Dialog aria-label={title}>
            <ModalKind icon={icon ?? (danger ? TriangleAlert : "/icons/stroke-send.svg")} danger={danger}>
              {kind ?? confirmLabel}
            </ModalKind>
            <Modal.Body className="flex flex-col gap-[8px]">
              <Modal.Heading>{title}</Modal.Heading>
              <div className="flex flex-col gap-[2px] text-[14px] leading-[1.6] break-keep text-gray-600">
                {children}
                {exampleNote}
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="tertiary" onPress={() => onOpenChange(false)}>
                닫기
              </Button>
              <Button variant={danger ? "danger" : "primary"} isDisabled={isDisabled} onPress={onConfirm}>
                {confirmLabel}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    );
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" size="md">
        <Modal.Dialog aria-label={title}>
          <Modal.Header>
            <Modal.Heading className="text-[18px] font-bold break-keep text-gray-900">
              {title}
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-[8px] text-[14px] leading-[1.6] break-keep text-gray-600">
            {children}
            {exampleNote}
          </Modal.Body>
          <Modal.Footer className="flex gap-[8px]">
            <Button
              variant="tertiary"
              onPress={() => onOpenChange(false)}
              className="h-[48px] shrink-0 rounded-[21px] px-[20px] text-[15px] font-semibold"
            >
              닫기
            </Button>
            <Button
              variant={danger ? "danger" : "primary"}
              isDisabled={isDisabled}
              onPress={onConfirm}
              className="h-[48px] flex-1 rounded-[21px] text-[15px] font-bold"
            >
              {confirmLabel}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * "새 콜라보 의뢰" 버튼(대시보드 · 내 콜라보) — 등록한 브랜드가 없으면 먼저 등록하라는 창을 띄우고,
 * "브랜드 등록하기"를 누르면 내 브랜드로 가서 등록 창까지 바로 연다(11-11 사용자). dialog 는 화면에 한 번 그린다.
 */
export function useNewRequestStart() {
  const router = useRouter();
  const brands = useMyBrands();
  const [needBrand, setNeedBrand] = useState(false);
  // 사업자등록증 승인 전 광고주는 의뢰서 대신 승인 안내 창(11-17 사용자).
  const advLock = useAdvBizLock();
  const start = async () => {
    if (advLock) {
      openBizGate();
      return;
    }
    const list = brands.data ?? (await brands.refetch()).data ?? [];
    if (list.length) router.push(ADV_NEW_HREF);
    else setNeedBrand(true);
  };
  const dialog = (
    <ConfirmModal
      isOpen={needBrand}
      onOpenChange={setNeedBrand}
      title="브랜드를 먼저 등록해 주시기 바랍니다"
      kind="브랜드 등록"
      icon="/icons/stroke-octogram.svg"
      confirmLabel="브랜드 등록하기"
      example={false}
      onConfirm={() => {
        setNeedBrand(false);
        router.push(ADV_BRANDS_NEW_HREF);
      }}
    >
      <p>콜라보는 등록한 브랜드로 의뢰합니다. 내 브랜드에서 브랜드를 등록하면 바로 의뢰할 수 있습니다.</p>
    </ConfirmModal>
  );
  return { start, dialog };
}

/** 인쇄 · PDF 저장 — 문서 본문만 새 창에 담아 브라우저 인쇄 창을 연다(기본협약 인쇄와 같은 방식). */
export const PRINT_CSS = `
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; color: #1a1a1f; font-size: 10.5pt; line-height: 1.55; word-break: keep-all; }
  h1 { font-size: 17pt; margin: 0 0 2pt; }
  h1.title { border-bottom: 1.5pt solid #1a1a1f; padding-bottom: 6pt; margin-bottom: 10pt; }
  h2 { font-size: 11pt; margin: 14pt 0 5pt; }
  p { margin: 0 0 4pt; }
  small { color: #6b6b76; }
  .muted { color: #6b6b76; }
  dl.info { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(var(--rows), auto); grid-auto-flow: column; margin: 0 0 10pt; border-top: 0.75pt solid #8a8a95; }
  dl.info[data-cols="1"] { grid-template-columns: 1fr; }
  .info div { display: flex; border-bottom: 0.5pt solid #c9c9d1; }
  .info .c1 { border-right: 0.5pt solid #c9c9d1; }
  .info dt { flex: none; width: 60pt; padding: 3pt 6pt; background: #f3f3f6; color: #6b6b76; font-size: 8.5pt; border-right: 0.5pt solid #c9c9d1; }
  .info dd { margin: 0; padding: 3pt 6pt; font-weight: 600; }
  .sum { display: grid; grid-template-columns: repeat(4, 1fr); margin: 8pt 0; border-top: 0.5pt solid #c9c9d1; border-left: 0.5pt solid #c9c9d1; }
  .sum div { padding: 5pt 7pt; border-right: 0.5pt solid #c9c9d1; border-bottom: 0.5pt solid #c9c9d1; }
  .sum span { display: block; font-size: 8pt; color: #6b6b76; }
  .sum b { font-size: 12pt; }
  table { width: 100%; border-collapse: collapse; margin: 6pt 0; font-size: 9.5pt; border-top: 1.5pt solid #1a1a1f; }
  th, td { border-bottom: 0.5pt solid #c9c9d1; padding: 4pt 6pt; vertical-align: top; text-align: left; }
  th { background: #f3f3f6; }
  td small { display: block; }
  .right { text-align: right; }
  .center { text-align: center; }
  .pre { white-space: pre-wrap; }
  .total td { font-weight: 700; background: #f8f8fa; }
  .foot { margin-top: 14pt; font-size: 8.5pt; color: #6b6b76; }
  .noprint { display: none; }
`;

export function printHtml(title: string, html: string | undefined) {
  const win = window.open("", "_blank", "width=900,height=1000");
  if (!html || !win) return;
  win.document.write(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title><style>${PRINT_CSS}</style></head><body>${html}</body></html>`,
  );
  win.document.close();
  win.focus();
  win.print();
}
