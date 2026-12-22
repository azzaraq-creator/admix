"use client";

import {
  Button,
  Card,
  Checkbox,
  Chip,
  Input,
  Label,
  Popover,
  Switch,
  Tooltip,
} from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  CollabMarketingNote,
  HEROUI_CHECKBOX_SCOPE,
} from "@/app/(client)/(auth)/signup/_components/signupUi";
import {
  CircleCheckIcon,
  FileTypeIcon,
  KakaoBrandIcon,
  MailIcon,
  NaverBrandIcon,
  ProfileBadgeIcon,
  VerifiedBadgeIcon,
  XIcon,
} from "@/components/icons";
import {
  authKeys,
  useCancelBusinessRegistration,
  useDeleteBusinessCard,
  useMe,
  useUpdateProfile,
  useUploadBusinessCard,
  useUploadBusinessRegistration,
  useWithdraw,
  type MeResponse,
  type ProfileUpdatePayload,
} from "@/hooks/auth";
import { SpinningSymbol } from "@/components/common/SpinningSymbol";
import { useAlertConfirm } from "@/hooks/useAlertConfirm";
import { useSonner } from "@/hooks/useSonner";
import { API_BASE_URL } from "@/lib/api";
import { avatarColorClass } from "@/lib/avatarColor";
import { extractApiError } from "@/lib/apiError";
import { formatDate, formatDateTime } from "@/lib/date";
import {
  isSuperAccount,
  MEMBER_CATEGORIES,
  type MemberCategory,
} from "@/lib/memberCategory";
import { BIZ_LICENSE_ANCHOR, MARKETING_ANCHOR } from "@/lib/partners";
import {
  formatPhone,
  formatPhoneInput,
  isValidPhone,
  PHONE_ERROR_MESSAGE,
  PHONE_INPUT_MAX_LENGTH,
} from "@/lib/phone";
import { clearUserToken } from "@/lib/userToken";
import { cn } from "@/lib/utils";

import { CategoryChangeModal } from "./CategoryChangeModal";
import { ContactEmailChangeModal } from "./ContactEmailChangeModal";
import { PasswordChangeModal } from "./PasswordChangeModal";
import { WithdrawBlockedModal } from "./WithdrawBlockedModal";
import { WithdrawModal } from "./WithdrawModal";

/*
 * 피그마 "10_My_Profile"(admix Wireframe) 기준.
 * - 계정 정보: 가입 시 확인된 값(읽기 전용).
 * - 회원 정보: 이름·전화번호·회사 이름은 "수정"을 눌러 그 자리에서 고치고, 사업자등록증 파일과
 *   마케팅 수신 동의까지 모아 아래 "저장하기"로 한 번에 저장한다. 연락받을 이메일·비밀번호는
 *   인증이 필요해 기존 모달로 바꾼다.
 * - 담당자 정보(광고주만, 11-09 사용자): 회원 정보 아래 — 이름 · 직함 · 소속팀 · 명함. 따로 "저장하기".
 *   브랜드 사진은 콜라보 "내 브랜드"(브랜드 여러 개)로 옮겨 여기서 뺐다.
 * 겉모양은 admix 톤 — 연회색 바탕 위 둥근 흰 카드, 검색바와 같은 회색 입력칸(선택·수정 중엔 흰색),
 * 보라는 강조(아바타·저장하기·스위치·상태)에만 쓴다. 문구는 "~어요" 말투.
 * 곡률 규칙: 높이/2 - 3px (입력칸·큰 버튼 40px → 17px, 작은 버튼 32px → 13px).
 */

type EditableKey = "name" | "phone" | "company_name";

/** admix 내 정보(/profile)의 마케팅 동의 설명 — 콜라보는 CollabMarketingNote(조금 더 진한 글자). */
const ADMIX_MARKETING_DESC =
  "새로운 매체와 프로모션 소식을 이메일로 받아볼 수 있습니다.";

const FIELD_LABEL: Record<EditableKey, string> = {
  name: "이름",
  phone: "전화번호",
  company_name: "회사 이름",
};

type ChipColor = "default" | "accent" | "success" | "warning" | "danger";

// 회원 유형마다 배지 색을 달리한다.
const CATEGORY_COLOR: Record<MemberCategory, ChipColor> = {
  advertiser: "accent",
  agency: "success",
  media_owner: "warning",
  general: "default",
  partner: "danger",
};

/** 파일 상태 — 저장 대기(아직 안 올림)·검토 중·인증 완료·인증 반려. */
type FileStatus = "waiting" | "reviewing" | "verified" | "rejected";

const BIZ_BADGE: Record<string, { label: string; status: FileStatus }> = {
  reviewing: { label: "검토 중", status: "reviewing" },
  verified: { label: "인증 완료", status: "verified" },
  rejected: { label: "인증 반려", status: "rejected" },
};

/** 가입 방법 아이콘 — 이메일 가입은 봉투, 카카오·네이버 가입은 각 브랜드 로고(브랜드 색 원). */
function SignupMethodIcon({ provider }: { provider: string | null }) {
  const circle =
    "flex size-[18px] shrink-0 items-center justify-center rounded-full";
  if (provider === "kakao")
    return (
      <span
        role="img"
        aria-label="카카오 가입"
        className={cn(circle, "bg-[#FEE500]")}
      >
        <KakaoBrandIcon className="size-[11px] text-[#3c1e1e]" />
      </span>
    );
  if (provider === "naver")
    return (
      <span
        role="img"
        aria-label="네이버 가입"
        className={cn(circle, "bg-[#03C75A]")}
      >
        <NaverBrandIcon className="size-[9px] text-white" />
      </span>
    );
  return (
    <span
      role="img"
      aria-label="이메일 가입"
      className={cn(circle, "bg-gray-100")}
    >
      <MailIcon className="size-[11px] text-gray-500" />
    </span>
  );
}

const SNS_LABEL: Record<string, string> = { kakao: "카카오", naver: "네이버" };

/** 백엔드 LICENSE_ALLOWED_EXTENSIONS / LICENSE_MAX_UPLOAD_SIZE 와 같다. */
const FILE_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg"];
const FILE_ACCEPT = "application/pdf,image/png,image/jpeg";
const MAX_FILE_SIZE = 10 * 1024 * 1024;

