"use client";

import { Button, Label, ListBox, Select, toast } from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useState } from "react";

import { MaskIcon } from "@/components/common/MaskIcon";
import { SpinningSymbol } from "@/components/common/SpinningSymbol";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { TOAST_TIMEOUT } from "@/hooks/useSonner";
import { cn } from "@/lib/utils";

import {
  type AgreementPdf,
  buildAgreementPdf,
  PAGE_H,
  PAGE_W,
  type PdfPage,
} from "./agreementPdf";
import {
  type AgreementParty,
  partyKey,
  type SignatureRecord,
} from "./agreementShared";

/*
 * 4단계 계약서 PDF 미리보기 · 내려받기(2026-11-10 사용자: "PDF로 계약서를 미리보기로 보여줘").
 * 기본협약 미리보기 화면처럼 한 쪽씩 보고(이전 · 쪽 고르기 · 다음), 새 창으로 열거나 내려받는다.
 * 쪽은 PDF 를 만들 때 잰 자리 그대로 SVG 로 그린다(agreementPdf) — 받는 파일과 같은 모양.
 * 종이는 다크 모드에서도 흰 종이(인쇄물과 같게).
 */

/** 서명이 바뀌면 다시 만든다. 방금 그린 서명(data URL)은 길어서 끝부분 · 길이로 구분한다. */
const signatureKey = (s: SignatureRecord | null) =>
  s
    ? [
        s.src.length > 200 ? `${s.src.length}:${s.src.slice(-64)}` : s.src,
        s.name,
        s.role,
        s.signedAt,
        s.docNo ?? null,
        s.requestedAt ?? null,
        s.startedAt ?? null,
      ]
    : null;

/** party — 가입 때 적은 매장 정보(089). 계약서 서명란 · 별지의 매장 측 빈칸을 채운다. 바뀌면 다시 만든다. */
const pdfQuery = (
  signature: SignatureRecord | null,
  party: AgreementParty | null = null,
) => ({
  queryKey: [
    "partners",
    "agreement-pdf",
    signatureKey(signature),
    partyKey(party),
  ],
  queryFn: () => buildAgreementPdf(signature, party),
  staleTime: Infinity,
  gcTime: 10 * 60_000,
  retry: 1,
});

