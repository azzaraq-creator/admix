/**
 * 콜라보 의뢰 기획안 차수(085, 2026-11-12 사용자) — 어드민 · 광고주 화면이 같이 쓰는 타입 · 비교 · 계산.
 *
 * 흐름: 광고주 의뢰서(0차) → admix가 항목별로 고쳐 보냄(proposed) ⇄ 광고주가 다시 고쳐 보냄(revised) → 광고주 확정(confirmed).
 * 서버(collab_request_service)가 차수마다 내용 전부를 쌓고, 화면은 "상대가 마지막으로 보낸 차수(수정 전)"와
 * "마지막 차수(수정 후)"를 항목별로 나란히 보여 준다. 항목 키 · 비교 규칙은 서버 FIELD_KEYS · _field_value 와 같다.
 */
import {
  COURSE,
  ITEM_LABEL,
  MAKE_DAYS,
  MIN_PREP_DAYS,
  PREP_LABEL,
  PREP_OF,
  businessDaysBetween,
  checkpoints,
  chosenMidReports,
  estimateOf,
  estimateText,
  kstDate,
  makeItems,
  mdw,
  requestPlanPreviewOf,
  scheduleOf,
  typeOfPrep,
  type AdvCollab,
  type BaseItem,
  type PrepKey,
  type Schedule,
  type StoreRef,
} from "@/lib/advertiserPreview";
import type { CollabGrade, PartnersStore } from "@/lib/partners";
import { COLLAB_OPS_DEFAULT, PREVIEW_TODAY, addDays, kst, periodDays } from "@/lib/partnersPreview";
import { formatPhone } from "@/lib/phone";

// ── 서버 모양 ─────────────────────────────────────────────────────────

export interface PlanItem {
  key: string;
  prep: PrepKey;
  note: string;
  /** admix 제작 가능 확인(12-01) — admix 제작(prep admix)일 때 admix가 적는다. 없으면 확인 전. */
  makeCheck?: MakeCheck | null;
}

/**
 * admix 제작 가능 확인(12-01 사용자: "의뢰서, 기획안 적을 때 admix 제작이 있으면 제작이 가능한지 체크해서 알려주는 기능",
 * "admix가 확인해 표시") — checking 확인 중(같은 날 "확인 중도 넣어줘") · ok 제작 가능 · hard 어려움(사유 필수).
 * 광고주가 조건을 고치면 서버가 지운다(다시 확인).
 */
export interface MakeCheck {
  status: "checking" | "ok" | "hard";
  note: string | null;
}
export const MAKE_CHECK_LABEL: Record<MakeCheck["status"], string> = {
  checking: "제작 확인 중",
  ok: "제작 가능",
  hard: "제작 어려움",
};

/** 제작 가능 확인 한 줄 글 — admix 제작이 아니면 "". 기획안 고치기 "지금" 줄에 붙인다. */
export function makeCheckText(item: Pick<PlanItem, "prep" | "makeCheck"> | undefined): string {
  if (item?.prep !== "admix") return "";
  const ch = item.makeCheck;
  if (!ch) return "제작 가능 여부 확인 전";
  return [MAKE_CHECK_LABEL[ch.status], blank(ch.note)].filter(Boolean).join(" · ");
}

/** 지정 희망 매장 — 차수에 넣은 그때 이름 · 지역 · 등급 · 금액. */
export interface PlanStore {
  id: string;
  code?: string | null;
  name: string;
  area: string;
  grade: string | null;
  fee: number | null;
  /** 휴무일(요일 · 공휴일 키) — 서버가 매장에서 붙여 준다. */
  closed?: string[] | null;
}

export interface PlanEstimate {
  total?: number;
  preferred?: number;
  rest?: number;
  avg?: number;
  negotiable?: number;
}

/**
 * 추가 기획 첨부(2026-11-12 사용자: "어드민도 파일을 첨부할 수 있게") — id "request" 는 광고주가 의뢰서에 붙인 파일(0차부터),
 * 나머지는 admix 가 기획안에 붙인 파일(먼저 올려 두고 보낼 때 차수에 넣는다). 광고주는 기획안에서 첨부를 바꾸지 않는다.
 */
export interface PlanFile {
  id: string;
  name: string;
  size: number | null;
  by: PlanAuthor;
}

/** 기획안 첨부 — 의뢰서 첨부와 같은 확장자 · 20MB, 차수 하나에 10개까지. */
export const PLAN_FILE_ACCEPT = ".pdf,.ppt,.pptx,.key,.doc,.docx,.hwp,.hwpx,.xls,.xlsx,.zip,image/*";
export const PLAN_FILE_MAX = 20 * 1024 * 1024;
export const PLAN_FILE_MAX_COUNT = 10;

