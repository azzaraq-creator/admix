"use client";

import { Button } from "@heroui/react";

import {
  useDeleteParticipantPhoto,
  usePublishParticipantPhoto,
  useUploadParticipantPhoto,
} from "@/hooks/adminCollab";
import { useSonner } from "@/hooks/useSonner";
import { dotDate, dotDateTime, PHOTO_STEP_LABEL, PHOTO_STEPS } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import type { AdminCollabDetail, AdminCollabParticipant, CollabPhotoStep } from "@/lib/partners";

import { PhotoGrid } from "../../_components/PhotoGrid";

/** 단계마다 올릴 수 있는 사진 수 — 서버 COLLAB_PHOTO_MAX_PER_STEP 과 같다(107). */
const PHOTO_MAX_PER_STEP = 10;

/** 이 콜라보의 사진 단계 — 설치 + 정한 점검 회차. */
export const photoStepsOf = (c: AdminCollabDetail): CollabPhotoStep[] =>
  PHOTO_STEPS.filter((s) => s === "install" || c.checks.some((k) => k.step === s));

/** 단계 날짜 — 설치는 콜라보 설치일, 점검은 그 점검일. */
export const photoStepDate = (c: AdminCollabDetail, step: CollabPhotoStep) =>
  step === "install" ? c.installDate : (c.checks.find((k) => k.step === step)?.date ?? null);

type ParticipantPhoto = AdminCollabParticipant["photos"][number];

/**
 * 설치 · 점검 한 단계의 사진들(11-30 사용자 "설치, 점검별로 사진 여러 장") — 단계 이름 · 날짜 줄 아래 작은 사진 칸,
 * 마지막 칸이 "올리기"(여러 장을 한 번에 골라 차례로 올린다). 사진을 누르면 새 탭에서 크게.
 */
export function PhotoStepGroup({
  participantId,
  step,
  date,
  photos,
}: {
  participantId: string;
  step: CollabPhotoStep;
  date: string | null;
  photos: ParticipantPhoto[];
}) {
  const upload = useUploadParticipantPhoto();
  const remove = useDeleteParticipantPhoto();
  const publish = usePublishParticipantPhoto();
  const { success, error } = useSonner();
  const pending = photos.filter((ph) => !ph.publishedAt).length;
  const setPublished = async (photoId: string, published: boolean) => {
    try {
      await publish.mutateAsync({ photoId, published });
      success(published ? "광고주에게 공개 완료" : "공개 취소 완료");
    } catch (err) {
      error("변경 실패", extractApiError(err));
    }
  };
  return (
    <section className="flex flex-col gap-[8px]">
      <div className="flex items-baseline gap-[6px] text-xs">
        <span className="font-semibold text-black">
          {PHOTO_STEP_LABEL[step]}
        </span>
        {date && <span className="text-disabled">{dotDate(date).slice(5)}</span>}
        {photos.length > 0 && (
          <span className="text-disabled">· {photos.length}장</span>
        )}
        {pending > 0 && (
          <span className="font-semibold text-danger">· 검토 대기 {pending}장</span>
        )}
      </div>
      <PhotoGrid
        label={PHOTO_STEP_LABEL[step]}
        max={PHOTO_MAX_PER_STEP}
        photos={photos.map((ph) => {
          const by = ph.by === "admix" ? "admix" : "매장";
          return {
            id: ph.id,
            url: ph.url,
            caption: `${by} · ${dotDateTime(ph.at).slice(5)}`,
            title: `${by} · ${dotDateTime(ph.at)}`,
            badge: !ph.publishedAt && (
              <span className="rounded-[6px] bg-black/60 px-[6px] py-[2px] text-[11px] font-semibold text-white">
                검토 대기
              </span>
            ),
            // admix 사진은 올리는 순간 공개라 버튼이 없다.
            action:
              ph.by !== "cafe" ? undefined : ph.publishedAt ? (
                <Button
                  variant="ghost"
                  isDisabled={publish.isPending}
                  onPress={() => void setPublished(ph.id, false)}
                  className="h-auto min-w-0 self-start p-0 text-[11px] font-medium text-tone-4a5565 data-[hovered=true]:bg-transparent data-[hovered=true]:underline"
                >
                  공개 취소
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={publish.isPending}
                  onPress={() => void setPublished(ph.id, true)}
                  className="h-[28px] w-full min-w-0 px-[6px] text-xs font-semibold"
                >
                  광고주 공개
                </Button>
              ),
          };
        })}
        onUpload={(file) => upload.mutateAsync({ participantId, step, file })}
        onDelete={(id) => remove.mutateAsync(id)}
        deleting={remove.isPending}
      />
    </section>
  );
}
