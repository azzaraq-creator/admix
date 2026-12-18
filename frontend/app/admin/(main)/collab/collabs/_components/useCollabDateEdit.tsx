"use client";

import { useQueryClient } from "@tanstack/react-query";

import { useSaveCollab } from "@/hooks/adminCollab";
import { contractKeys } from "@/hooks/collabContract";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { roundNo } from "@/lib/collabPlan";
import type { AdminCollabDetail, AdminCollabPayload } from "@/lib/partners";

import { DateEditButton, useDateDialog, type DateDialogOptions } from "../../_components/useDateDialog";
import { defaultDueDate } from "./RecruitControl";

/*
 * 콜라보 상세에서 일정 날짜를 바로 고친다 — 수정 화면까지 가지 않고 값 옆 연필로.
 * 서버(collab_service 날짜 확인)와 같은 순서를 창에서 먼저 막는다: 모집 시작 ≤ 마감 < 설치 ≤ 콜라보 시작 ≤ 끝 ≤ 철수, 확정 기한 ≥ 모집 마감.
 */

export type CollabDateKind = "recruit" | "confirmDue" | "install" | "period" | "removal";

const md = (d: string) => d.slice(5).replace("-", ".");

export function useCollabDateEdit(c: AdminCollabDetail) {
  const save = useSaveCollab();
  const qc = useQueryClient();
  const { success, error } = useSonner();
  const { ask, dateDialog } = useDateDialog();
  // 확정 기한을 따로 정하지 않았으면 서버 기본값(모집 마감 4일 뒤 · 설치 전날까지)이 화면 값.
  const due = c.confirmDue
    ? dotDateTime(c.confirmDue).slice(0, 10).replaceAll(".", "-")
    : defaultDueDate(c.recruitEnd, c.installDate);

  const OPTIONS: Record<CollabDateKind, DateDialogOptions & { toPayload: (v: Record<string, string>) => AdminCollabPayload }> = {
    recruit: {
      title: "모집 기간 고치기",
      fields: [
        { key: "start", label: "모집 시작", value: c.recruitStart },
        { key: "end", label: "모집 마감", value: c.recruitEnd },
      ],
      validate: (v) =>
        v.start > v.end
          ? "모집 마감이 모집 시작보다 빠릅니다."
          : v.end >= c.installDate
            ? `모집 마감은 설치일(${md(c.installDate)})보다 앞이어야 합니다.`
            : c.confirmDue && v.end > due
              ? `확정 기한(${md(due)})보다 늦습니다. 확정 기한을 먼저 늘려 주시기 바랍니다.`
              : null,
      toPayload: (v) => ({ recruit_start: v.start, recruit_end: v.end }),
    },
    confirmDue: {
      title: "최종 확정 기한 고치기",
      description: "그날 밤 12시까지 매장이 확정할 수 있습니다.",
      fields: [{ key: "due", label: "최종 확정 기한", value: due, min: c.recruitEnd }],
      toPayload: (v) => ({ confirm_due: v.due }),
    },
    install: {
      title: "설치일 고치기",
      fields: [{ key: "install", label: "설치일", value: c.installDate, max: c.startDate }],
      validate: (v) =>
        v.install <= c.recruitEnd ? `설치일은 모집 마감(${md(c.recruitEnd)})보다 뒤여야 합니다.` : null,
      toPayload: (v) => ({ install_date: v.install }),
    },
    period: {
      title: "콜라보 기간 고치기",
      fields: [
        { key: "start", label: "콜라보 시작", value: c.startDate },
        { key: "end", label: "콜라보 끝", value: c.endDate },
      ],
      validate: (v) =>
        v.start > v.end
          ? "콜라보 끝이 시작보다 빠릅니다."
          : v.start < c.installDate
            ? `설치일(${md(c.installDate)})보다 빠릅니다. 설치일을 먼저 고쳐 주시기 바랍니다.`
            : v.end > c.removalDate
              ? `철수일(${md(c.removalDate)})보다 늦습니다. 철수일을 먼저 고쳐 주시기 바랍니다.`
              : null,
      // 시작 · 끝만 보내면 서버가 설치 · 철수를 기본값(전날 · 다음 날)으로 되돌려서, 지금 값을 같이 보낸다.
      toPayload: (v) => ({
        start_date: v.start,
        end_date: v.end,
        install_date: c.installDate,
        removal_date: c.removalDate,
      }),
    },
    removal: {
      title: "철수일 고치기",
      fields: [{ key: "removal", label: "철수일", value: c.removalDate, min: c.endDate }],
      toPayload: (v) => ({ removal_date: v.removal }),
    },
  };

  const edit = async (kind: CollabDateKind) => {
    const o = OPTIONS[kind];
    const v = await ask(o);
    if (!v) return;
    try {
      const res = await save.mutateAsync({ id: c.id, payload: o.toPayload(v) });
      // 설치일 · 기간은 계약 · 제작 목록에도 보인다.
      void qc.invalidateQueries({ queryKey: contractKeys.adminDeals() });
      void qc.invalidateQueries({ queryKey: contractKeys.adminProductionList() });
      success(
        "날짜 변경 완료",
        res.planRound != null
          ? `확정 기획안을 ${roundNo(res.planRound)}차로 바꿨습니다.`
          : undefined,
      );
    } catch (err) {
      error("변경 실패", extractApiError(err));
    }
  };

  /** 값 옆 연필 — 취소한 콜라보엔 없다. */
  const pencil = (kind: CollabDateKind, label: string) =>
    c.phase === "cancelled" ? null : (
      <DateEditButton label={label} onPress={() => void edit(kind)} isDisabled={save.isPending} className="-my-[4px]" />
    );

  return { pencil, dateDialog };
}
