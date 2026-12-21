/**
 * 제휴사(콜라보) 매장 화면 — 콜라보 모양 · 이름표 · 날짜 계산.
 * 2026-11-09부터 매장 콜라보는 서버 값이다(069, GET /partners/me/collabs — 같은 모양 PreviewCollab 으로 내려온다).
 * 광고주 화면(lib/advertiserPreview.ts)은 아직 예시 데이터라 PREVIEW_TODAY 와 날짜 도우미를 여기서 같이 쓴다.
 */
import type { StoreContractBrief } from "@/lib/collabContract";
import { visitMessageOf, visitParts } from "@/lib/collabVisit";

/** 오늘(KST) "YYYY-MM-DD" — 매장 화면의 단계(모집 중 · 예정 · 진행 중 · 완료)를 이 날짜로 나눈다. */
export const todayKst = () =>
  new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 광고주 예시 화면의 기준일 — 11-11부터 실제 오늘(KST)이다(사용자: "오늘이 11일인데 달력엔 6일").
 * 예전엔 2026-11-06 고정. 화면을 연 때 한 번 정해진다(자정을 넘기면 새로 고쳐야 바뀜).
 */
export const PREVIEW_TODAY = todayKst();

export type CollabType = "ready" | "made";
export type PhotoStep = "install" | "check1" | "check2" | "check3";
/**
 * 이 매장의 입장 — 신청 전 · 신청함 · 확정 요청 받음 · 확정 · 기간 겹침 · 미참여 · 광고주 취소.
 * 11-26 사용자: 선착순 · 예비(대기 신청)를 뺐다 — 신청 순으로 광고주에게 보이고 광고주가 직접 고른다. candidate = 신청함.
 */
export type Standing =
  | "none"
  | "candidate"
  | "requested"
  | "confirmed"
  | "blocked"
  | "declined"
  | "cancelled"
  // 모집 기간에 "미참여"로 답함(11-12 사용자) — 마감 전까지는 "참여"로 바꿀 수 있다.
  | "passed";
/** 콜라보 목록의 칸 — 모집 중 · 예정(신청·확정, 설치 전) · 진행 중(설치~철수) · 완료. */
export const COLLAB_CATEGORIES = [
  "recruiting",
  "upcoming",
  "ongoing",
  "done",
] as const;
export type CollabCategory = (typeof COLLAB_CATEGORIES)[number];
export type Tone = "purple" | "blue" | "amber" | "green" | "gray" | "red";

export interface PreviewNotice {
  id: string;
  title: string;
  body: string;
  author: string;
  at: string;
}

export interface PreviewPhoto {
  /** 서버 사진 id(118) — 예시 데이터는 없다. */
  id?: string;
  step: PhotoStep;
  at: string;
  by: "admix" | "cafe";
  /** 올린 사진 주소(/uploads/collab/…) — mediaSrc 로 그린다. */
  thumb?: string | null;
  /** admix가 확인해 광고주에게 올림(118) — 그 단계는 매장이 볼 수만 있다. 예시 데이터는 비워 둔다. */
  published?: boolean;
  /** 매장 사진을 올린 회원 이름(126) — 예전 사진 · admix 사진은 비어 있다. */
  byName?: string | null;
}

/** 매장 하나에 회원이 여럿이라(094) 한 회원이 한 동작을 다른 회원도 본다 — 지금 상태를 만든 동작 · 누가 · 언제(126). */
export interface StoreAct {
  kind: "applied" | "passed" | "withdrawn" | "confirmed" | "declined";
  at: string | null;
  /** 회원 이름 — 126 전 기록은 비어 있다. */
  by: string | null;
  /** 관리자가 매장 대신 한 신청 · 신청 취소. */
  byAdmix?: boolean;
}
/** 매장 동작 이름표 — [누가, 언제]. 콜라보 상세 지금 상황 아래 줄에 "신청자 OOO · 신청일시 12.16 18:02"처럼. */
export const STORE_ACT_LABEL: Record<StoreAct["kind"], [string, string]> = {
  applied: ["신청자", "신청일시"],
  passed: ["답변자", "답변일시"],
  withdrawn: ["취소자", "취소일시"],
  confirmed: ["확정자", "확정일시"],
  declined: ["거절자", "거절일시"],
};

