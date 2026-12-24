"use client";

import { Button, Chip, Input, Modal, Tabs } from "@heroui/react";
import { Check, Copy, Download, Paperclip, X } from "lucide-react";
import { Fragment, useRef, useState, type ChangeEvent, type ReactNode } from "react";

import { StoreContractPaper } from "@/app/(client)/partners/_components/workspace/StoreContractSign";
import { MaskIcon } from "@/components/common/MaskIcon";
import { LoadingState } from "@/components/common/RouteStates";
import {
  contractApi,
  useAdminContractActions,
  useAdminContracts,
  useAdminStoreContract,
} from "@/hooks/collabContract";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useLinkedParam } from "@/hooks/useLinkedParam";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { copyText } from "@/lib/clipboard";
import { downloadElementPdf } from "@/lib/elementPdf";
import {
  CONTRACT_FILE_ACCEPT,
  CONTRACT_FILE_MAX,
  STORE_CONTRACT_LABEL,
  brandContractLabel,
  storeContractUrl,
  vatOf,
  withVat,
  type AdminCollabContracts,
  type BrandContract,
  type StoreContractRow,
} from "@/lib/collabContract";
import type { AdminCollabDetail } from "@/lib/partners";
import { diffDays, todayKst } from "@/lib/partnersPreview";
import { saveBlob } from "@/lib/saveBlob";
import { cn } from "@/lib/utils";

import { CollabDateInput } from "../../_components/CollabDateInput";
import { CollabSection } from "../../_components/collabUi";
import { DateEditButton, useDateDialog } from "../../_components/useDateDialog";

/*
 * 어드민 콜라보 상세 — 계약서(2026-12-01 사용자: "어드민에서 둘 다 확인 가능하게 해줘 … 매장은 전자서명이니까 매장에게 url을
 * 보내주려고 해. 그래서 url을 복사할 수 있게 어드민에 이것도 추가해 줘").
 * - 광고주 계약서: 상태 · 받은 스캔본 받기 · 확인 완료(스캔본 확인 / 원본 받음) · 확인 되돌리기 · 받은 스캔본 대신 올리기(바로 확인).
 * - 매장 계약서: 확정 매장마다 상태 · 서명자 · 서명 일시 · 링크 복사 · 계약서 보기(서명 그림까지).
 * 광고주가 진행을 확정하기 전엔 안내 한 줄만.
 *
 * 같은 날 사용자 흐름 "매장 확정 -> 광고주와 각 확정 매장 계약서 작성 -> 계약서 작성 일자 기준으로 일주일 내로 입금 날짜 공지 ->
 * admix 제작 있으면 제작 시작" — 이름을 "계약 · 입금"으로 넓혔다.
 * - 진행 확정 전: 광고주 진행 답(목표 미달 "이대로 진행") · 광고주 대신 진행 확정(가입 안 한 광고주 · 전화로 받은 확정).
 * - 입금: 광고주 계약서를 확인하면 입금 기한 · 금액을 알린다(기본값 확인일 + 7일 · 확정 매장 금액 합계) → 입금 확인.
 * - admix 제작은 "admix 제작" 메뉴의 제작 과정 상세(ProductionItems)에서 항목마다.
 */

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const dotDate = (d: string | null) => (d ? d.replaceAll("-", ".") : "—");

/** 회색 칸 한 묶음 — 이름 · 칩 · 설명 줄 · 버튼. 계약서 보내기 · 입금이 같은 모양. */
function StepBox({
  title,
  chip,
  right,
  lines,
  children,
}: {
  title: string;
  chip?: ReactNode;
  /** 머리 오른쪽(마감 일시 등). */
  right?: ReactNode;
  lines?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[10px] rounded-[16px] bg-gray-50 p-[14px] sm:p-[16px]">
      <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
        <b className="text-[15px] font-semibold text-black">{title}</b>
        {chip}
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {lines && <div className="flex flex-col gap-[2px] text-[13px] text-tone-4a5565">{lines}</div>}
      {children && <div className="flex flex-wrap items-center gap-[8px]">{children}</div>}
    </div>
  );
}

function useRun() {
  const { success, error } = useSonner();
  return async (p: Promise<unknown>, done: string) => {
    try {
      await p;
      success(done);
    } catch (err) {
      error("처리 실패", extractApiError(err));
    }
  };
}

const num = (v: string) => Number(v.replace(/[^0-9]/g, ""));

const accountText = (a: AdminCollabContracts["payment"]["account"]) => `${a.bank} ${a.number} · 예금주 ${a.holder}`;

/** 이름 · 값 줄 — 계약서 보내기 · 입금 칸이 같이 쓴다. */
function InfoRows({ rows }: { rows: ({ label: string; value: ReactNode; strong?: boolean } | false)[] }) {
  return (
    <dl className="grid w-full grid-cols-[64px_minmax(0,1fr)] gap-x-[12px] gap-y-[6px] text-[13px]">
      {rows.map(
        (r) =>
          r && (
            <Fragment key={r.label}>
              <dt className="text-tone-4a5565">{r.label}</dt>
              <dd className={r.strong ? "font-semibold text-black" : "text-black"}>{r.value}</dd>
            </Fragment>
          ),
      )}
    </dl>
  );
}

