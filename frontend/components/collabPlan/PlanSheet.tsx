"use client";

/**
 * 콜라보 의뢰 기획안 — 항목별 수정 전 · 후 비교(PlanCompare)와 항목별로 고치기(PlanEditor), 차수 기록(PlanHistory).
 * 어드민 "콜라보 의뢰 → 기획안"과 광고주 내 콜라보 상세 "기획안" 탭이 같이 쓴다(085, 2026-11-12 사용자).
 * 바깥 카드는 쓰는 쪽이 감싼다. 안에는 테두리 상자 없이 줄 · 옅은 회색 칸만.
 */
import {
  Button,
  Checkbox,
  Chip,
  ComboBox,
  DateField,
  DateRangePicker,
  Input,
  Label,
  ListBox,
  Radio,
  RadioGroup,
  RangeCalendar,
  Select,
  Separator,
  TextArea,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import { ArrowRight, ChevronRight, CircleAlert, CircleCheck, CircleDashed, Paperclip, Plus, RotateCcw, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";

import { HEROUI_CHECKBOX_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { FilePreviewModal, fileSizeText } from "@/components/collabPlan/FilePreview";
import { NumberedSections, type NumberedSection, type SectionRow } from "@/components/collabPlan/NumberedSections";
import { MaskIcon } from "@/components/common/MaskIcon";
import {
  COURSE,
  ITEM_EXAMPLE,
  ITEM_HINT,
  ITEM_LABEL,
  PREP_KEYS,
  PREP_LABEL,
  PREP_SHORT,
  checkpoints,
  chosenMidReports,
  estimateText,
  mdw,
  mdwRange,
  type BaseItem,
  type PrepKey,
} from "@/lib/advertiserPreview";
import {
  AUTHOR_LABEL,
  BASE_ITEMS,
  changedKeys,
  makeCheckText,
  contactOf,
  derivedOf,
  estimateLine,
  fieldLabel,
  fieldText,
  filesOf,
  MAKE_CHECK_LABEL,
  MID_REPORT_MAX,
  midReportsOf,
  OPS_DEFAULT,
  OPS_KEYS,
  OPS_LABEL,
  OPS_MAX,
  opsKey,
  PLAN_FILE_ACCEPT,
  PLAN_FILE_MAX,
  PLAN_FILE_MAX_COUNT,
  roundLabel,
  roundNo,
  scheduleParts,
  shownFields,
  storeText,
  type MakeCheck,
  type PlanAuthor,
  type PlanContact,
  type PlanContent,
  type OpsKey,
  type PlanFieldKey,
  type PlanFile,
  type PlanOps,
  type PlanStore,
  type PlanVersion,
  type SchedulePart,
} from "@/lib/collabPlan";
import { extractApiError } from "@/lib/apiError";
import { formatPhone, formatPhoneInput, PHONE_INPUT_MAX_LENGTH } from "@/lib/phone";
import { PREVIEW_TODAY, addDays, periodDays } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

const NOTE_MAX = 300;

/**
 * 의뢰서 모양(PlanCompare look="doc") — 어드민 기획안 탭(2026-11-18 사용자: "의뢰서는 의뢰서처럼 깔끔하게").
 * 의뢰서 탭 표와 같은 모양: 위 굵은 검정 선 · 줄마다 옅은 선 · 회색 이름 칸 | 값 칸, 둥근 상자 없이 각지게.
 * 광고주 화면(기본 모양)은 그대로.
 */
const DocLook = createContext(false);
/** 차수 · 첨부 쓴 쪽 이름 — 기본은 어드민 이름(광고주), 브랜드 화면은 BRAND_AUTHOR_LABEL 로 감싼다(11-27 사용자). */
export const PlanAuthorLabels = createContext<Record<PlanAuthor, string>>(AUTHOR_LABEL);
const DOC_ROW = "grid grid-cols-1 sm:grid-cols-[132px_minmax(0,1fr)]";
const DOC_LABEL = "flex bg-gray-50 px-[12px] py-[11px] text-sm font-semibold text-tone-4a5565";
const DOC_VALUE = "min-w-0 px-[12px] py-[11px]";

/**
 * 추가 기획 첨부 받기 — 쓰는 쪽(어드민 · 광고주)이 자기 API 로 파일을 받아 준다. 누르면 미리보기 창(사진 · PDF), 그 밖은 내려받기.
 * (2026-11-12 사용자: "첨부한 파일이 안 떠" · "어드민도 파일을 첨부할 수 있게", 11-17 "열기 말고 미리보기")
 */
export interface PlanFileActions {
  load: (f: PlanFile) => Promise<Blob>;
  onError?: (err: unknown) => void;
}

/**
 * 첨부 파일 — 광고주 첨부 · admix 첨부 두 묶음(2026-11-12 사용자: "구분해 줘").
 * 묶음 이름(작은 회색 글)은 두 쪽 파일이 같이 있을 때만 — 한쪽뿐이면 뺀다(11-17 사용자: "광고주 첨부" 없애줘).
 * 줄은 아이콘 · 이름 · 크기 · 미리보기, 고치는 중이면 admix 파일에 빼기.
 */
function FileList({
  files,
  actions,
  onRemove,
}: {
  files: PlanFile[];
  actions?: PlanFileActions;
  onRemove?: (f: PlanFile) => void;
}) {
  const [preview, setPreview] = useState<PlanFile | null>(null);
  const [open, setOpen] = useState(false);
  const authorLabels = useContext(PlanAuthorLabels);
  if (!files.length) return null;
  const groups = (["advertiser", "admix"] as const)
    .map((by) => ({ by, files: files.filter((f) => f.by === by) }))
    .filter((g) => g.files.length);
  return (
    <div className="flex flex-col gap-[10px]">
      {groups.map((g) => (
        <div key={g.by} className="flex flex-col gap-[6px]">
          {groups.length > 1 && <span className="text-xs font-medium text-disabled">{authorLabels[g.by]} 첨부</span>}
          <ul className="flex flex-col gap-[6px]">
            {g.files.map((f) => (
              <FileRow
                key={f.id}
                file={f}
                onPreview={
                  actions &&
                  (() => {
                    setPreview(f);
                    setOpen(true);
                  })
                }
                onRemove={onRemove}
              />
            ))}
          </ul>
        </div>
      ))}
      {actions && preview && (
        <FilePreviewModal
          key={preview.id}
          file={preview}
          load={() => actions.load(preview)}
          isOpen={open}
          onOpenChange={setOpen}
          onError={actions.onError}
        />
      )}
    </div>
  );
}

/** 파일 한 줄 — 아이콘 · 이름 옆 크기(11-17 사용자: "파일명 오른쪽에") · 미리보기. */
function FileRow({
  file: f,
  onPreview,
  onRemove,
}: {
  file: PlanFile;
  onPreview?: () => void;
  onRemove?: (f: PlanFile) => void;
}) {
  const doc = useContext(DocLook);
  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-[8px] border border-gray-200 bg-surface py-[6px] pr-[6px] pl-[12px]",
        doc ? "rounded-[4px]" : "rounded-[10px]",
      )}
    >
      <MaskIcon src="/icons/file-text.svg" className="size-[16px] shrink-0 text-gray-500" />
      <span className="flex min-w-0 flex-1 items-baseline gap-[6px]">
        <span className="min-w-0 truncate text-sm font-semibold text-gray-800">{f.name}</span>
        {f.size != null && <span className="shrink-0 text-xs text-disabled">{fileSizeText(f.size)}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-[4px]">
        {onPreview && (
          <Button size="sm" variant="tertiary" onPress={onPreview} className="h-[30px] font-semibold">
            미리보기
          </Button>
        )}
        {/* 빼기 — 어드민 고치기에서만(onRemove). 광고주 의뢰서 첨부도 뺄 수 있다(11-18 사용자, 서버도 admix 차수는 허용). */}
        {onRemove && (
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            aria-label={`${f.name} 빼기`}
            onPress={() => onRemove(f)}
            className="size-[30px] min-w-0 text-gray-500"
          >
            <X className="size-[14px]" />
          </Button>
        )}
      </span>
    </li>
  );
}

/** 파일 첨부 — 고르면 바로 올리고(쓰는 쪽 onUpload) 목록에 더한다. 보내기 전엔 상대에게 보이지 않는다. */
function FileUpload({
  count,
  onUpload,
  onAdd,
}: {
  count: number;
  onUpload: (file: File) => Promise<PlanFile>;
  onAdd: (files: PlanFile[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // 올리는 사이에 고친 글이 덮이지 않게 — 다 올린 뒤엔 그때의 onAdd(마지막 draft 기준)를 부른다.
  const addRef = useRef(onAdd);
  useEffect(() => {
    addRef.current = onAdd;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = ""; // 같은 파일을 다시 골라도 바뀌게
    if (!picked.length) return;
    if (count + picked.length > PLAN_FILE_MAX_COUNT) {
      setError(`첨부 파일은 ${PLAN_FILE_MAX_COUNT}개까지입니다.`);
      return;
    }
    if (picked.some((f) => f.size > PLAN_FILE_MAX)) {
      setError("20MB 이하 파일만 올릴 수 있습니다.");
      return;
    }
    setError(null);
    setBusy(true);
    const added: PlanFile[] = [];
    try {
      for (const f of picked) added.push(await onUpload(f));
    } catch (err) {
      setError(extractApiError(err) || "파일을 올리지 못했습니다.");
    } finally {
      setBusy(false);
      if (added.length) addRef.current(added);
    }
  };
  return (
    <div className="flex flex-col gap-[6px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        <input ref={input} type="file" hidden multiple accept={PLAN_FILE_ACCEPT} onChange={pick} />
        <Button
          size="sm"
          variant="tertiary"
          isPending={busy}
          isDisabled={count >= PLAN_FILE_MAX_COUNT}
          onPress={() => input.current?.click()}
          className="font-semibold"
        >
          <Paperclip className="size-[14px]" />
          파일 첨부
        </Button>
        <span className="text-xs text-disabled">
          PDF · PPT · 문서 · 이미지, 파일마다 20MB · {PLAN_FILE_MAX_COUNT}개까지 · 보내면 광고주가 받아 볼 수 있음
        </span>
      </div>
      {error && (
        <p role="alert" className="text-xs font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

// ── 비교 ─────────────────────────────────────────────────────────────

/** 항목 줄 칸 — 그대로인 줄 · 바뀐 줄이 같은 칸(이름표 | 값)이라 위아래로 나란히 읽힌다. */
const ROW_GRID = "grid gap-[6px] sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-[12px]";

/** 그대로인 항목 — 옅은 이름표 | 값 한 줄. */
function SameRow({ label, value, extra }: { label: string; value: ReactNode; extra?: ReactNode }) {
  const doc = useContext(DocLook);
  if (doc)
    return (
      <li className={DOC_ROW}>
        <span className={DOC_LABEL}>{label}</span>
        <div className={cn(DOC_VALUE, "flex flex-col gap-[8px]")}>
          {value && <div className="whitespace-pre-wrap break-keep text-sm text-black">{value}</div>}
          {extra}
        </div>
      </li>
    );
  return (
    <li className={cn(ROW_GRID, "py-[12px]")}>
      <span className="text-sm text-disabled">{label}</span>
      <div className="flex min-w-0 flex-col gap-[8px]">
        {value && <div className="whitespace-pre-wrap break-keep text-sm text-gray-700">{value}</div>}
        {extra}
      </div>
    </li>
  );
}

/** 수정 전 · 후 칸 값 — 바뀐 항목 줄과 기본안 묶음 안 바뀐 기본안이 같이 쓴다. */
interface ChangeProps {
  before: ReactNode;
  after: ReactNode;
  note?: string;
  /** 글 아래 덧붙임(추가 기획 첨부) — 수정 전 · 후 칸 안에. */
  beforeExtra?: ReactNode;
  afterExtra?: ReactNode;
}

/** 묶음 안 항목 이름 앞 점(2026-11-26 사용자: "앞에 *이나 점이나 -로 구분") — 광고주 화면 모양만. 값은 점 너비만큼 들여 쓴다. */
const ITEM_DOT = <span aria-hidden className="size-[4px] shrink-0 rounded-full bg-gray-400" />;
const ITEM_INDENT = "pl-[10px]";

/** 진한 이름표 + "수정". */
function ChangedLabel({ label, inline = false, dot = false }: { label: string; inline?: boolean; dot?: boolean }) {
  return (
    <div className={cn("flex items-center gap-[8px]", !inline && "sm:flex-col sm:items-start sm:gap-[6px]")}>
      <span className={cn("text-sm font-bold text-black", dot && "flex items-center gap-[6px]")}>
        {dot && ITEM_DOT}
        {label}
      </span>
      <Chip size="sm" variant="soft" color="accent">
        수정
      </Chip>
    </div>
  );
}

/**
 * 수정 전(흐린 글자) → 수정 후(진한 글자), 아래에 수정 이유.
 * 칸 위 "수정 전 · 1차 의뢰서" 같은 이름은 뺐다(2026-11-26 사용자: "수정 전, 수정 후 이거 다 빼줘") — 흐린 글 → 진한 글로 구분한다.
 */
function ChangeBody({ before, after, note, beforeExtra, afterExtra }: ChangeProps) {
  const doc = useContext(DocLook);
  const box = doc
    ? "flex flex-col gap-[4px] rounded-[4px] border border-gray-200 px-[12px] py-[9px]"
    : "flex flex-col gap-[4px] rounded-[12px] bg-gray-50 px-[14px] py-[10px]";
  return (
    <div className="flex min-w-0 flex-col gap-[10px]">
      <div className="grid gap-[8px] md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-stretch">
        <div className={cn(box, doc && "bg-gray-50")}>
          {before && <div className="whitespace-pre-wrap break-keep text-sm leading-[22px] text-gray-500">{before}</div>}
          {beforeExtra}
        </div>
        <ArrowRight aria-hidden className="hidden size-[16px] self-center text-gray-400 md:block" />
        <div className={cn(box, doc && "border-gray-400 bg-white")}>
          {after && (
            <div className="whitespace-pre-wrap break-keep text-sm font-semibold leading-[22px] text-black">{after}</div>
          )}
          {afterExtra}
        </div>
      </div>
      {note && (
        <p className="whitespace-pre-wrap break-keep text-sm leading-[21px] text-gray-700">
          <span className="mr-[6px] font-semibold text-black">수정 이유</span>
          {note}
        </p>
      )}
    </div>
  );
}

/** 바뀐 항목 — 진한 이름표 + "수정", 수정 전 → 수정 후, 아래에 수정 이유. */
function ChangedRow({ label, ...change }: { label: string } & ChangeProps) {
  const doc = useContext(DocLook);
  if (doc)
    return (
      <li className={DOC_ROW}>
        <div className={cn(DOC_LABEL, "flex-wrap items-center gap-[6px] text-black sm:flex-col sm:items-start")}>
          {label}
          <Chip size="sm" variant="soft" color="accent">
            수정
          </Chip>
        </div>
        <div className={cn(DOC_VALUE, "py-[12px]")}>
          <ChangeBody {...change} />
        </div>
      </li>
    );
  return (
    <li className={cn(ROW_GRID, "py-[16px]")}>
      <ChangedLabel label={label} />
      <ChangeBody {...change} />
    </li>
  );
}

/**
 * 기본안 묶음 — 기본안 여러 줄을 이름표 "기본안" 하나 아래에 모은다(2026-11-17 사용자: "기본안과 추가 기획끼리 묶어서").
 * 안쪽은 기본안 이름 | 값, 바뀐 기본안만 진한 이름 + "수정" · 수정 전 → 후 · 수정 이유.
 */
function ItemGroup({
  label,
  rows,
}: {
  label: string;
  rows: { key: string; label: string; value: ReactNode; change: ChangeProps | null }[];
}) {
  const changed = rows.some((r) => r.change);
  const doc = useContext(DocLook);
  return (
    <li className={doc ? DOC_ROW : cn(ROW_GRID, changed ? "py-[16px]" : "py-[12px]")}>
      <span className={doc ? cn(DOC_LABEL, changed && "text-black") : cn("text-sm", changed ? "font-bold text-black" : "text-disabled")}>
        {label}
      </span>
      <ul className={cn("flex min-w-0 flex-col gap-[10px]", doc && DOC_VALUE)}>
        {rows.map((r) => (
          // 이름 위 · 값 아래(2026-11-18 사용자: "옆으로 말고, 위 아래로 배치해 줘") — 예전엔 이름 100px | 값
          <li key={r.key} className="flex min-w-0 flex-col gap-[4px]">
            {r.change ? (
              <>
                <ChangedLabel label={r.label} inline dot={!doc} />
                <div className={cn("min-w-0", !doc && ITEM_INDENT)}>
                  <ChangeBody {...r.change} />
                </div>
              </>
            ) : (
              <>
                <span className={cn("text-sm text-gray-500", !doc && "flex items-center gap-[6px]")}>
                  {!doc && ITEM_DOT}
                  {r.label}
                </span>
                <div className={cn("whitespace-pre-wrap break-keep text-sm", doc ? "text-black" : cn("text-gray-700", ITEM_INDENT))}>
                  {r.value}
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

/** 지정 희망 매장 이름 — 누르면 그 매장 정보 팝업(쓰는 쪽 onStore, 2026-11-13 사용자: "어느 매장인지 볼 수 있게"). */
function StoreNames({ stores, onStore }: { stores: PlanStore[]; onStore: (s: PlanStore) => void }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-[6px] gap-y-[2px]">
      {stores.map((s, i) => (
        <span key={s.id} className="inline-flex items-baseline">
          <Button
            variant="ghost"
            onPress={() => onStore(s)}
            aria-label={`${s.name} 매장 정보 보기`}
            className="h-auto min-h-0 min-w-0 rounded-[4px] bg-transparent p-0 text-sm font-[inherit] text-inherit underline decoration-gray-300 underline-offset-[3px] data-[hovered=true]:bg-transparent data-[hovered=true]:text-primary data-[hovered=true]:decoration-primary"
          >
            {s.name}
          </Button>
          {i < stores.length - 1 && <span aria-hidden>,</span>}
        </span>
      ))}
    </span>
  );
}

/** 지정 희망 매장 이름 — 누르면 새 탭으로 그 매장 상세(어드민 매장 관리, 2026-11-17 사용자). 밑줄 · 검정. */
function StoreLinks({ stores, hrefOf }: { stores: PlanStore[]; hrefOf: (s: PlanStore) => string }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-[6px] gap-y-[2px]">
      {stores.map((s, i) => (
        <span key={s.id} className="inline-flex items-baseline">
          <a
            href={hrefOf(s)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-black underline underline-offset-2"
          >
            {s.name}
          </a>
          {i < stores.length - 1 && <span aria-hidden>,</span>}
        </span>
      ))}
    </span>
  );
}

/** 앞 값과 다르면 앞(흐리게) → 뒤(진하게). */
function BeforeAfter({ b, a }: { b?: string | null; a: string }) {
  if (!b || b === a) return <>{a}</>;
  return (
    <>
      <span className="text-gray-400">{b}</span>
      <ArrowRight aria-hidden className="mx-[6px] inline size-[13px] text-gray-400" />
      <span className="font-semibold text-black">{a}</span>
    </>
  );
}

/** 예상 일정 칸 — 모집 공지 · 설치 · 철수를 줄마다 나눠 이름 | 날짜(2026-11-17 사용자: "구분해서 보여줘"). */
/**
 * 중간 보고 비교 값 — 날짜 옆 "N일차" 칩(12-01 사용자 "진행 N일차는 Chip으로 보여주는 게 좋을 것 같아",
 * 같은 날 "앞에 진행 문구는 빼줘").
 * 여러 번이면 날짜순으로 옆에 잇고, 좁으면 다음 줄로.
 */
function MidReportValue({ c }: { c: PlanContent }) {
  return (
    <span className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px]">
      {midReportsOf(c).map((m) => (
        <span key={m.date} className="inline-flex items-center gap-[6px] whitespace-nowrap">
          {mdw(m.date)}
          {/* 글자 색은 칸을 따른다 — 앞 차수(흐린 칸)에선 칩 글자도 흐리게. */}
          <Chip size="sm" variant="soft" className="text-inherit">
            {m.day}일차
          </Chip>
        </span>
      ))}
    </span>
  );
}

function ScheduleParts({
  parts,
  prev = [],
  mark = false,
}: {
  parts: SchedulePart[];
  prev?: SchedulePart[];
  /** 비교표 뒤 칸 — 앞 값은 옆 칸에 있으니 화살표 없이 바뀐 날짜만 진하게. */
  mark?: boolean;
}) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[12px] gap-y-[4px]">
      {parts.map((p) => {
        const b = prev.find((x) => x.label === p.label)?.value;
        return (
          <div key={p.label} className="contents">
            <dt className="font-normal text-gray-500">{p.label}</dt>
            <dd className="min-w-0 break-keep font-normal text-gray-700">
              {mark ? (
                <span className={cn(b && b !== p.value && "font-semibold text-black")}>{p.value}</span>
              ) : (
                <BeforeAfter b={b} a={p.value} />
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** 예상 비용 · 일정 — 차수에 적힌 값(참고용). 바뀌었으면 앞 → 뒤. 아래 안내 글은 뺐다(11-17 사용자). */
function DerivedRows({ before, after }: { before: PlanContent | null; after: PlanContent }) {
  const doc = useContext(DocLook);
  const cost = estimateLine(after);
  const parts = scheduleParts(after.schedule);
  if (cost === "-" && !parts.length) return null;
  if (doc)
    return (
      <>
        {cost !== "-" && <SameRow label="예상 비용" value={<BeforeAfter b={before && estimateLine(before)} a={cost} />} />}
        {parts.length > 0 && (
          <SameRow
            label="예상 일정"
            value={<ScheduleParts parts={parts} prev={before ? scheduleParts(before.schedule) : []} />}
          />
        )}
      </>
    );
  // 카드 모양 — 위 항목과 같은 이름표 | 값 줄(11-27 사용자: 회색 상자가 위 비교 값 상자와 "겹치는데 다르게",
  // "예상 일정을 좀 더 보기 편하게"). 비용은 크게 + 바뀌었으면 지난 차수 값 작게, 일정은 날짜 순 점 잇기(넓으면 가로 · 좁으면 세로).
  const costB = before ? estimateLine(before) : null;
  const rows = scheduleRowsOf(after.schedule);
  const prev = before ? scheduleRowsOf(before.schedule) : rows;
  return (
    <ul className="flex flex-col divide-y divide-gray-100 border-t border-gray-200">
      {cost !== "-" && (
        <li className={cn(ROW_GRID, "items-baseline py-[14px]")}>
          <span className="text-sm text-disabled">예상 비용</span>
          <p className="flex flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
            <span className="text-lg font-bold break-keep text-black">{cost}</span>
            {costB && costB !== "-" && costB !== cost && <span className="text-xs text-disabled">지난 차수 {costB}</span>}
          </p>
        </li>
      )}
      {rows.length > 0 && (
        <li className={cn(ROW_GRID, "py-[14px]")}>
          <span className="text-sm text-disabled">예상 일정</span>
          <ScheduleTimeline rows={rows} prev={prev} />
        </li>
      )}
    </ul>
  );
}

/**
 * 예상 일정 — lg 이상은 가로(이름 위 · 날짜 아래, 사이 회색 > · 양끝 맞춤), 좁으면 세로(점 | 이름 | 날짜). 앞 차수와 다른 날짜만 진하게.
 * 가로 줄은 보라 점 · 잇는 선을 뺐다(12-01 사용자 "보라색 동그라미일 필요 없고, 사이에 > 넣는 거 어때?").
 */
function ScheduleTimeline({ rows, prev }: { rows: { label: string; value: string }[]; prev: { label: string; value: string }[] }) {
  const changedOf = (r: { label: string; value: string }) => prev.find((x) => x.label === r.label)?.value !== r.value;
  const dateCls = (r: { label: string; value: string }) =>
    cn("break-keep text-sm", changedOf(r) ? "font-semibold text-black" : "text-gray-700");
  return (
    <>
      <ol aria-label="예상 일정" className="hidden items-start justify-between gap-x-[8px] lg:flex">
        {rows.map((r, i) => {
          const [from, to] = r.value.split(" ~ ");
          return (
            <li key={r.label} className="contents">
              {i > 0 && <ChevronRight aria-hidden className="mt-[11px] size-[14px] shrink-0 text-gray-400" />}
              <span className="flex min-w-0 flex-col gap-[4px]">
                <span className="text-xs text-gray-500">{r.label}</span>
                <span className={cn(dateCls(r), "flex flex-col")}>
                  <span>{from}</span>
                  {to && <span>~ {to}</span>}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <ol aria-label="예상 일정" className="flex flex-col lg:hidden">
        {rows.map((r, i) => (
          <li key={r.label} className="relative flex items-baseline gap-[12px] pb-[10px] pl-[20px] last:pb-0">
            <span aria-hidden className="absolute top-[6px] left-0 size-[9px] rounded-full bg-primary-400" />
            {i < rows.length - 1 && (
              <span aria-hidden className="absolute top-[17px] bottom-[-4px] left-[4px] w-px bg-gray-200" />
            )}
            <span className="w-[64px] shrink-0 text-xs text-gray-500">{r.label}</span>
            <span className={cn(dateCls(r), "min-w-0")}>{r.value}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

/**
 * 수정 전 · 후 비교표(어드민 기획안 탭, 2026-11-18 사용자: "UI가 안 예쁘고") — 항목 | 앞 차수 | 이번 차수 세 칸 의뢰서 표.
 * 머리줄에 차수 이름을 한 번만 적고, 그대로인 항목은 값 하나를 두 칸에 걸쳐, 바뀐 항목만 앞(흐리게) | 뒤(진하게) + 수정 이유.
 * 기본안은 이름 칸 "기본안" 하나 아래 기본안마다 작은 이름. 휴대폰은 한 줄씩 쌓고 칸마다 차수 이름을 작게 붙인다.
 */
const CMP_ROW = "grid grid-cols-1 sm:grid-cols-[132px_minmax(0,1fr)_minmax(0,1fr)]";
const CMP_CELL = "min-w-0 px-[12px] py-[11px]";

interface CmpLine {
  key: string;
  /** 기본안 안쪽 작은 이름(기본안만). */
  sub?: string;
  before: ReactNode;
  after: ReactNode;
  beforeExtra?: ReactNode;
  afterExtra?: ReactNode;
  changed: boolean;
  note?: string;
}

function CmpValue({ line, side, label }: { line: CmpLine; side: "before" | "after" | "same"; label?: string }) {
  const value = side === "before" ? line.before : line.after;
  const extra = side === "before" ? line.beforeExtra : line.afterExtra;
  return (
    <div className={cn(CMP_CELL, "flex flex-col gap-[6px]", side === "same" && "sm:col-span-2")}>
      {label && <span className="text-xs font-medium text-disabled sm:hidden">{label}</span>}
      {line.sub && (
        <span className="flex items-center gap-[6px] text-xs text-gray-500">
          {line.sub}
          {line.changed && side === "after" && (
            <Chip size="sm" variant="soft" color="accent">
              수정
            </Chip>
          )}
        </span>
      )}
      {value != null && value !== "" && (
        <div
          className={cn(
            "whitespace-pre-wrap break-keep text-sm",
            side === "before" ? "text-gray-500" : side === "after" ? "font-semibold text-black" : "text-black",
          )}
        >
          {value}
        </div>
      )}
      {extra}
      {side === "after" && line.note && (
        <p className="whitespace-pre-wrap break-keep text-xs leading-[18px] text-gray-600">
          <span className="mr-[6px] font-semibold text-gray-800">수정 이유</span>
          {line.note}
        </p>
      )}
    </div>
  );
}

function CmpLineCells({ line, beforeLabel, afterLabel }: { line: CmpLine; beforeLabel: string; afterLabel: string }) {
  if (!line.changed) return <CmpValue line={line} side="same" />;
  return (
    <>
      <CmpValue line={line} side="before" label={beforeLabel} />
      <CmpValue line={line} side="after" label={afterLabel} />
    </>
  );
}

function CompareTable({
  rows,
  beforeLabel,
  afterLabel,
}: {
  rows: { key: string; label: string; lines: CmpLine[] }[];
  beforeLabel: string;
  afterLabel: string;
}) {
  return (
    <div className="flex flex-col text-sm">
      <div className={cn(CMP_ROW, "border-y border-gray-300 border-t-2 border-t-black bg-gray-50 text-xs font-semibold text-tone-4a5565 max-sm:hidden")}>
        <span className="px-[12px] py-[9px]">항목</span>
        <span className="px-[12px] py-[9px]">{beforeLabel}</span>
        <span className="px-[12px] py-[9px] text-black">{afterLabel}</span>
      </div>
      <ul className="flex flex-col divide-y divide-gray-200 border-b border-gray-200 max-sm:border-t-2 max-sm:border-t-black">
        {rows.map((r) => {
          const changed = r.lines.some((l) => l.changed);
          const grouped = r.lines.length > 1 || !!r.lines[0]?.sub;
          return (
            <li key={r.key} className={CMP_ROW}>
              <div className={cn(DOC_LABEL, "flex-wrap items-center gap-[6px] sm:flex-col sm:items-start", changed && "text-black")}>
                {r.label}
                {changed && !grouped && (
                  <Chip size="sm" variant="soft" color="accent">
                    수정
                  </Chip>
                )}
              </div>
              {grouped ? (
                <div className="flex min-w-0 flex-col divide-y divide-dashed divide-gray-200 sm:col-span-2">
                  {r.lines.map((l) => (
                    <div key={l.key} className="grid grid-cols-1 sm:grid-cols-2">
                      <CmpLineCells line={l} beforeLabel={beforeLabel} afterLabel={afterLabel} />
                    </div>
                  ))}
                </div>
              ) : (
                r.lines[0] && <CmpLineCells line={r.lines[0]} beforeLabel={beforeLabel} afterLabel={afterLabel} />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * 수정 전 · 후 비교 — 모든 항목을 의뢰서 순서대로 보이고, 바뀐 항목만 모양을 달리한다(이름표 진하게 + "수정" · 수정 전 → 후 · 수정 이유).
 * (2026-11-13 사용자: "그대로인 항목을 밑에 따로 분리하지 말고 다 보여주되 수정된 것만 다르게") before 가 없으면(1차 의뢰서뿐) 모두 그대로인 줄.
 * 기본안은 한 묶음으로(ItemGroup, 11-17 사용자).
 */
export function PlanCompare({
  before,
  after,
  notes,
  beforeLabel = "수정 전",
  afterLabel = "수정 후",
  fileActions,
  onStore,
  storeHref,
  look = "card",
}: {
  before: PlanVersion | null;
  after: PlanVersion;
  notes: Record<string, string>;
  /** "doc" — 의뢰서 표 모양(어드민 기획안 탭). "sections" — 의뢰서 단계 번호 묶음(광고주 새 UI). 기본은 광고주 화면 모양. */
  look?: "card" | "doc" | "sections";
  beforeLabel?: string;
  afterLabel?: string;
  /** 추가 기획 첨부 받기 — 없으면 파일 이름만. */
  fileActions?: PlanFileActions;
  /** 지정 희망 매장 이름을 누르면 — 없으면 이름 글자만. */
  onStore?: (s: PlanStore) => void;
  /** 지정 희망 매장 이름을 새 탭 링크로(어드민 매장 상세) — 주면 onStore 대신. */
  storeHref?: (s: PlanStore) => string;
}) {
  const authorLabels = useContext(PlanAuthorLabels);
  const fields = shownFields(before?.content, after.content);
  const changed = new Set(before ? changedKeys(before.content, after.content) : []);
  const extraOf = (k: PlanFieldKey, c: PlanContent | undefined) =>
    k === "extraPlan" && filesOf(c).length ? <FileList files={filesOf(c)} actions={fileActions} /> : undefined;
  const valueOf = (c: PlanContent, k: PlanFieldKey): ReactNode => {
    if (k === "midReport" && midReportsOf(c).length) return <MidReportValue c={c} />;
    if (k === "preferred" && c.preferred.length) {
      if (storeHref) return <StoreLinks stores={c.preferred} hrefOf={storeHref} />;
      if (onStore) return <StoreNames stores={c.preferred} onStore={onStore} />;
    }
    // admix 제작이면 조건 아래에 제작 가능 확인 한 줄(12-01).
    const item = k.startsWith("item:") ? c.items.find((x) => x.key === k.slice(5)) : undefined;
    if (item?.prep === "admix")
      return (
        <>
          {fieldText(c, k)}
          <MakeCheckLine check={item.makeCheck} />
        </>
      );
    return fieldText(c, k);
  };
  const changeOf = (k: PlanFieldKey): ChangeProps | null =>
    before && changed.has(k)
      ? {
          before: valueOf(before.content, k),
          after: valueOf(after.content, k),
          note: notes[k],
          beforeExtra: extraOf(k, before.content),
          afterExtra: extraOf(k, after.content),
        }
      : null;
  // 묶음 — 기본안 여러 줄 · 매장 운영(2026-11-27) 여러 줄을 이름표 하나 아래에.
  const groups = [
    { prefix: "item:", key: "items", label: "기본안", fields: fields.filter((f) => f.key.startsWith("item:")) },
    { prefix: "ops:", key: "ops", label: "매장 운영", fields: fields.filter((f) => f.key.startsWith("ops:")) },
  ];
  const groupOf = (k: PlanFieldKey) => groups.find((g) => k.startsWith(g.prefix));
  const subLabel = (k: PlanFieldKey) =>
    k.startsWith("ops:") ? OPS_LABEL[k.slice(4) as OpsKey] : ITEM_LABEL[k.slice(5) as BaseItem];
  const rows = fields.map((f) => {
    const g = groupOf(f.key);
    if (g) {
      if (f !== g.fields[0]) return null;
      return (
        <ItemGroup
          key={g.key}
          label={g.label}
          rows={g.fields.map((x) => ({
            key: x.key,
            label: subLabel(x.key),
            value: valueOf(after.content, x.key),
            change: changeOf(x.key),
          }))}
        />
      );
    }
    const change = changeOf(f.key);
    return change ? (
      <ChangedRow key={f.key} label={f.label} {...change} />
    ) : (
      <SameRow
        key={f.key}
        label={f.label}
        value={valueOf(after.content, f.key)}
        extra={extraOf(f.key, after.content)}
      />
    );
  });
  if (look === "sections")
    return (
      <SectionsCompare
        fields={fields}
        before={before}
        after={after}
        changed={changed}
        changeOf={changeOf}
        valueOf={valueOf}
        extraOf={extraOf}
        authorLabels={authorLabels}
      />
    );
  const doc = look === "doc";
  // 어드민 비교(앞 차수가 있을 때)는 세 칸 비교표로.
  if (doc && before) {
    const lineOf = (k: PlanFieldKey, sub?: string): CmpLine => ({
      key: k,
      sub,
      before: valueOf(before.content, k),
      after: valueOf(after.content, k),
      beforeExtra: extraOf(k, before.content),
      afterExtra: extraOf(k, after.content),
      changed: changed.has(k),
      note: notes[k],
    });
    const tableRows: { key: string; label: string; lines: CmpLine[] }[] = [];
    for (const f of fields) {
      const g = groupOf(f.key);
      if (g) {
        if (f !== g.fields[0]) continue;
        tableRows.push({
          key: g.key,
          label: g.label,
          lines: g.fields.map((x) => lineOf(x.key, subLabel(x.key))),
        });
        continue;
      }
      tableRows.push({ key: f.key, label: f.label, lines: [lineOf(f.key)] });
    }
    // 예상 비용 · 일정 — 차수에 적힌 값. 다르면 앞 | 뒤.
    const costB = estimateLine(before.content);
    const costA = estimateLine(after.content);
    if (costA !== "-")
      tableRows.push({
        key: "cost",
        label: "예상 비용",
        lines: [{ key: "cost", before: costB, after: costA, changed: costB !== costA }],
      });
    const partsB = scheduleParts(before.content.schedule);
    const partsA = scheduleParts(after.content.schedule);
    if (partsA.length) {
      const same = JSON.stringify(partsB) === JSON.stringify(partsA);
      tableRows.push({
        key: "schedule",
        label: "예상 일정",
        lines: [
          {
            key: "schedule",
            before: <ScheduleParts parts={partsB} />,
            after: <ScheduleParts parts={partsA} prev={partsB} mark />,
            changed: !same,
          },
        ],
      });
    }
    return (
      <DocLook.Provider value>
        <div className="flex flex-col gap-[12px]">
          {!changed.size && (
            <p className="text-sm font-medium text-gray-700">바꾼 항목 없음 — {roundLabel(before, authorLabels)} 내용 그대로</p>
          )}
          <CompareTable rows={tableRows} beforeLabel={beforeLabel} afterLabel={afterLabel} />
        </div>
      </DocLook.Provider>
    );
  }
  return (
    <DocLook.Provider value={doc}>
      <div className="flex flex-col">
        {before && !changed.size && (
          <p className="py-[12px] text-sm font-medium text-gray-700">
            바꾼 항목 없음 — {roundLabel(before, authorLabels)} 내용 그대로
          </p>
        )}
        {doc ? (
          <ul className="flex flex-col divide-y divide-gray-200 border-y border-gray-200 border-t-2 border-t-black">
            {rows}
            <DerivedRows before={before?.content ?? null} after={after.content} />
          </ul>
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-gray-100">{rows}</ul>
            <DerivedRows before={before?.content ?? null} after={after.content} />
          </>
        )}
      </div>
    </DocLook.Provider>
  );
}

/** 굵은 값 + 옆 회색 풀이 — 글자색은 칸을 따른다(수정 전 칸에선 흐리게). */
function SecVal({ main, sub }: { main: ReactNode; sub?: ReactNode }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
      <b className="font-semibold">{main}</b>
      {sub && <span className="text-[13px] font-normal text-gray-500">{sub}</span>}
    </span>
  );
}

const SEC_NONE = <span className="font-normal text-gray-400">없음</span>;

/**
 * 기획안 비교 — 의뢰서 단계 묶음(일정 · 기본 정보 · 기본안 · 매장 운영 · 매장 모집 · 지정 매장)에 번호를 달아 한 줄기로.
 * 그대로인 줄은 이름표 | 값, 바뀐 줄은 진한 이름표 + "수정" · 수정 전 → 후 · 수정 이유. 예상 비용은 매장 모집 묶음 안에,
 * 날짜별 일정은 따로 있는 "일정" 탭에서 본다.
 */
function SectionsCompare({
  fields,
  before,
  after,
  changed,
  changeOf,
  valueOf,
  extraOf,
  authorLabels,
}: {
  fields: { key: PlanFieldKey; label: string }[];
  before: PlanVersion | null;
  after: PlanVersion;
  changed: Set<PlanFieldKey>;
  changeOf: (k: PlanFieldKey) => ChangeProps | null;
  valueOf: (c: PlanContent, k: PlanFieldKey) => ReactNode;
  extraOf: (k: PlanFieldKey, c: PlanContent | undefined) => ReactNode;
  authorLabels: Record<PlanAuthor, string>;
}) {
  const nice = (c: PlanContent, k: PlanFieldKey): ReactNode => {
    switch (k) {
      case "title":
        return c.title ? <SecVal main={c.title} /> : SEC_NONE;
      case "summary":
        return c.summary?.trim() ? <span className="font-medium">{c.summary}</span> : SEC_NONE;
      case "contact": {
        const ct = contactOf(c);
        if (!ct.name && !ct.phone && !ct.role) return SEC_NONE;
        return <SecVal main={ct.name || "-"} sub={[ct.role, ct.phone && formatPhone(ct.phone)].filter(Boolean).join(" / ")} />;
      }
      case "period":
        return c.startDate && c.endDate ? (
          <SecVal main={`${mdwRange(c.startDate, c.endDate)}`} sub={`${periodDays(c.startDate, c.endDate)}일`} />
        ) : (
          SEC_NONE
        );
      case "course": {
        const co = COURSE[c.course === "rush" ? "rush" : "standard"];
        return <SecVal main={co.label} sub={co.detail} />;
      }
      case "stores":
        return <SecVal main={`최소 ${c.minStores}곳 · 최대 ${c.targetStores}곳`} />;
      case "preferred":
        return c.preferred.length ? <span className="font-medium">{valueOf(c, k)}</span> : <span className="font-normal text-gray-400">없음 · 모집 때 신청한 매장 중에서 고름</span>;
      case "midReport":
        return midReportsOf(c).length ? <span className="font-medium">{valueOf(c, k)}</span> : SEC_NONE;
    }
    if (k.startsWith("item:")) {
      const item = c.items.find((x) => x.key === k.slice(5));
      if (!item) return <span className="font-normal text-gray-400">넣지 않음</span>;
      return (
        <span className="flex flex-col gap-[2px]">
          {item.prep ? (
            <Chip size="sm" variant="soft" color={item.prep === "admix" ? "accent" : "default"} className="self-start">
              {PREP_SHORT[item.prep]}
            </Chip>
          ) : (
            <span className="text-[14px] font-normal text-gray-400">준비 상태 미정</span>
          )}
          {item.note?.trim() && <span className="text-[14px] leading-[1.55] font-normal whitespace-pre-wrap">{item.note}</span>}
          {item.prep === "admix" && <MakeCheckLine check={item.makeCheck} />}
        </span>
      );
    }
    const text = fieldText(c, k);
    return text && text !== "-" ? <span className="font-medium whitespace-pre-wrap">{text}</span> : extraOf(k, c) ? null : SEC_NONE;
  };
  const rowOf = (k: PlanFieldKey, label: string): SectionRow => {
    const change = changeOf(k);
    if (change)
      return {
        key: k,
        label,
        changed: true,
        value: <ChangeBody {...change} before={before && nice(before.content, k)} after={nice(after.content, k)} />,
      };
    const extra = extraOf(k, after.content);
    return {
      key: k,
      label,
      value: (
        <span className="flex flex-col gap-[8px]">
          {nice(after.content, k)}
          {extra}
        </span>
      ),
    };
  };
  const has = (k: PlanFieldKey) => fields.some((f) => f.key === k);
  const rowsOf = (keys: PlanFieldKey[]) => keys.filter(has).map((k) => rowOf(k, fieldLabel(k)));
  const itemRows = fields.filter((f) => f.key.startsWith("item:")).map((f) => rowOf(f.key, ITEM_LABEL[f.key.slice(5) as BaseItem]));
  const opsRows = fields.filter((f) => f.key.startsWith("ops:")).map((f) => rowOf(f.key, OPS_LABEL[f.key.slice(4) as OpsKey]));

  const cost = estimateLine(after.content);
  const costB = before ? estimateLine(before.content) : null;

  // 앞 차수 이름 — 문장 안이라 "3차 · admix" 대신 "3차 기획안(admix)".
  const prevName = before
    ? before.round === 0
      ? roundLabel(before, authorLabels)
      : `${roundNo(before.round)}차 기획안(${authorLabels[before.author]})`
    : "";
  const sections: NumberedSection[] = [
    {
      name: "일정",
      rows: rowsOf(["period", "midReport"]),
    },
    { name: "기본 정보", rows: rowsOf(["title", "summary", "contact"]) },
    {
      name: "콜라보 기본안",
      rows: [
        ...(itemRows.length ? itemRows : [{ key: "items", label: "기본안", value: <span className="font-normal text-gray-400">고른 기본안 없음</span> }]),
        ...rowsOf(["extraPlan"]),
      ],
    },
    ...(opsRows.length ? [{ name: "매장 운영", rows: opsRows }] : []),
    {
      name: "매장 모집",
      rows: [
        ...rowsOf(["course", "stores"]),
        ...(cost !== "-"
          ? [
              {
                key: "cost",
                label: "예상 비용",
                value: (
                  <SecVal
                    main={cost}
                    sub={costB && costB !== "-" && costB !== cost ? `지난 차수 ${costB}` : "확정 매장 금액 합계로 결정"}
                  />
                ),
              },
            ]
          : []),
      ],
    },
    { name: "지정 매장", rows: rowsOf(["preferred"]) },
  ].filter((x) => x.rows.length > 0);

  return (
    <div className="flex flex-col gap-[12px]">
      {before && (
        <p className="text-[13px] font-medium text-gray-600">
          {changed.size ? `${prevName}에서 ${changed.size}개 항목 수정` : `바꾼 항목 없음 — ${prevName} 내용 그대로`}
        </p>
      )}
      <NumberedSections sections={sections} />
    </div>
  );
}

// ── 차수 기록 ─────────────────────────────────────────────────────────

/** 차수 기록 — 누가 언제 보냈고 어떤 항목을 바꿨는지. */
export function PlanHistory({ versions, formatAt }: { versions: PlanVersion[]; formatAt: (iso: string) => string }) {
  return (
    <ol className="flex flex-col gap-[12px]">
      {versions.map((v, i) => {
        // 바로 앞 차수와 비교(11-27 사용자: 앞 차수에서 바꾼 건 이 차수 수정이 아니다 — compareOf 와 같다).
        const prev = i > 0 ? versions[i - 1] : undefined;
        const changed = prev ? changedKeys(prev.content, v.content) : [];
        return (
          <li key={v.round} className="flex flex-col gap-[2px]">
            <div className="flex flex-wrap items-baseline gap-x-[8px]">
              <span className="text-sm font-semibold text-black">{roundLabel(v)}</span>
              {v.createdAt && <span className="text-xs text-disabled">{formatAt(v.createdAt)}</span>}
            </div>
            {v.round > 0 && (
              <p className="break-keep text-xs text-gray-600">
                {changed.length
                  ? `${changed.length}개 항목 수정: ${changed
                      .map((k) => shownFields(v.content).find((f) => f.key === k)?.label ?? k)
                      .join(", ")}`
                  : "바꾼 항목 없이 보냄"}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ── 고치기 ───────────────────────────────────────────────────────────

/** 고치는 줄 — 이름표 · 바뀌면 "수정" + 되돌리기, 지금 값, 입력 칸, 바뀐 줄엔 수정 이유 칸. */
function EditRow({
  label,
  head,
  sub = false,
  inset = false,
  extra,
  changed,
  baseText,
  error,
  note,
  onNote,
  onReset,
  notePlaceholder = "수정 이유(선택) — 상대 화면에서 이 항목 아래에 표시",
  children,
}: {
  label: string;
  /** 이름표 대신 그릴 것(기본안 줄의 체크 박스, 11-27). */
  head?: ReactNode;
  /** 묶음(EditGroup) 안의 줄 — 이름표를 한 단계 작게. */
  sub?: boolean;
  /** 이름표 아래를 체크 박스 글자 줄에 맞춰 들여 쓴다(기본안 줄). */
  inset?: boolean;
  notePlaceholder?: string;
  /** 이름표 바로 오른쪽에 붙는 것(진행 기간 달력의 고른 기간, 11-18). */
  extra?: ReactNode;
  changed: boolean;
  baseText: string;
  error?: string;
  note: string;
  onNote: (v: string) => void;
  onReset: () => void;
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-[10px]", sub ? "py-[14px]" : "py-[16px]")}>
      <div className="flex min-h-[28px] flex-wrap items-center gap-[8px]">
        {head ?? (
          <span className={cn("text-sm", sub ? "font-semibold text-gray-800" : "font-bold text-black")}>{label}</span>
        )}
        {extra}
        {changed && (
          <>
            <Chip size="sm" variant="soft" color="accent">
              수정
            </Chip>
            <Button size="sm" variant="ghost" onPress={onReset} className="ml-auto h-[28px] text-gray-600">
              <RotateCcw className="size-[13px]" />
              되돌리기
            </Button>
          </>
        )}
      </div>
      {(changed || children || error) && (
        <div className={cn("flex flex-col gap-[10px]", inset && "pl-[28px]")}>
          {changed && (
            <p className="whitespace-pre-wrap break-keep text-xs leading-[18px] text-disabled">
              <span className="mr-[6px] font-semibold text-gray-500">지금</span>
              {baseText}
            </p>
          )}
          {children}
          {error && (
            <p role="alert" className="text-xs font-semibold text-danger">
              {error}
            </p>
          )}
          {changed && (
            <Input
              variant="secondary"
              aria-label={`${label} 수정 이유`}
              value={note}
              maxLength={NOTE_MAX}
              placeholder={notePlaceholder}
              onChange={(e) => onNote(e.target.value)}
              className="w-full"
            />
          )}
        </div>
      )}
    </div>
  );
}

/** 진행 기간 칸을 쓰는 쪽이 그릴 때 받는 값(PlanEditor renderPeriod). */
export interface PeriodEditorProps {
  start: string;
  end: string;
  invalid: boolean;
  onChange: (start: string, end: string) => void;
}

function PeriodInput({
  start,
  end,
  invalid,
  onChange,
}: {
  start: string;
  end: string;
  invalid: boolean;
  onChange: (start: string, end: string) => void;
}) {
  const value = start && end && end >= start ? { start: parseDate(start), end: parseDate(end) } : null;
  const minValue = parseDate(addDays(PREVIEW_TODAY, 1));
  return (
    <DateRangePicker
      aria-label="진행 기간"
      className="w-full sm:max-w-[360px]"
      value={value}
      minValue={minValue}
      isInvalid={invalid}
      onChange={(v) => {
        if (!v) return;
        const s = v.start.toString();
        const e = v.end.toString();
        onChange(s, periodDays(s, e) < 3 ? addDays(s, 2) : e);
      }}
    >
      <DateField.Group fullWidth variant="secondary">
        <DateField.Input slot="start">{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
        <DateRangePicker.RangeSeparator />
        <DateField.Input slot="end">{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
        <DateField.Suffix>
          <DateRangePicker.Trigger aria-label="달력 열기">
            <DateRangePicker.TriggerIndicator />
          </DateRangePicker.Trigger>
        </DateField.Suffix>
      </DateField.Group>
      <DateRangePicker.Popover>
        <RangeCalendar aria-label="진행 기간" minValue={minValue}>
          <RangeCalendar.Header>
            <RangeCalendar.Heading />
            <RangeCalendar.NavButton slot="previous" />
            <RangeCalendar.NavButton slot="next" />
          </RangeCalendar.Header>
          <RangeCalendar.Grid>
            <RangeCalendar.GridHeader>{(day) => <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>}</RangeCalendar.GridHeader>
            <RangeCalendar.GridBody>{(date) => <RangeCalendar.Cell date={date} />}</RangeCalendar.GridBody>
          </RangeCalendar.Grid>
        </RangeCalendar>
      </DateRangePicker.Popover>
    </DateRangePicker>
  );
}

/**
 * 중간 보고 날 고르기(어드민, 2026-11-18 사용자: "콜라보 기간에 따라 달라질 수 있어서 언제 할지도 어드민에서 같이 선택").
 * 진행 기간의 날마다 "12.26 (토) · 진행 3일차". 다른 줄에서 고른 날은 고를 수 없다.
 * "기간의 50%" 글자는 따로 두지 않는다(11-26 사용자: "(기간의 50%) 없애줘").
 */
function MidReportSelect({
  start,
  end,
  value,
  taken,
  invalid,
  onChange,
}: {
  start: string;
  end: string;
  value: string | null;
  /** 다른 중간 보고 줄에서 이미 고른 날. */
  taken: readonly string[];
  invalid: boolean;
  onChange: (v: string) => void;
}) {
  const ok = !!start && !!end && end >= start;
  const days = ok ? Array.from({ length: periodDays(start, end) }, (_, i) => addDays(start, i)) : [];
  return (
    <Select
      aria-label="중간 보고 날"
      variant="secondary"
      className="w-full max-w-[320px]"
      placeholder="진행 기간 먼저 설정"
      isDisabled={!ok}
      isInvalid={invalid}
      selectedKey={value && days.includes(value) ? value : null}
      onSelectionChange={(key) => {
        if (key != null) onChange(String(key));
      }}
    >
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover className="max-h-[320px]">
        <ListBox>
          {days.map((d, i) => (
            <ListBox.Item key={d} id={d} textValue={mdw(d)} isDisabled={taken.includes(d)}>
              {mdw(d)} · 진행 {i + 1}일차
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

/**
 * 중간 보고 여러 번(2026-11-27 사용자: "중간 보고를 추가할 수도 있게") — 최대 MID_REPORT_MAX 번, 날짜순.
 * 고른 날이 없으면(기본) 진행 기간 50% 날 한 줄이 골라져 보이고, 그날 하나만 남기면 다시 기본(기간을 바꾸면 따라 움직인다).
 */
function MidReportList({
  start,
  end,
  value,
  invalid,
  onChange,
}: {
  start: string;
  end: string;
  value: readonly string[];
  invalid: boolean;
  onChange: (v: string[] | null) => void;
}) {
  const ok = !!start && !!end && end >= start;
  const half = ok ? (checkpoints(start, end)[0]?.date ?? null) : null;
  const shown = value.length ? [...value] : half ? [half] : [];
  const commit = (list: string[]) => {
    const next = [...new Set(list)].sort();
    onChange(!next.length || (next.length === 1 && next[0] === half) ? null : next);
  };
  // 더할 날 — 마지막 중간 보고와 종료일 사이 가운데, 이미 고른 날이면 그 뒤 · 앞으로 비어 있는 날.
  const nextDay = () => {
    const last = shown[shown.length - 1] ?? start;
    const gap = periodDays(last, end) - 1;
    const pick = addDays(last, Math.max(1, Math.round(gap / 2)));
    const days = Array.from({ length: periodDays(start, end) }, (_, i) => addDays(start, i));
    const free = days.filter((d) => !shown.includes(d));
    return free.find((d) => d >= pick && d <= end) ?? free[free.length - 1];
  };
  const canAdd = ok && shown.length < Math.min(MID_REPORT_MAX, periodDays(start, end));
  return (
    <div className="flex flex-col gap-[8px]">
      {shown.map((v, i) => (
        <div key={i} className="flex items-center gap-[6px]">
          <MidReportSelect
            start={start}
            end={end}
            value={v}
            taken={shown.filter((_, j) => j !== i)}
            invalid={invalid}
            onChange={(d) => commit(shown.map((x, j) => (j === i ? d : x)))}
          />
          {shown.length > 1 && (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label={`${mdw(v)} 중간 보고 빼기`}
              onPress={() => commit(shown.filter((_, j) => j !== i))}
              className="text-gray-500"
            >
              <X className="size-[14px]" />
            </Button>
          )}
        </div>
      ))}
      {canAdd && (
        <Button size="sm" variant="ghost" onPress={() => commit([...shown, nextDay()])} className="w-fit text-gray-700">
          <Plus className="size-[14px]" />
          중간 보고 추가
        </Button>
      )}
    </div>
  );
}

/** 여러 항목을 한 틀로 묶기(11-27 사용자: "콜라보 기본안이라는 큰 타이틀 안에", "매장 운영이라는 큰 틀 안에"). */
/** 담당자 세 칸 — 이름 · 전화번호 · 직책 또는 소속팀(의뢰서 폼과 같은 글자 수). */
function ContactInput({
  value,
  invalid,
  onChange,
}: {
  value: PlanContact;
  invalid: boolean;
  onChange: (next: PlanContact) => void;
}) {
  const fields = [
    { key: "name", label: "담당자 이름", max: 10 },
    { key: "phone", label: "전화번호", max: PHONE_INPUT_MAX_LENGTH },
    { key: "role", label: "직책 또는 소속팀", max: 20 },
  ] as const;
  return (
    <div className="grid gap-[10px] sm:grid-cols-3">
      {fields.map((f) => (
        <label key={f.key} className="flex min-w-0 flex-col gap-[6px]">
          <span className="text-xs text-gray-600">{f.label}</span>
          <Input
            variant="secondary"
            aria-label={f.label}
            aria-invalid={invalid}
            type={f.key === "phone" ? "tel" : undefined}
            inputMode={f.key === "phone" ? "tel" : undefined}
            value={f.key === "phone" ? formatPhoneInput(value.phone) : value[f.key]}
            maxLength={f.max}
            onChange={(e) =>
              onChange({
                ...value,
                [f.key]: f.key === "phone" ? e.target.value.replace(/\D/g, "").slice(0, 11) : e.target.value,
              })
            }
            className="w-full"
          />
        </label>
      ))}
    </div>
  );
}

/**
 * 꼭 고르는 칸 표시 — 제작 가능 확인 앞 빨간 *(12-01 사용자 "앞에 빨간색 * 붙여줘"). 글꼴의 *는 위에 붙어 있어
 * 글자 가운데 높이로 내린다. 기획안 칸 이름 앞 *는 넣었다가 뺐다(같은 날 "흠 그냥 빼줘").
 */
function RequiredStar({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("relative top-[0.22em] mr-[3px] inline-block leading-none", className)}>
      *
    </span>
  );
}

function EditGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode[] }) {
  return (
    <section aria-label={title} className="flex flex-col gap-[10px] py-[16px]">
      <div className="flex min-h-[28px] flex-wrap items-baseline gap-x-[8px]">
        <h3 className="text-sm font-bold text-black">{title}</h3>
        {hint && <p className="text-xs text-gray-500">{hint}</p>}
      </div>
      <div className="rounded-[12px] border border-gray-200 px-[16px]">
        {children.map((c, i) => (
          <div key={i}>
            {i > 0 && <Separator />}
            {c}
          </div>
        ))}
      </div>
    </section>
  );
}

/** 칩 모양 고르기 — 동그라미 없이 고른 칩만 진하게(의뢰서 준비 상태와 같은 모양). */
/**
 * admix 제작 가능 확인 한 줄(12-01 사용자 "admix 제작이 있으면 제작이 가능한지 체크해서 알려주는 기능") — 기획안 값 아래.
 * 가능은 square-check, 어려움은 글자 색만, 확인 전 · 확인 중은 회색 점선 빈 칸(공지 확인과 같은 모양,
 * 같은 날 "확인 중은 점선 빈 체크박스로"). stroke-square-check · info · clock은 "아이콘이 서로 안 맞는다"로 되돌렸다.
 */
export function MakeCheckLine({ check }: { check?: MakeCheck | null }) {
  if (!check)
    return (
      <span className="mt-[4px] flex items-center gap-[5px] text-xs font-medium text-disabled">
        <MaskIcon src="/icons/square-dashed.svg" className="size-[13px] shrink-0 text-gray-400" />
        제작 가능 여부 확인 전
      </span>
    );
  return (
    <span
      className={cn(
        "mt-[4px] flex items-start gap-[5px] text-xs font-semibold",
        check.status === "hard" ? "text-warning" : check.status === "ok" ? "text-gray-700" : "text-gray-600",
      )}
    >
      {check.status === "ok" && (
        <MaskIcon
          src="/icons/square-check.svg"
          className="mt-[1.5px] size-[13px] shrink-0 text-emerald-500/70 dark:text-emerald-600/70"
        />
      )}
      {check.status === "checking" && (
        <MaskIcon src="/icons/square-dashed.svg" className="mt-[1.5px] size-[13px] shrink-0 text-gray-400" />
      )}
      <span className="min-w-0 break-keep">
        {MAKE_CHECK_LABEL[check.status]}
        {check.note && <span className="font-normal"> · {check.note}</span>}
      </span>
    </span>
  );
}

/**
 * 어드민 — admix 제작 기본안의 제작 가능 확인(확인 중 · 제작 가능 · 어려움 + 메모 · 사유). 어려움이면 사유를 꼭 적는다.
 * 기획안 편집(PlanEditor)과 관리자 의뢰서 작성(AdvRequestForm admin)이 같이 쓴다. 아무것도 안 고른 게 "확인 전".
 */
export function MakeCheckInput({
  label,
  value,
  onChange,
  error,
  required = false,
}: {
  label: string;
  value?: MakeCheck | null;
  onChange: (v: MakeCheck | null) => void;
  error?: string;
  /** 꼭 고르기(기획안 편집, 12-01 사용자 "앞에 빨간색 * 붙여줘") — 빨간 *. 확인 중 · 가능 · 어려움 중 하나. */
  required?: boolean;
}) {
  const status = value?.status ?? null;
  // 12-01 사용자 "제작 가능 UI를 다르게 해줘" — 위 준비 상태 칩(회색 알약)과 같은 모양이라 한 줄로 보였다.
  // 세그먼트(고른 칸만 흰 바탕 · 아이콘 색)로 칩과 가른다. 테두리 상자는 뺐다 — 이름 바로 옆에 세그먼트
  // (같은 날 "테두리 없이 텍스트 바로 옆에 버튼 두는 게 깔끔할 거 같아"). 휴대폰은 폭이 좁아 다음 줄에 꽉 차게.
  return (
    <div className="flex flex-col gap-[10px]">
      <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[8px]">
        <span className="text-xs font-semibold text-gray-700">
          {required && <RequiredStar className="text-danger" />}
          제작 가능 확인
        </span>
        <RadioGroup
          aria-label={`${label} 제작 가능 확인`}
          orientation="horizontal"
          value={status}
          onChange={(v) => onChange({ status: v as MakeCheck["status"], note: value?.note ?? null })}
          className="flex w-full flex-nowrap gap-[2px] rounded-[10px] bg-gray-100 p-[3px] sm:inline-flex sm:w-auto"
        >
          {MAKE_CHECK_OPTIONS.map((o) => (
            <Radio key={o.value} value={o.value} className="group mt-0 flex-1 sm:flex-none">
              <Radio.Content className="flex w-full cursor-pointer items-center justify-center gap-[5px] rounded-[8px] px-[8px] py-[6px] transition-colors group-data-[selected=true]:bg-surface group-data-[selected=true]:shadow-sm sm:px-[11px]">
                <Radio.Control className="hidden">
                  <Radio.Indicator />
                </Radio.Control>
                {/* 휴대폰은 폭이 좁아 고른 칸만 아이콘(세 칸이 두 줄로 꺾이지 않게). 고른 칸만 아이콘에 색. */}
                <o.Icon
                  aria-hidden
                  strokeWidth={2.2}
                  className={cn(
                    "size-[13px] shrink-0 text-gray-400 max-sm:hidden max-sm:group-data-[selected=true]:block",
                    o.on,
                  )}
                />
                <Label className="cursor-pointer whitespace-nowrap text-xs font-semibold text-gray-500 group-data-[selected=true]:text-gray-900">
                  {o.text}
                </Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
      </div>
      {status && (
        <Input
          variant="secondary"
          aria-label={`${label} 제작 ${status === "hard" ? "어려운 이유" : "메모"}`}
          value={value?.note ?? ""}
          maxLength={100}
          placeholder={MAKE_CHECK_PLACEHOLDER[status]}
          onChange={(e) => onChange({ status, note: e.target.value })}
          aria-invalid={!!error}
          className="w-full"
        />
      )}
      {error && (
        <span role="alert" className="text-[12px] font-semibold text-error">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * 제작 가능 확인 칸 — 확인 중(12-01 사용자 "확인 중도 넣어줘") · 제작 가능 · 어려움. 고른 칸만 아이콘에 색.
 * 아이콘은 처음 것(lucide 원 체크 · 원 느낌표)으로 되돌리고(같은 날 "아이콘이 서로 안 맞는다! 다시 이전 아이콘으로"),
 * 확인 중도 원형 점선(CircleDashed — 같은 날 "확인 중 아이콘도 원형으로 해줘. 원형점선", 잠깐 점선 네모였음).
 */
const MAKE_CHECK_OPTIONS = [
  { value: "checking", text: "확인 중", Icon: CircleDashed, on: "group-data-[selected=true]:text-gray-600" },
  {
    value: "ok",
    text: "제작 가능",
    Icon: CircleCheck,
    on: "group-data-[selected=true]:text-emerald-500/80 dark:group-data-[selected=true]:text-emerald-600/80",
  },
  { value: "hard", text: "어려움", Icon: CircleAlert, on: "group-data-[selected=true]:text-warning" },
] as const satisfies readonly { value: MakeCheck["status"]; text: string; Icon: typeof CircleCheck; on: string }[];

const MAKE_CHECK_PLACEHOLDER: Record<MakeCheck["status"], string> = {
  checking: "메모(선택, 예: 12.05까지 견적 확인)",
  ok: "메모(선택, 예: 시안 2회까지)",
  hard: "어려운 이유(예: 납기 3주 필요 · 소재 수급 어려움)",
};

function ChipRadio<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; text: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      orientation="horizontal"
      value={value}
      onChange={(v) => onChange(v as T)}
      className="flex flex-wrap gap-[6px]"
    >
      {options.map((o) => (
        <Radio key={o.value} value={o.value} className="group mt-0">
          <Radio.Content className="flex cursor-pointer items-center rounded-[12px] bg-gray-50 px-[12px] py-[7px] transition-colors group-data-[selected=true]:bg-gray-900">
            <Radio.Control className="hidden">
              <Radio.Indicator />
            </Radio.Control>
            {/* 다크 모드에선 고른 칩 바탕(gray-900)이 밝아져 글자를 어둡게. */}
            <Label className="cursor-pointer break-keep text-xs font-semibold text-gray-600 group-data-[selected=true]:text-white dark:group-data-[selected=true]:text-gray-50">
              {o.text}
            </Label>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}

const num = (v: string, min = 0) => Math.max(min, Math.round(Number(v.replace(/[^\d]/g, "")) || 0));

/** 지정 희망 매장 고치기 — 넣은 매장 줄(빼기)과 매장 찾아 넣기. */
function PreferredInput({
  value,
  options,
  onChange,
}: {
  value: PlanStore[];
  options: PlanStore[];
  onChange: (v: PlanStore[]) => void;
}) {
  const [query, setQuery] = useState("");
  const chosen = new Set(value.map((p) => p.id));
  const left = options.filter((o) => !chosen.has(o.id));
  return (
    <div className="flex flex-col gap-[8px]">
      {value.length > 0 && (
        <ul className="flex flex-col gap-[6px]">
          {value.map((p) => (
            <li key={p.id} className="flex items-center gap-[10px] rounded-[12px] bg-gray-50 py-[6px] pl-[14px] pr-[6px]">
              <span className="min-w-0 flex-1 truncate text-sm text-black">{storeText(p)}</span>
              <span className="shrink-0 text-xs text-disabled">
                {p.grade ? `${p.grade} · ` : ""}
                {p.fee ? estimateText(p.fee, 0) : "금액 협의"}
              </span>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label={`${p.name} 빼기`}
                onPress={() => onChange(value.filter((x) => x.id !== p.id))}
                className="size-[28px] text-gray-500"
              >
                <X className="size-[14px]" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ComboBox
        variant="secondary"
        aria-label="지정 희망 매장 넣기"
        menuTrigger="focus"
        inputValue={query}
        onInputChange={setQuery}
        selectedKey={null}
        onSelectionChange={(key) => {
          const s = left.find((o) => o.id === key);
          if (s) onChange([...value, s]);
          setQuery("");
        }}
        className="w-full sm:max-w-[360px]"
      >
        <ComboBox.InputGroup>
          <Input variant="secondary" placeholder="매장 이름으로 찾아 넣기" />
          <ComboBox.Trigger />
        </ComboBox.InputGroup>
        <ComboBox.Popover>
          <ListBox renderEmptyState={() => <p className="px-[12px] py-[8px] text-sm text-disabled">넣을 수 있는 매장 없음</p>}>
            {left.map((o) => (
              <ListBox.Item key={o.id} id={o.id} textValue={o.name}>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm text-black">{o.name}</span>
                  <span className="truncate text-xs text-disabled">
                    {[o.area, o.grade, o.fee ? estimateText(o.fee, 0) : "금액 협의"].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </ListBox.Item>
            ))}
          </ListBox>
        </ComboBox.Popover>
      </ComboBox>
    </div>
  );
}

/**
 * 항목별로 고치기 — base(지금 펼친 차수)에서 시작한 draft 를 고친다. 바뀐 줄엔 "수정" · 되돌리기 · 수정 이유 칸.
 * 아래엔 고친 값으로 다시 계산한 예상 비용 · 일정(의뢰서와 같은 계산).
 */
export function PlanEditor({
  base,
  draft,
  onDraft,
  notes,
  onNotes,
  errors,
  storeOptions,
  avg,
  fileActions,
  onUploadFile,
  renderPeriod,
  requestDate,
}: {
  base: PlanContent;
  draft: PlanContent;
  onDraft: (next: PlanContent) => void;
  notes: Record<string, string>;
  onNotes: (next: Record<string, string>) => void;
  errors: Partial<Record<PlanFieldKey, string>>;
  storeOptions: PlanStore[];
  avg: number;
  /** 추가 기획 첨부 받기. */
  fileActions?: PlanFileActions;
  /** 있으면 파일 첨부 · admix 파일 빼기(어드민만, 11-12). 광고주는 기획안에서 첨부를 바꾸지 않는다. */
  onUploadFile?: (file: File) => Promise<PlanFile>;
  /**
   * 진행 기간 칸을 쓰는 쪽이 그린다 — 어드민은 의뢰서처럼 일정 달력에서 시작일 → 끝날을 눌러 고른다(2026-11-18 사용자).
   * 없으면 날짜 칸(DateRangePicker, 광고주 화면).
   */
  renderPeriod?: (p: PeriodEditorProps) => ReactNode;
  /** 처음 의뢰서를 낸 날(YYYY-MM-DD) — 예상 일정의 admix 검토 7영업일을 그날부터 센다(11-26 사용자). */
  requestDate?: string;
}) {
  const changed = useMemo(() => new Set(changedKeys(base, draft)), [base, draft]);
  // 어드민(첨부를 고칠 수 있는 쪽)은 안내 글을 줄인다(11-18 사용자: placeholder "(선택) 이후 문구는 다 지워줘"), 광고주 화면은 그대로.
  const admin = !!onUploadFile;
  const set = (patch: Partial<PlanContent>) => onDraft({ ...draft, ...patch });
  const note = (k: PlanFieldKey) => notes[k] ?? "";
  const setNote = (k: PlanFieldKey) => (v: string) => onNotes({ ...notes, [k]: v });
  /** 되돌리기 — 그 항목만 지금 값으로, 적던 수정 이유도 지운다. */
  const reset = (k: PlanFieldKey) => () => {
    const { [k]: _drop, ...rest } = notes;
    void _drop;
    onNotes(rest);
    if (k === "period") return set({ startDate: base.startDate, endDate: base.endDate });
    if (k === "stores") return set({ minStores: base.minStores, targetStores: base.targetStores });
    if (k === "extraPlan") return set({ extraPlan: base.extraPlan, files: base.files });
    // 중간 보고는 실제 날로 비교한다 — 지금 날이 고친 기간 안이면 그날로, 밖이면 비운다(50% 날).
    if (k === "midReport") {
      const was = midReportsOf(base)
        .map((m) => m.date)
        .filter((d) => d >= draft.startDate && d <= draft.endDate);
      return set({ midReport: null, midReports: was.length ? was : null });
    }
    if (k.startsWith("ops:")) {
      const key = k.slice(4) as OpsKey;
      const was = base.ops ?? {};
      const patch: PlanOps =
        key === "benefit"
          ? { benefit: was.benefit ?? null, benefitWhen: was.benefitWhen ?? null }
          : { [key]: was[key] ?? null };
      return set({ ops: { ...draft.ops, ...patch } });
    }
    if (k.startsWith("item:")) {
      const key = k.slice(5);
      const was = base.items.find((x) => x.key === key);
      const others = draft.items.filter((x) => x.key !== key);
      const items = was ? [...others, was] : others;
      return set({ items: BASE_ITEMS.flatMap((b) => items.filter((x) => x.key === b)) });
    }
    set({ [k]: base[k as keyof PlanContent] } as Partial<PlanContent>);
  };
  const row = (
    k: PlanFieldKey,
    label: string,
    editor: ReactNode,
    extra?: ReactNode,
    opt: { sub?: boolean; inset?: boolean; head?: ReactNode } = {},
  ) => (
    <EditRow
      key={k}
      label={label}
      sub={opt.sub}
      inset={opt.inset}
      head={opt.head}
      extra={extra}
      changed={changed.has(k)}
      // 기본안은 제작 가능 확인도 "지금" 줄에(확인만 바꿔도 '수정', 12-01).
      baseText={
        k.startsWith("item:")
          ? [fieldText(base, k), makeCheckText(base.items.find((x) => x.key === k.slice(5)))]
              .filter(Boolean)
              .join("\n")
          : fieldText(base, k)
      }
      error={errors[k]}
      note={note(k)}
      onNote={setNote(k)}
      onReset={reset(k)}
      notePlaceholder={admin ? "수정 이유(선택)" : undefined}
    >
      {editor}
    </EditRow>
  );

  const setItem = (
    key: BaseItem,
    patch: Partial<{ on: boolean; prep: PrepKey; note: string; makeCheck: MakeCheck | null }>,
  ) => {
    const cur = draft.items.find((x) => x.key === key);
    let items = draft.items;
    if (patch.on === false) items = items.filter((x) => x.key !== key);
    else if (patch.on === true && !cur)
      items = [...items, base.items.find((x) => x.key === key) ?? { key, prep: "ready", note: "" }];
    else if (cur)
      items = items.map((x) => {
        if (x.key !== key) return x;
        const { on: _on, ...rest } = patch;
        void _on;
        const next = { ...x, ...rest };
        // 제작 가능 확인은 admix 제작에만. 광고주가 준비 상태 · 조건을 고치면 admix가 다시 확인한다(서버와 같은 규칙) —
        // 앞 차수와 같아지면 그때 확인을 되살린다.
        if (next.prep !== "admix") return { ...next, makeCheck: null };
        if (!admin) {
          const was = base.items.find((b) => b.key === key);
          const same = was?.prep === "admix" && was.note.trim() === next.note.trim();
          return { ...next, makeCheck: same ? (was.makeCheck ?? null) : null };
        }
        return next;
      });
    set({ items: BASE_ITEMS.flatMap((b) => items.filter((x) => x.key === b)) });
  };

  const setOps = (patch: PlanOps) => set({ ops: { ...draft.ops, ...patch } });

  const d = derivedOf(draft, avg, undefined, requestDate);
  const b = derivedOf(base, avg, undefined, requestDate);
  // 진행 기간을 바꿔 고른 중간 보고 날이 기간 밖이 되면 뺀다(하나도 안 남으면 다시 50% 날, 서버와 같은 규칙).
  const setPeriod = (startDate: string, endDate: string) => {
    const kept = chosenMidReports(draft).filter((m) => m >= startDate && m <= endDate);
    set({ startDate, endDate, midReport: null, midReports: kept.length ? kept : null });
  };

  const rows: ReactNode[] = [
    row(
      "title",
      "캠페인명",
      <Input
        variant="secondary"
        aria-label="캠페인명"
        value={draft.title}
        maxLength={30}
        onChange={(e) => set({ title: e.target.value })}
        className="w-full"
      />,
    ),
    row(
      "summary",
      "한 줄 소개",
      <Input
        variant="secondary"
        aria-label="한 줄 소개"
        value={draft.summary ?? ""}
        maxLength={100}
        placeholder="비워 둘 수 있음"
        onChange={(e) => set({ summary: e.target.value })}
        className="w-full"
      />,
    ),
    // 담당자(2026-11-27 사용자: "담당자의 정보도 수정할 수 있게") — 의뢰서 담당자 칸과 같은 세 칸, 한 항목으로 비교한다.
    row(
      "contact",
      "담당자",
      <ContactInput value={contactOf(draft)} invalid={!!errors.contact} onChange={(contact) => set({ contact })} />,
    ),
    row(
      "period",
      "진행 기간",
      renderPeriod ? (
        renderPeriod({
          start: draft.startDate,
          end: draft.endDate,
          invalid: !!errors.period,
          onChange: setPeriod,
        })
      ) : (
      <div className="flex flex-wrap items-center gap-[10px]">
        <PeriodInput
          start={draft.startDate}
          end={draft.endDate}
          invalid={!!errors.period}
          onChange={setPeriod}
        />
        {draft.startDate && draft.endDate && (
          <span className="text-sm text-gray-600">총 {periodDays(draft.startDate, draft.endDate)}일</span>
        )}
      </div>
      ),
      // 달력으로 고를 땐 이름표 오른쪽에 며칠인지만 칩으로(11-18 사용자: "진행 기간 타이틀 오른쪽에 배치",
      // 11-27 "총 몇일인지만 Chip으로" — 날짜는 달력에 보인다).
      renderPeriod && draft.startDate && draft.endDate && (
        <Chip size="sm" variant="soft" color={errors.period ? "danger" : "default"}>
          총 {periodDays(draft.startDate, draft.endDate)}일
        </Chip>
      ),
    ),
    // 중간 보고 날 — 처음엔 어드민만 골랐는데(2026-11-18 사용자) 광고주 고치기에서도 고친다(12-01 사용자 "중간 점검일도 수정할 수 있게 해줘").
    row(
      "midReport",
      "중간 보고",
      <MidReportList
        start={draft.startDate}
        end={draft.endDate}
        value={chosenMidReports(draft)}
        invalid={!!errors.midReport}
        onChange={(midReports) => set({ midReport: null, midReports })}
      />,
    ),
    row(
      "course",
      "모집 코스",
      <ChipRadio
        label="모집 코스"
        value={draft.course === "rush" ? "rush" : "standard"}
        options={(["standard", "rush"] as const).map((c) => ({
          value: c,
          text: `${COURSE[c].label} · ${COURSE[c].detail}`,
        }))}
        onChange={(course) => set({ course })}
      />,
    ),
    row(
      "stores",
      "매장 수",
      <div className="flex flex-wrap items-center gap-[10px]">
        {(
          [
            ["minStores", "최소"],
            ["targetStores", "목표"],
          ] as const
        ).map(([k, text]) => (
          <label key={k} className="flex items-center gap-[8px] text-sm text-gray-600">
            {text}
            <Input
              variant="secondary"
              aria-label={`${text} 매장 수`}
              inputMode="numeric"
              value={String(draft[k])}
              onChange={(e) => set({ [k]: num(e.target.value, 1) } as Partial<PlanContent>)}
              className="w-[88px] text-right"
            />
            곳
          </label>
        ))}
      </div>,
    ),
    // 콜라보 기본안 — 한 틀 안에 기본안마다 체크 박스(11-27 사용자: "콜라보 기본안이라는 큰 타이틀 안에 … 체크 박스",
    // "이 기본안 넣기 텍스트는 없애주고"). 비교 · 수정 이유는 그대로 기본안마다.
    <EditGroup key="items" title="콜라보 기본안">
      {BASE_ITEMS.map((key) => {
        const cur = draft.items.find((x) => x.key === key);
        return row(
          `item:${key}`,
          ITEM_LABEL[key],
          cur && (
            <div className="flex flex-col gap-[10px]">
              <ChipRadio
                label={`${ITEM_LABEL[key]} 준비 상태`}
                value={cur.prep}
                options={PREP_KEYS.map((p) => ({ value: p, text: PREP_LABEL[p] }))}
                onChange={(prep) => setItem(key, { prep })}
              />
              <Input
                variant="secondary"
                aria-label={`${ITEM_LABEL[key]} 조건`}
                value={cur.note}
                maxLength={100}
                placeholder={`조건(예: ${ITEM_EXAMPLE[key]})`}
                onChange={(e) => setItem(key, { note: e.target.value })}
                className="w-full"
              />
              {/* admix 제작 가능 확인(12-01) — 어드민은 고르고, 광고주는 admix가 적은 확인을 본다. */}
              {cur.prep === "admix" &&
                (admin ? (
                  <MakeCheckInput
                    label={ITEM_LABEL[key]}
                    value={cur.makeCheck}
                    onChange={(makeCheck) => setItem(key, { makeCheck })}
                    required
                  />
                ) : (
                  <MakeCheckLine check={cur.makeCheck} />
                ))}
            </div>
          ),
          undefined,
          {
            sub: true,
            inset: true,
            head: (
              // 어드민엔 HeroUI 기본 색 · 모서리가 없어(가입 화면과 같은 이유) 체크 박스만 되돌린다.
              <Checkbox
                isSelected={!!cur}
                onChange={(on) => setItem(key, { on })}
                className={cn("w-fit", HEROUI_CHECKBOX_SCOPE)}
              >
                <Checkbox.Content className="cursor-pointer items-center gap-[8px]">
                  {/* 빈 칸도 흰 판 위에서 보이게 회색 테두리(어드민 체크 박스와 같다). */}
                  <Checkbox.Control className="border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label elementType="span" className="cursor-pointer text-sm font-semibold text-gray-800">
                    {ITEM_LABEL[key]}
                  </Label>
                  <span className="text-xs text-disabled max-sm:hidden">{ITEM_HINT[key]}</span>
                </Checkbox.Content>
              </Checkbox>
            ),
          },
        );
      })}
    </EditGroup>,
    // 매장 운영(2026-11-27 사용자) — 매장이 시작 전에 할 일 · 점검 사진 · 받는 것. 모집을 시작하면 콜라보로 넘어간다.
    // 한 틀로 묶고 "매장이 해야 할 일" 설명(11-27 사용자: "매장 운영이라는 큰 틀 안에").
    <EditGroup key="ops" title="매장 운영" hint="매장이 해야 할 일">
      {OPS_KEYS.map((key) =>
      row(
        opsKey(key),
        OPS_LABEL[key],
        key === "staffScript" ? (
          <TextArea
            variant="secondary"
            aria-label={OPS_LABEL[key]}
            rows={2}
            value={draft.ops?.staffScript ?? ""}
            maxLength={OPS_MAX.staffScript}
            placeholder="예: 음료를 사시면 티백 샘플을 하나 드려요"
            onChange={(e) => setOps({ staffScript: e.target.value })}
            className="w-full"
          />
        ) : key === "benefit" ? (
          <div className="flex flex-col gap-[8px] sm:flex-row">
            <Input
              variant="secondary"
              aria-label="받을 것"
              value={draft.ops?.benefit ?? ""}
              maxLength={OPS_MAX.benefit}
              placeholder="예: 브랜드 티 세트 1박스"
              onChange={(e) => setOps({ benefit: e.target.value })}
              className="w-full sm:flex-1"
            />
            <Input
              variant="secondary"
              aria-label="지급 시점"
              value={draft.ops?.benefitWhen ?? ""}
              maxLength={OPS_MAX.benefitWhen}
              placeholder={`예: ${OPS_DEFAULT.benefitWhen}`}
              onChange={(e) => setOps({ benefitWhen: e.target.value })}
              className="w-full sm:w-[220px]"
            />
          </div>
        ) : (
          <Input
            variant="secondary"
            aria-label={OPS_LABEL[key]}
            value={draft.ops?.[key] ?? ""}
            maxLength={OPS_MAX[key]}
            placeholder={key === "space" ? "예: 계산대 옆 선반" : `예: ${OPS_DEFAULT.checkPhoto}`}
            onChange={(e) => setOps({ [key]: e.target.value })}
            className="w-full"
          />
        ),
        undefined,
        { sub: true },
      ),
      )}
    </EditGroup>,
    row(
      "extraPlan",
      "추가 기획",
      <div className="flex flex-col gap-[8px]">
        <TextArea
          variant="secondary"
          aria-label="추가 기획"
          rows={4}
          value={draft.extraPlan ?? ""}
          maxLength={1000}
          // 어드민은 안내 글 없이(11-18 사용자: "Placeholder 없애줘"), 광고주 화면은 그대로.
          placeholder={admin ? undefined : "비워 둘 수 있음"}
          onChange={(e) => set({ extraPlan: e.target.value })}
          className="w-full"
        />
        <FileList
          files={filesOf(draft)}
          actions={fileActions}
          onRemove={onUploadFile ? (f) => set({ files: filesOf(draft).filter((x) => x.id !== f.id) }) : undefined}
        />
        {onUploadFile && (
          <FileUpload
            count={filesOf(draft).length}
            onUpload={onUploadFile}
            onAdd={(added) => set({ files: [...filesOf(draft), ...added] })}
          />
        )}
      </div>,
    ),
    row(
      "preferred",
      "지정 희망 매장",
      <PreferredInput value={draft.preferred} options={storeOptions} onChange={(preferred) => set({ preferred })} />,
    ),
  ];

  return (
    <div className="flex flex-col">
      {rows.map((r, i) => (
        <div key={i}>
          {i > 0 && <Separator />}
          {r}
        </div>
      ))}
      <Separator />
      {/* 예상 비용 · 일정 — 두 칸으로 나눠 한눈에(11-27 사용자: "더 보기 좋게 UI를 깔끔하게"). 바뀐 값만 진하게. */}
      <section aria-label="예상 비용 · 일정" className="flex flex-col gap-[10px] pt-[16px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
          <h3 className="text-sm font-bold text-black">예상 비용 · 일정</h3>
          <p className="text-xs text-disabled">지금 보낼 때 기준으로 다시 계산했습니다.</p>
        </div>
        <div className="grid gap-[10px] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="flex flex-col gap-[6px] rounded-[12px] bg-gray-50 px-[16px] py-[14px]">
            <p className="text-xs font-semibold text-gray-500">예상 비용</p>
            <p className="text-xl font-bold text-black">{estimateText(d.estimate.total, d.estimate.negotiable)}</p>
            {d.estimate.total !== b.estimate.total && (
              <p className="text-xs text-disabled">지금 {estimateText(b.estimate.total, b.estimate.negotiable)}</p>
            )}
          </div>
          <div className="flex flex-col gap-[8px] rounded-[12px] bg-gray-50 px-[16px] py-[14px]">
            <p className="text-xs font-semibold text-gray-500">예상 일정</p>
            <ScheduleRows rows={scheduleRowsOf(d.schedule)} prev={scheduleRowsOf(b.schedule)} />
          </div>
        </div>
        {d.tooSoon && (
          <p role="alert" className="text-xs font-semibold text-danger">
            모집 · 준비 기간이 부족합니다 — {mdw(d.earliest)} 이후 시작을 권합니다.
          </p>
        )}
      </section>
    </div>
  );
}

/** 고치기 아래 예상 일정 줄 — 모집 공지 · 설치 · 진행 · 중간 보고(여러 번이면 줄마다) · 철수. */
function scheduleRowsOf(s: Record<string, unknown> | null | undefined): { label: string; value: string }[] {
  const d = (k: string) => (typeof s?.[k] === "string" ? (s[k] as string) : "");
  const many = Array.isArray(s?.midReports) ? (s.midReports as unknown[]).map(String).filter(Boolean) : [];
  const mids = many.length ? many : d("midReport") ? [d("midReport")] : [];
  const one = (label: string, k: string) => (d(k) ? [{ label, value: mdw(d(k)) }] : []);
  return [
    ...one("모집 공지", "noticeDate"),
    ...one("설치", "installStart"),
    ...(d("startDate") && d("endDate") ? [{ label: "진행", value: `${mdwRange(d("startDate"), d("endDate"))}` }] : []),
    ...mids.map((m, i) => ({ label: mids.length > 1 ? `중간 보고 ${i + 1}` : "중간 보고", value: mdw(m) })),
    ...one("철수", "removalDate"),
  ];
}

function ScheduleRows({ rows, prev }: { rows: { label: string; value: string }[]; prev: { label: string; value: string }[] }) {
  return (
    <dl className="flex flex-col gap-[6px] text-sm">
      {rows.map((r) => {
        const was = prev.find((x) => x.label === r.label)?.value;
        return (
          <div key={r.label} className="flex items-baseline justify-between gap-[12px]">
            <dt className="shrink-0 text-gray-500">{r.label}</dt>
            <dd className={cn("min-w-0 break-keep text-right", was !== r.value ? "font-semibold text-black" : "text-gray-700")}>
              {r.value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