/** admix 방문 안내(118) — 방문 일시(ISO) · 보낸 때 · 설치는 예상 소요 분 · 매장에 알린 "n일 이내". */
export interface PreviewVisit {
  at: string;
  sentAt?: string | null;
  minutes?: number | null;
  days?: number | null;
}

/**
 * 매장 운영 칸이 비었을 때 매장 화면에 나가는 문구(2026-11-27 — 예전엔 늘 이 고정 문구).
 * 기획안 "매장 운영"(collabPlan OPS_DEFAULT) · 어드민 콜라보 수정 placeholder 도 같은 글.
 */
export const COLLAB_OPS_DEFAULT = {
  checkPhoto: "남은 수량이 보이게 사진 한 장",
  benefitWhen: "콜라보 시작 전 지급",
} as const;
export const checkPhotoOf = (c: { checkPhoto?: string | null }) =>
  c.checkPhoto?.trim() || COLLAB_OPS_DEFAULT.checkPhoto;
export const benefitWhenOf = (c: { benefitWhen?: string | null }) =>
  c.benefitWhen?.trim() || COLLAB_OPS_DEFAULT.benefitWhen;

export interface PreviewCollab {
  id: string;
  brand: string;
  /** 광고주 브랜드 사진(내 브랜드, advertiser_brands.image_url) — 없으면 기본 "C". 예시 데이터는 비워 둔다. */
  brandImage?: string | null;
  title: string;
  summary: string;
  type: CollabType;
  recruitStart: string;
  recruitEnd: string;
  /** 최종 확정 기한(KST 날짜·시각). */
  confirmDue: string;
  installDate: string;
  startDate: string;
  endDate: string;
  removalDate: string;
  /** 1~3차 점검일과 몇 일차인지. */
  checks: { step: Exclude<PhotoStep, "install">; date: string; day: number }[];
  task: string;
  items: { label: string; note: string }[];
  space: string;
  quantity: number;
  benefit: string;
  /** 지급 시점 · 점검 사진 요청(102, 기획안 "매장 운영") — 비면(예시 데이터 포함) 예전 고정 문구. */
  benefitWhen?: string;
  checkPhoto?: string;
  staffScript: string;
  targetStores: number;
  appliedStores: number;
  /** 모집 마감(진행 확정 · admix) — 모집 기간이 남아도 새 신청 · 신청 취소 · 미참여 답을 받지 않는다. */
  recruitClosed?: boolean;
  /** 매장 고르기 끝남(진행 확정 · 확정 마감) — 신청만 한 매장은 미선정. 모집 마감만으론 아니다(확정 기한까지 고른다). */
  selectionClosed?: boolean;
  standing: Standing;
  /** 신청 순서(광고주에게 보이는 순서) — 매장 화면엔 따로 보이지 않는다. */
  slotNo?: number;
  confirmNo?: string;
  confirmedAt?: string;
  confirmer?: string;
  checkedItems?: number;
  notices: PreviewNotice[];
  photos: PreviewPhoto[];
  /** 재입고를 요청했는지(서버). */
  restockRequested?: boolean;
  /** 재입고를 요청한 때 · 회원 이름(126). */
  restockAt?: string | null;
  restockBy?: string | null;
  /** 지금 상태를 만든 매장 동작 · 누가 · 언제(126) — 신청 전 · 어드민이 바꾼 상태면 null. */
  storeAct?: StoreAct | null;
  /** 최종 확정 요청을 이 매장이 거절했는지 · 적은 사유(105, 선택). */
  declinedByStore?: boolean;
  declineReason?: string | null;
  /** 이 매장이 확인한 공지 id(서버). */
  readNoticeIds?: string[];
  /** 공지 id → 확인한 때 · 회원 이름(126). 확정 매장만. */
  noticeReads?: Record<string, { at: string | null; by: string | null }>;
  /** 매장 계약서(110, 12-01) — 확정 매장 · 브랜드 진행 확정 뒤에만(서명 링크 token). 예시 데이터는 비워 둔다. */
  contract?: StoreContractBrief | null;
  /**
   * 콜라보 취소(12-01) — 참여 중에 광고주(brand)나 admix가 콜라보를 취소한 때 · 누가(서버 참여 이력 collab_cancelled).
   * 최근 활동 · 알림 · 참여 이력이 쓴다. 예전에 취소된 콜라보는 비어 있다.
   */
  collabCancelledAt?: string;
  collabCancelledBy?: "brand" | "admix" | null;
  /**
   * 콜라보는 그대로인데 이 매장만 빠짐(117) — 콜라보 취소와 다르게 보인다.
   * request: 광고주가 대체 매장 확정 요청을 거둠 · store: admix가 참여를 취소(매장 변동 등).
   */
  cancelKind?: "request" | "store";
  /** 위 경우에 취소한 때(ISO) · admix가 적은 사유(store 이고 적었을 때만). */
  cancelledAt?: string;
  cancelReason?: string;
  /** 이 매장 기록이 마지막으로 바뀐 때(ISO) — 신청 안 했으면 없다. */
  lastAt?: string | null;
  /** admix 설치 · 철수 방문 안내(118) — 확정 매장에 보냈을 때만. */
  installVisit?: PreviewVisit | null;
  removalVisit?: PreviewVisit | null;
  /** admix가 이 매장 철수를 마쳤다고 기록한 때(ISO, 119) — 있으면 이 콜라보는 완료. 확정 매장만. */
  removedAt?: string | null;
}

