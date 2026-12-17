"use client";

import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { buildAgreementPdf } from "@/app/(client)/partners/_components/agreementPdf";
import type {
  AgreementParty,
  Role,
  SignatureRecord,
} from "@/app/(client)/partners/_components/agreementShared";
import { StoreContractPaper } from "@/app/(client)/partners/_components/workspace/StoreContractSign";
import type { PublicStoreContract } from "@/lib/collabContract";
import { elementPdfBytes } from "@/lib/elementPdf";
import { mediaSrc } from "@/lib/media";
import { saveBlob } from "@/lib/saveBlob";
import type {
  SignedDocumentDetail,
  SignedDocumentKind,
} from "@/lib/signedDocument";
import { makeZip, uniqueName, type ZipEntry } from "@/lib/zip";

/*
 * 보관한 협약서 · 매장 계약서를 PDF 로 — 한 장이면 PDF, 여러 장이면 zip 하나.
 * 협약서는 지금 판 문구에 그때 서명 · 매장 정보를 채워 만들고(제휴사 화면과 같은 PDF),
 * 매장 계약서는 계약서 종이를 화면 밖에 그려 그대로 뜬다. 담당자 정보를 지운 문서는 서명 없이.
 */

const FILE_LABEL: Record<SignedDocumentKind, string> = {
  agreement: "협약서",
  store_contract: "매장계약서",
};

/** 파일 이름에 못 쓰는 글자 · 빈칸 · 밑줄은 빼고 40자까지(밑줄은 칸 구분에만). */
const clean = (t: string) => t.replace(/[\\/:*?"<>|\s_]+/g, "").slice(0, 40);

/** 오늘 날짜 "20261215"(한국 시각) — zip 이름에. */
const todayKst = () =>
  new Date(Date.now() + 9 * 3_600_000)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");

/** 협약서 PDF 에 넣을 서명 · 매장 측 칸. 담당자 정보를 지웠으면 서명 · 대표자 · 연락처는 빈칸. */
export function agreementPdfInput(doc: SignedDocumentDetail): {
  signature: SignatureRecord | null;
  party: AgreementParty;
} {
  const s = doc.signer;
  return {
    signature: s?.signature
      ? {
          name: s.signerName ?? "",
          role: (doc.signerRole as Role | null) ?? "representative",
          src: mediaSrc(s.signature),
          signedAt: doc.signedAt,
          docNo: doc.docNo,
          requestedAt: doc.requestedAt,
          startedAt: doc.startedAt,
        }
      : null,
    party: {
      businessName: doc.businessName,
      businessNo: doc.businessNo,
      representative: s?.representativeName ?? null,
      address: doc.businessAddress,
      storeName: doc.storeName,
      contact: s?.phone ?? null,
    },
  };
}

/** 협약서 "상호_문서번호_협약서.pdf", 매장 계약서 "매장_콜라보_매장계약서.pdf". */
export function documentFileName(doc: SignedDocumentDetail) {
  const parts =
    doc.kind === "agreement"
      ? [
          doc.businessName || doc.storeName || "상호미입력",
          doc.docNo || doc.partnerCode || doc.id.slice(0, 8),
        ]
      : [doc.storeName || "매장", doc.collabTitle || "콜라보"];
  return `${parts.map(clean).join("_")}_${FILE_LABEL[doc.kind]}.pdf`;
}

/** 보관한 매장 계약서 → 계약서 종이에 넣을 값(서명한 그대로 · 설치 · 철수일은 남기지 않음). */
function storeContractView(doc: SignedDocumentDetail): PublicStoreContract {
  const s = doc.signer;
  return {
    status: "signed",
    closed: false,
    brandName: doc.brandName ?? "",
    collabTitle: doc.collabTitle ?? "",
    installDate: null,
    startDate: doc.periodStart,
    endDate: doc.periodEnd,
    removalDate: null,
    storeName: doc.storeName ?? "",
    storeAddress: doc.storeAddress ?? "",
    signerName: s?.signerName ?? null,
    signedAt: doc.signedAt,
    signature: s?.signature ?? null,
  };
}

/** 매장 계약서 종이를 화면 밖(보이지 않는 자리)에 그려 PDF 로 뜬다. */
async function storeContractPdf(doc: SignedDocumentDetail) {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: "720px",
    pointerEvents: "none",
  });
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(<StoreContractPaper k={storeContractView(doc)} archive />),
    );
    const paper = host.firstElementChild;
    if (!(paper instanceof HTMLElement))
      throw new Error("계약서를 그리지 못했습니다.");
    await Promise.all(
      Array.from(paper.querySelectorAll("img"), (img) =>
        img.decode().catch(() => undefined),
      ),
    );
    return await elementPdfBytes(
      paper,
      documentFileName(doc).replace(/\.pdf$/, ""),
    );
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function documentPdf(doc: SignedDocumentDetail) {
  if (doc.kind === "agreement") {
    const { signature, party } = agreementPdfInput(doc);
    return (await buildAgreementPdf(signature, party)).bytes;
  }
  return storeContractPdf(doc);
}

/** 화면이 한 번 그려지게 — 여러 장을 만드는 동안 진행 숫자가 멈춰 보이지 않게. */
const yieldToPaint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => window.setTimeout(resolve, 0)),
  );

/**
 * 받은 문서를 PDF 로 만들어 내려받는다 — 한 장이면 PDF, 여러 장이면 "협약서_20261215.zip".
 * 만들지 못한 장은 건너뛰고 그 수를 돌려준다(하나도 못 만들면 오류).
 */
export async function downloadDocuments(
  docs: SignedDocumentDetail[],
  kind: SignedDocumentKind,
  onProgress?: (done: number, total: number) => void,
): Promise<{ saved: number; failed: number }> {
  const used = new Set<string>();
  const entries: ZipEntry[] = [];
  let failed = 0;
  for (const [i, doc] of docs.entries()) {
    try {
      entries.push({
        name: uniqueName(documentFileName(doc), used),
        data: await documentPdf(doc),
        date: new Date(doc.signedAt),
      });
    } catch {
      failed += 1;
    }
    onProgress?.(i + 1, docs.length);
    await yieldToPaint();
  }
  if (entries.length === 0) throw new Error("PDF를 만들지 못했습니다.");
  if (docs.length === 1) {
    saveBlob(
      new Blob([entries[0].data as BlobPart], { type: "application/pdf" }),
      entries[0].name,
    );
  } else {
    saveBlob(makeZip(entries), `${FILE_LABEL[kind]}_${todayKst()}.zip`);
  }
  return { saved: entries.length, failed };
}
