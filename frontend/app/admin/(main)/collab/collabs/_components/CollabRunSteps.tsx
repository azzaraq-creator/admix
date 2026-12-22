"use client";

import { Button, Link as HeroLink, Modal, type ButtonProps } from "@heroui/react";
import { ChevronLeft, ChevronRight, Phone, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { AdminCollabDetail, AdminCollabParticipant, CollabPhotoStep } from "@/lib/partners";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

import { CollabSection } from "../../_components/collabUi";
import { DoneMark } from "./CollabFlow";
import { CollabRemovalButton, useEndCollab } from "./CollabRemovalDialog";
import { CollabVisitButton } from "./CollabVisitDialog";
import { PhotoStepGroup, photoStepDate, photoStepsOf } from "./PhotoStepGroup";

/** 매장을 차례로 넘기며 하는 일 — 설치 사진 올리기 · 점검 사진 검토. */
type Walk = "install" | "check";

type Step = {
  key: string;
  title: string;
  /** 지금 상태 — 몇 곳 · 몇 장. */
  status: string;
  done: boolean;
  /** 지금 할 단계면 primary 버튼. */
  action: (variant: ButtonProps["variant"]) => ReactNode;
};

const hasPhoto = (p: AdminCollabParticipant, step: CollabPhotoStep) =>
  p.photos.some((ph) => ph.step === step);

/**
 * 설치 · 진행 단계의 할 일 순서 — 설치 방문 안내 → 설치 사진 → 점검 사진 검토 → 철수 방문 안내 → 종료 → 결과 보고서.
 * 할 일 버튼을 단계 줄마다 둔다. 끝난 일은 초록 체크 상자, 끝나지 않은 첫 일이 지금 할 일(그 버튼만 보라)이고,
 * 다른 일도 누를 수 있다.
 */
export function CollabRunSteps({
  c,
  onEnded,
  onReport,
}: {
  c: AdminCollabDetail;
  onEnded: () => void;
  onReport: () => void;
}) {
  const [walk, setWalk] = useState<Walk | null>(null);
  const endCtl = useEndCollab(c, onEnded);
  const stores = c.participants.filter((p) => p.status === "confirmed");
  const n = stores.length;
  const ended = c.phase === "done";
  const checkSteps = c.checks.map((k) => k.step);

  const installVisited = stores.filter(
    (p) => p.installVisit || hasPhoto(p, "install") || p.removedAt,
  ).length;
  const installed = stores.filter((p) => hasPhoto(p, "install")).length;
  const checkTotal = n * checkSteps.length;
  const checkGot = stores.reduce(
    (sum, p) => sum + checkSteps.filter((s) => hasPhoto(p, s)).length,
    0,
  );
  const review = c.photoReview ?? 0;
  const removalVisited = stores.filter((p) => p.removalVisit || p.removedAt).length;
  const removed = stores.filter((p) => p.removedAt).length;
  const reported = c.reportFiles.length > 0 || !!c.reportNote;

  const steps: Step[] = [
    {
      key: "installVisit",
      title: "설치 방문 안내",
      status: `${installVisited}/${n}곳 안내`,
      done: ended || installVisited === n,
      action: (v) => <CollabVisitButton c={c} kind="install" label="안내 보내기" variant={v} />,
    },
    {
      key: "installPhoto",
      title: "설치 사진",
      status: `${installed}/${n}곳 올림`,
      done: ended || installed === n,
      action: (v) => (
        <Button size="sm" variant={v} onPress={() => setWalk("install")}>
          사진 올리기
        </Button>
      ),
    },
    ...(checkSteps.length
      ? [
          {
            key: "check",
            title: "점검 사진 검토",
            status: review
              ? `검토 대기 ${review}장`
              : `${checkGot}/${checkTotal}건 올림`,
            done: ended || (review === 0 && checkGot === checkTotal),
            action: (v: ButtonProps["variant"]) => (
              <Button size="sm" variant={v} onPress={() => setWalk("check")}>
                {review ? "검토하기" : "사진 보기"}
              </Button>
            ),
          },
        ]
      : []),
    {
      key: "removalVisit",
      title: "철수 방문 안내",
      status: `${removalVisited}/${n}곳 안내`,
      done: ended || removalVisited === n,
      action: (v) => <CollabVisitButton c={c} kind="removal" label="안내 보내기" variant={v} />,
    },
    {
      key: "end",
      title: "철수 · 종료",
      status: ended ? "종료" : `${removed}/${n}곳 철수`,
      done: ended,
      // 매장마다 철수한 때를 적으려면 "매장별 기록", 한 번에 끝내려면 "종료하기".
      action: (v) => (
        <>
          <CollabRemovalButton
            c={c}
            label={ended ? "철수 기록" : "매장별 기록"}
            variant="tertiary"
          />
          {endCtl.can && (
            <Button
              size="sm"
              variant={v}
              isDisabled={endCtl.pending}
              onPress={() => void endCtl.end()}
            >
              종료하기
            </Button>
          )}
        </>
      ),
    },
    {
      key: "report",
      title: "결과 보고서",
      status: reported ? "작성" : ended ? "작성 전" : "종료 후 작성",
      done: reported,
      action: (v) => (
        <Button size="sm" variant={v} isDisabled={!ended} onPress={onReport}>
          보고서 쓰기
        </Button>
      ),
    },
  ];
  const nowIndex = steps.findIndex((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <CollabSection title="할 일 순서" desc={`${doneCount}/${steps.length} 완료`}>
      <ol className="flex flex-col">
        {steps.map((s, i) => {
          const now = i === nowIndex;
          return (
            <li
              key={s.key}
              className={cn(
                "flex flex-wrap items-center gap-x-[12px] gap-y-[8px] py-[12px]",
                i > 0 && "border-t border-gray-100",
              )}
            >
              <DoneMark done={s.done} className="size-[20px]" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-[6px]">
                  <span
                    className={cn(
                      "text-[15px] leading-[22px]",
                      now ? "font-bold text-black" : "font-medium text-tone-4a5565",
                    )}
                  >
                    {s.title}
                  </span>
                  {now && <span className="sr-only">(지금 할 일)</span>}
                </span>
                <span className="text-[13px] text-disabled">{s.status}</span>
              </span>
              <span className="flex shrink-0 items-center gap-[8px]">
                {s.action(now ? "primary" : "tertiary")}
              </span>
            </li>
          );
        })}
      </ol>
      <PhotoWalkDialog c={c} walk={walk} onClose={() => setWalk(null)} />
      {endCtl.dialog}
    </CollabSection>
  );
}

function PhotoWalkDialog({
  c,
  walk,
  onClose,
}: {
  c: AdminCollabDetail;
  walk: Walk | null;
  onClose: () => void;
}) {
  return (
    <Modal.Backdrop isOpen={!!walk} onOpenChange={(v) => !v && onClose()}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label={walk === "check" ? "점검 사진 검토" : "설치 사진 올리기"}
          className="flex max-h-[90dvh] w-full max-w-[640px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          {walk && <PhotoWalk c={c} walk={walk} onClose={onClose} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * 매장을 한 곳씩 넘기며 사진을 올리거나 검토한다. 처음엔 할 일이 남은 첫 매장부터.
 * 설치는 사진이 없는 매장, 점검은 검토 대기 사진이 있는 매장이 할 일.
 */
function PhotoWalk({
  c,
  walk,
  onClose,
}: {
  c: AdminCollabDetail;
  walk: Walk;
  onClose: () => void;
}) {
  const stores = c.participants.filter((p) => p.status === "confirmed");
  const steps: CollabPhotoStep[] =
    walk === "install" ? ["install"] : photoStepsOf(c).filter((s) => s !== "install");
  const needs = (p: AdminCollabParticipant) =>
    walk === "install"
      ? !hasPhoto(p, "install")
      : p.photos.some((ph) => steps.includes(ph.step) && !ph.publishedAt);
  const [pid, setPid] = useState(() => (stores.find(needs) ?? stores[0])?.id);
  const i = Math.max(0, stores.findIndex((p) => p.id === pid));
  const p = stores[i];
  if (!p) return null;
  const left = stores.filter(needs).length;
  const last = i === stores.length - 1;

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
          {walk === "install" ? "설치 사진 올리기" : "점검 사진 검토"}
        </Modal.Heading>
        <p className="text-sm text-tone-4a5565">
          {left ? `남은 매장 ${left}곳` : "모든 매장 완료"}
        </p>
      </Modal.Header>

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-col gap-[16px] overflow-y-auto p-0 px-[4px]">
        <div className="flex flex-col gap-[2px] rounded-[12px] bg-gray-50 px-[14px] py-[12px]">
          <span className="flex items-baseline gap-[8px]">
            <span className="text-xs font-medium text-disabled">
              {i + 1}/{stores.length}
            </span>
            <span className="text-[15px] font-semibold text-black">
              {p.storeName ?? p.storeCode}
            </span>
            {!needs(p) && <span className="text-xs text-disabled">완료</span>}
          </span>
          {p.storeAddress && (
            <span className="text-xs text-disabled">{p.storeAddress}</span>
          )}
          {p.ownerPhone && (
            <HeroLink
              href={`tel:${p.ownerPhone}`}
              className="flex w-fit items-center gap-[2px] text-xs text-primary-800 no-underline"
            >
              <Phone className="size-[12px]" />
              {formatPhone(p.ownerPhone)}
            </HeroLink>
          )}
        </div>
        {steps.map((step) => (
          <PhotoStepGroup
            key={`${p.id}:${step}`}
            participantId={p.id}
            step={step}
            date={photoStepDate(c, step)}
            photos={p.photos.filter((ph) => ph.step === step)}
          />
        ))}
      </Modal.Body>

      <Modal.Footer className="flex items-center justify-between gap-[8px] p-0">
        <Button
          size="sm"
          variant="tertiary"
          isDisabled={i === 0}
          onPress={() => setPid(stores[i - 1].id)}
        >
          <ChevronLeft className="size-[16px]" />
          이전 매장
        </Button>
        {last ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            닫기
          </Button>
        ) : (
          <Button size="sm" variant="primary" onPress={() => setPid(stores[i + 1].id)}>
            다음 매장
            <ChevronRight className="size-[16px]" />
          </Button>
        )}
      </Modal.Footer>
    </>
  );
}