/** 서명할 매장 계약서의 서명 링크 token — 확정 매장 · 광고주 진행 확정 뒤 · 서명 전에만. */
export const contractToSignOf = (c: PreviewCollab) =>
  c.standing === "confirmed" && c.contract?.status === "pending"
    ? c.contract.token
    : null;

/** 콜라보를 취소한 쪽 이름 — 광고주 · admix. */
export const cancellerOf = (c: Pick<PreviewCollab, "collabCancelledBy">) =>
  c.collabCancelledBy === "admix" ? "admix" : "광고주";

/** 매장 하나가 보는 콜라보 묶음 — 화면들이 같이 쓰는 모양. */
export interface PreviewState {
  collabs: PreviewCollab[];
  /** 확인한 공지 id. */
  reads: string[];
  /** 재입고를 요청한 콜라보 id. */
  restocks: string[];
}

export const TYPE_LABEL: Record<CollabType, string> = {
  ready: "준비형",
  made: "제작형",
};
export const STEP_LABEL: Record<PhotoStep, string> = {
  install: "설치 완료",
  check1: "1차 점검",
  check2: "2차 점검",
  check3: "3차 점검",
};
export const CONFIRM_SENTENCE =
  "확정 즉시 브랜드사가 매장별 집행 물량을 확정하고 준비에 착수합니다.";

// ── 날짜 ─────────────────────────────────────────────

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => {
  const t = toDate(d);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const diffDays = (a: string, b: string) =>
  Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86_400_000);
/** 11.06 */
export const md = (d: string) => d.slice(5, 10).replace("-", ".");
/** "11.06 ~ 11.12" — 두 날짜의 해가 다르면 둘 다 연도를 붙인다("2026.12.28 ~ 2027.01.03"). */
export const mdRange = (from: string, to: string) =>
  from.slice(0, 4) === to.slice(0, 4)
    ? `${md(from)} ~ ${md(to)}`
    : `${from.slice(0, 4)}.${md(from)} ~ ${to.slice(0, 4)}.${md(to)}`;
/** 2026.11.03 — 11.14 */
export const range = (a: string, b: string) =>
  `${a.replaceAll("-", ".")} — ${md(b)}`;
/** KST 날짜·시각 → ISO */
export const kst = (date: string, time = "09:00") =>
  new Date(`${date}T${time}:00+09:00`).toISOString();
/** ISO → "11.06 14:20"(KST) */
export const kstStamp = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
export const periodDays = (a: string, b: string) => diffDays(b, a) + 1;
/** "조진호님이 12.11 15:30에 확정했어요." — 누가 했는지 모르면(126 전 기록) null. */
export const doneByText = (
  by: string | null | undefined,
  at: string | null | undefined,
  verb: string,
) => (by && at ? `${by}님이 ${kstStamp(at)}에 ${verb}.` : null);
/** 요일 한 글자 — "2026-11-05" → "목". */
export const dow = (d: string) =>
  "일월화수목금토"[toDate(d.slice(0, 10)).getUTCDay()];
/** 확정 일시 등 ISO → "2026.10.26 14:20"(KST, 연도까지). */
export const kstFullStamp = (iso: string) =>
  `${new Date(new Date(iso).getTime() + 9 * 3_600_000).getUTCFullYear()}.${kstStamp(iso)}`;