/** 입금 기한까지 남은 날 — 오늘까지 · n일 남음 · n일 지남. */
function dueLeft(due: string) {
  const d = diffDays(due, todayKst());
  return d === 0 ? "오늘까지" : d > 0 ? `${d}일 남음` : `${-d}일 지남`;
}

const GROUP_HEAD = "col-span-2 mt-[6px] text-[13px] font-semibold text-black";
const GROUP_ROW = "line-clamp-2 break-keep pl-[10px] sm:block sm:max-w-[200px] sm:truncate";

/** 원 단위 금액 칸 — 세 자리마다 쉼표. */
function MoneyInput({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  const n = num(value);
  return (
    <span className="flex items-center gap-[6px]">
      <Input
        variant="secondary"
        aria-label={label}
        inputMode="numeric"
        placeholder={placeholder}
        value={n ? n.toLocaleString("ko-KR") : value.replace(/[^0-9]/g, "")}
        onChange={(e) => onChange(e.target.value)}
        className="w-[120px] sm:w-[150px]"
      />
      <span>원</span>
    </span>
  );
}

/**
 * 계약서 보내기 — 진행 확정 뒤 금액(확정 매장 + 제작비) · 입금 기한을 정해 광고주 계약서와 함께 보낸다.
 * 광고주 계약서를 확인하기 전까지 바꿀 수 있고, 광고주가 이미 서명해 보냈으면 바뀐 계약서로 다시 받는다.
 * 보낸 뒤 매장이 바뀌면(진행 불가 · 대체 매장) 입금 확인 전까지는 확인한 계약서라도 고치는 칸을 바로 열어 다시 보낸다.
 */
/**
 * 금액 정한 매장 이름 — "참카페, 연남카페". sent 면 보낸 때 매장(보낸 뒤 바뀌었으면 빠진 매장을 넣고 새 매장을 뺀다).
 * 예전 서버(fixedStores 없음)는 빈 글 — 부르는 쪽이 "금액 정한 매장 n곳"으로.
 */
function fixedNamesOf(p: AdminCollabContracts["payment"], sent: boolean) {
  const changes = p.fixedChanges ?? [];
  const added = new Set(changes.filter((f) => f.kind === "added").map((f) => f.storeId));
  const list =
    sent && p.storesChanged
      ? [
          ...(p.fixedStores ?? []).filter((s) => !added.has(s.storeId)),
          ...changes.filter((f) => f.kind === "dropped"),
        ]
      : (p.fixedStores ?? []);
  return list.map((s) => s.name).join(", ");
}

function SendRow({ collabId, k }: { collabId: string; k: AdminCollabContracts }) {
  const actions = useAdminContractActions(collabId);
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const p = k.payment;
  const sent = Boolean(p.noticedAt);
  const changed = Boolean(sent && p.storesChanged);
  const locked = Boolean(p.paidAt) || (k.brand?.status === "confirmed" && !changed);
  const [editing, setEditing] = useState(false);
  // 다시 보낼 때 기한이 지났으면 기본 기한(오늘 + 7일)으로.
  const dueNow = () =>
    p.dueDate && p.dueDate >= todayKst() ? p.dueDate : (p.suggestedDue ?? p.dueDate ?? "");
  const [due, setDue] = useState(dueNow);
  // 매장 금액 = 금액 정한 매장 합계(한 칸) + 금액 협의 매장마다 한 칸.
  const fixedCount = Math.max(0, k.participants.confirmed - p.negotiableStores.length);
  // 매장이 바뀌었으면 금액 정한 매장 합계는 빠진 매장 금액을 빼고 들어온 매장 금액을 더한 값으로.
  const amountNow = () =>
    String((changed ? p.resendFixedAmount : null) ?? p.fixedAmount ?? p.suggestedAmount);
  const [amount, setAmount] = useState(amountNow);
  const amountNum = num(amount);
  // 금액 협의 매장 칸 = 지금 확정된 금액 협의 매장(진행 불가 매장은 빠지고 대체 매장은 들어온다) + 보낸 금액.
  const shopsNow = () =>
    p.negotiableStores.map((s) => {
      const saved = p.storeCosts.find((c) => c.storeId === s.storeId);
      return { ...s, amount: saved ? String(saved.amount) : "" };
    });
  const [shops, setShops] = useState(shopsNow);
  const startEdit = () => {
    setDue(dueNow());
    setAmount(amountNow());
    setShops(shopsNow());
    setEditing(true);
  };
  const dropped = new Set(p.droppedStoreIds ?? []);
  const droppedShops = changed ? p.storeCosts.filter((c) => dropped.has(c.storeId)) : [];
  const shopSum = shops.reduce((a, s) => a + num(s.amount), 0);
  const shopMissing = shops.some((s) => !s.amount.trim());
  // admix 제작비 — 제작 항목마다 금액. 처음엔 admix 제작 항목을 줄로.
  const [costs, setCosts] = useState(() =>
    (p.productionCosts.length ? p.productionCosts : k.production.items.map((label) => ({ label, amount: 0 }))).map((c) => ({
      label: c.label,
      amount: c.amount ? String(c.amount) : "",
    })),
  );
  const costSum = costs.reduce((a, c) => a + num(c.amount), 0);
  const total = amountNum + shopSum + costSum;
  const showForm = !locked && (!sent || editing || changed);
  const busy = actions.notice.isPending;
  const resign = k.brand?.status === "submitted" || k.brand?.status === "confirmed";

  const send = async () => {
    if (!due || shopMissing) return;
    const ok = await confirm({
      title: changed
        ? "바뀐 매장으로 계약서를 다시 보내시겠습니까?"
        : sent
          ? "금액 · 입금 기한을 바꿔 다시 보내시겠습니까?"
          : "계약서를 보내시겠습니까?",
      description: `${dotDate(due)}까지 입금 금액 ${won(withVat(total))}(부가세${costSum ? ` · 제작비 ${won(costSum)}` : ""} 포함)이 계약서에 들어갑니다.${
        sent && resign ? " 광고주가 보낸 계약서는 돌려보내고 바뀐 계약서로 다시 받습니다." : ""
      }`,
      confirmText: sent ? "다시 보내기" : "보내기",
      cancelText: "닫기",
    });
    if (!ok) return;
    try {
      await actions.notice.mutateAsync({
        due_date: due,
        amount: amountNum,
        store_costs: shops.map((s) => ({ store_id: s.storeId, amount: num(s.amount) })),
        production_costs: costs.filter((c) => c.label.trim() && c.amount.trim()).map((c) => ({ label: c.label.trim(), amount: num(c.amount) })),
      });
      setEditing(false);
      success(sent ? "금액 · 입금 기한을 바꿔 다시 보냈습니다." : "계약서 보내기 완료");
    } catch (err) {
      error("처리 실패", extractApiError(err));
    }
  };

  return (
    <StepBox
      title="계약서 보내기"
      chip={
        <Chip size="sm" variant="soft" color={sent ? "success" : "warning"}>
          {sent ? "보냄" : "보내기 전"}
        </Chip>
      }
      right={
        sent && (
          <span className="text-[13px] text-tone-4a5565">
            보낸 때 <b className="font-semibold text-black">{dotDateTime(p.noticedAt)}</b>
          </span>
        )
      }
    >
      {changed && (
        <p className="text-[13px] font-semibold break-keep text-danger">
          {p.paidAt
            ? "보낸 뒤 매장이 바뀌었습니다. 입금 확인을 되돌린 뒤 금액을 고쳐 다시 보내 주시기 바랍니다."
            : "보낸 뒤 매장이 바뀌었습니다. 금액 · 입금 기한을 고쳐 다시 보내 주시기 바랍니다."}
        </p>
      )}
      {sent && !showForm && <SentSummary k={k} fixedCount={fixedCount} />}
      {showForm && (
        // 기한 · 확정 매장 금액 · 제작 항목마다 금액 → 합계(자동으로 더함) → 보내기.
        <div className="flex w-full flex-col gap-[12px]">
          {/* 휴대폰은 이름 칸이 줄어들고(두 줄까지) 금액 칸이 오른쪽에 — 칸이 화면 밖으로 나가지 않게. */}
          <div className="grid w-full max-w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] gap-y-[8px] text-[13px] text-tone-4a5565 sm:w-fit sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-[14px]">
            <span>입금 기한</span>
            <CollabDateInput label="입금 기한" value={due} min={todayKst()} onChange={setDue} className="w-[150px] sm:w-[180px]" />
            <span>받을 계좌</span>
            <span className="max-w-[150px] text-black sm:max-w-none">{accountText(p.account)}</span>

            {/* 매장 금액 · 제작비는 묶음 이름 아래 한 칸 들여 적는다. */}
            <span className={GROUP_HEAD}>매장 금액</span>
            {fixedCount > 0 && (
              <>
                <span className={GROUP_ROW}>
                  {fixedNamesOf(p, false) || `금액 정한 매장 ${fixedCount}곳`}
                  {/* 기본 합계는 매장 하루 금액 × 영업일(기간 중 휴무일 뺌). */}
                  {(p.fixedStores ?? []).reduce((a, s) => a + (s.closedDays ?? 0), 0) > 0 && (
                    <span className="ml-[6px] text-xs text-disabled">
                      휴무 {(p.fixedStores ?? []).reduce((a, s) => a + (s.closedDays ?? 0), 0)}일 제외
                    </span>
                  )}
                </span>
                <MoneyInput label="금액 정한 매장 합계(원)" value={amount} onChange={setAmount} />
              </>
            )}
            {/* 보낸 뒤 바뀐 매장 — 빠진 매장은 줄을 긋고, 금액 정한 새 매장은 그 금액(합계에 더해 둠). */}
            {changed &&
              (p.fixedChanges ?? []).map((f) => (
                <Fragment key={`${f.kind}-${f.storeId}`}>
                  <StoreChangeName name={f.name} kind={f.kind} />
                  <span className={cn("text-right sm:text-left", f.kind === "dropped" && "line-through")}>
                    {f.kind === "added" ? "+" : "−"}
                    {won(f.fee)} · 합계에 {f.kind === "added" ? "더함" : "뺌"}
                  </span>
                </Fragment>
              ))}
            {droppedShops.map((c) => (
              <Fragment key={c.storeId}>
                <StoreChangeName name={c.name} kind="dropped" />
                <span className="text-right line-through sm:text-left">{won(c.amount)}</span>
              </Fragment>
            ))}
            {shops.map((s) => (
              <Fragment key={s.storeId}>
                <span className={GROUP_ROW} title={s.name}>
                  {s.name}
                  {changed && !p.storeCosts.some((c) => c.storeId === s.storeId) && (
                    <span className="ml-[6px] text-xs font-semibold text-primary-600">새 매장</span>
                  )}
                </span>
                <MoneyInput
                  label={`${s.name} 금액(원)`}
                  value={s.amount}
                  placeholder="금액 협의"
                  onChange={(v) =>
                    setShops((list) => list.map((x) => (x.storeId === s.storeId ? { ...x, amount: v } : x)))
                  }
                />
              </Fragment>
            ))}
            {costs.length > 0 && <span className={GROUP_HEAD}>제작비</span>}
            {costs.map((c, i) => (
              <Fragment key={i}>
                <span className={GROUP_ROW} title={c.label}>
                  {c.label}
                </span>
                <MoneyInput
                  label={`${c.label} 제작비(원)`}
                  value={c.amount}
                  onChange={(v) => setCosts((list) => list.map((x, j) => (j === i ? { ...x, amount: v } : x)))}
                />
              </Fragment>
            ))}
            {/* 적는 금액은 모두 부가세 별도 — 합계는 부가세까지 더한 입금 금액. */}
            <span className="mt-[6px] font-semibold text-black">부가세 10%</span>
            <span className="mt-[6px] font-semibold text-black">{won(vatOf(total))}</span>
            <span className="mt-[4px] font-semibold text-black">합계</span>
            <b className="mt-[4px] text-[15px] font-bold text-black">{won(withVat(total))}</b>
          </div>
          {shopMissing && <span className="text-[13px] text-tone-4a5565">금액 협의 매장 금액을 모두 적어 주시기 바랍니다.</span>}
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" onPress={() => void send()} isDisabled={!due || shopMissing || busy}>
              {sent ? "다시 보내기" : "계약서 보내기"}
            </Button>
            {editing && (
              <Button size="sm" variant="tertiary" onPress={() => setEditing(false)}>
                취소
              </Button>
            )}
          </div>
        </div>
      )}
      {sent && !locked && !editing && !changed && (
        <Button size="sm" variant="tertiary" onPress={startEdit} isDisabled={busy}>
          금액 · 기한 바꾸기
        </Button>
      )}
      {confirmDialog}
    </StepBox>
  );
}

/** 보낸 뒤 바뀐 매장 이름 — 빠진 매장은 줄을 긋고 "진행 불가", 들어온 매장은 "새 매장". */
function StoreChangeName({ name, kind }: { name: string; kind: "dropped" | "added" }) {
  return (
    <span className={GROUP_ROW} title={name}>
      <span className={cn(kind === "dropped" && "line-through")}>{name}</span>
      {kind === "dropped" ? (
        <span className="ml-[6px] text-xs font-semibold text-danger">진행 불가</span>
      ) : (
        <span className="ml-[6px] text-xs font-semibold text-primary-600">새 매장</span>
      )}
    </span>
  );
}

/** 보낸 계약서 금액 — 매장 금액 · 제작비 묶음과 합계(금액은 오른쪽 끝을 맞춘다). 입금 기한 · 받을 계좌는 아래 입금 칸에만. */
function SentSummary({ k, fixedCount }: { k: AdminCollabContracts; fixedCount: number }) {
  const p = k.payment;
  const costSum = p.productionCosts.reduce((a, c) => a + c.amount, 0);
  const fixed = p.fixedAmount ?? 0;
  const item = "line-clamp-2 break-keep pl-[10px] text-tone-4a5565";
  const dropped = new Set(p.droppedStoreIds ?? []);
  // 보낸 뒤 확정된 금액 협의 매장(대체 매장 등) — 다시 보낼 때 금액을 적는다.
  const added = p.storesChanged
    ? p.negotiableStores.filter((s) => !p.storeCosts.some((c) => c.storeId === s.storeId))
    : [];
  return (
    <div className="flex w-full flex-col gap-[12px] text-[13px]">
      <dl className="grid w-full max-w-[440px] grid-cols-[minmax(0,1fr)_auto] gap-x-[16px] gap-y-[6px]">
        <dt className="font-semibold text-black">매장 금액</dt>
        <dd className="text-right font-semibold text-black">{won(p.storesAmount ?? 0)}</dd>
        {(fixed > 0 || fixedCount > 0) && (
          <>
            {/* 매장이 바뀌었으면 지금 매장 수와 보낸 금액이 어긋나 수를 적지 않는다. */}
            <dt className="break-keep pl-[10px] text-tone-4a5565">
              {fixedNamesOf(p, true) || `금액 정한 매장${p.storesChanged ? "" : ` ${fixedCount}곳`}`}
            </dt>
            <dd className="text-right text-tone-4a5565">{won(fixed)}</dd>
          </>
        )}
        {p.storesChanged &&
          (p.fixedChanges ?? []).map((f) => (
            <Fragment key={`${f.kind}-${f.storeId}`}>
              <dt className={item}>
                <span className={cn(f.kind === "dropped" && "line-through")}>{f.name}</span>
                <span
                  className={cn(
                    "ml-[6px] text-xs font-semibold",
                    f.kind === "dropped" ? "text-danger" : "text-primary-600",
                  )}
                >
                  {f.kind === "dropped" ? "진행 불가" : "새 매장"}
                </span>
              </dt>
              <dd className={cn("text-right text-disabled", f.kind === "dropped" && "line-through")}>
                {f.kind === "added" ? "+" : "−"}
                {won(f.fee)}
              </dd>
            </Fragment>
          ))}
        {p.storeCosts.map((c) => {
          const gone = dropped.has(c.storeId);
          return (
            <Fragment key={c.storeId}>
              <dt className={item}>
                <span className={cn(gone && "line-through")}>{c.name}</span>
                {gone && <span className="ml-[6px] text-xs font-semibold text-danger">진행 불가</span>}
              </dt>
              <dd className={cn("text-right text-tone-4a5565", gone && "line-through")}>{won(c.amount)}</dd>
            </Fragment>
          );
        })}
        {added.map((s) => (
          <Fragment key={s.storeId}>
            <dt className={item}>
              {s.name}
              <span className="ml-[6px] text-xs font-semibold text-primary-600">새 매장</span>
            </dt>
            <dd className="text-right text-disabled">금액 협의</dd>
          </Fragment>
        ))}
        {p.productionCosts.length > 0 && (
          <>
            <dt className="mt-[6px] font-semibold text-black">제작비</dt>
            <dd className="mt-[6px] text-right font-semibold text-black">{won(costSum)}</dd>
            {p.productionCosts.map((c, i) => (
              <Fragment key={i}>
                <dt className={item}>{c.label}</dt>
                <dd className="text-right text-tone-4a5565">{won(c.amount)}</dd>
              </Fragment>
            ))}
          </>
        )}
        <dt className="mt-[6px] font-semibold text-black">부가세 10%</dt>
        <dd className="mt-[6px] text-right font-semibold text-black">{won(vatOf(p.amount ?? 0))}</dd>
        {/* 합계는 부가세까지 더한 입금 금액. */}
        <div aria-hidden className="col-span-2 mt-[6px] border-t border-gray-200" />
        <dt className="pt-[4px] text-[14px] font-semibold text-black">합계</dt>
        <dd className="pt-[4px] text-right text-[15px] font-bold text-black">{won(withVat(p.amount ?? 0))}</dd>
      </dl>
    </div>
  );
}

/** 입금 — 광고주 계약서를 확인하면 입금 대기 → 입금 확인(되돌리기). 금액 · 기한은 계약서 보내기에서 정한다. */
function PaymentRow({ collabId, k }: { collabId: string; k: AdminCollabContracts }) {
  const actions = useAdminContractActions(collabId);
  const { confirm, confirmDialog } = useAdminConfirm();
  const { ask, dateDialog } = useDateDialog();
  const run = useRun();
  const p = k.payment;
  const contractDone = k.brand?.status === "confirmed";
  const busy = actions.paid.isPending || actions.paymentDue.isPending;
  const resendFirst = Boolean(p.noticedAt && p.storesChanged && !p.paidAt);
  // 입금 확인 — 입금이 실제로 들어온 때를 고른다(처음엔 지금). 이미 확인했으면 그 때만 고친다.
  const markPaid = async () => {
    const v = await ask({
      title: p.paidAt ? "입금된 때 고치기" : "입금을 확인했습니까?",
      description: p.paidAt
        ? undefined
        : `${won(withVat(p.amount ?? 0))}(부가세 포함) 입금을 확인하면 광고주 화면이 준비 단계로 넘어갑니다.`,
      fields: [{ key: "at", label: "입금된 때", value: p.paidAt, withTime: true, noFuture: true }],
      confirmText: p.paidAt ? "저장" : "입금 확인",
    });
    if (v)
      void run(
        actions.paid.mutateAsync({ paid: true, at: v.at }),
        p.paidAt ? "입금된 때 수정 완료" : "입금 확인 완료",
      );
  };
  const unpay = async () => {
    const ok = await confirm({
      title: "입금 확인을 되돌리시겠습니까?",
      description: "광고주 화면이 다시 입금 대기로 돌아갑니다.",
      confirmText: "되돌리기",
      cancelText: "닫기",
    });
    if (ok) void run(actions.paid.mutateAsync({ paid: false }), "입금 확인 되돌리기 완료");
  };
  // 입금 기한만 고치기 — 계약서를 다시 보내지 않고. 광고주 화면에도 바로 보인다.
  const changeDue = async () => {
    const v = await ask({
      title: "입금 기한 고치기",
      description: "계약서를 다시 보내지 않고 기한만 바꿉니다. 광고주 화면에도 바로 보입니다.",
      fields: [{ key: "due", label: "입금 기한", value: p.dueDate, min: todayKst() }],
    });
    if (v) void run(actions.paymentDue.mutateAsync(v.due), "입금 기한 변경 완료");
  };

  const chip = p.paidAt ? (
    <Chip size="sm" variant="soft" color="success">
      입금 확인
    </Chip>
  ) : p.overdue && contractDone ? (
    <Chip size="sm" variant="soft" color="danger">
      입금 지연
    </Chip>
  ) : contractDone ? (
    <Chip size="sm" variant="soft" color="warning">
      입금 대기
    </Chip>
  ) : (
    <Chip size="sm" variant="soft" color="default">
      계약서 확인 뒤
    </Chip>
  );

  return (
    <StepBox
      title="입금"
      chip={chip}
      lines={
        p.noticedAt && (
          <InfoRows
            rows={[
              { label: "입금 금액", value: `${won(withVat(p.amount ?? 0))} (부가세 포함)`, strong: true },
              {
                label: "입금 기한",
                value: (
                  <>
                    {dotDate(p.dueDate)}
                    {!p.paidAt && p.dueDate && (
                      <span className={cn("ml-[6px]", p.overdue ? "text-error" : "text-tone-4a5565")}>
                        {dueLeft(p.dueDate)}
                      </span>
                    )}
                    {!p.paidAt && (
                      <DateEditButton label="입금 기한" onPress={() => void changeDue()} isDisabled={busy} />
                    )}
                  </>
                ),
              },
              { label: "받을 계좌", value: accountText(p.account) },
              !!p.paidAt && {
                label: "입금 확인",
                value: (
                  <>
                    {dotDateTime(p.paidAt)}
                    <DateEditButton label="입금된 때" onPress={() => void markPaid()} isDisabled={busy} />
                  </>
                ),
              },
            ]}
          />
        )
      }
    >
      {resendFirst && (
        <p className="text-[13px] break-keep text-tone-4a5565">
          매장이 바뀌어 위 계약서를 다시 보내면 입금 금액도 바뀝니다.
        </p>
      )}
      {contractDone && !p.paidAt && (
        <Button size="sm" onPress={() => void markPaid()} isDisabled={busy || resendFirst}>
          <Check className="size-[14px]" />
          입금 확인
        </Button>
      )}
      {p.paidAt && (
        <Button size="sm" variant="tertiary" onPress={() => void unpay()} isDisabled={busy}>
          입금 확인 되돌리기
        </Button>
      )}
      {confirmDialog}
      {dateDialog}
    </StepBox>
  );
}

const BRAND_COLOR: Record<BrandContract["status"], "default" | "warning" | "success"> = {
  pending: "default",
  submitted: "warning",
  confirmed: "success",
};

function BrandRow({ collabId, b, sent }: { collabId: string; b: BrandContract; sent: boolean }) {
  const actions = useAdminContractActions(collabId);
  const { ask, dateDialog } = useDateDialog();
  const { success, error } = useSonner();
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = actions.upload.isPending || actions.confirm.isPending || actions.reopen.isPending;

  const run = async (p: Promise<unknown>, done: string) => {
    try {
      await p;
      success(done);
    } catch (err) {
      error("처리 실패", extractApiError(err));
    }
  };
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > CONTRACT_FILE_MAX) {
      error("20MB 이하 파일만 올릴 수 있습니다.");
      return;
    }
    void run(actions.upload.mutateAsync(file), "스캔본을 올리고 확인 완료로 바꿨습니다.");
  };
  const download = async () => {
    try {
      saveBlob(await contractApi.adminBrandFile(collabId), b.fileName || "광고주계약서");
    } catch (err) {
      error("파일 다운로드 실패", extractApiError(err));
    }
  };
  // 확인한 때를 고른다(처음엔 지금) — 광고주가 보낸 스캔본은 받은 날보다 앞설 수 없다. 이미 확인했으면 그 때만 고친다.
  const confirmBrand = async () => {
    const direct = b.receivedVia === "direct" || !b.hasFile;
    const done = b.status === "confirmed";
    const v = await ask({
      title: done ? "확인한 때 고치기" : direct ? "원본을 받았습니까?" : "스캔본을 확인했습니까?",
      description: done
        ? undefined
        : direct
          ? "원본 계약서를 받았으면 확인 완료로 바꿉니다. 광고주는 더 고칠 수 없습니다."
          : "서명 · 날인을 확인했으면 확인 완료로 바꿉니다. 광고주는 더 고칠 수 없습니다.",
      fields: [
        {
          key: "at",
          label: direct ? "원본을 받은 때" : "확인한 때",
          value: b.confirmedAt,
          withTime: true,
          noFuture: true,
          min: !direct && b.submittedAt ? dotDateTime(b.submittedAt).slice(0, 10).replaceAll(".", "-") : undefined,
        },
      ],
      confirmText: done ? "저장" : "확인 완료",
    });
    if (v)
      void run(
        actions.confirm.mutateAsync(v.at),
        done ? "확인한 때 수정 완료" : "광고주 계약서 확인 완료",
      );
  };

  const via =
    b.receivedVia === "direct"
      ? "원본 직접 전달"
      : b.receivedVia === "admin"
        ? "admix가 올림"
        : b.receivedVia === "upload"
          ? "광고주가 올림"
          : null;

  return (
    <div className="flex flex-col gap-[10px]">
      <input ref={fileInput} type="file" accept={CONTRACT_FILE_ACCEPT} hidden onChange={onFile} />
      <InfoRows
        rows={[
          {
            label: "상태",
            value: (
              <Chip size="sm" variant="soft" color={BRAND_COLOR[b.status]}>
                {brandContractLabel(b)}
              </Chip>
            ),
          },
          !!via && { label: "받은 방법", value: via },
          !!b.submittedAt && { label: "받은 때", value: dotDateTime(b.submittedAt) },
          !!b.confirmedAt && {
            label: "확인한 때",
            value: (
              <>
                {dotDateTime(b.confirmedAt)}
                <DateEditButton label="확인한 때" onPress={() => void confirmBrand()} isDisabled={busy} />
              </>
            ),
          },
        ]}
      />
      {!sent && <p className="text-[13px] text-tone-4a5565">계약서를 보내면 광고주가 서명해 보냅니다.</p>}
      {sent && b.status === "pending" && (
        <p className="text-[13px] text-tone-4a5565">광고주가 스캔본을 올리거나 원본 직접 전달을 고르면 여기 보입니다.</p>
      )}
      {sent && (
        <div className="flex flex-wrap items-center gap-[8px]">
          {b.hasFile && (
            <Button size="sm" variant="tertiary" onPress={() => void download()} className="max-w-full">
              <Paperclip className="size-[14px] shrink-0" />
              <span className="truncate">{b.fileName ?? "스캔본"}</span>
            </Button>
          )}
          {b.status !== "confirmed" ? (
            <Button size="sm" onPress={() => void confirmBrand()} isDisabled={busy}>
              <Check className="size-[14px]" />
              {b.receivedVia === "direct" || !b.hasFile ? "원본 받음" : "확인 완료"}
            </Button>
          ) : (
            <Button size="sm" variant="tertiary" onPress={() => void run(actions.reopen.mutateAsync(), "확인 되돌리기 완료")} isDisabled={busy}>
              확인 되돌리기
            </Button>
          )}
          <Button size="sm" variant="secondary" onPress={() => fileInput.current?.click()} isDisabled={busy}>
            스캔본 대신 올리기
          </Button>
        </div>
      )}
      {dateDialog}
    </div>
  );
}

