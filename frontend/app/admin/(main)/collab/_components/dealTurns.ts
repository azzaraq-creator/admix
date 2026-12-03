import { mdw } from "@/lib/advertiserPreview";
import type { CollabDeal } from "@/lib/collabContract";

/** 계약 · 입금에서 지금 움직일 쪽. */
export type DealWho = "admix" | "brand" | "store";
export const DEAL_WHO_LABEL: Record<DealWho, string> = {
  admix: "admix",
  brand: "광고주",
  store: "제휴사",
};

export interface DealTurn {
  who: DealWho;
  text: string;
  /** admix가 처리할 일 — 메뉴 숫자(dealsTodoCount)에 들어가는 것. 제작 중처럼 기다리는 일은 false. */
  todo: boolean;
  /** 할 일 수 — 제작 시작은 항목마다 하나. 없으면 1. */
  n?: number;
}

/** 지금 누가 무엇을 할 차례인지 — 한 콜라보에 둘 이상일 수 있다(광고주 계약서 확인 + 매장 서명 등). */
export function dealTurnsOf(d: CollabDeal): DealTurn[] {
  const out: DealTurn[] = [];
  switch (d.stage) {
    case "matching":
      out.push(
        d.participants.requested
          ? { who: "store", text: `확정 요청에 답하기 ${d.participants.requested}곳`, todo: false }
          : { who: "brand", text: "진행 확정", todo: false },
      );
      break;
    case "notice":
      // 진행 확정 뒤 — 금액 · 입금 기한을 정해 계약서와 함께 보낸다.
      out.push({ who: "admix", text: "계약서 보내기 · 금액 · 입금 기한", todo: true });
      break;
    case "contract":
      out.push(
        d.brand?.status === "submitted"
          ? {
              who: "admix",
              text: d.brand.receivedVia === "direct" ? "원본 받으면 계약서 확인" : "계약서 확인",
              todo: true,
            }
          : { who: "brand", text: "계약서 서명해 보내기", todo: false },
      );
      break;
    case "payment":
      out.push(
        d.payment.overdue
          ? { who: "admix", text: "입금 지연 · 광고주에 연락", todo: true }
          : {
              who: "brand",
              text: `${d.payment.dueDate ? `${mdw(d.payment.dueDate)}까지 ` : ""}입금`,
              todo: false,
            },
      );
      break;
    case "production":
      out.push(
        d.production.todo > 0
          ? {
              who: "admix",
              text: `제작 시작 ${d.production.todo}개`,
              todo: true,
              n: d.production.todo,
            }
          : { who: "admix", text: "제작 중", todo: false },
      );
      break;
  }
  // 보낸 뒤 매장이 바뀜 — 입금 확인 전이면 금액을 고쳐 다시 보낸다(서버 contractResend 와 같은 기준).
  if (d.stage !== "cancelled" && d.payment.storesChanged && !d.payment.paidAt)
    out.push({ who: "admix", text: "매장 바뀜 · 계약서 다시 보내기", todo: true });
  const left = d.storeCount.total - d.storeCount.signed;
  if (d.brand && d.stage !== "cancelled" && left > 0)
    out.push({ who: "store", text: `매장 계약서 서명 ${left}곳`, todo: false });
  return out;
}

/** admix가 처리할 일 수 — 콜라보 하나 기준(메뉴 숫자 dealsTodoCount 와 같은 기준). */
export const dealTodoCount = (d: CollabDeal | undefined) =>
  d
    ? dealTurnsOf(d).reduce((a, t) => a + (t.todo ? (t.n ?? 1) : 0), 0)
    : 0;