/**
 * 매장 운영(2026-11-27 사용자: "시작 전에 해야 할 거를 광고주나 어드민이 기획안 확정하기 전에 작성을 어딘가에서 할 거 같은데")
 * — 기획안 차수에서 적고(admix · 광고주 모두 고친다) 매장 모집을 시작하면 콜라보의 같은 칸으로 넘어간다(서버 OPS_FIELDS).
 * 처음 의뢰서(0차)엔 없다. 비어 있으면 매장 화면이 예전 고정 문구(지급 시점 · 점검 사진)를 보인다.
 */
export interface PlanOps {
  /** 설치 자리 — 매장 "시작 전 · 자리 … 비워 두기". */
  space?: string | null;
  /** 직원 안내 멘트 — 매장 "시작 전 · 직원". */
  staffScript?: string | null;
  /** 점검 사진 요청 — 비면 "남은 수량이 보이게 사진 한 장". */
  checkPhoto?: string | null;
  /** 매장 혜택(받는 것)과 지급 시점 — 한 항목으로 비교한다. 지급 시점이 비면 "콜라보 시작 전 지급". */
  benefit?: string | null;
  benefitWhen?: string | null;
}

export const OPS_KEYS = ["space", "staffScript", "checkPhoto", "benefit"] as const;
export type OpsKey = (typeof OPS_KEYS)[number];
export const OPS_LABEL: Record<OpsKey, string> = {
  space: "설치 자리",
  staffScript: "직원 안내 멘트",
  checkPhoto: "점검 사진",
  // "매장 혜택" → "받을 것"(11-27 사용자: "혜택이 아니라 받을 것 아니야?" — 매장 콜라보 상세 "받는 것"과 같은 뜻).
  benefit: "받을 것",
};
/** 비어 있을 때 매장 화면에 나가는 문구(콜라보 상세 · 확인 항목과 같다). */
export const OPS_DEFAULT = COLLAB_OPS_DEFAULT;
/** 글자 수 — 서버 OPS_FIELDS 와 같다. */
export const OPS_MAX = { space: 200, staffScript: 500, checkPhoto: 200, benefit: 200, benefitWhen: 100 } as const;

/** 콜라보 담당자 — 이름 · 전화번호(숫자만) · 직책 또는 소속팀. */
export interface PlanContact {
  name: string;
  phone: string;
  role: string;
}

/** 한 차수의 고칠 수 있는 내용 전부(회사 · 남긴 말은 의뢰서 그대로). */
export interface PlanContent {
  title: string;
  summary: string | null;
  /**
   * 담당자(2026-11-27 사용자: "담당자의 정보도 수정할 수 있게") — 서버가 늘 채워 준다(담당자 없는 옛 차수는 앞 차수 것을 이어받는다).
   * 기획안에선 비워도 되고, 적은 전화번호는 형식만 본다.
   */
  contact?: PlanContact | null;
  startDate: string;
  endDate: string;
  /**
   * 중간 보고 날(11-18 사용자: "중간 보고를 언제 할지도 어드민에서 같이 선택") — 진행 기간 안의 하루, 어드민만 고른다.
   * 비어 있으면 진행 기간의 50% 날(midReportsOf). 처음 의뢰서 · 예전 차수엔 없다.
   */
  midReport?: string | null;
  /**
   * 중간 보고 날 여러 개(2026-11-27 사용자: "중간 보고를 추가할 수도 있게") — 날짜순, 최대 MID_REPORT_MAX. 있으면 midReport 대신 쓴다.
   * 비어 있으면 진행 기간의 50% 날 하나. 모집을 시작하면 매장 점검일(check1~3)이 된다.
   */
  midReports?: string[] | null;
  course: string;
  minStores: number;
  targetStores: number;
  items: PlanItem[];
  /** 매장 운영 — 처음 의뢰서 · 예전 차수엔 없다(null). */
  ops?: PlanOps | null;
  extraPlan: string | null;
  /** 추가 기획 첨부 — 서버가 늘 채워 준다(첨부 전 옛 차수는 앞 차수 목록을 이어받는다). */
  files?: PlanFile[];
  preferred: PlanStore[];
  estimate: PlanEstimate | null;
  schedule: Record<string, string | number | boolean | string[]> | null;
}

/** 중간 보고는 최대 3번 — 매장 점검일 check1 · check2 · check3(서버 MID_REPORT_MAX). */
export const MID_REPORT_MAX = 3;

export type PlanAuthor = "admix" | "advertiser";

export interface PlanRound {
  round: number;
  author: PlanAuthor;
  baseRound: number;
  content: PlanContent;
  /** 항목별 수정 이유 {항목 키: 글}. */
  notes: Record<string, string>;
  changed: string[];
  createdAt: string;
}

/** 의뢰 응답에 붙는 기획안 — 0차(처음 의뢰서) · 차수들 · 확정한 때. */
export interface PlanBlock {
  original: PlanContent;
  rounds: PlanRound[];
  confirmedAt: string | null;
  /** 실제 모집 시작일(YYYY-MM-DD, 11-26) — 어드민이 매장 모집을 연 날. 아직이면 null. */
  recruitStart?: string | null;
}