// 버튼은 HeroUI 기본 모양 그대로 — 높이와 곡률(높이/2 - 3px)만 정한다.
const UPLOAD_BUTTON =
  "h-[32px] min-w-0 shrink-0 rounded-[13px] max-sm:h-[30px] max-sm:rounded-[12px]";
// "수정"과 X(취소)가 같은 자리에서 바뀌므로 폭을 고정해 입력칸 폭이 흔들리지 않게 한다.
const EDIT_TOGGLE_WIDTH = "w-[56px] px-0";
// 입력칸 옆 버튼은 입력칸(40px)과 높이·곡률을 맞춘다. 모바일은 입력칸이 36px이라 같이 줄인다.
const FIELD_BUTTON =
  "h-[40px] min-w-0 shrink-0 rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]";
const FOOTER_BUTTON =
  "h-[40px] rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]";

/** 작은 배지 — HeroUI Chip(soft). */
function Badge({
  children,
  color = "default",
}: {
  children: ReactNode;
  color?: ChipColor;
}) {
  return (
    // 높이는 옆 사업자 인증 배지 아이콘(22px)과 맞춘다.
    <Chip
      size="sm"
      variant="soft"
      color={color}
      className="h-[22px] shrink-0 py-0"
    >
      {children}
    </Chip>
  );
}

/** 번지는 점 — 기다리는 상태(저장 대기·검토 중)를 보인다. */
function PulseDot({ ring, dot }: { ring: string; dot: string }) {
  return (
    <span aria-hidden className="relative flex size-[6px]">
      <span
        className={cn(
          "absolute inline-flex size-full animate-ping rounded-full opacity-75 [animation-duration:1.6s]",
          ring,
        )}
      />
      <span
        className={cn("relative inline-flex size-[6px] rounded-full", dot)}
      />
    </span>
  );
}

/**
 * 파일 상태 배지 — 칸·테두리 없이 아이콘과 글자만 보인다. 옆 휴지통 버튼(32px)과 높이를 맞춘다.
 * 기다리는 상태는 번지는 점(저장 대기 회색, 검토 중 노랑), 끝난 상태는 아이콘(인증 완료 초록 체크,
 * 인증 반려 빨간 X)으로 구분한다.
 */
function StatusBadge({
  status,
  children,
}: {
  status: FileStatus;
  children: ReactNode;
}) {
  const icon = {
    waiting: <PulseDot ring="bg-gray-300" dot="bg-gray-400" />,
    reviewing: <PulseDot ring="bg-[#fbbf24]" dot="bg-[#f59e0b]" />,
    verified: <CircleCheckIcon aria-hidden className="size-[14px]" />,
    rejected: (
      <span
        aria-hidden
        className="flex size-[14px] items-center justify-center rounded-full bg-current"
      >
        <XIcon className="size-[9px] text-white" />
      </span>
    ),
  }[status];
  return (
    <Chip
      size="sm"
      variant="soft"
      className={cn(
        "h-[32px] shrink-0 gap-[6px] bg-transparent px-[4px]",
        status === "verified"
          ? "text-[#16a34a]"
          : status === "rejected"
            ? "text-[#dc2626]"
            : "text-gray-600",
      )}
    >
      {icon}
      <Chip.Label>{children}</Chip.Label>
    </Chip>
  );
}

function SectionCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Card
      data-profile-card
      className="w-full gap-0 rounded-[20px] border border-gray-200 bg-surface px-[16px] pt-[16px] pb-[4px] shadow-none sm:px-[28px] sm:pt-[24px] sm:pb-[8px]"
    >
      <h2 className="pb-[10px] text-[15px] leading-[20px] font-bold text-gray-900 sm:pb-[12px] sm:text-[17px] sm:leading-[24px]">
        {title}
      </h2>
      {children}
    </Card>
  );
}

/** 한 줄 항목 — 왼쪽 150px 이름, 오른쪽 내용. 좁은 화면에선 위아래로 쌓는다. */
function Field({
  id,
  label,
  children,
  alignTop,
  required,
}: {
  /** 주소 끝 #id 로 열면 이 칸으로 스크롤. */
  id?: string;
  label: string;
  children: ReactNode;
  alignTop?: boolean;
  required?: boolean;
}) {
  return (
    <div
      id={id}
      className={cn(
        "flex flex-col gap-[6px] border-t border-gray-100 py-[12px] sm:flex-row sm:gap-[16px] sm:py-[16px]",
        alignTop ? "sm:items-start" : "sm:items-center",
      )}
    >
      <p
        className={cn(
          "shrink-0 text-[12px] font-medium text-gray-500 sm:w-[140px] sm:text-[13px]",
          alignTop && "sm:pt-[12px]",
        )}
      >
        {label}
        {required && (
          <span className="ml-[4px] font-bold text-[#e23535]">*</span>
        )}
      </p>
      <div className="flex min-w-0 flex-1 items-center gap-[8px]">
        {children}
      </div>
    </div>
  );
}

