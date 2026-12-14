"use client";

import { Button, Modal, Spinner } from "@heroui/react";
import type { ReactNode } from "react";

import { XIcon } from "@/components/icons";

/*
 * 프로필 화면의 작은 변경 창(비밀번호·연락받을 이메일) — HeroUI Modal.
 * 겉모양은 로그인 창(LoginModal)과 같은 admix 톤: 둥근 흰 카드, 회색 입력칸(선택·입력 중엔 흰색),
 * 보라는 확인 버튼에만. 곡률 규칙: 높이/2 - 3px (입력칸·버튼 40px → 17px).
 */

/**
 * 창 안 입력칸(HeroUI Input) — 로그인 창·매체 찾기 검색바와 같은 admix 입력칸.
 * 회색 필(gray-100 바탕·gray-200 테두리), 올리거나 입력 중이면 흰 바탕(테두리는 그대로라 흰 창 위에서도 보인다).
 * 포커스 링 대신 입력 중에는 1px 테두리가 보라색으로(잠긴 칸 제외), 잘못된 입력이면 테두리만 빨갛게.
 */
export const MODAL_INPUT_CLASS =
  "h-[40px] w-full rounded-[17px] border border-gray-200 bg-gray-100 px-[16px] text-[14px] text-gray-900 transition-colors [box-shadow:none]! max-sm:h-[36px] max-sm:rounded-[15px] max-sm:px-[14px] max-sm:text-[13px] " +
  "placeholder:text-gray-400 data-[hovered=true]:bg-surface data-[focused=true]:bg-surface focus:not-read-only:border-focus data-[invalid=true]:border-danger data-[invalid=true]:outline-none " +
  "data-[disabled=true]:bg-gray-50 data-[disabled=true]:opacity-100 data-[disabled=true]:text-gray-400";

/** 창 안 오류 문구(HeroUI FieldError). */
export const MODAL_ERROR_CLASS = "text-[12px] text-danger max-sm:text-[11px]";

export function ProfileModalShell({
  open,
  onOpenChange,
  title,
  description,
  children,
  submitLabel = "변경",
  submitVariant = "primary",
  submitDisabled = false,
  submitPending = false,
  pendingLabel,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  submitLabel?: string;
  /** 되돌리기 어려운 동작(탈퇴)은 빨간 버튼 */
  submitVariant?: "primary" | "danger";
  submitDisabled?: boolean;
  submitPending?: boolean;
  /** 처리 중 버튼 문구(없으면 submitLabel 그대로). */
  pendingLabel?: string;
  onSubmit: () => void;
}) {
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label={title}
          className="w-full max-w-[440px] gap-0 rounded-[24px] bg-surface px-[24px] pt-[28px] pb-[24px] shadow-[0px_20px_60px_-12px_rgba(47,52,66,0.28)] max-sm:px-[16px] max-sm:pt-[20px] max-sm:pb-[16px] sm:px-[32px]"
        >
          {/* 제목 줄(위 28px + 줄높이 26px)의 가운데(41px)에 X(32px)의 가운데를 맞춘다 → top 25px.
              모바일은 위 20px + 줄높이 22px → 가운데 31px, X 28px → top 17px. */}
          {/* X는 배경 없이 회색 아이콘만, 올리면 옅은 회색 원 — 로그인 창 · 유형 비교 창과 같다(11-09 사용자: "배경 원래 없지 않았나"). */}
          <Modal.CloseTrigger
            aria-label="닫기"
            className="top-[25px] right-[20px] size-[32px] rounded-[13px] max-sm:rounded-[11px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black max-sm:top-[17px] max-sm:right-[12px] max-sm:size-[28px]"
          >
            <XIcon className="size-[20px] max-sm:size-[18px]" />
          </Modal.CloseTrigger>

          <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[32px]">
            <Modal.Heading className="text-[18px] leading-[26px] font-bold text-gray-900 max-sm:text-[16px] max-sm:leading-[22px]">
              {title}
            </Modal.Heading>
            {description && (
              <div className="text-[13px] leading-[20px] text-gray-500 max-sm:text-[12px] max-sm:leading-[18px]">
                {description}
              </div>
            )}
          </Modal.Header>

          {/* Enter로도 제출되게 form으로 감싼다. */}
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!submitDisabled && !submitPending) onSubmit();
            }}
          >
            <Modal.Body className="m-0 mt-[20px] overflow-visible p-0 max-sm:mt-[16px]">
              {children}
            </Modal.Body>

            <Modal.Footer className="mt-[24px] p-0 max-sm:mt-[20px]">
              <Button
                type="submit"
                variant={submitVariant}
                fullWidth
                isDisabled={submitDisabled}
                isPending={submitPending}
                className="h-[40px] gap-[8px] rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]"
              >
                {submitPending && <Spinner size="sm" color="current" />}
                {submitPending ? (pendingLabel ?? submitLabel) : submitLabel}
              </Button>
            </Modal.Footer>
          </form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
