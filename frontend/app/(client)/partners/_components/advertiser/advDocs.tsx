"use client";

import { Button, Modal } from "@heroui/react";
import { Camera, Printer } from "lucide-react";
import { useRef, type CSSProperties, type ReactNode } from "react";

import {
  accountText,
  PREVIEW_TODAY,
  REPORT_LABEL,
  installDateFor,
  installOrder,
  kstDate,
  mdw,
  mdwRange,
  scheduleOf,
  storeAmountOf,
  storeFeeOf,
  storeOf,
  vatOf,
  withVat,
  wonText,
  type AdvCollab,
  type ReportKind,
  type StoreReport,
} from "@/lib/advertiserPreview";
import { closedLine } from "@/lib/closedDays";
import { COLLAB_GRADE_LABEL, type AdvReportNote } from "@/lib/partners";
import { addDays, kstStamp, periodDays } from "@/lib/partnersPreview";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { printHtml } from "./advUi";
import { MaskIcon } from "@/components/common/MaskIcon";
import { ModalKind } from "@/components/common/ModalKind";

/*
 * 광고주 문서 — 계산서 · 보고서(게첨 · 중간 1~3 · 결과). 창 안에서 보고, 인쇄 창으로 PDF 저장.
 * 보고서에는 매장 매출 · 영수증 수를 넣지 않고 소진율(초기 입고 대비)로만 보여 준다(프로토타입 원칙).
 * 화면은 Tailwind, 인쇄 창은 같은 요소의 짧은 이름표(info · sum · foot …)를 advUi PRINT_CSS 가 꾸민다.
 */

const code = (id: string) => id.replace(/^(offer|req)-/, "").toUpperCase();
const rate = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const dot = (d: string) => d.replaceAll("-", ".");
/** ISO → "2026.12.07 16:26"(KST). */
const stamp = (iso: string) => `${dot(kstDate(iso))} ${kstStamp(iso).slice(6)}`;
/** "2026.12.06 ~ 2026.12.08 (3일)" */
const periodText = (c: AdvCollab) =>
  `${dot(c.startDate)} ~ ${dot(c.endDate)} (${periodDays(c.startDate, c.endDate)}일)`;

/** 받은 수량 — 재입고분은 3차 점검 전에 들어간 것으로 본다(예시 데이터 기준). */
const deliveredAt = (c: AdvCollab, r: StoreReport, check: number) =>
  c.quantityPerStore + (r.restock && check >= 2 ? r.restock : 0);