// ── 화면에서 쓰는 계산 ─────────────────────────────────

/** 설치: 매장 5곳당 1일, 시작 전날까지(광고주 일정 · 제휴사 화면 공용 — advertiserPreview 가 다시 내보낸다). */
export const STORES_PER_INSTALL_DAY = 5;
export const installDays = (stores: number) =>
  Math.max(1, Math.ceil(Math.max(1, stores) / STORES_PER_INSTALL_DAY));

/**
 * 콜라보 설치 기간 — 목표 매장 5곳당 하루, 진행 시작 전날까지(11-26 사용자 "5개당 하루씩 추가야").
 * 어드민이 그보다 이른 설치일을 넣었으면 그날부터.
 */
export function installSpanOf(
  c: Pick<PreviewCollab, "installDate" | "startDate" | "targetStores">,
) {
  const rule = addDays(c.startDate, -installDays(c.targetStores));
  const start = c.installDate && c.installDate < rule ? c.installDate : rule;
  const end = addDays(c.startDate, -1);
  return { start, end: end < start ? start : end };
}

/** "12.30 ~ 12.31"(하루면 "12.30"). */
export function installLabelOf(
  c: Pick<PreviewCollab, "installDate" | "startDate" | "targetStores">,
) {
  const s = installSpanOf(c);
  return s.start === s.end ? md(s.start) : mdRange(s.start, s.end);
}

/**
 * 이 매장의 설치 기간 — 확정 매장이 설치 방문 안내를 받았으면 보낸 날 ~ 방문 기한("n일 이내"), 아니면 콜라보 설치 기간.
 * 기한보다 늦게 보낸 예전 안내는 기한 하루로.
 */
export function storeInstallSpanOf(c: PreviewCollab) {
  if (c.standing !== "confirmed" || !c.installVisit) return installSpanOf(c);
  const end = visitParts(c.installVisit.at).date;
  const sent = c.installVisit.sentAt ? visitParts(c.installVisit.sentAt).date : end;
  return { start: sent < end ? sent : end, end };
}

/** "12.30 ~ 12.31"(하루면 "12.30") — 이 매장 기준(방문 안내를 따라감). */
export function storeInstallLabelOf(c: PreviewCollab) {
  const s = storeInstallSpanOf(c);
  return s.start === s.end ? md(s.start) : mdRange(s.start, s.end);
}

/** 목록 칸 — 미참여·취소, 마감했는데 신청 안 한 콜라보는 목록에 없다(참여 이력에만). */
export function categoryOf(
  c: PreviewCollab,
  today = todayKst(),
): CollabCategory | null {
  if (c.standing === "declined" || c.standing === "cancelled") return null;
  if (c.standing === "confirmed") {
    // 완료는 날짜가 아니라 admix 철수 기록으로 — 철수일이 지나도 기록 전엔 진행 중.
    if (c.removedAt) return "done";
    if (today >= c.installDate) return "ongoing";
    return "upcoming";
  }
  // 고르기가 끝나면(진행 확정 · 확정 마감) 신청만 한 매장은 미선정 — 목록에서 빠지고 참여 이력에만.
  if (c.standing === "candidate" && c.selectionClosed) return null;
  if (["candidate", "requested"].includes(c.standing))
    return "upcoming";
  return today <= c.recruitEnd && !c.recruitClosed ? "recruiting" : null;
}

/**
 * 모집 중 콜라보에서 "이 매장이 지금 무엇을 할 수 있나" — 대시보드 · 콜라보 목록 카드가 같은 기준을 쓴다.
 *   open 신청 가능 · closing 3일 안 마감 · blocked 기간이 겹쳐 신청 불가 · passed 미참여로 답함 · applied 참여 신청함
 * 목표 매장이 차도 신청을 받는다(광고주가 고름, 11-26) — 예전 waitlist(대기 신청)는 뺐다.
 */
export type RecruitKind =
  "open" | "closing" | "blocked" | "passed" | "applied";
export function recruitKindOf(
  c: PreviewCollab,
  today = todayKst(),
): RecruitKind {
  if (c.standing === "blocked") return "blocked";
  if (c.standing === "passed") return "passed";
  if (c.standing === "candidate") return "applied";
  return diffDays(c.recruitEnd, today) <= 3 ? "closing" : "open";
}

