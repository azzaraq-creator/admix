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
  NumberField,
  Radio,
  RadioGroup,
  ScrollShadow,
  Select,
  Switch,
  TextArea,
  Tooltip,
} from "@heroui/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ImageIcon,
  Palette,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";

import { MakeCheckInput } from "@/components/collabPlan/PlanSheet";
import { closedDaysIn, closedLine, closedShortText, openPeriodFee } from "@/lib/closedDays";
import { feeOffFor, periodFee, storeDayFee, type GradeFees } from "@/lib/collabFee";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { CALL_FAB_AVOID } from "@/components/common/CallFab";
import { PHONE } from "@/app/(client)/(main)/contact/_components/ContactChannels";
import { LoadingState } from "@/components/common/RouteStates";
import { MaskIcon } from "@/components/common/MaskIcon";
import { useMe, type MeResponse } from "@/hooks/auth";
import { useIndustryPresets } from "@/hooks/industryPresets";
import { partnersApi, useGradeBaseFees, useMyBrands, usePartnersStores, useSaveBrand, useStorePins } from "@/hooks/partners";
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
  PREP_SHORT,
  makeItems,
  blankRequest,
  estimateText,
  installDays,
  STORES_PER_INSTALL_DAY,
  mdw,
  mdwRange,
  prepKeyOf,
  refOfStore,
  withLiveFees,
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

import { PanelCard } from "../workspace/workspaceUi";
import { useBrandSelect } from "./advBrandSelect";
import { advActions, useAdvReady, useAdvServerSync, useAdvState, useRememberSentRequest } from "./advStore";
import { GradeCostEstimate, gradeEstimateOf, type GradeSim } from "./GradeCostEstimate";
import { PreferredStoreBrowser } from "./PreferredStoreBrowser";
import { RequestConfirmModal, TightNote, WARN_BOX } from "./RequestConfirmModal";
import { ScheduleCalendar } from "./ScheduleCalendar";
import {
  ADV_BRANDS_NEW_HREF,
  DayStrip,
  GradeMark,
  StepNum,
  StoreThumb,
  advCollabHref,
  say,
} from "./advUi";

/*
 * /partners/collabs/new (광고주) — 콜라보 의뢰서. ?edit=id 면 검토 중 · 보완 요청 의뢰를 고친다.
 * 왼쪽: 기본(캠페인명 · 진행 기간) → 콜라보 기본안(기본안마다 조건 · 준비 상태 · admix 제작 대행, + 추가 기획 글 · 파일)
 *       → 매장 모집 → 지정 희망 매장(아래 매장 목록에서 고른다, 매장 찾기에서 고정한 매장이 맨 위) → 정리(남길 말은 여기서 적는다).
 * 콜라보 유형(준비형 · 제작형)은 따로 고르지 않고 기본안 준비 상태에서 계산한다(하나라도 제작이면 제작형, 11-11).
 * 매장 운영(할 일 · 수량 · 혜택 · 직원 멘트)은 11-11부터 받지 않는다 — admix와 협의해 정한다.
 * 오른쪽: 준비 기간(11-16 "예상 일정"에서 이름 바꿈 — 진행 기간 · 확정 후 준비 기간 · 빠듯함 안내) · 매장 설치(매장 모집) · 고른 매장(지정 매장) · 진행 방식 · 보내기. 예상 비용은 매장 모집 본문(GradeCostEstimate, 등급 예시).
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


/**
 * 일정 추천 — 오늘 보내면 그 코스 · 준비 기간으로 시작할 수 있는 날을 시작일로 잡는다. 끝날은 진행 일수로.
 * 준비 완료/가장 빠른 시작 = 7일 모집 + 최소 준비(영업일 3일), 여유로운 시작 = 7일 모집 + 준비 영업일 30일(준비 상태는 그대로),
 * admix 제작 포함 = 14일 모집 + 준비 영업일 30일(제작 영업일 약 20일에 여유를 더함, 기본안은 모두 admix 제작).
 */
const RELAXED_PREP_DAYS = 30;
type ScheduleMode = "direct" | "fast" | "relaxed" | "make";
type PresetMode = Exclude<ScheduleMode, "direct">;
const SCHEDULE_PRESET: Record<PresetMode, { label: string; course: Course; prep: number; tip?: string }> = {
  fast: {
    label: "준비 완료/가장 빠른 시작",
    course: "rush",
    prep: MIN_PREP_DAYS,
    tip: "콜라보에 쓸 물품이 모두 준비된 상태에서만 가능합니다.",
  },
  relaxed: { label: "여유로운 시작", course: "rush", prep: RELAXED_PREP_DAYS },
  make: {
    label: "admix 제작 포함",
    course: "standard",
    prep: RELAXED_PREP_DAYS,
    tip: "선택한 기본안은 모두 admix가 제작합니다. 제작비는 콜라보 비용과 별도입니다.",
  },
};
const SCHEDULE_MODES: ScheduleMode[] = ["direct", "fast", "relaxed", "make"];
/** 진행 일수 — 처음 값(최대는 두지 않는다). */
const DEFAULT_PERIOD_DAYS = 7;
/** 목표 매장 수를 비웠을 때 계산 · 보낼 값. */
const DEFAULT_TARGET = 10;
/** 목표 · 최소 매장 수 최대. */
const MAX_STORES = 200;
/**
 * 일정(설치 일수)을 셀 매장 수 — 목표를 비웠으면 지정 희망 매장 수(없으면 1곳)로 세서 설치 1일부터 시작한다.
 * 예상 비용은 따로 기본값(DEFAULT_TARGET)으로 센다.
 */
const scheduleStoresOf = (x: Pick<AdvCollab, "targetStores" | "preferred">) => x.targetStores || Math.max(1, x.preferred.length);

/** 기본안을 모두 admix 제작으로. */
const admixPrepOf = (items: BaseItem[]) => Object.fromEntries(items.map((i) => [i, PREP_OF.admix])) as AdvCollab["itemPrep"];

