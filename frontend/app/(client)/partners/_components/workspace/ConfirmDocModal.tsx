"use client";

import { Button, Modal, Spinner } from "@heroui/react";
import Image from "next/image";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";

import { MaskIcon } from "@/components/common/MaskIcon";
import { useSelectedPartnerStore } from "@/hooks/partners";
import { useSonner } from "@/hooks/useSonner";
import { downloadElementPdf } from "@/lib/elementPdf";
import {
  chipOf,
  CONFIRM_SENTENCE,
  installSpanOf,
  kstFullStamp,
  periodDays,
  type PreviewCollab,
} from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import { confirmTasksOf, DaySpan, kstDate } from "./collabFlow";
import { StatusChip } from "./workspaceUi";
import { FileText } from "lucide-react";
import { ModalKind } from "@/components/common/ModalKind";

/**
 * 콜라보 확정서 — 콜라보 상세 "지금 상황" 카드의 확정서 줄 · 참여 이력의 콜라보 줄에서 연다(HeroUI Modal).
 * 매장 이름은 고른 매장(useSelectedPartnerStore). 어드민은 ConfirmDocDialog 에 매장 이름을 직접 넘긴다.
 */
export function ConfirmDocModal(props: {
  c: PreviewCollab;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { store } = useSelectedPartnerStore();
  return <ConfirmDocDialog {...props} storeName={store?.name ?? null} />;
}

/**
 * 확정서 창 — 제휴사 · 어드민(참여 매장 창 "확정서 보기", 11-30 사용자 "어드민에서도 볼 수 있게") 공용.
 * 11-30 사용자 "그래도 확정서인데 문서처럼 보여야" — 창 안에 흰 종이 한 장(다크 모드에서도 흰 종이, .light).
 * 위 "PDF 다운로드"(같은 날 "PDF로 다운로드할 수 있게") — 화면 밖에 A4 비율로 넓힌 같은 종이를 잠깐 그려 그대로 뜬다
 * (lib/elementPdf, 어드민 의뢰서 PDF 와 같은 방식). 창 속 종이는 좁아서 그대로 뜨면 PDF 글자가 너무 커진다.
 */
export function ConfirmDocDialog({
  c,
  storeName,
  isOpen,
  onOpenChange,
}: {
  c: PreviewCollab;
  storeName: string | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { error } = useSonner();
  const printRef = useRef<HTMLElement>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      // 화면 밖 종이가 그려질 때까지 몇 프레임 기다린다.
      for (let i = 0; i < 30 && !printRef.current; i++)
        await new Promise((r) => requestAnimationFrame(r));
      if (!printRef.current) throw new Error("no paper");
      await downloadElementPdf(
        printRef.current,
        `${c.confirmNo ?? "콜라보"} 콜라보 확정서.pdf`,
      );
    } catch {
      error("PDF를 만들지 못했습니다.");
    } finally {
      setPdfBusy(false);
    }
  };
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" size="lg" scroll="inside">
        <Modal.Dialog aria-label="콜라보 확정서">
          <ModalKind icon={FileText}>확정서</ModalKind>
          <Modal.CloseTrigger />
          <Modal.Header className="flex-row items-center pr-[44px]">
            {/* 높이 32 → 곡률 13. 만드는 동안엔 아이콘 자리에 작은 Spinner(어드민 의뢰서와 같게). */}
            <Button
              size="sm"
              variant="tertiary"
              onPress={() => void downloadPdf()}
              isPending={pdfBusy}
              className="h-[32px] rounded-[13px] px-[12px] text-[13px] font-semibold"
            >
              {pdfBusy ? (
                <Spinner size="sm" color="current" />
              ) : (
                <MaskIcon src="/icons/download.svg" className="size-[15px]" />
              )}
              PDF 다운로드
            </Button>
          </Modal.Header>
          <Modal.Body className="break-keep">
            <div className="@container">
              <ConfirmPaper
                c={c}
                storeName={storeName}
                title={
                  <Modal.Heading className={TITLE_CLASS}>
                    콜라보 확정서
                  </Modal.Heading>
                }
                className="rounded-[6px] border border-gray-200 shadow-[0_2px_10px_rgba(0,0,0,0.04)]"
              />
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button
              variant="tertiary"
              onPress={() => onOpenChange(false)}
              className="h-[44px] w-full rounded-[19px] text-[15px] font-semibold"
            >
              닫기
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
      {/* PDF 용 종이 — 누른 동안만, 화면 밖(body)에 A4 비율 폭으로. 테두리 · 그림자 없이. */}
      {pdfBusy &&
        createPortal(
          <div
            aria-hidden
            className="@container pointer-events-none fixed top-0 left-[-10000px] w-[800px]"
          >
            <ConfirmPaper
              ref={printRef}
              c={c}
              storeName={storeName}
              title={<h2 className={TITLE_CLASS}>콜라보 확정서</h2>}
              className="px-[56px] pt-[48px] pb-[48px] @sm:px-[56px] @sm:pt-[48px] @sm:pb-[48px]"
            />
          </div>,
          document.body,
        )}
    </Modal.Backdrop>
  );
}