/** 모집 상태 배지 글자. */
export function recruitBadgeOf(c: PreviewCollab, today = todayKst()) {
  const left = diffDays(c.recruitEnd, today);
  return {
    blocked: "신청 불가",
    passed: "미참여",
    applied: "신청함",
    closing: left === 0 ? "오늘 마감" : `마감 임박 D-${left}`,
    open: `모집 중 · D-${left}`,
  }[recruitKindOf(c, today)];
}

/** 카드·상세 위 상태 칩. */
export function chipOf(
  c: PreviewCollab,
  today = todayKst(),
): { label: string; tone: Tone } {
  const cat = categoryOf(c, today);
  switch (c.standing) {
    case "declined":
      return { label: "미참여", tone: "gray" };
    case "passed":
      return {
        label: cat === "recruiting" ? "미참여로 답함" : "미참여",
        tone: "gray",
      };
    case "cancelled":
      if (c.cancelKind === "request") return { label: "요청 취소", tone: "gray" };
      if (c.cancelKind === "store") return { label: "참여 취소", tone: "gray" };
      return { label: c.collabCancelledBy === "admix" ? "admix 취소" : "광고주 취소", tone: "red" };
    case "blocked":
      return { label: "기간 겹침", tone: "gray" };
    case "candidate":
      return c.selectionClosed
        ? { label: "미선정", tone: "gray" }
        : { label: "신청함", tone: "blue" };
    case "requested":
      return { label: "확정 요청 도착", tone: "amber" };
    case "confirmed":
      if (cat === "done") return { label: "완료", tone: "green" };
      if (cat === "ongoing") return { label: "진행 중", tone: "purple" };
      return { label: `설치 ${storeInstallLabelOf(c)}`, tone: "green" };
    default: {
      const left = diffDays(c.recruitEnd, today);
      return {
        label: `모집 중 · ${left === 0 ? "오늘 마감" : `D-${left}`}`,
        tone: "blue",
      };
    }
  }
}

/** 이 매장의 철수 날 — 철수 방문일(없으면 콜라보 철수일). 그보다 먼저 철수를 기록했으면 기록한 날. */
export function removalDayOf(c: PreviewCollab) {
  const planned = c.removalVisit ? visitParts(c.removalVisit.at).date : c.removalDate;
  const done = c.removedAt ? visitParts(c.removedAt).date : null;
  return done && done < planned ? done : planned;
}

/**
 * 매장이 이 콜라보에 잡혀 있는 기간 — 설치 방문일(없으면 설치일) ~ 철수 날(removalDayOf). 서버 기간 겹침(_held_span)과 같은 기준.
 */
export function heldSpanOf(c: PreviewCollab) {
  const start = c.installVisit ? visitParts(c.installVisit.at).date : c.installDate;
  const end = removalDayOf(c);
  return { start: start < end ? start : end, end };
}

/** 단계 끝남 — admix가 올린 사진이 있거나, 매장이 올린 사진을 admix가 확인했을 때. 올리기만 한 건 아직. */
export const stepDoneOf = (c: PreviewCollab, step: PhotoStep) =>
  c.photos.some((p) => p.step === step && (p.by === "admix" || p.published));

/** 오늘 올려야 하는 점검 사진 — 점검일 당일에만 올린다(서버와 같은 기준), admix가 확인하기 전까지는 올릴 차례. */
export function dueStepOf(c: PreviewCollab, today = todayKst()) {
  if (c.standing !== "confirmed") return undefined;
  return c.checks.find((k) => k.date === today && !stepDoneOf(c, k.step));
}

