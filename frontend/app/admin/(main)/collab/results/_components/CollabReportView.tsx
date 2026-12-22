"use client";

import { Button, Chip, TextArea } from "@heroui/react";
import { Download, Trash2, Upload } from "lucide-react";
import Image from "next/image";
import { type DragEvent, type ReactNode, useRef, useState } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { MaskIcon } from "@/components/common/MaskIcon";
import {
  adminCollabApi,
  useDeleteCollabReport,
  useSaveCollabReportNote,
  useUploadCollabReport,
} from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import {
  COLLAB_TYPE_LABEL,
  dotDate,
  dotDateTime,
  ITEM_PREP_LABEL,
  PHOTO_STEP_LABEL,
  PHOTO_STEPS,
  shortDate,
} from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { isOptimizable, mediaSrc } from "@/lib/media";
import type {
  AdminCollabDetail,
  AdminCollabParticipant,
  CollabPhotoStep,
  CollabReportFile,
  CollabReportNote,
} from "@/lib/partners";
import { visitDaysOf, visitParts } from "@/lib/collabVisit";
import { addDays, todayKst } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import { openFileInNewTab } from "../../_components/collabUi";

const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/**
 * 콜라보 상세 "결과" 탭 — 보고서 쓰기 · 보고서 파일 · 서버 값(확정 매장 · 설치 · 점검 사진)으로 만든 결과 보고서.
 * 아직 끝나지 않은 콜라보는 상세가 이 탭 대신 안내 글을 보인다.
 */
export function CollabReportPanel({ c }: { c: AdminCollabDetail }) {
  return <Report c={c} />;
}

function Box({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-[2px] rounded-[12px] bg-gray-50 px-[14px] py-[10px] print:border print:border-gray-200 print:bg-transparent">
      <span className="text-xs text-disabled">{label}</span>
      <span className="text-sm font-semibold text-black">{children}</span>
    </div>
  );
}

/**
 * 결과 보고서(2026-11-12 사용자 "콜라보 결과 — 끝난 콜라보의 보고서를 받거나 모아 둔다").
 * 화면에서 보고, "PDF로 저장"은 브라우저 인쇄 창 — 사이드 메뉴 · 상세 머리 · 탭 · 위 칸은 인쇄에서 빠진다(print:hidden).
 * 광고주 화면 보고서(advDocs, 예시 데이터)처럼 매출 · 영수증 수는 넣지 않는다. 소진 수량은 아직 서버에 없어 사진으로만.
 */