/** 의뢰 상태 — submitted(접수) · proposed(admix 기획안 보냄) · revised(광고주가 고쳐 보냄) · confirmed · cancelled. */
export type CollabRequestStatus = "submitted" | "proposed" | "revised" | "confirmed" | "cancelled";

/** 차수 보내기 — 서버 PlanRoundIn. */
export interface PlanRoundPayload {
  content: Omit<PlanContent, "preferred"> & { preferredIds: string[] };
  notes: Record<string, string>;
  baseRound: number;
}

// ── 항목 ─────────────────────────────────────────────────────────────

export const BASE_ITEMS = Object.keys(ITEM_LABEL) as BaseItem[];

export type PlanFieldKey =
  | "title"
  | "summary"
  | "contact"
  | "period"
  | "midReport"
  | "course"
  | "stores"
  | `item:${BaseItem}`
  | `ops:${OpsKey}`
  | "extraPlan"
  | "preferred";

export const itemKey = (k: BaseItem): PlanFieldKey => `item:${k}`;
export const opsKey = (k: OpsKey): PlanFieldKey => `ops:${k}`;

/** 화면 순서 — 의뢰서 칸 순서와 같다. 기본안은 6가지가 각각 한 항목. */
export const PLAN_FIELDS: { key: PlanFieldKey; label: string }[] = [
  { key: "title", label: "캠페인명" },
  { key: "summary", label: "한 줄 소개" },
  { key: "contact", label: "담당자" },
  { key: "period", label: "진행 기간" },
  { key: "midReport", label: "중간 보고" },
  { key: "course", label: "모집 코스" },
  { key: "stores", label: "매장 수" },
  ...BASE_ITEMS.map((k) => ({ key: itemKey(k), label: `기본안 · ${ITEM_LABEL[k]}` })),
  ...OPS_KEYS.map((k) => ({ key: opsKey(k), label: `매장 운영 · ${OPS_LABEL[k]}` })),
  { key: "extraPlan", label: "추가 기획" },
  { key: "preferred", label: "지정 희망 매장" },
];

export const fieldLabel = (k: string) => PLAN_FIELDS.find((f) => f.key === k)?.label ?? k;

const itemOf = (c: PlanContent, k: BaseItem) => c.items.find((x) => x.key === k);
export const filesOf = (c: PlanContent | null | undefined): PlanFile[] => c?.files ?? [];
const blank = (v: string | null | undefined) => (v ?? "").trim();
const opsOf = (c: PlanContent): PlanOps => c.ops ?? {};
const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
/** 담당자 — 빈 칸은 ""(담당자가 없는 차수와 같게 본다). */
export const contactOf = (c: Pick<PlanContent, "contact">): PlanContact => ({
  name: blank(c.contact?.name),
  phone: digits(c.contact?.phone),
  role: blank(c.contact?.role),
});

/** 항목 하나의 비교 값(문자열) — 빈 글자와 없음은 같게 본다. 서버 _field_value 와 같은 규칙. */
export function fieldValue(c: PlanContent, k: PlanFieldKey): string {
  switch (k) {
    case "title":
    case "summary":
      return blank(c[k]);
    case "extraPlan":
      // 추가 기획 = 글 + 첨부 — 파일을 붙이거나 빼도 이 항목이 '수정'(서버와 같다).
      return `${blank(c.extraPlan)}|${filesOf(c)
        .map((f) => f.id)
        .join(",")}`;
    case "course":
      return c.course;
    case "contact": {
      // 서버 _field_value 와 같다 — 셋 다 비면 "", 담당자 없는 옛 차수도 "".
      const ct = contactOf(c);
      return ct.name || ct.phone || ct.role ? `${ct.name}|${ct.phone}|${ct.role}` : "";
    }
    case "period":
      return `${c.startDate}~${c.endDate}`;
    case "midReport":
      // 실제 날로 비교 — 둘 다 비어 있어도 진행 기간이 바뀌어 50% 날이 옮겨졌으면 '수정'(서버 _effective_mid_reports 와 같다).
      return midReportsOf(c)
        .map((k) => k.date)
        .join(",");
    case "stores":
      return `${c.minStores}/${c.targetStores}`;
    case "preferred":
      return c.preferred.map((p) => p.id).join(",");
    case "ops:benefit":
      // 매장 혜택은 지급 시점과 한 항목 — 시점만 바꿔도 '수정'(서버와 같다).
      return blank(opsOf(c).benefit) || blank(opsOf(c).benefitWhen)
        ? `${blank(opsOf(c).benefit)}|${blank(opsOf(c).benefitWhen)}`
        : "";
    case "ops:space":
    case "ops:staffScript":
    case "ops:checkPhoto":
      return blank(opsOf(c)[k.slice(4) as OpsKey]);
    default: {
      // 제작 가능 확인(admix 제작만)도 비교에 — 확인만 바꿔도 '수정'(12-01 사용자 "제작 확인 중, 제작 가능, 제작 어려움도
      // 2차 수정 내역에 보이게 해줘"). 서버 _field_value 와 같다.
      const row = itemOf(c, k.slice(5) as BaseItem);
      if (!row) return "";
      const check = row.prep === "admix" && row.makeCheck ? `|${row.makeCheck.status}|${blank(row.makeCheck.note)}` : "";
      return `${row.prep}|${blank(row.note)}${check}`;
    }
  }
}

