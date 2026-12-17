"use client";

import { Button, Link } from "@heroui/react";
import { ArrowLeft, CheckCircle2, Download, FileUp, Handshake, Paperclip } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";

import { BrandAvatar } from "@/components/common/BrandAvatar";
import { LoadingState } from "@/components/common/RouteStates";
import { useMe } from "@/hooks/auth";
import { useMyContract, useMyContractActions, contractApi } from "@/hooks/collabContract";
import { accountText, mdw, statsOf, wonText, type AdvCollab } from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";
import {
  CONTRACT_DRAFT_NOTE,
  CONTRACT_FILE_ACCEPT,
  CONTRACT_FILE_MAX,
  brandContractLabel,
  vatOf,
  withVat,
  type AdvertiserContract,
} from "@/lib/collabContract";
import { downloadElementPdf } from "@/lib/elementPdf";
import { kstStamp } from "@/lib/partnersPreview";
import { saveBlob } from "@/lib/saveBlob";
import { cn } from "@/lib/utils";

import { PanelCard, SectionHead } from "../workspace/workspaceUi";
import { useAdvServerSync, useAdvState } from "./advStore";
import { advCollabHref, say } from "./advUi";

/*
 * /partners/collabs/[id]/contract (광고주) — 광고주 계약서(2026-12-01 사용자: "확정을 하면 계약서 작성으로 넘어가게 해줘!
 * … 광고주 계약서는 스캔으로 받던 직접 받아야 할 거 같고").
 * 진행 확정 → admix가 금액 · 입금 기한을 정해 계약서를 보냄 → 이 화면:
 * 계약서 내려받기(PDF) → 서명 · 날인 → 스캔본 올리기 또는 원본 직접 전달 → admix 확인 → 입금. 보내기 전엔 준비 중 안내만.
 * 계약서 본문은 아직 정하지 않았다 — 당사자 · 캠페인 · 기간 · 금액 · 입금 기한만 채운 자리(CONTRACT_DRAFT_NOTE)를 그린다.
 * 매장 계약서는 admix가 매장마다 서명 링크를 보낸다 — 여기선 서명 진행만 보인다.
 */

const dot = (d: string) => d.replaceAll("-", ".");

/** 입금 한 줄 — "12.09 (수)까지 1,320,000원 입금"(부가세 포함). 계약서를 보낸 뒤에만. */
const payLine = (p: AdvertiserContract["payment"]) =>
  p.dueDate ? `${mdw(p.dueDate)}까지 ${wonText(withVat(p.amount ?? 0))} 입금` : wonText(withVat(p.amount ?? 0));

/** 지금 상황 한 줄 — admix가 계약서를 보냈는지 · 광고주 계약서 상태로. */
function statusOf(k: AdvertiserContract): { title: string; sub: string; done: boolean } {
  const b = k.brand!;
  const p = k.payment;
  if (b.status === "confirmed")
    return {
      title: p.paidAt ? "입금 확인 완료" : p.noticedAt ? "계약을 마쳤습니다. 입금해 주시기 바랍니다" : "admix 계약서 확인 완료",
      sub: p.paidAt
        ? `${kstStamp(p.paidAt)} 입금 확인 · 준비 시작`
        : p.noticedAt
          ? `${payLine(p)} · ${accountText(p.account)}`
          : `${kstStamp(b.confirmedAt!)} 확인`,
      done: true,
    };
  // 보내기 전 — 금액 · 입금 기한을 admix가 정하는 중이라 서명 · 올리기는 아직.
  if (!p.noticedAt)
    return { title: "admix 계약서 준비 중", sub: "금액과 입금 기한을 적어 보내 드립니다", done: false };
  if (b.status === "submitted")
    return b.receivedVia === "direct"
      ? { title: "원본이 도착하면 admix가 확인합니다", sub: `원본 직접 전달 선택 · 확인되면 ${payLine(p)}`, done: false }
      : { title: "admix 스캔본 확인 중", sub: `${kstStamp(b.submittedAt!)} 제출 · 확인되면 ${payLine(p)}`, done: false };
  return { title: "서명한 계약서를 보내 주시기 바랍니다", sub: `${payLine(p)} · 내려받아 서명 · 날인한 뒤 스캔본을 올리거나 원본을 전해 주시기 바랍니다`, done: false };
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-[12px] border-t border-gray-200 py-[10px] text-[14px] first:border-t-0 sm:grid-cols-[120px_minmax(0,1fr)]">
      <dt className="font-medium text-gray-500">{k}</dt>
      <dd className="break-keep text-gray-900">{children}</dd>
    </div>
  );
}

