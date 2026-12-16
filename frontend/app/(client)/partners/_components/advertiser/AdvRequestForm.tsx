"use client";

import {
  Button,
  Chip,
  Checkbox,
  CloseButton,
  Description,
  Input,
  Label,
  Link,
  ListBox,
  Radio,
  RadioGroup,
  Select,
  TextArea,
  Tooltip,
} from "@heroui/react";
import { ArrowLeft, ChevronDown, ImageIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";

import { MakeCheckInput } from "@/components/collabPlan/PlanSheet";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { LoadingState } from "@/components/common/RouteStates";
import { MaskIcon } from "@/components/common/MaskIcon";
import { useMe, type MeResponse } from "@/hooks/auth";
import { partnersApi, useMyBrands, usePartnersStores } from "@/hooks/partners";
import { useModalConfirm } from "@/hooks/useModalConfirm";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { extractApiError } from "@/lib/apiError";
import type { MakeCheck } from "@/lib/collabPlan";
import type { AdvertiserBrand, CollabRequestPayload } from "@/lib/partners";
import {
  MAKE_DAYS,
  ADMIX_REVIEW_DAYS,
  CANCEL_HALF_REFUND_DAYS,
  COURSE,
  EXTRA_LABEL,
  ITEM_EXAMPLE,
  ITEM_HINT,
  ITEM_LABEL,
  PREP_KEYS,
  PREP_LABEL,
  PREP_OF,
  MIN_PREP_DAYS,
  courseFits,
  earliestRequestStart,
  PREVIEW_TODAY,
  presetStart,
  admixMakeItems,
  makeItems,
  averageFee,
  blankRequest,
  estimateOf,
  estimateText,
  installDays,
  mdw,
  prepKeyOf,
  refOfStore,
  requestPlanPreviewOf,
  typeOfPrep,
  wonText,
  type AdvCollab,
  type BaseItem,
  type CollabContact,
  type Course,
  type ItemPrep,
  type PrepKey,
  type StoreRef,
} from "@/lib/advertiserPreview";
import { addDays, periodDays } from "@/lib/partnersPreview";
import { formatPhoneInput, isValidPhone, PHONE_INPUT_MAX_LENGTH } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { HEROUI_CHECKBOX_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";

import { PageHead, PanelCard } from "../workspace/workspaceUi";
import { useFavoriteStores } from "./favoriteStores";
import { useBrandSelect } from "./advBrandSelect";
import { advActions, useAdvReady, useAdvServerSync, useAdvState, useRememberSentRequest } from "./advStore";
import { PreferredStorePicker } from "./PreferredStorePicker";
import { RequestConfirmModal, TightNote, WARN_BOX } from "./RequestConfirmModal";
import { ScheduleCalendar } from "./ScheduleCalendar";
import {
  ADV_BRANDS_NEW_HREF,
  ActionBar,
  BAR_BUTTON,
  GradeMark,
  StoreThumb,
  advCollabHref,
  say,
} from "./advUi";

/*
 * /partners/collabs/new (광고주) — 콜라보 의뢰서. ?edit=id 면 검토 중 · 보완 요청 의뢰를 고친다.
 * 왼쪽: 기본(캠페인명 · 진행 기간) → 콜라보 기본안(기본안마다 조건 · 준비 상태 · admix 제작 대행, + 추가 기획 글 · 파일)
 *       → 모집 일정 → 지정 희망 매장(관심 매장 화면에서 고른 매장 · 관심 매장 고르기) → 남길 말.
 * 콜라보 유형(준비형 · 제작형)은 따로 고르지 않고 기본안 준비 상태에서 계산한다(하나라도 제작이면 제작형, 11-11).
 * 매장 운영(할 일 · 수량 · 혜택 · 직원 멘트)은 11-11부터 받지 않는다 — admix와 협의해 정한다.
 * 오른쪽: 준비 기간(11-16 "예상 일정"에서 이름 바꿈 — 진행 기간 · 확정 후 준비 기간 · 빠듯함 안내) · 예상 비용(지정 매장 금액 + 나머지 × 실제 매장 평균) · 진행 방식 · 보내기.
 * 보낸 의뢰는 이 탭(예시 상태)에만 남는다.
 */

const ITEMS: BaseItem[] = ["promo", "consumable", "goods", "display", "menu", "space"];

/** 기본안마다 고를 수 있는 세부 구성 — 고른 기본안 줄에 체크 상자로. 마우스를 올리면 옆에 예시 사진 자리(사진은 아직 없다). */
const ITEM_KINDS: Record<BaseItem, string[]> = {
  promo: ["포스터", "배너", "소형 출력물"],
  consumable: ["컵홀더", "컵받침", "스티커"],
  goods: ["사은품", "샘플"],
  display: ["제품 진열", "체험"],
  menu: ["한정 메뉴", "패키지"],
  space: ["브랜드존", "소규모 팝업"],
};
/** 세부 구성 "직접 입력" 예시. */
const CUSTOM_EXAMPLE: Record<BaseItem, string> = {
  promo: "메뉴판, 테이블 텐트",
  consumable: "냅킨, 빨대 포장",
  goods: "키링, 파우치",
  display: "시향 코너, 테스터",
  menu: "시즌 음료, 디저트 세트",
  space: "포토존, 창문 시트",
};

/** 업종별 추천 기본안 — 누르면 그 기본안들로 골라 준다. 업종은 저장하지 않는다. */
const INDUSTRY_PRESETS: { id: string; label: string; items: BaseItem[] }[] = [
  { id: "beauty", label: "뷰티", items: ["promo", "consumable", "goods"] },
  { id: "perfume", label: "향수", items: ["consumable", "goods", "display"] },
  { id: "food", label: "요리", items: ["goods", "menu"] },
];

/**
 * 일정 추천 — 오늘 보내면 그 코스 · 준비 기간으로 시작할 수 있는 날을 시작일로 잡는다. 끝날은 진행 일수로.
 * 준비 완료 · 가장 빠르게 = 7일 모집 + 최소 준비(영업일 3일), 여유로운 시작 = 7일 모집 + 제작 영업일 20일(준비 상태는 그대로),
 * admix 제작 포함 = 14일 모집 + 제작 영업일 20일(기본안은 모두 admix 제작).
 */
type ScheduleMode = "direct" | "fast" | "relaxed" | "make";
type PresetMode = Exclude<ScheduleMode, "direct">;
const SCHEDULE_PRESET: Record<PresetMode, { label: string; course: Course; prep: number }> = {
  fast: { label: "준비 완료 · 가장 빠르게", course: "rush", prep: MIN_PREP_DAYS },
  relaxed: { label: "여유로운 시작", course: "rush", prep: MAKE_DAYS },
  make: { label: "admix 제작 포함", course: "standard", prep: MAKE_DAYS },
};
const SCHEDULE_MODES: ScheduleMode[] = ["direct", "fast", "relaxed", "make"];
/** 진행 일수 — 처음 값 · 최대. */
const DEFAULT_PERIOD_DAYS = 7;
const MAX_PERIOD_DAYS = 90;
/** 목표 매장 수를 비웠을 때 계산 · 보낼 값. */
const DEFAULT_TARGET = 10;

/** 기본안을 모두 admix 제작으로. */
const admixPrepOf = (items: BaseItem[]) => Object.fromEntries(items.map((i) => [i, PREP_OF.admix])) as AdvCollab["itemPrep"];

/** 추천 일정의 기간 · 모집 코스만 넣는다(기본안은 그대로). */
function withPresetDates(x: AdvCollab, m: PresetMode, days: number): AdvCollab {
  const p = SCHEDULE_PRESET[m];
  const startDate = presetStart(p.course, p.prep, x.targetStores || Math.max(DEFAULT_TARGET, x.preferred.length));
  return { ...x, course: p.course, startDate, endDate: addDays(startDate, days - 1) };
}

/**
 * 기본안 세부 구성 · 직접 입력 · 세부 설명 — 서버엔 기본안 조건 글 하나로 묶어 보낸다("포스터, 배너 — 계산대 옆 1장").
 * 그래야 어드민 의뢰서 · 기획안 · 콜라보 화면이 따로 고치지 않아도 그대로 보인다.
 */
type ItemDetail = { kinds: string[]; custom: string; detail: string };
const NOTE_SEP = " — ";
const noteOf = (x: ItemDetail) => {
  const head = [...x.kinds, x.custom.trim()].filter(Boolean).join(", ");
  const detail = x.detail.trim();
  return head && detail ? `${head}${NOTE_SEP}${detail}` : head || detail;
};
/** 고치는 의뢰의 조건 글을 다시 나눈다 — 앞부분에 아는 세부 구성이 없으면 통째로 세부 설명. */
function detailOf(item: BaseItem, note: string): ItemDetail {
  const at = note.indexOf(NOTE_SEP);
  const head = at < 0 ? note : note.slice(0, at);
  const pieces = head
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const kinds = ITEM_KINDS[item].filter((k) => pieces.includes(k));
  if (at < 0 && !kinds.length) return { kinds: [], custom: "", detail: note };
  return {
    kinds,
    custom: pieces.filter((x) => !kinds.includes(x)).join(", "),
    detail: at < 0 ? "" : note.slice(at + NOTE_SEP.length),
  };
}

/** 기본안 준비 상태 오류를 한꺼번에 지울 때. */
const prepErrorsCleared = (items: BaseItem[]) => Object.fromEntries(items.map((i) => [`prep-${i}`, undefined]));

/** 광고주가 비워 보낸 칸 — 서버 의뢰 schedule.leftToAdmix(어드민 의뢰서에 보인다). */
export type LeftKey = "title" | "period" | "contact" | "items" | "prep" | "stores" | "minStores";

/** 오른쪽 "진행 방식" — 단계 이름 · 한 줄 설명(11-11 보기 쉽게 번호 단계로). */
/** 진행 방식 설명은 강조 없이 모두 같은 회색 글자(11-11 사용자 — 검정 → 짙은 회색 한 곳 → 그것도 뺌). */
const FLOW: [string, ReactNode][] = [
  [
    "검토 · 모집",
    <>
      admix 승인(영업일 약 {ADMIX_REVIEW_DAYS}일) 뒤 바로 매장 모집을 시작해요.
    </>,
  ],
  [
    // 11-26 사용자: 선착순 대신 광고주가 직접 고른다 — 예전 "마감 뒤 … 제외 요청 · 예비 매장 미리 승인 …".
    "신청 매장 고르기",
    <>
      신청한 순서대로 보고 함께할 매장을 직접 골라요. 모집 중에도 고를 수 있어요. 목표에 못 미치면 진행 방법을 골라요.
    </>,
  ],
  [
    "진행 확정 · 입금",
    // 11-17 사용자: "기획안 확정하기 전에 입금 날짜부터 정할 거야. 광고주는 admix와 입금 날짜를 협의해야 해" —
    // 예전 "매장 확정 뒤 진행 확정 → 계산서 발행 → 영업일 n일 안에 입금"에서 바꿈(이 문구만, 상세 일정 등은 그대로).
    <>
      입금 날짜는 기획안을 확정하기 전에 admix와 협의해 정해요. 그 날짜까지 입금해 주세요. 기한을 넘기면 위약금이 생겨요.
    </>,
  ],
  [
    "설치 · 진행",
    <>
      매장에 설치한 뒤 진행하고, 진행 중간에 중간 보고를 한 번 드려요.
    </>,
  ],
  [
    "철수 · 결과 보고서",
    <>
      끝나면 철수하고 결과 보고서를 드려요.
    </>,
  ],
];


/** 의뢰 보내기 아이콘 — send.svg(11-11 사용자, 기획안 상세 보내기와 같은 그림). */
const SEND_ICON = "/icons/proposal-detail/send.svg";

/** 추가 기획 첨부 — 기획서 1개, 20MB까지. */
const PLAN_FILE_ACCEPT = ".pdf,.ppt,.pptx,.key,.doc,.docx,.hwp,.hwpx,.xls,.xlsx,.zip,image/*";
const PLAN_FILE_MAX = 20 * 1024 * 1024;
const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** 고치는 의뢰를 폼 값으로 — 옛 "더 하고 싶은 것"은 추가 기획 글로 옮기고, 준비 기간은 최소(MIN_PREP_DAYS)로 맞춘다. */
const toForm = (c: AdvCollab): AdvCollab => ({
  ...c,
  prepDays: Math.max(MIN_PREP_DAYS, c.prepDays),
  extraPlan: c.extraPlan ?? (c.extras.map((x) => `${EXTRA_LABEL[x.kind]}: ${x.body}`).join("\n") || undefined),
  extras: [],
  // 준비 상태가 없던 의뢰는 예전 콜라보 유형대로 채운다.
  itemPrep: c.itemPrep ?? Object.fromEntries(c.items.map((i) => [i, { make: c.type === "made" }])),
  contact: c.contact ?? { same: false, name: "", phone: "", role: "" },
});

/**
 * 콜라보 담당자 "브랜드 담당자와 같아요" / "계정 담당자와 같아요"(11-11 사용자) — 고른 브랜드에 담당자 정보(079)가 있으면 그걸로,
 * 없으면 계정 담당자 정보(068 — 담당자 이름 · 직책 또는 소속팀, 없으면 계정 이름 · 전화번호)로 채운다.
 * 직책 또는 소속팀 칸엔 그 칸 값(브랜드 contactDept · 계정 department)만 — 직함은 붙이지 않는다(12-01 사용자 "직함과 … 둘 다 가져오는 것 같아").
 * 한 사람 정보가 섞이지 않게 칸마다 고르지 않고 한쪽에서만 가져온다. 비어 있는 칸은 직접 적게 둔다(모두 필수).
 * 채운 칸도 고칠 수 있고, 고치면 체크가 풀린다(11-11 사용자). 체크 아래 안내 문구는 없앴다.
 * 체크 글자는 실제로 채울 쪽 이름만 — 브랜드 담당자가 등록돼 있으면 "브랜드", 아니면 "계정"(11-11 사용자).
 */
type ContactFields = Pick<CollabContact, "name" | "phone" | "role">;
const CONTACT_KEYS = ["name", "phone", "role"] as const;
const roleOf = (dept?: string | null) => dept?.trim() ?? "";
const anyContact = (c: ContactFields) => CONTACT_KEYS.some((k) => c[k]);
function contactSourceOf(brand: AdvertiserBrand | undefined, me: MeResponse | undefined) {
  if (brand) {
    const c = { name: brand.contactName?.trim() ?? "", phone: (brand.contactPhone ?? "").replace(/\D/g, ""), role: roleOf(brand.contactDept) };
    if (anyContact(c)) return { kind: "brand" as const, c };
  }
  if (me) {
    const c = { name: (me.contact_name || me.name || "").trim(), phone: (me.phone ?? "").replace(/\D/g, ""), role: roleOf(me.department) };
    if (anyContact(c)) return { kind: "account" as const, c };
  }
  return null;
}
/** 체크하면 채운다 — 가져올 값이 없는 칸은 이미 적은 값을 그대로 둔다. */
const fillContact = (cur: CollabContact, src: ContactFields): CollabContact => ({
  same: true,
  name: src.name || cur.name,
  phone: src.phone || cur.phone,
  role: src.role || cur.role,
});

/** 기본안 · 준비 상태가 바뀌면 콜라보 유형을 다시 계산하고, 유형이 바뀌면 준비 기간도 맞춘다(제작은 길게, 직접 바꿀 수 있다). */
const withPrep = (x: AdvCollab, items: BaseItem[], itemPrep: AdvCollab["itemPrep"]): AdvCollab => {
  const type = typeOfPrep(items, itemPrep);
  const prepDays = makeItems({ items, itemPrep }).length ? MAKE_DAYS : MIN_PREP_DAYS;
  return { ...x, items, itemPrep, type, prepDays };
};


type ErrorKey =
  | "advertiser"
  | "brand"
  | "title"
  | "contactName"
  | "contactPhone"
  | "contactRole"
  | "items"
  | "start"
  | "end"
  | "stores"
  | "minStores"
  | `note-${BaseItem}`
  | `prep-${BaseItem}`
  | `make-${BaseItem}`;

/** 보내기 검사에 걸린 칸 이름 — 토스트에 쓴다. 순서 = 화면 위에서 아래(진행 기간은 맨 위 예상 일정 달력, 11-16). */
const ERROR_FIELD = {
  // 시작 · 종료는 한 칸(달력에서 기간 고르기)이라 이름도 하나로 — 토스트에선 한 번만.
  start: "진행 기간",
  end: "진행 기간",
  advertiser: "광고주",
  brand: "브랜드",
  title: "캠페인명",
  contactName: "담당자 이름",
  contactPhone: "전화번호",
  contactRole: "직책 또는 소속팀",
  items: "콜라보 기본안",
  stores: "목표 매장 수",
  minStores: "최소 매장 수",
} as const;
const ERROR_ORDER = Object.keys(ERROR_FIELD);
const fieldOrder = (k: string) => {
  // 기본안별 준비 상태 · 조건은 "콜라보 기본안" 자리에(같은 기본안 안에서는 준비 상태 → 조건, 원래 순서 그대로).
  const base = k.startsWith("prep-") || k.startsWith("note-") || k.startsWith("make-") ? "items" : k;
  return ERROR_ORDER.indexOf(base) + (base === k ? 0 : 0.5);
};
const fieldName = (k: string) =>
  k.startsWith("prep-")
    ? `${ITEM_LABEL[k.slice(5) as BaseItem]} 준비 상태`
    : k.startsWith("note-")
      ? `${ITEM_LABEL[k.slice(5) as BaseItem]} 세부 설명`
      : k.startsWith("make-")
        ? `${ITEM_LABEL[k.slice(5) as BaseItem]} 제작 확인`
      : ERROR_FIELD[k as keyof typeof ERROR_FIELD];
/** 걸린 칸 토스트(11-11 사용자: "빠진 칸이 뭔지 알려줘") — 하나면 그 칸 안내 그대로, 여럿이면 칸 이름(셋까지 + 외 N칸). */
const SHOWN_FIELDS = 3;
function invalidToastOf(errors: Partial<Record<string, string>>) {
  const keys = Object.keys(errors)
    .filter((k) => errors[k])
    .sort((a, b) => fieldOrder(a) - fieldOrder(b))
    .filter((k, i, all) => all.findIndex((x) => fieldName(x) === fieldName(k)) === i);
  if (keys.length === 1) return errors[keys[0]]!;
  const names = keys.slice(0, SHOWN_FIELDS).map(fieldName).join(" · ");
  const rest = keys.length - SHOWN_FIELDS;
  return `이 칸을 확인해 주세요 — ${names}${rest > 0 ? ` 외 ${rest}칸` : ""}`;
}

/**
 * 글자 수 최대(11-11 사용자) — 칸 maxLength 와 "최대 N자" 안내가 같은 값을 쓴다.
 * 안내는 placeholder 에(이미 있으면 뒤에 괄호로) — 기본안 "조건"만 이름표 옆(11-11 사용자).
 */
const MAX_LEN = { title: 30, summary: 100, note: 100, custom: 30, extraPlan: 1000, memo: 1000 } as const;
const maxText = (n: number) => `최대 ${n.toLocaleString("ko-KR")}자`;
/** 이름표 옆 "최대 N자" — 진행 기간 옆 "최소 3일"과 같은 모양. */
const MaxLen = ({ n }: { n: number }) => <span className="text-[12px] font-medium text-gray-400">{maxText(n)}</span>;

/** 칸 하나 — 이름표 · 칸 · 오류(어드민 의뢰서 작성의 광고주 칸도 같은 모양으로 쓴다). */
export function Field({
  label,
  required,
  aside,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  /** 이름표 옆에 작게 붙는 것(예: 진행 기간 옆 "총 14일"). */
  aside?: ReactNode;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-[6px]", className)}>
      <span className="flex items-center gap-[6px] text-[13px] font-semibold text-gray-700">
        <span>
          {label}
          {required && <span className="ml-[2px] text-danger">*</span>}
        </span>
        {aside}
      </span>
      {children}
      {error ? (
        <span role="alert" className="text-[12px] font-semibold text-error">
          {error}
        </span>
      ) : (
        hint && <span className="text-[12px] break-keep text-gray-400">{hint}</span>
      )}
    </div>
  );
}

/** 번호 붙은 칸 — 의뢰서 · 어드민 콜라보 수정(11-30)이 같이 쓴다. */
export function Section({
  step,
  title,
  description,
  hint,
  action,
  children,
}: {
  step: number;
  title: string;
  description?: ReactNode;
  /** 제목 바로 옆 짧은 조건(예: "1개 이상 선택") — 칸 이름 옆 "최소 3일"과 같은 옅은 글자. */
  hint?: string;
  /** 제목 줄 오른쪽 버튼. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PanelCard className="gap-[16px] p-[18px] sm:p-[24px]">
      <header className="flex items-start gap-[10px]">
        <span className="flex size-[24px] shrink-0 items-center justify-center rounded-[8px] bg-gray-800 text-[12px] font-bold text-white dark:bg-gray-300 dark:text-gray-900">
          {step}
        </span>
        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-baseline gap-x-[6px]">
            <h2 className="text-[16px] font-bold text-gray-900">{title}</h2>
            {hint && <span className="text-[12px] font-medium text-gray-400">{hint}</span>}
          </div>
          {description && <p className="text-[12px] break-keep text-gray-500">{description}</p>}
        </div>
        {action && <div className="ml-auto shrink-0">{action}</div>}
      </header>
      {children}
    </PanelCard>
  );
}

/**
 * 기본안 카드 하나 — 체크하면 아래에 준비 상태(칩 셋) · 조건 칸이 열린다. Input 과 같은 모양(테두리 없이 흰 바탕 + 옅은 그림자),
 * 고르면 연보라 바탕(11-11). 광고주 의뢰서 · 어드민 의뢰서 작성 · 어드민 콜라보 수정이 같이 쓴다
 * (2026-11-30 사용자: 콜라보 수정 화면을 "추가 화면과 동일하게").
 */
export function BaseItemCard({
  label,
  hint,
  on,
  onToggle,
  prep,
  onPrep,
  note,
  onNote,
  noteMax,
  notePlaceholder,
  prepError,
  noteError,
  prepNote,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  prep: PrepKey | null;
  onPrep: (k: PrepKey) => void;
  note: string;
  onNote: (v: string) => void;
  noteMax: number;
  notePlaceholder?: string;
  prepError?: string;
  noteError?: string;
  /** 준비 상태 칩 아래 덧붙임 — 광고주 의뢰서는 admix 제작 기간 · 비용 안내. */
  prepNote?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col rounded-[18px] shadow-field transition-colors", on ? "bg-primary-50/60" : "bg-field")}>
      <Checkbox isSelected={on} onChange={onToggle} className={cn(HEROUI_CHECKBOX_SCOPE, "flex w-full")}>
        <Checkbox.Content className="w-full cursor-pointer items-start gap-[12px] px-[14px] py-[12px]">
          <Checkbox.Control className="mt-[3px] border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="flex min-w-0 flex-col">
            <Label className="text-[14px] font-bold text-gray-900">{label}</Label>
            {hint && <Description className="text-[12px] break-keep text-gray-500">{hint}</Description>}
          </span>
        </Checkbox.Content>
      </Checkbox>
      {on && (
        <div className="flex flex-col gap-[6px] px-[14px] pb-[12px] pl-[42px]">
          {/* 고르면 준비 상태 · 조건은 꼭 정해야 한다 — 다른 필수 칸과 같은 * 표시(11-11). */}
          <span aria-hidden className="text-[12px] font-semibold text-gray-700">
            준비 상태
            <span className="ml-[2px] text-danger">*</span>
          </span>
          {/* 세 칩을 처음부터 나란히 — 준비됨 · 직접 제작 예정 · admix에 제작을 맡김(11-11 사용자). admix 제작 비용은 콜라보 비용과 별도. */}
          <RadioGroup
            aria-label={`${label} 준비 상태`}
            orientation="horizontal"
            value={prep}
            onChange={(v) => onPrep(v as PrepKey)}
            className={cn(NEUTRAL_ACCENT, "flex flex-wrap gap-[6px]")}
          >
            {PREP_KEYS.map((k) => (
              <Radio key={k} value={k} className="group mt-0">
                {/* 동그라미 없이 칩 테두리 · 바탕으로만 고른 것을 보인다(11-11). 고른 칩은 마우스를 올려도 고른 테두리 그대로. */}
                <Radio.Content className="flex cursor-pointer items-center rounded-[12px] border border-gray-200 bg-surface px-[12px] py-[6px] transition-colors data-[hovered=true]:border-gray-300 group-data-[selected=true]:border-gray-700 group-data-[selected=true]:bg-gray-50 group-data-[selected=true]:data-[hovered=true]:border-gray-700">
                  <Radio.Control className="hidden">
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label className="cursor-pointer text-[12px] font-semibold break-keep text-gray-500 group-data-[selected=true]:text-gray-900">
                    {PREP_LABEL[k]}
                  </Label>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          {prepError && (
            <span role="alert" className="text-[12px] font-semibold text-error">
              {prepError}
            </span>
          )}
          {prepNote}
          <span aria-hidden className="mt-[4px] flex items-center gap-[6px] text-[12px] font-semibold text-gray-700">
            <span>
              조건
              <span className="ml-[2px] text-danger">*</span>
            </span>
            <MaxLen n={noteMax} />
          </span>
          <Input
            aria-label={`${label} 조건`}
            aria-required
            aria-invalid={!!noteError}
            className="h-[40px] w-full rounded-[17px]"
            value={note}
            maxLength={noteMax}
            placeholder={notePlaceholder}
            onChange={(e) => onNote(e.target.value)}
          />
          {noteError && (
            <span role="alert" className="text-[12px] font-semibold text-error">
              {noteError}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 세부 구성 체크 하나 — 마우스를 올리면 오른쪽에 예시 사진 자리를 띄운다(사진은 아직 없어 자리만).
 * 터치는 올림이 없어 띄우지 않는다. 체크 상자를 Tooltip.Trigger(role=button)로 감싸지 않으려고 triggerRef 로 붙인다.
 */
function KindCheck({ label, selected, onChange }: { label: string; selected: boolean; onChange: (v: boolean) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [hover, setHover] = useState(false);
  return (
    <span
      ref={ref}
      className="inline-flex"
      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <Checkbox isSelected={selected} onChange={onChange} className={cn(HEROUI_CHECKBOX_SCOPE, "group flex")}>
        <Checkbox.Content className="h-[32px] cursor-pointer items-center gap-[6px] rounded-[12px] border border-gray-200 bg-surface px-[10px] transition-colors hover:border-gray-300 group-data-[selected=true]:border-primary-300 group-data-[selected=true]:bg-primary-50 dark:group-data-[selected=true]:bg-primary-500/15">
          <Checkbox.Control className="size-[16px] border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <Label elementType="span" className="cursor-pointer text-[12px] font-semibold text-gray-500 group-data-[selected=true]:text-primary-700 dark:group-data-[selected=true]:text-primary-200">
            {label}
          </Label>
        </Checkbox.Content>
      </Checkbox>
      <Tooltip isOpen={hover} onOpenChange={(o) => !o && setHover(false)} delay={0} closeDelay={0}>
        {/* 옆 체크를 가리므로 누름은 통과시킨다(마우스를 옮기면 바로 닫힌다). */}
        {/* showArrow 는 간격만 띄우고 화살표 모양은 Tooltip.Arrow 가 그린다. 흰 카드 위라 그림자를 filter 로 — 몸통 · 화살표가 한 윤곽으로 보인다. */}
        <Tooltip.Content
          triggerRef={ref}
          placement="right"
          showArrow
          className="pointer-events-none p-[8px] shadow-none [filter:drop-shadow(0_0_1px_rgb(0_0_0/0.22))_drop-shadow(0_6px_14px_rgb(0_0_0/0.1))]"
        >
          <Tooltip.Arrow />
          <span className="flex w-[168px] flex-col gap-[6px]">
            <span className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-[4px] rounded-[10px] border border-dashed border-gray-300 bg-gray-50 text-gray-400">
              <ImageIcon aria-hidden className="size-[22px]" />
              <span className="text-[11px] font-medium">예시 사진 준비 중</span>
            </span>
            <span className="px-[2px] text-[12px] font-semibold text-gray-700">{label} 예시</span>
          </span>
        </Tooltip.Content>
      </Tooltip>
    </span>
  );
}

/** 기본안마다 아이콘 · 옅은 색 — 고르기 타일에서 한눈에 갈리게. */
const ITEM_ICON: Record<BaseItem, { src: string; tone: string }> = {
  promo: { src: "/icons/megaphone.svg", tone: "bg-rose-50 text-rose-500 dark:bg-rose-400/15 dark:text-rose-300" },
  consumable: { src: "/icons/stroke-sticker.svg", tone: "bg-sky-50 text-sky-500 dark:bg-sky-400/15 dark:text-sky-300" },
  goods: { src: "/icons/gift.svg", tone: "bg-amber-50 text-amber-500 dark:bg-amber-400/15 dark:text-amber-300" },
  display: { src: "/icons/box.svg", tone: "bg-emerald-50 text-emerald-500 dark:bg-emerald-400/15 dark:text-emerald-300" },
  menu: { src: "/icons/stroke-coffee.svg", tone: "bg-orange-50 text-orange-500 dark:bg-orange-400/15 dark:text-orange-300" },
  space: { src: "/icons/stroke-store.svg", tone: "bg-violet-50 text-violet-500 dark:bg-violet-400/15 dark:text-violet-300" },
};

/** 기본안 고르기 칸 하나 — 아이콘 · 이름 · 예시(휴대폰은 칸이 좁아 아이콘을 이름 위로). 고르면 옅은 보라 바탕 + 보라 테두리 · 체크(테두리는 ring — 새 UI 카드 유리 규칙이 border 를 지우지 않게). */
function ItemTile({ item, on, onChange }: { item: BaseItem; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Checkbox isSelected={on} onChange={onChange} className={cn(HEROUI_CHECKBOX_SCOPE, "group flex")}>
      <Checkbox.Content className="relative flex h-full w-full cursor-pointer items-start gap-[10px] rounded-[16px] max-sm:flex-col max-sm:gap-[8px] bg-surface px-[12px] py-[12px] ring-1 ring-gray-200 transition-[box-shadow,background-color] ring-inset hover:ring-gray-300 group-data-[selected=true]:bg-primary-50 group-data-[selected=true]:ring-[1.5px] group-data-[selected=true]:ring-primary-400 dark:group-data-[selected=true]:bg-primary-500/15">
        <span aria-hidden className={cn("flex size-[34px] shrink-0 items-center justify-center rounded-[11px]", ITEM_ICON[item].tone)}>
          <MaskIcon src={ITEM_ICON[item].src} className="size-[18px]" />
        </span>
        <span className="flex min-w-0 flex-col gap-[1px] sm:pr-[22px]">
          <Label className="cursor-pointer text-[14px] font-bold break-keep text-gray-900">{ITEM_LABEL[item]}</Label>
          <span className="text-[12px] break-keep text-gray-500">{ITEM_HINT[item]}</span>
        </span>
        <Checkbox.Control className="absolute top-[12px] right-[12px] size-[18px] rounded-full border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

/** 준비 상태 짧은 이름 · 색 점 — 고른 기본안 줄의 탭. */
const PREP_SHORT: Record<PrepKey, string> = { ready: "준비 완료", made: "직접 제작", admix: "admix 제작" };
const PREP_DOT: Record<PrepKey, string> = { ready: "bg-emerald-500", made: "bg-amber-400", admix: "bg-primary-500" };

/**
 * 준비 상태 — HeroUI Tabs 기본 모양(회색 판 · 고른 칸 흰 바탕 + 그림자)을 라디오로. 칸은 글자 너비만큼 붙여 둔다.
 * Tabs 는 늘 하나를 고르게 만들어서(빈 값 불가) 라디오로 그린다 — 광고주는 비워 보낼 수 있다.
 */
function PrepSegment({ label, value, onChange }: { label: string; value: PrepKey | null; onChange: (k: PrepKey) => void }) {
  return (
    <RadioGroup
      aria-label={`${label} 준비 상태`}
      orientation="horizontal"
      value={value}
      onChange={(v) => onChange(v as PrepKey)}
      className="inline-flex flex-nowrap gap-0 rounded-[17px] bg-default p-[4px]"
    >
      {PREP_KEYS.map((k) => (
        <Radio key={k} value={k} className="group mt-0">
          <Radio.Content className="flex h-[32px] cursor-pointer items-center gap-[6px] rounded-[13px] px-[12px] transition-[background-color,box-shadow] group-data-[selected=true]:bg-segment group-data-[selected=true]:shadow-surface">
            <Radio.Control className="hidden">
              <Radio.Indicator />
            </Radio.Control>
            <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", PREP_DOT[k])} />
            <Label className="cursor-pointer text-[13px] font-medium whitespace-nowrap text-muted group-data-[hovered=true]:text-gray-700 group-data-[selected=true]:font-semibold group-data-[selected=true]:text-segment-foreground">
              {PREP_SHORT[k]}
            </Label>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}

/**
 * 고른 기본안 한 줄 — 이름 · 준비 상태 / 세부 구성 체크 · 직접 입력 / 세부 설명. 세 줄에 그 기본안 내용이 다 보인다.
 * 입력 칸은 이름 없이 placeholder 로(줄이 짧아지게) — aria-label 은 붙인다.
 */
function ItemRow({
  label,
  kinds,
  detail,
  onDetail,
  customPlaceholder,
  detailPlaceholder,
  prep,
  onPrep,
  prepError,
  noteError,
  extra,
}: {
  label: string;
  kinds: string[];
  detail: ItemDetail;
  onDetail: (patch: Partial<ItemDetail>) => void;
  customPlaceholder: string;
  detailPlaceholder: string;
  prep: PrepKey | null;
  onPrep: (k: PrepKey) => void;
  prepError?: string;
  noteError?: string;
  /** 줄 맨 아래 덧붙임 — 관리자가 쓸 때 admix 제작 가능 확인. */
  extra?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-[8px] px-[14px] py-[12px] not-first:border-t not-first:border-gray-100">
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[6px]">
        <span className="text-[14px] font-bold text-gray-900">{label}</span>
        <PrepSegment label={label} value={prep} onChange={onPrep} />
      </div>
      {prepError && (
        <span role="alert" className="text-[12px] font-semibold text-error">
          {prepError}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-[6px]">
        <div role="group" aria-label={`${label} 세부 구성`} className="flex flex-wrap gap-[6px]">
          {kinds.map((k) => (
            <KindCheck
              key={k}
              label={k}
              selected={detail.kinds.includes(k)}
              onChange={(v) => onDetail({ kinds: kinds.filter((x) => (x === k ? v : detail.kinds.includes(x))) })}
            />
          ))}
        </div>
        {/* 곡률은 옆 세부 구성 칩과 같게 — 입력칸 공통 17px 규칙(globals.css)이 층 밖이라 style 로 덮는다. */}
        <Input
          aria-label={`${label} 세부 구성 직접 입력`}
          style={{ borderRadius: 12 }}
          className="h-[32px] min-w-[180px] flex-1 text-[13px]"
          value={detail.custom}
          maxLength={MAX_LEN.custom}
          placeholder={customPlaceholder}
          onChange={(e) => onDetail({ custom: e.target.value })}
        />
      </div>
      <Input
        aria-label={`${label} 세부 설명`}
        aria-invalid={!!noteError}
        className="h-[36px] w-full text-[13px]"
        value={detail.detail}
        maxLength={MAX_LEN.note}
        placeholder={detailPlaceholder}
        onChange={(e) => onDetail({ detail: e.target.value })}
      />
      {noteError && (
        <span role="alert" className="text-[12px] font-semibold text-error">
          {noteError}
        </span>
      )}
      {extra}
    </li>
  );
}

/**
 * "관심 매장 고르기" — 보라색(secondary) 말고(11-12 사용자) 흰 바탕 회색 테두리 + 관심 매장 메뉴와 같은 하트.
 * 하트는 연한 빨강(11-16 사용자 "아이콘에 연한 빨강으로 해서 색깔을 넣어줘").
 */
function PickFavoritesButton({
  onPress,
  className,
  label = "관심 매장 고르기",
}: {
  onPress: () => void;
  className?: string;
  label?: string;
}) {
  return (
    <Button
      size="sm"
      variant="outline"
      onPress={onPress}
      className={cn("shrink-0 gap-[6px] border-gray-200 bg-white font-semibold text-gray-800 dark:bg-surface", className)}
    >
      <MaskIcon src="/icons/heart.svg" className="size-[14px] text-red-400" />
      {label}
    </Button>
  );
}

export const INPUT = "h-[44px] rounded-[19px]";

/**
 * 기본안 안쪽 선택(준비 상태 · 제작 대행)은 바깥 보라와 구분되게 진한 회색으로(11-11).
 * HeroUI accent(--accent)와 프로젝트 accent(--app-accent, Radio 가 씀)를 이 안에서만 바꾼다. 회색은 다크에서 뒤집힌다.
 */
const NEUTRAL_ACCENT =
  "[--accent:var(--color-gray-800)] [--accent-hover:var(--color-gray-700)] [--accent-foreground:var(--color-gray-50)] [--app-accent:var(--color-gray-800)] [--app-accent-foreground:var(--color-gray-50)]";

/** 의뢰 중인 브랜드가 내 브랜드에 없을 때(지운 브랜드 · 예시 의뢰) 고르기 목록에 그대로 두는 자리. */
const CURRENT_BRAND = "__current";

/**
 * 브랜드 고르기 — 내 브랜드(068) 중 하나. 고르면 이름 · 사진이 의뢰에 붙는다(11-09 사용자: 브랜드 여러 개).
 * 등록한 브랜드가 없으면 내 브랜드로 안내한다.
 */
function BrandPicker({
  brands,
  name,
  image,
  invalid,
  onPick,
}: {
  brands: AdvertiserBrand[];
  name: string;
  image: string | null | undefined;
  invalid: boolean;
  onPick: (brand: { name: string; imageUrl: string | null }) => void;
}) {
  const current = name.trim();
  const match = brands.find((b) => b.name === current);
  const options: AdvertiserBrand[] =
    current && !match
      ? [...brands, { id: CURRENT_BRAND, name: current, imageUrl: image ?? null, createdAt: null }]
      : brands;

  if (!options.length)
    return (
      <p className="flex min-h-[44px] flex-wrap items-center gap-x-[6px] rounded-[19px] bg-gray-50 px-[14px] py-[10px] text-[13px] break-keep text-gray-500">
        등록한 브랜드가 없어요.
        <Link href={ADV_BRANDS_NEW_HREF} className="text-[13px] font-semibold">
          내 브랜드에서 등록하기
        </Link>
      </p>
    );

  return (
    <Select
      aria-label="브랜드"
      placeholder="브랜드를 골라 주세요"
      isInvalid={invalid}
      selectedKey={match?.id ?? (current ? CURRENT_BRAND : null)}
      onSelectionChange={(key) => {
        const picked = options.find((b) => b.id === key);
        if (picked) onPick({ name: picked.name, imageUrl: picked.imageUrl });
      }}
    >
      <Select.Trigger className={cn(INPUT, "px-[12px]")}>
        {/* 값 칸이 block 이라 사진(24px) · 이름이 위로 2px 붙는다 — flex 로 세로 가운데(11-11). */}
        <Select.Value className="flex items-center">
          {({ isPlaceholder }) =>
            isPlaceholder ? (
              <span className="text-gray-400">브랜드를 골라 주세요</span>
            ) : (
              <span className="flex min-w-0 items-center gap-[8px]">
                <BrandAvatar
                  src={image}
                  name={current}
                  className="size-[24px] rounded-[8px] border border-gray-200 bg-surface text-[13px]"
                />
                <span className="truncate">{current}</span>
              </span>
            )
          }
        </Select.Value>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((b) => (
            <ListBox.Item key={b.id} id={b.id} textValue={b.name}>
              <BrandAvatar
                src={b.imageUrl}
                name={b.name}
                className="size-[24px] rounded-[8px] border border-gray-200 bg-surface text-[13px]"
              />
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
/** 오른쪽 요약 칸이 붙는 위치 — 스크롤하면 위에 붙는 기간 줄(높이 약 51px) 아래, 화면 아래 여백. */
const ASIDE_TOP = 68;
const ASIDE_BOTTOM = 16;
/** 진행 기간 최소 일수(11-11 사용자) — 이보다 짧은 기간은 고를 수 없다. */
const MIN_PERIOD_DAYS = 3;

const num = (v: string, min = 0) => Math.max(min, Math.round(Number(v.replace(/[^\d]/g, "")) || 0));

/** 매장 목록 · 관심 매장 — 광고주는 매장 찾기 · 관심 매장 API, 어드민은 어드민 매장 목록(관심 매장 대신 모든 공개 매장). */
export interface RequestFormSources {
  stores: Parameters<typeof refOfStore>[0][];
  storesLoading: boolean;
  /** "관심 매장 고르기"에 보일 매장(StoreRef.id). */
  favoriteIds: Set<string>;
  favoritesLoading: boolean;
  refetchFavorites: () => void;
  /** 계정 담당자(068) — "계정 담당자와 같아요". */
  me: MeResponse | undefined;
}

/** "브랜드/계정 담당자와 같아요"로 채울 값. */
export type ContactSource = { kind: "brand" | "account"; c: ContactFields } | null;

/** 어드민이 보내는 의뢰서 칸 — 브랜드 · 남길 말 · 첨부 유지는 어드민 화면이 정한다. */
export type AdminRequestFields = Omit<CollabRequestPayload, "brand_id" | "memo" | "keep_plan_file">;

/**
 * 어드민 의뢰서 작성(103, 2026-11-27 사용자: "광고주의 새 콜라보 의뢰 화면과 동일한 UI로") — 이 화면을 그대로 쓰고 아래만 바꾼다.
 * 브랜드 칸 자리에 광고주 고르기(advertiser), 담당자 · 브랜드는 모두 선택(같은 날 "다 필수 입력 말고, 선택 입력으로"),
 * "admix에 남길 말"은 없고, 관심 매장 대신 모든 공개 매장에서 고르고, 확인 창은 짧게, 보내기는 onSend.
 */
export interface AdminRequestMode {
  /** 브랜드 칸 자리 — 광고주 구분 · 광고주 회원(또는 회사 이름) · 브랜드. 값은 어드민 화면이 들고 있다. */
  advertiser: ReactNode;
  /** 광고주 칸에 적은 게 있으면 true — 나가기 전에 묻는다. */
  dirty: boolean;
  /**
   * 올리기 전 광고주 칸 검사 — 걸린 칸(광고주 · 브랜드)과 안내. 광고주 · 브랜드는 필수(11-27 사용자 "다시 필수 입력으로").
   * 부르면 어드민 화면이 칸 아래 안내를 띄운다. 토스트는 이 폼이 다른 칸과 함께 낸다.
   */
  validate: () => Partial<Record<"advertiser" | "brand", string>>;
  /** "브랜드 담당자와 같아요"로 채울 값 — 고른 브랜드의 담당자. 없으면 체크를 막는다. 바뀌면 켜 둔 체크대로 다시 채운다. */
  contactSource: ContactSource;
  /** "브랜드 담당자와 같아요" 줄 — 가입 안 한 광고주는 등록한 브랜드가 없어 숨긴다. */
  sameContact: boolean;
  /**
   * 올리기 전 확인 — 어드민 확인 창(useAdminConfirm)을 어드민 화면이 띄우고 true 면 올린다. 적은 캠페인명을 받아
   * 광고주 · 브랜드와 함께 보여 준다(11-27 사용자: 콜라보 화면 확인 창은 "UI가 좀 틀어진 거 같은데").
   */
  confirm: (title: string) => Promise<boolean>;
  /** 올리기 — 만든 의뢰 id 를 돌려준다(첨부는 같이 받아 올린다). */
  onSend: (fields: AdminRequestFields, planFile: File | null) => Promise<string>;
  backHref: string;
  doneHref: (id: string) => string;
}

/** 스크롤하는 곳 — 콜라보 화면은 main 이 스크롤하고, 어드민은 창(window)이 스크롤한다(null). */
function scrollerOf(el: Element | null): HTMLElement | null {
  const main = el?.closest("main");
  if (!(main instanceof HTMLElement)) return null;
  const y = getComputedStyle(main).overflowY;
  return y === "auto" || y === "scroll" ? main : null;
}

export function RequestForm({
  initial,
  editing,
  brands,
  sources,
  admin,
}: {
  initial: AdvCollab;
  editing: boolean;
  brands: AdvertiserBrand[];
  sources: RequestFormSources;
  admin?: AdminRequestMode;
}) {
  const router = useRouter();
  const [d, setD] = useState<AdvCollab>(() => toForm(initial));
  // 맨 위 달력 카드 펼침 — 접으면 제목 · 버튼 한 줄만(11-16 사용자 "접었다, 폈다").
  const [calOpen, setCalOpen] = useState(true);
  // 작성 중인 내용이 있으면 뒤로가기(화면 버튼 · 브라우저) · 다른 메뉴 · 새로고침 전에 묻는다(11-11 사용자).
  // 처음 값과 달라졌을 때만 — 손대지 않았거나 원래대로 되돌렸으면 묻지 않는다. 보낸 뒤엔 풀린다.
  const [base] = useState(() => JSON.stringify(toForm(initial)));
  const [sent, setSent] = useState(false);
  const dirty = !sent && (JSON.stringify(d) !== base || !!admin?.dirty);
  const { confirm: confirmLeave, confirmDialog: leaveDialog } = useModalConfirm();
  const { leave } = useUnsavedChangesGuard(
    dirty,
    () =>
      confirmLeave({
        title: editing ? "고치던 내용이 있어요" : "작성 중인 내용이 있어요",
        description: editing
          ? "지금 나가면 고친 내용이 사라져요.\n그래도 나갈까요?"
          : "지금 나가면 적은 내용이 사라져요.\n그래도 나갈까요?",
        cancelText: "계속 작성하기",
        confirmText: "나가기",
      }),
    { interceptLinks: true },
  );
  const planFileInput = useRef<HTMLInputElement>(null);
  // 고른 기획서 파일 — 화면엔 이름 · 크기만 두고, 보낼 때 서버에 올린다(081).
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  // admix 제작 가능 확인(12-01) — 관리자가 의뢰서를 직접 쓸 때만. 광고주 의뢰서엔 admix가 기획안에서 적는다.
  const [makeChecks, setMakeChecks] = useState<Partial<Record<BaseItem, MakeCheck>>>({});
  const set = <K extends keyof AdvCollab>(k: K, v: AdvCollab[K], err?: ErrorKey) => {
    setD((x) => ({ ...x, [k]: v }));
    if (err) setErrors((e) => ({ ...e, [err]: undefined }));
  };
  // 일정 추천(맨 위 달력 카드) — 추천을 고르면 그 일정으로 기간 · 모집 코스를 채운다. 달력에서 고르거나 코스를 바꾸면 직접 선택.
  const [mode, setMode] = useState<ScheduleMode>("direct");
  // 진행 일수 — 기간을 골랐으면 그 일수를 보이고, 고치면 끝날을 옮긴다. 기간이 없을 땐 추천에 쓸 값(처음 14일).
  const [days, setDays] = useState(DEFAULT_PERIOD_DAYS);
  const [daysText, setDaysText] = useState<string | null>(null);
  // 기본안 세부 구성 · 직접 입력 · 세부 설명 — 칸 값은 여기, 서버로 보낼 글은 d.itemNotes(noteOf)에 같이 적는다.
  const [details, setDetails] = useState<Partial<Record<BaseItem, ItemDetail>>>({});
  const detailFor = (i: BaseItem) => details[i] ?? detailOf(i, d.itemNotes[i] ?? "");
  const setDetail = (i: BaseItem, patch: Partial<ItemDetail>) => {
    const next = { ...detailFor(i), ...patch };
    setDetails((m) => ({ ...m, [i]: next }));
    setD((x) => ({ ...x, itemNotes: { ...x.itemNotes, [i]: noteOf(next) } }));
    setErrors((e) => ({ ...e, [`note-${i}`]: undefined }));
  };

  const real = sources.stores.map(refOfStore);
  const avg = averageFee(real);
  // 목표 매장 수를 비웠으면 계산은 기본값(10곳, 지정 매장이 더 많으면 그 수)으로 — 보낼 때도 이 값으로 채운다.
  const target = d.targetStores || Math.max(DEFAULT_TARGET, d.preferred.length);
  const dd: AdvCollab = { ...d, targetStores: target };
  const est = estimateOf(d.preferred, target, avg);
  // 진행 기간을 아직 안 골랐으면 계산만 기본 기간(45일 뒤부터 14일)으로 하고, 예상 일정 · 경고는 보이지 않는다.
  const hasPeriod = !!(d.startDate && d.endDate);
  const plan = requestPlanPreviewOf(hasPeriod ? dd : { ...dd, startDate: addDays(PREVIEW_TODAY, 45), endDate: addDays(PREVIEW_TODAY, 58) });
  const { s } = plan;
  const tooSoon = hasPeriod && plan.tooSoon;
  // 제작이 있는데 준비 기간이 짧을 때 — 예상 일정과 보내기 전 확인 창에 같은 글로.
  // 11-11 사용자 "간결하게" — 위 "시작일이 너무 가까워요 — …"와 같은 꼴로 줄였다.
  // "광고주님 책임"은 너무 딱딱해서(11-11 사용자) 뺐다가, "조정이 어려울 수 있어요"는 너무 친절해서(11-12 사용자
  // "우린 권했고 그래도 한다고 했으면 책임은 너희 거라는 게 전달돼야 해") — 광고주를 가리키지 않고 admix가 책임지지 않는다고 말한다.
  // 글은 TightNote 하나로(11-12 사용자 "조금 줄여 줘 · 권하는 부분만 굵게") — 여기엔 권하는 날짜만 둔다.
  const tightStart = hasPeriod && plan.tight ? mdw(plan.makeReady) : null;
  // admix 제작 대행인데 준비 영업일이 14일 이하 — 같은 안내 끝에 "의뢰를 보고 함께 협의해요"(11-16 사용자).
  const admixTalk = !!tightStart && plan.admixTalk;
  const [pickerOpen, setPickerOpen] = useState(false);
  const openPicker = () => {
    sources.refetchFavorites();
    setPickerOpen(true);
  };

  // 콜라보 담당자 — 같아요를 켜면 채우고, 모든 칸은 고칠 수 있다. 채워 준 칸을 고치면 같아요가 풀린다(11-11 사용자).
  const me = sources.me;
  const contact = d.contact ?? { same: false, name: "", phone: "", role: "" };
  const contactSource = admin
    ? admin.contactSource
    : contactSourceOf(
        brands.find((b) => b.name === d.brand),
        me,
      );
  // 어드민 — 고른 회원 · 브랜드가 바뀌면 "같아요"를 켜 둔 채로 새 브랜드 담당자로 다시 채운다(담당자 정보가 없으면 체크와 칸을 비운다).
  const adminSourceKey = admin ? JSON.stringify(admin.contactSource) : "";
  const lastSourceKey = useRef(adminSourceKey);
  useEffect(() => {
    if (!admin || lastSourceKey.current === adminSourceKey) return;
    lastSourceKey.current = adminSourceKey;
    const src = admin.contactSource;
    setD((x) =>
      x.contact?.same
        ? {
            ...x,
            contact: src
              ? fillContact({ ...x.contact, name: "", phone: "", role: "" }, src.c)
              : { same: false, name: "", phone: "", role: "" },
          }
        : x,
    );
  }, [admin, adminSourceKey]);
  const setContact = (k: (typeof CONTACT_KEYS)[number], v: string, err: ErrorKey) => {
    // 담당자 정보에서 채워 준 칸을 고치면 더는 "같아요"가 아니다. 원래 비어 있어 직접 적는 칸은 그대로 둔다.
    const breaks = contact.same && !!contactSource?.c[k] && v !== contactSource.c[k];
    setD((x) => ({ ...x, contact: { ...(x.contact ?? contact), [k]: v, ...(breaks ? { same: false } : {}) } }));
    setErrors((e) => ({ ...e, [err]: undefined }));
  };
  const toggleSameContact = (on: boolean) => {
    if (on && contactSource) {
      setD((x) => ({ ...x, contact: fillContact(x.contact ?? contact, contactSource.c) }));
      setErrors((e) => ({ ...e, contactName: undefined, contactPhone: undefined, contactRole: undefined }));
    }
    // 체크를 직접 풀면 칸도 모두 비운다(11-11 사용자). 칸을 고쳐 체크가 풀리는 건 setContact — 그땐 적은 값을 그대로 둔다.
    else setD((x) => ({ ...x, contact: { same: false, name: "", phone: "", role: "" } }));
  };
  // 짧은 코스가 남아 있으면 그것도 권한다(이미 7일이면 늦추라고만).
  const laterHint = d.course === "standard" ? "늦추거나 7일 모집 코스를 골라 주세요" : "늦춰 주세요";
  // 진행 기간 일수 — 날짜가 없거나 거꾸로면 0(날짜 칸 옆에 "-").
  const len = d.startDate && d.endDate && d.endDate >= d.startDate ? periodDays(d.startDate, d.endDate) : 0;

  // 고를 수 있는 첫날 — 7일 코스 · 지금 목표 매장 수의 설치 일수로(목표를 늘리면 하루씩 늦어질 수 있다).
  const earliestStart = earliestRequestStart(PREVIEW_TODAY, target);
  // 14일 코스로는 준비 기간이 모자라는 시작일이면 7일 코스만(11-16 사용자 "최소로 했을 땐 모집 코스를 7일만 선택할 수 있게").
  const standardOk = !hasPeriod || courseFits(dd, "standard");
  /** 추천을 고르면 그 일정으로 — admix 제작 포함이면 고른 기본안을 모두 admix 제작으로. */
  const pickMode = (m: ScheduleMode) => {
    setMode(m);
    // 추천을 골랐다가 직접 선택으로 오면 추천 기간 · 코스를 지운다 — 달력에서 새로 고른다(기본안 준비 상태 · 진행 일수는 그대로).
    if (m === "direct") {
      setD((x) => ({ ...x, startDate: "", endDate: "", course: "standard" }));
      setErrors((e) => ({ ...e, start: undefined, end: undefined }));
      return;
    }
    const n = len || days;
    setD((x) => {
      const y = withPresetDates(x, m, n);
      return m === "make" ? withPrep(y, y.items, { ...y.itemPrep, ...admixPrepOf(y.items) }) : y;
    });
    setDays(n);
    setDaysText(null);
    setErrors((e) => ({ ...e, start: undefined, end: undefined, ...(m === "make" ? prepErrorsCleared(d.items) : {}) }));
  };
  /** 진행 일수를 고치면 시작일은 두고 끝날만 옮긴다. */
  const applyDays = (n: number) => {
    setDays(n);
    if (!d.startDate) return;
    setD((x) => (x.startDate ? { ...x, endDate: addDays(x.startDate, n - 1) } : x));
    setErrors((e) => ({ ...e, start: undefined, end: undefined }));
  };
  const changeDays = (raw: string) => {
    const t = raw.replace(/\D/g, "").slice(0, 2);
    setDaysText(t);
    const n = Number(t);
    if (n >= MIN_PERIOD_DAYS && n <= MAX_PERIOD_DAYS) applyDays(n);
  };
  // 최소보다 적거나 비우고 나가면 범위 안으로 돌려 놓는다.
  const blurDays = () => {
    if (daysText == null) return;
    const n = Math.min(MAX_PERIOD_DAYS, Math.max(MIN_PERIOD_DAYS, Number(daysText) || len || days));
    setDaysText(null);
    applyDays(n);
  };
  // 맨 위 달력 — 제자리 카드와 스크롤했을 때 위에 붙는 줄(펼치면)이 같은 값을 쓴다.
  const calendar = (
    <ScheduleCalendar
      s={hasPeriod ? s : null}
      requestDate={PREVIEW_TODAY}
      prepLabel={plan.make ? "제작 · 준비" : "준비"}
      months={3}
      select={{
        start: d.startDate,
        end: d.endDate,
        // 오늘 보내도 admix 검토 · 모집 · 확정 · 준비 · 설치를 최소로 마친 다음 날부터(11-16 사용자) — 그 전 날은 툴팁으로 이유.
        min: earliestStart,
        minReason: "admix 검토 · 매장 모집 · 확정 · 준비 · 설치 기간이 필요해요.",
        minDays: MIN_PERIOD_DAYS,
        // 기간을 고르면 모집 코스를 맞춘다 — 14일로 모자라면 7일, 여유가 있으면 다시 기본값 14일(11-16 사용자).
        // 달력에서 고르면 직접 선택 — 진행 일수도 고른 기간으로.
        onChange: (startDate, endDate) => {
          setD((x) => {
            const next = { ...x, startDate, endDate };
            const fit = { ...next, targetStores: next.targetStores || Math.max(DEFAULT_TARGET, next.preferred.length) };
            return { ...next, course: courseFits(fit, "standard") ? "standard" : "rush" };
          });
          setMode("direct");
          setDays(periodDays(startDate, endDate));
          setDaysText(null);
          setErrors((x) => ({ ...x, start: undefined, end: undefined }));
        },
      }}
    />
  );
  // 달력 카드가 스크롤로 위로 다 지나갔는지(11-16 사용자 "스크롤 내렸을 때 달력이 어색하게 떠 있는 느낌") — 그동안만 위에 얇은 줄.
  // 다시 보이면 줄과 줄의 펼친 달력을 닫는다.
  const calCardRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  useEffect(() => {
    const el = calCardRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        const out = !e.isIntersecting && e.boundingClientRect.bottom <= (e.rootBounds?.top ?? 0) + 1;
        setPinned(out);
        if (!out) setBarOpen(false);
      },
      { root: scrollerOf(el), threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // 오른쪽 요약 칸 따라오기(11-16 사용자) — 화면에 다 들어가면 ASIDE_TOP에 그대로 붙고,
  // 화면보다 길면 스크롤한 만큼 top을 옮겨(ASIDE_TOP ~ 끝이 화면 아래에 닿는 값) 내릴 땐 끝까지, 올릴 땐 처음까지 보이게.
  // 스크롤마다 리렌더하지 않게 style.top만 바꾼다.
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    // 콜라보 화면은 main 이, 어드민은 창이 스크롤한다.
    const main = scrollerOf(el);
    const scrollY = () => (main ? main.scrollTop : window.scrollY);
    const viewH = () => (main ? main.clientHeight : window.innerHeight);
    const target: HTMLElement | Window = main ?? window;
    let top = ASIDE_TOP;
    let last = scrollY();
    const place = () => {
      const h = el.offsetHeight;
      const min = Math.min(ASIDE_TOP, viewH() - ASIDE_BOTTOM - h);
      const y = scrollY();
      top = Math.min(ASIDE_TOP, Math.max(min, top - (y - last)));
      last = y;
      el.style.top = `${top}px`;
    };
    place();
    target.addEventListener("scroll", place, { passive: true });
    if (!main) window.addEventListener("resize", place);
    const ro = new ResizeObserver(place);
    ro.observe(el);
    if (main) ro.observe(main);
    return () => {
      target.removeEventListener("scroll", place);
      if (!main) window.removeEventListener("resize", place);
      ro.disconnect();
    };
  }, []);
  // 줄의 달력을 펼친 동안 바깥을 누르거나 Esc면 닫는다(아래 칸 위로 겹쳐 있으니).
  useEffect(() => {
    if (!barOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setBarOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBarOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [barOpen]);

  const validate = () => {
    // 어드민은 광고주 · 브랜드를 어드민 화면이 검사하고(필수), 담당자는 비워도 된다(11-27 사용자) — 적은 전화번호는 형식만 본다.
    const e: Partial<Record<ErrorKey, string>> = admin ? { ...admin.validate() } : {};
    if (!admin && !d.brand.trim()) e.brand = "브랜드를 골라 주세요.";
    // 광고주는 필수 칸을 비워 보내도 된다 — 비운 칸은 추천 값으로 채워 보내고 admix가 기획안에서 정한다(fillBlanks).
    // 여기선 적은 값의 형식 · 범위만 본다. 관리자가 쓰는 의뢰서는 예전처럼 다 채운다.
    if (admin && !d.title.trim()) e.title = "캠페인명을 적어 주세요.";
    if (contact.phone && !isValidPhone(contact.phone)) e.contactPhone = "전화번호를 9~11자리 숫자로 적어 주세요.";
    if (admin) {
      if (!d.items.length) e.items = "콜라보 기본안을 하나 이상 골라 주세요.";
      for (const i of d.items) {
        if (!d.itemPrep?.[i]) e[`prep-${i}`] = `${ITEM_LABEL[i]} 준비 상태를 골라 주세요.`;
        if (d.itemPrep?.[i]?.byAdmix && makeChecks[i]?.status === "hard" && !makeChecks[i]?.note?.trim())
          e[`make-${i}`] = "제작이 어려운 이유를 적어 주세요.";
      }
      if (!hasPeriod) e.start = "진행 기간을 골라 주세요.";
      if (!d.targetStores) e.stores = "목표 매장 수를 적어 주세요.";
    }
    if (hasPeriod) {
      if (d.startDate <= PREVIEW_TODAY) e.start = "시작일은 오늘 뒤로 골라 주세요.";
      else if (tooSoon) e.start = `모집 · 준비 기간이 부족해요. ${mdw(plan.earliest)} 이후로 ${laterHint}.`;
      if (d.endDate < d.startDate) e.end = "종료일은 시작일과 같거나 뒤여야 해요.";
      else if (periodDays(d.startDate, d.endDate) < MIN_PERIOD_DAYS) e.end = `진행 기간은 최소 ${MIN_PERIOD_DAYS}일이에요.`;
    }
    if (d.minStores && d.targetStores && d.minStores > d.targetStores) e.minStores = "최소 매장 수는 목표와 같거나 적어야 해요.";
    else if (d.preferred.length > target) e.stores = `지정 희망 매장(${d.preferred.length}곳)보다 목표가 적어요.`;
    setErrors(e);
    // 진행 기간이 걸렸는데 달력을 접어 두었으면 펼친다. 스크롤해 위 줄만 보이는 중이면 줄의 달력도 펼친다.
    if (e.start ?? e.end) {
      setCalOpen(true);
      if (pinned) setBarOpen(true);
    }
    return e;
  };

  /**
   * 비운 칸 채우기 — 캠페인명은 "브랜드 콜라보", 목표 매장 수는 기본값, 최소 매장 수는 1곳,
   * 진행 기간은 추천 일정(제작하는 기본안이 있으면 admix 제작 포함, 없으면 여유로운 시작)과 진행 일수로 채운다.
   * 어떤 칸을 비웠는지(left)도 함께 보내 어드민 의뢰서에 보인다. 관리자가 쓰는 의뢰서는 최소 매장 수만 채운다.
   */
  const fillBlanks = (): { next: AdvCollab; left: LeftKey[] } => {
    const left: LeftKey[] = [];
    let x: AdvCollab = { ...d };
    if (!x.title.trim()) {
      left.push("title");
      x.title = `${x.brand.trim()} 콜라보`.slice(0, MAX_LEN.title);
    }
    if (!contact.name.trim() || !contact.phone || !contact.role.trim()) left.push("contact");
    if (!x.items.length) left.push("items");
    else if (x.items.some((i) => !x.itemPrep?.[i])) left.push("prep");
    if (!x.targetStores) {
      left.push("stores");
      x.targetStores = target;
    }
    if (!x.minStores) {
      left.push("minStores");
      x.minStores = 1;
    }
    if (!hasPeriod) {
      left.push("period");
      x = withPresetDates(x, makeItems(x).length ? "make" : "relaxed", days);
    }
    return { next: x, left: admin ? [] : left };
  };

  // 보내기 전 확인 창(11-11 사용자) — 검사를 통과하면 열고, "확실해요" 체크 뒤 send.
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 확인 창에 보일 · 보낼 값 — 비운 칸을 채운 의뢰와 비운 칸 이름.
  const [filled, setFilled] = useState<{ next: AdvCollab; left: LeftKey[] } | null>(null);
  const [sending, setSending] = useState(false);
  const rememberSent = useRememberSentRequest();
  const submit = async () => {
    const e = validate();
    if (Object.keys(e).length) {
      say(invalidToastOf(e));
      return;
    }
    const f = fillBlanks();
    // 어드민 — 확인 창은 짧게(광고주의 "확실해요" 체크 · 비용 안내 대신), 어드민 확인 창으로.
    if (admin) {
      if (await admin.confirm(f.next.title.trim())) void send(f);
      return;
    }
    setFilled(f);
    setConfirmOpen(true);
  };
  /** 서버에 보낼 값(081) — 화면이 보여 준 예상 비용 · 일정도 참고로 함께. 일정 · 비용은 보내는 값(비운 칸을 채운 값)으로 다시 센다. */
  const payloadOf = (next: AdvCollab, brandId: string, left: LeftKey[]): CollabRequestPayload => {
    const pl = requestPlanPreviewOf(next);
    const ps = pl.s;
    const pe = estimateOf(next.preferred, next.targetStores, avg);
    return {
    brand_id: brandId,
    title: next.title,
    summary: next.summary || null,
    start_date: next.startDate,
    end_date: next.endDate,
    contact: { name: next.contact?.name ?? "", phone: next.contact?.phone ?? "", role: next.contact?.role ?? "" },
    items: next.items.map((i) => {
      // 준비 상태를 비웠으면 "" — admix가 기획안에서 정한다.
      const prep = prepKeyOf(next.itemPrep?.[i]) ?? "";
      const check = admin && prep === "admix" ? makeChecks[i] : undefined;
      return {
        key: i,
        prep,
        note: next.itemNotes[i]?.trim() ?? "",
        ...(check ? { makeCheck: { status: check.status, note: check.note?.trim() || null } } : {}),
      };
    }),
    extra_plan: next.extraPlan ?? null,
    course: next.course,
    min_stores: next.minStores,
    target_stores: next.targetStores,
    preferred_store_ids: next.preferred.map((p) => p.id),
    memo: next.memo?.trim() || null,
    estimate: { total: pe.total, preferred: pe.preferred, rest: pe.rest, avg: pe.avg, negotiable: pe.negotiable },
    schedule: {
      requestDate: PREVIEW_TODAY,
      reviewEnd: addDays(ps.noticeDate, -1),
      noticeDate: ps.noticeDate,
      recruitEnd: ps.recruitEnd,
      confirmDue: ps.confirmDue,
      installStart: ps.installStart,
      installDays: ps.installDays,
      startDate: ps.startDate,
      endDate: ps.endDate,
      removalDate: ps.removalDate,
      prepBusinessDays: Math.max(0, pl.prep),
      makeItems: pl.make,
      // 준비 기간이 빠듯한데 보냈다 = 확인 창에서 "권한 날짜보다 일찍 진행하는 데 동의"를 체크했다(체크해야 보낼 수 있음, 11-12 사용자).
      ...(tightStart && !left.includes("period") ? { earlyStartAgreed: true, recommendedStart: plan.makeReady } : {}),
      ...(left.length ? { leftToAdmix: left } : {}),
    },
    keep_plan_file: !!next.extraPlanFile,
    };
  };
  const send = async ({ next: x, left }: { next: AdvCollab; left: LeftKey[] }) => {
    const brandId = admin ? "" : brands.find((b) => b.name === x.brand.trim())?.id;
    if (brandId == null || (!admin && !brandId)) {
      say("브랜드를 다시 골라 주세요.");
      return;
    }
    const next: AdvCollab = {
      ...x,
      brand: x.brand.trim(),
      // 브랜드 전환(사이드바)으로 거를 때 쓴다 — 이름을 나중에 바꿔도 같은 브랜드로 묶이게.
      brandId,
      title: x.title.trim(),
      summary: x.summary.trim(),
      contact: { ...contact, name: contact.name.trim(), role: contact.role.trim() },
      extraPlan: x.extraPlan?.trim() || undefined,
      itemPrep: Object.fromEntries(x.items.map((i) => [i, x.itemPrep?.[i]]).filter(([, v]) => v)),
      itemNotes: Object.fromEntries(Object.entries(x.itemNotes).filter(([k, v]) => x.items.includes(k as BaseItem) && v?.trim())),
      estimateAvg: avg,
    };
    if (admin) {
      setSending(true);
      try {
        // 브랜드 · 남길 말 · 첨부 유지는 어드민 화면이 정한다 — 의뢰서 칸만 넘긴다.
        const full = payloadOf(next, "", left);
        const fields: AdminRequestFields = {
          title: full.title,
          summary: full.summary,
          start_date: full.start_date,
          end_date: full.end_date,
          contact: full.contact,
          items: full.items,
          extra_plan: full.extra_plan,
          course: full.course,
          min_stores: full.min_stores,
          target_stores: full.target_stores,
          preferred_store_ids: full.preferred_store_ids,
          estimate: full.estimate,
          schedule: full.schedule,
        };
        const id = await admin.onSend(fields, planFile);
        setSent(true);
        void leave(admin.doneHref(id), { force: true });
      } catch (err) {
        say(extractApiError(err) || "의뢰서를 올리지 못했어요. 잠시 뒤 다시 올려 주세요.");
      } finally {
        setSending(false);
      }
      return;
    }
    setSending(true);
    try {
      const payload = payloadOf(next, brandId, left);
      const saved = next.requestId
        ? await partnersApi.updateCollabRequest(next.requestId, payload)
        : await partnersApi.createCollabRequest(payload);
      // 보낸 뒤 첨부가 실패해도 다시 보내면 같은 의뢰를 고치도록 번호를 먼저 붙여 둔다.
      setD((x) => ({ ...x, requestId: saved.id, requestCode: saved.code }));
      // 내 콜라보 목록 캐시도 바로 고친다 — 오래된 목록으로 합치다 방금 보낸 의뢰가 빠지지 않게(11-12).
      rememberSent(saved);
      if (planFile) rememberSent(await partnersApi.uploadCollabRequestFile(saved.id, planFile));
      const done: AdvCollab = { ...next, requestId: saved.id, requestCode: saved.code };
      advActions.submit(done, editing);
      setConfirmOpen(false);
      say(editing ? "고친 의뢰를 다시 보냈어요. admix가 검토해요." : "의뢰를 보냈어요. admix가 검토하고 알려 드려요.");
      // 보냈으니 묻지 않고 상세로 — 쌓아 둔 확인용 기록 자리를 바꿔 이동한다.
      setSent(true);
      void leave(advCollabHref(done.id), { force: true });
    } catch (err) {
      say(extractApiError(err) || "의뢰를 보내지 못했어요. 잠시 뒤 다시 보내 주세요.");
    } finally {
      setSending(false);
    }
  };

  // admix 제작 포함 일정이면 새로 고른 기본안도 admix 제작으로.
  const toggleItem = (i: BaseItem, on: boolean) => {
    setD((x) =>
      withPrep(
        x,
        on ? ITEMS.filter((y) => y === i || x.items.includes(y)) : x.items.filter((y) => y !== i),
        on && mode === "make" ? { ...x.itemPrep, [i]: PREP_OF.admix } : x.itemPrep,
      ),
    );
    setErrors((e) => ({ ...e, items: undefined, start: undefined, ...(on ? {} : { [`note-${i}`]: undefined, [`prep-${i}`]: undefined }) }));
  };
  // admix 제작 포함 일정에서 다른 준비 상태로 바꾸면 더는 그 추천이 아니다(기간은 그대로).
  const setPrep = (i: BaseItem, next: ItemPrep) => {
    setD((x) => withPrep(x, x.items, { ...x.itemPrep, [i]: next }));
    if (mode === "make" && !next.byAdmix) setMode("direct");
    setErrors((e) => ({ ...e, [`prep-${i}`]: undefined, start: undefined }));
  };
  /** 전부 admix 제작 맡기기 — 고른 기본안을 모두 admix 제작으로. */
  const allToAdmix = () => {
    setD((x) => withPrep(x, x.items, { ...x.itemPrep, ...admixPrepOf(x.items) }));
    setErrors((e) => ({ ...e, start: undefined, ...prepErrorsCleared(d.items) }));
  };
  /** 업종별 추천 — 그 업종에 어울리는 기본안으로 바꿔 고른다(적어 둔 세부 내용은 남는다). */
  const applyIndustry = (items: BaseItem[]) => {
    setD((x) => {
      const picked = ITEMS.filter((i) => items.includes(i));
      return withPrep(x, picked, mode === "make" ? { ...x.itemPrep, ...admixPrepOf(picked) } : x.itemPrep);
    });
    setErrors((e) => ({ ...e, items: undefined, start: undefined }));
  };
  const industry =
    INDUSTRY_PRESETS.find((p) => p.items.length === d.items.length && p.items.every((i) => d.items.includes(i)))?.id ?? null;

  const pickPlanFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // 같은 파일을 다시 골라도 바뀌게
    if (!file) return;
    if (file.size > PLAN_FILE_MAX) {
      say("20MB 이하 파일만 올릴 수 있어요.");
      return;
    }
    set("extraPlanFile", { name: file.name, size: file.size });
    setPlanFile(file);
  };


  const sendButton = (
    <Button onPress={() => void submit()} isPending={sending} className="h-[48px] w-full rounded-[21px] text-[15px] font-bold">
      <MaskIcon src={SEND_ICON} className="size-[16px]" />
      {admin ? "의뢰서 올리기" : editing ? "고친 의뢰 다시 보내기" : "의뢰 보내기"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-[16px] pb-[24px]">
      <Button
        size="sm"
        variant="ghost"
        onPress={() => (admin ? void leave(admin.backHref) : router.back())}
        className="-ml-[8px] self-start font-semibold text-gray-500"
      >
        <ArrowLeft className="size-[16px]" />
        뒤로가기
      </Button>
      {/* 제목 아래 설명("콜라보 기본안과 기간을 적어 보내면 admix가 검토한 뒤 매장 모집을 시작해요.")은 뺐다(11-17 사용자 "없애줘"). */}
      <PageHead title={admin ? "의뢰서 작성" : editing ? "의뢰 고치기" : "새 콜라보 의뢰"} />
      {d.reviewNote && (
        <p className="rounded-[18px] bg-error-bg/70 px-[16px] py-[12px] text-[14px] break-keep text-error ring-1 ring-red-200 ring-inset dark:ring-red-900/60">
          <b>admix 보완 요청</b> · {d.reviewNote}
        </p>
      )}
      {/* 빈 칸으로 보내도 된다는 안내 — 맨 위에 잘 보이게. 회색은 묻히고 보라는 화면에 이미 많아서 옅은 하늘색 상자 · 한 단계 큰 글자. */}
      {!admin && (
        <p className="flex items-start gap-[10px] rounded-[16px] bg-sky-50 px-[16px] py-[13px] text-[15px] leading-[22px] break-keep text-sky-800 ring-1 ring-sky-100 ring-inset dark:bg-sky-400/10 dark:text-sky-200 dark:ring-sky-400/20">
          <MaskIcon src="/icons/info.svg" className="mt-[2px] size-[18px] shrink-0 text-sky-500 dark:text-sky-300" />
          <span>
            <b className="font-bold">필수 칸을 비워 보내도 괜찮아요.</b> admix가 알아서 채워 기획안으로 전달드려요.
          </span>
        </p>
      )}

      {/*
       * 진행 기간 · 예상 일정 — 맨 위에 크게 석 달(11-16 사용자 "캘린더를 위에 크게 3달치, 위에 고정").
       * 날짜 칸(DateRangePicker) 대신 이 달력에서 시작일 → 끝날을 눌러 고르고, 고르면 모집 · 검토 · 준비 · 설치 · 철수까지 칠해진다.
       * 처음엔 이 카드를 통째로 위에 붙였는데, 스크롤하면 큰 카드가 아래 칸 위에 어색하게 떠 있어서(11-16 사용자)
       * 카드는 제자리에 두고, 지나가면 위 가장자리에 붙는 얇은 줄(아래 pinned)로 바꿨다.
       * 오른쪽 위 "접기 · 펼치기"(11-16 사용자) — 접으면 제목 · 버튼 한 줄만 남아 아래 칸이 넓어진다(고른 기간 글은 11-16에 뺌). 달력은 그대로 두고
       * 높이만 줄여(고르던 시작일 · 넘겨 본 달이 남는다), 접힌 동안은 inert 로 날짜 단추에 포커스가 가지 않게.
       */}
      <div ref={calCardRef}>
        <PanelCard
          className={cn(
            "gap-0 p-[16px] sm:p-[20px]",
            !calOpen && "py-[12px] sm:py-[14px]",
            (errors.start ?? errors.end) && "border-error hover:border-error",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[2px]">
            <h2 className="flex items-center gap-[8px] text-[16px] font-bold text-gray-900">
              <MaskIcon src="/icons/calendar.svg" className="size-[16px] text-gray-500" />
              진행 기간 · 예상 일정
              <span className="-ml-[6px] text-danger">*</span>
            </h2>
            {/* 고른 기간 글("12.24 (목) ~ 12.27 (일) · 총 4일" · 고르기 전 "최소 3일")은 뺐다(11-16 사용자 "이거 빼줘") —
                오른쪽 준비 기간 카드의 "진행 기간" 줄에 같은 값이 있다. 접기 버튼은 ghost 말고 바탕이 늘 보이는 tertiary(11-16 사용자). */}
            <div className="ml-auto flex items-center gap-[8px]">
              <Button
                size="sm"
                variant="tertiary"
                aria-expanded={calOpen}
                aria-controls="request-schedule-calendar"
                onPress={() => setCalOpen((o) => !o)}
                className="h-[30px] min-w-0 gap-[2px] rounded-[11px] px-[10px] text-[13px] font-semibold text-gray-700"
              >
                {calOpen ? "접기" : "펼치기"}
                <ChevronDown aria-hidden className={cn("size-[15px] transition-transform", calOpen && "rotate-180")} />
              </Button>
            </div>
          </div>
          <div
            id="request-schedule-calendar"
            inert={!calOpen}
            className={cn(
              "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
              calOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
            )}
          >
            {/* 양옆 6px 여유 — 새 UI 칩 테두리(바깥 그림자)가 접기용 overflow-hidden 에 잘리지 않게. 안쪽 위치는 그대로. */}
            <div className="-mx-[6px] min-h-0 overflow-hidden px-[6px]">
              {/* 일정 추천 · 진행 일수 — 추천을 고르면 달력에 기간이 칠해지고, 진행 일수를 고치면 끝날이 옮겨진다. */}
              <div className="flex flex-wrap items-end gap-x-[16px] gap-y-[10px] pt-[12px]">
                {/* 작은 카드 네 칸(휴대폰 · 좁으면 2×2) — 이름 · 시작일(굵게) · 모집 코스. 고른 카드는 진한 회색 테두리 + 동그라미.
                    data-schedule-presets — 새 UI는 카드 테두리를 그림자로 그려서 고른 테두리만 ui-next.css 에서 다시 그린다. */}
                <div className="flex min-w-0 flex-col gap-[6px] max-sm:w-full sm:flex-1">
                  <span className="text-[13px] font-semibold text-gray-700">일정 추천</span>
                  <RadioGroup
                    aria-label="일정 추천"
                    data-schedule-presets
                    orientation="horizontal"
                    value={mode}
                    onChange={(v) => pickMode(v as ScheduleMode)}
                    className={cn(NEUTRAL_ACCENT, "grid grid-cols-2 gap-[6px] md:grid-cols-4")}
                  >
                    {SCHEDULE_MODES.map((m) => {
                      const p = m === "direct" ? null : SCHEDULE_PRESET[m];
                      return (
                        <Radio key={m} value={m} className="group mt-0 w-full">
                          <Radio.Content className="relative flex h-full w-full cursor-pointer flex-col items-start gap-[1px] rounded-[14px] border border-gray-200 bg-surface px-[12px] py-[8px] transition-colors data-[hovered=true]:border-gray-300 group-data-[selected=true]:border-gray-800 group-data-[selected=true]:bg-gray-50 group-data-[selected=true]:data-[hovered=true]:border-gray-800">
                            <Radio.Control className="absolute top-[9px] right-[10px] size-[14px]">
                              <Radio.Indicator />
                            </Radio.Control>
                            <Label className="cursor-pointer pr-[18px] text-[12px] font-semibold break-keep text-gray-500 group-data-[selected=true]:text-gray-800">
                              {p ? p.label : "직접 선택"}
                            </Label>
                            <span className="text-[14px] font-bold text-gray-900">
                              {p ? `${mdw(presetStart(p.course, p.prep, target))} 시작` : "달력에서 고르기"}
                            </span>
                            <span className="text-[11px] text-gray-400 group-data-[selected=true]:text-gray-600">
                              {p ? `${COURSE[p.course].label} 모집 코스` : "원하는 날짜로"}
                            </span>
                          </Radio.Content>
                        </Radio>
                      );
                    })}
                  </RadioGroup>
                </div>
                <label className="flex shrink-0 flex-col gap-[6px]">
                  <span className="text-[13px] font-semibold text-gray-700">진행 일수</span>
                  <span className="flex items-center gap-[8px] text-[13px] text-gray-500">
                    <Input
                      aria-label="진행 일수"
                      inputMode="numeric"
                      className={cn(INPUT, "w-[60px] px-[8px] text-center")}
                      value={daysText ?? String(len || days)}
                      onChange={(e) => changeDays(e.target.value)}
                      onBlur={blurDays}
                    />
                    일
                  </span>
                </label>
              </div>
              {mode === "make" && (
                <p className="pt-[8px] text-[12px] break-keep text-gray-500">고른 기본안은 모두 admix 제작으로 맡겨요.</p>
              )}
              <div className="pt-[12px]">
                {calendar}
              </div>
            </div>
          </div>
          {(errors.start ?? errors.end) && (
            <span role="alert" className="mt-[10px] text-[12px] font-semibold text-error">
              {errors.start ?? errors.end}
            </span>
          )}
        </PanelCard>
      </div>
      {/*
       * 위 달력 카드가 스크롤로 다 지나가면 위 가장자리에 붙는 얇은 줄 — 고른 기간 + "달력 펼치기".
       * 높이 0인 sticky 자리(-mt로 gap도 지움)라 아래 칸이 밀리지 않고, 펼친 달력은 아래 칸 위로 겹쳐 내려온다.
       * 위쪽 모서리는 각지게 · 위 테두리 없이 화면 가장자리에 매달린 모양(떠 있는 카드처럼 안 보이게).
       * 모바일은 예전처럼 붙이지 않는다.
       */}
      <div className="sticky top-0 z-20 -mt-[16px] h-0 max-sm:hidden">
        {pinned && (
          <div
            ref={barRef}
            className="absolute inset-x-0 top-0 animate-in rounded-b-[20px] border border-t-0 border-gray-200 bg-surface/90 px-[20px] py-[10px] shadow-[0_14px_24px_-14px_rgba(0,0,0,0.22)] backdrop-blur-md duration-200 fade-in slide-in-from-top-2 dark:border-gray-100"
          >
            <div className="flex items-center gap-[12px]">
              <span className="flex shrink-0 items-center gap-[8px] text-[14px] font-bold text-gray-900">
                <MaskIcon src="/icons/calendar.svg" className="size-[15px] text-gray-500" />
                진행 기간
              </span>
              <span className={cn("min-w-0 truncate text-[13px] text-gray-600", (errors.start ?? errors.end) && "font-semibold text-error")}>
                {errors.start ?? errors.end ?? (len ? `${mdw(d.startDate)} ~ ${mdw(d.endDate)}` : "아직 고르지 않았어요.")}
              </span>
              {/* 일수는 날짜 옆 회색 칩(12-01 사용자 "10일은 Chip으로 보여줘") — 예전엔 "· 10일" 글자. */}
              {!(errors.start ?? errors.end) && len > 0 && (
                <Chip size="sm" variant="soft" className="-ml-[4px] shrink-0">
                  {len}일
                </Chip>
              )}
              <Button
                size="sm"
                variant="tertiary"
                aria-expanded={barOpen}
                aria-controls="request-schedule-calendar-pinned"
                onPress={() => setBarOpen((o) => !o)}
                className="ml-auto h-[30px] min-w-0 shrink-0 gap-[2px] rounded-[11px] px-[10px] text-[13px] font-semibold text-gray-700"
              >
                {barOpen ? "접기" : "달력 펼치기"}
                <ChevronDown aria-hidden className={cn("size-[15px] transition-transform", barOpen && "rotate-180")} />
              </Button>
            </div>
            <div
              id="request-schedule-calendar-pinned"
              inert={!barOpen}
              className={cn(
                "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
                barOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="pt-[10px] pb-[6px]">{calendar}</div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid items-start gap-[16px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          <Section step={1} title="콜라보 기본">
            <div className="grid gap-[14px] sm:grid-cols-2">
              {admin ? (
                // 어드민 — 브랜드 칸 자리에 광고주 고르기(가입한 광고주 · 가입 안 한 광고주, 모두 선택).
                <div className="sm:col-span-2">{admin.advertiser}</div>
              ) : (
              <Field label="브랜드" required error={errors.brand}>
                <BrandPicker
                  brands={brands}
                  name={d.brand}
                  image={d.brandImage}
                  invalid={!!errors.brand}
                  onPick={(b) => {
                    // 같아요가 켜져 있으면 새 브랜드 담당자로 다시 채운다.
                    const src = contactSourceOf(
                      brands.find((x) => x.name === b.name),
                      me,
                    );
                    setD((x) => ({
                      ...x,
                      brand: b.name,
                      brandImage: b.imageUrl,
                      contact: x.contact?.same && src ? fillContact({ ...x.contact, name: "", phone: "", role: "" }, src.c) : x.contact,
                    }));
                    setErrors((e) => ({ ...e, brand: undefined }));
                  }}
                />
              </Field>
              )}
              {/* 광고주는 비워도 된다 — admix가 정해 기획안으로 보낸다. */}
              <Field label="캠페인명" required={!!admin} error={errors.title} className={admin ? "sm:col-span-2" : undefined}>
                <Input
                  aria-label="캠페인명"
                  aria-required={!!admin}
                  aria-invalid={!!errors.title}
                  className={INPUT}
                  value={d.title}
                  maxLength={MAX_LEN.title}
                  placeholder={maxText(MAX_LEN.title)}
                  onChange={(e) => set("title", e.target.value, "title")}
                />
              </Field>
              <Field label="한 줄 소개" className="sm:col-span-2">
                <Input
                  aria-label="한 줄 소개"
                  className={INPUT}
                  value={d.summary}
                  maxLength={MAX_LEN.summary}
                  placeholder={maxText(MAX_LEN.summary)}
                  onChange={(e) => set("summary", e.target.value)}
                />
              </Field>
            </div>
            {/* 콜라보 담당자(11-11 사용자) — 구분선 아래. 같아요 체크 → 브랜드(없으면 계정) 담당자로 채움, 모두 필수. */}
            <div role="separator" className="h-px bg-gray-100" />
            <div className="flex flex-col gap-[12px]">
              <div className="flex flex-col gap-[10px]">
                <h3 className="text-[14px] font-bold text-gray-900">콜라보 담당자</h3>
                {/* 내 브랜드 등록 창의 "계정 정보와 동일"과 같은 모양(11-11 사용자) — 한 줄을 다 차지하는 회색 바탕 줄,
                    여백은 Checkbox.Content(누르는 label)에 줘서 줄 어디를 눌러도 체크된다. */}
                {(!admin || admin.sameContact) && (
                <Checkbox
                  isSelected={contact.same}
                  isDisabled={!contactSource && !contact.same}
                  onChange={toggleSameContact}
                  className={cn(HEROUI_CHECKBOX_SCOPE, "flex w-full rounded-[20px] bg-gray-50")}
                >
                  <Checkbox.Content className="w-full cursor-pointer items-center gap-[10px] rounded-[20px] px-[14px] py-[12px]">
                    <Checkbox.Control className="border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    {/* Checkbox.Content 가 이미 <label> 이라 글자는 span 으로(label 안 label 방지). */}
                    <Label elementType="span" className="cursor-pointer text-[13px] font-semibold text-gray-700">
                      {admin || contactSource?.kind === "brand" ? "브랜드 담당자와 같아요" : "계정 담당자와 같아요"}
                    </Label>
                  </Checkbox.Content>
                </Checkbox>
                )}
              </div>
              <div className="grid gap-[14px] sm:grid-cols-3">
                <Field label="담당자 이름" required={!admin} error={errors.contactName}>
                  <Input
                    aria-label="담당자 이름"
                    aria-required={!admin}
                    aria-invalid={!!errors.contactName}
                    className={INPUT}
                    value={contact.name}
                    maxLength={10}
                    onChange={(e) => setContact("name", e.target.value, "contactName")}
                  />
                </Field>
                <Field label="전화번호" required={!admin} error={errors.contactPhone}>
                  <Input
                    aria-label="전화번호"
                    aria-required={!admin}
                    aria-invalid={!!errors.contactPhone}
                    type="tel"
                    inputMode="tel"
                    className={INPUT}
                    value={formatPhoneInput(contact.phone)}
                    maxLength={PHONE_INPUT_MAX_LENGTH}
                    onChange={(e) => setContact("phone", e.target.value.replace(/\D/g, "").slice(0, 11), "contactPhone")}
                  />
                </Field>
                <Field label="직책 또는 소속팀" required={!admin} error={errors.contactRole}>
                  <Input
                    aria-label="직책 또는 소속팀"
                    aria-required={!admin}
                    aria-invalid={!!errors.contactRole}
                    className={INPUT}
                    value={contact.role}
                    maxLength={20}
                    onChange={(e) => setContact("role", e.target.value, "contactRole")}
                  />
                </Field>
              </div>
            </div>
          </Section>

          {/* 제목 옆에 "1개 이상 선택"(11-11 사용자) — 진행 기간의 "최소 3일"과 같은 모양. 광고주는 안 골라도 된다(admix가 정한다). */}
          <Section
            step={2}
            title="콜라보 기본안"
            hint={admin ? "1개 이상 선택" : undefined}
            action={
              <Button
                size="sm"
                variant="tertiary"
                isDisabled={!d.items.length}
                onPress={allToAdmix}
                className="h-[30px] min-w-0 rounded-[11px] px-[10px] text-[13px] font-semibold text-gray-700"
              >
                전부 admix 제작 맡기기
              </Button>
            }
          >
            {/* 업종별 추천 — 누르면 어울리는 기본안을 골라 준다. 지금 고른 기본안이 그 묶음과 같으면 그 칩이 골라진 모양. */}
            <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
              <span className="text-[13px] font-semibold text-gray-700">업종별 추천</span>
              <RadioGroup
                aria-label="업종별 추천"
                orientation="horizontal"
                value={industry}
                onChange={(v) => {
                  const p = INDUSTRY_PRESETS.find((x) => x.id === v);
                  if (p) applyIndustry(p.items);
                }}
                className={cn(NEUTRAL_ACCENT, "flex flex-wrap gap-[6px]")}
              >
                {INDUSTRY_PRESETS.map((p) => (
                  <Radio key={p.id} value={p.id} className="group mt-0">
                    <Radio.Content className="flex cursor-pointer items-center rounded-[12px] border border-gray-200 bg-surface px-[12px] py-[6px] transition-colors data-[hovered=true]:border-gray-300 group-data-[selected=true]:border-gray-700 group-data-[selected=true]:bg-gray-50 group-data-[selected=true]:data-[hovered=true]:border-gray-700">
                      <Radio.Control className="hidden">
                        <Radio.Indicator />
                      </Radio.Control>
                      <Label className="cursor-pointer text-[12px] font-semibold text-gray-500 group-data-[selected=true]:text-gray-900">
                        {p.label}
                      </Label>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
            </div>
            {/* 고르기 전에 알아야 할 것 — 매장마다 가능한 구성이 다르다는 안내(핵심 문장 밑줄) + admix 제작 조건을 짧게 나눠서. */}
            <div className="flex flex-col gap-[8px] rounded-[14px] bg-gray-50 px-[14px] py-[10px] ring-1 ring-gray-100">
              <p className="flex items-start gap-[8px] text-[13px] leading-[20px] font-medium break-keep text-gray-700">
                <MaskIcon src="/icons/info.svg" className="mt-[2px] size-[16px] shrink-0 text-gray-500" />
                {/* 한 덩어리로 감싸야 flex gap 이 문장 사이에 끼지 않는다. */}
                <span>
                  기본안을 골라도{" "}
                  <span className="underline decoration-gray-400 underline-offset-[3px]">모든 매장에서 다 할 수 있는 건 아니에요.</span> 매장마다
                  가능한 구성이 달라요.
                </span>
              </p>
              {!admin && (
                <div className="flex flex-wrap items-center gap-[6px] pl-[24px] text-[12px]">
                  <span className="mr-[2px] font-semibold text-gray-700">admix 제작</span>
                  {(
                    [
                      ["/icons/clock.svg", "text-sky-500", `영업일 약 ${MAKE_DAYS}일`],
                      ["/icons/tag.svg", "text-amber-500", "제작비 별도 견적"],
                      ["/icons/stroke-square-check.svg", "text-emerald-500", "가능 여부는 기획안에서 안내"],
                    ] as const
                  ).map(([icon, tone, text]) => (
                    <span key={text} className="flex items-center gap-[4px] rounded-[9px] bg-surface px-[8px] py-[3px] font-medium text-gray-700 ring-1 ring-gray-100">
                      <MaskIcon src={icon} className={cn("size-[13px] shrink-0", tone)} />
                      {text}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {/* 고르기는 여섯 칸 한눈에(PC 3열 · 휴대폰 2열), 고른 기본안만 아래 목록에서 세부 구성 · 준비 상태 · 설명을 정한다. */}
            <div className="flex flex-col gap-[6px]">
              <div role="group" aria-label="콜라보 기본안" className="grid grid-cols-2 gap-[8px] sm:grid-cols-3">
                {ITEMS.map((i) => (
                  <ItemTile key={i} item={i} on={d.items.includes(i)} onChange={(v) => toggleItem(i, v)} />
                ))}
              </div>
              {errors.items && (
                <span role="alert" className="text-[12px] font-semibold text-error">
                  {errors.items}
                </span>
              )}
            </div>
            {d.items.length ? (
              <div className="flex flex-col gap-[6px]">
                <span className="text-[13px] font-semibold text-gray-700">
                  고른 기본안 {d.items.length}개
                  {admin && <span className="ml-[6px] text-[12px] font-medium text-gray-400">준비 상태 필수</span>}
                </span>
                <ul className="flex flex-col rounded-[16px] ring-1 ring-gray-200 ring-inset">
                  {d.items.map((i) => (
                    <ItemRow
                      key={i}
                      label={ITEM_LABEL[i]}
                      kinds={ITEM_KINDS[i]}
                      detail={detailFor(i)}
                      onDetail={(patch) => setDetail(i, patch)}
                      customPlaceholder={`직접 입력 (예: ${CUSTOM_EXAMPLE[i]})`}
                      detailPlaceholder={`세부 설명 (예: ${ITEM_EXAMPLE[i]})`}
                      prep={prepKeyOf(d.itemPrep?.[i])}
                      onPrep={(k) => setPrep(i, PREP_OF[k])}
                      prepError={errors[`prep-${i}`]}
                      noteError={errors[`note-${i}`]}
                      extra={
                        // 관리자가 쓸 때는 admix 제작 기본안마다 제작 가능 확인(12-01).
                        admin &&
                        d.itemPrep?.[i]?.byAdmix && (
                          <MakeCheckInput
                            label={ITEM_LABEL[i]}
                            value={makeChecks[i]}
                            error={errors[`make-${i}`]}
                            onChange={(v) => {
                              setMakeChecks((m) => {
                                const { [i]: _drop, ...rest } = m;
                                void _drop;
                                return v ? { ...rest, [i]: v } : rest;
                              });
                              setErrors((x) => ({ ...x, [`make-${i}`]: undefined }));
                            }}
                          />
                        )
                      }
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <p className="rounded-[16px] border border-dashed border-gray-200 px-[14px] py-[14px] text-center text-[13px] break-keep text-gray-400">
                기본안을 고르면 여기서 세부 구성 · 준비 상태를 정해요.{!admin && " 고르지 않고 보내면 admix가 정해요."}
              </p>
            )}
            <div className="flex flex-col gap-[8px] border-t border-gray-100 pt-[14px]">
              <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-[13px]">
                <span className="font-semibold text-gray-700">추가 기획 (선택)</span>
                <b className="ml-auto font-bold text-gray-900">
                  추가 기획은{" "}
                  <mark className="rounded-[6px] bg-primary-50 px-[5px] py-[1px] text-primary-600 dark:bg-primary-500/20 dark:text-primary-300">
                    협의 후 결정
                  </mark>
                </b>
              </div>
              <TextArea
                aria-label="추가 기획"
                rows={4}
                className="resize-none rounded-[19px]"
                value={d.extraPlan ?? ""}
                maxLength={MAX_LEN.extraPlan}
                placeholder={`원하는 기획이 있다면 자유롭게 작성해 주세요. 원하는 디자인이나 계획 중인 것이 있다면 함께 적어 주세요. (${maxText(MAX_LEN.extraPlan)})`}
                onChange={(e) => set("extraPlan", e.target.value)}
              />
              <input ref={planFileInput} type="file" hidden accept={PLAN_FILE_ACCEPT} onChange={pickPlanFile} />
              {d.extraPlanFile ? (
                <div className="flex items-center gap-[10px] rounded-[16px] bg-gray-50 py-[6px] pr-[6px] pl-[12px] ring-1 ring-gray-100">
                  <MaskIcon src="/icons/file-text.svg" className="size-[18px] shrink-0 text-gray-500" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-gray-800">{d.extraPlanFile.name}</span>
                  <span className="shrink-0 text-[12px] text-gray-400">{fileSize(d.extraPlanFile.size)}</span>
                  <CloseButton
                    aria-label="첨부 파일 빼기"
                    onPress={() => {
                      set("extraPlanFile", undefined);
                      setPlanFile(null);
                    }}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px]">
                  <Button variant="ghost" onPress={() => planFileInput.current?.click()} className="h-[40px] rounded-[17px] font-semibold">
                    <MaskIcon src="/icons/upload.svg" className="size-[16px]" />
                    파일 올리기
                  </Button>
                  <span className="text-[12px] break-keep text-gray-400">PDF · PPT · 이미지 등 1개, 20MB까지</span>
                </div>
              )}
            </div>
          </Section>

          <Section step={3} title="모집 일정">
            <div className="grid gap-[14px] sm:grid-cols-2">
              {/* 고른 시작일이 14일 코스로는 모자라면 14일을 막고 7일만(11-16 사용자). */}
              <Field
                label="모집 코스"
                className="sm:col-span-2"
                hint={standardOk ? undefined : "시작일이 가까워 7일 코스로만 모집할 수 있어요"}
              >
                <RadioGroup
                  aria-label="모집 코스"
                  value={d.course}
                  // 코스를 직접 바꾸면 일정 추천은 직접 선택으로(기간은 그대로).
                  onChange={(v) => {
                    set("course", v as Course, "start");
                    setMode("direct");
                  }}
                  className="grid gap-[8px] sm:grid-cols-2"
                >
                  {(["standard", "rush"] as const).map((k) => (
                    <Radio key={k} value={k} isDisabled={k === "standard" && !standardOk} className="group mt-0 w-full data-[disabled=true]:opacity-50">
                      <Radio.Content className="flex w-full cursor-pointer items-center gap-[10px] rounded-[16px] border border-gray-200 bg-surface px-[14px] py-[11px] transition-colors data-[hovered=true]:border-gray-300 group-data-[disabled=true]:cursor-not-allowed group-data-[selected=true]:border-primary-200 group-data-[selected=true]:bg-primary-50 group-data-[selected=true]:data-[hovered=true]:border-primary-200">
                        <Radio.Control>
                          <Radio.Indicator />
                        </Radio.Control>
                        <div className="flex min-w-0 flex-col">
                          <Label className="cursor-pointer text-[14px] font-semibold text-gray-900">{COURSE[k].label}</Label>
                          {/* "· 매장 확정 24시간"은 뺐다(11-11 사용자). */}
                          <span className="text-[12px] text-gray-500">{COURSE[k].detail}</span>
                        </div>
                      </Radio.Content>
                    </Radio>
                  ))}
                </RadioGroup>
              </Field>
              {/* 목표만 필수, 최소는 따로 선택(비우면 admix가 정한다). 칸 너비는 세 자리(최대 200)에 맞춰 60px(11-16 사용자). */}
              <Field label="목표 매장 수" required error={errors.stores}>
                <div className="flex items-center gap-[8px] text-[13px] text-gray-500">
                  <Input
                    aria-label="목표 매장 수"
                    aria-invalid={!!errors.stores}
                    inputMode="numeric"
                    className={cn(INPUT, "w-[60px] px-[8px] text-center")}
                    value={String(d.targetStores || "")}
                    // 목표가 늘어 설치가 길어져 14일 코스로 모자라면 7일로 바꾼다(11-16). 일정 추천을 골라 두었으면 그 추천을 다시 센다.
                    onChange={(e) => {
                      const targetStores = Math.min(200, num(e.target.value));
                      setD((x) => {
                        const next = { ...x, targetStores };
                        if (mode !== "direct") return withPresetDates(next, mode, len || days);
                        const fit = { ...next, targetStores: targetStores || Math.max(DEFAULT_TARGET, next.preferred.length) };
                        return next.startDate && next.endDate && next.course === "standard" && !courseFits(fit, "standard") ? { ...next, course: "rush" } : next;
                      });
                      setErrors((x) => ({ ...x, stores: undefined, minStores: undefined }));
                    }}
                    // 최소보다 낮게 적고 나가면 최소로 돌아간다(11-11). 비운 채로 두면 admix가 정한다.
                    onBlur={() => d.targetStores && d.targetStores < d.minStores && set("targetStores", d.minStores, "stores")}
                  />
                  곳
                </div>
              </Field>
              <Field label="최소 매장 수" error={errors.minStores} hint="비워 두면 admix가 정해요.">
                <div className="flex items-center gap-[8px] text-[13px] text-gray-500">
                  <Input
                    aria-label="최소 매장 수"
                    aria-invalid={!!errors.minStores}
                    inputMode="numeric"
                    className={cn(INPUT, "w-[60px] px-[8px] text-center")}
                    value={String(d.minStores || "")}
                    onChange={(e) => set("minStores", Math.min(200, num(e.target.value)), "minStores")}
                    // 목표보다 많이 적고 나가면 목표도 같이 올린다(11-11).
                    onBlur={() => {
                      if (d.minStores && d.targetStores && d.minStores > d.targetStores) set("targetStores", d.minStores, "minStores");
                    }}
                  />
                  곳
                </div>
              </Field>
              {/* 준비 기간은 받지 않는다(11-11) — 대신 목표 매장 수로 설치 기간을 보여 준다(5곳당 1일). 시작 전에 매장에 물품을 설치하는 날이라는 걸 이름 · 글자로 드러낸다(11-11). */}
              <Field label="매장 설치 기간">
                <div
                  aria-live="polite"
                  // 글자는 한 단계 작게(11-16 사용자 "폰트 사이즈를 줄여줘").
                  className={cn(INPUT, "flex items-center bg-gray-50 px-[16px] text-[13px] font-semibold text-gray-900")}
                >
                  콜라보 시작 전 {installDays(target)}일 · 물품 설치
                </div>
              </Field>
            </div>
          </Section>

          <Section
            step={4}
            title="지정 희망 매장"
            description={
              // 매장이 거절할 수 있다는 안내에 밑줄 — 기본안 안내의 밑줄과 같은 모양.
              <span className="underline decoration-gray-400 underline-offset-[3px]">
                매장 사정에 따라 함께하지 못할 수도 있어요.
              </span>
            }
          >
            {/* 11-16 사용자 "배치를 바꿔줘" — "관심 매장 고르기"를 제목 줄 오른쪽(설명이 밀려 두 줄로 꺾였다)에서
                아래 칸으로: 빈 상태면 안내 상자 오른쪽, 고른 매장이 있으면 목록 아래 오른쪽. */}
            {d.preferred.length ? (
              <div className="flex flex-col gap-[10px]">
                <ul className="grid gap-[8px] sm:grid-cols-2">
                  {d.preferred.map((p) => (
                    <li key={p.id} className="flex items-center gap-[10px] rounded-[16px] bg-gray-50 px-[10px] py-[8px] ring-1 ring-gray-100">
                      <StoreThumb store={p} className="size-[36px]" />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-[6px]">
                          <GradeMark grade={p.grade} />
                          <b className="truncate text-[14px] font-semibold text-gray-900">{p.name}</b>
                        </span>
                        <span className="truncate text-[12px] text-gray-500">
                          {p.area} · {p.fee ? wonText(p.fee) : "금액 협의"}
                        </span>
                      </div>
                      <CloseButton
                        aria-label={`${p.name} 빼기`}
                        onPress={() => {
                          set("preferred", d.preferred.filter((x) => x.id !== p.id));
                          if (!editing && !admin) advActions.removeFromCart(p.id);
                        }}
                      />
                    </li>
                  ))}
                </ul>
                <PickFavoritesButton onPress={openPicker} className="self-end" label={admin ? "매장 고르기" : undefined} />
              </div>
            ) : (
              <div className="flex items-center gap-[12px] rounded-[16px] bg-gray-50 px-[14px] py-[12px] max-sm:flex-col max-sm:items-start">
                <p className="min-w-0 flex-1 text-[13px] break-keep text-gray-500">
                  {/* "지정 희망 매장 없이도 의뢰할 수 있어요." 는 뺐다(11-12 사용자).
                      뒤의 "매장 정보는 매장 찾기(새 탭)에서 자세히 볼 수 있어요."도 뺐다(11-16 사용자 "매장 정보는 이후부터는 지워줘"). */}
                  원하는 매장이 있다면 {admin ? "매장 고르기" : "관심 매장 고르기"}로 골라 주세요.
                </p>
                <PickFavoritesButton onPress={openPicker} label={admin ? "매장 고르기" : undefined} />
              </div>
            )}
            <PreferredStorePicker
              isOpen={pickerOpen}
              onOpenChange={setPickerOpen}
              stores={real}
              loading={sources.storesLoading || sources.favoritesLoading}
              picked={d.preferred}
              favoriteIds={sources.favoriteIds}
              title={admin ? "매장 고르기" : undefined}
              onApply={(next: StoreRef[]) => {
                set("preferred", next, "stores");
              }}
            />
          </Section>

          {/* 안내 문구 없이 최대 글자 수만 placeholder 로(11-11 사용자). 어드민이 쓰는 의뢰서엔 없다. */}
          {!admin && (
          <Section step={5} title="admix에 남길 말 (선택)">
            <TextArea
              aria-label="admix에 남길 말"
              rows={3}
              className="resize-none rounded-[19px]"
              value={d.memo ?? ""}
              maxLength={MAX_LEN.memo}
              placeholder={maxText(MAX_LEN.memo)}
              onChange={(e) => set("memo", e.target.value)}
            />
          </Section>
          )}
        </div>

        {/* 오른쪽 요약 카드 — 왼쪽 입력 카드(흰 유리)와 구분되게 밝은 회색 바탕(11-12 사용자, 옅은 보라 → 회색 → "좀 더 밝게" gray-100 반투명 + 연한 회색 테두리), 안의 작은 상자 · 달력은 흰 바탕. */}
        {/* 스크롤하면 따라 내려온다(11-16 사용자 "이것도 고정되게 해줘") — 위 기간 줄 아래(ASIDE_TOP)에 붙고,
            화면보다 길면 내릴 땐 끝(의뢰 보내기)까지, 올릴 땐 처음(준비 기간)까지 먼저 보인 뒤 붙는다(asideRef 효과). PC 두 칸일 때만. */}
        <aside ref={asideRef} className="flex flex-col gap-[16px] lg:sticky" style={{ top: ASIDE_TOP }}>
          <PanelCard className="gap-[10px] p-[18px] sm:p-[20px] border-gray-200 bg-gray-100/50 backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:bg-gray-100 dark:hover:border-gray-100">
            <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
              <MaskIcon src="/icons/calendar.svg" className="size-[16px] text-gray-500" />
              {/* "예상 일정"에서 이름 바꿈(11-16 사용자 "준비 기간? 뭐 이런 걸로") — 일정은 맨 위 달력이 보여 주고, 여기는 기간 · 준비 기간 · 빠듯함 안내. */}
              준비 기간
            </h2>
            {!hasPeriod && (
              <p className="rounded-[14px] bg-surface px-[12px] py-[14px] text-center text-[13px] break-keep text-gray-600">
                위 달력에서 진행 기간을 골라 주세요.
              </p>
            )}
            {/* 고른 진행 기간 — 달력은 맨 위로 옮겼다(11-16 사용자, 석 달 보기 · 달력에서 바로 고르기 · 위에 고정). */}
            {hasPeriod && (
              <p className="flex items-center justify-between gap-[8px] rounded-[14px] bg-surface px-[12px] py-[10px]">
                <span className="text-[13px] font-semibold text-gray-700">진행 기간</span>
                {/* 일수는 위 고정 줄과 같은 회색 칩(12-01 사용자 "준비 기간 카드도 Chip으로 맞춰줘"). */}
                <span className="flex items-center gap-[6px] text-right text-[13px] font-bold text-gray-900">
                  {mdw(d.startDate)} ~ {mdw(d.endDate)}
                  <Chip size="sm" variant="soft" className="shrink-0">
                    {len}일
                  </Chip>
                </span>
              </p>
            )}
            {/* 매장 확정 뒤 준비 기간만(확정 다음 날 ~ 설치 전날) — 단계별 일수 · 안내 문구는 뺐다(11-11 사용자). */}
            {hasPeriod && (
            <p className="flex items-baseline justify-between gap-[8px] rounded-[14px] bg-surface px-[12px] py-[10px]">
              <span className="text-[13px] font-semibold text-gray-700">
                확정 후 준비 기간 <span className="text-[12px] font-medium text-gray-600">(영업일)</span>
              </span>
              <strong className="text-[18px] leading-none font-extrabold text-gray-900">{Math.max(0, plan.prep)}일</strong>
            </p>
            )}
            {/* 노란 바탕은 회색 카드와 안 어울려(11-16 사용자) 빠듯함 안내와 같은 옅은 주황 바탕 · 테두리(WARN_BOX). */}
            {tooSoon && (
              <p className={cn(WARN_BOX, "font-semibold text-warning")}>
                시작일이 너무 가까워요 — {mdw(plan.earliest)} 이후로 {laterHint}.
              </p>
            )}
            {/* 제작(직접 · admix 대행)은 막지 않고 알려만 — 20영업일(MAKE_DAYS, 11-16)보다 짧으면 늦추기를 권하고, 그대로 진행하면
                책임은 광고주에게 있다는 걸 부드럽고 짧게(11-11 사용자). admix 대행 + 14영업일 이하면 협의 문장을 더한다(11-16). */}
            {tightStart && <TightNote start={tightStart} admixTalk={admixTalk} />}
          </PanelCard>
          <PanelCard className="gap-[10px] p-[18px] sm:p-[20px] border-gray-200 bg-gray-100/50 backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:bg-gray-100 dark:hover:border-gray-100">
            <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
              <MaskIcon src="/icons/receipt.svg" className="size-[16px] text-gray-500" />
              예상 비용
            </h2>
            <strong className="text-[26px] leading-none font-extrabold text-gray-900">{estimateText(est.total, est.negotiable)}</strong>
            <dl className="flex flex-col gap-[4px] text-[12px] text-gray-600">
              <div className="flex justify-between gap-[8px]">
                <dt>지정 매장 {d.preferred.length}곳</dt>
                <dd>{d.preferred.length ? estimateText(est.preferred, est.negotiable) : "-"}</dd>
              </div>
              <div className="flex justify-between gap-[8px]">
                <dt>
                  나머지 {est.rest}곳 × 평균 {wonText(est.avg)}
                </dt>
                <dd>{wonText(est.rest * est.avg)}</dd>
              </div>
              {admixMakeItems(d).length > 0 && (
                <div className="flex justify-between gap-[8px]">
                  <dt>제작 대행</dt>
                  <dd className="font-semibold text-gray-700">추가 비용(별도 견적)</dd>
                </div>
              )}
            </dl>
            <p className="text-[12px] leading-[1.55] break-keep text-gray-500">
              평균은 admix 콜라보 매장의 1건 금액이에요. 최종 비용은 확정 매장 금액 합계로 정해지고, 공간 임대료는 따로 없어요.
            </p>
          </PanelCard>
          <PanelCard className="gap-[12px] p-[18px] sm:p-[20px] border-gray-200 bg-gray-100/50 backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:bg-gray-100 dark:hover:border-gray-100">
            <h2 className="text-[15px] font-bold text-gray-900">진행 방식</h2>
            <ol className="flex flex-col">
              {FLOW.map(([title, body], i) => (
                <li key={title} className="relative flex gap-[10px] pb-[14px] last:pb-0">
                  {i < FLOW.length - 1 && <span aria-hidden className="absolute top-[24px] bottom-[2px] left-[10.5px] w-px bg-gray-200" />}
                  <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-surface text-[11px] leading-none font-bold text-primary-600 dark:text-primary-300">
                    {i + 1}
                  </span>
                  <div className="flex min-w-0 flex-col gap-[1px] pt-[1px]">
                    <b className="text-[13px] font-semibold text-gray-900">{title}</b>
                    <span className="text-[12px] leading-[1.5] break-keep text-gray-600">{body}</span>
                  </div>
                </li>
              ))}
            </ol>
            <p className="rounded-[12px] bg-surface px-[12px] py-[9px] text-[12px] leading-[1.5] break-keep text-gray-600">
              <b className="font-semibold text-gray-700">취소</b> · 진행 확정 뒤 {CANCEL_HALF_REFUND_DAYS}일 이내 50% 공제 후 환불
            </p>
          </PanelCard>
          <div className="max-lg:hidden">{sendButton}</div>
        </aside>
      </div>

      <div className="lg:hidden">
        <ActionBar
          title={`예상 ${estimateText(est.total, est.negotiable)}`}
          sub={`목표 ${d.targetStores ? `${d.targetStores}곳` : "미정"} · ${d.startDate ? `${mdw(d.startDate)} 시작` : "기간 미정"}`}
        >
          <Button onPress={() => void submit()} isPending={sending} className={BAR_BUTTON}>
            <MaskIcon src={SEND_ICON} className="size-[16px]" />
            {admin ? "의뢰서 올리기" : editing ? "다시 보내기" : "의뢰 보내기"}
          </Button>
        </ActionBar>
      </div>

      {leaveDialog}
      <RequestConfirmModal
        isOpen={confirmOpen}
        onOpenChange={setConfirmOpen}
        d={filled?.next ?? d}
        left={filled?.left}
        contact={contact}
        estimate={filled ? estimateOf(filled.next.preferred, filled.next.targetStores, avg) : est}
        editing={editing}
        sending={sending}
        sendIcon={SEND_ICON}
        tightStart={tightStart}
        admixTalk={admixTalk}
        onSend={() => filled && void send(filled)}
      />
    </div>
  );
}

function Loaded({ editId, brands }: { editId?: string; brands: AdvertiserBrand[] }) {
  const state = useAdvState();
  // 사이드바에서 브랜드를 골라 두었으면 새 의뢰는 그 브랜드로 시작한다(11-12 사용자 "브랜드 전환").
  const { selected } = useBrandSelect();
  const editing = editId ? state.collabs.find((c) => c.id === editId) : undefined;
  // 고칠 의뢰가 이 탭에 없으면 서버 의뢰를 받아 올 때까지 기다린다(11-12).
  const synced = useAdvServerSync();
  if (editId && !editing && !synced) return <LoadingState />;
  if (editId && !editing) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold text-gray-900">고칠 의뢰를 찾지 못했어요.</p>
        <Link href="/partners/collabs" className="text-[14px] font-semibold">
          내 콜라보로
        </Link>
      </div>
    );
  }
  // 기획안이 오간 의뢰(085)는 의뢰서를 통째로 고치지 않고 기획안 탭에서 항목별로 고친다(서버도 막는다).
  if (editing?.plan?.rounds.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold break-keep text-gray-900">admix와 기획안을 주고받은 의뢰는 기획안에서 항목별로 고쳐 주세요.</p>
        <Link href={advCollabHref(editing.id)} className="text-[14px] font-semibold">
          콜라보 상세로
        </Link>
      </div>
    );
  }
  if (editing && editing.status !== "requested" && editing.status !== "returned") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold text-gray-900">admix가 승인한 의뢰는 여기서 고칠 수 없어요.</p>
        <Link href={advCollabHref(editing.id)} className="text-[14px] font-semibold">
          콜라보 상세로
        </Link>
      </div>
    );
  }
  // 새 의뢰는 고른 브랜드(사이드바 브랜드 전환), 없으면 내 브랜드 중 먼저 등록한 것으로 시작한다(없으면 비워 두고 내 브랜드로 안내).
  const first = selected ?? brands[0];
  const initial = editing ?? {
    ...blankRequest(state, first?.name ?? ""),
    brandImage: first?.imageUrl ?? null,
    // 지정 희망 매장은 광고주가 "관심 매장 고르기"에서 직접 고른다 — 관심 매장 · 예전에 고른 매장을 미리 채우지 않는다(11-11 사용자).
    preferred: [],
    // 진행 기간도 비워 두고 시작한다(11-11 사용자: "처음에 값 초기화") — 고르기 전엔 예상 일정 대신 안내.
    startDate: "",
    endDate: "",
    // 최소 매장 수는 선택 — 비워 두고 시작한다.
    minStores: 0,
  };
  return <AdvertiserRequestForm key={initial.id} initial={initial} editing={!!editing} brands={brands} />;
}

/** 광고주 의뢰서 — 매장 찾기 매장 · 관심 매장 · 내 계정 담당자를 받아 의뢰서 폼에 넘긴다. */
function AdvertiserRequestForm(props: { initial: AdvCollab; editing: boolean; brands: AdvertiserBrand[] }) {
  const stores = usePartnersStores({});
  // 관심 매장 — "관심 매장 고르기" 팝업 맨 위에 하트와 함께. 다른 탭(매장 찾기)에서 누른 하트도 열 때 다시 받아 온다.
  const favorites = useFavoriteStores();
  const { data: me } = useMe();
  return (
    <RequestForm
      {...props}
      sources={{
        stores: stores.data ?? [],
        storesLoading: stores.isLoading,
        favoriteIds: favorites.storeIds,
        favoritesLoading: favorites.isLoading,
        refetchFavorites: () => void favorites.ids.refetch(),
        me,
      }}
    />
  );
}

export function AdvRequestForm({ editId }: { editId?: string }) {
  const router = useRouter();
  const ready = useAdvReady();
  const brands = useMyBrands();
  // 브랜드 없이 새 의뢰서에 오면 브랜드 등록부터 — 등록 창이 열린 내 브랜드로, 등록하면 다시 여기로(AdvBrands, 11-23 사용자).
  // 브랜드를 못 받아 왔을 땐(data 없음) 옮기지 않는다.
  const noBrand = !editId && brands.data?.length === 0;
  useEffect(() => {
    if (noBrand) router.replace(ADV_BRANDS_NEW_HREF);
  }, [noBrand, router]);
  return ready && !brands.isLoading && !noBrand ? (
    <Loaded editId={editId} brands={brands.data ?? []} />
  ) : (
    <LoadingState />
  );
}