export const changedKeys = (a: PlanContent, b: PlanContent): PlanFieldKey[] =>
  PLAN_FIELDS.map((f) => f.key).filter((k) => fieldValue(a, k) !== fieldValue(b, k));

/** 두 차수 어느 쪽에도 없는 기본안 · 비어 있는 매장 운영 칸은 줄로 보이지 않는다. */
export function shownFields(...cs: (PlanContent | null | undefined)[]) {
  return PLAN_FIELDS.filter((f) => {
    if (f.key.startsWith("ops:")) return cs.some((c) => c && fieldValue(c, f.key));
    if (!f.key.startsWith("item:")) return true;
    const k = f.key.slice(5) as BaseItem;
    return cs.some((c) => c && itemOf(c, k));
  });
}

// ── 차수 ─────────────────────────────────────────────────────────────

export interface PlanVersion {
  round: number;
  author: PlanAuthor;
  content: PlanContent;
  notes: Record<string, string>;
  createdAt?: string;
}

export function versionsOf(b: PlanBlock, requestedAt?: string): PlanVersion[] {
  return [
    { round: 0, author: "advertiser", content: b.original, notes: {}, createdAt: requestedAt },
    ...b.rounds.map((r) => ({
      round: r.round,
      author: r.author,
      content: r.content,
      notes: r.notes ?? {},
      createdAt: r.createdAt,
    })),
  ];
}

/**
 * 지금 펼쳐 볼 비교 — 이 차수(after)와 바로 앞 차수(before), 수정 이유는 이 차수 것만.
 * 11-27 사용자: "2차에서 수정된 내용은 3차에서 수정으로 뜨면 안 되지" — 같은 쪽이 잇달아 보내도(admix가 2 · 3차) 앞 차수와 비교한다
 * (예전엔 상대가 마지막으로 보낸 차수와 비교해 2차 수정이 3차에도 '수정'으로 떴다). 서버 round.changed 와 같은 기준.
 * at — 지난 차수를 펼쳐 볼 때 그 차수의 자리(versions 순서). 없으면 마지막 차수.
 */
export function compareOf(b: PlanBlock, requestedAt?: string, at?: number) {
  const versions = versionsOf(b, requestedAt);
  const idx = at == null ? versions.length - 1 : Math.min(Math.max(at, 0), versions.length - 1);
  const after = versions[idx];
  const before = idx > 0 ? versions[idx - 1] : null;
  const notes: Record<string, string> = { ...after.notes };
  const changed = before ? changedKeys(before.content, after.content) : [];
  return { versions, before, after, notes, changed };
}

export const latestRound = (b: PlanBlock) => b.rounds[b.rounds.length - 1]?.round ?? 0;
export const latestContent = (b: PlanBlock) => b.rounds[b.rounds.length - 1]?.content ?? b.original;

export const AUTHOR_LABEL: Record<PlanAuthor, string> = { admix: "admix", advertiser: "광고주" };
/** 브랜드(광고주)가 보는 /partners 화면 이름 — "광고주" 대신 "브랜드"(11-27 사용자: "광고주 말고 브랜드로"). 어드민은 AUTHOR_LABEL. */
export const BRAND_AUTHOR_LABEL: Record<PlanAuthor, string> = { admix: "admix", advertiser: "브랜드" };

/**
 * 화면 차수 번호 — 광고주가 처음 보낸 의뢰서(서버 0차)가 "1차", 그다음부터 하나씩(2026-11-12 사용자: "처음이 아니라
 * 1차 의뢰서로 해서 n차로"). 서버 · 저장 값은 그대로 0부터.
 */
export const roundNo = (round: number) => round + 1;

/** 차수 이름 — 1차 의뢰서 · 2차 · admix · 3차 · 광고주 …(광고주 화면도 같다). */
export const roundLabel = (v: Pick<PlanVersion, "round" | "author">, labels: Record<PlanAuthor, string> = AUTHOR_LABEL) =>
  v.round === 0 ? "1차 의뢰서" : `${roundNo(v.round)}차 · ${labels[v.author]}`;

// ── 보이는 글 ────────────────────────────────────────────────────────

const dot = (d: string) => d.replace(/-/g, ".");