export function ProfileView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const updateProfile = useUpdateProfile();
  const uploadBiz = useUploadBusinessRegistration();
  const cancelBiz = useCancelBusinessRegistration();
  const withdraw = useWithdraw();
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  // 협약이 유지 중인 제휴사 회원은 탈퇴 창 대신 협약 해지 안내.
  const [withdrawBlocked, setWithdrawBlocked] = useState(false);
  const { confirm, confirmDialog } = useAlertConfirm();
  const { success, error: toastError } = useSonner();

  const [modal, setModal] = useState<"password" | "email" | "category" | null>(
    null,
  );

  // 저장 전 고친 값(수정 중인 항목만 담긴다). 저장하거나 취소하면 비운다.
  const [drafts, setDrafts] = useState<Partial<Record<EditableKey, string>>>(
    {},
  );
  const [marketingDraft, setMarketingDraft] = useState<boolean | null>(null);
  const [channelDraft, setChannelDraft] = useState<{
    sms: boolean;
    email: boolean;
  } | null>(null);
  const [marketingError, setMarketingError] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRefs = useRef<Partial<Record<EditableKey, HTMLInputElement>>>({});

  const snsProvider = me?.sns_provider ?? null;
  const saved: Record<EditableKey, string> = {
    name: me?.name?.trim() ?? "",
    phone: me?.phone ?? "",
    company_name: me?.company_name ?? "",
  };
  const savedMarketing = me?.marketing_consent ?? false;
  const marketing = marketingDraft ?? savedMarketing;
  // 콜라보 내 정보(/partners/profile)에서만 — 새 콜라보 알림 설명 + 받을 방법(카카오톡 · 이메일, 둘 다 가능) 체크박스(11-12 사용자).
  // admix 내 정보(/profile)는 예전 그대로(방법 없이 동의만 켜면 서버가 둘 다로 본다).
  const pathname = usePathname();
  const collab = pathname?.startsWith("/partners") ?? false;
  // 받을 방법 고르기는 제휴사만 — 카카오톡은 제휴사에게만 보내고, 다른 회원은 이메일로만 받는다(서버도 이메일만 켠다).
  const pickChannels = collab && me?.member_category === "partner";
  const savedChannels = {
    sms: me?.marketing_sms ?? false,
    email: me?.marketing_email ?? false,
  };
  const channels = channelDraft ?? savedChannels;
  // 받을 방법은 동의가 켜져 있을 때만 저장한다.
  const channelsChanged =
    pickChannels &&
    marketing &&
    (channels.sms !== savedChannels.sms ||
      channels.email !== savedChannels.email);

  const category = MEMBER_CATEGORIES.find(
    (c) => c.value === me?.member_category,
  );
  // 일반 회원은 사업자가 아니라 사업자등록증 항목을 숨긴다.
  const isGeneral = me?.member_category === "general";
  const bizReg = me?.business_registration ?? null;
  const bizStatus = bizReg?.status ?? "unregistered";
  const bizFileUrl = bizReg?.license_file_url
    ? `${API_BASE_URL}${bizReg.license_file_url}`
    : null;

  // 주소 끝이 #biz-license · #marketing 이면 회원 정보를 받은 뒤 그 칸 가운데로 스크롤한다(위 띠 · 아래 탭 바에 가리지 않게).
  const loaded = Boolean(me);
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (!loaded || (anchor !== BIZ_LICENSE_ANCHOR && anchor !== MARKETING_ANCHOR))
      return;
    const frame = requestAnimationFrame(() =>
      document
        .getElementById(anchor)
        ?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [loaded]);

  const changedFields = (Object.keys(drafts) as EditableKey[]).filter(
    (key) => (drafts[key] ?? "").trim() !== saved[key],
  );
  const dirty =
    changedFields.length > 0 ||
    (marketingDraft !== null && marketingDraft !== savedMarketing) ||
    channelsChanged ||
    pendingFile !== null;
  const saving = updateProfile.isPending || uploadBiz.isPending;

  // 동의를 켤 때 고른 방법이 없으면 둘 다 골라 둔다(콜라보) — 하나만 받고 싶으면 끄면 된다.
  const toggleMarketing = (on: boolean) => {
    setMarketingDraft(on);
    setMarketingError(null);
    if (pickChannels && on && !channels.sms && !channels.email)
      setChannelDraft({ sms: true, email: true });
  };
  const toggleChannel = (key: "sms" | "email", on: boolean) => {
    setChannelDraft({ ...channels, [key]: on });
    setMarketingError(null);
  };

  const startEdit = (key: EditableKey) => {
    setDrafts((prev) => ({
      ...prev,
      [key]:
        prev[key] ??
        (key === "phone" ? saved.phone.replace(/\D/g, "") : saved[key]),
    }));
    // 읽기 전용이 풀린 뒤 바로 입력할 수 있게 포커스를 옮긴다.
    requestAnimationFrame(() => inputRefs.current[key]?.focus());
  };

  const cancelEdit = (key: EditableKey) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (key === "phone") setPhoneError(null);
  };

  const resetAll = () => {
    setDrafts({});
    setMarketingDraft(null);
    setChannelDraft(null);
    setMarketingError(null);
    setPendingFile(null);
    setFileError(null);
    setPhoneError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const pickFile = (file: File | null) => {
    if (!file) return;
    // 끌어다 놓은 파일은 MIME이 비어 있을 수 있어 확장자로 확인한다.
    const name = file.name.toLowerCase();
    if (!FILE_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      setFileError("PDF, PNG, JPG 파일만 업로드할 수 있습니다.");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setFileError("파일 크기는 10MB 이하만 가능합니다.");
      return;
    }
    setFileError(null);
    setPendingFile(file);
  };

  const handleSave = async () => {
    const payload: {
      name?: string;
      phone?: string;
      company_name?: string;
      marketing_consent?: boolean;
      marketing_sms?: boolean;
      marketing_email?: boolean;
    } = {};
    for (const key of changedFields) payload[key] = (drafts[key] ?? "").trim();
    if (payload.phone !== undefined && !isValidPhone(payload.phone)) {
      setPhoneError(PHONE_ERROR_MESSAGE);
      return;
    }
    if (pickChannels && marketing && !channels.sms && !channels.email) {
      setMarketingError("카카오톡이나 이메일 중 하나는 골라 주시기 바랍니다.");
      return;
    }
    if (marketingDraft !== null && marketingDraft !== savedMarketing)
      payload.marketing_consent = marketingDraft;
    if (channelsChanged) {
      payload.marketing_sms = channels.sms;
      payload.marketing_email = channels.email;
    }

    // 토스트 둘째 줄에 무엇이 바뀌었는지 적는다(예: "이름, 전화번호, 마케팅 정보 수신 동의").
    const savedItems = [
      ...changedFields.map((key) => FIELD_LABEL[key]),
      ...(payload.marketing_consent === undefined
        ? []
        : [
            payload.marketing_consent
              ? "마케팅 정보 수신 동의"
              : "마케팅 정보 수신 동의 철회",
          ]),
      // 동의는 그대로 두고 받을 방법만 바꿨을 때.
      ...(channelsChanged && payload.marketing_consent === undefined
        ? ["마케팅 정보 받을 방법"]
        : []),
      ...(pendingFile ? ["사업자등록증(검토 요청)"] : []),
    ];

    try {
      if (Object.keys(payload).length > 0)
        await updateProfile.mutateAsync(payload);
      if (pendingFile) await uploadBiz.mutateAsync(pendingFile);
      await queryClient.invalidateQueries({ queryKey: authKeys.me });
      resetAll();
      success("회원 정보 저장 완료", savedItems.join(", "));
    } catch (caught) {
      const status = (caught as { response?: { status?: number } })?.response
        ?.status;
      if (status === 409) setPhoneError("이미 사용 중인 전화번호입니다.");
      else
        toastError(
          "회원 정보 저장 실패",
          extractApiError(caught, "잠시 후 다시 시도해 주시기 바랍니다."),
        );
    }
  };

  const handleCancelBiz = async () => {
    const ok = await confirm({
      title: "사업자등록증을 삭제하시겠습니까?",
      description: (
        <p>
          검토가 취소되고 업로드한 파일이 삭제됩니다.
          <br />
          다시 등록해야 합니다.
        </p>
      ),
      confirmText: "삭제",
      destructive: true,
    });
    if (!ok) return;
    try {
      await cancelBiz.mutateAsync();
    } catch {
      await confirm({
        title: "삭제에 실패했습니다.",
        description: "잠시 후 다시 시도해 주시기 바랍니다.",
        alertOnly: true,
      });
    }
  };

  const handleWithdraw = async (body: { reason?: string }) => {
    try {
      const { dueDate } = await withdraw.mutateAsync(body);
      setWithdrawOpen(false);
      const [, m, d] = dueDate.split("-").map(Number);
      success(
        "탈퇴 신청 완료",
        `${m}월 ${d}일 전에 로그인하면 복구됩니다.`,
      );
      clearUserToken();
      queryClient.removeQueries({ queryKey: authKeys.me });
      router.push("/");
    } catch (caught) {
      await confirm({
        title: "회원 탈퇴에 실패했습니다.",
        description: extractApiError(
          caught,
          "잠시 후 다시 시도해 주시기 바랍니다.",
        ),
        alertOnly: true,
      });
    }
  };

  /** 이름·전화번호·회사 이름 — 평소엔 읽기 전용, "수정"을 누르면 그 자리에서 고친다. */
  const editableField = (
    key: EditableKey,
    label: string,
    options?: { numeric?: boolean; placeholder?: string; required?: boolean },
  ) => {
    const editing = drafts[key] !== undefined;
    // 전화번호는 숫자만 담아 두고, 보여 줄 때만 '-'를 넣는다(입력 중에도 자릿수에 맞춰 바로).
    const value =
      key === "phone"
        ? editing
          ? formatPhoneInput(drafts.phone ?? "")
          : formatPhone(saved.phone)
        : editing
          ? (drafts[key] ?? "")
          : saved[key];
    const invalid = key === "phone" && !!phoneError;
    return (
      // 오류 문구가 붙으면 칸이 아래로 길어진다 — 이름 · 버튼을 입력칸 높이에 맞춰 위에 붙인다.
      <Field label={label} required={options?.required} alignTop={invalid}>
        <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
          <Input
            ref={(el) => {
              if (el) inputRefs.current[key] = el;
            }}
            aria-label={label}
            value={value}
            readOnly={!editing}
            placeholder={options?.placeholder ?? "미입력"}
            inputMode={options?.numeric ? "numeric" : undefined}
            maxLength={key === "phone" ? PHONE_INPUT_MAX_LENGTH : undefined}
            onChange={(event) => {
              const next =
                key === "phone"
                  ? formatPhoneInput(event.target.value).replace(/\D/g, "")
                  : event.target.value;
              setDrafts((prev) => ({ ...prev, [key]: next }));
              if (key === "phone") setPhoneError(null);
            }}
            aria-invalid={invalid || undefined}
            // 읽기 전용일 땐 HeroUI secondary(회색 칸), 고치는 중엔 기본(primary).
            variant={editing ? "primary" : "secondary"}
            fullWidth
            className="h-[40px] rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]"
          />
          {invalid && (
            <p className="text-[12px] text-danger max-sm:text-[11px]">
              {phoneError}
            </p>
          )}
        </div>
        {/* 고치는 중엔 같은 자리에 X(취소) — 이 항목만 저장된 값으로 되돌린다. */}
        {editing ? (
          <Button
            isIconOnly
            variant="outline"
            aria-label={`${label} 수정 취소`}
            onPress={() => cancelEdit(key)}
            className={cn(FIELD_BUTTON, EDIT_TOGGLE_WIDTH, invalid && "self-start")}
          >
            <XIcon className="size-[16px]" />
          </Button>
        ) : (
          <Button
            variant="outline"
            onPress={() => startEdit(key)}
            className={cn(FIELD_BUTTON, EDIT_TOGGLE_WIDTH)}
          >
            수정
          </Button>
        )}
      </Field>
    );
  };

  // 회원 정보를 불러오기 전이나 로그아웃 직후(캐시가 비워진 뒤 홈으로 넘어가기 전)엔
  // 가입 방법을 몰라 아바타가 기본 보라로 잠깐 보인다. 그동안은 로딩만 보여 준다.
  if (!me) {
    return (
      <div
        data-profile-page
        className="flex min-h-full items-center justify-center bg-gray-50"
      >
        <SpinningSymbol className="size-[40px]" />
      </div>
    );
  }

  return (
    // data-profile-page · data-profile-card — 새 UI는 바탕을 비우고 이 회색을 카드에 칠한다(ui-next.css).
    <div data-profile-page className="min-h-full bg-gray-50">
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-[12px] px-[16px] py-[16px] sm:gap-[16px] sm:px-[24px] sm:pt-[56px] sm:pb-[64px]">
        <header className="flex flex-col gap-[4px] pb-[4px] sm:gap-[6px] sm:pb-[8px]">
          <h1 className="text-[20px] leading-[28px] font-bold text-gray-900 sm:text-[26px] sm:leading-[34px]">
            회원 정보
          </h1>
          <p className="text-[12px] text-gray-500 sm:text-[14px]">
            계정과 회원 정보를 확인하고 바꿀 수 있습니다.
          </p>
        </header>

        {/* 계정 정보 — 가입 때 정해진 값(읽기 전용)을 프로필 카드로 보여 준다. */}
        <Card
          data-profile-card
          className="w-full gap-0 rounded-[20px] border border-gray-200 bg-surface p-[16px] shadow-none sm:p-[28px]"
        >
          <div className="flex items-center gap-[12px] sm:gap-[20px]">
            <ProfileBadgeIcon
              aria-hidden
              className={cn(
                "size-[48px] shrink-0 sm:size-[68px]",
                avatarColorClass(snsProvider),
              )}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-[4px] sm:gap-[6px]">
              <div className="flex min-w-0 flex-wrap items-center gap-[6px] sm:gap-[8px]">
                <p className="truncate text-[15px] leading-[20px] font-bold text-gray-900 sm:text-[20px] sm:leading-[28px]">
                  {saved.name || "이름 미입력"}
                </p>
                <Badge
                  color={category ? CATEGORY_COLOR[category.value] : "default"}
                >
                  {category?.label ?? "-"}
                </Badge>
                {/* 회원 유형은 가입 후에도 언제든 직접 바꾼다. 슈퍼 계정은 유형마다 계정이 따로라 계정 전환으로만. */}
                {!isSuperAccount(me) && (
                  <Button
                    variant="ghost"
                    onPress={() => setModal("category")}
                    className="h-auto shrink-0 transform-none bg-transparent px-0 text-[12px] leading-[inherit] font-semibold text-primary underline-offset-2 hover:underline"
                  >
                    유형 변경
                  </Button>
                )}
                {/* 사업자 인증 완료 — 초록 인증 배지 아이콘만 두고 설명은 툴팁으로. 키보드로도 열리게 포커스를 받는다.
                    터치 기기(모바일)는 hover가 없어 툴팁이 뜨지 않으므로, 눌러서 여는 팝오버로 대신한다. */}
                {bizStatus === "verified" && (
                  <>
                    <Tooltip delay={0}>
                      <Tooltip.Trigger
                        tabIndex={0}
                        aria-label="사업자 인증 완료"
                        className="flex shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#16a34a]/40 max-sm:hidden"
                      >
                        <VerifiedBadgeIcon className="size-[22px] text-[#16a34a]" />
                      </Tooltip.Trigger>
                      <Tooltip.Content>사업자 인증 완료</Tooltip.Content>
                    </Tooltip>
                    <Popover>
                      <Button
                        isIconOnly
                        variant="ghost"
                        aria-label="사업자 인증 완료"
                        className="size-[18px] min-w-0 shrink-0 rounded-[6px] p-0 data-[hovered=true]:bg-transparent sm:hidden"
                      >
                        <VerifiedBadgeIcon className="m-0 size-[18px] text-[#16a34a]" />
                      </Button>
                      <Popover.Content
                        placement="top"
                        className="rounded-[12px]"
                      >
                        <Popover.Dialog className="px-[10px] py-[6px] text-[12px] font-medium text-gray-900">
                          사업자 인증 완료
                        </Popover.Dialog>
                      </Popover.Content>
                    </Popover>
                  </>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-[6px]">
                <SignupMethodIcon provider={snsProvider} />
                <p className="min-w-0 truncate text-[13px] leading-[18px] text-gray-600 sm:text-[14px] sm:leading-[24px]">
                  {me?.login_id ?? "-"}
                </p>
              </div>
              {me?.created_at && (
                <p className="text-[11px] leading-[16px] text-gray-400 sm:text-[12px] sm:leading-[24px]">
                  {formatDate(me.created_at)} 가입
                </p>
              )}
            </div>
          </div>
        </Card>

        <SectionCard title="회원 정보">
          <Field label="연락받을 이메일" required>
            <Input
              aria-label="연락받을 이메일"
              value={me?.email ?? ""}
              readOnly
              variant="secondary"
              fullWidth
              className="h-[40px] rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]"
            />
            {/* 이메일 가입 계정은 연락받을 이메일 = 가입 아이디라 변경 불가. SNS 계정만 인증 후 변경. */}
            {snsProvider && (
              <Button
                variant="outline"
                onPress={() => setModal("email")}
                className={cn(FIELD_BUTTON, EDIT_TOGGLE_WIDTH)}
              >
                수정
              </Button>
            )}
          </Field>

          {editableField("name", "이름", { required: true })}

          {/* SNS 로그인 계정은 비밀번호가 없어 안내만 보여 주고 변경 버튼은 숨긴다. */}
          <Field label="비밀번호">
            <Input
              aria-label="비밀번호"
              value={snsProvider ? "" : "••••••••"}
              placeholder={
                snsProvider
                  ? `${SNS_LABEL[snsProvider] ?? "SNS"} 로그인 계정은 비밀번호 없음`
                  : undefined
              }
              readOnly
              variant="secondary"
              fullWidth
              className="h-[40px] rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]"
            />
            {!snsProvider && (
              <Button
                variant="outline"
                onPress={() => setModal("password")}
                className={FIELD_BUTTON}
              >
                비밀번호 변경
              </Button>
            )}
          </Field>

          {editableField("phone", "전화번호", {
            numeric: true,
            placeholder: "숫자만 입력",
            required: true,
          })}
          {editableField("company_name", "회사 이름")}

          {!isGeneral && (
            <Field id={BIZ_LICENSE_ANCHOR} label="사업자등록증" alignTop>
              <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={FILE_ACCEPT}
                  className="hidden"
                  onChange={(event) =>
                    pickFile(event.target.files?.[0] ?? null)
                  }
                />
                {/* 끌어다 놓거나 "파일 선택"으로 고른다. 고른 파일은 "저장하기" 때 올라간다. */}
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    pickFile(event.dataTransfer.files?.[0] ?? null);
                  }}
                  className={cn(
                    "flex w-full flex-col items-center gap-[4px] rounded-[18px] border border-dashed px-[14px] py-[16px] text-center transition-colors sm:gap-[6px] sm:px-[20px] sm:py-[22px]",
                    dragging
                      ? "border-primary-300 bg-primary-50"
                      : "border-gray-200 bg-gray-50",
                  )}
                >
                  <span className="flex size-[36px] items-center justify-center rounded-full bg-surface sm:size-[44px]">
                    <Image
                      src="/icons/upload.svg"
                      alt=""
                      width={16}
                      height={16}
                    />
                  </span>
                  <p className="text-[13px] font-semibold text-gray-900 sm:text-[14px]">
                    사업자등록증 파일 업로드
                  </p>
                  <p className="pb-[6px] text-[11px] text-gray-400 sm:text-[12px]">
                    끌어다 놓거나 파일 선택 · 최대 10MB, PDF·PNG·JPG만 가능
                  </p>
                  <Button
                    variant="secondary"
                    onPress={() => fileInputRef.current?.click()}
                    className={UPLOAD_BUTTON}
                  >
                    파일 선택
                  </Button>
                </div>

                {pendingFile ? (
                  <FileRow
                    name={pendingFile.name}
                    meta={formatSize(pendingFile.size)}
                    badge={{ label: "저장 대기", status: "waiting" }}
                    onRemove={() => {
                      setPendingFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    removeLabel="삭제"
                  />
                ) : (
                  bizReg?.license_file_name && (
                    <FileRow
                      name={bizReg.license_file_name}
                      href={bizFileUrl}
                      meta={
                        bizReg.license_uploaded_at
                          ? formatDate(bizReg.license_uploaded_at)
                          : undefined
                      }
                      badge={BIZ_BADGE[bizStatus]}
                      // 검토 중일 때만 취소(삭제)할 수 있다. 인증·반려 뒤엔 새 파일로 바꾼다.
                      onRemove={
                        bizStatus === "reviewing" ? handleCancelBiz : undefined
                      }
                      removeLabel="삭제"
                      removeDisabled={cancelBiz.isPending}
                    />
                  )
                )}

                {fileError && (
                  <p className="text-[12px] text-danger max-sm:text-[11px]">
                    {fileError}
                  </p>
                )}
                {/* 반려 안내 — 옅은 빨간 상자에 "반려됐어요" · 반려 일시, 아래에 사유(11-18 사용자: "다른 UI로 깔끔하게"). */}
                {bizStatus === "rejected" && (
                  <div className="flex flex-col gap-[4px] rounded-[14px] bg-red-50 px-[14px] py-[10px] dark:bg-error-bg">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-[8px] gap-y-[2px]">
                      <span className="text-[12px] font-semibold text-red-700 sm:text-[13px] dark:text-error">
                        사업자등록증 반려
                      </span>
                      {bizReg?.rejected_at && (
                        <span className="text-[11px] text-gray-500 sm:text-[12px]">
                          {formatDateTime(bizReg.rejected_at)}
                        </span>
                      )}
                    </div>
                    {bizReg?.reject_reason && (
                      <p className="text-[12px] leading-[1.5] break-keep text-gray-800 sm:text-[13px]">
                        {bizReg.reject_reason}
                      </p>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-gray-400 sm:text-[12px]">
                  저장하면 검토 후 3영업일 이내에 반영됩니다.
                </p>
              </div>
            </Field>
          )}

          <Field id={MARKETING_ANCHOR} label="마케팅 정보 수신 동의">
            {/* 켜짐 손잡이 색(accent-foreground)이 globals.css에서 shadcn 진보라로 덮여 있어
                흰색으로 되돌린다(간략히보기 토글과 같은 처리). */}
            {/* 모바일은 스위치 옆엔 제목만 두고, 설명은 그 아래 한 줄로 폭 전체를 쓴다. */}
            <div className="flex min-w-0 flex-col gap-[6px]">
              <Switch
                isSelected={marketing}
                onChange={toggleMarketing}
                className="group gap-[12px]"
              >
                <Switch.Content className="items-center gap-[12px]">
                  <Switch.Control className="bg-zinc-300! group-data-[selected=true]:bg-primary!">
                    <Switch.Thumb className="bg-surface!" />
                  </Switch.Control>
                  <span className="flex flex-col gap-[2px] text-left">
                    <span className="text-[13px] font-medium text-gray-900 sm:text-[14px]">
                      마케팅 정보 수신 동의
                    </span>
                    {!collab && (
                      <span className="text-[11px] text-gray-400 max-sm:hidden sm:text-[12px]">
                        {ADMIX_MARKETING_DESC}
                      </span>
                    )}
                  </span>
                </Switch.Content>
              </Switch>
              {/* 콜라보는 새 콜라보 알림 안내를 읽히게(진한 회색, 11-12 사용자) — 가입 약관 단계와 같은 모양. */}
              {collab ? (
                <CollabMarketingNote
                  advertiser={me?.member_category !== "partner"}
                  className="w-fit"
                />
              ) : (
                <p className="text-[11px] text-gray-400 sm:hidden">
                  {ADMIX_MARKETING_DESC}
                </p>
              )}
              {/* 받을 방법 — 둘 다 고를 수 있다. 동의를 끄면 흐리게 막는다(고른 값은 다시 켤 때 쓴다). */}
              {pickChannels && (
                <div
                  role="group"
                  aria-label="마케팅 정보 받을 방법"
                  className="flex flex-wrap items-center gap-x-[16px] gap-y-[6px] pt-[2px]"
                >
                  {(
                    [
                      ["sms", "카카오톡"],
                      ["email", "이메일"],
                    ] as const
                  ).map(([key, label]) => (
                    <Checkbox
                      key={key}
                      isSelected={marketing && channels[key]}
                      isDisabled={!marketing}
                      onChange={(on) => toggleChannel(key, on)}
                      className={cn(HEROUI_CHECKBOX_SCOPE, "flex")}
                    >
                      <Checkbox.Content className="cursor-pointer items-center gap-[6px]">
                        <Checkbox.Control className="border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        {/* Checkbox.Content 가 이미 <label> 이라 글자는 span 으로(label 안 label 방지). */}
                        <Label
                          elementType="span"
                          className="cursor-pointer text-[13px] font-medium text-gray-900 sm:text-[14px]"
                        >
                          {label}
                        </Label>
                      </Checkbox.Content>
                    </Checkbox>
                  ))}
                </div>
              )}
              {marketingError && (
                <p className="text-[12px] text-danger max-sm:text-[11px]">
                  {marketingError}
                </p>
              )}
            </div>
          </Field>

          <div className="flex justify-end gap-[8px] border-t border-gray-100 py-[12px] sm:py-[16px]">
            <Button
              variant="tertiary"
              isDisabled={!dirty || saving}
              onPress={resetAll}
              // 모바일은 취소:저장 = 3:7로 폭을 꽉 채운다.
              className={cn(
                FOOTER_BUTTON,
                "w-[96px] max-sm:w-auto max-sm:flex-[3]",
              )}
            >
              취소
            </Button>
            <Button
              variant="primary"
              isDisabled={!dirty}
              isPending={saving}
              onPress={handleSave}
              className={cn(
                FOOTER_BUTTON,
                "w-[120px] max-sm:w-auto max-sm:flex-[7]",
              )}
            >
              저장하기
            </Button>
          </div>
        </SectionCard>

        {me.member_category === "advertiser" && (
          <ContactCard me={me} card={!collab} />
        )}

        {/* 회원 탈퇴는 눈에 띄지 않게 카드 아래 작은 글자 링크로 둔다. 자세한 안내는 확인창에서. */}
        <div className="flex justify-end px-[4px]">
          <Button
            variant="ghost"
            onPress={() =>
              me.partner_agreement_in_force
                ? setWithdrawBlocked(true)
                : setWithdrawOpen(true)
            }
            className="h-auto transform-none bg-transparent px-0 text-[12px] leading-[inherit] font-[weight:inherit] text-gray-400 underline underline-offset-[3px] sm:text-[13px] transition-colors hover:text-gray-600"
          >
            회원 탈퇴
          </Button>
        </div>

        <WithdrawModal
          open={withdrawOpen}
          onOpenChange={setWithdrawOpen}
          pending={withdraw.isPending}
          onSubmit={handleWithdraw}
        />
        <WithdrawBlockedModal
          open={withdrawBlocked}
          onOpenChange={setWithdrawBlocked}
          agreementNo={me.partner_agreement_no}
          endsOn={me.partner_termination_effective_on}
        />

        <PasswordChangeModal
          open={modal === "password"}
          onOpenChange={(open) => !open && setModal(null)}
        />
        <ContactEmailChangeModal
          open={modal === "email"}
          onOpenChange={(open) => !open && setModal(null)}
        />
        <CategoryChangeModal
          open={modal === "category"}
          onOpenChange={(open) => !open && setModal(null)}
          current={me?.member_category}
        />
        {confirmDialog}
      </div>
    </div>
  );
}

type ContactKey = "contact_name" | "position" | "department";

const CONTACT_FIELDS: { key: ContactKey; label: string; example: string }[] = [
  { key: "contact_name", label: "이름", example: "예) 홍길동" },
  { key: "position", label: "직함", example: "예) 팀장" },
  // 12-01 사용자 "직책 또는 소속팀으로 바꿔줘" — 브랜드 담당자 · 의뢰서 담당자 칸과 같은 이름.
  { key: "department", label: "직책 또는 소속팀", example: "예) 브랜드마케팅팀" },
];

/** 명함 — 백엔드 BUSINESS_CARD_EXTENSIONS(사업자등록증 + WEBP) · 10MB. */
const CARD_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".webp"];
const CARD_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

/**
 * 담당자 정보(광고주) — 이름 · 직함 · 소속팀은 "수정"을 눌러 그 자리에서 고치고, 명함은 끌어다 놓거나 골라 두었다가
 * 아래 "저장하기"로 한 번에(회원 정보와 같은 방식). 가입 때 적은 값(선택)이 여기 들어온다. 직함은 어드민 회원 상세의 "직책"과 같은 값.
 * 콜라보 내 정보(/partners/profile)엔 명함 칸이 없다(card=false, 11-16 사용자 "명함 빼줘") — admix 내 정보는 그대로.
 */
function ContactCard({ me, card = true }: { me: MeResponse; card?: boolean }) {
  const queryClient = useQueryClient();
  const updateProfile = useUpdateProfile();
  const uploadCard = useUploadBusinessCard();
  const deleteCard = useDeleteBusinessCard();
  const { confirm, confirmDialog } = useAlertConfirm();
  const { success, error: toastError } = useSonner();

  const [drafts, setDrafts] = useState<Partial<Record<ContactKey, string>>>(
    {},
  );
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRefs = useRef<Partial<Record<ContactKey, HTMLInputElement>>>({});

  const saved: Record<ContactKey, string> = {
    contact_name: me.contact_name ?? "",
    position: me.position ?? "",
    department: me.department ?? "",
  };
  const changed = (Object.keys(drafts) as ContactKey[]).filter(
    (key) => (drafts[key] ?? "").trim() !== saved[key],
  );
  const dirty = changed.length > 0 || pendingFile !== null;
  const saving = updateProfile.isPending || uploadCard.isPending;
  const cardUrl = me.business_card_url
    ? `${API_BASE_URL}${me.business_card_url}`
    : null;

  const reset = () => {
    setDrafts({});
    setPendingFile(null);
    setFileError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const pickFile = (file: File | null) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (!CARD_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      setFileError("PDF · JPG · PNG · WEBP 파일만 올릴 수 있습니다.");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setFileError("파일 크기는 10MB 이하만 가능합니다.");
      return;
    }
    setFileError(null);
    setPendingFile(file);
  };

  const handleSave = async () => {
    const payload: ProfileUpdatePayload = {};
    for (const key of changed) payload[key] = (drafts[key] ?? "").trim();
    const items = [
      ...CONTACT_FIELDS.filter((f) => changed.includes(f.key)).map(
        (f) => f.label,
      ),
      ...(pendingFile ? ["명함"] : []),
    ];
    try {
      if (Object.keys(payload).length > 0)
        await updateProfile.mutateAsync(payload);
      if (pendingFile) await uploadCard.mutateAsync(pendingFile);
      await queryClient.invalidateQueries({ queryKey: authKeys.me });
      reset();
      success("담당자 정보 저장 완료", items.join(", "));
    } catch (caught) {
      toastError(
        "담당자 정보 저장 실패",
        extractApiError(caught, "잠시 후 다시 시도해 주시기 바랍니다."),
      );
    }
  };

  const handleDeleteCard = async () => {
    const ok = await confirm({
      title: "명함을 지우시겠습니까?",
      description: "올린 명함 파일이 담당자 정보에서 빠집니다.",
      confirmText: "삭제",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteCard.mutateAsync();
    } catch (caught) {
      toastError(
        "명함 삭제 실패",
        extractApiError(caught, "잠시 후 다시 시도해 주시기 바랍니다."),
      );
    }
  };

  return (
    <SectionCard title="담당자 정보">
      {CONTACT_FIELDS.map(({ key, label, example }) => {
        const editing = drafts[key] !== undefined;
        return (
          <Field key={key} label={label}>
            <Input
              ref={(el) => {
                if (el) inputRefs.current[key] = el;
              }}
              aria-label={`담당자 ${label}`}
              value={editing ? (drafts[key] ?? "") : saved[key]}
              readOnly={!editing}
              placeholder={editing ? example : "미입력"}
              maxLength={50}
              onChange={(event) =>
                setDrafts((prev) => ({ ...prev, [key]: event.target.value }))
              }
              variant={editing ? "primary" : "secondary"}
              fullWidth
              className="h-[40px] rounded-[17px] max-sm:h-[36px] max-sm:rounded-[15px]"
            />
            {editing ? (
              <Button
                isIconOnly
                variant="outline"
                aria-label={`${label} 수정 취소`}
                onPress={() =>
                  setDrafts((prev) => {
                    const next = { ...prev };
                    delete next[key];
                    return next;
                  })
                }
                className={cn(FIELD_BUTTON, EDIT_TOGGLE_WIDTH)}
              >
                <XIcon className="size-[16px]" />
              </Button>
            ) : (
              <Button
                variant="outline"
                onPress={() => {
                  setDrafts((prev) => ({ ...prev, [key]: saved[key] }));
                  requestAnimationFrame(() => inputRefs.current[key]?.focus());
                }}
                className={cn(FIELD_BUTTON, EDIT_TOGGLE_WIDTH)}
              >
                수정
              </Button>
            )}
          </Field>
        );
      })}

      {card && (
        <Field label="명함" alignTop>
          <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
            <input
              ref={fileInputRef}
              type="file"
              accept={CARD_ACCEPT}
              className="hidden"
              onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
            />
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                pickFile(event.dataTransfer.files?.[0] ?? null);
              }}
              className={cn(
                "flex w-full flex-col items-center gap-[4px] rounded-[18px] border border-dashed px-[14px] py-[16px] text-center transition-colors sm:gap-[6px] sm:px-[20px] sm:py-[22px]",
                dragging
                  ? "border-primary-300 bg-primary-50"
                  : "border-gray-200 bg-gray-50",
              )}
            >
              <span className="flex size-[36px] items-center justify-center rounded-full bg-surface sm:size-[44px]">
                <Image src="/icons/upload.svg" alt="" width={16} height={16} />
              </span>
              <p className="text-[13px] font-semibold text-gray-900 sm:text-[14px]">
                명함 파일 업로드
              </p>
              <p className="pb-[6px] text-[11px] text-gray-400 sm:text-[12px]">
                끌어다 놓거나 파일 선택 · 최대 10MB, PDF·JPG·PNG·WEBP
              </p>
              <Button
                variant="secondary"
                onPress={() => fileInputRef.current?.click()}
                className={UPLOAD_BUTTON}
              >
                파일 선택
              </Button>
            </div>

            {pendingFile ? (
              <FileRow
                name={pendingFile.name}
                meta={formatSize(pendingFile.size)}
                badge={{ label: "저장 대기", status: "waiting" }}
                onRemove={() => {
                  setPendingFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                removeLabel="삭제"
              />
            ) : (
              me.business_card_name && (
                <FileRow
                  name={me.business_card_name}
                  href={cardUrl}
                  onRemove={handleDeleteCard}
                  removeLabel="명함 삭제"
                  removeDisabled={deleteCard.isPending}
                />
              )
            )}

            {fileError && (
              <p className="text-[12px] text-danger max-sm:text-[11px]">
                {fileError}
              </p>
            )}
          </div>
        </Field>
      )}

      <div className="flex justify-end gap-[8px] border-t border-gray-100 py-[12px] sm:py-[16px]">
        <Button
          variant="tertiary"
          isDisabled={!dirty || saving}
          onPress={reset}
          className={cn(FOOTER_BUTTON, "w-[96px] max-sm:w-auto max-sm:flex-[3]")}
        >
          취소
        </Button>
        <Button
          variant="primary"
          isDisabled={!dirty}
          isPending={saving}
          onPress={handleSave}
          className={cn(
            FOOTER_BUTTON,
            "w-[120px] max-sm:w-auto max-sm:flex-[7]",
          )}
        >
          저장하기
        </Button>
      </div>
      {confirmDialog}
    </SectionCard>
  );
}

/** 파일 이름의 확장자를 아이콘용 글자로 — "a.jpeg" → "JPG". */
function fileExt(name: string): string {
  const ext = name.split(".").pop()?.toUpperCase() ?? "";
  return ext === "JPEG" ? "JPG" : ext.slice(0, 4);
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** 파일 한 줄 — 파일 아이콘·이름·부가 정보, 오른쪽 상태 배지와 휴지통(삭제) 버튼. */
function FileRow({
  name,
  href,
  meta,
  badge,
  onRemove,
  removeLabel,
  removeDisabled,
}: {
  name: string;
  href?: string | null;
  meta?: string;
  badge?: { label: string; status: FileStatus };
  onRemove?: () => void;
  removeLabel: string;
  removeDisabled?: boolean;
}) {
  const title = (
    <span className="min-w-0 truncate text-[12px] font-medium text-gray-900 sm:text-[13px]">
      {name}
    </span>
  );
  return (
    // 모바일은 폭이 좁아 첫 줄엔 아이콘·파일 이름만 두고, 용량·상태·삭제는 둘째 줄로 내린다.
    <div className="flex w-full items-center gap-[10px] rounded-[18px] border border-gray-200 bg-surface py-[10px] pr-[10px] pl-[12px] max-sm:flex-wrap max-sm:gap-y-[4px]">
      <div className="flex min-w-0 items-center gap-[10px] max-sm:basis-full">
        <span className="flex size-[36px] shrink-0 items-center justify-center rounded-[13px] bg-gray-100 text-gray-500">
          <FileTypeIcon ext={fileExt(name)} className="size-[26px]" />
        </span>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 truncate hover:underline"
          >
            {title}
          </a>
        ) : (
          title
        )}
      </div>
      {meta && (
        <span className="shrink-0 text-[11px] text-gray-400 sm:text-[12px]">
          {meta}
        </span>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-[8px]">
        {badge && (
          <StatusBadge status={badge.status}>{badge.label}</StatusBadge>
        )}
        {onRemove && (
          <Button
            isIconOnly
            variant="ghost"
            aria-label={removeLabel}
            onPress={onRemove}
            isDisabled={removeDisabled}
            className="size-[32px] min-w-0 shrink-0 rounded-[13px]"
          >
            <Image src="/icons/trash.svg" alt="" width={18} height={18} />
          </Button>
        )}
      </div>
    </div>
  );
}