function DocModal({
  isOpen,
  onOpenChange,
  title,
  icon,
  printTitle,
  sample = true,
  note,
  printNote,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** 머리 띠 아이콘(public/icons). */
  icon: string;
  printTitle: string;
  /** 예시 데이터로 만든 문서 — 창 이름 옆에 "예시"를 붙인다. */
  sample?: boolean;
  /** 바닥 띠 왼쪽 짧은 안내. */
  note?: string;
  /** 인쇄한 문서 끝에만 넣는 안내(화면엔 바닥 띠의 note). */
  printNote?: string;
  children: ReactNode;
}) {
  const nextUi = useUiMode() === "next";
  const paper = useRef<HTMLDivElement>(null);
  const sampleChip = sample && (
    <span className="ml-[6px] rounded-[6px] bg-gray-100 px-[6px] py-[1px] text-[11px] font-semibold text-gray-500">
      예시
    </span>
  );
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" size="lg" scroll="inside">
        <Modal.Dialog aria-label={title} className="max-w-[760px]">
          <ModalKind icon={icon}>
            {title}
            {sampleChip}
          </ModalKind>
          <Modal.CloseTrigger />
          {/* 새 UI는 머리 띠가 창 이름을, 문서 제목이 큰 제목을 맡는다. */}
          {!nextUi && (
            <Modal.Header className="flex flex-row items-center gap-[4px] pr-[40px]">
              <Modal.Heading className="text-[18px] font-bold text-gray-900">{title}</Modal.Heading>
              {sampleChip}
            </Modal.Header>
          )}
          <Modal.Body>
            <div
              ref={paper}
              className="flex flex-col gap-[18px] text-[13px] leading-[1.6] break-keep text-gray-700"
            >
              {children}
              {/* 인쇄 창엔 Tailwind가 없어 hidden이 풀린다 — 화면에선 숨고 인쇄에만 나온다. */}
              {printNote && <p className="foot hidden">{printNote}</p>}
            </div>
          </Modal.Body>
          <Modal.Footer className="flex flex-wrap items-center gap-[8px]">
            {note && (
              <p className="mr-auto flex min-w-0 items-start gap-[6px] text-[12px] leading-[1.5] text-gray-500 max-sm:basis-full sm:flex-1">
                <MaskIcon src="/icons/info.svg" className="mt-[2px] size-[13px] shrink-0" />
                <span>{note}</span>
              </p>
            )}
            <Button
              slot="close"
              variant="tertiary"
              className={cn("ml-auto", !nextUi && "h-[42px] rounded-[18px] px-[16px] font-semibold")}
            >
              닫기
            </Button>
            <Button
              variant={nextUi ? "primary" : "tertiary"}
              onPress={() => printHtml(printTitle, paper.current?.innerHTML)}
              className={cn(!nextUi && "h-[42px] rounded-[18px] px-[16px] font-semibold")}
            >
              <Printer className="size-[15px]" />
              인쇄 · PDF 저장
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** 문서 머리 — 제목(아래 굵은 선) + 문서 정보 표. */
function DocHead({ title, info }: { title: string; info: [string, ReactNode][] }) {
  return (
    <header className="flex flex-col gap-[14px]">
      <h1 className="title border-b-2 border-gray-900 pb-[10px] text-[22px] font-bold tracking-[-0.02em] text-gray-900">
        {title}
      </h1>
      <InfoTable rows={info} />
    </header>
  );
}

/** 이름 | 값 표 — 두 줄 칸이면 왼쪽 칸부터 위에서 아래로 채운다(좁은 화면은 한 줄). */
function InfoTable({ rows, cols = 2 }: { rows: [string, ReactNode][]; cols?: 1 | 2 }) {
  const perCol = cols === 2 ? Math.ceil(rows.length / 2) : rows.length;
  return (
    <dl
      data-cols={cols}
      style={{ "--rows": perCol } as CSSProperties}
      className={cn(
        "info grid border-t border-gray-400 text-[13px]",
        cols === 2 && "sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-[repeat(var(--rows),auto)]",
      )}
    >
      {rows.map(([k, v], i) => (
        <div
          key={k}
          className={cn("flex border-b border-gray-200", cols === 2 && i < perCol && "c1 sm:border-r")}
        >
          <dt className="w-[84px] shrink-0 border-r border-gray-200 bg-gray-50 px-[10px] py-[8px] text-[12px] text-gray-500">
            {k}
          </dt>
          <dd className="min-w-0 flex-1 px-[12px] py-[8px] font-semibold [overflow-wrap:anywhere] text-gray-900">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 문서 안 소제목 묶음. */
function DocSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-[6px]">
      <h2 className="text-[14px] font-bold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

function SumGrid({ items }: { items: [string, string][] }) {
  return (
    <section className="sum grid grid-cols-2 border-t border-l border-gray-200 sm:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="border-r border-b border-gray-200 px-[12px] py-[10px]">
          <span className="block text-[11px] text-gray-500">{k}</span>
          <b className="text-[16px] font-bold text-gray-900">{v}</b>
        </div>
      ))}
    </section>
  );
}

type Align = "left" | "center" | "right";
// 화면은 Tailwind, 인쇄 창은 짧은 이름표(right · center)로 맞춘다.
const ALIGN: Record<Align, string> = { left: "", center: "center text-center", right: "right text-right" };

function Table({
  head,
  rows,
  align = [],
  foot,
  footRows = [],
}: {
  head: string[];
  rows: ReactNode[][];
  /** 칸마다 글자 정렬 — 없으면 왼쪽. */
  align?: Align[];
  foot?: ReactNode[];
  /** 굵은 합계 줄 위 줄들 — 매장 · 제작 금액 · 부가세. */
  footRows?: ReactNode[][];
}) {
  const at = (j: number) => ALIGN[align[j] ?? "left"];
  const cell = "border-b border-gray-200 px-[10px] py-[9px] align-top";
  return (
    <div className="overflow-x-auto border-t-2 border-gray-900">
      <table className="w-full min-w-[520px] text-[13px]">
        <thead>
          <tr className="bg-gray-50 text-[12px] text-gray-500">
            {head.map((h, j) => (
              <th key={h} className={cn("border-b border-gray-300 px-[10px] py-[8px] text-left font-semibold", at(j))}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} className={cn(cell, at(j))}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            {footRows.map((r, i) => (
              <tr key={i} className="text-gray-700">
                {r.map((v, j) => (
                  <td key={j} className={cn(cell, at(j))}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="total bg-gray-50 text-[14px] font-bold text-gray-900">
              {foot.map((v, j) => (
                <td key={j} className={cn(cell, "border-b-gray-400", at(j))}>
                  {v}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

const StoreCell = ({ name, area, sub }: { name?: string; area?: string; sub?: string | null }) => (
  <>
    <b className="font-semibold text-gray-900">{name ?? "-"}</b>
    <small className="block text-[11px] text-gray-400">{area}</small>
    {sub && <small className="block text-[11px] text-gray-400">{sub}</small>}
  </>
);

/** 집행비용 — 진행 확정 때 확정 매장 금액 합계로 발행. */
export function InvoiceModal({
  c,
  isOpen,
  onOpenChange,
}: {
  c: AdvCollab;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const b = c.billing;
  if (!b) return null;
  const stores = c.entries
    .filter((e) => e.status === "confirmed" || (e.status === "cancelled" && e.closedReason === "광고주 취소"))
    .map((e) => storeOf(c, e.storeId));
  const fees = c.entries
    .filter((e) => e.status === "confirmed" || (e.status === "cancelled" && e.closedReason === "광고주 취소"))
    .map((e) => storeFeeOf(c, e.storeId));
  return (
    <DocModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title="집행비용"
      icon="/icons/stroke-receipt.svg"
      printTitle={`집행비용 ${b.invoiceNo}`}
      sample={!c.requestId}
      note="매장 금액은 하루 금액에 진행 일수를 곱한 금액이며, 기간 중 휴무일은 뺍니다. 진행 확정 뒤 7일 이내 취소하면 50% 공제 후 환불합니다."
      printNote="매장별 금액은 매장 등급의 하루 금액에 진행 일수를 곱하고 기간 중 휴무일을 뺀 금액입니다. 공간 임대료는 따로 없습니다. 진행 확정 뒤 취소하면 7일 이내 50% 공제 후 환불, 이후는 admix와 협의합니다."
    >
      <DocHead
        title="집행비용"
        info={[
          ["브랜드", c.brand],
          ["캠페인", c.title],
          ["진행 기간", periodText(c)],
          ["문서 번호", b.invoiceNo],
          ["발행일", stamp(b.issuedAt ?? b.confirmedAt)],
          ["발행처", "admix"],
        ]}
      />
      <DocSection title="집행 내역">
      <Table
        // 제작비 줄이 있으면 머리를 "항목"으로(매장이 아닌 줄이 섞인다).
        head={[b.productionCosts?.length ? "항목" : "매장", "등급", "진행일", "금액"]}
        align={["left", "center", "center", "right"]}
        rows={[
          ...stores.map((s, i) => {
            // 기간 중 휴무일 — 매장 칸 아래 줄, 금액 칸에 뺀 날 수.
            const a = storeAmountOf(c, s);
            return [
              <StoreCell key="n" name={s?.name} area={s?.area} sub={closedLine(s?.closed)} />,
              s?.grade ? COLLAB_GRADE_LABEL[s.grade] : "-",
              // 휴무일을 뺀 진행 일수, 아래에 기간 일수 · 휴무일.
              a.days ? (
                <span key="d">
                  <b className="font-semibold text-gray-900">{a.days - a.closedDays.length}일</b>
                  <small className="block text-[11px] text-gray-400">
                    {a.closedDays.length ? `${a.days}일 중 휴무 ${a.closedDays.length}일` : `${a.days}일`}
                  </small>
                </span>
              ) : (
                "-"
              ),
              <span key="f" className="right font-semibold text-gray-900">
                {fees[i] ? wonText(fees[i]) : "금액 협의"}
              </span>,
            ];
          }),
          // admix 제작비 — 제작 항목마다 한 줄.
          ...(b.productionCosts ?? []).map((x) => [
            <StoreCell key="n" name={x.label} area="admix 제작" />,
            "-",
            "-",
            <span key="f" className="right font-semibold text-gray-900">
              {wonText(x.amount)}
            </span>,
          ]),
        ]}
        // 영수증과 같은 순서 — 매장 · 제작 금액 → 부가세 → 부가세까지 더한 합계(굵은 줄).
        foot={["합계", "", "", wonText(withVat(b.amount))]}
        footRows={[
          [
            `매장 총 ${b.stores}곳${b.productionCosts?.length ? ` + 제작 ${b.productionCosts.length}건` : ""}`,
            "",
            "",
            <b key="s" className="font-bold text-gray-900">
              {wonText(b.amount)}
            </b>,
          ],
          ["부가세", "", "", wonText(vatOf(b.amount))],
        ]}
      />
      </DocSection>
      <DocSection title="입금">
        <InfoTable
          cols={1}
          rows={
            b.paidAt
              ? [
                  ["상태", <span key="s" className="text-emerald-700 dark:text-emerald-400">입금 완료</span>],
                  ["입금 금액", wonText(withVat(b.amount))],
                  ["입금 확인", stamp(b.paidAt)],
                ]
              : b.cancelledAt
                ? [
                    ["상태", <span key="s" className="text-gray-500">취소</span>],
                    ["취소일", stamp(b.cancelledAt)],
                    ["환불", b.refund !== undefined ? `50% 공제 후 ${wonText(b.refund)}` : "admix와 협의"],
                  ]
                : [
                    ["상태", "입금 대기"],
                    ["입금 금액", wonText(withVat(b.amount))],
                    ["입금 기한", stamp(b.dueAt)],
                    ...(b.account ? [["받을 계좌", accountText(b.account)] as [string, string]] : []),
                  ]
          }
        />
        {!b.paidAt && !b.cancelledAt && <p className="text-[12px] text-gray-500">입금이 확인되면 준비를 시작합니다.</p>}
      </DocSection>
    </DocModal>
  );
}

function Shot({ label }: { label: string }) {
  return (
    <span className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-[4px] rounded-[12px] bg-gray-100 text-gray-400">
      <Camera className="size-[18px]" />
      <small className="text-[11px]">{label}</small>
    </span>
  );
}

/** 결과 보고서에 넣는 admix 글(134) 칸 — 어드민 보고서 쓰기와 같은 순서 · 이름. */
const REPORT_NOTE_LABELS: [keyof Omit<AdvReportNote, "updatedAt">, string][] = [
  ["summary", "총평"],
  ["result", "진행 결과"],
  ["feedback", "매장 반응과 특이 사항"],
  ["next", "다음 제안"],
];

/** 보고서 — 게첨 · 중간 보고(한 번) · 결과. */
export function ReportModal({
  c,
  kind,
  onOpenChange,
}: {
  c: AdvCollab;
  kind: ReportKind | null;
  onOpenChange: (open: boolean) => void;
}) {
  const s = scheduleOf(c);
  const confirmed = c.entries.filter((e) => e.status === "confirmed");
  const reportOf = (id: string) => c.reports.find((r) => r.storeId === id);
  const k = kind ?? "install";
  const title = REPORT_LABEL[k];
  // 실제 콜라보의 결과 보고서 — admix가 쓴 글(134)이 있으면 예시 수량 대신 그 글로 만든다.
  const real = k === "result" && !!c.requestId && !!c.reportNote;
  const notes = REPORT_NOTE_LABELS.filter(([key]) => c.reportNote?.[key]);
  const noteSections = notes.map(([key, label]) => (
    <DocSection key={key} title={label}>
      <p className="pre whitespace-pre-wrap">{c.reportNote?.[key]}</p>
    </DocSection>
  ));
  const writtenOn = real && c.reportNote?.updatedAt ? kstDate(c.reportNote.updatedAt) : PREVIEW_TODAY;
  const docNo = `RPT-${code(c.id).split("-")[0]}-${k.toUpperCase()}-${writtenOn.replaceAll("-", "")}`;

  let body: ReactNode;
  if (real) {
    body = (
      <>
        <p>
          {dot(c.startDate)} ~ {dot(c.endDate).slice(5)} 동안 {confirmed.length}곳에서 진행했고, {mdw(s.removalDate)}{" "}
          admix가 철수했습니다.
        </p>
        {confirmed.length > 0 && (
          <Table
            head={["진행 매장"]}
            rows={confirmed.map((e) => {
              const st = storeOf(c, e.storeId);
              return [<StoreCell key="n" name={st?.name} area={st?.area} />];
            })}
          />
        )}
        {noteSections}
      </>
    );
  } else if (k === "install") {
    const done = confirmed.filter((e) => reportOf(e.storeId)?.installAt);
    body = (
      <>
        <SumGrid
          items={[
            ["설치 완료", `${done.length} / ${confirmed.length}곳`],
            ["설치 기간", `${mdwRange(s.installStart, addDays(s.startDate, -1))}`],
            ["사용 공간", c.space || "-"],
            ["매장별 수량", `매장당 ${c.quantityPerStore.toLocaleString("ko-KR")}개`],
          ]}
        />
        <p>
          {done.length === confirmed.length
            ? "모든 매장에 설치를 마쳤습니다."
            : `${confirmed.length - done.length}곳은 설치를 확인하고 있습니다.`}{" "}
          매장이 할 일: {c.task}
        </p>
        <div className="grid grid-cols-2 gap-[10px] sm:grid-cols-4">
          {confirmed.map((e) => {
            const st = storeOf(c, e.storeId);
            const r = reportOf(e.storeId);
            const day = r?.installAt
              ? kstDate(r.installAt)
              : installDateFor(s, installOrder(c.entries, e.storeId));
            return (
              <figure key={e.storeId} className="flex flex-col gap-[6px]">
                <Shot label={r?.installAt ? "게첨 사진" : "확인 중"} />
                <figcaption className="text-[12px] leading-[1.4]">
                  <b className="block text-gray-900">{st?.name}</b>
                  <span className="text-gray-400">
                    {st?.area} · 설치 {mdw(day)}
                  </span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </>
    );
  } else if (k === "result") {
    const len = periodDays(c.startDate, c.endDate);
    const rows = confirmed.map((e) => {
      const st = storeOf(c, e.storeId);
      const r = reportOf(e.storeId);
      const delivered = r ? deliveredAt(c, r, 2) : c.quantityPerStore;
      const used = r?.collected == null ? null : Math.max(0, delivered - r.collected);
      const expected = Math.min(
        delivered,
        Math.round((st?.dailyReceipts ?? 0) * c.targetRatio * len),
      );
      return { e, st, r, delivered, used, expected };
    });
    const counted = rows.filter((x) => x.used !== null);
    const delivered = counted.reduce((a, x) => a + x.delivered, 0);
    const used = counted.reduce((a, x) => a + (x.used ?? 0), 0);
    const expected = counted.reduce((a, x) => a + x.expected, 0);
    body = (
      <>
        <SumGrid
          items={[
            ["진행 매장", `${confirmed.length}곳`],
            ["총 증정 수량", counted.length ? `${used.toLocaleString("ko-KR")}개` : "집계 중"],
            ["실제 소진율", counted.length ? `${rate(used, delivered)}%` : "-"],
            ["예상 대비", counted.length ? `${rate(used, expected)}%` : "-"],
          ]}
        />
        <p>
          {dot(c.startDate)} ~ {dot(c.endDate).slice(5)} 동안 {confirmed.length}곳에서 진행했고,{" "}
          {mdw(s.removalDate)} admix가 철수하며 남은 물품을 모두 회수했습니다. 증정 수량은 입고 수량에서
          회수 수량을 뺀 실측입니다.
        </p>
        <Table
          head={["매장", "입고", "회수", "증정", "소진율"]}
          align={["left", "right", "right", "right", "right"]}
          rows={rows.map((x) => [
            <StoreCell key="n" name={x.st?.name} area={x.st?.area} />,
            x.delivered.toLocaleString("ko-KR"),
            x.r?.collected?.toLocaleString("ko-KR") ?? "-",
            x.used?.toLocaleString("ko-KR") ?? "-",
            x.used === null ? (
              "-"
            ) : (
              <span key="r">
                <b className="text-gray-900">{rate(x.used, x.delivered)}%</b>
                <small className="block text-[11px] text-gray-400">
                  예상 {rate(x.expected, x.delivered)}%
                </small>
              </span>
            ),
          ])}
        />
        {notes.length ? (
          noteSections
        ) : (
          <DocSection title="고객 반응">
            <p>
              이번 콜라보는 QR 설문을 쓰지 않아 고객 응답 데이터가 없습니다. 매장 의견은 담당자가 확인해
              따로 정리해 드립니다.
            </p>
          </DocSection>
        )}
      </>
    );
  } else {
    const i = Number(k.slice(3)) - 1;
    const check = s.checks[i];
    const rows = confirmed.map((e) => {
      const st = storeOf(c, e.storeId);
      const r = reportOf(e.storeId);
      const delivered = r ? deliveredAt(c, r, i) : c.quantityPerStore;
      const left = r?.remaining[i] ?? null;
      const used = left === null ? null : Math.max(0, delivered - left);
      const expected = Math.min(
        delivered,
        Math.round((st?.dailyReceipts ?? 0) * c.targetRatio * check.day),
      );
      return { e, st, r, delivered, used, expected };
    });
    const counted = rows.filter((x) => x.used !== null);
    const delivered = counted.reduce((a, x) => a + x.delivered, 0);
    const used = counted.reduce((a, x) => a + (x.used ?? 0), 0);
    const expected = counted.reduce((a, x) => a + x.expected, 0);
    const restocks = rows.filter((x) => x.r?.restock && i >= 2).length;
    body = (
      <>
        <SumGrid
          items={[
            ["점검 시점", `${mdw(check.date)} · ${check.day}일차`],
            ["전체 소진율", counted.length ? `${rate(used, delivered)}%` : "집계 중"],
            ["예상 소진율", counted.length ? `${rate(expected, delivered)}%` : "-"],
            ["재입고", `${restocks}건`],
          ]}
        />
        <p>
          {counted.length === rows.length
            ? "모든 매장이 계획대로 운영되고 있습니다."
            : `${rows.length - counted.length}곳은 점검 사진을 확인하고 있습니다 — 확인되는 대로 이 보고서에 더해집니다.`}
          {restocks ? " 소진이 빠른 매장은 admix가 재입고했습니다." : ""}
        </p>
        <Table
          head={["매장", "소진율", "상태"]}
          align={["left", "right", "left"]}
          rows={rows.map((x) => [
            <StoreCell key="n" name={x.st?.name} area={x.st?.area} />,
            x.used === null ? (
              "-"
            ) : (
              <span key="r">
                <b className="text-gray-900">{rate(x.used, x.delivered)}%</b>
                <small className="block text-[11px] text-gray-400">
                  예상 {rate(x.expected, x.delivered)}%
                </small>
              </span>
            ),
            <span
              key="s"
              className={cn(
                x.used === null
                  ? "text-gray-400"
                  : x.used >= x.expected * 1.2
                    ? "font-semibold text-amber-700 dark:text-warning"
                    : "text-gray-700",
              )}
            >
              {x.used === null
                ? "사진 확인 중"
                : x.used >= x.expected * 1.2
                  ? "소진 빠름 · 재입고 대응"
                  : "순조"}
            </span>,
          ])}
        />
      </>
    );
  }

  return (
    <DocModal
      isOpen={kind !== null}
      onOpenChange={onOpenChange}
      title={title}
      icon="/icons/stroke-file-text.svg"
      printTitle={`${title} ${docNo}`}
      sample={!real}
      note={real ? undefined : "매장 매출과 영수증 수는 담지 않습니다. 소진율은 초기 입고 수량 기준입니다."}
      printNote={
        real
          ? undefined
          : "매장 매출 · 영수증 수 같은 영업 정보는 담지 않습니다. 소진율은 admix 사전 조사와 매장 점검 사진을 바탕으로 정리했습니다(초기 입고 수량 기준)."
      }
    >
      <DocHead
        title={title}
        info={[
          ["브랜드", c.brand],
          ["캠페인", c.title],
          ["진행 기간", periodText(c)],
          ["문서 번호", docNo],
          ["작성일", dot(writtenOn)],
          ["진행 매장", `${confirmed.length}곳`],
        ]}
      />
      {body}
    </DocModal>
  );
}