export function courseText(course: string) {
  const c = COURSE[course === "rush" ? "rush" : "standard"];
  return `모집 ${c.label} (${c.detail})`;
}

export function storeText(p: PlanStore) {
  return [p.name, p.area].filter(Boolean).join(" · ");
}

/** 항목 값 글 — 비교 칸에 그대로 쓴다. 기본안이 없으면 "넣지 않음". */
export function fieldText(c: PlanContent, k: PlanFieldKey): string {
  switch (k) {
    case "title":
      return c.title || "-";
    case "summary":
      return blank(c.summary) || "-";
    case "contact": {
      const ct = contactOf(c);
      const who = [ct.name, ct.role && `(${ct.role})`].filter(Boolean).join(" ");
      return [who, formatPhone(ct.phone)].filter(Boolean).join(" · ") || "-";
    }
    case "extraPlan":
      // 글 없이 첨부만 있으면 글 칸은 비우고 아래 파일 줄만 보인다.
      return blank(c.extraPlan) || (filesOf(c).length ? "" : "-");
    case "course":
      return courseText(c.course);
    case "period":
      return c.startDate && c.endDate
        ? `${dot(c.startDate)} ~ ${dot(c.endDate)} · 총 ${periodDays(c.startDate, c.endDate)}일`
        : "-";
    case "midReport": {
      const list = midReportsOf(c);
      if (!list.length) return "-";
      // 고른 날이든 기본(기간 50%) 날이든 같은 모양(11-26 사용자: "(기간의 50%) 없애줘"). 여러 번이면 날짜순으로 잇는다.
      return list.map((m) => `${mdw(m.date)} · 진행 ${m.day}일차`).join(", ");
    }
    case "stores":
      return `최소 ${c.minStores}곳 · 목표 ${c.targetStores}곳`;
    case "preferred":
      return c.preferred.length ? c.preferred.map((p) => p.name).join(", ") : "없음";
    case "ops:benefit": {
      const v = blank(opsOf(c).benefit);
      const when = blank(opsOf(c).benefitWhen);
      if (!v && !when) return "-";
      return `${v || "-"} · ${when || OPS_DEFAULT.benefitWhen}`;
    }
    case "ops:space":
    case "ops:staffScript":
    case "ops:checkPhoto":
      return blank(opsOf(c)[k.slice(4) as OpsKey]) || "-";
    default: {
      const row = itemOf(c, k.slice(5) as BaseItem);
      // 준비 상태를 비워 보낸 의뢰("")는 "준비 상태 미정" — admix가 기획안에서 정한다.
      return row ? `${PREP_LABEL[row.prep] ?? "준비 상태 미정"} · ${blank(row.note) || "-"}` : "넣지 않음";
    }
  }
}

/** 중간 보고 날들 · 진행 n일차 — 고른 날(기간 안, 날짜순)이 있으면 그날들, 없으면 진행 기간의 50% 날 하나. 기간이 없으면 []. */
export function midReportsOf(c: Pick<PlanContent, "startDate" | "endDate" | "midReport" | "midReports">) {
  if (!c.startDate || !c.endDate || c.endDate < c.startDate) return [];
  return checkpoints(c.startDate, c.endDate, chosenMidReports(c));
}

// ── 예상 비용 · 일정 ─────────────────────────────────────────────────

const refOf = (p: PlanStore): StoreRef => ({
  id: p.id,
  name: p.name,
  area: p.area,
  grade: (p.grade as CollabGrade | null) ?? null,
  fee: p.fee,
});

/** 매장 찾기 · 어드민 매장 → 지정 희망 매장 칸. */
export function planStoreOf(s: PartnersStore & { storeCode?: string | null }): PlanStore {
  return {
    id: s.id,
    code: s.storeCode ?? null,
    name: s.name,
    area: [s.city, s.district].filter(Boolean).join(" ") || s.address || "",
    grade: s.collabGrade ?? null,
    fee: s.collabFee ?? null,
  };
}

/** 일정 계산용 — 의뢰서 · 내 콜라보(collabOfRequest)와 같은 준비 기간 규칙. */
function scheduleInputOf(c: PlanContent): Parameters<typeof requestPlanPreviewOf>[0] {
  const rows = c.items.filter((x) => Object.hasOwn(ITEM_LABEL, x.key));
  const items = rows.map((x) => x.key as BaseItem);
  const itemPrep = Object.fromEntries(rows.map((x) => [x.key, PREP_OF[x.prep] ?? PREP_OF.ready])) as AdvCollab["itemPrep"];
  return {
    type: typeOfPrep(items, itemPrep),
    course: c.course === "rush" ? "rush" : "standard",
    startDate: c.startDate,
    endDate: c.endDate,
    prepDays: makeItems({ items, itemPrep }).length ? MAKE_DAYS : MIN_PREP_DAYS,
    targetStores: c.targetStores,
    items,
    itemPrep,
    midReport: chosenMidReports(c),
  };
}

