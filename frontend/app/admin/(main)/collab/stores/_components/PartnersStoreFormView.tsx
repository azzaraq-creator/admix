"use client";

import {
  Autocomplete,
  Button,
  Card,
  Chip,
  Input,
  ListBox,
  SearchField,
  Spinner,
  Tabs,
  TextArea,
  TimeField,
  useFilter,
} from "@heroui/react";
import { parseTime, type Time } from "@internationalized/date";
import { GripHorizontal, Plus, Search, Star, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  type DragEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from "react";

import { StoreLocationMap } from "@/app/(client)/partners/_components/StoreLocationMap";
import {
  HERO_ERROR_CLASS,
  HeroField,
  HeroSelect,
} from "@/app/admin/(main)/media/_components/heroFields";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { AddressSearchModal } from "@/components/common/AddressSearchModal";
import { CollabScopeRadios } from "@/components/common/CollabScope";
import { LoadingState } from "@/components/common/RouteStates";
import { useStoreTypes, useUpdateStoreRequest } from "@/hooks/adminCollab";
import {
  adminPartnersApi,
  useAdminPartnersStore,
  useDeleteAdminPartnersStore,
  useSaveAdminPartnersStore,
  useUploadAdminPartnersImage,
} from "@/hooks/adminPartners";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { normalizeCode } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import {
  ADMIN_ONLY_PHOTO_KINDS,
  CLOSED_DAYS,
  COLLAB_GRADES,
  GRADE_CRITERIA,
  GRADE_MEMO_MAX_LEN,
  STORE_INTRO_MAX_LEN,
  hoursDayOptions,
  hoursDaysLabel,
  MAX_HOURS_SLOTS,
  nextHoursDays,
  normalizeHoursDays,
  PARTNERS_IMAGE_MAX_SIDE,
  PARTNERS_PHOTO_MEMO_MAX_LEN,
  PHOTO_KIND_LABEL,
  PHOTO_KINDS,
  typeGradeFee,
  type AdminPartnersStore,
  type AdminPartnersStorePayload,
  type CollabGrade,
  type CollabScope,
  type GradeCriterionKey,
  type GradeScores,
  type HoursDays,
  type PhotoKind,
  type StoreHours,
  type StorePhoto,
} from "@/lib/partners";
import type { DaumPostcodeResult } from "@/lib/daumPostcode";
import { formatDate } from "@/lib/date";
import { coordsOfAddress } from "@/lib/kakaoMap";
import { isOptimizable, mediaSrc } from "@/lib/media";
import {
  formatStorePhoneInput,
  STORE_PHONE_INPUT_MAX_LENGTH,
} from "@/lib/phone";
import { shrinkImage } from "@/lib/shrinkImage";
import { cn } from "@/lib/utils";

import { PartnerMembersField } from "../../_components/PartnerMemberField";
import { LEADS_HREF } from "./StoresTabs";

type FormState = {
  name: string;
  /**
   * 매장 유형(카페 · 식당 …, 어드민 "매장 유형 관리", 070).
   * undefined = 새 매장에서 아직 안 고름(첫 유형으로 저장), null = 미지정.
   */
  storeTypeId: number | null | undefined;
  address: string;
  addressDetail: string;
  city: string;
  district: string;
  latitude: string;
  longitude: string;
  /** 사진 · 분류 · 메모 — 분류 순서(외관 → 기타)로 두고, 분류마다 첫 장이 그 분류의 대표 사진. */
  images: StorePhoto[];
  phone: string;
  ownerName: string;
  /** 주요 고객층 · 소개(2~3줄) · 규모(좌석 수, 숫자 글자) — 093. */
  mainCustomers: string;
  intro: string;
  seats: string;
  /** 운영 시간 — 요일 구분(매일 · 평일 · 주말)별 여는 · 닫는 시간(2개까지)과 휴무일. */
  hours: StoreHours;
  /** 예전에 글로만 적은 운영 시간(입력값 없음) — 운영 시간을 새로 넣기 전까지는 그대로 둔다. */
  legacyHours: string;
  /** 가능 범위(093) — 항목마다 가능 · 불가능(11-17, 예전 조건 메모 자리). */
  scope: CollabScope;
  status: "active" | "hidden";
  /** 연결 회원 고유번호(P-0001) 목록(094 — 매장 하나에 회원 여럿) — "회원 추가"에서 고른다. 빼고 저장하면 그 연결이 끊긴다. */
  memberCodes: string[];
  adminMemo: string;
  /** 콜라보 등급 · 매장 금액(만 원 단위로 입력, 저장할 때 원으로). */
  collabGrade: CollabGrade | "";
  collabFeeMan: string;
  /** 등급 점수 — 항목(매출 · 규모 · 공간 활용)마다 점수 칸 글과 이유 · 값 메모(077). */
  gradeScores: ScoreForm;
};

type ScoreForm = Record<GradeCriterionKey, { score: string; memo: string }>;

type FieldKey =
  | "name"
  | "storeType"
  | "address"
  | "images"
  | "fee"
  | "hours"
  | `score:${GradeCriterionKey}`;

/**
 * 큰 구역 하나 = 탭 하나(2026-11-10 사용자: 스크롤 대신 탭으로 넘겨 본다).
 * 순서는 매장 정보 → 위치 → 매장 사진 → 매장 등급 → 관리 — 조건 메모는 따로 탭 없이 매장 정보 맨 끝(2026-11-12 사용자),
 * 위치와 매장 사진 순서를 바꿈(2026-11-19 사용자).
 */
type FormTab = "info" | "photos" | "location" | "grade" | "manage";

/** keys — 그 탭에 있는 칸. 오류가 있으면 탭에 빨간 숫자가 붙고, 저장할 때 첫 오류 탭으로 옮긴다. */
const FORM_TABS: { id: FormTab; title: string; keys: readonly FieldKey[] }[] = [
  { id: "info", title: "매장 정보", keys: ["name", "storeType", "hours"] },
  { id: "location", title: "위치", keys: ["address"] },
  { id: "photos", title: "매장 사진", keys: ["images"] },
  {
    id: "grade",
    title: "매장 등급",
    keys: ["fee", ...GRADE_CRITERIA.map((c) => `score:${c.key}` as const)],
  },
  { id: "manage", title: "관리", keys: [] },
];

/** 모든 탭을 그려 두고 고른 탭만 보인다(숨은 탭은 inert). */
// 탭 바(회색 바탕 위) 아래 흰 카드(AdminPanel) 한 장 — 2026-11-12 어드민 전체 모양(회색 바탕 + 테두리 없는 흰 카드).
// HeroUI 탭 패널 기본 안쪽 여백(p-2)은 빼서 카드가 탭 바 · 연결 회원 카드와 같은 폭이 되게.
const PANEL_CLASS = "p-0 pt-[16px] data-[inert]:hidden";

const EMPTY_SCORES = Object.fromEntries(
  GRADE_CRITERIA.map((c) => [c.key, { score: "", memo: "" }]),
) as ScoreForm;

/** 운영 시간 빈 칸 — 영업 기록 매장 정보(092)도 같이 쓴다. */
export const EMPTY_HOURS: StoreHours = {
  slots: [{ days: "daily", open: "", close: "" }],
  closed: [],
};

const EMPTY: FormState = {
  name: "",
  storeTypeId: undefined,
  address: "",
  addressDetail: "",
  city: "",
  district: "",
  latitude: "",
  longitude: "",
  images: [],
  phone: "",
  ownerName: "",
  mainCustomers: "",
  intro: "",
  seats: "",
  hours: EMPTY_HOURS,
  legacyHours: "",
  scope: {},
  status: "active",
  memberCodes: [],
  adminMemo: "",
  collabGrade: "",
  collabFeeMan: "",
  gradeScores: EMPTY_SCORES,
};

/** 등급 — S · A · B · C 만(기준 크기 · 금액은 아직 정하지 않았다, 2026-11-09 사용자). */
const GRADE_OPTIONS = COLLAB_GRADES.map((g) => ({ value: g, label: g }));

/** 저장된 등급 점수 → 칸 글. */
const scoresForm = (scores: GradeScores | undefined): ScoreForm =>
  Object.fromEntries(
    GRADE_CRITERIA.map((c) => {
      const v = scores?.[c.key];
      return [
        c.key,
        {
          score: v?.score != null ? String(v.score) : "",
          memo: v?.memo ?? "",
        },
      ];
    }),
  ) as ScoreForm;

/** 점수 칸 → 숫자. 비었으면 null, 숫자가 아니면 NaN. */
const scoreOf = (text: string): number | null => {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

/** 저장할 등급 점수 — 점수도 메모도 비면 서버가 그 항목을 뺀다. */
const scoresPayload = (form: ScoreForm): GradeScores =>
  Object.fromEntries(
    GRADE_CRITERIA.map((c) => [
      c.key,
      { score: scoreOf(form[c.key].score), memo: form[c.key].memo.trim() },
    ]),
  );

/** 금액 칸(만 원) → 원. 비었으면 null, 숫자가 아니면 NaN. */
const feeOf = (man: string): number | null => {
  const t = man.replaceAll(",", "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 10_000) : NaN;
};

/** 규모(좌석 수) 칸 — 숫자만(4자리까지) + "석". 매장 폼 · 영업 기록 매장 정보가 같이 쓴다. */
export function SeatsInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="flex items-center gap-[8px]">
      <Input
        variant="secondary"
        fullWidth
        inputMode="numeric"
        aria-label="좌석 수"
        placeholder="좌석 수"
        maxLength={4}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      />
      <span className="shrink-0 text-sm text-disabled">석</span>
    </div>
  );
}

/** 공개 상태 — 영업 기록 업체 정보 탭 "공개 상태"(11-19)도 같이 쓴다. */
export const STORE_STATUS_OPTIONS = [
  { value: "active", label: "공개" },
  { value: "hidden", label: "비공개" },
];

/**
 * 예전에 글로 적은 운영 시간 읽기 — "매일 10:00 ~ 22:00 (월요일 휴무)", "평일 … · 주말(공휴일) …" 같은 꼴만.
 * 다 읽히면 입력칸으로 옮기고, 하나라도 못 읽으면 null(글을 그대로 보여 준다).
 */
function parseHoursText(text: string | null): StoreHours | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const m = t.match(/^(.*?)\s*(?:\(([^()]*)\s*휴무\)|([^()]*?)\s*휴무)?$/);
  if (!m) return null;
  const slotText = (m[1] ?? "").trim();
  const closedText = (m[2] ?? m[3] ?? "").trim();
  const dayOf: Record<string, HoursDays> = {
    매일: "daily",
    평일: "weekday",
    주말: "weekend",
    "주말(공휴일)": "weekend",
  };
  const slots: StoreHours["slots"] = [];
  for (const part of slotText ? slotText.split(/\s*[·,/]\s*/) : []) {
    const p = part.match(
      /^(매일|평일|주말\(공휴일\)|주말)\s*(\d{1,2}):(\d{2})\s*[~-]\s*(\d{1,2}):(\d{2})$/,
    );
    if (!p) return null;
    const hhmm = (h: string, mm: string) =>
      Number(h) <= 23 && Number(mm) <= 59 ? `${h.padStart(2, "0")}:${mm}` : "";
    const open = hhmm(p[2], p[3]);
    const close = hhmm(p[4], p[5]);
    const days = dayOf[p[1]];
    if (!open || !close || slots.some((x) => x.days === days)) return null;
    slots.push({ days, open, close });
  }
  if (slots.length > MAX_HOURS_SLOTS) return null;
  if (slots.length > 1 && slots.some((x) => x.days === "daily")) return null;
  const closed: string[] = [];
  for (const word of closedText ? closedText.split(/\s*[,·]\s*/) : []) {
    const day = CLOSED_DAYS.find(
      (d) => d.label === word || d.label.slice(0, 1) === word,
    );
    if (!day) return null;
    if (!closed.includes(day.value)) closed.push(day.value);
  }
  if (!slots.length && !closed.length) return null;
  return {
    slots: slots.length ? slots : EMPTY_HOURS.slots,
    closed: CLOSED_DAYS.filter((d) => closed.includes(d.value)).map(
      (d) => d.value,
    ),
  };
}

