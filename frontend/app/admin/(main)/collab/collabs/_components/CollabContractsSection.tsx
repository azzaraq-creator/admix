"use client";

import { Button, Chip, Input, Modal } from "@heroui/react";
import { Check, Copy, Download, Paperclip, X } from "lucide-react";
import { Fragment, useRef, useState, type ChangeEvent, type ReactNode } from "react";

import { StoreContractPaper } from "@/app/(client)/partners/_components/workspace/StoreContractSign";
import { LoadingState } from "@/components/common/RouteStates";
import {
  contractApi,
  useAdminContractActions,
  useAdminContracts,
  useAdminStoreContract,
} from "@/hooks/collabContract";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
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
  type AdminCollabContracts,
  type BrandContract,
  type StoreContractRow,
} from "@/lib/collabContract";
import type { AdminCollabDetail } from "@/lib/partners";
import { saveBlob } from "@/lib/saveBlob";
import { cn } from "@/lib/utils";

import { CollabSection } from "../../_components/collabUi";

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
 * - admix 제작(진행 항목에 admix 제작이 있을 때): 입금 확인 뒤 제작 시작 · 완료.
 */

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const dotDate = (d: string | null) => (d ? d.replaceAll("-", ".") : "—");

/** 회색 칸 한 묶음 — 이름 · 칩 · 설명 줄 · 버튼. 광고주 계약서 · 입금 · 제작이 같은 모양. */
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
      error("처리하지 못했어요", extractApiError(err));
    }
  };
}

/** 진행 확정 전 — 매장 확정이 끝났으면(확정 1곳 이상 · 확정 요청 0) 광고주 대신 진행 확정. */
function ProceedRow({ collabId, k }: { collabId: string; k: AdminCollabContracts }) {
  const actions = useAdminContractActions(collabId);
  const { confirm, confirmDialog } = useAdminConfirm();
  const run = useRun();
  const ready = k.participants.confirmed > 0 && k.participants.requested === 0;
  const proceed = async () => {
    const ok = await confirm({
      title: "광고주 대신 진행을 확정할까요?",
      description: `확정 매장 ${k.participants.confirmed}곳으로 광고주 계약서와 매장 계약서가 생겨요. 광고주에게 확정을 받은 경우에만 눌러 주세요.`,
      confirmText: "진행 확정",
      cancelText: "닫기",
    });
    if (ok) void run(actions.proceed.mutateAsync(), "진행을 확정했어요. 계약서가 생겼어요.");
  };
  return (
    <StepBox
      title="진행 확정"
      chip={
        <Chip size="sm" variant="soft" color={ready ? "warning" : "default"}>
          {ready ? "광고주 확정 대기" : "매장 확정 중"}
        </Chip>
      }
      // 두 줄로(12-01 사용자 "내용은 많은 편이 아닌데 너무 공간 차지가 많은 것 같아") — 머리 오른쪽 확정 마감, 아래 한 줄에 매장 수 + 버튼.
      right={
        <span className="text-[13px] text-tone-4a5565">
          확정 마감 <b className="font-semibold text-black">{dotDateTime(k.confirmDue)}</b>
        </span>
      }
      lines={
        <>
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <span>
              확정 <b className="font-semibold text-black">{k.participants.confirmed}</b>곳 · 확정 요청{" "}
              <b className="font-semibold text-black">{k.participants.requested}</b>곳
            </span>
            {ready && (
              <Button size="sm" variant="secondary" onPress={() => void proceed()} isDisabled={actions.proceed.isPending}>
                대신 진행 확정
              </Button>
            )}
          </div>
          {k.decision && <span>광고주가 목표 미달이지만 이대로 진행하기로 했어요 · {dotDateTime(k.decision.at)}</span>}
          {/* 확정 뒤 안내("광고주가 진행을 확정하면 … 계약서가 생겨요")는 12-01 사용자가 뺐다. */}
          {!ready && (
            <span>
              확정 요청에 매장이 모두 답하면 광고주가 진행을 확정할 수 있어요. 확정 마감이 지나면 답하지 않은 매장은 미참여로 닫혀요.
            </span>
          )}
          {confirmDialog}
        </>
      }
    />
  );
}

const num = (v: string) => Number(v.replace(/[^0-9]/g, ""));