/**
 * 고친 내용으로 예상 비용 · 일정을 다시 계산 — 의뢰서와 같은 계산(나머지 매장은 평균 금액 avg, 오늘 보내면 기준).
 * requestDate — 처음 의뢰서를 낸 날(YYYY-MM-DD). 주면 admix 검토 7영업일을 그날부터 세고, 지났으면 오늘까지 늘린다
 * (11-26 사용자: 기획안이 오갈 때마다 검토를 새로 세지 않는다 — 예전엔 보내는 날부터 7영업일). 없으면 오늘 의뢰한다고 친다.
 * 보낼 때 이 값을 차수에 함께 적는다(참고용).
 */
export function derivedOf(c: PlanContent, avg: number, today = PREVIEW_TODAY, requestDate?: string) {
  const est = estimateOf(c.preferred.map(refOf), c.targetStores, avg);
  const plan = requestPlanPreviewOf(scheduleInputOf(c), today, requestDate);
  const { s } = plan;
  return {
    estimate: { total: est.total, preferred: est.preferred, rest: est.rest, avg: est.avg, negotiable: est.negotiable },
    schedule: {
      requestDate: requestDate ?? today,
      reviewEnd: addDays(s.noticeDate, -1),
      noticeDate: s.noticeDate,
      recruitEnd: s.recruitEnd,
      confirmDue: s.confirmDue,
      installStart: s.installStart,
      installDays: s.installDays,
      startDate: s.startDate,
      endDate: s.endDate,
      midReport: s.checks[0]?.date,
      midReports: s.checks.map((k) => k.date),
      removalDate: s.removalDate,
      prepBusinessDays: Math.max(0, plan.prep),
      makeItems: plan.make,
    },
    tooSoon: plan.tooSoon,
    earliest: plan.earliest,
    tight: plan.tight,
    makeReady: plan.makeReady,
  };
}

/**
 * 확정한 기획안의 일정 — 광고주가 확정한 날이 admix 검토가 끝난 날(승인일)이라 다음 날 모집 공지(11-26 사용자: 빨리 확정하면 앞당겨지고,
 * 늦으면 검토가 길어진다). 차수에 적힌 일정은 그 차수를 보낸 때 기준이라, 확정 기획안 서류는 이걸로 다시 적는다.
 * requestDate — 처음 의뢰한 날(YYYY-MM-DD), confirmedAt — 확정 시각(ISO).
 * recruitStart — 어드민이 매장 모집을 연 날(11-26 사용자: "시작 누른 순간 바로 모집 시작 … 일정도 바뀌어야"). 있으면 그날이 모집 공지,
 * 모집 마감 · 검토 · 확정이 그날부터 다시 센다. admix 검토 끝은 확정한 날(모집을 늦게 열어도 검토가 늘지 않게).
 */
export function confirmedScheduleOf(
  c: PlanContent,
  requestDate: string,
  confirmedAt: string,
  recruitStart?: string | null,
) {
  const input = scheduleInputOf(c);
  const s = scheduleOf({
    ...input,
    requestedAt: kst(requestDate, "00:00"),
    approvedAt: confirmedAt,
    recruitStart: recruitStart ?? undefined,
  });
  return {
    ...c.schedule,
    requestDate,
    reviewEnd: kstDate(confirmedAt),
    noticeDate: s.noticeDate,
    recruitEnd: s.recruitEnd,
    confirmDue: s.confirmDue,
    installStart: s.installStart,
    installDays: s.installDays,
    startDate: s.startDate,
    endDate: s.endDate,
    midReport: s.checks[0]?.date,
    midReports: s.checks.map((k) => k.date),
    removalDate: s.removalDate,
    prepBusinessDays: Math.max(0, businessDaysBetween(addDays(s.confirmDue, 1), addDays(s.installStart, -1))),
    makeItems: makeItems(input).length > 0,
  };
}

/** 예상 비용 글 — 차수에 적힌 값으로. */
export function estimateLine(c: PlanContent) {
  const e = c.estimate;
  if (!e || e.total == null) return "-";
  return estimateText(e.total, e.negotiable ?? 0);
}

export interface SchedulePart {
  label: string;
  value: string;
}

/**
 * 예상 일정 — 모집 공지 · 설치 · 중간 보고 · 철수 날짜(차수에 적힌 값, 없는 날은 뺀다). 줄마다 나눠 보인다(11-17 사용자 "구분해서").
 * 중간 보고는 11-18부터 적는다 — 그 전 차수엔 없다.
 */