/** 계약서 종이 — 화면 그대로 PDF로 내려받는다(흰 종이 · 짙은 글자, 다크 모드에서도). */
function ContractPaper({
  c,
  contract,
  company,
  paperRef,
}: {
  c: AdvCollab;
  contract: AdvertiserContract;
  company: string;
  paperRef: React.RefObject<HTMLElement | null>;
}) {
  const st = statsOf(c);
  const p = contract.payment;
  // 계약 금액 = admix가 정해 보낸 합계(확정 매장 + 제작비).
  const make = p.productionCosts.reduce((a, x) => a + x.amount, 0);
  return (
    <article
      ref={paperRef}
      aria-label="광고주 계약서"
      className="light flex flex-col gap-[18px] rounded-[18px] bg-white px-[20px] py-[24px] text-gray-900 ring-1 ring-gray-200 sm:px-[36px] sm:py-[36px]"
    >
      <header className="flex flex-col items-center gap-[4px] text-center">
        <p className="text-[12px] font-semibold tracking-[0.08em] text-gray-500">admix 콜라보</p>
        <h2 className="text-[20px] font-bold sm:text-[22px]">콜라보 광고 계약서</h2>
        <p className="text-[13px] text-gray-500">광고주용</p>
      </header>
      <dl className="flex flex-col">
        <Row k="광고주">{company || c.brand}</Row>
        <Row k="브랜드">{c.brand}</Row>
        <Row k="캠페인">{c.title || "제목 없는 의뢰"}</Row>
        <Row k="진행 기간">
          {dot(c.startDate)} ~ {dot(c.endDate)}
        </Row>
        <Row k="확정 매장">{st.confirmed}곳</Row>
        <Row k="계약 금액">
          {p.amount != null ? `${wonText(withVat(p.amount))} (부가세 포함)` : "admix와 협의"}
          {p.amount != null && (
            <span className="block text-[13px] text-gray-500">
              매장 {wonText(p.storesAmount ?? p.amount)}
              {make > 0 && ` + admix 제작 ${wonText(make)}`} + 부가세 {wonText(vatOf(p.amount))}
            </span>
          )}
        </Row>
        {p.dueDate && <Row k="입금 기한">{dot(p.dueDate)}까지</Row>}
        {p.noticedAt && p.account && <Row k="입금 계좌">{accountText(p.account)}</Row>}
      </dl>
      <p className="rounded-[12px] border border-dashed border-gray-300 px-[16px] py-[28px] text-center text-[13px] break-keep text-gray-500">
        {CONTRACT_DRAFT_NOTE}
      </p>
      <div className="grid grid-cols-2 gap-[12px] pt-[8px] text-[13px]">
        {[
          ["광고주", company || c.brand],
          // 기본협약(agreement.json)과 같은 상호.
          ["admix", "주식회사 애드믹스"],
        ].map(([role, name]) => (
          <div key={role} className="flex flex-col gap-[6px] border-t border-gray-300 pt-[10px]">
            <span className="font-semibold text-gray-500">{role}</span>
            <span className="flex items-end justify-between gap-[8px] text-gray-900">
              {name}
              <span className="shrink-0 text-gray-400">(서명 또는 인)</span>
            </span>
          </div>
        ))}
      </div>
    </article>
  );
}