/** 원 단위 금액 칸 — 세 자리마다 쉼표. */
function MoneyInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const n = num(value);
  return (
    <span className="flex items-center gap-[6px]">
      <Input
        variant="secondary"
        aria-label={label}
        inputMode="numeric"
        value={n ? n.toLocaleString("ko-KR") : value.replace(/[^0-9]/g, "")}
        onChange={(e) => onChange(e.target.value)}
        className="w-[150px]"
      />
      <span>원</span>
    </span>
  );
}

/** 입금 — 광고주 계약서 확인 뒤 기한 · 금액 알리기 → 입금 확인(되돌리기). */
function PaymentRow({ collabId, k }: { collabId: string; k: AdminCollabContracts }) {
  const actions = useAdminContractActions(collabId);
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const run = useRun();
  const p = k.payment;
  const contractDone = k.brand?.status === "confirmed";
  const [editing, setEditing] = useState(false);
  const [due, setDue] = useState(p.dueDate ?? p.suggestedDue ?? "");
  // 확정 매장 금액 — 계산서 합계는 이 금액 + 제작비(12-01).
  const [amount, setAmount] = useState(String(p.storesAmount ?? p.suggestedAmount));
  const amountNum = num(amount);
  // admix 제작비 — 제작 항목마다 금액(12-01 사용자 "제작비를 적을 수 있는 기능 … 제작 항목마다 금액"). 처음엔 admix 제작 항목을 줄로.
  const [costs, setCosts] = useState(() =>
    (p.productionCosts.length ? p.productionCosts : k.production.items.map((label) => ({ label, amount: 0 }))).map((c) => ({
      label: c.label,
      amount: c.amount ? String(c.amount) : "",
    })),
  );
  const costSum = costs.reduce((a, c) => a + num(c.amount), 0);
  const total = amountNum + costSum;
  const showForm = contractDone && !p.paidAt && (!p.noticedAt || editing);
  const busy = actions.notice.isPending || actions.paid.isPending;

  const notice = async () => {
    if (!due) return;
    const ok = await confirm({
      title: p.noticedAt ? "입금 기한을 바꿀까요?" : "입금 기한을 알릴까요?",
      description: `${dotDate(due)}까지 ${won(total)}${costSum ? `(제작비 ${won(costSum)} 포함)` : ""} — 광고주 화면에 바로 보여요.`,
      confirmText: p.noticedAt ? "바꾸기" : "알리기",
      cancelText: "닫기",
    });
    if (!ok) return;
    try {
      await actions.notice.mutateAsync({
        due_date: due,
        amount: amountNum,
        production_costs: costs.filter((c) => c.label.trim() && c.amount.trim()).map((c) => ({ label: c.label.trim(), amount: num(c.amount) })),
      });
      setEditing(false);
      success(p.noticedAt ? "입금 기한을 바꿨어요." : "입금 기한을 알렸어요.");
    } catch (err) {
      error("처리하지 못했어요", extractApiError(err));
    }
  };
  const markPaid = async (paid: boolean) => {
    const ok = await confirm({
      title: paid ? "입금을 확인했나요?" : "입금 확인을 되돌릴까요?",
      description: paid
        ? `${won(p.amount ?? 0)} 입금을 확인하면 광고주 화면이 준비 단계로 넘어가요.`
        : "광고주 화면이 다시 입금 대기로 돌아가요.",
      confirmText: paid ? "입금 확인" : "되돌리기",
      cancelText: "닫기",
    });
    if (ok) void run(actions.paid.mutateAsync(paid), paid ? "입금을 확인했어요." : "입금 확인을 되돌렸어요.");
  };

  const chip = p.paidAt ? (
    <Chip size="sm" variant="soft" color="success">
      입금 확인
    </Chip>
  ) : p.overdue ? (
    <Chip size="sm" variant="soft" color="danger">
      입금 지연
    </Chip>
  ) : p.noticedAt ? (
    <Chip size="sm" variant="soft" color="warning">
      입금 대기
    </Chip>
  ) : (
    <Chip size="sm" variant="soft" color={contractDone ? "warning" : "default"}>
      {contractDone ? "기한 알리기 전" : "계약서 확인 뒤"}
    </Chip>
  );

  return (
    <StepBox
      title="입금"
      chip={chip}
      lines={
        <>
          {!contractDone && <span>광고주 계약서를 확인하면 입금 기한을 알릴 수 있어요. 기한은 확인한 날부터 일주일 안이에요.</span>}
          {contractDone && !p.noticedAt && (
            <span>
              계약서 확인 {dotDateTime(k.contractDoneAt)} · 기본 기한 {dotDate(p.suggestedDue)} · 확정 매장 금액 합계 {won(p.suggestedAmount)}
              {p.negotiable ? ` (금액 협의 매장 ${p.negotiable}곳은 빠져 있어요)` : ""}
            </span>
          )}
          {p.noticedAt && (
            <span>
              {dotDate(p.dueDate)}까지 {won(p.amount ?? 0)} · 알린 때 {dotDateTime(p.noticedAt)}
            </span>
          )}
          {p.noticedAt && p.productionCosts.length > 0 && (
            <span>
              확정 매장 {won(p.storesAmount ?? 0)} + 제작비 {p.productionCosts.map((c) => `${c.label} ${won(c.amount)}`).join(" · ")}
            </span>
          )}
          {p.paidAt && <span>입금 확인 {dotDateTime(p.paidAt)}</span>}
        </>
      }
    >
      {showForm && (
        // 기한 · 확정 매장 금액 · 제작 항목마다 금액 → 합계(자동으로 더함) → 알리기.
        <div className="flex w-full flex-col gap-[12px]">
          <div className="grid w-fit max-w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[14px] gap-y-[8px] text-[13px] text-tone-4a5565">
            <span>입금 기한</span>
            <Input
              type="date"
              variant="secondary"
              aria-label="입금 기한"
              value={due}
              min={k.contractDoneAt ? k.contractDoneAt.slice(0, 10) : undefined}
              onChange={(e) => setDue(e.target.value)}
              className="w-[160px]"
            />
            <span>확정 매장 금액</span>
            <MoneyInput label="확정 매장 금액(원)" value={amount} onChange={setAmount} />
            {costs.map((c, i) => (
              <Fragment key={i}>
                <span className="max-w-[180px] truncate" title={c.label}>
                  제작비 · {c.label}
                </span>
                <MoneyInput
                  label={`${c.label} 제작비(원)`}
                  value={c.amount}
                  onChange={(v) => setCosts((list) => list.map((x, j) => (j === i ? { ...x, amount: v } : x)))}
                />
              </Fragment>
            ))}
            <span className="font-semibold text-black">합계</span>
            <b className="text-[15px] font-bold text-black">{won(total)}</b>
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" onPress={() => void notice()} isDisabled={!due || busy}>
              {p.noticedAt ? "바꾸기" : "입금 기한 알리기"}
            </Button>
            {editing && (
              <Button size="sm" variant="tertiary" onPress={() => setEditing(false)}>
                취소
              </Button>
            )}
          </div>
        </div>
      )}
      {p.noticedAt && !p.paidAt && !editing && (
        <>
          <Button size="sm" onPress={() => void markPaid(true)} isDisabled={busy}>
            <Check className="size-[14px]" />
            입금 확인
          </Button>
          <Button size="sm" variant="tertiary" onPress={() => setEditing(true)} isDisabled={busy}>
            기한 · 금액 바꾸기
          </Button>
        </>
      )}
      {p.paidAt && (
        <Button size="sm" variant="tertiary" onPress={() => void markPaid(false)} isDisabled={busy}>
          입금 확인 되돌리기
        </Button>
      )}
      {confirmDialog}
    </StepBox>
  );
}