/** 추천 일정의 기간 · 모집 코스만 넣는다(기본안은 그대로). */
function withPresetDates(x: AdvCollab, m: PresetMode, days: number): AdvCollab {
  const p = SCHEDULE_PRESET[m];
  const startDate = presetStart(p.course, p.prep, scheduleStoresOf(x));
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

/** 의뢰서 단계 — 한 화면에 한 단계씩 넘기고, 위 단계 줄에서 아무 단계로나 바로 간다. */
type StepKey = "schedule" | "basic" | "items" | "recruit" | "stores" | "summary";
const STEP_LABEL: Record<StepKey, string> = {
  schedule: "일정",
  basic: "기본 정보",
  items: "기본안",
  recruit: "매장 모집",
  stores: "지정 매장",
  summary: "정리",
};
/** 광고주 · 관리자 같은 단계 — "admix에 남길 말"은 따로 단계 없이 정리 단계에서 적는다(관리자 의뢰서엔 없음). */
const STEPS: StepKey[] = ["schedule", "basic", "items", "recruit", "stores", "summary"];
/** 보내기 검사에 걸린 칸이 있는 단계. */
const stepOfError = (k: string): StepKey =>
  k === "start" || k === "end"
    ? "schedule"
    : k === "items" || /^(prep|note|make)-/.test(k)
      ? "items"
      : k === "stores" || k === "minStores"
        ? "recruit"
        : "basic";

/** 오른쪽 "진행 방식" — 단계 이름 · 한 줄 설명(11-11 보기 쉽게 번호 단계로). */
/** 진행 방식 설명은 강조 없이 모두 같은 회색 글자(11-11 사용자 — 검정 → 짙은 회색 한 곳 → 그것도 뺌). */
const FLOW: [string, ReactNode][] = [
  [
    "검토 · 모집",
    <>
      admix 승인(영업일 약 {ADMIX_REVIEW_DAYS}일) 뒤 바로 매장 모집을 시작합니다.
    </>,
  ],
  [
    // 11-26 사용자: 선착순 대신 광고주가 직접 고른다 — 예전 "마감 뒤 … 제외 요청 · 예비 매장 미리 승인 …".
    "신청 매장 고르기",
    <>
      신청한 순서대로 보고 함께할 매장을 직접 고릅니다. 모집 중에도 고를 수 있습니다. 목표에 못 미치면 진행 방법을 고릅니다.
    </>,
  ],
  [
    "진행 확정 · 입금",
    // 11-17 사용자: "기획안 확정하기 전에 입금 날짜부터 정할 거야. 광고주는 admix와 입금 날짜를 협의해야 해" —
    // 예전 "매장 확정 뒤 진행 확정 → 계산서 발행 → 영업일 n일 안에 입금"에서 바꿈(이 문구만, 상세 일정 등은 그대로).
    <>
      입금 날짜는 기획안을 확정하기 전에 admix와 협의해 정합니다. 그 날짜까지 입금해 주시기 바랍니다. 기한을 넘기면 위약금이 생깁니다.
    </>,
  ],
  [
    "설치 · 진행",
    <>
      매장에 설치한 뒤 진행하고, 진행 중간에 중간 보고를 한 번 드립니다.
    </>,
  ],
  [
    "철수 · 결과 보고서",
    <>
      끝나면 철수하고 결과 보고서를 드립니다.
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
  minStores: "최소 집행 매장 수",
  stores: "최대 집행 매장 수",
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
  return `이 칸을 확인해 주시기 바랍니다 — ${names}${rest > 0 ? ` 외 ${rest}칸` : ""}`;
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
/** 매장 수 칸 — −/+ 단추 · 위아래 방향키로 하나씩, 칸 안에 "곳". 비우면 0(비워 둠). */
function CountInput({
  label,
  value,
  min = 1,
  invalid,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  invalid?: boolean;
  onChange: (n: number) => void;
}) {
  // 단위(곳)는 칸 오른쪽 바깥에.
  return (
    <NumberField
      aria-label={label}
      value={value || NaN}
      minValue={min}
      maxValue={MAX_STORES}
      step={1}
      isInvalid={invalid}
      onChange={(n) => onChange(Number.isFinite(n) ? Math.min(MAX_STORES, Math.max(0, Math.round(n))) : 0)}
      className="flex-row items-center gap-[6px] self-start"
    >
      {/* 칸 나눔(grid)을 버튼 폭과 맞춘다 — HeroUI 기본 40px 칸이면 + 쪽만 넓어 보인다. */}
      <NumberField.Group className="h-[36px] w-[108px] grid-cols-[34px_minmax(0,1fr)_34px] text-[14px] font-medium">
        <NumberField.DecrementButton className="w-[34px] [&_svg]:size-[13px]" />
        <NumberField.Input className="h-full min-w-0 flex-1 px-0 text-center text-[14px] font-medium [font-variant-numeric:normal]" />
        {/* +는 같은 크기면 −보다 커 보여 한 단계 작게. */}
        <NumberField.IncrementButton className="w-[34px] [&_svg]:size-[11px]" />
      </NumberField.Group>
      <span className="shrink-0 text-[13px] font-medium text-gray-700">곳</span>
    </NumberField>
  );
}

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
        <StepNum n={step} />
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

/** 흰 카드 위 툴팁 — 그림자를 filter 로 줘서 몸통 · 화살표가 한 윤곽으로 보인다(box-shadow 는 화살표에 안 묻는다). */
const TIP_LOOK = "pointer-events-none shadow-none [filter:drop-shadow(0_0_1px_rgb(0_0_0/0.22))_drop-shadow(0_6px_14px_rgb(0_0_0/0.1))]";

/**
 * 마우스를 올리면 짧은 설명을 띄우는 칸 — 터치는 올림이 없어 띄우지 않는다. tip 이 없으면 감싸기만 한다.
 * 고르는 칸(라디오)을 Tooltip.Trigger(role=button)로 감싸지 않으려고 triggerRef 로 붙인다.
 */
function HoverTip({ tip, children }: { tip?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  return (
    <div
      ref={ref}
      className="flex"
      onPointerEnter={(e) => tip && e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      {children}
      {tip && (
        <Tooltip isOpen={hover} onOpenChange={(o) => !o && setHover(false)} delay={0} closeDelay={0}>
          {/* 다른 화면 안내 툴팁(달력 · 잠긴 탭)과 같은 크기 · 여백에 어두운 바탕(gray 토큰이라 다크 모드에선 밝게 뒤집힌다 — 화살표도 같은 색).
              카드와 조금 떨어지게 offset 12(화살표 기본 7). */}
          <Tooltip.Content
            triggerRef={ref}
            placement="top"
            showArrow
            offset={12}
            className="pointer-events-none max-w-[240px] bg-gray-800 px-[10px] py-[7px] text-[12px] leading-[1.5] break-keep text-gray-50 [&_[data-slot=overlay-arrow]]:fill-gray-800 [&_[data-slot=overlay-arrow]]:stroke-transparent"
          >
            <Tooltip.Arrow />
            {tip}
          </Tooltip.Content>
        </Tooltip>
      )}
    </div>
  );
}

/**
 * 세부 구성 체크 하나 — 마우스를 올리면 오른쪽에 예시 사진 자리를 띄운다(사진은 아직 없어 자리만).
 * 터치는 올림이 없어 띄우지 않는다. 체크 상자를 Tooltip.Trigger(role=button)로 감싸지 않으려고 triggerRef 로 붙인다.
 */
function KindCheck({
  label,
  selected,
  onChange,
  preview = true,
}: {
  label: string;
  selected: boolean;
  onChange: (v: boolean) => void;
  /** 예시 사진 자리 툴팁 — 직접 입력 체크엔 없다. */
  preview?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [hover, setHover] = useState(false);
  return (
    <span
      ref={ref}
      className="inline-flex"
      onPointerEnter={(e) => preview && e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      {/* 고른 칩은 회색 바탕 + 회색 체크 + 진한 글자 — 보라는 기본안 칸에만(SOFT_ACCENT). */}
      <Checkbox isSelected={selected} onChange={onChange} className={cn(HEROUI_CHECKBOX_SCOPE, SOFT_ACCENT, "group flex")}>
        <Checkbox.Content
          className={cn(
            "h-[32px] cursor-pointer items-center gap-[6px] rounded-[12px] border px-[10px] transition-colors",
            selected ? "border-gray-300 bg-gray-100" : "border-gray-200 bg-surface hover:border-gray-300",
          )}
        >
          <Checkbox.Control className="size-[16px] border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <Label elementType="span" className="cursor-pointer text-[12px] font-semibold text-gray-500 group-data-[selected=true]:text-gray-900">
            {label}
          </Label>
        </Checkbox.Content>
      </Checkbox>
      <Tooltip isOpen={hover} onOpenChange={(o) => !o && setHover(false)} delay={0} closeDelay={0}>
        {/* 옆 체크를 가리므로 누름은 통과시킨다(마우스를 옮기면 바로 닫힌다). */}
        {/* showArrow 는 간격만 띄우고 화살표 모양은 Tooltip.Arrow 가 그린다. */}
        <Tooltip.Content triggerRef={ref} placement="right" showArrow className={cn(TIP_LOOK, "p-[8px]")}>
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

/** 기본안마다 아이콘 — 고르기 타일에서 한눈에 갈리게. */
const ITEM_ICON: Record<BaseItem, string> = {
  promo: "/icons/megaphone.svg",
  consumable: "/icons/stroke-sticker.svg",
  goods: "/icons/gift.svg",
  display: "/icons/box.svg",
  menu: "/icons/stroke-coffee.svg",
  space: "/icons/stroke-store.svg",
};

/** 고른 매장 카드 — 준비 기간(회색 판)과 다르게 흰 판 · 그림자, 아래 합계 줄은 회색 띠. */
const CART_CARD =
  "gap-[10px] overflow-hidden p-0 border-gray-200 bg-surface shadow-[0_10px_28px_-14px_rgba(17,17,26,0.22)] backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:hover:border-gray-100";

/**
 * 고른 매장 장바구니 — PC는 오른쪽 준비 기간 아래(지정 매장 단계), 좁은 화면은 매장 목록 위.
 * 금액은 고른 진행 기간의 가안(collabFee.ts, 모든 매장 같은 금액) — 기간을 아직 안 골랐으면 하루 기준.
 */
function PreferredCart({
  stores,
  days,
  period,
  onRemove,
  inline = false,
}: {
  stores: StoreRef[];
  days: number;
  /** 진행 기간 — 매장마다 기간 중 휴무일을 세어 금액에서 뺀다. */
  period?: { start: string; end: string };
  onRemove: (store: StoreRef) => void;
  /** 좁은 화면 — 단계 칸 안에 넣는다(카드 대신 회색 판). */
  inline?: boolean;
}) {
  // 매장마다 등급 하루 금액 × 영업일(진행 일수 − 기간 중 휴무일, 기간 할인), 등급 없는 매장은 금액 협의.
  const off = days ? feeOffFor(days) : 0;
  const closedDatesOf = (p: StoreRef) => (period ? closedDaysIn(p.closed, period.start, period.end) : []);
  const closedOf = (p: StoreRef) => closedDatesOf(p).length;
  const feeOf = (p: StoreRef) => (p.grade ? openPeriodFee(storeDayFee(p), days, closedOf(p)) : null);
  const negotiable = stores.filter((p) => !p.grade).length;
  const closedTotal = stores.reduce((a, p) => a + (p.grade ? closedOf(p) : 0), 0);
  const cut = stores.reduce(
    (a, p) => a + (p.grade ? periodFee(storeDayFee(p), days) - openPeriodFee(storeDayFee(p), days, closedOf(p)) : 0),
    0,
  );
  const sum = periodFee(stores.reduce((a, p) => a + storeDayFee(p), 0), days) - cut;
  const title = (
    <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
      <MaskIcon src="/icons/store.svg" className="size-[16px] text-gray-500" />
      고른 매장
      <span className="font-semibold text-gray-500">{stores.length}곳</span>
    </h2>
  );
  const sumText = (
    <span className="flex flex-col text-[12px] text-gray-600">
      {days ? `${days}일 기준` : "하루 기준"} · {stores.length}곳
      {closedTotal > 0 && <span>휴무 {closedTotal}일 제외</span>}
      {!days && <span className="text-[11px] font-medium text-gray-700">일정 선택 후 기간 금액</span>}
    </span>
  );
  // 합계 — 할인 적용은 금액 바로 위(무엇이 금액을 줄였는지 금액과 같이 읽히게).
  const total = (
    <span className="flex shrink-0 flex-col items-end gap-[6px]">
      {off > 0 && <b className="text-[12px] font-bold text-primary-600 dark:text-primary-300">{off}% 할인 적용</b>}
      <strong className="text-[20px] leading-none font-extrabold text-gray-900">{estimateText(sum, negotiable)}</strong>
    </span>
  );
  const rows = (
    <ul className={inline ? "flex flex-col gap-[6px]" : "flex flex-col divide-y divide-gray-100"}>
      {stores.map((p) => (
        <li
          key={p.id}
          className={cn(
            "flex flex-col gap-[8px]",
            inline ? "rounded-[14px] bg-surface py-[8px] pr-[4px] pl-[8px]" : "py-[10px] pr-[2px]",
          )}
        >
          <div className="flex items-center gap-[10px]">
            <StoreThumb store={p} className="size-[40px]" />
            <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
              <span className="flex min-w-0 items-center gap-[5px]">
                <GradeMark grade={p.grade} showEmpty />
                <b className="truncate text-[13px] font-semibold text-gray-900">{p.name}</b>
              </span>
              <span className="truncate text-[11px] text-gray-500">{p.area}</span>
              {/* 기간을 아직 안 골랐으면 쉬는 요일만(고르면 아래 진행 줄). */}
              {!(period && days) && closedLine(p.closed) && (
                <span className="truncate text-[11px] text-gray-500">{closedLine(p.closed)}</span>
              )}
            </span>
            {(() => {
              const fee = feeOf(p);
              const n = closedOf(p);
              return (
                <span className="flex shrink-0 flex-col items-end">
                  <span className={cn("text-[13px] font-bold", fee == null ? "text-gray-500" : "text-gray-900")}>
                    {fee == null ? "금액 협의" : wonText(fee)}
                  </span>
                  {fee != null && n > 0 && <span className="text-[11px] text-gray-500">휴무 {n}일 제외</span>}
                </span>
              );
            })()}
            <CloseButton aria-label={`${p.name} 빼기`} onPress={() => onRemove(p)} />
          </div>
          {/* 진행 줄 — 사진 칸만큼 들여 날마다 한 칸(휴무일은 빗금) · 휴무일을 뺀 진행 일수(쉬는 요일). */}
          {period && days ? (
            <div className="flex min-w-0 items-center gap-[8px] pr-[4px] pl-[50px] text-[11px] text-gray-500">
              <DayStrip start={period.start} end={period.end} closed={closedDatesOf(p)} className="w-[84px]" />
              {/* 쉬는 요일은 진행 일수에 붙여 괄호로 — 따로 띄우면 다른 정보처럼 읽힌다. */}
              <span className="min-w-0 truncate">
                <b className="font-semibold text-gray-800">{days - closedOf(p)}일 진행</b>
                {closedShortText(p.closed) && `(휴무 ${closedShortText(p.closed)})`}
              </span>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
  // 빈 칸 — 바탕 없이 점선 테두리.
  const empty = (
    <p className="rounded-[14px] border border-dashed border-gray-300 px-[12px] py-[16px] text-center text-[12px] break-keep text-gray-500">
      아직 고른 매장 없음
    </p>
  );
  if (inline)
    return (
      <div className="flex flex-col gap-[10px] rounded-[18px] bg-gray-100/70 p-[14px]">
        {title}
        {rows}
        <div className="flex items-end justify-between gap-[8px] border-t border-gray-200 pt-[10px]">
          {sumText}
          {total}
        </div>
      </div>
    );
  return (
    <PanelCard className={CART_CARD}>
      <div className="flex flex-col gap-[6px] px-[20px] pt-[18px] pb-[4px]">
        {title}
        {stores.length ? <ScrollShadow className="max-h-[320px] overflow-y-auto">{rows}</ScrollShadow> : <div className="pt-[4px] pb-[14px]">{empty}</div>}
      </div>
      {stores.length > 0 && (
        <div className="flex items-end justify-between gap-[8px] bg-gray-50 px-[20px] py-[14px] dark:bg-gray-100">
          {sumText}
          {total}
        </div>
      )}
    </PanelCard>
  );
}

/** 기본안 고르기 칸 하나 — 아이콘 · 이름 · 예시(휴대폰은 칸이 좁아 아이콘을 이름 위로). 아이콘은 고르기 전엔 회색, 고르면 보라 바탕 + 흰 아이콘. 고르면 옅은 보라 바탕 + 보라 테두리 · 체크(테두리는 ring — 새 UI 카드 유리 규칙이 border 를 지우지 않게). */
function ItemTile({ item, on, onChange }: { item: BaseItem; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Checkbox isSelected={on} onChange={onChange} className={cn(HEROUI_CHECKBOX_SCOPE, "group flex")}>
      {/* 올림 테두리는 안 고른 칸만 — 고른 칸은 올려도 보라 테두리 그대로. */}
      <Checkbox.Content
        className={cn(
          "relative flex h-full w-full cursor-pointer items-start gap-[10px] rounded-[16px] px-[12px] py-[12px] transition-[box-shadow,background-color] ring-inset max-sm:flex-col max-sm:gap-[8px]",
          // 테두리 없이 고르기 전 연한 회색 · 고르면 옅은 보라(일정 추천 칸과 같은 모양).
          on ? "bg-primary-100/70 dark:bg-primary-500/20" : "bg-gray-100 hover:bg-gray-200/70",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex size-[34px] shrink-0 items-center justify-center rounded-[11px] transition-colors",
            on ? "bg-primary-500 text-white" : "bg-surface text-gray-400",
          )}
        >
          <MaskIcon src={ITEM_ICON[item]} className="size-[18px]" />
        </span>
        {/* 오른쪽 체크 자리는 이름 줄만 비운다 — 예시는 그 아래까지 써서 한 줄에 들어가게. */}
        <span className="flex min-w-0 flex-col gap-[1px]">
          <Label className="cursor-pointer text-[14px] font-bold break-keep text-gray-900 sm:pr-[22px]">{ITEM_LABEL[item]}</Label>
          <span className="text-[12px] break-keep text-gray-500 sm:truncate" title={ITEM_HINT[item]}>
            {ITEM_HINT[item]}
          </span>
        </span>
        <Checkbox.Control className="absolute top-[12px] right-[12px] size-[18px] rounded-full border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

/** 준비 상태 짧은 이름 · 색 점 — 고른 기본안 줄의 탭. */
const PREP_DOT: Record<PrepKey, string> = { ready: "bg-emerald-500", made: "bg-amber-400", admix: "bg-primary-500" };
/**
 * 준비 상태 칸 아이콘 — 고른 칸만 색(어드민 제작 가능 확인 칸과 같은 방식).
 */
const PREP_ICON: Record<PrepKey, { svg: string; on: string }> = {
  ready: { svg: "/icons/stroke-square-check.svg", on: "group-data-[selected=true]:text-emerald-500" },
  made: { svg: "/icons/hammer.svg", on: "group-data-[selected=true]:text-amber-500" },
  admix: { svg: "/icons/palette.svg", on: "group-data-[selected=true]:text-primary-500" },
};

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
            <MaskIcon src={PREP_ICON[k].svg} className={cn("block size-[15px] text-gray-400", PREP_ICON[k].on)} />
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
  // 직접 입력 · 세부 설명은 체크하면 칸이 열린다(끄면 적은 것도 지운다). 적어 둔 게 있으면 켜 둔 채로, 설명 칸 오류면 펼친다.
  const [customOn, setCustomOn] = useState(() => !!detail.custom);
  const [focusCustom, setFocusCustom] = useState(false);
  const [noteOpen, setNoteOpen] = useState(() => !!detail.detail);
  const [focusNote, setFocusNote] = useState(false);
  const showNote = noteOpen || !!noteError;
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
          <KindCheck
            label="직접 입력"
            preview={false}
            selected={customOn}
            onChange={(v) => {
              setCustomOn(v);
              setFocusCustom(v);
              if (!v && detail.custom) onDetail({ custom: "" });
            }}
          />
        </div>
        {customOn && (
          // 곡률은 옆 세부 구성 칩과 같게(아래 세부 설명도) — 입력칸 공통 17px 규칙(globals.css)이 층 밖이라 style 로 덮는다.
          <Input
            aria-label={`${label} 세부 구성 직접 입력`}
            autoFocus={focusCustom}
            style={{ borderRadius: 12 }}
            className="h-[32px] min-w-[180px] flex-1 text-[13px]"
            value={detail.custom}
            maxLength={MAX_LEN.custom}
            placeholder={customPlaceholder}
            onChange={(e) => onDetail({ custom: e.target.value })}
          />
        )}
        {/* 세부 설명도 체크로 열고 닫는다 — 끄면 적은 설명도 지운다. */}
        <span className="ml-auto">
          <KindCheck
            label="세부 설명"
            preview={false}
            selected={showNote}
            onChange={(v) => {
              setNoteOpen(v);
              setFocusNote(v);
              if (!v && detail.detail) onDetail({ detail: "" });
            }}
          />
        </span>
      </div>
      {showNote && (
        <Input
          aria-label={`${label} 세부 설명`}
          aria-invalid={!!noteError}
          autoFocus={focusNote}
          style={{ borderRadius: 12 }}
          className="h-[36px] w-full text-[13px]"
          value={detail.detail}
          maxLength={MAX_LEN.note}
          placeholder={detailPlaceholder}
          onChange={(e) => onDetail({ detail: e.target.value })}
        />
      )}
      {noteError && (
        <span role="alert" className="text-[12px] font-semibold text-error">
          {noteError}
        </span>
      )}
      {extra}
    </li>
  );
}

export const INPUT = "h-[44px] rounded-[19px]";

/**
 * 기본안 안쪽 선택(준비 상태 · 제작 대행)은 바깥 보라와 구분되게 진한 회색으로(11-11).
 * HeroUI accent(--accent)와 프로젝트 accent(--app-accent, Radio 가 씀)를 이 안에서만 바꾼다. 회색은 다크에서 뒤집힌다.
 */
const NEUTRAL_ACCENT =
  "[--accent:var(--color-gray-800)] [--accent-hover:var(--color-gray-700)] [--accent-foreground:var(--color-gray-50)] [--app-accent:var(--color-gray-800)] [--app-accent-foreground:var(--color-gray-50)]";
/** 기본안 단계의 작은 체크(세부 구성 · 업종) — 보라는 기본안 칸에만 쓰고, 작은 체크는 중간 회색으로 가볍게. */
const SOFT_ACCENT =
  "[--accent:var(--color-gray-500)] [--accent-hover:var(--color-gray-400)] [--accent-foreground:var(--color-gray-50)] [--app-accent:var(--color-gray-500)] [--app-accent-foreground:var(--color-gray-50)]";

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
        등록한 브랜드 없음
        <Link href={ADV_BRANDS_NEW_HREF} className="text-[13px] font-semibold">
          내 브랜드에서 등록하기
        </Link>
      </p>
    );

  return (
    <Select
      aria-label="브랜드"
      placeholder="브랜드 선택"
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
              <span className="text-gray-400">브랜드 선택</span>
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
/** 오른쪽 요약 칸이 붙는 위치 — 위에 붙는 단계 줄(높이 약 53px) 아래, 화면 아래 여백. */
const ASIDE_TOP = 68;
const ASIDE_BOTTOM = 16;
/** 진행 기간 최소 일수(11-11 사용자) — 이보다 짧은 기간은 고를 수 없다. */
const MIN_PERIOD_DAYS = 3;

/** 매장 목록 · 고정한 매장 — 광고주는 매장 찾기 · 매장 고정 API, 어드민은 어드민 매장 목록(고정 없이 모든 공개 매장). */
export interface RequestFormSources {
  stores: Parameters<typeof refOfStore>[0][];
  storesLoading: boolean;
  /** 매장 찾기에서 고정한 매장(매체 ID, 최근에 고정한 순) — 지정 매장 목록 맨 위에. 어드민은 없음. */
  pinnedIds?: string[];
  /** 계정 담당자(068) — "계정 담당자와 같아요". */
  me: MeResponse | undefined;
  /** 예상 비용의 아직 정하지 않은 매장 등급 하루 금액(원) — 맨 앞 매장 유형의 금액. 없으면 기본 금액. */
  gradeFees?: GradeFees | null;
}

/** "브랜드/계정 담당자와 같아요"로 채울 값. */
export type ContactSource = { kind: "brand" | "account"; c: ContactFields } | null;

/** 어드민이 보내는 의뢰서 칸 — 브랜드 · 남길 말 · 첨부 유지는 어드민 화면이 정한다. */
export type AdminRequestFields = Omit<CollabRequestPayload, "brand_id" | "memo" | "keep_plan_file">;

/**
 * 어드민 의뢰서 작성(103, 2026-11-27 사용자: "광고주의 새 콜라보 의뢰 화면과 동일한 UI로") — 이 화면을 그대로 쓰고 아래만 바꾼다.
 * 브랜드 칸 자리에 광고주 고르기(advertiser), 담당자 · 브랜드는 모두 선택(같은 날 "다 필수 입력 말고, 선택 입력으로"),
 * "admix에 남길 말"은 없고, 고정 순서 없이 모든 공개 매장에서 고르고, 확인 창은 짧게, 보내기는 onSend.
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
  /** 정리 단계 "기본 정보" 맨 앞 줄 — 광고주 · 브랜드(이름표, 값). 값이 비면 "비워 둠". */
  summaryRows?: [string, string][];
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

/** 기간 글 — 해가 달라 연도가 붙어 길어지면 "~" 뒤에서만 줄을 바꾼다. */
function RangeText({ from, to }: { from: string; to: string }) {
  const [a, b] = mdwRange(from, to).split(" ~ ");
  return (
    <>
      <span className="whitespace-nowrap">{a} ~</span> <span className="whitespace-nowrap">{b}</span>
    </>
  );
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
  // 단계 — 지금 단계(steps 의 자리)와 넘긴 방향(밀려 들어오는 쪽, 처음엔 0이라 움직이지 않는다).
  const steps = STEPS;
  const lastStep = steps.length - 1;
  /** 단계 번호(1부터). */
  const no = (k: StepKey) => steps.indexOf(k) + 1;
  const [step, setStep] = useState(0);
  const [stepDir, setStepDir] = useState(0);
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
        title: editing ? "고치던 내용이 있습니다" : "작성 중인 내용이 있습니다",
        description: editing
          ? "지금 나가면 고친 내용이 사라집니다.\n그래도 나가시겠습니까?"
          : "지금 나가면 적은 내용이 사라집니다.\n그래도 나가시겠습니까?",
        cancelText: "계속 작성하기",
        confirmText: "나가기",
        kind: "나가기",
        kindIcon: "/icons/exit.svg",
      }),
    { interceptLinks: true },
  );
  const planFileInput = useRef<HTMLInputElement>(null);
  // 업종별 추천 — 관리자가 콜라보 의뢰 메뉴에서 고친다. 업종은 의뢰서에 저장하지 않는다.
  const { data: industryPresets = [] } = useIndustryPresets();
  // 업종별 추천 칩이 넘칠 때 마우스 휠(세로)로도 좌우로 넘긴다 — 넘치지 않으면 페이지 스크롤 그대로.
  const industryScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = industryScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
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
  /** 전부 admix 제작 맡기기 스위치 — 켜 두면 지금 · 앞으로 고르는 기본안이 모두 admix 제작. admix 제작 포함 일정이면 늘 켜진 것으로 본다. */
  const [allAdmixOn, setAllAdmixOn] = useState(() => d.items.length > 0 && d.items.every((i) => !!d.itemPrep?.[i]?.byAdmix));
  const autoAdmix = allAdmixOn || mode === "make";
  /** 추가 기획(선택)은 접어 두고 버튼으로 연다 — 적어 둔 게 있으면 펼친다. */
  const [planOpen, setPlanOpen] = useState(() => !!(d.extraPlan || d.extraPlanFile));
  // 진행 일수 — 기간을 골랐으면 그 일수를 보이고, 고치면 끝날을 옮긴다. 기간이 없을 땐 추천에 쓸 값(처음 14일).
  const [days, setDays] = useState(DEFAULT_PERIOD_DAYS);
  // 매장 모집 단계 예상 비용의 나머지 매장 등급(랜덤 · 전부 · 직접 고른 칸) — 처음엔 비어 있고, 단계를 오가도 그대로.
  const [gradeSim, setGradeSim] = useState<GradeSim>({});
  // 기본안 세부 구성 · 직접 입력 · 세부 설명 — 칸 값은 여기, 서버로 보낼 글은 d.itemNotes(noteOf)에 같이 적는다.
  const [details, setDetails] = useState<Partial<Record<BaseItem, ItemDetail>>>({});
  const detailFor = (i: BaseItem) => details[i] ?? detailOf(i, d.itemNotes[i] ?? "");
  const setDetail = (i: BaseItem, patch: Partial<ItemDetail>) => {
    const next = { ...detailFor(i), ...patch };
    setDetails((m) => ({ ...m, [i]: next }));
    setD((x) => ({ ...x, itemNotes: { ...x.itemNotes, [i]: noteOf(next) } }));
    setErrors((e) => ({ ...e, [`note-${i}`]: undefined }));
  };

  // 목표 매장 수를 비웠으면 계산은 기본값(10곳, 지정 매장이 더 많으면 그 수)으로 — 보낼 때도 이 값으로 채운다.
  const target = d.targetStores || Math.max(DEFAULT_TARGET, d.preferred.length);
  // 일정 계산용 — 목표를 비웠으면 설치 1일부터(scheduleStoresOf).
  const dd: AdvCollab = { ...d, targetStores: scheduleStoresOf(d) };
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
  // 직접 적은 담당자를 고른 브랜드 담당자로 저장(내 브랜드에 없는 브랜드면 새로 등록). 저장한 값 그대로면 버튼 자리에 체크.
  const saveBrand = useSaveBrand();
  const [savedContactKey, setSavedContactKey] = useState<string | null>(null);
  const brandName = d.brand.trim();
  const brandTarget = brands.find((b) => b.name === brandName);
  const contactNow = { name: contact.name.trim(), phone: contact.phone, role: contact.role.trim() };
  const contactKey = JSON.stringify([brandName, contactNow.name, contactNow.phone, contactNow.role]);
  const showSaveContact =
    !admin && !contact.same && !!brandName && !!contactNow.name && isValidPhone(contactNow.phone) && !!contactNow.role;
  const contactSaved =
    savedContactKey === contactKey ||
    (!!brandTarget &&
      (brandTarget.contactName ?? "").trim() === contactNow.name &&
      (brandTarget.contactPhone ?? "").replace(/\D/g, "") === contactNow.phone &&
      roleOf(brandTarget.contactDept) === contactNow.role);
  const saveContactToBrand = () => {
    const key = contactKey;
    // 다른 사람으로 바꾸면 예전 담당자의 직함 · 이메일이 남지 않게 같이 비운다.
    const otherPerson = !!brandTarget?.contactName && brandTarget.contactName.trim() !== contactNow.name;
    const fields = {
      contact_name: contactNow.name,
      contact_phone: contactNow.phone,
      contact_dept: contactNow.role,
      ...(otherPerson ? { contact_title: null, contact_email: null } : {}),
    };
    saveBrand.mutate(
      brandTarget
        ? { id: brandTarget.id, payload: fields }
        : { payload: { name: brandName, image_url: d.brandImage ?? null, ...fields } },
      {
        onSuccess: () => setSavedContactKey(key),
        onError: (err) => say(extractApiError(err) || "브랜드 담당자로 저장하지 못했습니다. 잠시 뒤 다시 눌러 주시기 바랍니다."),
      },
    );
  };
  // 짧은 코스가 남아 있으면 그것도 권한다(이미 7일이면 늦추라고만).
  const laterHint = d.course === "standard" ? "늦추거나 7일 모집 코스를 골라 주시기 바랍니다" : "늦춰 주시기 바랍니다";
  // 진행 기간 일수 — 날짜가 없거나 거꾸로면 0(날짜 칸 옆에 "-").
  const len = d.startDate && d.endDate && d.endDate >= d.startDate ? periodDays(d.startDate, d.endDate) : 0;
  // 예상 비용 — 지정 매장 등급 + 나머지 등급 예시(매장 모집 단계에서 보인 값), 확인 창 · 보내는 값도 같은 계산.
  // 고른 매장 등급 · 금액은 지금 매장 값으로(관리자가 매장 유형 금액을 바꾸면 바로 따라감).
  const preferred = withLiveFees(d.preferred, sources.stores);
  // 진행 기간 — 지정 매장 휴무일을 세어 금액에서 뺀다.
  const period = len ? { start: d.startDate, end: d.endDate } : undefined;
  const est = gradeEstimateOf(preferred, target, gradeSim, len, sources.gradeFees, period);
  const estimateFor = (x: AdvCollab) =>
    gradeEstimateOf(
      withLiveFees(x.preferred, sources.stores),
      x.targetStores,
      gradeSim,
      x.startDate && x.endDate ? periodDays(x.startDate, x.endDate) : 0,
      sources.gradeFees,
      x.startDate && x.endDate ? { start: x.startDate, end: x.endDate } : undefined,
    );
  // 지정 희망 매장에서 빼기 — 장바구니 X · 매장 목록 체크 해제가 같이 쓴다.
  const removePreferred = (store: StoreRef) => {
    set("preferred", d.preferred.filter((x) => x.id !== store.id));
    if (!editing && !admin) advActions.removeFromCart(store.id);
  };

  // 고를 수 있는 첫날 — 7일 코스 · 지금 목표 매장 수의 설치 일수로(목표를 늘리면 하루씩 늦어질 수 있다).
  const earliestStart = earliestRequestStart(PREVIEW_TODAY, dd.targetStores);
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
    setErrors((e) => ({ ...e, start: undefined, end: undefined, ...(m === "make" ? prepErrorsCleared(d.items) : {}) }));
  };
  /** 목표 매장 수 — 설치가 길어져 14일 코스로 모자라면 7일로 바꾼다. 일정 추천을 골라 두었으면 그 추천을 다시 센다. */
  const changeTarget = (targetStores: number) => {
    setD((x) => {
      const next = { ...x, targetStores };
      if (mode !== "direct") return withPresetDates(next, mode, len || days);
      const fit = { ...next, targetStores: scheduleStoresOf(next) };
      return next.startDate && next.endDate && next.course === "standard" && !courseFits(fit, "standard") ? { ...next, course: "rush" } : next;
    });
    setErrors((x) => ({ ...x, stores: undefined, minStores: undefined }));
  };
  /** 진행 일수를 고치면 시작일은 두고 끝날만 옮긴다. */
  const applyDays = (n: number) => {
    setDays(n);
    if (!d.startDate) return;
    setD((x) => (x.startDate ? { ...x, endDate: addDays(x.startDate, n - 1) } : x));
    setErrors((e) => ({ ...e, start: undefined, end: undefined }));
  };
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
        minReason: "admix 검토 · 매장 모집 · 확정 · 준비 · 설치 기간이 필요합니다.",
        minDays: MIN_PERIOD_DAYS,
        // 기간을 고르면 모집 코스를 맞춘다 — 14일로 모자라면 7일, 여유가 있으면 다시 기본값 14일(11-16 사용자).
        // 달력에서 고르면 직접 선택 — 진행 일수도 고른 기간으로.
        onChange: (startDate, endDate) => {
          setD((x) => {
            const next = { ...x, startDate, endDate };
            const fit = { ...next, targetStores: scheduleStoresOf(next) };
            return { ...next, course: courseFits(fit, "standard") ? "standard" : "rush" };
          });
          setMode("direct");
          setDays(periodDays(startDate, endDate));
          setErrors((x) => ({ ...x, start: undefined, end: undefined }));
        },
      }}
    />
  );
  // 단계 줄이 위 가장자리에 붙었는지 — 붙은 동안은 위가 각진 매달린 모양.
  const stepTopRef = useRef<HTMLDivElement>(null);
  const [barStuck, setBarStuck] = useState(false);
  useEffect(() => {
    const el = stepTopRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => setBarStuck(!e.isIntersecting && e.boundingClientRect.bottom <= (e.rootBounds?.top ?? 0) + 1),
      { root: scrollerOf(el), threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // PC — 본문이 짧은 단계도 화면 높이까지 늘려 아래 이전 · 다음 줄이 늘 화면 바닥에 오게.
  // 스크롤하는 곳의 보이는 높이에서 이 틀 위쪽 위치와 아래쪽 바깥 여백을 뺀 만큼을 min-height 로.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const sc = scrollerOf(el);
    const wide = window.matchMedia("(min-width: 640px)");
    let frame = 0;
    const fit = () => {
      if (!wide.matches) {
        el.style.minHeight = "";
        return;
      }
      let below = 0;
      for (let a = el.parentElement; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        below += parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
        if (a === sc || a === document.body) break;
      }
      const top = sc
        ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientTop + sc.scrollTop
        : el.getBoundingClientRect().top + window.scrollY;
      const view = sc ? sc.clientHeight : window.innerHeight;
      el.style.minHeight = `${Math.max(0, Math.floor(view - top - below))}px`;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    const ro = new ResizeObserver(schedule);
    if (sc) ro.observe(sc);
    window.addEventListener("resize", schedule);
    wide.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("resize", schedule);
      wide.removeEventListener("change", schedule);
    };
  }, []);
  // 아래 줄이 본문 위에 떠 있는지(본문 끝이 화면 아래로 넘친 동안) — 떠 있을 때만 바탕 · 윗선.
  const navEndRef = useRef<HTMLDivElement>(null);
  const [navStuck, setNavStuck] = useState(false);
  useEffect(() => {
    const el = navEndRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNavStuck(!e.isIntersecting && e.boundingClientRect.top > (e.rootBounds?.bottom ?? 0) - 1), {
      root: scrollerOf(el),
      threshold: 0,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const goStep = (n: number) => {
    if (n === step) return;
    setStepDir(n > step ? 1 : -1);
    setStep(n);
    // 내려와 있었으면 새 단계의 처음부터 보이게.
    if (barStuck) stepTopRef.current?.scrollIntoView({ block: "start" });
  };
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

  const validate = () => {
    // 어드민은 광고주 · 브랜드를 어드민 화면이 검사하고(필수), 담당자는 비워도 된다(11-27 사용자) — 적은 전화번호는 형식만 본다.
    const e: Partial<Record<ErrorKey, string>> = admin ? { ...admin.validate() } : {};
    if (!admin && !d.brand.trim()) e.brand = "브랜드를 골라 주시기 바랍니다.";
    // 광고주는 필수 칸을 비워 보내도 된다 — 비운 칸은 추천 값으로 채워 보내고 admix가 기획안에서 정한다(fillBlanks).
    // 여기선 적은 값의 형식 · 범위만 본다. 관리자가 쓰는 의뢰서는 예전처럼 다 채운다.
    if (admin && !d.title.trim()) e.title = "캠페인명을 적어 주시기 바랍니다.";
    if (contact.phone && !isValidPhone(contact.phone)) e.contactPhone = "전화번호를 9~11자리 숫자로 적어 주시기 바랍니다.";
    if (admin) {
      if (!d.items.length) e.items = "콜라보 기본안을 하나 이상 골라 주시기 바랍니다.";
      for (const i of d.items) {
        if (!d.itemPrep?.[i]) e[`prep-${i}`] = `${ITEM_LABEL[i]} 준비 상태를 골라 주시기 바랍니다.`;
        if (d.itemPrep?.[i]?.byAdmix && makeChecks[i]?.status === "hard" && !makeChecks[i]?.note?.trim())
          e[`make-${i}`] = "제작이 어려운 이유를 적어 주시기 바랍니다.";
      }
      if (!hasPeriod) e.start = "진행 기간을 골라 주시기 바랍니다.";
      if (!d.targetStores) e.stores = "최대 집행 매장 수를 적어 주시기 바랍니다.";
    }
    if (hasPeriod) {
      if (d.startDate <= PREVIEW_TODAY) e.start = "시작일은 오늘 뒤로 골라 주시기 바랍니다.";
      else if (tooSoon) e.start = `모집 · 준비 기간이 부족합니다. ${mdw(plan.earliest)} 이후로 ${laterHint}.`;
      if (d.endDate < d.startDate) e.end = "종료일은 시작일과 같거나 뒤여야 합니다.";
      else if (periodDays(d.startDate, d.endDate) < MIN_PERIOD_DAYS) e.end = `진행 기간은 최소 ${MIN_PERIOD_DAYS}일입니다.`;
    }
    if (d.minStores && d.targetStores && d.minStores > d.targetStores)
      e.minStores = "최소 집행 매장 수는 최대 집행 매장 수와 같거나 적어야 합니다.";
    else if (d.preferred.length > target) e.stores = `지정 희망 매장(${d.preferred.length}곳)보다 목표가 적습니다.`;
    setErrors(e);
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
    // 기간은 목표를 채우기 전에 센다 — 목표를 비웠으면 화면 일정처럼 설치 1일부터(scheduleStoresOf).
    if (!hasPeriod) x = withPresetDates(x, makeItems(x).length ? "make" : "relaxed", days);
    if (!x.targetStores) {
      left.push("stores");
      x.targetStores = target;
    }
    if (!x.minStores) {
      left.push("minStores");
      x.minStores = 1;
    }
    if (!hasPeriod) left.push("period");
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
      goStep(Math.min(...Object.keys(e).map((k) => steps.indexOf(stepOfError(k)))));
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
    // 일정은 화면과 같게 — 목표를 비워 기본값으로 채웠으면 설치는 비운 때처럼 센다.
    const pl = requestPlanPreviewOf({ ...next, targetStores: scheduleStoresOf({ ...next, targetStores: d.targetStores }) });
    const ps = pl.s;
    const pe = estimateFor(next);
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
      say("브랜드를 다시 골라 주시기 바랍니다.");
      return;
    }
    const ex = estimateFor(x);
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
      estimateAvg: ex.avg,
      estimateTotal: ex.total,
      estimateNegotiable: ex.negotiable,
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
        say(extractApiError(err) || "의뢰서를 올리지 못했습니다. 잠시 뒤 다시 올려 주시기 바랍니다.");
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
      say(editing ? "고친 의뢰를 다시 보냈습니다. admix가 검토합니다." : "의뢰를 보냈습니다. admix가 검토하고 알려 드립니다.");
      // 보냈으니 묻지 않고 상세로 — 쌓아 둔 확인용 기록 자리를 바꿔 이동한다.
      setSent(true);
      void leave(advCollabHref(done.id), { force: true });
    } catch (err) {
      say(extractApiError(err) || "의뢰를 보내지 못했습니다. 잠시 뒤 다시 보내 주시기 바랍니다.");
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
        on && autoAdmix ? { ...x.itemPrep, [i]: PREP_OF.admix } : x.itemPrep,
      ),
    );
    setErrors((e) => ({ ...e, items: undefined, start: undefined, ...(on ? {} : { [`note-${i}`]: undefined, [`prep-${i}`]: undefined }) }));
  };
  // 다른 준비 상태로 바꾸면 전부 admix 제작이 풀린다 — admix 제작 포함 일정이면 더는 그 추천이 아니다(기간은 그대로).
  const setPrep = (i: BaseItem, next: ItemPrep) => {
    setD((x) => withPrep(x, x.items, { ...x.itemPrep, [i]: next }));
    if (!next.byAdmix) {
      setAllAdmixOn(false);
      if (mode === "make") setMode("direct");
    }
    setErrors((e) => ({ ...e, [`prep-${i}`]: undefined, start: undefined }));
  };
  /** 전부 admix 제작 맡기기 — 켜면 고른 기본안을 모두 admix 제작으로, 끄면 그대로 두고 앞으로 고르는 것만 풀린다. */
  const setAllAdmix = (on: boolean) => {
    setAllAdmixOn(on);
    if (!on) {
      if (mode === "make") setMode("direct");
      return;
    }
    setD((x) => withPrep(x, x.items, { ...x.itemPrep, ...admixPrepOf(x.items) }));
    setErrors((e) => ({ ...e, start: undefined, ...prepErrorsCleared(d.items) }));
  };
  /** 업종별 추천 — 그 업종에 어울리는 기본안으로 바꿔 고른다(적어 둔 세부 내용은 남는다). */
  const applyIndustry = (items: BaseItem[]) => {
    setD((x) => {
      const picked = ITEMS.filter((i) => items.includes(i));
      return withPrep(x, picked, autoAdmix ? { ...x.itemPrep, ...admixPrepOf(picked) } : x.itemPrep);
    });
    setErrors((e) => ({ ...e, items: undefined, start: undefined }));
  };
  /** 기본안 고른 것 초기화 — 적어 둔 세부 내용은 남는다(다시 고르면 그대로). */
  const resetItems = () => {
    setD((x) => withPrep(x, [], x.itemPrep));
    setErrors((e) => ({ ...e, items: undefined, start: undefined, ...prepErrorsCleared(d.items) }));
  };
  const industry =
    industryPresets.find((p) => p.items.length === d.items.length && p.items.every((i) => d.items.includes(i)))?.id ?? null;

  const pickPlanFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // 같은 파일을 다시 골라도 바뀌게
    if (!file) return;
    if (file.size > PLAN_FILE_MAX) {
      say("20MB 이하 파일만 올릴 수 있습니다.");
      return;
    }
    set("extraPlanFile", { name: file.name, size: file.size });
    setPlanFile(file);
  };


  /*
   * 일정 단계 — 석 달 달력에서 시작일 → 끝날을 눌러 고르고, 고르면 모집 · 검토 · 준비 · 설치 · 철수까지 칠해진다.
   * 위에 일정 추천(고르면 그 일정으로 기간을 채운다), 제목 줄 오른쪽에 진행 일수(고치면 끝날을 옮긴다).
   * 고른 기간 글은 오른쪽 준비 기간 카드의 "진행 기간" 줄에 있다.
   */
  const calCard = (
    <PanelCard className={cn("gap-[14px] p-[16px] sm:p-[20px]", (errors.start ?? errors.end) && "border-error hover:border-error")}>
      <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
        <h2 className="flex items-center gap-[8px] text-[16px] font-bold text-gray-900">
          <StepNum n={no("schedule")} />
          진행 기간 · 예상 일정
          <span className="-ml-[6px] text-danger">*</span>
        </h2>
        {/* 일정 추천 카드 넷이 한 줄을 다 쓰게 진행 일수는 제목 줄 오른쪽에. */}
        {/* 숫자 칸 — 위아래 방향키 · −/+ 단추로 하루씩, 직접 적으면 나갈 때 최소 일수보다 작지 않게 맞춘다(비우면 그대로). */}
        <NumberField
          value={len || days}
          minValue={MIN_PERIOD_DAYS}
          step={1}
          onChange={(n) => Number.isFinite(n) && applyDays(Math.max(MIN_PERIOD_DAYS, n))}
          className="ml-auto flex-row items-center gap-[8px]"
        >
          <Label className="text-[13px] font-semibold text-gray-700">진행 일수</Label>
          {/* 칸 나눔(grid)을 버튼 폭과 맞춘다 — HeroUI 기본 40px 칸이면 + 쪽만 넓어 보인다. */}
          <NumberField.Group style={{ borderRadius: 12 }} className="h-[34px] w-[100px] grid-cols-[30px_minmax(0,1fr)_30px] text-[13px] font-medium">
            <NumberField.DecrementButton className="w-[30px] [&_svg]:size-[13px]" />
            <NumberField.Input className="h-full min-w-0 flex-1 px-0 text-center text-[13px] font-medium [font-variant-numeric:normal]" />
            {/* +는 같은 크기면 −보다 커 보여 한 단계 작게. */}
            <NumberField.IncrementButton className="w-[30px] [&_svg]:size-[11px]" />
          </NumberField.Group>
          {/* 단위(일)는 칸 오른쪽 바깥에. */}
          <span className="-ml-[2px] shrink-0 text-[13px] font-medium text-gray-700">일</span>
        </NumberField>
      </div>
      {/* 일정 추천 — 네 칸(휴대폰 · 좁으면 2×2): 이름 · 시작일(굵게) · 모집 코스. 안 고른 칸은 테두리 없이 아주 연한 회색,
          고른 칸은 옅은 보라. data-schedule-presets 는 새 UI 카드 유리 규칙 제외용. */}
      <div className="flex flex-col gap-[6px]">
        {/* 추천에 없는 일정도 협의할 수 있다는 안내 — 이름 줄 오른쪽에 작게(높이를 늘리지 않게). */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
          <span className="text-[13px] font-semibold text-gray-700">일정 추천</span>
          {!admin && (
            <p className="text-[12px] break-keep text-gray-500">
              원하는 일정은 협의할 수 있습니다. 문의{" "}
              <a href={`tel:${PHONE}`} className="font-semibold text-gray-700 underline-offset-2 hover:underline">
                {PHONE}
              </a>
            </p>
          )}
        </div>
        <RadioGroup
          aria-label="일정 추천"
          data-schedule-presets
          orientation="horizontal"
          value={mode}
          onChange={(v) => pickMode(v as ScheduleMode)}
          className="grid grid-cols-2 gap-[6px] md:grid-cols-4"
        >
          {SCHEDULE_MODES.map((m) => {
            const p = m === "direct" ? null : SCHEDULE_PRESET[m];
            return (
              <HoverTip key={m} tip={p?.tip}>
                <Radio value={m} className="group mt-0 w-full">
                  <Radio.Content
                    className={cn(
                      "flex h-full w-full cursor-pointer flex-col items-start gap-[1px] rounded-[14px] px-[12px] pt-[8px] pb-[9px] transition-[background-color,box-shadow] ring-inset",
                      // 테두리 없이 — 고르기 전 아주 연한 회색, 고르면 옅은 보라.
                      mode === m
                        ? "bg-primary-100/70 dark:bg-primary-500/20"
                        : "bg-gray-50 group-data-[focus-visible=true]:bg-gray-100 data-[hovered=true]:bg-gray-100",
                    )}
                  >
                    <Radio.Control className="hidden">
                      <Radio.Indicator />
                    </Radio.Control>
                    <span className="text-gray-400 transition-colors group-data-[selected=true]:text-primary-600 dark:group-data-[selected=true]:text-primary-300">
                      <Label className="cursor-pointer text-[12px] font-semibold whitespace-nowrap text-inherit">{p ? p.label : "직접 선택"}</Label>
                    </span>
                    <span className="text-[15px] font-bold text-gray-600 transition-colors group-data-[selected=true]:text-gray-900">
                      {p ? `${mdw(presetStart(p.course, p.prep, dd.targetStores))} 시작` : "달력에서 고르기"}
                    </span>
                    {/* admix 제작 포함을 고르면 셋째 줄(모집 코스) 자리에 "기본안 모두 admix 제작" 흰 칩(회색 테두리). 칸 높이는 그대로. */}
                    {m === "make" && mode === "make" ? (
                      <Chip size="sm" variant="soft" className="mt-[1px] h-[18px] gap-[3px] border border-gray-200 bg-surface px-[6px] text-[11px] font-semibold whitespace-nowrap text-gray-700">
                        <Palette aria-hidden className="size-[11px] shrink-0" strokeWidth={2.4} />
                        기본안 모두 admix 제작
                      </Chip>
                    ) : (
                      <span className="text-[11px] leading-[19px] text-gray-400 group-data-[selected=true]:text-gray-600">
                        {p ? `${COURSE[p.course].label} 모집 코스` : "원하는 날짜로"}
                      </span>
                    )}
                  </Radio.Content>
                </Radio>
              </HoverTip>
            );
          })}
        </RadioGroup>
      </div>
      {calendar}
      {(errors.start ?? errors.end) && (
        <span role="alert" className="-mt-[6px] text-[12px] font-semibold text-error">
          {errors.start ?? errors.end}
        </span>
      )}
    </PanelCard>
  );
  // admix 제작을 하나라도 고르면 제작비 안내 — 콜라보 비용(매장 금액)과 따로 든다. 관리자 작성 화면은 뺀다.
  const makeFeeNote = !admin && admixMakeItems(d).length > 0;
  const prepCard = (
    <PanelCard className="gap-[10px] p-[18px] sm:p-[20px] border-gray-200 bg-gray-100/50 backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:bg-gray-100 dark:hover:border-gray-100">
      <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
        <MaskIcon src="/icons/calendar.svg" className="size-[16px] text-gray-500" />
        {/* "예상 일정"에서 이름 바꿈(11-16 사용자 "준비 기간? 뭐 이런 걸로") — 일정은 맨 위 달력이 보여 주고, 여기는 기간 · 준비 기간 · 빠듯함 안내. */}
        준비 기간
      </h2>
      {!hasPeriod && (
        <p className="rounded-[14px] bg-surface px-[12px] py-[14px] text-center text-[13px] break-keep text-gray-600">
          달력에서 진행 기간을 골라 주시기 바랍니다.
        </p>
      )}
      {/* 고른 진행 기간 — 달력은 맨 위로 옮겼다(11-16 사용자, 석 달 보기 · 달력에서 바로 고르기 · 위에 고정). */}
      {hasPeriod && (
        <p className="flex items-center justify-between gap-[8px] rounded-[14px] bg-surface px-[12px] py-[10px]">
          <span className="shrink-0 text-[13px] font-semibold whitespace-nowrap text-gray-700">진행 기간</span>
          {/* 일수는 위 고정 줄과 같은 회색 칩(12-01 사용자 "준비 기간 카드도 Chip으로 맞춰줘"). */}
          <span className="flex min-w-0 items-center gap-[6px] text-right text-[13px] font-bold text-gray-900">
            <span className="min-w-0">
              <RangeText from={d.startDate} to={d.endDate} />
            </span>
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
          시작일이 너무 가깝습니다 — {mdw(plan.earliest)} 이후로 {laterHint}.
        </p>
      )}
      {/* 제작(직접 · admix 대행)은 막지 않고 알려만 — 20영업일(MAKE_DAYS, 11-16)보다 짧으면 늦추기를 권하고, 그대로 진행하면
          책임은 광고주에게 있다는 걸 부드럽고 짧게(11-11 사용자). admix 대행 + 14영업일 이하면 협의 문장을 더한다(11-16). */}
      {tightStart && <TightNote start={tightStart} admixTalk={admixTalk} />}
      {makeFeeNote && steps[step] !== "items" && (
        <p className="px-[2px] text-[12px] leading-[1.5] break-keep text-gray-500">
          admix 제작은 콜라보 비용과 별도로 제작비가 발생합니다. 견적은 기획안에서 안내합니다.
        </p>
      )}
    </PanelCard>
  );
  /** 매장 설치 안내 — 매장 모집 단계에서만, 최대(목표) 매장 수로 설치 일수를 센다. 모양은 고른 매장 카드와 같게(흰 판 · 아래 회색 띠). */
  const installCard = (
    <PanelCard className={CART_CARD}>
      <div className="flex flex-col gap-[4px] px-[20px] pt-[18px] pb-[6px]">
        <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
          <MaskIcon src="/icons/brush.svg" className="size-[16px] text-gray-500" />
          매장 설치
        </h2>
        <dl className="flex flex-col divide-y divide-gray-100 text-[12px] text-gray-600">
          <div className="flex justify-between gap-[8px] py-[9px]">
            <dt>설치 기준</dt>
            <dd className="font-medium text-gray-800">{STORES_PER_INSTALL_DAY}곳당 1일</dd>
          </div>
          <div className="flex justify-between gap-[8px] py-[9px]">
            <dt>admix가 하는 일</dt>
            <dd className="font-medium text-gray-800">매장 직접 방문 · 물품 설치</dd>
          </div>
        </dl>
      </div>
      <div className="flex items-center justify-between gap-[8px] bg-gray-50 px-[20px] py-[14px] dark:bg-gray-100">
        <span className="text-[12px] text-gray-600">설치 일정</span>
        <strong aria-live="polite" className="text-[14px] font-bold text-gray-900">
          콜라보 시작 전 {installDays(dd.targetStores)}일
        </strong>
      </div>
    </PanelCard>
  );
  /** 고른 기본안 — 기본안 단계에서만, 준비 기간 아래(매장 설치 카드와 같은 모양). 준비 상태 · 세부 구성 · 설명까지. */
  const madeByAdmix = admixMakeItems(d).length;
  const itemsCard = (
    <PanelCard className={CART_CARD}>
      <div className="flex flex-col gap-[4px] px-[20px] pt-[18px] pb-[6px]">
        <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
          <MaskIcon src="/icons/box.svg" className="size-[16px] text-gray-500" />
          콜라보 기본안
        </h2>
        {d.items.length ? (
          <ul className="flex flex-col divide-y divide-gray-100">
            {d.items.map((i) => {
              const k = prepKeyOf(d.itemPrep?.[i]);
              const x = detailFor(i);
              const parts = [...x.kinds, x.custom.trim()].filter(Boolean).join(", ");
              const desc = x.detail.trim();
              return (
                <li key={i} className="flex flex-col gap-[3px] py-[9px]">
                  <span className="flex items-center justify-between gap-[8px]">
                    <b className="min-w-0 truncate text-[13px] font-semibold text-gray-900">{ITEM_LABEL[i]}</b>
                    {k ? (
                      <span className="flex shrink-0 items-center gap-[5px] text-[12px] font-medium text-gray-800">
                        <span aria-hidden className={cn("size-[6px] rounded-full", PREP_DOT[k])} />
                        {PREP_SHORT[k]}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[12px] text-gray-400">준비 상태 미정</span>
                    )}
                  </span>
                  {(parts || desc) && (
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[8px] gap-y-[1px] text-[12px] leading-[1.5]">
                      {parts && (
                        <>
                          <dt className="text-gray-400">구성</dt>
                          <dd className="break-keep text-gray-700">{parts}</dd>
                        </>
                      )}
                      {desc && (
                        <>
                          <dt className="text-gray-400">설명</dt>
                          <dd className="break-keep whitespace-pre-line text-gray-700">{desc}</dd>
                        </>
                      )}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-[9px] text-[12px] break-keep text-gray-500">
            고른 기본안이 없습니다.{!admin && " 비워 두면 admix가 정합니다."}
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-[8px] bg-gray-50 px-[20px] py-[14px] dark:bg-gray-100">
        <span className="text-[12px] text-gray-600">{madeByAdmix ? "admix 제작" : "고른 기본안"}</span>
        <strong aria-live="polite" className="text-[14px] font-bold text-gray-900">
          {madeByAdmix ? `${madeByAdmix}개, 제작비 별도` : `${d.items.length}개`}
        </strong>
      </div>
    </PanelCard>
  );
  /** 보낸 뒤 진행 방식 — 오른쪽 칸(관리자 작성) · 정리 단계가 같이 쓴다. */
  const flowBody = (
    <>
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
    </>
  );

  // 단계 줄 표시 — 적은 게 있는 단계는 초록 체크, 보내기 검사에 걸린 칸이 있는 단계는 빨간 번호.
  // 매장 모집은 필수 칸인 목표(최대 집행) 매장 수를 적었을 때만 체크 — 코스 · 최소 매장 수만 고른 건 치지 않는다.
  const entered: Record<StepKey, boolean> = {
    schedule: hasPeriod,
    basic: !!(d.title.trim() || d.summary.trim()) || anyContact(contact),
    items: d.items.length > 0 || !!d.extraPlan?.trim() || !!d.extraPlanFile,
    recruit: d.targetStores > 0,
    stores: d.preferred.length > 0,
    summary: false,
  };
  const stepDone = steps.map((k) => entered[k]);
  const stepErr = steps.map((key) => Object.entries(errors).some(([k, v]) => v && stepOfError(k) === key));
  /** 단계 한 장 — 지금 단계만 보이고, 넘기면 넘긴 쪽에서 밀려 들어온다. 숨긴 단계도 그대로 두어 적던 값 · 달력 위치가 남는다. */
  const pane = (key: StepKey, node: ReactNode) => (
    <div
      data-request-pane
      hidden={steps[step] !== key}
      className={cn(
        "flex min-w-0 flex-col gap-[16px]",
        stepDir !== 0 && "animate-in duration-300 ease-out fade-in motion-reduce:animate-none",
        stepDir > 0 ? "slide-in-from-right-8" : "slide-in-from-left-8",
      )}
    >
      {node}
    </div>
  );

  // 위 단계 줄 — 번호 · 이름을 선으로 이은 단계 표시. 눌러 바로 가고, 오른쪽 의뢰 보내기는 어느 단계에서든 누를 수 있다.
  // 잇는 선은 늘 회색, 지금 단계는 먹색 네모 + 옅은 테, 적은 게 있는 단계는 초록 체크. 위에 붙으면 흰 바탕 + 그림자.
  const stepBar = (
    <>
      {/* 붙었을 때 위에 여백 — 단계 줄 위 여백(pt)만큼 기준 점도 같이 올린다(보이는 자리는 그대로). */}
      <div ref={stepTopRef} aria-hidden className="-mt-[12px] -mb-[16px] h-px" />
      <div
        className={cn(
          "sticky top-0 z-20 -mx-[12px] flex items-center gap-[12px] px-[12px] pt-[18px] pb-[6px] transition-[background-color,box-shadow]",
          barStuck && "rounded-b-[18px] bg-surface/90 shadow-[0_14px_24px_-14px_rgba(0,0,0,0.22)] backdrop-blur-md",
        )}
      >
        <nav aria-label="의뢰서 단계" className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
          {/* 휴대폰은 버튼 여백이 작아 지금 단계 네모의 테가 잘리지 않게 왼쪽을 조금 띄운다. */}
          <ol className="flex w-full min-w-max items-center max-sm:pl-[2px]">
            {steps.map((key, i) => {
              const cur = step === i;
              const label = STEP_LABEL[key];
              return (
                <li key={key} className={cn("flex items-center", i > 0 && "flex-1")}>
                  {i > 0 && (
                    <span aria-hidden className="mx-[2px] h-[2px] min-w-[4px] flex-1 rounded-full bg-gray-200 sm:mx-[6px] sm:min-w-[12px]" />
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${i + 1}단계 ${label}`}
                    aria-current={cur ? "step" : undefined}
                    onPress={() => goStep(i)}
                    className={cn(
                      "h-[36px] min-w-0 gap-[8px] rounded-[12px] px-[6px] text-[13px] font-semibold max-sm:gap-[5px] max-sm:px-[1px]",
                      cur ? "font-bold text-gray-900" : stepErr[i] ? "text-error" : stepDone[i] ? "text-gray-700" : "text-gray-400",
                    )}
                  >
                    {/* 번호는 square-check 와 같은 둥근 네모, 적은 게 있으면 초록 square-check. */}
                    {!cur && !stepErr[i] && stepDone[i] ? (
                      <MaskIcon src="/icons/square-check.svg" className="size-[22px] shrink-0 text-emerald-500 max-sm:size-[20px]" />
                    ) : (
                      <span
                        className={cn(
                          "flex size-[22px] shrink-0 items-center justify-center rounded-[7px] text-[11px] leading-none font-bold transition-shadow max-sm:size-[20px] max-sm:rounded-[6px]",
                          cur
                            ? "bg-gray-900 text-gray-50 ring-[3px] ring-gray-200"
                            : stepErr[i]
                              ? "bg-error-bg text-error"
                              : "bg-surface text-gray-400 ring-[1.5px] ring-gray-200 ring-inset",
                        )}
                      >
                        {i + 1}
                      </span>
                    )}
                    <span className={cn("whitespace-nowrap", !cur && "max-sm:hidden")}>{label}</span>
                  </Button>
                </li>
              );
            })}
          </ol>
        </nav>
        <Button
          onPress={() => void submit()}
          isPending={sending}
          className="h-[38px] shrink-0 rounded-[14px] px-[14px] text-[13px] font-bold max-sm:px-[12px]"
        >
          <MaskIcon src={SEND_ICON} className="size-[15px]" />
          {/* 휴대폰은 단계가 한 줄에 다 들어가게 "보내기" · "올리기"만. */}
          <span>
            <span className="max-sm:hidden">{admin ? "의뢰서 " : editing ? "다시 " : "의뢰 "}</span>
            {admin ? "올리기" : "보내기"}
          </span>
        </Button>
      </div>
    </>
  );

  // 단계 아래 이전 · 다음 — 마지막(정리)에선 다음 대신 의뢰 보내기.
  // 단계마다 같은 자리 — PC는 화면 아래에 붙고(본문이 짧아도 아래로 밀어 둔다), 본문만 그 위에서 스크롤한다.
  const stepNav = (
    <div
      {...CALL_FAB_AVOID}
      className={cn(
        // 위아래 여백 없이 버튼만 — 본문이 그만큼 넓다. 아래에 붙으면 바닥에서 10px 띄우고, 위아래 10px 를 흰 그림자로 채워
        // 숨 쉴 틈 + 위 구분선(1px 회색 그림자)을 그린다(높이를 바꾸면 붙음 판정이 흔들려서 여백 대신 그림자).
        "z-20 mt-auto flex items-center gap-[8px] transition-[background-color,box-shadow] sm:sticky sm:bottom-[10px]",
        navStuck &&
          "sm:bg-surface sm:shadow-[0_-10px_0_0_var(--color-surface),0_-11px_0_0_var(--color-gray-200),0_10px_0_0_var(--color-surface)]",
      )}
    >
      {step > 0 && (
        <Button variant="ghost" onPress={() => goStep(step - 1)} className="group/prev h-[40px] gap-[6px] rounded-[17px] px-[14px] text-[15px] font-semibold text-gray-600">
          <ChevronLeft className="size-[16px] transition-transform duration-200 group-hover/prev:-translate-x-[3px]" />
          {/* 다음 단추처럼 이전 단계 이름을 적는다. */}
          {STEP_LABEL[steps[step - 1]]}
        </Button>
      )}
      {step < lastStep ? (
        // 다음 단계 이름 + 화살표 — 바탕 없이 글자만.
        <Button
          variant="ghost"
          onPress={() => goStep(step + 1)}
          className="group/next ml-auto h-[40px] gap-[6px] rounded-[17px] px-[14px] text-[15px] font-bold text-gray-900"
        >
          {STEP_LABEL[steps[step + 1]]}
          {/* 화살표엔 동그란 바탕. 마우스를 올리면 화살표가 오른쪽으로 살짝. */}
          <span className="flex size-[26px] items-center justify-center rounded-full bg-(--color-default) transition-colors in-data-[hovered=true]:bg-(--color-default-hover)">
            <ArrowRight className="size-[16px] transition-transform duration-200 group-hover/next:translate-x-[3px]" />
          </span>
        </Button>
      ) : (
        <Button onPress={() => void submit()} isPending={sending} className="ml-auto h-[40px] rounded-[17px] px-[18px] text-[15px] font-bold">
          <MaskIcon src={SEND_ICON} className="size-[16px]" />
          {admin ? "의뢰서 올리기" : editing ? "고친 의뢰 다시 보내기" : "의뢰 보내기"}
        </Button>
      )}
    </div>
  );

  // 정리 단계 — 단계마다 적은 값(비운 칸은 회색 "비워 둠", 선택 칸은 "없음")과 그 단계로 가는 수정.
  const blank = (t = "비워 둠") => <span className="text-gray-400">{t}</span>;
  const contactText = [contact.name.trim(), contact.phone && formatPhoneInput(contact.phone), contact.role.trim()].filter(Boolean).join(" / ");
  const extraPlanText = d.extraPlan?.trim();
  const summary: [StepKey, [string, ReactNode][]][] = [
    [
      "schedule",
      [
        [
          "진행 기간",
          hasPeriod ? (
            <span className="flex flex-wrap items-center gap-[6px]">
              {mdwRange(d.startDate, d.endDate)}
              <Chip size="sm" variant="soft">
                {len}일
              </Chip>
              {mode !== "direct" && (
                <Chip size="sm" variant="soft">
                  {SCHEDULE_PRESET[mode].label}
                </Chip>
              )}
            </span>
          ) : (
            blank()
          ),
        ],
        // 정리 단계엔 오른쪽 준비 기간 칸 대신 여기에 — 진행 기간을 비웠으면 회색 안내.
        ["준비 기간", hasPeriod ? `확정 후 영업일 ${Math.max(0, plan.prep)}일` : blank("진행 기간에 따라 결정")],
      ],
    ],
    [
      "basic",
      [
        // 관리자는 광고주 · 브랜드를 어드민 화면이 들고 있어 그 줄을 받는다.
        ...(admin ? (admin.summaryRows ?? []).map(([k, v]): [string, ReactNode] => [k, v || blank()]) : [["브랜드", d.brand.trim() || blank()] as [string, ReactNode]]),
        ["캠페인명", d.title.trim() || blank()],
        ["한 줄 소개", d.summary.trim() || blank("없음")],
        ["콜라보 담당자", contactText || blank()],
      ],
    ],
    [
      "items",
      [
        [
          "기본안",
          d.items.length ? (
            <span className="flex flex-col gap-[2px]">
              {d.items.map((i) => {
                const k = prepKeyOf(d.itemPrep?.[i]);
                return (
                  <span key={i} className="flex flex-wrap items-center gap-x-[8px]">
                    {ITEM_LABEL[i]}
                    {k ? (
                      <span className="flex items-center gap-[4px] text-[12px] text-gray-500">
                        <span aria-hidden className={cn("size-[6px] rounded-full", PREP_DOT[k])} />
                        {PREP_SHORT[k]}
                      </span>
                    ) : (
                      <span className="text-[12px] text-gray-400">준비 상태 비워 둠</span>
                    )}
                  </span>
                );
              })}
            </span>
          ) : (
            blank()
          ),
        ],
        // admix 제작을 고르면 제작비가 따로 든다는 줄 — 보내기 전에 한 번 더 보이게.
        ...(admixMakeItems(d).length
          ? [
              [
                "제작비",
                <span key="make" className="font-semibold text-gray-900">
                  admix 제작 {admixMakeItems(d).length}개 · 콜라보 비용과 별도 발생
                </span>,
              ] as [string, ReactNode],
            ]
          : []),
        [
          "추가 기획",
          extraPlanText || d.extraPlanFile ? (
            <span className="flex flex-col gap-[2px]">
              {extraPlanText && <span className="line-clamp-2 whitespace-pre-line">{extraPlanText}</span>}
              {d.extraPlanFile && <span className="text-[12px] text-gray-500">첨부 · {d.extraPlanFile.name}</span>}
            </span>
          ) : (
            blank("없음")
          ),
        ],
      ],
    ],
    [
      "recruit",
      [
        ["모집 코스", `${COURSE[d.course].label} 모집 코스`],
        ["최소 집행 매장 수", d.minStores ? `${d.minStores}곳` : blank()],
        ["최대 집행 매장 수", d.targetStores ? `${d.targetStores}곳` : blank()],
      ],
    ],
    ["stores", [["지정 희망 매장", d.preferred.length ? d.preferred.map((p) => p.name).join(", ") : blank("없음")]]],
  ];
  const summaryCard = (
    <Section
      step={steps.length}
      title="의뢰 정리"
      description={
        // 기본안 설명처럼 한 단계 진하게, 짧게 두 마디.
        <span className="text-[13px] font-medium text-gray-700">
          {admin ? "내용 확인 후 올리기" : "내용 확인 후 보내기"}
          {!admin && (
            <>
              <span aria-hidden className="mx-[6px] text-gray-300">
                ·
              </span>
              비운 칸은 admix가 채움
            </>
          )}
        </span>
      }
    >
      {/* 단계마다 한 줄 — 넓으면 단계 이름 | 내용 | 수정, 좁으면 이름 · 수정 아래로 내용. 위에서 아래로 읽는다. */}
      <ol className="flex flex-col divide-y divide-gray-200 border-y border-gray-200">
        {summary
          .filter(([key]) => steps.includes(key))
          .map(([key, rows]) => (
            <li
              key={key}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-[16px] gap-y-[6px] py-[12px] sm:grid-cols-[120px_minmax(0,1fr)_auto] sm:items-start"
            >
              <b className="col-start-1 row-start-1 text-[14px] leading-[20px] font-bold text-gray-900">
                {no(key)}. {STEP_LABEL[key]}
              </b>
              <dl className="col-span-2 row-start-2 grid grid-cols-[116px_minmax(0,1fr)] gap-x-[10px] gap-y-[4px] text-[13px] leading-[20px] sm:col-span-1 sm:col-start-2 sm:row-start-1">
                {rows.map(([k, v]) => (
                  <Fragment key={k}>
                    <dt className="text-gray-500">{k}</dt>
                    <dd className="min-w-0 break-keep text-gray-900">{v}</dd>
                  </Fragment>
                ))}
              </dl>
              {/* 그 단계로 되돌아간다는 뜻으로 글자 앞에 왼쪽 화살표. */}
              <Button
                size="sm"
                variant="ghost"
                onPress={() => goStep(steps.indexOf(key))}
                className="col-start-2 row-start-1 -my-[4px] h-[28px] min-w-0 gap-[3px] rounded-[10px] px-[8px] text-[12px] font-semibold text-gray-500 sm:col-start-3"
              >
                <ArrowLeft aria-hidden className="size-[13px]" />
                수정
              </Button>
            </li>
          ))}
      </ol>
      {/* admix에 남길 말 — 따로 단계 없이 정리를 보고 마지막에 적는다(선택). 관리자 의뢰서엔 없다. */}
      {!admin && (
        <Field label="admix에 남길 말 (선택)" className="mt-[12px]">
          <TextArea
            aria-label="admix에 남길 말"
            rows={2}
            className="resize-none rounded-[19px]"
            value={d.memo ?? ""}
            maxLength={MAX_LEN.memo}
            placeholder={maxText(MAX_LEN.memo)}
            onChange={(e) => set("memo", e.target.value)}
          />
        </Field>
      )}
      {/* 좁은 화면은 오른쪽 요약 칸이 없어서 준비 기간을 여기에(예상 비용은 매장 모집 단계에서만). */}
      {hasPeriod && (
        <div className="flex flex-col gap-[8px] rounded-[16px] bg-gray-50 px-[14px] py-[12px] lg:hidden">
          <p className="flex items-baseline justify-between gap-[8px]">
            <span className="text-[13px] font-semibold text-gray-700">
              확정 후 준비 기간 <span className="text-[12px] font-medium text-gray-600">(영업일)</span>
            </span>
            <strong className="text-[15px] leading-none font-bold text-gray-900">{Math.max(0, plan.prep)}일</strong>
          </p>
        </div>
      )}
      {/* PC는 오른쪽 칸에 — 정리 칸만 본문에 남겨 스크롤 없이 보이게. */}
      <div className="flex flex-col gap-[12px] rounded-[16px] bg-gray-50 px-[14px] py-[14px] lg:hidden">
        <h3 className="text-[14px] font-bold text-gray-900">{admin ? "올린 뒤에는 이렇게 진행됩니다" : "보낸 뒤에는 이렇게 진행됩니다"}</h3>
        {flowBody}
      </div>
    </Section>
  );

  return (
    <div ref={rootRef} className="flex flex-col gap-[16px]">
      {/* 뒤로가기 · 제목 · 빈 칸 안내를 한 줄에 — 첫 단계가 스크롤 없이 한 화면에 들어가게. 안내는 오른쪽에 작게, 합니다체. */}
      <div className="flex flex-wrap items-center gap-x-[6px] gap-y-[4px]">
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label="뒤로가기"
          onPress={() => (admin ? void leave(admin.backHref) : router.back())}
          className="-ml-[8px] size-[36px] min-w-0 rounded-[12px] text-gray-600"
        >
          <ArrowLeft className="size-[20px]" />
        </Button>
        <h1 className="text-[22px] font-bold text-gray-900 sm:text-[24px]">{admin ? "의뢰서 작성" : editing ? "의뢰 고치기" : "새 콜라보 의뢰"}</h1>
        {!admin && (
          <p className="ml-auto text-right text-[12px] break-keep text-gray-500 max-sm:w-full max-sm:text-left">
            <span className="text-danger">*</span> <span className="font-medium text-gray-700">필수 칸을 비워 보내도 됩니다.</span> 비운 칸은 admix가 채워 기획안으로 전달합니다.
          </p>
        )}
      </div>
      {d.reviewNote && (
        <p className="rounded-[18px] bg-error-bg/70 px-[16px] py-[12px] text-[14px] break-keep text-error ring-1 ring-red-200 ring-inset dark:ring-red-900/60">
          <b>admix 보완 요청</b> · {d.reviewNote}
        </p>
      )}
      {stepBar}
      <div className="grid flex-1 items-start gap-[16px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="relative flex min-w-0 flex-col gap-[16px] self-stretch">
          {/* 본문 끝 — 화면 안에 보이면 아래 줄이 제자리(떠 있지 않음). */}
          <div ref={navEndRef} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px" />
          {pane(
            "schedule",
            <>
              {calCard}
              {/* 좁은 화면은 오른쪽 요약 칸이 없어서 준비 기간 · 빠듯함 안내를 달력 아래에. */}
              <div className="lg:hidden">{prepCard}</div>
            </>,
          )}
          {pane(
            "basic",
            <Section step={no("basic")} title="콜라보 기본 정보">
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
                  <div className="flex min-h-[32px] items-center gap-[8px]">
                    <h3 className="text-[14px] font-bold text-gray-900">콜라보 담당자</h3>
                    {showSaveContact &&
                      (contactSaved ? (
                        <span
                          role="status"
                          className="ml-auto flex h-[32px] items-center gap-[6px] rounded-[12px] bg-emerald-50 px-[12px] text-[13px] font-semibold text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300"
                        >
                          <MaskIcon src="/icons/square-check.svg" className="size-[15px] shrink-0" />
                          브랜드 담당자로 저장 완료
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          isPending={saveBrand.isPending}
                          onPress={saveContactToBrand}
                          className="ml-auto h-[32px] rounded-[12px] px-[12px] text-[13px] font-semibold"
                        >
                          브랜드 담당자로 저장하기
                        </Button>
                      ))}
                  </div>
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
                        {admin || contactSource?.kind === "brand" ? "브랜드 담당자와 동일" : "계정 담당자와 동일"}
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
            </Section>,
          )}

          {/* 제목 옆에 "1개 이상 선택"(11-11 사용자) — 진행 기간의 "최소 3일"과 같은 모양. 광고주는 안 골라도 된다(admix가 정한다). */}
          {pane(
            "items",
            <Section
              step={no("items")}
              title="콜라보 기본안"
              hint={admin ? "1개 이상 선택" : undefined}
              description={
                // 고르기 전에 꼭 알아야 할 것 — 테두리 한 줄 안에 칸을 세로선으로 나눠, 칸마다 작은 이름 위 · 값 아래.
                <span className="mt-[10px] inline-flex max-w-full overflow-hidden rounded-[14px] border border-gray-200">
                  {[
                    ["할 수 있는 기본안", "매장마다 다름"],
                    ...(admin ? [] : [["admix 제작 기간", `영업일 약 ${MAKE_DAYS}일`]]),
                  ].map(([k, v], i) => (
                    <span
                      key={k}
                      className={cn(
                        "flex min-w-0 flex-col gap-[1px] px-[14px] py-[8px]",
                        i > 0 && "border-l border-gray-200",
                      )}
                    >
                      <span className="text-[11px] font-medium whitespace-nowrap text-gray-500">{k}</span>
                      <b className="text-[13px] font-semibold whitespace-nowrap text-gray-900">{v}</b>
                    </span>
                  ))}
                </span>
              }
              action={
                // 켜 두면 지금 고른 기본안과 앞으로 고르는 기본안이 모두 admix 제작 — 다른 준비 상태를 고르면 꺼진다.
                <HoverTip tip={admin ? undefined : "고른 기본안을 모두 admix가 제작합니다. 제작비와 제작 가능 여부는 기획안에서 안내합니다."}>
                  <Switch
                    size="sm"
                    isSelected={autoAdmix}
                    onChange={setAllAdmix}
                    className="[--switch-control-bg-checked:var(--color-primary)] [--switch-control-bg-checked-hover:var(--color-primary-600)]"
                  >
                    <Switch.Content className="gap-[8px]">
                      <span className="text-[13px] font-semibold whitespace-nowrap text-gray-700">전부 admix 제작 맡기기</span>
                      <Switch.Control>
                        {/* 켜져도 손잡이는 흰색 — 테마 기본은 진한 색이라 검게 보인다. */}
                        <Switch.Thumb className="bg-surface!" />
                      </Switch.Control>
                    </Switch.Content>
                  </Switch>
                </HoverTip>
              }
            >
              {/* 업종별 추천 — 누르면 어울리는 기본안을 골라 준다. 지금 고른 기본안이 그 묶음과 같으면 그 칩이 골라진 모양. */}
              {/* 추천이 많으면 칩만 좌우로 넘긴다(마우스 휠도 가로로) — 초기화는 오른쪽 끝에 고정.
                  추천이 없으면 이름표 · 칩만 숨긴다(넘기는 칸은 휠 effect 가 붙어 있어 남긴다). */}
              <div className="flex items-center gap-[10px]">
                {industryPresets.length > 0 && (
                  <span className="shrink-0 text-[14px] font-bold text-gray-900">업종별 추천</span>
                )}
                <div ref={industryScrollRef} className="min-w-0 flex-1 overflow-x-auto p-[2px] [scrollbar-width:none]">
                {industryPresets.length > 0 && (
                <RadioGroup
                  aria-label="업종별 추천"
                  orientation="horizontal"
                  value={industry}
                  onChange={(v) => {
                    const p = industryPresets.find((x) => x.id === v);
                    if (p) applyIndustry(p.items);
                  }}
                  className={cn(NEUTRAL_ACCENT, "flex w-max flex-nowrap gap-[8px]")}
                >
                  {industryPresets.map((p) => (
                    <Radio key={p.id} value={p.id} className="group mt-0">
                      {/* 고른 칩은 회색 바탕 + 체크(세부 구성 칩과 같은 모양) — 테두리 색만 바뀌면 잘 구분되지 않는다.
                          고른 칩은 bg-surface · border-gray-200 을 빼야 새 UI 카드 유리 규칙(테두리 지움)이 붙지 않는다. */}
                      <Radio.Content
                        className={cn(
                          "flex h-[30px] cursor-pointer items-center gap-[4px] rounded-[11px] border transition-colors",
                          industry === p.id ? "border-gray-300 bg-gray-100 pr-[12px] pl-[9px]" : "border-gray-200 bg-surface px-[12px] data-[hovered=true]:border-gray-300",
                        )}
                      >
                        <Radio.Control className="hidden">
                          <Radio.Indicator />
                        </Radio.Control>
                        <Check aria-hidden className="hidden size-[14px] text-gray-700 group-data-[selected=true]:block" strokeWidth={3} />
                        {/* 글자 색은 안쪽 span 에 — Label 자체 색은 HeroUI 기본 색이 덮는다. */}
                        <Label className="cursor-pointer">
                          <span className="text-[13px] font-semibold text-gray-800 group-data-[selected=true]:text-gray-900">{p.label}</span>
                        </Label>
                      </Radio.Content>
                    </Radio>
                  ))}
                </RadioGroup>
                )}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={!d.items.length}
                  onPress={resetItems}
                  className="h-[28px] min-w-0 shrink-0 gap-[4px] rounded-[10px] px-[8px] text-[12px] font-semibold text-gray-500"
                >
                  <RotateCcw aria-hidden className="size-[13px]" strokeWidth={2.2} />
                  초기화
                </Button>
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
                  {/* admix 제작을 하나라도 고르면 제작비 안내 — PC는 오른쪽 준비 기간 칸 아래(prepCard), 좁은 화면만 여기. */}
                  {makeFeeNote && (
                    <p className="text-[12px] leading-[1.5] break-keep text-gray-500 lg:hidden">
                      admix 제작은 콜라보 비용과 별도로 제작비가 발생합니다. 견적은 기획안에서 안내합니다.
                    </p>
                  )}
                </div>
              ) : (
                <p className="rounded-[16px] border border-dashed border-gray-200 px-[14px] py-[14px] text-center text-[13px] break-keep text-gray-400">
                  고른 기본안이 여기에 나옵니다.{!admin && " 비워 두면 admix가 정합니다."}
                </p>
              )}
              <div className="flex flex-col gap-[8px] border-t border-gray-100 pt-[14px]">
                <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-[13px]">
                  {planOpen ? (
                    <span className="font-semibold text-gray-700">추가 기획 (선택)</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setPlanOpen(true)}
                      className="-ml-[10px] h-[32px] min-w-0 gap-[4px] rounded-[12px] px-[10px] text-[13px] font-semibold text-gray-700"
                    >
                      <Plus aria-hidden className="size-[14px]" strokeWidth={2.4} />
                      추가 기획 적기 (선택)
                    </Button>
                  )}
                  <b className="ml-auto font-bold text-gray-900">
                    추가 기획은{" "}
                    <mark className="rounded-[6px] bg-primary-50 px-[5px] py-[1px] text-primary-600 dark:bg-primary-500/20 dark:text-primary-300">
                      협의 후 결정
                    </mark>
                  </b>
                  {/* 취소 — 적은 글 · 첨부를 지우고 접는다. */}
                  {planOpen && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => {
                        setPlanOpen(false);
                        setD((x) => ({ ...x, extraPlan: "", extraPlanFile: undefined }));
                        setPlanFile(null);
                      }}
                      className="-mr-[8px] h-[28px] min-w-0 rounded-[10px] px-[8px] text-[12px] font-semibold text-gray-500"
                    >
                      취소
                    </Button>
                  )}
                </div>
                {planOpen && (
                  <>
                <TextArea
                  aria-label="추가 기획"
                  autoFocus={!d.extraPlan && !d.extraPlanFile}
                  rows={3}
                  className="resize-none rounded-[19px]"
                  value={d.extraPlan ?? ""}
                  maxLength={MAX_LEN.extraPlan}
                  placeholder={`원하는 기획이나 디자인을 자유롭게 적어 주시기 바랍니다. (${maxText(MAX_LEN.extraPlan)})`}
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
                  </>
                )}
              </div>
            </Section>,
          )}

          {pane(
            "recruit",
            <Section step={no("recruit")} title="매장 모집">
              <div className="grid gap-[14px] sm:grid-cols-2">
                {/* 고른 시작일이 14일 코스로는 모자라면 14일을 막고 7일만(11-16 사용자). */}
                <Field
                  label="모집 코스"
                  className="sm:col-span-2"
                  hint={standardOk ? undefined : "시작일이 가까워 7일 코스로만 모집 가능"}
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
                        {/* 고르기 모양은 일정 추천과 같게 — 동그라미 · 테두리 없이 안 고른 칸은 아주 연한 회색, 고른 칸은 옅은 보라. */}
                        <Radio.Content
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-[10px] rounded-[14px] px-[12px] pt-[8px] pb-[9px] transition-[background-color,box-shadow] ring-inset group-data-[disabled=true]:cursor-not-allowed",
                            d.course === k
                              ? "bg-primary-100/70 dark:bg-primary-500/20"
                              : "bg-gray-50 group-data-[focus-visible=true]:bg-gray-100 data-[hovered=true]:bg-gray-100",
                          )}
                        >
                          <Radio.Control className="hidden">
                            <Radio.Indicator />
                          </Radio.Control>
                          <div className="flex min-w-0 flex-col">
                            <Label className="cursor-pointer text-[14px] font-semibold text-gray-900 group-data-[selected=true]:text-primary-700 dark:group-data-[selected=true]:text-primary-200">{COURSE[k].label}</Label>
                            {/* "· 매장 확정 24시간"은 뺐다(11-11 사용자). */}
                            <span className="text-[12px] text-gray-500">{COURSE[k].detail}</span>
                          </div>
                        </Radio.Content>
                      </Radio>
                    ))}
                  </RadioGroup>
                </Field>
                {/* 최대(목표)만 필수, 최소는 따로 선택(비우면 admix가 정한다). 최소 → 최대 순으로 한 줄에 붙여 둔다. */}
                <div className="flex flex-wrap items-start gap-x-[32px] gap-y-[14px] sm:col-span-2">
                  <Field label="최소 집행 매장 수" error={errors.minStores}>
                    <CountInput
                      label="최소 집행 매장 수"
                      value={d.minStores}
                      invalid={!!errors.minStores}
                      // 최대보다 많아지면 최대도 같이 올린다.
                      onChange={(n) => {
                        set("minStores", n, "minStores");
                        if (n && d.targetStores && n > d.targetStores) changeTarget(n);
                      }}
                    />
                  </Field>
                  <Field label="최대 집행 매장 수" required error={errors.stores}>
                    {/* 최소 아래로는 내려가지 않는다(적고 나가면 최소로). 비운 채로 두면 admix가 정한다. */}
                    <CountInput label="최대 집행 매장 수" value={d.targetStores} min={Math.max(1, d.minStores)} invalid={!!errors.stores} onChange={changeTarget} />
                  </Field>
                </div>
                {/* 예상 비용 — 구분선 아래, 최대 집행 매장 수를 적어야 그 수만큼 칸이 나온다(그 전엔 안내만). */}
                <GradeCostEstimate
                  count={d.targetStores}
                  days={len}
                  preferred={preferred}
                  base={sources.gradeFees}
                  sim={gradeSim}
                  onChange={setGradeSim}
                  makeExtra={admixMakeItems(d).length > 0}
                  period={period}
                />
                {/* 매장 설치(목표 매장 수로 설치 기간, 5곳당 1일)는 PC는 오른쪽 칸에, 좁은 화면은 오른쪽 칸이 없어 여기에. */}
                <div className="sm:col-span-2 lg:hidden">{installCard}</div>
              </div>
            </Section>,
          )}

          {pane(
            "stores",
            <Section
              step={no("stores")}
              title="지정 희망 매장"
              description={
                // 여기서 다 고르는 게 아니라는 안내를 먼저(기본안 설명처럼 한 단계 진하게), 매장이 거절할 수 있다는 안내는 밑줄.
                <>
                  <span className="block text-[13px] font-medium text-gray-700">
                    고른 매장엔 admix가 먼저 연락합니다. 비워 두면 모집 때 신청한 매장 중에서 고릅니다.
                  </span>
                  <span className="underline decoration-gray-400 underline-offset-[3px]">
                    매장 사정에 따라 함께하지 못할 수도 있습니다.
                  </span>
                </>
              }
            >
              {/* 고른 매장 장바구니 — PC는 오른쪽 준비 기간 아래, 좁은 화면(오른쪽 칸 없음)은 여기 목록 위. */}
              {d.preferred.length > 0 && (
                <div className="lg:hidden">
                  <PreferredCart inline stores={preferred} days={len} period={period} onRemove={removePreferred} />
                </div>
              )}
              {/* 매장 목록 — 검색 · 매장 유형 · 지역 · 등급, 매장 찾기에서 고정한 매장이 맨 위. */}
              <div>
                <PreferredStoreBrowser
                  stores={sources.stores}
                  loading={sources.storesLoading}
                  pinnedIds={sources.pinnedIds}
                  picked={d.preferred}
                  showInfo={!admin}
                  onToggle={(store, on) =>
                    on ? set("preferred", [...d.preferred, store], "stores") : removePreferred(store)
                  }
                />
              </div>
            </Section>,
          )}

          {pane("summary", summaryCard)}
          {stepNav}
        </div>

        {/* 오른쪽 요약 카드 — 왼쪽 입력 카드(흰 유리)와 구분되게 밝은 회색 바탕(11-12 사용자, 옅은 보라 → 회색 → "좀 더 밝게" gray-100 반투명 + 연한 회색 테두리), 안의 작은 상자 · 달력은 흰 바탕. */}
        {/* 스크롤하면 따라 내려온다(11-16 사용자 "이것도 고정되게 해줘") — 위 기간 줄 아래(ASIDE_TOP)에 붙고,
            화면보다 길면 내릴 땐 끝(의뢰 보내기)까지, 올릴 땐 처음(준비 기간)까지 먼저 보인 뒤 붙는다(asideRef 효과). PC 두 칸일 때만. */}
        <aside
          ref={asideRef}
          className="flex flex-col gap-[16px] max-lg:hidden lg:sticky"
          style={{ top: ASIDE_TOP }}
        >
          {/* 정리 단계는 준비 기간을 정리 칸에 두고, 그 자리에 보낸 뒤 진행 순서. */}
          {steps[step] !== "summary" && prepCard}
          {/* 지정 매장 단계 — 준비 기간 아래 고른 매장 장바구니. */}
          {steps[step] === "stores" && (
            <PreferredCart stores={preferred} days={len} period={period} onRemove={removePreferred} />
          )}
          {/* 기본안 단계 — 준비 기간 아래 고른 기본안. */}
          {steps[step] === "items" && itemsCard}
          {/* 매장 모집 단계 — 준비 기간 아래 매장 설치(예상 비용은 본문에). */}
          {steps[step] === "recruit" && installCard}
          {steps[step] === "summary" && (
            <PanelCard className="gap-[12px] p-[18px] sm:p-[20px] border-gray-200 bg-gray-100/50 backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:bg-gray-100 dark:hover:border-gray-100">
              <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
                <MaskIcon src="/icons/list.svg" className="size-[16px] text-gray-500" />
                {admin ? "올린 뒤에는 이렇게 진행됩니다" : "보낸 뒤에는 이렇게 진행됩니다"}
              </h2>
              {flowBody}
            </PanelCard>
          )}
        </aside>
      </div>


      {leaveDialog}
      <RequestConfirmModal
        isOpen={confirmOpen}
        onOpenChange={setConfirmOpen}
        d={filled?.next ?? d}
        left={filled?.left}
        contact={contact}
        estimate={filled ? estimateFor(filled.next) : est}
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
        <p className="text-[15px] font-semibold text-gray-900">고칠 의뢰를 찾지 못했습니다.</p>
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
        <p className="text-[15px] font-semibold break-keep text-gray-900">admix와 기획안을 주고받은 의뢰는 기획안에서 항목별로 고쳐 주시기 바랍니다.</p>
        <Link href={advCollabHref(editing.id)} className="text-[14px] font-semibold">
          콜라보 상세로
        </Link>
      </div>
    );
  }
  if (editing && editing.status !== "requested" && editing.status !== "returned") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold text-gray-900">admix가 승인한 의뢰는 여기서 고칠 수 없습니다.</p>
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
    // 지정 희망 매장은 광고주가 의뢰서 매장 목록에서 직접 고른다 — 고정한 매장 · 예전에 고른 매장을 미리 채우지 않는다.
    preferred: [],
    // 진행 기간도 비워 두고 시작한다(11-11 사용자: "처음에 값 초기화") — 고르기 전엔 예상 일정 대신 안내.
    startDate: "",
    endDate: "",
    // 매장 수도 비워 두고 시작한다 — 미리 채우면 적지 않았는데 매장 모집 단계가 적은 것으로 보인다.
    targetStores: 0,
    minStores: 0,
  };
  return <AdvertiserRequestForm key={initial.id} initial={initial} editing={!!editing} brands={brands} />;
}

/** 광고주 의뢰서 — 매장 찾기 매장 · 고정한 매장 · 내 계정 담당자를 받아 의뢰서 폼에 넘긴다. */
function AdvertiserRequestForm(props: { initial: AdvCollab; editing: boolean; brands: AdvertiserBrand[] }) {
  const stores = usePartnersStores({});
  // 매장 찾기에서 고정한 매장 — 지정 매장 목록 맨 위에(다른 탭에서 고정해도 이 화면으로 돌아오면 다시 받는다).
  const pins = useStorePins();
  const { data: me } = useMe();
  const gradeFees = useGradeBaseFees();
  return (
    <RequestForm
      {...props}
      sources={{
        stores: stores.data ?? [],
        storesLoading: stores.isLoading,
        pinnedIds: pins.data,
        me,
        gradeFees: gradeFees.data,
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