/** 운영 시간 칸 처음 값 — 입력값이 있으면 그것, 없으면 예전 글을 읽어 본다(못 읽으면 글을 따로 보여 준다). */
function hoursOf(
  s: AdminPartnersStore,
): Pick<FormState, "hours" | "legacyHours"> {
  if (s.hours)
    return {
      hours: {
        slots: s.hours.slots.length ? s.hours.slots : EMPTY_HOURS.slots,
        closed: s.hours.closed,
      },
      legacyHours: "",
    };
  const parsed = parseHoursText(s.businessHours);
  return parsed
    ? { hours: parsed, legacyHours: "" }
    : { hours: EMPTY_HOURS, legacyHours: s.businessHours ?? "" };
}

const toForm = (s: AdminPartnersStore): FormState => ({
  name: s.name,
  storeTypeId: s.storeTypeId ?? null,
  address: s.address,
  addressDetail: s.addressDetail ?? "",
  city: s.city ?? "",
  district: s.district ?? "",
  latitude: s.latitude != null ? String(s.latitude) : "",
  longitude: s.longitude != null ? String(s.longitude) : "",
  images: s.images?.length
    ? s.images.map((p) => ({
        url: p.url,
        kind: p.kind,
        memo: p.memo ?? "",
        uploadedAt: p.uploadedAt ?? null,
      }))
    : s.imageUrls.map((url) => ({ url, kind: "etc" as PhotoKind })),
  // 숫자 · '-'로만 된 예전 값은 새 칸과 같은 모양으로 맞춰 보인다.
  phone: /^[\d\s-]+$/.test(s.phone ?? "")
    ? formatStorePhoneInput(s.phone ?? "")
    : (s.phone ?? ""),
  ownerName: s.ownerName ?? "",
  mainCustomers: s.mainCustomers ?? "",
  intro: s.intro ?? "",
  seats: s.seats != null ? String(s.seats) : "",
  ...hoursOf(s),
  scope: s.scope ?? {},
  status: s.status,
  memberCodes: s.members
    .map((m) => m.partnerCode)
    .filter((c): c is string => !!c),
  adminMemo: s.adminMemo ?? "",
  collabGrade: s.collabGrade ?? "",
  collabFeeMan: s.collabFee != null ? String(s.collabFee / 10_000) : "",
  gradeScores: scoresForm(s.gradeScores),
});

/** 저장할 운영 시간 — 시간을 다 넣은 줄만. 아무것도 없으면 null(지움). */
export function hoursPayload(hours: StoreHours): StoreHours | null {
  const slots = hours.slots.filter((s) => s.open && s.close);
  return slots.length || hours.closed.length
    ? { slots, closed: hours.closed }
    : null;
}

/** 분류마다 첫 장에 대표 표시를 붙인다(저장할 때). */
function withCovers(list: StorePhoto[]): StorePhoto[] {
  const seen = new Set<PhotoKind>();
  return list.map((p) => {
    const cover = !seen.has(p.kind);
    seen.add(p.kind);
    return { url: p.url, kind: p.kind, cover, memo: p.memo?.trim() ?? "" };
  });
}

/** 빈 칸은 null 로 — 서버가 빈 값으로 지운다. */
const orNull = (v: string) => v.trim() || null;