/** admix 제작 — 진행 항목에 admix 제작이 있을 때만. 입금 확인 뒤 시작 · 완료(되돌리기). */
function ProductionRow({ collabId, k }: { collabId: string; k: AdminCollabContracts }) {
  const actions = useAdminContractActions(collabId);
  const run = useRun();
  const m = k.production;
  const paid = Boolean(k.payment.paidAt);
  const busy = actions.production.isPending;
  return (
    <StepBox
      title="admix 제작"
      chip={
        <Chip size="sm" variant="soft" color={m.doneAt ? "success" : m.startedAt ? "accent" : paid ? "warning" : "default"}>
          {m.doneAt ? "제작 완료" : m.startedAt ? "제작 중" : paid ? "시작 전" : "입금 확인 뒤"}
        </Chip>
      }
      lines={
        <>
          {!paid && <span>입금을 확인하면 제작을 시작해요. 설치 {dotDate(k.installDate)}</span>}
          {m.startedAt && <span>시작 {dotDateTime(m.startedAt)}</span>}
          {m.doneAt && <span>완료 {dotDateTime(m.doneAt)}</span>}
          {paid && !m.doneAt && <span>설치 {dotDate(k.installDate)}까지 끝내야 해요.</span>}
        </>
      }
    >
      {paid && !m.startedAt && (
        <Button size="sm" onPress={() => void run(actions.production.mutateAsync("start"), "제작을 시작했어요.")} isDisabled={busy}>
          제작 시작
        </Button>
      )}
      {m.startedAt && !m.doneAt && (
        <Button size="sm" onPress={() => void run(actions.production.mutateAsync("done"), "제작을 마쳤어요.")} isDisabled={busy}>
          <Check className="size-[14px]" />
          제작 완료
        </Button>
      )}
      {m.startedAt && (
        <Button size="sm" variant="tertiary" onPress={() => void run(actions.production.mutateAsync("reset"), "제작 기록을 되돌렸어요.")} isDisabled={busy}>
          되돌리기
        </Button>
      )}
    </StepBox>
  );
}