/**
 * 서명한 매장 계약서 보기 — 서명 · 서명자 · 시각이 들어간 계약서 종이, 아래 버튼으로 그 종이를 PDF 파일로 내려받는다.
 */
function StoreContractModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useAdminStoreContract(id);
  const { error } = useSonner();
  const paperRef = useRef<HTMLElement | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    if (!paperRef.current || !q.data) return;
    setPdfBusy(true);
    try {
      await downloadElementPdf(paperRef.current, `${q.data.storeName}_${q.data.collabTitle}_매장계약서.pdf`);
    } catch {
      error("PDF 다운로드 실패");
    } finally {
      setPdfBusy(false);
    }
  };
  return (
    <Modal.Backdrop isOpen={!!id} onOpenChange={(v) => !v && onClose()}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="매장 계약서"
          className="max-h-[90dvh] w-full max-w-[640px] gap-0 overflow-y-auto rounded-[20px] bg-surface p-[16px] sm:p-[24px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="top-[16px] right-[16px] z-10 size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          {q.data ? (
            <div className="flex flex-col gap-[12px]">
              <b className="pr-[40px] text-[16px] font-semibold text-black">{q.data.storeName}</b>
              <StoreContractPaper k={q.data} paperRef={paperRef} />
              {/* 종이가 길어도 버튼이 보이게 창 아래에 붙인다. */}
              <div className="sticky -bottom-[16px] -mb-[16px] flex justify-end gap-[8px] bg-surface pt-[12px] pb-[16px] sm:-bottom-[24px] sm:-mb-[24px] sm:pb-[24px]">
                <Button size="sm" variant="tertiary" onPress={onClose}>
                  닫기
                </Button>
                <Button size="sm" variant="secondary" onPress={() => void downloadPdf()} isDisabled={pdfBusy}>
                  <Download className="size-[14px]" />
                  PDF 내려받기
                </Button>
              </div>
            </div>
          ) : (
            <LoadingState />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function StoreRows({
  rows,
  linkedId = null,
  onLinkedClose,
}: {
  rows: StoreContractRow[];
  /** 링크로 연 채 들어온 계약서(?contract=). */
  linkedId?: string | null;
  onLinkedClose?: () => void;
}) {
  const { success, error } = useSonner();
  const [open, setOpen] = useState<string | null>(linkedId);
  const copy = async (row: StoreContractRow) => {
    if (!row.token) return;
    try {
      await copyText(storeContractUrl(row.token));
      success("서명 링크 복사 완료", row.storeName);
    } catch {
      error("복사 실패");
    }
  };
  return (
    <>
      <ul aria-label="매장 계약서" className="flex flex-col">
        {rows.map((r) => (
          <li
            key={r.id}
            className={cn(
              "flex flex-wrap items-center gap-x-[12px] gap-y-[8px] border-t border-gray-100 py-[12px] first:border-t-0",
              !r.active && "opacity-60",
            )}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
              <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
                <b className="text-[14px] font-semibold text-black">{r.storeName}</b>
                {r.storeCode && <span className="text-[12px] text-tone-4a5565">{r.storeCode}</span>}
                <Chip
                  size="sm"
                  variant="soft"
                  color={!r.active ? "danger" : r.status === "signed" ? "success" : "default"}
                >
                  {r.active ? STORE_CONTRACT_LABEL[r.status] : "참여 취소"}
                </Chip>
              </span>
              {r.status === "signed" && (
                <span className="text-[13px] text-tone-4a5565">
                  {r.signerName} · {dotDateTime(r.signedAt)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 gap-[6px]">
              {r.status === "signed" ? (
                <Button size="sm" variant="tertiary" onPress={() => setOpen(r.id)}>
                  서명한 계약서 보기
                </Button>
              ) : (
                r.active &&
                r.token && (
                  <Button size="sm" variant="secondary" onPress={() => void copy(r)}>
                    <Copy className="size-[14px]" />
                    링크 복사
                  </Button>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
      <StoreContractModal
        id={open}
        onClose={() => {
          setOpen(null);
          onLinkedClose?.();
        }}
      />
    </>
  );
}

/**
 * 계약서 — 광고주 · 매장 계약서를 탭 하나씩. 탭 이름에 상태(광고주 확인 상태 · 매장 서명 수 n/n)를 붙여
 * 다른 탭을 열지 않아도 할 일이 보이게. 처음엔 광고주 탭, 광고주 확인이 끝났고 서명 안 한 매장이 있으면 매장 탭.
 */
function ContractsBox({ collabId, k, brand }: { collabId: string; k: AdminCollabContracts; brand: BrandContract }) {
  const active = k.stores.filter((s) => s.active);
  const signed = active.filter((s) => s.status === "signed").length;
  // 슬랙 알림 바로가기(?contract=)로 들어오면 매장 탭에서 그 계약서 창을 연 채로.
  const [linked, clearLinked] = useLinkedParam("contract");
  const linkedId = k.stores.some((s) => s.id === linked) ? linked : null;
  const [tab, setTab] = useState<"brand" | "store">(
    linkedId || (brand.status === "confirmed" && signed < active.length) ? "store" : "brand",
  );
  return (
    <div className="flex flex-col gap-[12px] rounded-[16px] bg-gray-50 p-[14px] sm:p-[16px]">
      <b className="text-[15px] font-semibold text-black">계약서</b>
      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(key as "brand" | "store")}>
        <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto">
          <Tabs.List aria-label="계약서">
            <Tabs.Tab id="brand" className="gap-[6px] px-[12px] whitespace-nowrap">
              광고주
              {brand.status === "confirmed" ? (
                // 확인 완료는 글자 대신 초록 체크 — 공지 확인 표시와 같은 아이콘 · 색.
                <>
                  <MaskIcon
                    src="/icons/square-check.svg"
                    className="size-[14px] text-emerald-500/60 dark:text-emerald-600/60"
                  />
                  <span className="sr-only">확인 완료</span>
                </>
              ) : (
                <span className={brand.status === "submitted" ? "font-semibold text-black" : "text-disabled"}>
                  {brandContractLabel(brand)}
                </span>
              )}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="store" className="gap-[6px] px-[12px] whitespace-nowrap">
              매장
              <span className="text-disabled">
                {signed}/{active.length}
              </span>
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="brand" className="px-0 pt-[14px] pb-0">
          <BrandRow collabId={collabId} b={brand} sent={Boolean(k.payment.noticedAt)} />
        </Tabs.Panel>
        <Tabs.Panel id="store" className="px-0 pt-[6px] pb-0">
          {k.stores.length ? (
            <StoreRows rows={k.stores} linkedId={linkedId} onLinkedClose={clearLinked} />
          ) : (
            <p className="py-[8px] text-[14px] text-tone-4a5565">확정한 매장 없음</p>
          )}
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

export function CollabContractsSection({ c }: { c: AdminCollabDetail }) {
  const q = useAdminContracts(c.id);
  const k = q.data;
  // 취소한 콜라보는 진행 확정 칸을 그리지 않는다.
  const cancelled = k?.stage === "cancelled";
  return (
    <CollabSection title="계약 · 입금">
      {!k ? (
        q.isError ? (
          <p className="text-[14px] text-tone-4a5565">계약서를 불러오지 못했습니다.</p>
        ) : (
          <LoadingState />
        )
      ) : !k.brand ? (
        cancelled ? (
          <p className="text-[14px] text-tone-4a5565">
            취소한 콜라보입니다{k.cancelledAt ? `. 광고주가 ${dotDateTime(k.cancelledAt)}에 취소했습니다` : ""}.
          </p>
        ) : (
          <p className="text-[14px] text-tone-4a5565">아직 진행 확정을 기다리고 있습니다.</p>
        )
      ) : (
        <div className="flex flex-col gap-[16px]">
          {cancelled && (
            <p className="text-[14px] text-tone-4a5565">
              취소한 콜라보입니다{k.cancelledAt ? `. 광고주가 ${dotDateTime(k.cancelledAt)}에 취소했습니다` : ""}. 환불은 기준에 따라 따로 처리해 주시기 바랍니다.
            </p>
          )}
          {!cancelled && <SendRow
              key={`${k.payment.noticedAt}-${k.brand.status}-${k.payment.storesChanged}`}
              collabId={c.id}
              k={k}
            />}
          <ContractsBox collabId={c.id} k={k} brand={k.brand} />
          {!cancelled && <PaymentRow collabId={c.id} k={k} />}
        </div>
      )}
    </CollabSection>
  );
}