function Report({ c }: { c: AdminCollabDetail }) {
  const confirmed = c.participants.filter((p) => p.status === "confirmed");
  const photoOf = (p: AdminCollabParticipant, step: CollabPhotoStep) =>
    p.photos.find((ph) => ph.step === step) ?? null;
  const installed = confirmed.filter((p) => photoOf(p, "install")).length;
  const checkTotal = confirmed.length * c.checks.length;
  const checkDone = confirmed.reduce(
    (n, p) => n + c.checks.filter((k) => photoOf(p, k.step)).length,
    0,
  );
  const restock = confirmed.filter((p) => p.restockRequestedAt).length;
  // 설치 · 철수는 바뀐 날을 따라간다 — 방문 안내(개요 일정 · 달력과 같은 기준), 철수는 모두 기록했으면 마지막 기록 시점.
  const plannedInstall: string[] = [];
  const installLast = c.startDate > c.installDate ? addDays(c.startDate, -1) : c.installDate;
  for (let d = c.installDate; d <= installLast; d = addDays(d, 1)) plannedInstall.push(d);
  const daysOf = (ats: (string | null | undefined)[], planned: string[]) => [
    ...visitDaysOf(
      ats.filter((at): at is string => !!at),
      confirmed.length,
      planned,
    ),
  ].sort();
  const daysText = (days: string[]) =>
    days.length > 1
      ? `${dotDate(days[0])} ~ ${shortDate(days[days.length - 1])}`
      : dotDate(days[0]);
  const installDays = daysOf(confirmed.map((p) => p.installVisit?.at), plannedInstall);
  const removalDays = daysOf(confirmed.map((p) => p.removalVisit?.at), [c.removalDate]);
  const removedAts = confirmed.map((p) => p.removedAt).filter((at): at is string => !!at);
  const lastRemoved =
    confirmed.length > 0 && removedAts.length === confirmed.length
      ? removedAts.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a))
      : null;
  const removalText = lastRemoved ? dotDateTime(lastRemoved) : daysText(removalDays);
  const removalShort = lastRemoved
    ? dotDateTime(lastRemoved).slice(5, 10)
    : shortDate(removalDays[removalDays.length - 1]);
  const cancelled = c.phase === "cancelled";
  const brandSrc = c.brandImageUrl ? mediaSrc(c.brandImageUrl) : null;
  // 사진 칸 — 설치 + 이 콜라보에 있는 점검만. 예전 콜라보에 사진이 남은 단계는 그대로 보인다.
  const steps = PHOTO_STEPS.filter(
    (step) =>
      step === "install" ||
      c.checks.some((k) => k.step === step) ||
      confirmed.some((p) => photoOf(p, step)),
  );
  // 설치 사진 날짜는 그 매장 설치 방문일(없으면 콜라보 설치일).
  const dateOf = (step: CollabPhotoStep, p: AdminCollabParticipant) =>
    step === "install"
      ? p.installVisit
        ? visitParts(p.installVisit.at).date
        : c.installDate
      : (c.checks.find((k) => k.step === step)?.date ?? null);

  const savePdf = () => {
    // 인쇄 창의 PDF 파일 이름이 화면 제목을 따른다.
    const prev = document.title;
    document.title = `콜라보 결과 보고서 - ${c.brandName} ${c.title}`;
    window.print();
    document.title = prev;
  };

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px] print:gap-0">
      <div className="flex flex-col gap-[20px] md:gap-[24px] print:hidden">
        {/* 저장하면 받은 글로 칸을 새로 채운다(저장 시각이 바뀌어 다시 그린다). */}
        <ReportWritePanel key={c.reportNote?.updatedAt ?? "none"} c={c} />
        <ReportFilesPanel c={c} />
        <div className="flex flex-wrap items-center justify-between gap-[12px]">
          <p className="text-sm text-tone-4a5565">
            확정 매장의 설치 · 점검 사진으로 만든 보고서입니다. PDF로 저장할 수 있습니다.
          </p>
          <Button size="sm" variant="primary" onPress={savePdf}>
            PDF로 저장
          </Button>
        </div>
      </div>

      <AdminPanel
        className="print:rounded-none print:p-0 print:shadow-none"
        contentClassName="gap-[24px]"
      >
        <header className="flex items-start justify-between gap-[16px]">
          <div className="flex min-w-0 flex-col gap-[4px]">
            <span className="text-xs font-semibold text-disabled">
              콜라보 결과 보고서
            </span>
            <h2 className="text-xl font-bold leading-[28px] text-black">
              {c.brandName} · {c.title}
            </h2>
            {c.summary && (
              <p className="text-sm text-tone-4a5565">{c.summary}</p>
            )}
          </div>
          {brandSrc && (
            <span className="relative size-[56px] shrink-0 overflow-hidden rounded-[12px] bg-zinc-100">
              <Image
                src={brandSrc}
                alt=""
                fill
                sizes="56px"
                loading="eager"
                unoptimized={!isOptimizable(brandSrc)}
                className="object-cover"
              />
            </span>
          )}
        </header>

        <div className="grid grid-cols-2 gap-[8px] md:grid-cols-4 print:grid-cols-4">
          <Box label="콜라보 기간">
            {shortDate(c.startDate)} ~ {shortDate(c.endDate)}
            <span className="font-normal text-disabled">
              {" "}
              ({dayCount(c.startDate, c.endDate)}일)
            </span>
          </Box>
          <Box label="설치">{daysText(installDays)}</Box>
          <Box label="철수">{removalText}</Box>
          <Box label="유형">{COLLAB_TYPE_LABEL[c.type] ?? c.type}</Box>
          <Box label="진행 매장">
            {confirmed.length}곳
            <span className="font-normal text-disabled">
              {" "}
              / 목표 {c.targetStores}곳
            </span>
          </Box>
          <Box label="설치 사진">
            {installed} / {confirmed.length}
          </Box>
          <Box label="점검 사진">
            {checkDone} / {checkTotal}
          </Box>
          <Box label="재입고">{restock}건</Box>
        </div>

        <p className="text-sm leading-[1.6] text-black">
          {cancelled
            ? "취소된 콜라보입니다. 진행하지 않았습니다."
            : `${dotDate(c.startDate)} ~ ${shortDate(c.endDate)} 동안 ${confirmed.length}곳에서 진행했고, ${removalShort}에 철수했습니다.`}
          {!cancelled && c.task ? ` 매장이 한 일: ${c.task}` : ""}
        </p>

        {c.items.length > 0 && (
          <section className="flex flex-col gap-[8px]">
            <h3 className="text-[15px] font-bold text-black">진행 항목</h3>
            <ul className="flex flex-col gap-[4px] text-sm text-black">
              {c.items.map((it) => (
                <li key={it.label}>
                  <b>{it.label}</b>
                  {it.note && (
                    <span className="text-tone-4a5565"> — {it.note}</span>
                  )}
                  {it.prep && (
                    <span className="text-disabled">
                      {" "}
                      · {ITEM_PREP_LABEL[it.prep]}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {NOTE_FIELDS.filter((f) => c.reportNote?.[f.key]).map((f) => (
          <section key={f.key} className="flex flex-col gap-[8px] break-inside-avoid">
            <h3 className="text-[15px] font-bold text-black">{f.label}</h3>
            <p className="text-sm leading-[1.6] whitespace-pre-wrap text-black">
              {c.reportNote?.[f.key]}
            </p>
          </section>
        ))}

        <section className="flex flex-col gap-[12px]">
          <h3 className="text-[15px] font-bold text-black">매장별 사진</h3>
          {confirmed.length ? (
            confirmed.map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-[8px] border-t border-gray-100 pt-[12px] break-inside-avoid"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-[12px]">
                  <span className="text-sm font-semibold text-black">
                    {p.storeName ?? "-"}
                    {p.storeAddress && (
                      <span className="font-normal text-disabled">
                        {" "}
                        · {p.storeAddress}
                      </span>
                    )}
                  </span>
                  {p.confirmNo && (
                    <span className="text-xs text-disabled">
                      확정서 {p.confirmNo}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-[8px] sm:grid-cols-4 print:grid-cols-4">
                  {steps.map((step) => (
                    <ReportPhoto
                      key={step}
                      label={PHOTO_STEP_LABEL[step]}
                      date={dateOf(step, p)}
                      url={photoOf(p, step)?.url ?? null}
                    />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-disabled">확정한 매장 없음</p>
          )}
        </section>

        <p className="text-xs text-disabled">
          admix · {dotDate(todayKst())} 기준
        </p>
      </AdminPanel>
    </div>
  );
}

function ReportPhoto({
  label,
  date,
  url,
}: {
  label: string;
  date: string | null;
  url: string | null;
}) {
  const src = url ? mediaSrc(url) : null;
  return (
    <figure className="flex flex-col gap-[4px]">
      <div className="relative aspect-square overflow-hidden rounded-[10px] bg-gray-50 print:border print:border-gray-200">
        {src ? (
          <Image
            src={src}
            alt={label}
            fill
            sizes="(min-width: 640px) 200px, 45vw"
            // 인쇄(PDF) 때 아직 안 받은 사진이 비지 않게 바로 받는다.
            loading="eager"
            unoptimized={!isOptimizable(src)}
            className="object-cover"
          />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-xs text-disabled">
            사진 없음
          </span>
        )}
      </div>
      <figcaption className="text-xs text-tone-4a5565">
        {label}
        {date && <span className="text-disabled"> · {shortDate(date)}</span>}
      </figcaption>
    </figure>
  );
}

/** 파일 크기 — 1MB 아래는 KB. */
function fileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

const REPORT_ACCEPT =
  ".pdf,.ppt,.pptx,.key,.doc,.docx,.hwp,.hwpx,.xls,.xlsx,.zip,.jpg,.jpeg,.png,.webp";

type NoteKey = "summary" | "result" | "feedback" | "next";

/** 보고서 쓰기 칸(임시) — 정식 양식이 정해지면 바꾼다. 적은 칸만 아래 결과 보고서 · PDF에 들어간다. */
const NOTE_FIELDS: { key: NoteKey; label: string; rows: number; placeholder: string }[] = [
  { key: "summary", label: "총평", rows: 2, placeholder: "콜라보 결과를 한두 줄로" },
  { key: "result", label: "진행 결과", rows: 4, placeholder: "배포 수량, 고객 반응, 눈에 띈 점" },
  { key: "feedback", label: "매장 반응과 특이 사항", rows: 3, placeholder: "매장에서 들은 말, 생긴 일" },
  { key: "next", label: "다음 제안", rows: 3, placeholder: "다음 콜라보에 바꾸거나 더할 것" },
];

const NOTE_MAX = 3000;

const noteForm = (n: CollabReportNote | null | undefined): Record<NoteKey, string> => ({
  summary: n?.summary ?? "",
  result: n?.result ?? "",
  feedback: n?.feedback ?? "",
  next: n?.next ?? "",
});

/**
 * 보고서 쓰기(임시) — 정식 보고서 양식이 정해지기 전까지 admix가 쓰는 네 칸(134). 적은 칸은 아래 결과 보고서 · PDF와
 * 광고주 결과 보고서(advDocs ReportModal)에 들어간다.
 */
function ReportWritePanel({ c }: { c: AdminCollabDetail }) {
  const save = useSaveCollabReportNote();
  const { success, error } = useSonner();
  const saved = noteForm(c.reportNote);
  const [form, setForm] = useState(saved);
  const dirty = NOTE_FIELDS.some((f) => form[f.key].trim() !== saved[f.key].trim());

  const onSave = async () => {
    try {
      await save.mutateAsync({ collabId: c.id, note: form });
      success("보고서 저장 완료");
    } catch (err) {
      error("저장 실패", extractApiError(err));
    }
  };

  return (
    <AdminPanel
      title={
        <span className="flex items-center gap-[8px]">
          보고서 쓰기
          <Chip size="sm" variant="soft" color="warning">
            임시
          </Chip>
        </span>
      }
      desc={
        c.reportNote?.updatedAt
          ? `${dotDateTime(c.reportNote.updatedAt)} 저장${c.reportNote.updatedBy ? ` · ${c.reportNote.updatedBy}` : ""}`
          : undefined
      }
      right={
        <Button
          size="sm"
          variant="primary"
          onPress={() => void onSave()}
          isDisabled={!dirty || save.isPending}
        >
          저장
        </Button>
      }
      contentClassName="gap-[16px]"
    >
      <p className="rounded-[12px] bg-gray-50 px-[14px] py-[10px] text-xs leading-[1.6] text-tone-4a5565">
        정식 양식이 정해지기 전에 쓰는 임시 양식입니다. 적은 칸은 아래 결과 보고서와 PDF, 광고주 화면의 결과 보고서에
        들어갑니다.
      </p>
      <div className="flex flex-col gap-[14px]">
        {NOTE_FIELDS.map((f) => (
          <div key={f.key} className="grid gap-[6px] md:grid-cols-[160px_minmax(0,1fr)] md:gap-[16px]">
            <span className="pt-[8px] text-sm font-semibold text-black">{f.label}</span>
            <TextArea
              variant="secondary"
              fullWidth
              aria-label={f.label}
              rows={f.rows}
              maxLength={NOTE_MAX}
              placeholder={f.placeholder}
              value={form[f.key]}
              onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
              className="resize-y text-sm leading-[20px]"
            />
          </div>
        ))}
      </div>
    </AdminPanel>
  );
}

/**
 * 보고서 파일(086, 2026-11-12 사용자 "파일 올리는 칸도") — 밖에서 만든 보고서(PDF 등)를 콜라보마다 올려 모아 둔다.
 * 여러 개를 한 번에 고르거나 끌어 놓으면 차례로 올린다. 이름을 누르면 PDF · 이미지는 새 탭, 나머지는 내려받기.
 * 인쇄(PDF로 저장)에서는 빠진다 — 위 머리와 같은 print:hidden 묶음 안.
 */
function ReportFilesPanel({ c }: { c: AdminCollabDetail }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadCollabReport();
  const remove = useDeleteCollabReport();
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const files = c.reportFiles ?? [];

  const addFiles = async (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (!picked.length) return;
    let ok = 0;
    for (const [i, file] of picked.entries()) {
      setProgress({ done: i, total: picked.length });
      try {
        await upload.mutateAsync({ collabId: c.id, file });
        ok += 1;
      } catch (err) {
        error(`${file.name} 올리기 실패`, extractApiError(err));
      }
    }
    setProgress(null);
    if (ok) success(`보고서 파일 ${ok}개 올리기 완료`);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  };

  const open = async (f: CollabReportFile) => {
    try {
      await openFileInNewTab(() => adminCollabApi.reportFile(f.id), f.name);
    } catch (err) {
      error("파일 열기 실패", extractApiError(err));
    }
  };

  const del = async (f: CollabReportFile) => {
    const yes = await confirm({
      title: "보고서 파일을 지우시겠습니까?",
      description: `${f.name} — 지우면 되돌릴 수 없습니다.`,
      confirmText: "지우기",
    });
    if (!yes) return;
    try {
      await remove.mutateAsync(f.id);
      success("보고서 파일 삭제 완료");
    } catch (err) {
      error("삭제 실패", extractApiError(err));
    }
  };

  return (
    <AdminPanel
      title="보고서 파일"
      desc={files.length ? `${files.length}개` : undefined}
      right={
        <Button
          size="sm"
          variant="secondary"
          onPress={() => inputRef.current?.click()}
          isDisabled={!!progress}
        >
          <Upload className="size-[14px]" />
          파일 올리기
        </Button>
      }
      contentClassName="gap-[12px]"
    >
      {/* 숨긴 파일 입력 — 어드민 HeroUI 규칙의 예외(버튼으로 연다). */}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={REPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col gap-[4px] rounded-[12px] transition-colors",
          dragging && "bg-primary-50",
        )}
      >
        {files.length > 0 && (
          <ul className="flex flex-col">
            {files.map((f, i) => (
              <li
                key={f.id}
                className={cn(
                  "flex items-center gap-[10px] py-[10px]",
                  i > 0 && "border-t border-gray-100",
                )}
              >
                <MaskIcon
                  src="/icons/file-text.svg"
                  className="size-[18px] shrink-0 text-disabled"
                />
                <Button
                  variant="ghost"
                  onPress={() => void open(f)}
                  className="h-auto min-w-0 flex-1 flex-col items-start gap-0 px-0 py-0 text-left data-[hovered=true]:bg-transparent"
                >
                  <span className="w-full truncate text-sm font-semibold text-black">
                    {f.name}
                  </span>
                  <span className="text-xs font-normal text-disabled">
                    {fileSize(f.size)} · {dotDateTime(f.createdAt)}
                    {f.uploadedBy ? ` · ${f.uploadedBy}` : ""}
                  </span>
                </Button>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="내려받기"
                  onPress={() => void open(f)}
                >
                  <Download className="size-[15px]" />
                </Button>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="파일 지우기"
                  onPress={() => void del(f)}
                  isDisabled={remove.isPending}
                >
                  <Trash2 className="size-[15px]" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {/* 올리기 전엔 점선 칸, 올린 뒤엔 목록 아래 한 줄. */}
        <p
          className={cn(
            "rounded-[12px] px-[14px] text-xs text-disabled",
            files.length
              ? "bg-gray-50 py-[12px]"
              : "border border-dashed border-gray-200 py-[28px] text-center text-sm",
            dragging && "border-primary-300 bg-transparent",
          )}
        >
          {progress
            ? `올리는 중… (${progress.done + 1}/${progress.total})`
            : "파일을 끌어 놓거나 '파일 올리기'를 누르시기 바랍니다. 한 개 50MB까지입니다."}
        </p>
      </div>
      {confirmDialog}
    </AdminPanel>
  );
}