const BRAND_COLOR: Record<BrandContract["status"], "default" | "warning" | "success"> = {
  pending: "default",
  submitted: "warning",
  confirmed: "success",
};

function BrandRow({ collabId, b }: { collabId: string; b: BrandContract }) {
  const actions = useAdminContractActions(collabId);
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = actions.upload.isPending || actions.confirm.isPending || actions.reopen.isPending;

  const run = async (p: Promise<unknown>, done: string) => {
    try {
      await p;
      success(done);
    } catch (err) {
      error("처리하지 못했어요", extractApiError(err));
    }
  };
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > CONTRACT_FILE_MAX) {
      error("20MB 이하 파일만 올릴 수 있어요.");
      return;
    }
    void run(actions.upload.mutateAsync(file), "스캔본을 올리고 확인 완료로 바꿨어요.");
  };
  const download = async () => {
    try {
      saveBlob(await contractApi.adminBrandFile(collabId), b.fileName || "광고주계약서");
    } catch (err) {
      error("파일을 받지 못했어요", extractApiError(err));
    }
  };
  const confirmBrand = async () => {
    const direct = b.receivedVia === "direct" || !b.hasFile;
    const ok = await confirm({
      title: direct ? "원본을 받았나요?" : "스캔본을 확인했나요?",
      description: direct
        ? "원본 계약서를 받았으면 확인 완료로 바꿔요. 광고주는 더 고칠 수 없어요."
        : "서명 · 날인을 확인했으면 확인 완료로 바꿔요. 광고주는 더 고칠 수 없어요.",
      confirmText: "확인 완료",
      cancelText: "닫기",
    });
    if (ok) void run(actions.confirm.mutateAsync(), "광고주 계약서를 확인 완료로 바꿨어요.");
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
    <div className="flex flex-col gap-[10px] rounded-[16px] bg-gray-50 p-[14px] sm:p-[16px]">
      <input ref={fileInput} type="file" accept={CONTRACT_FILE_ACCEPT} hidden onChange={onFile} />
      <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
        <b className="text-[15px] font-semibold text-black">광고주 계약서</b>
        <Chip size="sm" variant="soft" color={BRAND_COLOR[b.status]}>
          {brandContractLabel(b)}
        </Chip>
        {via && <span className="text-[13px] text-tone-4a5565">{via}</span>}
      </div>
      <div className="flex flex-col gap-[2px] text-[13px] text-tone-4a5565">
        {b.submittedAt && <span>받은 때 {dotDateTime(b.submittedAt)}</span>}
        {b.confirmedAt && <span>확인한 때 {dotDateTime(b.confirmedAt)}</span>}
        {b.status === "pending" && <span>광고주가 스캔본을 올리거나 원본 직접 전달을 고르면 여기 보여요.</span>}
      </div>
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
          <Button size="sm" variant="tertiary" onPress={() => void run(actions.reopen.mutateAsync(), "확인을 되돌렸어요.")} isDisabled={busy}>
            확인 되돌리기
          </Button>
        )}
        <Button size="sm" variant="secondary" onPress={() => fileInput.current?.click()} isDisabled={busy}>
          스캔본 대신 올리기
        </Button>
      </div>
      {confirmDialog}
    </div>
  );
}