export function scheduleParts(s: PlanContent["schedule"] | undefined): SchedulePart[] {
  const keys = [
    ["noticeDate", "모집 공지"],
    ["installStart", "설치"],
    ["midReport", "중간 보고"],
    ["removalDate", "철수"],
  ] as const;
  return keys.flatMap(([k, label]) => {
    // 중간 보고가 여러 번이면(11-27) 날짜를 잇는다 — 예전 차수는 midReport 하나.
    const many = k === "midReport" && Array.isArray(s?.midReports) ? s.midReports.filter(Boolean) : [];
    // 날짜끼리는 " / "(12-01 사용자 "가운데 점 말고 /로 구분해 줘") — "01.04 (월) / 01.08 (금)".
    if (many.length) return [{ label, value: many.map((d) => mdw(String(d))).join(" / ") }];
    const v = s?.[k];
    return typeof v === "string" && v ? [{ label, value: mdw(v) }] : [];
  });
}

const CALENDAR_KEYS = ["noticeDate", "recruitEnd", "confirmDue", "installStart", "startDate", "endDate", "removalDate"] as const;

/**
 * 예상 일정 달력(ScheduleCalendar)에 넣을 일정 — 차수에 적힌 날짜 그대로(11-17 사용자: 어드민 기획안에도 "광고주의 예상 일정처럼 캘린더로").
 * 달력이 쓰지 않는 칸(중간 공유)은 비슷한 날로 채운다. 날짜가 모자라면(예전 차수) null.
 * schedule 을 주면 그 일정으로(고치는 중 다시 계산한 일정).
 */
export function planCalendarOf(
  c: PlanContent,
  schedule: Record<string, unknown> | null | undefined = c.schedule,
): { s: Schedule; prepLabel: string } | null {
  const sc = schedule ?? {};
  const d = (k: string) => (typeof sc[k] === "string" ? (sc[k] as string) : "");
  if (CALENDAR_KEYS.some((k) => !d(k))) return null;
  const s: Schedule = {
    noticeDate: d("noticeDate"),
    midShareDate: d("noticeDate"),
    recruitEnd: d("recruitEnd"),
    reviewEnd: d("confirmDue"),
    confirmStart: d("confirmDue"),
    confirmDue: d("confirmDue"),
    installStart: d("installStart"),
    installDays: Math.max(1, periodDays(d("installStart"), addDays(d("startDate"), -1))),
    startDate: d("startDate"),
    endDate: d("endDate"),
    removalDate: d("removalDate"),
    // 중간 보고(11-18) — 차수에 적힌 날(11-27부터 여러 날), 없으면(예전 차수) 고른 날 · 50% 날로 셈한다. 달력에 "보고" 칸으로.
    checks: checkpoints(
      d("startDate"),
      d("endDate"),
      Array.isArray(sc.midReports) && sc.midReports.length
        ? sc.midReports.map(String)
        : d("midReport")
          ? [d("midReport")]
          : chosenMidReports(c),
    ),
  };
  const make = c.items.some((x) => (PREP_OF[x.prep] ?? PREP_OF.ready).make);
  return { s, prepLabel: make ? "제작 · 준비" : "준비" };
}

/** 달력에 걸치는 달 수 — 첫날(의뢰일 · 모집 공지 중 앞)부터 철수까지. */
export function calendarMonthsOf(s: Schedule, requestDate?: string) {
  const first = requestDate && requestDate < s.noticeDate ? requestDate : s.noticeDate;
  const [y1, m1] = first.split("-").map(Number);
  const [y2, m2] = s.removalDate.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
}

/** 보낼 값 — 지정 희망 매장은 id 만, 예상 비용 · 일정은 다시 계산한 값. */
export function roundPayloadOf(
  draft: PlanContent,
  notes: Record<string, string>,
  baseRound: number,
  avg: number,
  /** 처음 의뢰서를 낸 날 — 예상 일정의 admix 검토를 그날부터 센다(derivedOf). */
  requestDate?: string,
): PlanRoundPayload {
  const { preferred, ...rest } = draft;
  const d = derivedOf(draft, avg, undefined, requestDate);
  const keep = Object.fromEntries(
    Object.entries(notes)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => v),
  );
  return {
    content: {
      ...rest,
      title: draft.title.trim(),
      summary: blank(draft.summary) || null,
      contact: contactOf(draft),
      // 중간 보고는 여러 날로만 보낸다(11-27) — 예전 차수의 midReport 하나도 midReports 로 옮긴다.
      midReport: null,
      midReports: chosenMidReports(draft).length ? [...new Set(chosenMidReports(draft))].sort() : null,
      extraPlan: blank(draft.extraPlan) || null,
      items: draft.items.map((x) => ({
        ...x,
        note: x.note.trim(),
        // 제작 가능 확인은 admix 제작에만(서버도 그 밖은 버린다).
        makeCheck:
          x.prep === "admix" && x.makeCheck ? { ...x.makeCheck, note: blank(x.makeCheck.note) || null } : null,
      })),
      ops: opsPayloadOf(draft.ops),
      preferredIds: preferred.map((p) => p.id),
      estimate: d.estimate,
      schedule: d.schedule,
    },
    notes: keep,
    baseRound,
  };
}

