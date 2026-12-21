"use client";

import { Button, Chip, Modal } from "@heroui/react";
import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { MaskIcon } from "@/components/common/MaskIcon";
import { useAdminCollab } from "@/hooks/adminCollab";
import { useStartRecruiting } from "@/hooks/adminCollab/mutations";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import type { AdminAdvCollabRequestDetail } from "@/lib/adminCollab";
import { kstDate, mdw, mdwRange } from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";
import { confirmedScheduleOf, type PlanContent } from "@/lib/collabPlan";
import { COLLAB_PHASE_LABEL, type AdminCollabDetail } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";

import { PartnerMembersField } from "../../_components/PartnerMemberField";

/**
 * 확정 → 매장 모집 시작(101, 2026-11-26 사용자: "광고주랑 기획안 확정되면 어드민에서 바로 매장 모집 시작할 수 있게").
 * 의뢰 상세 맨 위 줄과 "콜라보 관리 → 매장 모집" 화면이 같은 흐름(확인 창 → 콜라보를 만들어 의뢰에 잇기)을 쓴다.
 * 날짜는 확정 기획안 서류 · 광고주 화면과 같은 일정(confirmedScheduleOf — 확정 다음 날 모집 공지, 영업일 · 공휴일 규칙).
 * 모집 공지 날이 이미 지났으면 오늘부터 연다. 확정 기한은 그날 밤 12시까지(서버가 시각을 맞춘다).
 */
export interface RecruitSource {
  id: string;
  /** 처음 의뢰한 때(ISO) — 일정 계산의 의뢰일 */
  createdAt: string;
  /** 광고주가 확정한 때(ISO) */
  confirmedAt: string;
  /** 광고주가 확정한 기획안(마지막 차수) 내용 */
  content: PlanContent;
}

/**
 * 모집 일정 — 누른 그날 바로 모집 시작(11-26 사용자: "시작 D-1 이게 아니라 시작 누른 순간 바로 모집 시작 … 일정도 바뀌어야").
 * 오늘을 모집 공지로 두고 모집 마감 · 검토 · 확정을 다시 센다(광고주 · 확정 기획안 화면도 모집을 열면 같은 날로 센다).
 * 설치 · 진행 · 철수는 광고주가 고른 날 그대로. late = 매장 확정이 설치 시작보다 늦어 열 수 없음.
 */
export function recruitPlanOf(src: RecruitSource) {
  const today = todayKst();
  const s = confirmedScheduleOf(
    src.content,
    kstDate(src.createdAt),
    src.confirmedAt,
    today,
  );
  return {
    recruitStart: today,
    recruitEnd: s.recruitEnd,
    confirmDue: s.confirmDue,
    installStart: s.installStart,
    startDate: s.startDate,
    endDate: s.endDate,
    removalDate: s.removalDate,
    late: s.confirmDue >= s.installStart,
  };
}

/** 며칠인지 — 시작 · 끝 날 모두 셈(11.27 ~ 12.06 = 10일). */
const daysOf = (from: string, to: string) =>
  `${Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1}일`;