/**
 * 서명한 매장 계약서 보기(12-01 사용자 "서명 후엔 서명한 파일 볼 수 있게 해줘") — 서명 · 서명자 · 시각이 들어간 계약서 종이,
 * 위 버튼으로 그 종이를 PDF 파일로 내려받는다.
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
      error("PDF를 내려받지 못했어요");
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
              <div className="flex items-center gap-[8px] pr-[40px]">
                <b className="text-[16px] font-semibold text-black">{q.data.storeName}</b>
                <Button size="sm" variant="secondary" onPress={() => void downloadPdf()} isDisabled={pdfBusy} className="ml-auto">
                  <Download className="size-[14px]" />
                  PDF 내려받기
                </Button>
              </div>
              <StoreContractPaper k={q.data} paperRef={paperRef} />
            </div>
          ) : (
            <LoadingState />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function StoreRows({ rows }: { rows: StoreContractRow[] }) {
  const { success, error } = useSonner();
  const [open, setOpen] = useState<string | null>(null);
  const copy = async (row: StoreContractRow) => {
    if (!row.token) return;
    try {
      await copyText(storeContractUrl(row.token));
      success("서명 링크를 복사했어요", row.storeName);
    } catch {
      error("복사하지 못했어요");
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
                <Chip size="sm" variant="soft" color={r.status === "signed" ? "success" : "default"}>
                  {r.active ? STORE_CONTRACT_LABEL[r.status] : "참여 종료"}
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
      <StoreContractModal id={open} onClose={() => setOpen(null)} />
    </>
  );
}

export function CollabContractsSection({ c }: { c: AdminCollabDetail }) {
  const q = useAdminContracts(c.id);
  const k = q.data;
  const active = k?.stores.filter((s) => s.active) ?? [];
  const signed = active.filter((s) => s.status === "signed").length;
  // 취소한 콜라보는 진행 확정 칸을 그리지 않는다.
  const cancelled = k?.stage === "cancelled";
  return (
    <CollabSection
      title="계약 · 입금"
      desc={
        k?.brand
          ? `광고주 ${brandContractLabel(k.brand)} · 매장 전자 서명 ${signed}/${active.length}곳 · 진행 확정 ${dotDateTime(k.proceededAt)}`
          : undefined
      }
    >
      {!k ? (
        q.isError ? (
          <p className="text-[14px] text-tone-4a5565">계약서를 불러오지 못했어요.</p>
        ) : (
          <LoadingState />
        )
      ) : !k.brand ? (
        cancelled ? (
          <p className="text-[14px] text-tone-4a5565">
            취소한 콜라보예요{k.cancelledAt ? ` · 광고주가 ${dotDateTime(k.cancelledAt)}에 취소했어요` : ""}.
          </p>
        ) : (
          <ProceedRow collabId={c.id} k={k} />
        )
      ) : (
        <div className="flex flex-col gap-[16px]">
          {cancelled && (
            <p className="text-[14px] text-tone-4a5565">
              취소한 콜라보예요{k.cancelledAt ? ` · 광고주가 ${dotDateTime(k.cancelledAt)}에 취소했어요` : ""}. 환불은 기준에 따라 따로 처리해 주세요.
            </p>
          )}
          <BrandRow collabId={c.id} b={k.brand} />
          {!cancelled && <PaymentRow key={`${k.payment.noticedAt}-${k.contractDoneAt}`} collabId={c.id} k={k} />}
          {!cancelled && k.production.needed && <ProductionRow collabId={c.id} k={k} />}
          <div className="flex flex-col gap-[4px]">
            {/* 안내 문구("링크를 복사해 매장에 보내 주세요 …")는 12-01 사용자가 뺐다. */}
            <b className="text-[15px] font-semibold text-black">매장 계약서</b>
            {k.stores.length ? (
              <StoreRows rows={k.stores} />
            ) : (
              <p className="py-[8px] text-[14px] text-tone-4a5565">확정한 매장이 없어요.</p>
            )}
          </div>
        </div>
      )}
    </CollabSection>
  );
}