/** 위도·경도 칸 → 숫자. 둘 다 숫자일 때만 보낸다(아니면 서버가 주소로 찾는다). */
function coordsOf(form: FormState): { lat: number; lng: number } | null {
  if (form.latitude.trim() === "" || form.longitude.trim() === "") return null;
  const lat = Number(form.latitude);
  const lng = Number(form.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

const isFormTab = (v: string | null): v is FormTab =>
  FORM_TABS.some((t) => t.id === v);

/**
 * 어드민 콜라보 매장 등록·수정 — 주소를 고르면 위도·경도를 자동으로 채운다
 * (카카오 지도 SDK → 못 찾으면 서버 카카오 주소 검색). 저장하면 서버가 매체 찾기 줄(CF-0001)을 함께 맞춘다.
 * 수정(/stores/{id}/edit)은 매장 상세의 "수정"으로 들어오고(?tab= 이면 그 탭부터), 저장 · 취소하면 상세로 돌아간다(2026-11-12 사용자).
 */
export function PartnersStoreFormView({ mode }: { mode: "create" | "edit" }) {
  const isEdit = mode === "edit";
  const params = useParams<{ id: string }>();
  const id = isEdit ? (params?.id ?? null) : null;
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  // 매장 상세의 "수정"으로 들어왔는지 — 그러면 저장 · 취소 때 뒤로 가서 상세로 돌아간다(기록을 쌓지 않게).
  const fromDetail = searchParams.get("from") === "detail";
  // 새 매장 — 제휴사 "매장 추가 요청"(수정 요청함의 "매장 등록하기", 11-16)이면 매장명 · 연결 회원을 채워 열고,
  // 등록하면 그 요청(?request=)도 처리 완료로 바꾼다.
  const prefill = isEdit
    ? null
    : {
        name: searchParams.get("name") ?? "",
        ownerCode: searchParams.get("owner") ?? "",
        requestId: searchParams.get("request"),
      };
  const { data: detail, isLoading, isError } = useAdminPartnersStore(id);
  // 보던 탭 — 저장에 실패해 폼을 다시 그려도 그대로 둔다. 처음엔 매장 정보(예전 ?tab=notes 도 가능 범위가 있는 매장 정보로).
  const [tab, setTab] = useState<FormTab>(
    isFormTab(tabParam) ? tabParam : "info",
  );

  if (isEdit && isLoading) return <LoadingState />;
  if (isEdit && (isError || !detail))
    return (
      <div className="flex flex-col items-center gap-[12px] py-[80px]">
        <p className="text-sm text-disabled">매장을 찾을 수 없습니다.</p>
        <Button
          variant="tertiary"
          onPress={() => router.push("/admin/collab/stores")}
        >
          목록
        </Button>
      </div>
    );
  // 매장마다 폼 하나 — 예전엔 수정 시각(updatedAt)을 key 로 써서 저장 뒤 다시 불러오면 폼을 새로 그렸는데, 그 사이
  // 저장 뒤 이동(release → popstate 다음 이동)이 사라져 첫 저장엔 화면이 그대로였다(2026-11-27 사용자: "2번을 누르면
  // 화면 이동이 되고 2번 저장이 돼"). 저장하면 늘 상세로 가니 새로 그릴 일이 없다.
  return (
    <PartnersStoreForm
      key={detail?.id ?? "new"}
      id={id}
      detail={detail}
      tab={tab}
      onTabChange={setTab}
      fromDetail={fromDetail}
      prefill={prefill}
    />
  );
}

function PartnersStoreForm({
  id,
  detail,
  tab,
  onTabChange,
  fromDetail,
  prefill,
}: {
  id: string | null;
  detail: AdminPartnersStore | undefined;
  tab: FormTab;
  onTabChange: (tab: FormTab) => void;
  /** 매장 상세에서 들어옴 — 저장 · 취소하면 뒤로 가서 상세로. */
  fromDetail: boolean;
  /** 새 매장 — 매장 추가 요청에서 채울 매장명 · 연결 회원(P-0001), 등록하면 처리 완료할 요청. */
  prefill: { name: string; ownerCode: string; requestId: string | null } | null;
}) {
  const isEdit = !!id;
  const save = useSaveAdminPartnersStore();
  const updateRequest = useUpdateStoreRequest();
  const remove = useDeleteAdminPartnersStore();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();

  const [form, setForm] = useState<FormState>(() =>
    detail
      ? toForm(detail)
      : prefill
        ? {
            ...EMPTY,
            name: prefill.name,
            memberCodes: prefill.ownerCode ? [prefill.ownerCode] : [],
          }
        : EMPTY,
  );
  // 처음(또는 마지막으로 저장한) 값 — 이것과 다르면 입력 중으로 보고, 떠날 때 묻는다(2026-11-10 사용자).
  const [baseline, setBaseline] = useState<FormState>(form);
  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(baseline),
    [form, baseline],
  );
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [locateError, setLocateError] = useState<string | null>(null);
  // 주소를 고른 뒤 위치를 찾는 동안 — 위치 탭 지도 자리에 "찾는 중"을 띄운다.
  const [locating, setLocating] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  // 저장 중 — 저장 요청부터 상세로 옮겨 갈 때까지 버튼을 막고 Spinner(11-27 사용자). ref 는 빠른 두 번 누름 막기.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setScore = (
    key: GradeCriterionKey,
    patch: Partial<ScoreForm[GradeCriterionKey]>,
  ) => {
    setForm((prev) => ({
      ...prev,
      gradeScores: {
        ...prev.gradeScores,
        [key]: { ...prev.gradeScores[key], ...patch },
      },
    }));
    if ("score" in patch)
      setErrors((prev) => ({ ...prev, [`score:${key}`]: undefined }));
  };

  // 매장 유형 — 새 매장은 고르기 전까지 첫 유형(카페)으로 본다.
  const { data: storeTypes = [] } = useStoreTypes();
  const typeId =
    form.storeTypeId === undefined
      ? (storeTypes[0]?.id ?? null)
      : form.storeTypeId;
  // 유형의 등급 하루 금액(만 원 글자) — 매장 유형 관리에서 정한 값.
  const feeManOf = (tid: number | null, grade: CollabGrade) =>
    String(typeGradeFee(storeTypes.find((t) => t.id === tid), grade) / 10_000);

  const confirmDiscard = () =>
    confirm({
      title: "입력한 내용을 모두 버리고 이동하시겠습니까?",
      description: "저장하지 않은 내용은 사라집니다.",
      confirmText: "버리고 이동",
      cancelText: "계속 입력",
    });
  // 브라우저 뒤로 가기 · 메뉴 링크 · 목록 버튼 — 입력한 값이 있으면 버리고 이동할지 묻는다.
  const { leave, release } = useUnsavedChangesGuard(dirty, confirmDiscard, {
    interceptLinks: true,
  });
  const detailHref = id
    ? `/admin/collab/stores/${encodeURIComponent(id)}`
    : null;
  // 취소 — 상세에서 들어왔으면 뒤로(상세), 아니면 상세로 바꿔 끼워 간다. 새 매장은 목록으로.
  const goBack = async () => {
    if (!detailHref) return void leave("/admin/collab/stores");
    if (!fromDetail) return void leave(detailHref, { replace: true });
    if (dirty && !(await confirmDiscard())) return;
    release(undefined, { back: true });
  };

  /**
   * 주소 → 위도·경도(숫자는 안 보이고 위치 탭 지도에 핀으로 보인다). 카카오 지도 SDK가 못 찾으면 서버(카카오 주소 검색)로
   * 한 번 더 찾고, 그래도 없으면 비워 보낸다 — 저장할 때 서버가 주소로 다시 찾는다.
   */
  const locate = async (address: string) => {
    setLocating(true);
    try {
      await findCoords(address);
    } finally {
      setLocating(false);
    }
  };
  const findCoords = async (address: string) => {
    const coords = await coordsOfAddress(address).catch(() => null);
    if (coords) {
      setForm((prev) => ({
        ...prev,
        latitude: String(coords.lat),
        longitude: String(coords.lng),
      }));
      return;
    }
    const found = await adminPartnersApi.geocode(address).catch(() => null);
    if (found?.latitude != null && found.longitude != null) {
      setForm((prev) => ({
        ...prev,
        latitude: String(found.latitude),
        longitude: String(found.longitude),
        city: prev.city || found.city || "",
        district: prev.district || found.district || "",
      }));
      return;
    }
    setLocateError(
      "이 주소의 위치를 찾지 못했습니다. 이대로 저장하면 매체 찾기 지도에 보이지 않을 수 있습니다.",
    );
  };

  /** 주소 검색 팝업(카카오 우편번호)에서 고른 주소 — 시·도 · 시·군·구와 위치는 화면에 안 보이게 함께 채운다. */
  const pickAddress = (data: DaumPostcodeResult) => {
    const road = data.roadAddress || data.jibunAddress || data.autoJibunAddress;
    setLocateError(null);
    setForm((prev) => ({
      ...prev,
      address: road,
      city: data.sido,
      district: data.sigungu,
      // 예전 주소의 위치가 남지 않게 먼저 비운다.
      latitude: "",
      longitude: "",
    }));
    setErrors((prev) => ({ ...prev, address: undefined }));
    void locate(road);
  };

  const validate = () => {
    const next: Partial<Record<FieldKey, string>> = {};
    // 매장 사진은 선택(2026-11-19 사용자) — 사진 없이도 등록 · 저장한다.
    if (!form.name.trim()) next.name = "매장명을 입력해 주시기 바랍니다.";
    if (typeId == null) next.storeType = "매장 유형을 골라 주시기 바랍니다.";
    if (!form.address.trim()) next.address = "매장 주소를 검색해 주시기 바랍니다.";
    const fee = feeOf(form.collabFeeMan);
    if (fee !== null && !(fee > 0 && fee <= 100_000_000))
      next.fee = "금액을 만 원 단위 숫자로 입력해 주시기 바랍니다(예: 150).";
    if (form.hours.slots.some((s) => !s.open !== !s.close))
      next.hours = "여는 시간과 닫는 시간을 둘 다 넣어 주시기 바랍니다.";
    for (const c of GRADE_CRITERIA) {
      const score = scoreOf(form.gradeScores[c.key].score);
      if (score !== null && !(score >= 0 && score <= c.max))
        next[`score:${c.key}`] = `0 ~ ${c.max} 사이 숫자로 적어 주시기 바랍니다.`;
    }
    setErrors(next);
    // 숨은 탭의 오류도 보이게 — 첫 오류가 있는 탭으로 옮긴다.
    const first = FORM_TABS.find((t) => t.keys.some((k) => next[k]));
    if (first) onTabChange(first.id);
    return !first;
  };

  const handleSave = async () => {
    if (savingRef.current || !validate()) return;
    savingRef.current = true;
    setSaving(true);
    const snapshot = form;
    const coords = coordsOf(form);
    const payload: AdminPartnersStorePayload = {
      name: form.name.trim(),
      store_type_id: typeId,
      address: form.address.trim(),
      address_detail: orNull(form.addressDetail),
      city: orNull(form.city),
      district: orNull(form.district),
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      images: withCovers(form.images),
      scope: form.scope,
      phone: orNull(form.phone),
      owner_name: orNull(form.ownerName),
      main_customers: orNull(form.mainCustomers),
      intro: orNull(form.intro),
      seats: form.seats ? Number(form.seats) : null,
      // 예전에 글로만 적은 운영 시간은 새로 넣기 전까지 보내지 않는다(서버 글을 그대로 둔다).
      ...(form.legacyHours ? {} : { hours: hoursPayload(form.hours) }),
      status: form.status,
      member_codes: form.memberCodes
        .map((c) => normalizeCode(c, "P"))
        .filter(Boolean),
      admin_memo: orNull(form.adminMemo),
      collab_grade: form.collabGrade || null,
      collab_fee: feeOf(form.collabFeeMan),
      grade_scores: scoresPayload(form.gradeScores),
    };
    try {
      const saved = await save.mutateAsync({ id: id ?? undefined, payload });
      // 매장 추가 요청에서 연 새 매장이면 그 요청도 처리 완료(제휴사 수정 기록에 보인다). 못 바꿔도 매장 등록은 그대로.
      let requestDone = false;
      if (!isEdit && prefill?.requestId) {
        requestDone = await updateRequest
          .mutateAsync({
            id: prefill.requestId,
            payload: { status: "done" },
          })
          .then(() => true)
          .catch(() => false);
      }
      // 회원 없이 등록한 매장은 영업 기록에 남는다(협업 확정 매장 탭은 연결 회원이 있는 매장만).
      const toLead = !isEdit && saved.leadId;
      success(
        isEdit ? "매장 저장 완료" : toLead ? "매장 등록 완료 · 영업 기록에 남김" : "매장 등록 완료",
        [
          toLead && "영업 기록에서 협업 확정하면 협업 확정 매장으로 옮겨집니다.",
          saved.mediaId
            ? `매체 찾기 ${saved.mediaId}로 보입니다.`
            : "비공개이거나 위치를 찾지 못해 매체 찾기에는 보이지 않습니다.",
          prefill?.requestId &&
            (requestDone
              ? "매장 추가 요청도 처리 완료로 바꿨습니다."
              : "매장 추가 요청은 수정 요청에서 처리 완료로 바꿔 주시기 바랍니다."),
        ]
          .filter(Boolean)
          .join(" "),
      );
      // 저장한 값이 새 기준 — 이제 떠나도 묻지 않는다. 저장하면 상세로 가서 바뀐 값을 확인한다
      // (수정 화면은 기록에서 바꿔 끼워, 상세에서 뒤로 가기가 다시 수정 화면으로 오지 않게).
      setBaseline(snapshot);
      if (isEdit && fromDetail) release(undefined, { back: true });
      else if (toLead) release(`${LEADS_HREF}/${encodeURIComponent(toLead)}`, { replace: true });
      else
        release(`/admin/collab/stores/${encodeURIComponent(saved.id)}`, {
          replace: true,
        });
    } catch (err) {
      savingRef.current = false;
      setSaving(false);
      await alert({
        title: "저장 실패",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    const ok = await confirm({
      title: "매장을 삭제하시겠습니까?",
      description:
        "매체 찾기에서도 함께 빠지고, 이 매장을 담은 관심 매체도 지워집니다. 삭제된 매장은 복구할 수 없습니다.",
      confirmText: "삭제",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(id);
      release("/admin/collab/stores");
    } catch (err) {
      await alert({
        title: "삭제 실패",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <div className="flex flex-col gap-[4px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <h1 className="text-2xl font-bold leading-[32px] text-black">
            {isEdit ? "매장 수정" : "매장 등록"}
          </h1>
          {detail?.storeCode && (
            <Chip size="lg" variant="soft" color="accent">
              매장 ID {detail.storeCode}
            </Chip>
          )}
        </div>
      </div>

      {/* 연결 회원 — 맨 위(2026-11-10 사용자), 흰 카드 한 장. 094부터 여러 명(대표 · 매니저 구분 없이 같은 권한). */}
      <AdminPanel>
        <div className="grid grid-cols-2 gap-x-[24px]">
          <PartnerMembersField
            wide
            value={form.memberCodes}
            onChange={(v) => set("memberCodes", v)}
          />
        </div>
      </AdminPanel>

      {!!detail?.requestsPending && (
        <Link
          href={`/admin/collab/requests?store_id=${detail.id}`}
          className="flex items-center justify-between gap-[12px] rounded-[12px] bg-tone-fdf6e3 px-[16px] py-[12px] text-sm font-semibold text-[#9a6b00]"
        >
          <span>
            제휴사가 보낸 처리 전 수정 요청 {detail.requestsPending}건
          </span>
          <span className="shrink-0 underline">요청 보기</span>
        </Link>
      )}

      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => onTabChange(String(key) as FormTab)}
      >
        <Tabs.ListContainer className="max-w-full">
          <Tabs.List aria-label="매장 상세 구역">
            {FORM_TABS.map((t) => {
              const count = t.keys.filter((k) => errors[k]).length;
              return (
                <Tabs.Tab
                  key={t.id}
                  id={t.id}
                  className="gap-[6px] whitespace-nowrap"
                >
                  {t.title}
                  {count > 0 && (
                    <Chip size="sm" color="danger">
                      {count}
                    </Chip>
                  )}
                  <Tabs.Indicator />
                </Tabs.Tab>
              );
            })}
          </Tabs.List>
        </Tabs.ListContainer>

        <Tabs.Panel id="info" shouldForceMount className={PANEL_CLASS}>
          <AdminPanel>
            <div className="grid grid-cols-2 gap-x-[24px] gap-y-[20px]">
              <HeroField label="매장명" required error={errors.name}>
                <Input
                  variant="secondary"
                  fullWidth
                  aria-label="매장명"
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                />
              </HeroField>
              <HeroField label="매장 유형" required error={errors.storeType}>
                <HeroSelect
                  ariaLabel="매장 유형"
                  allowEmpty={false}
                  value={typeId != null ? String(typeId) : ""}
                  onChange={(v) => {
                    const next = v ? Number(v) : null;
                    set("storeTypeId", next);
                    setErrors((prev) => ({ ...prev, storeType: undefined }));
                    // 금액이 앞 유형의 등급 금액 그대로면 새 유형의 등급 금액으로 — 직접 고친 금액은 그대로 둔다.
                    const grade = form.collabGrade;
                    if (grade && form.collabFeeMan === feeManOf(typeId, grade)) {
                      set("collabFeeMan", feeManOf(next, grade));
                    }
                  }}
                  options={storeTypes.map((t) => ({
                    value: String(t.id),
                    label: t.name,
                  }))}
                />
              </HeroField>
              <HeroField label="전화번호">
                <Input
                  variant="secondary"
                  fullWidth
                  aria-label="전화번호"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  maxLength={STORE_PHONE_INPUT_MAX_LENGTH}
                  value={form.phone}
                  onChange={(e) =>
                    set("phone", formatStorePhoneInput(e.target.value))
                  }
                />
              </HeroField>
              <HeroField label="사장 이름">
                <Input
                  variant="secondary"
                  fullWidth
                  aria-label="사장 이름"
                  value={form.ownerName}
                  onChange={(e) => set("ownerName", e.target.value)}
                />
              </HeroField>
              {/* 주요 고객층 · 규모(좌석 수) · 소개(2~3줄) — 093(2026-11-17 사용자). */}
              <HeroField label="주요 고객층">
                <Input
                  variant="secondary"
                  fullWidth
                  aria-label="주요 고객층"
                  maxLength={100}
                  placeholder="예) 20~30대 여성, 근처 직장인"
                  value={form.mainCustomers}
                  onChange={(e) => set("mainCustomers", e.target.value)}
                />
              </HeroField>
              <HeroField label="규모">
                <SeatsInput
                  value={form.seats}
                  onChange={(seats) => set("seats", seats)}
                />
              </HeroField>
              <HeroField wide label="소개">
                <TextArea
                  variant="secondary"
                  fullWidth
                  aria-label="소개"
                  rows={3}
                  maxLength={STORE_INTRO_MAX_LEN}
                  placeholder={`(최대 ${STORE_INTRO_MAX_LEN}자)`}
                  value={form.intro}
                  onChange={(e) => set("intro", e.target.value)}
                />
              </HeroField>
              <HeroField
                wide
                label="운영 시간"
                error={errors.hours}
                help={
                  form.legacyHours && (
                    <>
                      예전에 적은 운영 시간: &quot;{form.legacyHours}&quot; —
                      위에 새로 넣으면 바뀝니다.{" "}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-auto min-w-0 p-0 align-baseline text-xs font-semibold text-primary-800 underline data-[hovered=true]:bg-transparent"
                        onPress={() => set("legacyHours", "")}
                      >
                        지우기
                      </Button>
                    </>
                  )
                }
              >
                <BusinessHoursEditor
                  value={form.hours}
                  onChange={(hours) => {
                    setForm((prev) => ({ ...prev, hours, legacyHours: "" }));
                    setErrors((prev) => ({ ...prev, hours: undefined }));
                  }}
                />
              </HeroField>
              <HeroField wide label="휴무일">
                <ClosedDaysPicker
                  value={form.hours.closed}
                  onChange={(closed) =>
                    setForm((prev) => ({
                      ...prev,
                      hours: { ...prev.hours, closed },
                      legacyHours: "",
                    }))
                  }
                />
              </HeroField>
              {/* 가능 범위 — 매장 정보 맨 끝, 항목마다 가능 · 불가능(2026-11-17 사용자, 예전 조건 메모 자리). */}
              <HeroField wide label="가능 범위">
                <CollabScopeRadios
                  value={form.scope}
                  onChange={(scope) => set("scope", scope)}
                />
              </HeroField>
            </div>
          </AdminPanel>
        </Tabs.Panel>

        <Tabs.Panel id="location" shouldForceMount className={PANEL_CLASS}>
          <AdminPanel>
            <div className="grid grid-cols-2 gap-x-[24px] gap-y-[20px]">
              {/* 칸을 누르면 카카오 우편번호 주소 검색 팝업. 시·도 · 시·군·구 · 위도 · 경도는 안 보이게 함께 채우고,
                위치를 못 찾으면 저장할 때 서버가 주소로 다시 찾는다. */}
              <HeroField
                label="매장 주소"
                required
                error={errors.address ?? locateError}
                wide
              >
                <div className="flex items-center gap-[8px]">
                  <Input
                    variant="secondary"
                    fullWidth
                    readOnly
                    aria-label="매장 주소"
                    placeholder="주소 검색"
                    value={form.address}
                    onClick={() => setAddressOpen(true)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setAddressOpen(true);
                      }
                    }}
                    className="cursor-pointer"
                  />
                  <Button
                    variant="primary"
                    className="shrink-0"
                    onPress={() => setAddressOpen(true)}
                  >
                    <Search className="size-[16px]" />
                    주소 검색
                  </Button>
                </div>
              </HeroField>
              <HeroField label="상세 주소" wide>
                <Input
                  variant="secondary"
                  fullWidth
                  aria-label="상세 주소"
                  value={form.addressDetail}
                  onChange={(e) => set("addressDetail", e.target.value)}
                />
              </HeroField>
              {/* 고른 주소의 자리 — 매체 찾기 지도와 같은 콜라보 핀 + 매장명(2026-11-12 사용자).
                숨은 탭에선 지도 크기가 0이라 이 탭을 볼 때만 그린다. */}
              <HeroField label="지도 위치" wide>
                <LocationPreview
                  active={tab === "location"}
                  coords={coordsOf(form)}
                  locating={locating}
                  hasAddress={!!form.address.trim()}
                  name={form.name.trim() || "매장 위치"}
                />
              </HeroField>
            </div>
            <AddressSearchModal
              isOpen={addressOpen}
              onOpenChange={setAddressOpen}
              onSelect={pickAddress}
            />
          </AdminPanel>
        </Tabs.Panel>

        {/* 매장 사진은 선택(2026-11-19 사용자) — 제목 옆 * 없이. */}
        <Tabs.Panel id="photos" shouldForceMount className={PANEL_CLASS}>
          <AdminPanel>
            <PartnersPhotoSection
              photos={form.images}
              onChange={(images) => set("images", images)}
              required={false}
            />
          </AdminPanel>
        </Tabs.Panel>

        <Tabs.Panel id="grade" shouldForceMount className={PANEL_CLASS}>
          <AdminPanel>
            <div className="flex flex-col gap-[24px]">
              <GradeScoresField
                value={form.gradeScores}
                onChange={setScore}
                errors={errors}
              />
              <div className="grid grid-cols-2 gap-x-[24px] gap-y-[20px]">
                <HeroField label="등급">
                  <HeroSelect
                    ariaLabel="콜라보 등급"
                    emptyLabel="미정"
                    value={form.collabGrade}
                    onChange={(v) => {
                      const grade = (COLLAB_GRADES as readonly string[]).includes(v)
                        ? (v as CollabGrade)
                        : "";
                      set("collabGrade", grade);
                      // 등급을 고르면 매장 유형의 등급 금액을 채운다 — 그 뒤 금액 칸에서 고쳐 적을 수 있다. 미정이면 금액은 그대로.
                      if (grade) {
                        set("collabFeeMan", feeManOf(typeId, grade));
                        setErrors((prev) => ({ ...prev, fee: undefined }));
                      }
                    }}
                    options={GRADE_OPTIONS}
                  />
                </HeroField>
                <HeroField label="매장 하루 금액" error={errors.fee}>
                  <div className="flex items-center gap-[8px]">
                    <Input
                      variant="secondary"
                      fullWidth
                      inputMode="decimal"
                      aria-label="매장 하루 금액(만 원)"
                      placeholder='비우면 광고주에게 "금액 협의"로 보임'
                      value={form.collabFeeMan}
                      onChange={(e) => {
                        set("collabFeeMan", e.target.value);
                        setErrors((prev) => ({ ...prev, fee: undefined }));
                      }}
                    />
                    <span className="shrink-0 text-sm text-disabled">
                      만 원
                    </span>
                  </div>
                </HeroField>
              </div>
            </div>
          </AdminPanel>
        </Tabs.Panel>

        <Tabs.Panel id="manage" shouldForceMount className={PANEL_CLASS}>
          <AdminPanel>
            <div className="grid grid-cols-2 gap-x-[24px] gap-y-[20px]">
              <HeroField label="공개 상태" required>
                <HeroSelect
                  ariaLabel="공개 상태"
                  allowEmpty={false}
                  value={form.status}
                  onChange={(v) =>
                    set("status", v === "hidden" ? "hidden" : "active")
                  }
                  options={STORE_STATUS_OPTIONS}
                />
              </HeroField>
              <HeroField label="관리자 메모" wide>
                <TextArea
                  variant="secondary"
                  fullWidth
                  aria-label="관리자 메모"
                  rows={3}
                  value={form.adminMemo}
                  onChange={(e) => set("adminMemo", e.target.value)}
                />
              </HeroField>
            </div>
          </AdminPanel>
        </Tabs.Panel>
      </Tabs>

      <div className="flex items-center justify-between">
        <Button variant="tertiary" onPress={() => void goBack()}>
          {isEdit ? "취소" : "목록"}
        </Button>
        <div className="flex items-center gap-[8px]">
          {isEdit && (
            <Button
              variant="danger-soft"
              onPress={handleDelete}
              isDisabled={saving}
            >
              삭제
            </Button>
          )}
          <Button
            variant="primary"
            onPress={() => void handleSave()}
            isPending={saving}
          >
            {saving && <Spinner size="sm" color="current" />}
            {saving ? "저장 중…" : "저장"}
          </Button>
        </div>
      </div>

      {confirmDialog}
    </div>
  );
}

/**
 * 등급 점수(077) — 항목(매출 50 · 규모 20 · 공간 활용 30, 만점이 곧 비중)마다 점수와 이유 · 값.
 * 합계(100점 만점)를 보고 아래에서 등급을 고른다(등급 기준 점수는 아직 없다, 2026-11-10 사용자).
 */
function GradeScoresField({
  value,
  onChange,
  errors,
}: {
  value: ScoreForm;
  onChange: (
    key: GradeCriterionKey,
    patch: Partial<ScoreForm[GradeCriterionKey]>,
  ) => void;
  errors: Partial<Record<FieldKey, string>>;
}) {
  const scores = GRADE_CRITERIA.map((c) => {
    const n = scoreOf(value[c.key].score);
    return n !== null && n >= 0 && n <= c.max ? n : null;
  });
  const filled = scores.some((n) => n !== null);
  const total =
    Math.round(scores.reduce<number>((sum, n) => sum + (n ?? 0), 0) * 10) / 10;
  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-wrap items-end justify-between gap-[8px]">
        <div className="flex flex-col gap-[2px]">
          <span className="text-sm font-semibold text-black">등급 점수</span>
          <span className="text-xs text-disabled">
            항목마다 만점이 비중입니다(합쳐 100점). 이유나 값을 함께 적어
            두시기 바랍니다.
          </span>
        </div>
        <span className="text-sm font-medium text-tone-4a5565">
          합계{" "}
          <span className="text-lg font-bold text-black">
            {filled ? total : "-"}
          </span>{" "}
          / 100점
        </span>
      </div>
      <div className="flex flex-col divide-y divide-gray-100">
        {GRADE_CRITERIA.map((c, i) => {
          const error = errors[`score:${c.key}`];
          return (
            <div
              key={c.key}
              className="grid grid-cols-1 gap-[12px] py-[16px] first:pt-[4px] last:pb-0 md:grid-cols-[220px_150px_minmax(0,1fr)] md:items-start"
            >
              <div className="flex flex-col gap-[2px] md:pt-[6px]">
                <span className="flex items-center gap-[6px] text-sm font-semibold text-black">
                  {i + 1}. {c.title}
                  <Chip size="sm" variant="soft">
                    {c.max}%
                  </Chip>
                </span>
                <span className="text-xs text-disabled">{c.desc}</span>
              </div>
              <div className="flex flex-col gap-[4px]">
                <div className="flex items-center gap-[6px]">
                  <Input
                    variant="secondary"
                    fullWidth
                    inputMode="decimal"
                    aria-label={`${c.title} 점수`}
                    placeholder="점수"
                    value={value[c.key].score}
                    onChange={(e) => onChange(c.key, { score: e.target.value })}
                  />
                  <span className="shrink-0 text-sm text-disabled">
                    / {c.max}점
                  </span>
                </div>
                {error && <p className={HERO_ERROR_CLASS}>{error}</p>}
              </div>
              <TextArea
                variant="secondary"
                fullWidth
                rows={2}
                aria-label={`${c.title} 이유 · 값`}
                placeholder={c.placeholder}
                maxLength={GRADE_MEMO_MAX_LEN}
                value={value[c.key].memo}
                onChange={(e) => onChange(c.key, { memo: e.target.value })}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 분류 순서(외관 → 기타)로 — 분류 안의 순서는 그대로(첫 장이 그 분류의 대표). 저장 순서가 곧 보이는 순서. */
function orderPhotos(list: StorePhoto[]): StorePhoto[] {
  const rank = (k: PhotoKind) => PHOTO_KINDS.indexOf(k);
  return [...list].sort((a, b) => rank(a.kind) - rank(b.kind));
}

/**
 * 매장 사진 — 분류(외관 · 내관 · 카운터 · DP 가능 공간 · 프로모션 공간 · 메뉴 · 기타)마다 올린다. 장수 제한 없음(2026-11-12 사용자, 예전 30장).
 * 메뉴 사진은 어드민에서만 보인다 — 서버가 광고주 · 제휴사 화면과 매체 찾기에는 내보내지 않는다(2026-11-12 사용자).
 * 올리기 전에 브라우저에서 긴 변 2000px 로 줄이고(서버도 한 번 더), 분류마다 별(★)로 대표 사진을 정한다.
 * 대표 사진은 매체 찾기 · 광고주 매장 카드에, 나머지는 매장 상세에서 보인다. 사진마다 짧은 메모(광고주 매장 상세에서 사진 설명으로 보인다).
 * 영업 기록 상세 "매장 사진" 탭(088)도 같은 칸으로 올린다 — 그쪽은 꼭 넣을 칸이 아니라 required={false}, 제목 아래 안내는 note.
 * 2026-11-16 사용자: 사진 순서를 끌어서 바꾼다. 사진(그림 부분)을 누른 채 끌면 시작하고(별 · 휴지통 · 분류 · 메모 칸은 그대로 쓰게),
 * 같은 분류 사진 위에 놓으면 그 자리로, 다른 분류 줄에 놓으면 그 분류로 옮긴다. 맨 앞으로 끌면 대표 사진이 된다.
 * 파일 끌어 놓기(올리기)와는 끄는 중인 사진(dragUrl)이 있는지로 나눈다.
 */
export function PartnersPhotoSection({
  photos,
  onChange,
  error: fieldError,
  required = true,
  note,
}: {
  photos: StorePhoto[];
  onChange: (photos: StorePhoto[]) => void;
  error?: string;
  required?: boolean;
  /** 제목 아래 짧은 안내 */
  note?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const targetKind = useRef<PhotoKind>("exterior");
  const upload = useUploadAdminPartnersImage();
  const { error } = useSonner();
  const [dragKind, setDragKind] = useState<PhotoKind | null>(null);
  const [progress, setProgress] = useState<{
    kind: PhotoKind;
    done: number;
    total: number;
  }>();

  const uploading = progress !== undefined;

  const addFiles = async (list: FileList | File[] | null, kind: PhotoKind) => {
    if (!list || uploading) return;
    const all = Array.from(list);
    const files = all.filter((f) => f.type.startsWith("image/"));
    if (files.length < all.length) error("이미지 파일만 올릴 수 있습니다.");
    if (files.length === 0) return;
    // 올리는 동안엔 삭제 · 분류 바꾸기를 막아 두므로, 시작할 때의 목록 뒤에 올린 사진을 이어 붙인다.
    const added: StorePhoto[] = [];
    let failed = 0;
    setProgress({ kind, done: 0, total: files.length });
    for (const [i, file] of files.entries()) {
      try {
        const small = await shrinkImage(file, {
          maxSide: PARTNERS_IMAGE_MAX_SIDE,
        });
        // 올린 때는 서버가 저장할 때 붙인다 — 그 전엔 지금 시각으로 보여 준다.
        added.push({
          url: await upload.mutateAsync(small),
          kind,
          memo: "",
          uploadedAt: new Date().toISOString(),
        });
        onChange(orderPhotos([...photos, ...added]));
      } catch {
        failed += 1;
      }
      setProgress({ kind, done: i + 1, total: files.length });
    }
    setProgress(undefined);
    if (failed > 0)
      error(`${failed}장을 올리지 못했습니다. 다시 시도해 주시기 바랍니다.`);
  };

  const pick = (kind: PhotoKind) => {
    targetKind.current = kind;
    inputRef.current?.click();
  };

  const remove = (url: string) => onChange(photos.filter((p) => p.url !== url));

  /** 그 분류의 맨 앞으로 — 분류마다 첫 장이 대표. */
  const makeCover = (url: string) => {
    const target = photos.find((p) => p.url === url);
    if (!target) return;
    onChange(orderPhotos([target, ...photos.filter((p) => p.url !== url)]));
  };

  /** 다른 분류로 옮기면 그 분류의 맨 뒤로(원래 대표가 그대로 대표). */
  const changeKind = (url: string, kind: PhotoKind) => {
    const target = photos.find((p) => p.url === url);
    if (!target) return;
    onChange(
      orderPhotos([
        ...photos.filter((p) => p.url !== url),
        { ...target, kind },
      ]),
    );
  };

  const changeMemo = (url: string, memo: string) =>
    onChange(photos.map((p) => (p.url === url ? { ...p, memo } : p)));

  /** 사진을 kind 분류의 beforeUrl 앞으로(null 이면 그 분류 맨 뒤로) — 분류가 다르면 분류도 바뀐다. */
  const movePhoto = (
    url: string,
    kind: PhotoKind,
    beforeUrl: string | null,
  ) => {
    const target = photos.find((p) => p.url === url);
    if (!target) return;
    const rest = photos.filter((p) => p.url !== url);
    const moved = { ...target, kind };
    const at = beforeUrl ? rest.findIndex((p) => p.url === beforeUrl) : -1;
    onChange(
      orderPhotos(
        at < 0
          ? [...rest, moved]
          : [...rest.slice(0, at), moved, ...rest.slice(at)],
      ),
    );
  };

  // 사진 끌기 — 그림 부분을 누른 사진(armed)만 끌 수 있고, 끄는 중인 사진(dragUrl)과 놓일 자리(dropAt)로 표시를 그린다.
  const [armed, setArmed] = useState<string | null>(null);
  const [dragUrl, setDragUrl] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{
    url: string;
    side: "before" | "after";
  } | null>(null);
  const endDrag = () => {
    setArmed(null);
    setDragUrl(null);
    setDropAt(null);
    setDragKind(null);
  };
  const showDropAt = (next: typeof dropAt) => {
    if (next?.url !== dropAt?.url || next?.side !== dropAt?.side)
      setDropAt(next);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>, kind: PhotoKind) => {
    e.preventDefault();
    if (dragUrl) {
      // 줄의 빈 곳에 놓으면 그 분류 맨 뒤로.
      movePhoto(dragUrl, kind, null);
      endDrag();
      return;
    }
    setDragKind(null);
    void addFiles(e.dataTransfer.files, kind);
  };

  return (
    <section className="flex flex-col gap-[16px]">
      <div className="flex flex-col gap-[4px]">
        <div className="flex items-center gap-[8px]">
          <h2 className="text-lg font-bold leading-[28px] text-black">
            매장 사진
            {required && (
              <span aria-hidden className="ml-[2px] text-[var(--danger)]">
                *
              </span>
            )}
          </h2>
          <Chip size="sm">{photos.length}장</Chip>
        </div>
        {photos.length > 1 && (
          <p className="break-keep text-sm text-disabled">
            사진을 끌어서 순서를 바꿀 수 있습니다. 맨 앞 사진이 대표입니다.
          </p>
        )}
        {note && <p className="break-keep text-sm text-tone-4a5565">{note}</p>}
        {fieldError && <p className={HERO_ERROR_CLASS}>{fieldError}</p>}
      </div>

      <div className="flex flex-col divide-y divide-gray-100">
        {PHOTO_KINDS.map((kind) => {
          const list = photos.filter((p) => p.kind === kind);
          const busy = progress?.kind === kind;
          return (
            <div
              key={kind}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragUrl) {
                  // 사진 위가 아닌 빈 곳 — 그 분류 맨 뒤에 놓인다(이미 맨 뒤면 표시 없음). 빈 분류는 줄 전체를 칠한다.
                  e.dataTransfer.dropEffect = "move";
                  const last = list[list.length - 1];
                  if (last) {
                    if (dragKind) setDragKind(null);
                    showDropAt(
                      last.url === dragUrl
                        ? null
                        : { url: last.url, side: "after" },
                    );
                  } else {
                    showDropAt(null);
                    if (dragKind !== kind) setDragKind(kind);
                  }
                  return;
                }
                if (!uploading) setDragKind(kind);
              }}
              onDragLeave={() => {
                if (!dragUrl) setDragKind(null);
              }}
              onDrop={(e) => onDrop(e, kind)}
              className={cn(
                "-mx-[12px] flex flex-col gap-[10px] rounded-[12px] px-[12px] py-[14px] transition-colors sm:flex-row sm:items-start",
                dragKind === kind && "bg-primary-50",
              )}
            >
              <div
                className={cn(
                  "flex w-[120px] shrink-0 flex-col gap-[2px]",
                  list.length ? "sm:pt-[6px]" : "sm:self-center",
                )}
              >
                <div className="flex items-center gap-[6px]">
                  <span className="text-sm font-semibold text-black">
                    {PHOTO_KIND_LABEL[kind]}
                  </span>
                  <span className="text-xs text-disabled">{list.length}</span>
                </div>
                {ADMIN_ONLY_PHOTO_KINDS.includes(kind) && (
                  <span className="text-[11px] leading-[16px] text-disabled">
                    어드민에서만 보임
                  </span>
                )}
              </div>
              {/* 좌우 8px 여백(-mx로 자리는 그대로) — 맨 앞 · 맨 뒤에 놓일 자리 선이 가로 스크롤 칸에 잘리지 않게. */}
              <div className="-mx-[8px] flex min-w-0 flex-1 items-stretch gap-[10px] overflow-x-auto px-[8px] pb-[2px]">
                {list.map((photo, i) => {
                  // 같은 분류에서 오른쪽으로 옮기면 놓은 사진 뒤, 왼쪽으로 · 다른 분류에서 오면 앞.
                  const from = dragUrl
                    ? list.findIndex((p) => p.url === dragUrl)
                    : -1;
                  const side = from >= 0 && from < i ? "after" : "before";
                  return (
                    <div
                      key={photo.url}
                      draggable={!uploading && armed === photo.url}
                      onDragStart={(e) => {
                        if (uploading || armed !== photo.url) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.effectAllowed = "move";
                        // text/plain 이 아닌 이름 — 메모 칸 같은 입력칸에 놓여도 주소 글자가 들어가지 않게.
                        e.dataTransfer.setData(
                          "application/x-admix-photo",
                          photo.url,
                        );
                        setDragUrl(photo.url);
                      }}
                      onDragOver={(e) => {
                        if (!dragUrl) return; // 파일은 줄이 받는다.
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = "move";
                        if (dragKind) setDragKind(null);
                        showDropAt(
                          photo.url === dragUrl
                            ? null
                            : { url: photo.url, side },
                        );
                      }}
                      onDrop={(e) => {
                        if (!dragUrl) return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (photo.url !== dragUrl) {
                          movePhoto(
                            dragUrl,
                            kind,
                            side === "after"
                              ? (list[i + 1]?.url ?? null)
                              : photo.url,
                          );
                        }
                        endDrag();
                      }}
                      onDragEnd={endDrag}
                      className={cn(
                        "relative flex shrink-0 transition-opacity",
                        dragUrl === photo.url && "opacity-40",
                      )}
                    >
                      {/* 놓일 자리 — 사진 사이 틈(10px) 가운데 보라 세로 선. */}
                      {dropAt?.url === photo.url && (
                        <span
                          aria-hidden
                          className={cn(
                            "pointer-events-none absolute top-0 bottom-0 z-30 w-[3px] rounded-full bg-primary-500",
                            dropAt.side === "before"
                              ? "-left-[6.5px]"
                              : "-right-[6.5px]",
                          )}
                        />
                      )}
                      <PhotoTile
                        photo={photo}
                        isCover={i === 0}
                        disabled={uploading}
                        onArm={() => setArmed(photo.url)}
                        onDisarm={() => {
                          if (!dragUrl) setArmed(null);
                        }}
                        onCover={() => makeCover(photo.url)}
                        onRemove={() => remove(photo.url)}
                        onKind={(k) => changeKind(photo.url, k)}
                        onMemo={(memo) => changeMemo(photo.url, memo)}
                      />
                    </div>
                  );
                })}
                <Button
                  variant="ghost"
                  isDisabled={uploading}
                  onPress={() => pick(kind)}
                  className={cn(
                    // 너비는 글자에 맞춘다 — "프로모션 공간 추가"가 줄바꿈되지 않게.
                    "w-auto min-w-[120px] shrink-0 gap-[6px] whitespace-nowrap px-[16px] border-2 border-dashed border-stroke bg-tone-fafafc text-xs font-semibold text-tone-4a5565 data-[hovered=true]:border-primary data-[hovered=true]:text-primary-800",
                    // 사진이 없는 분류는 낮게 — 다섯 줄이 화면을 다 차지하지 않게.
                    list.length
                      ? "h-auto min-h-[112px] flex-col rounded-[10px]"
                      : "h-[44px] rounded-[19px]",
                    busy && "opacity-100",
                  )}
                >
                  {busy ? (
                    <>
                      <Spinner size="sm" />
                      {progress.done}/{progress.total}
                    </>
                  ) : (
                    `${PHOTO_KIND_LABEL[kind]} 추가`
                  )}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void addFiles(e.target.files, targetKind.current);
          e.target.value = "";
        }}
      />
    </section>
  );
}

function PhotoTile({
  photo,
  isCover,
  disabled,
  onArm,
  onDisarm,
  onCover,
  onRemove,
  onKind,
  onMemo,
}: {
  photo: StorePhoto;
  /** 이 분류의 대표 사진(분류마다 첫 장). */
  isCover: boolean;
  disabled: boolean;
  /** 그림 부분을 눌렀을 때 — 이 사진을 끌 수 있게 한다(별 · 휴지통 버튼은 빼고). */
  onArm: () => void;
  onDisarm: () => void;
  onCover: () => void;
  onRemove: () => void;
  onKind: (kind: PhotoKind) => void;
  onMemo: (memo: string) => void;
}) {
  const src = mediaSrc(photo.url);
  const kindLabel = PHOTO_KIND_LABEL[photo.kind];
  return (
    <Card className="group relative w-[160px] shrink-0 gap-0 overflow-hidden p-0">
      <div
        title={disabled ? undefined : "끌어서 순서 바꾸기"}
        onPointerDown={(e) => {
          if (disabled || (e.target as HTMLElement).closest("button")) return;
          onArm();
        }}
        onPointerUp={onDisarm}
        onPointerCancel={onDisarm}
        className={cn(
          "relative aspect-[4/3] w-full bg-zinc-100",
          !disabled && "cursor-grab active:cursor-grabbing",
        )}
      >
        {/* 끌기 손잡이 표시 — 마우스를 올렸을 때만 그림 아래 가운데에 은은하게. */}
        {!disabled && (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-[6px] left-1/2 z-10 flex -translate-x-1/2 items-center rounded-full bg-black/45 px-[8px] py-[2px] text-white opacity-0 transition-opacity group-hover:opacity-100"
          >
            <GripHorizontal className="size-[14px]" />
          </span>
        )}
        <Image
          src={src}
          alt=""
          fill
          sizes="160px"
          unoptimized={!isOptimizable(src)}
          className="pointer-events-none object-cover"
        />
        <Button
          isIconOnly
          size="sm"
          variant={isCover ? "primary" : "tertiary"}
          aria-label={
            isCover ? `${kindLabel} 대표 사진` : `${kindLabel} 대표 사진으로`
          }
          isDisabled={disabled || isCover}
          onPress={onCover}
          className="absolute left-[6px] top-[6px] z-20 data-[disabled=true]:opacity-100"
        >
          <Star className={cn("size-[14px]", isCover && "fill-current")} />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="tertiary"
          aria-label="사진 삭제"
          isDisabled={disabled}
          onPress={onRemove}
          className="absolute right-[6px] top-[6px] z-20"
        >
          <Trash2 className="size-[14px]" />
        </Button>
      </div>
      <div className="flex flex-col gap-[6px] p-[6px]">
        <HeroSelect
          ariaLabel="사진 분류"
          allowEmpty={false}
          isDisabled={disabled}
          value={photo.kind}
          onChange={(v) => onKind(v as PhotoKind)}
          options={PHOTO_KINDS.map((k) => ({
            value: k,
            label: PHOTO_KIND_LABEL[k],
          }))}
        />
        <Input
          variant="secondary"
          fullWidth
          aria-label="사진 메모"
          placeholder="메모"
          maxLength={PARTNERS_PHOTO_MEMO_MAX_LEN}
          disabled={disabled}
          value={photo.memo ?? ""}
          onChange={(e) => onMemo(e.target.value)}
          className="text-xs"
        />
        {photo.uploadedAt && (
          <p className="px-[2px] text-[11px] leading-[16px] text-disabled">
            {formatDate(photo.uploadedAt)} 업로드
          </p>
        )}
      </div>
    </Card>
  );
}

/** "10:00" ↔ TimeField 값(24시간). */
const timeOf = (hhmm: string): Time | null => {
  try {
    return hhmm ? parseTime(hhmm) : null;
  } catch {
    return null;
  }
};
const hhmmOf = (t: { hour: number; minute: number } | null) =>
  t
    ? `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`
    : "";

function HourInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hhmm: string) => void;
}) {
  return (
    <TimeField
      aria-label={label}
      hourCycle={24}
      value={timeOf(value)}
      onChange={(t) => onChange(hhmmOf(t))}
      className="w-[120px]"
    >
      <TimeField.Group variant="secondary" fullWidth>
        <TimeField.Input>
          {(segment) => <TimeField.Segment segment={segment} />}
        </TimeField.Input>
      </TimeField.Group>
    </TimeField>
  );
}

/**
 * 운영 시간 — 요일 구분(매일 · 평일 · 주말(공휴일) · 월~일) Select + 여는 · 닫는 시간 TimeField. 줄마다 다른 요일 구분,
 * 같은 날을 덮는 구분은 함께 못 고른다(매일이던 한 줄은 "추가"하면 평일 + 주말로 나뉜다). 11-27 사용자: 요일별 고르기.
 */
export function BusinessHoursEditor({
  value,
  onChange,
}: {
  value: StoreHours;
  onChange: (next: StoreHours) => void;
}) {
  const slots = value.slots;
  const days = slots.map((s) => s.days);
  // 줄을 바꾸거나 지운 뒤 — 뺄 줄이 사라진 "○요일 외 …" 줄은 평일 · 매일로 바꾼다.
  const withSlots = (next: StoreHours["slots"]) => {
    const fixed = normalizeHoursDays(next.map((s) => s.days));
    onChange({
      ...value,
      slots: next.map((s, j) => ({ ...s, days: fixed[j] })),
    });
  };
  const setSlot = (i: number, patch: Partial<StoreHours["slots"][number]>) =>
    withSlots(slots.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  // 새 줄 — "매일" 한 줄이면 평일 + 주말로 나누고, 아니면 이미 고른 줄과 겹치지 않는 첫 요일 구분을
  // 마지막 줄 시간 그대로 더한다(평일 → 주말(공휴일) → 월요일 … 순, 11-27 요일별 고르기).
  const onlyDaily = slots.length === 1 && slots[0].days === "daily";
  const nextDays = nextHoursDays(slots);
  const canAdd = onlyDaily || nextDays !== null;
  const addSlot = () => {
    const last = slots[slots.length - 1];
    if (!last) return;
    const copy = { open: last.open, close: last.close };
    if (onlyDaily) {
      onChange({
        ...value,
        slots: [
          { ...last, days: "weekday" },
          { days: "weekend", ...copy },
        ],
      });
      return;
    }
    if (!nextDays) return;
    onChange({ ...value, slots: [...slots, { days: nextDays, ...copy }] });
  };

  const removeSlot = (i: number) => {
    const rest = slots.filter((_, j) => j !== i);
    withSlots(rest.length ? rest : EMPTY_HOURS.slots);
  };

  // 다른 줄과 같은 날을 덮는 구분은 빼고, "○요일 외 평일"처럼 다른 줄을 보고 이름을 붙여 보여 준다.
  const optionsFor = (i: number) => hoursDayOptions(days, i);

  return (
    <div className="flex flex-col gap-[8px]">
      {slots.map((slot, i) => (
        <div key={i} className="flex flex-wrap items-center gap-[8px]">
          <div className="w-[160px]">
            <HeroSelect
              ariaLabel={`운영 시간 ${i + 1} 요일`}
              allowEmpty={false}
              value={slot.days}
              onChange={(v) => setSlot(i, { days: v as HoursDays })}
              options={optionsFor(i)}
            />
          </div>
          <HourInput
            label={`${hoursDaysLabel(slot.days, days)} 여는 시간`}
            value={slot.open}
            onChange={(open) => setSlot(i, { open })}
          />
          <span className="text-sm text-disabled">~</span>
          <HourInput
            label={`${hoursDaysLabel(slot.days, days)} 닫는 시간`}
            value={slot.close}
            onChange={(close) => setSlot(i, { close })}
          />
          {slots.length > 1 && (
            <Button
              isIconOnly
              size="sm"
              variant="tertiary"
              aria-label={`${hoursDaysLabel(slot.days, days)} 운영 시간 빼기`}
              onPress={() => removeSlot(i)}
            >
              <Trash2 className="size-[14px]" />
            </Button>
          )}
        </div>
      ))}
      {canAdd && (
        <Button
          size="sm"
          variant="tertiary"
          className="w-fit"
          onPress={addSlot}
        >
          <Plus className="size-[14px]" />
          운영 시간 추가
        </Button>
      )}
    </div>
  );
}

/** 휴무일 — 요일 · 공휴일을 여러 개 고른다(HeroUI Autocomplete, 검색해서 고르기). */
export function ClosedDaysPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const { contains } = useFilter({ sensitivity: "base" });
  return (
    <Autocomplete
      aria-label="휴무일"
      selectionMode="multiple"
      variant="secondary"
      placeholder="선택"
      className="max-w-[440px]"
      fullWidth
      value={value}
      onChange={(keys) => {
        const picked = new Set((keys as (string | number)[]).map(String));
        // 고른 순서가 아니라 월 → 일 → 공휴일 순으로 둔다.
        onChange(
          CLOSED_DAYS.filter((d) => picked.has(d.value)).map((d) => d.value),
        );
      }}
    >
      <Autocomplete.Trigger>
        <Autocomplete.Value />
        <Autocomplete.ClearButton />
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      <Autocomplete.Popover>
        <Autocomplete.Filter filter={contains}>
          <SearchField autoFocus aria-label="휴무일 검색" variant="secondary">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="검색" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox>
            {CLOSED_DAYS.map((d) => (
              <ListBox.Item key={d.value} id={d.value} textValue={d.label}>
                {d.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}

/**
 * 위치 탭 지도 — 주소를 고르면 그 자리에 콜라보 핀(매장명 말풍선)을 꽂아 보여 준다. 위치를 찾는 중 · 주소가 없을 때 ·
 * 위치를 못 찾았을 때는 같은 크기 자리에 안내 글만. active 가 아니면(숨은 탭) 지도를 그리지 않는다 — 크기 0 에서 만들지 않게.
 */
function LocationPreview({
  active,
  coords,
  locating,
  hasAddress,
  name,
}: {
  active: boolean;
  coords: { lat: number; lng: number } | null;
  locating: boolean;
  hasAddress: boolean;
  name: string;
}) {
  const box = "h-[240px] w-full overflow-hidden rounded-[12px] md:h-[320px]";
  if (coords && !locating)
    return active ? (
      <StoreLocationMap
        latitude={coords.lat}
        longitude={coords.lng}
        name={name}
        level={3}
        className={box}
      />
    ) : (
      <div className={box} />
    );
  return (
    <div
      className={cn(
        box,
        "flex items-center justify-center bg-gray-50 px-[16px] text-center text-sm text-disabled",
      )}
    >
      {locating ? (
        <span className="inline-flex items-center gap-[8px]">
          <Spinner size="sm" />
          위치 찾는 중
        </span>
      ) : hasAddress ? (
        "이 주소의 위치를 찾지 못했습니다. 저장하면 주소로 한 번 더 찾습니다."
      ) : (
        "주소를 검색하면 여기에 지도가 보입니다."
      )}
    </div>
  );
}
