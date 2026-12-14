"use client";

import { Button, Modal, Spinner } from "@heroui/react";
import { ChevronLeft, Download, X } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import {
  AgreementPdfViewer,
  useDownloadAgreementPdf,
} from "@/app/(client)/partners/_components/AgreementPdfPreview";
import {
  AGREEMENT,
  type AgreementParty,
  type Role,
  type SignatureRecord,
} from "@/app/(client)/partners/_components/agreementShared";
import { useSignedDocument } from "@/hooks/adminCollab";
import { dotDate, dotDateTime } from "@/lib/adminCollab";
import { isOptimizable, mediaSrc } from "@/lib/media";
import type { SignedDocumentDetail } from "@/lib/signedDocument";
import { cn } from "@/lib/utils";

import { kstDot, memberStatusLabel, NONE, StateText } from "./documentUi";

const SIGNER_ROLE_LABEL: Record<string, string> = {
  representative: "대표자",
  delegate: "위임자",
};

/**
 * 협약서 · 계약서 한 장 — 문서 내용 + 담당자 정보. 협약서는 PDF(지금 판 문구 + 그때 서명)도 이 창에서 본다.
 * 담당자 정보를 지운 문서는 그 자리에 지운 날만.
 */
export function SignedDocumentModal({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const [pdfOpen, setPdfOpen] = useState(false);
  return (
    <Modal.Backdrop
      isOpen={!!id}
      onOpenChange={(open) => {
        if (!open) {
          setPdfOpen(false);
          onClose();
        }
      }}
    >
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="협약서 · 계약서"
          className={cn(
            "flex w-full flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[24px]",
            pdfOpen
              ? "h-[92dvh] max-w-[860px]"
              : "max-h-[min(840px,calc(100dvh-40px))] max-w-[640px]",
          )}
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          {id && (
            <Body id={id} pdfOpen={pdfOpen} onPdfOpen={setPdfOpen} />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function Body({
  id,
  pdfOpen,
  onPdfOpen,
}: {
  id: string;
  pdfOpen: boolean;
  onPdfOpen: (open: boolean) => void;
}) {
  const { data: doc, isLoading, isError } = useSignedDocument(id);
  if (isLoading) {
    return (
      <div className="flex justify-center py-[64px]">
        <Spinner />
      </div>
    );
  }
  if (isError || !doc) {
    return <Empty>문서를 불러오지 못했어요.</Empty>;
  }
  if (pdfOpen && doc.kind === "agreement") {
    return <AgreementPdf doc={doc} onBack={() => onPdfOpen(false)} />;
  }
  return <Info doc={doc} onPdf={() => onPdfOpen(true)} />;
}

function Info({ doc, onPdf }: { doc: SignedDocumentDetail; onPdf: () => void }) {
  const router = useRouter();
  const agreement = doc.kind === "agreement";
  const memberStatus = memberStatusLabel(doc);
  const memberHref =
    doc.memberId && (doc.memberStatus === "active" || doc.memberStatus === "withdrawing")
      ? `/admin/collab/members/${doc.memberId}`
      : null;

  return (
    <>
      <Modal.Header className="flex flex-col gap-[6px] p-0 pr-[36px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
            {agreement ? "기본협약서" : doc.collabTitle || "매장 계약서"}
          </Modal.Heading>
          <span className="rounded-[8px] bg-primary-50 px-[10px] py-[3px] text-sm font-bold text-primary-800">
            {agreement
              ? `v${doc.version ?? "-"}`
              : doc.brandName || "매장 계약서"}
          </span>
        </div>
        <p className="flex flex-wrap gap-x-[10px] gap-y-[2px] text-xs text-disabled">
          <span>{agreement ? doc.docNo || "문서번호 없음" : doc.storeName || "-"}</span>
          <span>
            {doc.partnerCode ?? "고유번호 없음"}
            {memberStatus && ` · ${memberStatus}`}
          </span>
        </p>
      </Modal.Header>

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-1 flex-col gap-[16px] overflow-y-auto p-0 px-[4px]">
        <Section title="문서">
          <Facts>
            {agreement ? (
              <>
                <Fact label="문서번호">{doc.docNo}</Fact>
                <Fact label="상호">{doc.businessName}</Fact>
                <Fact label="사업자 번호">{doc.businessNo}</Fact>
                <Fact label="사업장 주소">{doc.businessAddress}</Fact>
                <Fact label="매장">{doc.storeName}</Fact>
                <Fact label="서명 구분">
                  {doc.signerRole
                    ? (SIGNER_ROLE_LABEL[doc.signerRole] ?? doc.signerRole)
                    : null}
                </Fact>
                <Fact label="요청일시">{dotDateTime(doc.requestedAt)}</Fact>
                <Fact label="작성일시">{dotDateTime(doc.startedAt)}</Fact>
                <Fact label="체결일시">{dotDateTime(doc.signedAt)}</Fact>
                {doc.terminationEffectiveOn && (
                  <Fact label="해지">
                    {dotDateTime(doc.terminationRequestedAt)} 해지 ·{" "}
                    {dotDate(doc.terminationEffectiveOn)}부터 효력 없음
                  </Fact>
                )}
              </>
            ) : (
              <>
                <Fact label="콜라보">{doc.collabTitle}</Fact>
                <Fact label="브랜드">{doc.brandName}</Fact>
                <Fact label="콜라보 기간">
                  {doc.periodStart
                    ? `${dotDate(doc.periodStart)} ~ ${dotDate(doc.periodEnd)}`
                    : null}
                </Fact>
                <Fact label="매장">{doc.storeName}</Fact>
                <Fact label="매장 주소">{doc.storeAddress}</Fact>
                <Fact label="상호">{doc.businessName}</Fact>
                <Fact label="사업자 번호">{doc.businessNo}</Fact>
                <Fact label="서명일시">{dotDateTime(doc.signedAt)}</Fact>
              </>
            )}
            <Fact label="상태">
              <StateText item={doc} />
            </Fact>
          </Facts>
        </Section>

        <Section
          title="담당자 정보"
          note={
            doc.state === "purged"
              ? null
              : doc.keepUntil
                ? `${dotDate(doc.keepUntil)}에 지워요`
                : "끝난 날부터 10년 보관해요"
          }
        >
          {doc.signer ? (
            <Signer doc={doc} />
          ) : (
            <Empty>
              끝난 지 10년이 지나 {kstDot(doc.personPurgedAt)}에 담당자
              정보를 지웠어요.
            </Empty>
          )}
        </Section>
      </Modal.Body>

      {(memberHref || agreement) && (
        <Modal.Footer className="flex flex-wrap justify-end gap-[8px] p-0">
          {memberHref && (
            <Button
              variant="tertiary"
              className="rounded-[15px]"
              onPress={() => router.push(memberHref)}
            >
              회원 상세 보기
            </Button>
          )}
          {agreement && (
            <Button
              variant="secondary"
              className="rounded-[15px]"
              onPress={onPdf}
            >
              협약서 PDF 보기
            </Button>
          )}
        </Modal.Footer>
      )}
    </>
  );
}

function Signer({ doc }: { doc: SignedDocumentDetail }) {
  const s = doc.signer!;
  const src = s.signature ? mediaSrc(s.signature) : null;
  return (
    <div className="flex flex-col gap-[12px] rounded-[14px] bg-gray-50 p-[12px] sm:flex-row sm:items-start sm:gap-[20px]">
      <div className="relative flex h-[96px] w-full shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-surface sm:w-[200px]">
        {src ? (
          <Image
            src={src}
            alt={`${s.signerName ?? "서명자"} 서명`}
            fill
            sizes="220px"
            unoptimized={!isOptimizable(src)}
            className="object-contain p-[8px]"
          />
        ) : (
          <span className="text-xs text-disabled">서명 그림 없음</span>
        )}
      </div>
      <dl className="grid min-w-0 flex-1 grid-cols-[72px_minmax(0,1fr)] gap-x-[12px] gap-y-[6px] text-sm">
        <Fact label="서명자">{s.signerName}</Fact>
        <Fact label="대표자명">{s.representativeName}</Fact>
        <Fact label="회원 이름">{s.memberName}</Fact>
        <Fact label="휴대폰">{s.phone}</Fact>
        <Fact label="이메일">{s.email}</Fact>
        {doc.kind === "agreement" && <Fact label="서명 IP">{s.signedIp}</Fact>}
      </dl>
    </div>
  );
}

/** 협약서 PDF — 지금 판 문구에 그때 서명 · 매장 정보를 채운다. 담당자 정보를 지웠으면 서명란 · 대표자 · 연락처는 빈칸. */
function AgreementPdf({
  doc,
  onBack,
}: {
  doc: SignedDocumentDetail;
  onBack: () => void;
}) {
  const s = doc.signer;
  const signature: SignatureRecord | null = s?.signature
    ? {
        name: s.signerName ?? "",
        role: (doc.signerRole as Role | null) ?? "representative",
        src: mediaSrc(s.signature),
        signedAt: doc.signedAt,
        docNo: doc.docNo,
        requestedAt: doc.requestedAt,
        startedAt: doc.startedAt,
      }
    : null;
  const party: AgreementParty = {
    businessName: doc.businessName,
    businessNo: doc.businessNo,
    representative: s?.representativeName ?? null,
    address: doc.businessAddress,
    storeName: doc.storeName,
    contact: s?.phone ?? null,
  };
  const fileName = `${[doc.businessName || doc.storeName || "상호미입력", doc.docNo || doc.partnerCode || doc.id.slice(0, 8)]
    .map((t) => t.replace(/[\\/:*?"<>|\s_]+/g, "").slice(0, 40))
    .join("_")}.pdf`;
  const pdf = useDownloadAgreementPdf(signature, fileName, party);
  const versionDiffers = !!doc.version && doc.version !== AGREEMENT.version;

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Button
          variant="ghost"
          size="sm"
          onPress={onBack}
          className="-ml-[8px] w-fit gap-[2px] px-[8px] text-disabled"
        >
          <ChevronLeft className="size-[16px]" />
          문서 정보
        </Button>
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
          협약서 PDF
        </Modal.Heading>
        <p className="text-sm text-disabled">
          {doc.businessName || doc.storeName || "제휴사"}
          {doc.partnerCode ? ` · ${doc.partnerCode}` : ""} ·{" "}
          {dotDateTime(doc.signedAt)} 체결
        </p>
      </Modal.Header>
      {(versionDiffers || !signature) && (
        <p className="text-xs text-warning">
          {versionDiffers &&
            `v${doc.version}에 서명했어요. PDF는 지금 판(v${AGREEMENT.version}) 문구라 서명한 내용과 달라요. `}
          {!signature && "담당자 정보를 지워 서명란 · 대표자 · 연락처는 비어 있어요."}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-[12px] border border-stroke">
        <AgreementPdfViewer
          signature={signature}
          party={party}
          stickyToolbar
          className="rounded-[12px] shadow-none"
        />
      </div>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          isPending={pdf.pending}
          onPress={pdf.download}
          className="rounded-[15px]"
        >
          <Download className="size-[14px]" />
          다운로드
        </Button>
      </div>
    </>
  );
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-[8px]">
      <div className="flex items-baseline justify-between gap-[12px]">
        <h3 className="text-sm font-bold text-black">{title}</h3>
        {note && <span className="text-xs text-disabled">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Facts({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-[12px] gap-y-[8px] rounded-[14px] bg-gray-50 px-[16px] py-[14px] text-sm">
      {children}
    </dl>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-disabled">{label}</dt>
      <dd className="min-w-0 break-words text-black">{children || NONE}</dd>
    </>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-[14px] bg-gray-50 px-[16px] py-[18px] text-center text-sm text-disabled">
      {children}
    </p>
  );
}
