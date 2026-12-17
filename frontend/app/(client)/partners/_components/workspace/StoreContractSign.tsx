"use client";

import { Button, Input, Label, TextField, toast } from "@heroui/react";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode, type Ref } from "react";

import { openLoginModal } from "@/app/(client)/(main)/_components/useLoginModal";
import { MaskIcon } from "@/components/common/MaskIcon";
import { LoadingState } from "@/components/common/RouteStates";
import { SignaturePad } from "@/components/common/SignaturePad";
import { useHasUserToken, useMe } from "@/hooks/auth";
import { usePublicContract, useSignContract } from "@/hooks/collabContract";
import { TOAST_TIMEOUT } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import { CONTRACT_DRAFT_NOTE, type PublicStoreContract } from "@/lib/collabContract";
import { kstStamp } from "@/lib/partnersPreview";

/*
 * 매장 계약서 서명 링크(/partners/contract/<token>) — 2026-12-01 사용자: "매장은 전자 서명으로 계약서를 받으려고 해".
 * 같은 날 "로그인 필요하고, 본인 매장이 아닐 경우 못 보게 막아줘" — 로그인 전엔 로그인 안내, 다른 매장 회원 · 광고주는
 * 서버가 403으로 막아 "이 매장에 연결된 회원만" 안내를 띄운다.
 * 계약서(브랜드 · 캠페인 · 매장 · 기간, 조항은 준비 중 자리) → 서명자 이름 + 손 서명 → 서명 보내기. 서명한 뒤엔 바꿀 수 없다.
 */

const dot = (d: string | null) => (d ? d.replaceAll("-", ".") : "—");
/** 서명 일시 — 계약서라 연도까지(KST 2026.12.01 14:45). */
const signStamp = (iso: string) => `${new Date(Date.parse(iso) + 9 * 3_600_000).getUTCFullYear()}.${kstStamp(iso)}`;

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-[12px] border-t border-gray-200 py-[10px] text-[14px] first:border-t-0 sm:grid-cols-[110px_minmax(0,1fr)]">
      <dt className="font-medium text-gray-500">{k}</dt>
      <dd className="break-keep text-gray-900">{children}</dd>
    </div>
  );
}

/**
 * 매장 계약서 종이(흰 종이 · 짙은 글자, 다크 모드에서도) — 어드민 "계약서 보기"도 같은 모양을 쓰고, 그 종이를 PDF로 내려받는다(paperRef).
 * archive — 보관한 계약서(129)는 설치 · 철수일을 남기지 않아 그 줄을 뺀다.
 */
export function StoreContractPaper({
  k,
  paperRef,
  archive = false,
}: {
  k: PublicStoreContract;
  paperRef?: Ref<HTMLElement>;
  archive?: boolean;
}) {
  return (
    <article
      ref={paperRef}
      aria-label="매장 계약서"
      className="light flex flex-col gap-[18px] rounded-[18px] bg-white px-[20px] py-[24px] text-gray-900 ring-1 ring-gray-200 sm:px-[32px] sm:py-[32px]"
    >
      <header className="flex flex-col items-center gap-[4px] text-center">
        <p className="text-[12px] font-semibold tracking-[0.08em] text-gray-500">admix 콜라보</p>
        <h2 className="text-[20px] font-bold sm:text-[22px]">콜라보 매장 계약서</h2>
        <p className="text-[13px] text-gray-500">매장용</p>
      </header>
      <dl className="flex flex-col">
        <Row k="매장">{k.storeName}</Row>
        {k.storeAddress && <Row k="주소">{k.storeAddress}</Row>}
        <Row k="브랜드">{k.brandName}</Row>
        <Row k="캠페인">{k.collabTitle}</Row>
        {!archive && <Row k="설치">{dot(k.installDate)}</Row>}
        <Row k="진행 기간">
          {dot(k.startDate)} ~ {dot(k.endDate)}
        </Row>
        {!archive && <Row k="철수">{dot(k.removalDate)}</Row>}
      </dl>
      <p className="rounded-[12px] border border-dashed border-gray-300 px-[16px] py-[28px] text-center text-[13px] break-keep text-gray-500">
        {CONTRACT_DRAFT_NOTE}
      </p>
      {k.status === "signed" && k.signature && (
        <div className="flex flex-col gap-[6px] border-t border-gray-300 pt-[12px] text-[13px]">
          <span className="font-semibold text-gray-500">매장 서명</span>
          <span className="text-gray-900">
            {k.signerName} · {k.signedAt ? signStamp(k.signedAt) : ""}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element -- 서명 그림(data URL) */}
          <img src={k.signature} alt={`${k.signerName ?? "매장"} 서명`} className="h-[80px] w-auto max-w-full self-start object-contain" />
        </div>
      )}
    </article>
  );
}

function Message({ title, sub, action }: { title: string; sub: string; action?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col items-center justify-center gap-[8px] py-[48px] text-center">
      <p className="text-[20px] font-bold text-gray-900">{title}</p>
      <p className="text-[14px] leading-[22px] break-keep text-gray-500">{sub}</p>
      {action && <div className="mt-[8px]">{action}</div>}
    </div>
  );
}