const TITLE_CLASS =
  "mt-[26px] pl-[0.3em] text-center text-[22px] font-bold tracking-[0.3em] text-gray-900 @sm:text-[24px]";

/**
 * 확정서 종이 — 글자 로고 · 문서 번호 → 가운데 띄어 쓴 제목 → 표(콜라보 정보 · 일정 · 해야 할 일) →
 * 확정 문장 → 날짜 · 매장 · 확인자. 확정 창의 점 · 칩 일정(ConfirmPlan)은 쓰지 않는다.
 * 넓고 좁음은 화면 폭이 아니라 종이 폭(@container)으로 — PDF 용 넓은 종이는 휴대폰에서도 넓은 모양.
 */
function ConfirmPaper({
  c,
  storeName,
  title,
  className,
  ref,
}: {
  c: PreviewCollab;
  storeName: string | null;
  title: ReactNode;
  className?: string;
  ref?: Ref<HTMLElement>;
}) {
  const inst = installSpanOf(c);
  const tasks = confirmTasksOf(c);
  const schedule = [
    { label: "설치", a: inst.start, b: inst.end },
    { label: "진행", a: c.startDate, b: c.endDate },
    { label: "철수", a: c.removalDate, b: c.removalDate },
  ];
  const facts: [string, ReactNode][] = [
    ["브랜드", c.brand],
    ["콜라보", c.title],
    ["매장", storeName ?? "-"],
    ["확정 일시", c.confirmedAt ? kstFullStamp(c.confirmedAt) : "-"],
  ];
  return (
    <article
      ref={ref}
      // light — 다크 모드에서도 흰 종이 · 라이트 글자색(PDF 도 같은 종이를 뜬다).
      className={cn(
        "light bg-white px-[18px] pt-[22px] pb-[26px] text-gray-900 @sm:px-[32px] @sm:pt-[28px] @sm:pb-[32px]",
        className,
      )}
    >
      {/* 머리 — 글자 로고(왼쪽) · 문서 번호(오른쪽). */}
      <div className="flex items-center justify-between gap-[12px]">
        <Image
          src="/service/admix-text-logo.svg"
          alt="admix"
          width={42}
          height={12}
          loading="eager"
          className="h-[13px] w-auto"
        />
        <span className="text-[12px] text-gray-500">
          문서 번호 <b className="font-semibold text-gray-800">{c.confirmNo}</b>
        </span>
      </div>

      {/* 제목 — 가운데, 글자 사이를 띄워 문서 제목처럼. 끝 글자 뒤 간격만큼 왼쪽도 띄워 가운데를 맞춘다. */}
      {title}
      {c.standing === "cancelled" && (
        <div className="mt-[8px] flex justify-center">
          {/* 콜라보 취소(광고주 · admix) · 이 매장만 참여 취소 — 상세 위 칩과 같은 글자. */}
          <StatusChip tone={chipOf(c).tone}>{chipOf(c).label}</StatusChip>
        </div>
      )}

      {/* 콜라보 정보 — 굵은 윗선 + 이름 | 값 표. */}
      <table className={cn(TABLE, "mt-[24px]")}>
        <tbody>
          {facts.map(([k, v]) => (
            <tr key={k}>
              <th scope="row" className={cn(TH, "w-[76px] @sm:w-[92px]")}>
                {k}
              </th>
              <td className={cn(TD, "font-semibold")}>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <DocSection title="1. 일정">
        <table className={TABLE}>
          <thead>
            <tr>
              <th scope="col" className={cn(TH, "w-[56px] text-center")}>
                구분
              </th>
              <th scope="col" className={TH}>
                기간
              </th>
              <th scope="col" className={cn(TH, "w-[52px] text-center")}>
                일수
              </th>
            </tr>
          </thead>
          <tbody>
            {schedule.map((st) => (
              <tr key={st.label}>
                <td className={cn(TD, "text-center text-gray-600")}>
                  {st.label}
                </td>
                <td className={cn(TD, "font-semibold")}>
                  <DaySpan a={st.a} b={st.b} />
                </td>
                <td className={cn(TD, "text-center")}>
                  {periodDays(st.a, st.b)}일
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DocSection>

      {tasks.length > 0 && (
        <DocSection title="2. 해야 할 일">
          <table className={TABLE}>
            <thead>
              <tr>
                <th scope="col" className={cn(TH, "w-[40px] text-center")}>
                  번호
                </th>
                <th scope="col" className={cn(TH, "w-[96px] @sm:w-[110px]")}>
                  구분
                </th>
                <th scope="col" className={TH}>
                  내용
                </th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t, i) => (
                <tr key={i}>
                  <td className={cn(TD, "text-center text-gray-600")}>
                    {i + 1}
                  </td>
                  <td className={cn(TD, "text-gray-600")}>
                    {t.head ?? "할 일"}
                  </td>
                  <td className={cn(TD, "font-semibold")}>{t.body}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DocSection>
      )}

      {/* 맺음 — 확정 문장 · 날짜 · 매장 · 확인자(문서 끝 서명 자리처럼). */}
      <p className="mt-[28px] text-center text-[14px] leading-[1.7] font-semibold text-gray-900">
        위 내용으로 콜라보 진행을 확정합니다.
      </p>
      <p className="mt-[4px] text-center text-[12px] leading-[1.6] text-gray-500">
        {CONFIRM_SENTENCE}
      </p>
      <p className="mt-[20px] text-center text-[14px] font-semibold text-gray-900">
        {c.confirmedAt ? longDate(kstDate(c.confirmedAt)) : "-"}
      </p>
      <dl className="mt-[18px] ml-auto flex w-fit flex-col gap-[6px] text-[13px]">
        <div className="flex items-baseline gap-[14px]">
          <dt className="w-[40px] text-gray-500">매장</dt>
          <dd className="font-semibold text-gray-900">{storeName ?? "-"}</dd>
        </div>
        <div className="flex items-baseline gap-[14px]">
          <dt className="w-[40px] text-gray-500">확인자</dt>
          <dd className="font-semibold text-gray-900">
            {c.confirmer ?? "-"}
            <span className="ml-[6px] text-[12px] font-medium text-gray-400">
              (전자 확정)
            </span>
          </dd>
        </div>
      </dl>
    </article>
  );
}

const TABLE =
  "w-full border-collapse border-t-2 border-gray-800 text-[13px] break-keep";
/** 표 칸 — 이름 칸은 옅은 회색 바탕, 줄마다 아래 선. */
const TH =
  "border-b border-gray-200 bg-gray-50 px-[10px] py-[9px] text-left align-middle text-[12px] font-semibold text-gray-600";
const TD =
  "border-b border-gray-200 px-[10px] py-[9px] align-middle leading-[1.5] text-gray-900";

function DocSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-[26px]">
      <h3 className="mb-[8px] text-[14px] font-bold text-gray-900">{title}</h3>
      {children}
    </section>
  );
}

/** "2026-11-30" → "2026년 11월 30일". */
const longDate = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${y}년 ${m}월 ${day}일`;
};