/** 받은 PDF 를 주소(blob)로 — 쓰고 나서 잠시 뒤 놓아준다(새 창이 다 읽을 시간). */
function withBlobUrl(pdf: AgreementPdf, run: (url: string) => void) {
  const url = URL.createObjectURL(
    new Blob([pdf.bytes as Uint8Array<ArrayBuffer>], {
      type: "application/pdf",
    }),
  );
  run(url);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function savePdf(pdf: AgreementPdf, fileName = pdf.fileName) {
  withBlobUrl(pdf, (url) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}

/**
 * "PDF 다운로드" — 아직 안 만들었으면(모바일) 만들어서 받는다.
 * fileName — 받는 파일 이름을 바꿀 때(어드민: 회원마다 구분되게 고유번호를 붙인다). 없으면 기본 이름.
 */
export function useDownloadAgreementPdf(
  signature: SignatureRecord | null,
  fileName?: string,
  party: AgreementParty | null = null,
) {
  const qc = useQueryClient();
  const [pending, setPending] = useState(false);
  const download = async () => {
    setPending(true);
    try {
      savePdf(await qc.fetchQuery(pdfQuery(signature, party)), fileName);
    } catch {
      toast.danger("PDF를 만들지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.", {
        timeout: TOAST_TIMEOUT,
      });
    } finally {
      setPending(false);
    }
  };
  return { download, pending };
}

const FONT_FAMILY =
  '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", sans-serif';

/** 한 쪽 — PDF 와 같은 좌표(pt)로 그린다. 글줄은 잰 너비에 맞춘다(textLength) — 화면 글꼴과 조금 달라도 줄 끝이 같다. */
function PdfPageSvg({ page, label }: { page: PdfPage; label: string }) {
  return (
    <svg
      viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
      className="block h-auto w-full"
      aria-label={label}
      style={{ fontFamily: FONT_FAMILY }}
    >
      <rect width={PAGE_W} height={PAGE_H} fill="#ffffff" />
      {page.elements.map((el, i) => {
        if (el.kind === "rect")
          return (
            <rect
              key={i}
              x={el.x}
              y={el.y}
              width={el.w}
              height={el.h}
              fill={el.fill ?? "none"}
              stroke={el.stroke}
              strokeWidth={el.stroke ? 0.5 : 0}
            />
          );
        if (el.kind === "line")
          return (
            <line
              key={i}
              x1={el.x1}
              y1={el.y1}
              x2={el.x2}
              y2={el.y2}
              stroke={el.color}
              strokeWidth={el.width}
            />
          );
        if (el.kind === "path")
          return (
            <path
              key={i}
              d={el.d}
              transform={`translate(${el.x} ${el.y}) scale(${el.scale})`}
              fill={el.stroke ? "none" : el.color}
              stroke={el.stroke ? el.color : undefined}
              strokeWidth={el.stroke}
              strokeLinecap="round"
            />
          );
        if (el.kind === "image")
          return (
            <image
              key={i}
              href={el.src}
              x={el.x}
              y={el.y}
              width={el.w}
              height={el.h}
              preserveAspectRatio="none"
            />
          );
        return (
          <text
            key={i}
            x={el.x}
            y={el.y}
            fontSize={el.size}
            fontWeight={el.bold ? 700 : 400}
            fill={el.color}
            textLength={Array.from(el.text).length > 1 ? el.width : undefined}
            lengthAdjust="spacing"
            xmlSpace="preserve"
            style={{ whiteSpace: "pre" }}
          >
            {el.text}
          </text>
        );
      })}
    </svg>
  );
}

/**
 * PC — 위 도구줄(이전 · 쪽 고르기 · 다음 · 새 창) + 회색 책상 위 한 쪽.
 * 어드민 회원 상세의 계약서 창에서도 쓴다(2026-11-11) — 창 안에서 쪽을 스크롤해도 도구줄이 위에 남게(stickyToolbar),
 * 휴대폰 폭에서는 쪽 고르기가 줄어들고 "새 창에서 보기"는 아이콘만(제휴사 화면은 PC 에서만 그린다).
 */
export function AgreementPdfViewer({
  signature,
  party = null,
  className,
  stickyToolbar = false,
  downloadable = false,
}: {
  signature: SignatureRecord | null;
  /** 가입 때 적은 매장 정보(089) — 계약서 매장 측 빈칸을 채운다. */
  party?: AgreementParty | null;
  className?: string;
  /** 스크롤하는 창 안에서 도구줄을 위에 붙여 둔다(바깥을 overflow-clip 으로 — hidden 이면 sticky 가 안 먹는다). */
  stickyToolbar?: boolean;
  /** "새 창에서 보기" 왼쪽에 "PDF 다운로드"(제휴사 협약서 화면, 11-19 사용자) — 미리보기로 만든 PDF 를 그대로 받는다. */
  downloadable?: boolean;
}) {
  const { data: pdf, isError, refetch } = useQuery(pdfQuery(signature, party));
  const [index, setIndex] = useState(0);
  const total = pdf?.pages.length ?? 0;
  const current = Math.min(index, Math.max(total - 1, 0));
  const page = pdf?.pages[current];
  const go = (to: number) => setIndex(Math.max(0, Math.min(total - 1, to)));

  return (
    <div
      className={cn(
        "rounded-[20px] bg-surface shadow-[0_6px_18px_rgba(42,20,89,0.08)]",
        stickyToolbar ? "overflow-clip" : "overflow-hidden",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center gap-[8px] border-b border-gray-100 px-[14px] py-[10px]",
          stickyToolbar && "sticky top-0 z-10 bg-surface",
        )}
      >
        <Button
          isIconOnly
          size="sm"
          variant="tertiary"
          aria-label="이전 쪽"
          isDisabled={!pdf || current === 0}
          onPress={() => go(current - 1)}
        >
          <ChevronLeftIcon className="size-[16px]" />
        </Button>
        <Select
          aria-label="쪽 고르기"
          className="w-[280px] min-w-0 max-sm:w-auto max-sm:flex-1"
          isDisabled={!pdf}
          placeholder="PDF 생성 중"
          selectedKey={pdf ? String(current) : null}
          onSelectionChange={(key) => key != null && go(Number(key))}
        >
          <Label className="sr-only">쪽 고르기</Label>
          <Select.Trigger>
            <Select.Value className="truncate" />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {(pdf?.pages ?? []).map((p, i) => (
                <ListBox.Item
                  key={i}
                  id={String(i)}
                  textValue={`${i + 1}. ${p.title}`}
                >
                  {i + 1}. {p.title}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <Button
          isIconOnly
          size="sm"
          variant="tertiary"
          aria-label="다음 쪽"
          isDisabled={!pdf || current >= total - 1}
          onPress={() => go(current + 1)}
        >
          <ChevronRightIcon className="size-[16px]" />
        </Button>
        {pdf && (
          <span className="text-[13px] text-gray-500 max-sm:hidden">
            {current + 1} / {total}
          </span>
        )}
        {downloadable && (
          <Button
            size="sm"
            variant="tertiary"
            isDisabled={!pdf}
            onPress={() => pdf && savePdf(pdf)}
            className="ml-auto shrink-0 gap-[6px] text-[13px] font-semibold"
          >
            <MaskIcon src="/icons/download.svg" className="size-[13px]" />
            PDF 다운로드
          </Button>
        )}
        <Button
          size="sm"
          variant="tertiary"
          aria-label="새 창에서 보기"
          isDisabled={!pdf}
          onPress={() =>
            pdf && withBlobUrl(pdf, (url) => window.open(url, "_blank"))
          }
          className={cn(
            "shrink-0 text-[13px] font-semibold",
            !downloadable && "ml-auto",
          )}
        >
          <ExternalLink className="size-[14px]" />
          <span className="max-sm:hidden">새 창에서 보기</span>
        </Button>
      </div>

      {/* 책상 — 키보드 ← → 로도 넘긴다. */}
      <div
        tabIndex={pdf ? 0 : -1}
        aria-label="협약서 PDF 미리보기"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(current - 1);
          if (e.key === "ArrowRight") go(current + 1);
        }}
        className="bg-gray-100 p-[24px] outline-none max-sm:p-[12px] focus-visible:ring-2 focus-visible:ring-primary-300 dark:bg-gray-50"
      >
        {/* 종이 가장자리 — 옅은 회색 책상과 구분되게 가는 테두리 + 가까운 그림자(11-18 사용자: "경계선이 잘 안 보여"). */}
        <div className="mx-auto w-full max-w-[720px] overflow-hidden rounded-[4px] bg-white shadow-[0_1px_3px_rgba(20,20,40,0.16),0_10px_28px_rgba(20,20,40,0.14)] ring-1 ring-gray-300 dark:ring-0">
          {page ? (
            <PdfPageSvg
              page={page}
              label={`${current + 1}쪽 · ${page.title}`}
            />
          ) : (
            <div
              className="flex flex-col items-center justify-center gap-[12px] text-[13px] text-gray-500"
              style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}
            >
              {isError ? (
                <>
                  <span>PDF를 만들지 못했습니다.</span>
                  <Button
                    size="sm"
                    variant="tertiary"
                    onPress={() => refetch()}
                  >
                    다시 시도
                  </Button>
                </>
              ) : (
                <>
                  <SpinningSymbol className="size-[40px]" />
                  <span>PDF 생성 중</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