function SignForm({ token }: { token: string }) {
  const sign = useSignContract(token);
  const [name, setName] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const ready = Boolean(name.trim() && signature);
  const submit = async () => {
    if (!signature) return;
    try {
      await sign.mutateAsync({ signer_name: name.trim(), signature });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.danger(extractApiError(err) || "서명을 보내지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.", { timeout: TOAST_TIMEOUT });
    }
  };
  return (
    <section aria-label="서명" className="flex flex-col gap-[14px] rounded-[20px] bg-surface p-[16px] ring-1 ring-gray-200 sm:p-[24px]">
      <div className="flex flex-col gap-[2px]">
        <h2 className="text-[17px] font-bold text-gray-900">서명</h2>
        <p className="text-[13px] break-keep text-gray-500">계약서를 확인했다면 이름을 적고 서명해 주시기 바랍니다. 서명한 뒤엔 바꿀 수 없습니다.</p>
      </div>
      <TextField value={name} onChange={setName} maxLength={50} autoComplete="name" fullWidth className="gap-[6px]">
        <Label className="text-[13px] font-semibold text-gray-700">서명자 이름</Label>
        <Input placeholder="이름 입력"className="h-[44px] rounded-[19px]" />
      </TextField>
      <SignaturePad onChange={setSignature} completeDisabled={!name.trim()} />
      <Button
        onPress={() => void submit()}
        isDisabled={!ready || sign.isPending}
        className="h-[48px] rounded-[21px] text-[15px] font-bold"
      >
        서명 보내기
      </Button>
    </section>
  );
}

export function StoreContractSign({ token }: { token: string }) {
  const router = useRouter();
  const hasToken = useHasUserToken(true);
  const { data: me, isError: meError } = useMe();
  const q = usePublicContract(token, me?.id);
  if (hasToken && !me && !meError) return <LoadingState />;
  if (!me)
    return (
      <Message
        title="로그인 필요"
        sub="매장 계약서는 그 매장에 연결된 제휴사 회원만 볼 수 있습니다."
        action={
          <Button onPress={openLoginModal} className="h-[40px] rounded-[17px] px-[16px] text-[14px] font-semibold">
            로그인
          </Button>
        }
      />
    );
  if (q.isPending) return <LoadingState />;
  if (q.isError || !q.data) {
    const status = (q.error as { response?: { status?: number } } | null)?.response?.status;
    return status === 403 ? (
      <Message title="이 매장에 연결된 회원만 확인 가능" sub="매장에 연결된 계정으로 로그인했는지 확인해 주시기 바랍니다." />
    ) : (
      <Message title="계약서를 찾을 수 없음" sub="링크를 다시 확인하거나 admix 담당자에게 문의해 주시기 바랍니다." />
    );
  }
  const k = q.data;
  const signed = k.status === "signed";
  // 받은 링크로 바로 열었으면(처음 연 주소 = 지금 주소) 브라우저 뒤로가기가 admix 밖으로 나가 대시보드로 보낸다.
  // CollabDetail 의 openedHere 와 같은 검사 — 어드민도 이 파일을 가져다 써서 CollabDetail 을 import 하지 않는다.
  const goBack = () => {
    const nav = performance.getEntriesByType("navigation")[0];
    if (!nav || nav.name === window.location.href) router.push("/partners/dashboard");
    else router.back();
  };
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-[16px] pb-[24px]">
      {signed && (
        <Button size="sm" variant="ghost" onPress={goBack} className="-ml-[8px] self-start font-semibold text-gray-500">
          <ArrowLeft className="size-[16px]" />
          뒤로가기
        </Button>
      )}
      {signed ? (
        <div className="flex flex-col gap-[2px] rounded-[20px] bg-surface p-[16px] ring-1 ring-gray-200 sm:p-[20px]">
          <h1 className="flex items-center gap-[6px] text-[17px] font-bold text-gray-900">
            <MaskIcon src="/icons/square-check.svg" className="size-[20px] shrink-0 text-emerald-500" />
            서명 완료
          </h1>
          {/* 아이콘(20) + 사이(6)만큼 들여 제목 글자와 맞춘다. */}
          <p className="pl-[26px] text-[13px] text-gray-500">admix가 계약서를 받았습니다.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-[2px]">
          <p className="text-[14px] font-semibold text-gray-700">{k.storeName}</p>
          <h1 className="text-[20px] leading-[1.35] font-bold break-keep text-gray-900 sm:text-[24px]">매장 계약서 서명 요청</h1>
        </div>
      )}
      <StoreContractPaper k={k} />
      {!signed &&
        (k.closed ? (
          <p className="rounded-[20px] bg-gray-100 px-[18px] py-[16px] text-[14px] break-keep text-gray-700">
            콜라보가 취소되었거나 참여가 끝나 서명할 수 없습니다. admix 담당자에게 문의해 주시기 바랍니다.
          </p>
        ) : (
          <SignForm token={token} />
        ))}
    </div>
  );
}