function Body({ c, contract }: { c: AdvCollab; contract: AdvertiserContract }) {
  const router = useRouter();
  const { data: me } = useMe();
  const actions = useMyContractActions(c.requestId);
  const paperRef = useRef<HTMLElement | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const b = contract.brand!;
  const status = statusOf(contract);
  const locked = b.status === "confirmed";
  // admix가 계약서를 보내기 전엔 계약서 종이 · 보내기 칸을 숨긴다(금액 · 입금 기한이 아직 없고 올리면 서버가 막는다).
  // 보내기 전에 이미 확인까지 끝난 계약서만 그대로 보인다.
  const sent = !!contract.payment.noticedAt || b.status === "confirmed";
  const busy = actions.upload.isPending || actions.direct.isPending;

  const downloadPdf = async () => {
    if (!paperRef.current) return;
    setPdfBusy(true);
    try {
      await downloadElementPdf(paperRef.current, `${c.brand}_${c.title || "콜라보"}_광고주계약서.pdf`);
    } catch {
      say("내려받지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    } finally {
      setPdfBusy(false);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > CONTRACT_FILE_MAX) {
      say("20MB 이하 파일만 올릴 수 있습니다.");
      return;
    }
    try {
      await actions.upload.mutateAsync(file);
      say("스캔본을 올렸습니다. admix가 확인하면 알려 드립니다.");
    } catch (err) {
      say(extractApiError(err) || "올리지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    }
  };

  const sendDirect = async () => {
    try {
      await actions.direct.mutateAsync();
      say("원본 직접 전달로 바꿨습니다. 원본이 도착하면 admix가 확인합니다.");
    } catch (err) {
      say(extractApiError(err) || "바꾸지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    }
  };

  const openFile = async () => {
    try {
      saveBlob(await contractApi.mineFile(c.requestId!), b.fileName || "계약서");
    } catch (err) {
      say(extractApiError(err) || "파일 받기 실패");
    }
  };

  return (
    <div className="flex flex-col gap-[16px] pb-[24px]">
      <input ref={fileInput} type="file" accept={CONTRACT_FILE_ACCEPT} hidden onChange={(e) => void onFile(e)} />
      <div className="flex items-center">
        <Button
          size="sm"
          variant="ghost"
          onPress={() => router.push(advCollabHref(c.id))}
          className="-ml-[8px] font-semibold text-gray-500"
        >
          <ArrowLeft className="size-[16px]" />
          콜라보 상세
        </Button>
      </div>

      <header className="flex items-center gap-[14px] sm:gap-[18px]">
        <BrandAvatar
          src={c.brandImage}
          name={c.brand}
          className="size-[52px] rounded-[16px] border border-gray-200 bg-surface text-[28px] sm:size-[64px] sm:rounded-[20px] sm:text-[34px]"
        />
        <div className="flex min-w-0 flex-col gap-[4px]">
          <p className="truncate text-[14px] font-semibold text-gray-700">{c.title || "제목 없는 의뢰"}</p>
          <h1 className="text-[20px] leading-[1.3] font-bold text-gray-900 sm:text-[26px]">광고주 계약서</h1>
        </div>
      </header>

      {/* 지금 상황 — 흰 카드 하나(색은 아이콘만). */}
      <PanelCard className="flex-row items-center gap-[12px] p-[16px] sm:gap-[14px] sm:p-[20px]">
        <span
          aria-hidden
          className={cn(
            "flex size-[40px] shrink-0 items-center justify-center rounded-full sm:size-[44px]",
            status.done ? "bg-primary-50 text-primary-500" : "bg-gray-100 text-gray-700",
          )}
        >
          {status.done ? <CheckCircle2 className="size-[20px]" /> : <Handshake className="size-[20px]" />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <h2 className="text-[17px] font-bold break-keep text-gray-900 sm:text-[18px]">{status.title}</h2>
          <p className="text-[13px] break-keep text-gray-500">{status.sub}</p>
        </div>
      </PanelCard>

      {sent && (
        <>
        <section className="flex flex-col gap-[14px]">
          <SectionHead
            icon="/icons/file-text.svg"
            title="계약서"
            more={
              <Button size="sm" variant="tertiary" onPress={() => void downloadPdf()} isDisabled={pdfBusy} className="font-semibold">
                <Download className="size-[14px]" />
                PDF 내려받기
              </Button>
            }
          />
          <ContractPaper c={c} contract={contract} company={me?.company_name ?? ""} paperRef={paperRef} />
        </section>

        <section className="flex flex-col gap-[14px]">
          <SectionHead
            icon="/icons/square-pen.svg"
            title="서명한 계약서 보내기"
            description="내려받은 계약서에 서명 · 날인한 뒤 둘 중 하나로 보내 주시기 바랍니다."
          />
          <div className="grid gap-[12px] sm:grid-cols-2">
            <PanelCard
              className={cn(
                "gap-[10px] p-[16px] sm:p-[20px]",
                b.receivedVia === "upload" && "ring-2 ring-primary-200",
              )}
            >
              <h3 className="flex items-center gap-[6px] text-[15px] font-bold text-gray-900">
                <FileUp className="size-[16px] text-gray-500" />
                스캔본 올리기
              </h3>
              <p className="text-[13px] leading-[1.6] break-keep text-gray-500">PDF나 사진으로 올려 주시기 바랍니다. 20MB까지 됩니다.</p>
              {b.hasFile && (
                <Button
                  variant="ghost"
                  onPress={() => void openFile()}
                  className="flex h-auto w-fit max-w-full transform-none items-center justify-start gap-[6px] bg-transparent px-0 text-left text-[13px] leading-[inherit] font-semibold text-gray-800 underline-offset-[3px] hover:underline [&_svg]:m-0"
                >
                  <Paperclip className="size-[14px] shrink-0 text-gray-500" />
                  <span className="truncate">{b.fileName}</span>
                </Button>
              )}
              {!locked && (
                <Button
                  variant={b.hasFile ? "secondary" : "primary"}
                  onPress={() => fileInput.current?.click()}
                  isDisabled={busy}
                  className="mt-auto h-[44px] self-start rounded-[19px] px-[18px] font-bold"
                >
                  {b.hasFile ? "다시 올리기" : "스캔본 올리기"}
                </Button>
              )}
            </PanelCard>
            <PanelCard
              className={cn(
                "gap-[10px] p-[16px] sm:p-[20px]",
                b.receivedVia === "direct" && "ring-2 ring-primary-200",
              )}
            >
              <h3 className="flex items-center gap-[6px] text-[15px] font-bold text-gray-900">
                <Handshake className="size-[16px] text-gray-500" />
                원본 직접 전달
              </h3>
              <p className="text-[13px] leading-[1.6] break-keep text-gray-500">
                admix 담당자에게 원본을 전해 주시기 바랍니다. 원본이 도착하면 확인 완료로 바뀝니다.
              </p>
              {!locked &&
                (b.receivedVia === "direct" ? (
                  <p className="mt-auto text-[13px] font-semibold text-gray-800">원본 직접 전달 선택</p>
                ) : (
                  <Button
                    variant="secondary"
                    onPress={() => void sendDirect()}
                    isDisabled={busy}
                    className="mt-auto h-[44px] self-start rounded-[19px] px-[18px] font-bold"
                  >
                    원본 직접 전달하기
                  </Button>
                ))}
            </PanelCard>
          </div>
          {locked && <p className="text-[13px] text-gray-500">admix가 확인한 계약서는 바꿀 수 없습니다. 고칠 게 있으면 담당자에게 알려 주시기 바랍니다.</p>}
        </section>
        </>
      )}

      <section className="flex flex-col gap-[14px]">
        <SectionHead icon="/icons/open-folder.svg" title="매장 계약서" />
        <PanelCard className="gap-[6px] p-[16px] sm:p-[20px]">
          <p className="text-[15px] font-bold text-gray-900">
            전자 서명 {contract.storeCount.signed}/{contract.storeCount.total}곳
          </p>
          <p className="text-[13px] leading-[1.6] break-keep text-gray-500">
            매장 계약서는 admix가 확정 매장마다 서명 링크를 보냅니다. 매장이 서명하면 여기 숫자가 바뀝니다.
          </p>
        </PanelCard>
      </section>
    </div>
  );
}

function NotYet({ c }: { c: AdvCollab }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
      <p className="text-[15px] font-semibold text-gray-900">진행을 확정하면 계약서를 쓸 수 있습니다.</p>
      <Link href={advCollabHref(c.id)} className="text-[14px] font-semibold">
        콜라보 상세로
      </Link>
    </div>
  );
}

export function AdvContract({ id }: { id: string }) {
  const state = useAdvState();
  const c = state.collabs.find((x) => x.id === id);
  const synced = useAdvServerSync();
  const contract = useMyContract(c?.requestId);
  if ((!c && !synced) || (c?.requestId && contract.isPending)) return <LoadingState />;
  if (!c) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold text-gray-900">찾는 콜라보 없음</p>
        <Link href="/partners/collabs" className="text-[14px] font-semibold">
          내 콜라보로
        </Link>
      </div>
    );
  }
  if (!contract.data?.brand) return <NotYet c={c} />;
  return <Body c={c} contract={contract.data} />;
}

/** 상세 화면에서 쓰는 계약서 상태 한 줄(진행 확정 · 계산서 카드). */
export function contractRowText(k: AdvertiserContract | undefined) {
  if (!k?.brand) return null;
  return `광고주 ${brandContractLabel(k.brand)} · 매장 전자 서명 ${k.storeCount.signed}/${k.storeCount.total}곳`;
}