/** 다음 할 일 한 줄. */
export function nextActionOf(c: PreviewCollab, today = todayKst()) {
  const cat = categoryOf(c, today);
  const due = dueStepOf(c, today);
  if (due) return `${STEP_LABEL[due.step]} 사진을 올려 주시기 바랍니다`;
  switch (c.standing) {
    case "blocked":
      return "진행 중인 콜라보와 기간(설치~철수)이 겹쳐 신청할 수 없습니다";
    case "candidate":
      return c.selectionClosed
        ? "모집이 끝나 이번 콜라보에는 선정되지 않았습니다"
        : "광고주가 신청 매장을 보고 고르면 확정 요청을 드립니다";
    case "requested":
      return `${kstStamp(c.confirmDue)}까지 진행 항목을 확인하고 최종 확정해 주시기 바랍니다`;
    case "declined":
      return c.declinedByStore
        ? "최종 확정 요청을 거절했습니다"
        : "이번 콜라보에는 참여하지 않았습니다";
    case "passed":
      return cat === "recruiting"
        ? `미참여로 답했습니다. 모집 마감(${md(c.recruitEnd)}) 전까지 참여로 바꿀 수 있습니다`
        : "이번 콜라보에는 참여하지 않았습니다";
    case "cancelled":
      if (c.cancelKind === "request") return "광고주가 확정 요청을 취소했습니다. 이번 콜라보엔 참여하지 않습니다";
      if (c.cancelKind === "store") return "admix가 참여를 취소했습니다. 궁금한 점은 담당자에게 문의해 주시기 바랍니다";
      return "광고주 사정으로 취소되었습니다. 매장 책임은 없습니다";
    case "confirmed":
      if (cat === "done") return "admix가 철수를 마쳤습니다. 콜라보가 끝났습니다";
      if (cat === "ongoing") {
        const next = c.checks.find((k) => k.date > today);
        if (next) return `다음 점검 ${md(next.date)} · ${next.day}일차 사진`;
        return c.removalVisit
          ? visitMessageOf("removal", c.removalVisit)
          : `철수 ${md(c.removalDate)} · admix 회수`;
      }
      return c.installVisit ? visitMessageOf("install", c.installVisit) : `admix 방문 세팅`;
    default:
      return `${md(c.recruitEnd)}까지 참여 · 미참여를 알려 주시기 바랍니다`;
  }
}

/** 최종 확정 때 하나씩 확인하는 항목. */
export function confirmItemsOf(c: PreviewCollab) {
  return [
    {
      id: "period",
      label: "기간",
      value: `${range(c.startDate, c.endDate)} · 설치 ${installLabelOf(c)} · 철수 ${md(c.removalDate)}`,
    },
    { id: "task", label: "해야 할 일", value: c.task },
    { id: "space", label: "사용 공간", value: c.space },
    {
      id: "quantity",
      label: "초기 수량",
      value: `${c.quantity.toLocaleString("ko-KR")}개 · 소진이 빠르면 admix가 재입고`,
    },
    {
      id: "report",
      label: "사진 보고",
      value: `${c.checks.map((k) => k.day).join("·")}일차에 ${checkPhotoOf(c)}`,
    },
    {
      id: "benefit",
      label: "매장 혜택",
      value: `${c.benefit} · ${benefitWhenOf(c)}`,
    },
    {
      id: "duty",
      label: "확정 후 책임",
      value: "확정 후 진행이 어려우면 금전 책임은 없지만 이후 매칭에 참고됩니다",
    },
  ];
}

/**
 * 참여 이력 상태 — waiting 신청(확정 요청 받음 포함) · unselected 미선정(확정 기한까지 광고주가 고르지 않은 신청) ·
 * cancelled 콜라보 취소 · withdrawn 광고주가 확정 요청을 취소 · removed admix가 참여를 취소(매장 변동).
 */
export type HistoryStatus =
  | "waiting"
  | "active"
  | "scheduled"
  | "completed"
  | "declined"
  | "unselected"
  | "cancelled"
  | "withdrawn"
  | "removed";
export const HISTORY_LABEL: Record<HistoryStatus, string> = {
  waiting: "신청",
  active: "진행 중",
  scheduled: "진행 예정",
  completed: "완료",
  declined: "미참여",
  unselected: "미선정",
  cancelled: "취소",
  withdrawn: "요청 취소",
  removed: "참여 취소",
};
export const HISTORY_TONE: Record<HistoryStatus, Tone> = {
  waiting: "blue",
  active: "purple",
  scheduled: "blue",
  completed: "green",
  declined: "gray",
  unselected: "gray",
  cancelled: "red",
  withdrawn: "gray",
  removed: "gray",
};
/** ISO → KST 날짜 "YYYY-MM-DD". */
const kstDay = (iso: string) =>
  new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