/** 모집 시작 흐름 — run(의뢰)로 확인 창을 띄우고 콜라보를 만든다. 지금 여는 의뢰 id 는 pendingId. */
export function useStartRecruitingFlow(
  onStarted?: (collab: AdminCollabDetail) => void,
) {
  const start = useStartRecruiting();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();

  /** testCodes 가 있으면 테스트 콜라보(125) — 고른 회원에게만 보이고 알림도 이 회원들에게만 간다. */
  const run = async (src: RecruitSource, testCodes?: string[]) => {
    const test = !!testCodes?.length;
    const plan = recruitPlanOf(src);
    if (plan.late) {
      await alert({
        title: "지금 열면 일정이 맞지 않습니다",
        description: `오늘 모집을 시작해도 매장 확정(${mdw(plan.confirmDue)})이 설치 시작(${mdw(plan.installStart)})보다 늦습니다. 광고주와 일정을 다시 맞춰 주시기 바랍니다.`,
        confirmText: "확인",
      });
      return;
    }
    const ok = await confirm({
      title: test
        ? "테스트로 매장 모집을 시작하시겠습니까?"
        : "매장 모집을 시작하시겠습니까?",
      // 안내는 한 줄, 일정 · 매장은 이름표와 값을 줄 맞춘 회색 상자(11-26 사용자: "제휴사 매장에 바로 보여요" 빼기 ·
      // "좀 더 깔끔하게 한 눈에 보기 쉽게").
      description: (
        <span className="flex flex-col gap-[12px]">
          <span>
            {test
              ? `고른 회원(${testCodes.join(", ")})에게만 보이고, 새 콜라보 소식도 이 회원에게만 갑니다.`
              : "확정한 기획안으로 모집 공고를 엽니다."}
          </span>
          <span className="grid grid-cols-[auto_1fr] gap-x-[16px] gap-y-[8px] rounded-[10px] bg-gray-50 px-[14px] py-[12px]">
            {[
              {
                label: "모집",
                value: `${mdwRange(plan.recruitStart, plan.recruitEnd)}`,
                days: daysOf(plan.recruitStart, plan.recruitEnd),
              },
              {
                label: "진행",
                value: `${mdwRange(plan.startDate, plan.endDate)}`,
                days: daysOf(plan.startDate, plan.endDate),
              },
              {
                label: "매장",
                // 가운데 점 말고 " / "(12-01 사용자).
                value: `최소 ${src.content.minStores}곳 / 목표 ${src.content.targetStores}곳`,
              },
            ].map((row) => (
              <span key={row.label} className="contents">
                <span className="text-tone-4a5565">{row.label}</span>
                <span className="flex flex-wrap items-center gap-[6px] font-semibold text-black">
                  {row.value}
                  {/* 며칠인지는 테두리 칩으로(11-26 사용자: "Chip으로 보여줘" · "Chip에 테두리를 넣어줘"). */}
                  {row.days && (
                    <Chip
                      size="sm"
                      variant="soft"
                      className="border border-gray-200"
                    >
                      {row.days}
                    </Chip>
                  )}
                </span>
              </span>
            ))}
          </span>
        </span>
      ),
      cancelText: "취소",
      confirmText: test ? "테스트로 시작" : "모집 시작",
    });
    if (!ok) return;
    try {
      const collab = await start.mutateAsync({
        id: src.id,
        payload: {
          recruit_start: plan.recruitStart,
          recruit_end: plan.recruitEnd,
          confirm_due: plan.confirmDue,
          install_date: plan.installStart,
          removal_date: plan.removalDate,
          ...(test ? { test_partner_codes: testCodes } : {}),
        },
      });
      success(
        test ? "테스트로 매장 모집 시작 완료" : "매장 모집 시작 완료",
      );
      onStarted?.(collab);
    } catch (err) {
      await alert({
        title: "모집 시작 실패",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  return {
    run,
    pendingId: start.isPending ? (start.variables?.id ?? null) : null,
    dialog: confirmDialog,
  };
}

/** 의뢰 상세 맨 위 줄 — 아직이면 "매장 모집 시작"(열면 그 콜라보로), 열었으면 콜라보 지금 단계 + "콜라보 보기". */
export function StartRecruiting({
  doc,
  content,
  confirmedAt,
}: {
  doc: AdminAdvCollabRequestDetail;
  content: PlanContent;
  confirmedAt: string;
}) {
  const router = useRouter();
  const flow = useStartRecruitingFlow((collab) =>
    router.push(`/admin/collab/collabs/${collab.id}`),
  );
  const { data: collab } = useAdminCollab(doc.collabId ?? null);
  const [testOpen, setTestOpen] = useState(false);
  const src: RecruitSource = {
    id: doc.id,
    createdAt: doc.createdAt,
    confirmedAt,
    content,
  };

  if (doc.collabId)
    return (
      <Link
        href={`/admin/collab/collabs/${doc.collabId}`}
        className="flex items-center gap-[4px] text-sm font-semibold text-primary no-underline hover:underline"
      >
        {collab ? `${COLLAB_PHASE_LABEL[collab.phase]} · 콜라보 보기` : "콜라보 보기"}
        <ArrowRight className="size-[14px]" />
      </Link>
    );

  return (
    <>
      <span className="flex items-center gap-[8px]">
        <Button
          size="sm"
          variant="secondary"
          isDisabled={flow.pendingId === doc.id}
          onPress={() => setTestOpen(true)}
        >
          테스트로 시작
        </Button>
        <Button
          size="sm"
          variant="primary"
          isPending={flow.pendingId === doc.id}
          onPress={() => void flow.run(src)}
        >
          {/* 모집 목록의 "모집 시작"과 같은 채운 확성기(11-26 사용자: "fill-megaphone.svg로"). */}
          <MaskIcon src="/icons/fill-megaphone.svg" className="size-[16px]" />
          매장 모집 시작
        </Button>
      </span>
      <TestStartModal
        isOpen={testOpen}
        onOpenChange={setTestOpen}
        onNext={(codes) => {
          setTestOpen(false);
          void flow.run(src, codes);
        }}
      />
      {flow.dialog}
    </>
  );
}

/**
 * 테스트로 시작(125) — 받을 제휴사 회원을 고른다. 이 회원들에게만 콜라보가 보이고,
 * 새 콜라보 소식 · 확정 요청 · 계약서 · 공지 같은 메일 · 카카오톡도 이 회원들에게만 간다.
 */
function TestStartModal({
  isOpen,
  onOpenChange,
  onNext,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onNext: (codes: string[]) => void;
}) {
  const [codes, setCodes] = useState<string[]>([]);
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="테스트로 시작"
          className="flex w-full max-w-[480px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[24px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="right-[16px] top-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
            <Modal.Heading className="text-lg font-bold leading-[26px] text-black">
              테스트로 시작
            </Modal.Heading>
            <p className="text-sm text-disabled">
              고른 회원에게만 콜라보가 보이고, 메일 · 카카오톡도 이 회원에게만
              갑니다.
            </p>
          </Modal.Header>
          <PartnerMembersField
            label="받는 회원"
            value={codes}
            onChange={setCodes}
            searchHelp="테스트 콜라보를 받을 제휴사 회원을 골라 주시기 바랍니다."
          />
          <div className="flex justify-end gap-[8px]">
            <Button variant="tertiary" onPress={() => onOpenChange(false)}>
              취소
            </Button>
            <Button
              variant="primary"
              isDisabled={codes.length === 0}
              onPress={() => onNext(codes)}
            >
              다음
            </Button>
          </div>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