/** 매장 운영 보낼 값 — 빈 칸은 null, 모두 비면 null(서버 _ops 와 같다). */
function opsPayloadOf(ops: PlanOps | null | undefined): PlanOps | null {
  const out: PlanOps = {
    space: blank(ops?.space) || null,
    staffScript: blank(ops?.staffScript) || null,
    checkPhoto: blank(ops?.checkPhoto) || null,
    benefit: blank(ops?.benefit) || null,
    benefitWhen: blank(ops?.benefitWhen) || null,
  };
  return Object.values(out).some(Boolean) ? out : null;
}

/** 나머지 매장 평균 금액 — 마지막 차수에 적힌 값(바뀌면 비교가 흔들리지 않게), 없으면 매장 목록 평균. */
export function planAvgOf(b: PlanBlock, fallback: number) {
  return latestContent(b).estimate?.avg || b.original.estimate?.avg || fallback;
}

/** 보내기 전 검사 — 서버와 같은 규칙. 오류가 있는 항목 키 → 글. */
export function planErrorsOf(
  c: PlanContent,
  before: PlanContent,
  /** admix가 보내는 기획안 — admix 제작 항목은 제작 가능 확인을 꼭 고른다(12-01 사용자 "앞에 빨간색 * 붙여줘"). */
  opts: { requireMakeCheck?: boolean } = {},
): Partial<Record<PlanFieldKey, string>> {
  const e: Partial<Record<PlanFieldKey, string>> = {};
  if (!c.title.trim()) e.title = "캠페인명을 적어 주시기 바랍니다.";
  else if (c.title.trim().length > 30) e.title = "캠페인명은 30자까지입니다.";
  if (blank(c.summary).length > 100) e.summary = "한 줄 소개는 100자까지입니다.";
  {
    // 담당자 — 비워도 되고 적은 칸만 본다(서버 _contact required=False 와 같다).
    const ct = contactOf(c);
    if (ct.name.length > 10) e.contact = "담당자 이름은 10자까지입니다.";
    else if (ct.role.length > 20) e.contact = "직책 또는 소속팀은 20자까지입니다.";
    else if (ct.phone && (ct.phone.length < 9 || ct.phone.length > 11)) e.contact = "전화번호를 9~11자리 숫자로 적어 주시기 바랍니다.";
  }
  if (!c.startDate || !c.endDate) e.period = "진행 기간을 골라 주시기 바랍니다.";
  else if (fieldValue(c, "period") !== fieldValue(before, "period") && c.startDate <= PREVIEW_TODAY)
    e.period = "시작일은 내일부터 고를 수 있습니다.";
  else if (c.endDate < c.startDate || periodDays(c.startDate, c.endDate) < 3) e.period = "진행 기간은 최소 3일입니다.";
  else if (chosenMidReports(c).length > MID_REPORT_MAX) e.midReport = `중간 보고는 ${MID_REPORT_MAX}번까지입니다.`;
  else if (chosenMidReports(c).some((m) => m < c.startDate || m > c.endDate))
    e.midReport = "중간 보고 날은 진행 기간 안에서 골라 주시기 바랍니다.";
  if (c.minStores < 1 || c.targetStores < c.minStores)
    e.stores = "최소 매장 수는 1곳 이상, 목표는 최소보다 같거나 많아야 합니다.";
  else if (c.preferred.length > c.targetStores) e.preferred = `지정 희망 매장(${c.preferred.length}곳)보다 목표가 적습니다.`;
  if (!c.items.length) e[itemKey(BASE_ITEMS[0])] = "콜라보 기본안을 하나 이상 넣어 주시기 바랍니다.";
  for (const x of c.items) if (!x.note.trim()) e[itemKey(x.key as BaseItem)] = "조건을 적어 주시기 바랍니다.";
  for (const x of c.items) {
    if (x.prep !== "admix") continue;
    if (opts.requireMakeCheck && !x.makeCheck) e[itemKey(x.key as BaseItem)] ??= "제작 가능 여부를 골라 주시기 바랍니다.";
    else if (x.makeCheck?.status === "hard" && !blank(x.makeCheck.note))
      e[itemKey(x.key as BaseItem)] ??= "제작이 어려운 이유를 적어 주시기 바랍니다.";
  }
  for (const k of OPS_KEYS)
    if (blank(opsOf(c)[k]).length > OPS_MAX[k]) e[opsKey(k)] = `${OPS_LABEL[k]}은(는) ${OPS_MAX[k]}자까지입니다.`;
  if (blank(opsOf(c).benefitWhen).length > OPS_MAX.benefitWhen)
    e[opsKey("benefit")] = `지급 시점은 ${OPS_MAX.benefitWhen}자까지입니다.`;
  if (blank(c.extraPlan).length > 1000) e.extraPlan = "추가 기획은 1000자까지입니다.";
  return e;
}