export function historyStatusOf(
  c: PreviewCollab,
  today = todayKst(),
): HistoryStatus | null {
  if (c.standing === "declined") return "declined";
  // 미참여로 답한 콜라보 — 모집이 끝난 뒤에 참여 이력에 "미참여"로 남는다(모집 중엔 아직 바꿀 수 있어 목록에).
  if (c.standing === "passed")
    return c.recruitClosed || today > c.recruitEnd ? "declined" : null;
  if (c.standing === "cancelled")
    return c.cancelKind === "request" ? "withdrawn" : c.cancelKind === "store" ? "removed" : "cancelled";
  // 확정 요청 받음 — 기한이 지나면 서버가 미참여로 닫는다(collab_contract_service._expire_overdue).
  if (c.standing === "requested") return "waiting";
  // 신청함 — 확정 기한 날까지는 광고주가 고를 수 있어 확정 대기, 그 뒤로도 고르지 않았으면 미선정.
  if (c.standing === "candidate")
    return c.selectionClosed || today > kstDay(c.confirmDue)
      ? "unselected"
      : "waiting";
  if (c.standing !== "confirmed") return null;
  const cat = categoryOf(c, today);
  return cat === "done"
    ? "completed"
    : cat === "ongoing"
      ? "active"
      : "scheduled";
}

/** 최근 활동 종류 — confirm 최종 확정 · task 설치 · 점검 사진 · notice 공지 · cancel 콜라보 취소. */
export type ActivityKind = "confirm" | "task" | "notice" | "cancel";

/** 최근 활동 — 확정 · 설치 · 사진 · 공지를 시간 순으로. */
export function activityOf(state: PreviewState) {
  const out: {
    id: string;
    collabId: string;
    /** 종류 — 최근 활동 줄 앞 칩(확정 · 할 일 · 공지 · 취소). */
    kind: ActivityKind;
    title: string;
    collab: string;
    /** 브랜드 · 콜라보 이름 따로 — 최근 활동이 둘을 나눠 보여 준다(11-30 사용자 "브랜드명이랑 캠페인명을 구분해서"). */
    brand: string;
    collabTitle: string;
    at: string;
    /** 아직 "확인했어요"를 누르지 않은 공지. */
    unread?: boolean;
    /** 제목 아래 한 줄 — 참여 취소 사유. */
    note?: string;
    /** 매장이 직접 한 일(점검 사진 제출) — 새 활동 N을 붙이지 않는다. */
    own?: boolean;
  }[] = [];
  for (const c of state.collabs) {
    const name = `${c.brand} ${c.title}`;
    const names = { brand: c.brand, collabTitle: c.title };
    if (c.confirmedAt)
      out.push({
        id: `${c.id}-cf`,
        collabId: c.id,
        kind: "confirm",
        title: "최종 확정",
        collab: name,
        ...names,
        at: c.confirmedAt,
      });
    // 단계마다 사진이 여러 장일 수 있어(107, 11-30) 단계의 첫 장만 한 줄로 — id 가 겹치지 않게.
    for (const p of c.photos.filter(
      (ph, i, all) => all.findIndex((x) => x.step === ph.step) === i,
    ))
      out.push({
        id: `${c.id}-${p.step}`,
        collabId: c.id,
        kind: "task",
        title:
          p.step === "install"
            ? "설치 완료"
            : `${STEP_LABEL[p.step]} 사진 제출`,
        collab: name,
        ...names,
        at: p.at,
        own: c.photos.some((x) => x.step === p.step && x.by === "cafe"),
      });
    for (const n of c.notices)
      out.push({
        id: n.id,
        collabId: c.id,
        kind: "notice",
        title: n.title,
        collab: name,
        ...names,
        at: n.at,
        unread: !state.reads.includes(n.id),
      });
    // 콜라보 취소(12-01 사용자 "제휴사 대시보드의 최근 활동 … 에 남게").
    if (c.standing === "cancelled" && c.collabCancelledAt)
      out.push({
        id: `${c.id}-cancel`,
        collabId: c.id,
        kind: "cancel",
        title: `콜라보 취소 (${cancellerOf(c)})`,
        collab: name,
        ...names,
        at: c.collabCancelledAt,
      });
    // 이 매장만 빠짐(cancelKind).
    else if (c.standing === "cancelled" && c.cancelKind) {
      const at = c.cancelledAt ?? c.lastAt;
      if (at)
        out.push({
          id: `${c.id}-cancel`,
          collabId: c.id,
          kind: "cancel",
          title: c.cancelKind === "request" ? "확정 요청 취소 (광고주)" : "참여 취소 (admix)",
          collab: name,
          ...names,
          at,
          note: c.cancelReason,
        });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

