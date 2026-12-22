"use client";

import {
  Button,
  ComboBox,
  Input,
  Label,
  ListBox,
  Radio,
  RadioGroup,
  Select,
} from "@heroui/react";
import { useDeferredValue, useMemo, useState } from "react";

import { HEROUI_ACCENT_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import {
  Field,
  INPUT,
  RequestForm,
  type AdminRequestFields,
  type ContactSource,
} from "@/app/(client)/partners/_components/advertiser/AdvRequestForm";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { useCollabAdvertisers, useStoreTypes } from "@/hooks/adminCollab";
import {
  useCreateAdvRequest,
  useUploadAdvRequestFile,
} from "@/hooks/adminCollab/mutations";
import { useAdminPartnersStores } from "@/hooks/adminPartners";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import type { AdminAdvertiserMember } from "@/lib/adminCollab";
import { SEED_STATE, blankRequest } from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

import { advRequestHref } from "./CollabRequestsListView";

const LIST_HREF = "/admin/collab/collab-requests";

/** member — 가입한 광고주 회원 · 브랜드를 고른다. guest — 가입하지 않은 광고주, 회사 · 브랜드 이름을 직접 적는다. */
type Mode = "member" | "guest";

const advertiserName = (m: AdminAdvertiserMember) =>
  m.companyName || m.name || m.loginId;

/** 고른 브랜드의 담당자(079) — "브랜드 담당자와 같아요"로 채운다. 담당자 정보가 없는 브랜드면 체크를 막는다. */
function contactOf(b: AdminAdvertiserMember["brands"][number] | undefined): ContactSource {
  if (!b) return null;
  const c = {
    name: (b.contactName ?? "").trim().slice(0, 10),
    phone: (b.contactPhone ?? "").replace(/\D/g, ""),
    role: (b.contactDept ?? "").trim().slice(0, 20),
  };
  return c.name || c.phone || c.role ? { kind: "brand", c } : null;
}

/**
 * 의뢰서 작성(103, 2026-11-27 사용자: "콜라보 의뢰 화면에서 관리자가 직접 의뢰서 작성해서 올릴 수 있게") — 광고주가 전화로
 * 부탁할 때처럼 admix가 대신 써서 올린다. 화면은 광고주 "새 콜라보 의뢰"와 같은 폼(RequestForm, 같은 날 사용자: "광고주의 새 콜라보
 * 의뢰 화면과 동일한 UI로")이고, 브랜드 칸 자리에 광고주 고르기만 다르다.
 * - 가입한 광고주: 광고주 회원(사업자 인증을 마친 광고주) · 그 브랜드. 그 광고주의 의뢰(1차 의뢰서, 접수)로 쌓여 광고주 화면에도 보인다.
 * - 가입 안 한 광고주(같은 날 "가입한 사람 아니어도 수기로"): 회사 · 브랜드 이름을 직접 적는다. 확정도 상세에서 어드민이 대신 누른다.
 * - 담당자는 선택(같은 날 "다 필수 입력 말고, 선택 입력으로"), 광고주 · 브랜드는 필수(같은 날 "다시 필수 입력으로").
 * 올리면 상세로 가서 이어서 기획안을 만든다.
 */
export function CollabRequestCreateView() {
  const create = useCreateAdvRequest();
  const upload = useUploadAdvRequestFile();
  // 올리기 확인 — 어드민 확인 창(매장 모집 시작 창과 같은 모양, 11-27 사용자 "더 보기 편한 거 없나?").
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  // 지정 희망 매장 · 나머지 매장 평균 금액 — 공개 매장(관심 매장 대신 모두 고를 수 있다).
  const stores = useAdminPartnersStores({ status: "active", page_size: 100 });
  const { data: storeTypes = [] } = useStoreTypes();
  const items = useMemo(() => stores.data?.items ?? [], [stores.data]);
  const [initial] = useState(() => ({
    ...blankRequest(SEED_STATE, ""),
    preferred: [],
    startDate: "",
    endDate: "",
    // 매장 수는 비워 두고 시작한다 — 미리 채우면 적지 않았는데 모집 일정 칸이 적은 것으로 보인다.
    targetStores: 0,
    minStores: 0,
  }));

  const [mode, setMode] = useState<Mode>("member");
  const [member, setMember] = useState<AdminAdvertiserMember | null>(null);
  const [brandId, setBrandId] = useState("");
  const [guestCompany, setGuestCompany] = useState("");
  const [guestBrand, setGuestBrand] = useState("");

  const isGuest = mode === "guest";
  const brandName = isGuest
    ? guestBrand.trim()
    : (member?.brands.find((b) => b.id === brandId)?.name ?? "");
  const company = isGuest
    ? guestCompany.trim()
    : member
      ? advertiserName(member)
      : "";

  // 광고주 · 브랜드 필수(11-27 사용자 "다시 필수 입력으로") — 한 번 올리기를 누른 뒤부터 칸 아래 안내를 띄운다.
  const [checked, setChecked] = useState(false);
  const errorsNow = (): Partial<Record<"advertiser" | "brand", string>> => {
    if (isGuest)
      return {
        ...(company ? {} : { advertiser: "광고주를 적어 주시기 바랍니다." }),
        ...(brandName ? {} : { brand: "브랜드를 적어 주시기 바랍니다." }),
      };
    if (!member) return { advertiser: "광고주 회원을 골라 주시기 바랍니다." };
    if (brandName) return {};
    return {
      brand: member.brands.length
        ? "브랜드를 골라 주시기 바랍니다."
        : "이 회원은 등록한 브랜드가 없습니다.",
    };
  };
  const errors = checked ? errorsNow() : {};

  const pick = (m: AdminAdvertiserMember | null) => {
    setMember(m);
    setBrandId(m?.brands[0]?.id ?? "");
  };

  const onSend = async (fields: AdminRequestFields, planFile: File | null) => {
    const out = await create.mutateAsync({
      ...fields,
      ...(isGuest || !member
        ? {
            user_id: null,
            brand_id: null,
            guest_company: company,
            guest_brand: brandName,
          }
        : { user_id: member.id, brand_id: brandId }),
    });
    // 첨부는 의뢰를 만든 뒤 올린다 — 못 올려도 의뢰는 남기고 알린다(상세에서 기획안 첨부로 다시 붙일 수 있다).
    if (planFile) {
      try {
        await upload.mutateAsync({ id: out.id, file: planFile });
      } catch (err) {
        error("첨부 파일 올리기 실패", extractApiError(err));
      }
    }
    success("의뢰서 올리기 완료", `${out.code} · 이어서 기획안을 만들 수 있습니다.`);
    return out.id;
  };

  const advertiser = (
    <div className="flex flex-col gap-[12px]">
      {/* 가입한 광고주 · 가입 안 한 광고주(2026-11-27 사용자: "가입자가 아니어도 어드민에서 직접 적을 수 있게") */}
      <RadioGroup
        aria-label="광고주 구분"
        orientation="horizontal"
        value={mode}
        onChange={(v) => setMode(v as Mode)}
        className="flex flex-row flex-wrap gap-[20px]"
      >
        {(
          [
            ["member", "가입한 광고주"],
            ["guest", "가입 안 한 광고주"],
          ] as const
        ).map(([v, label]) => (
          <Radio key={v} value={v} className="mt-0">
            <Radio.Content className="flex cursor-pointer items-center gap-[6px]">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label className="cursor-pointer text-[13px] font-semibold text-gray-700">
                {label}
              </Label>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      <div className="grid gap-[14px] sm:grid-cols-2">
        {isGuest ? (
          <>
            <Field label="광고주" required error={errors.advertiser}>
              <Input
                aria-label="광고주"
                aria-required
                aria-invalid={!!errors.advertiser}
                className={INPUT}
                value={guestCompany}
                maxLength={100}
                placeholder="회사 이름"
                onChange={(e) => setGuestCompany(e.target.value)}
              />
            </Field>
            <Field label="브랜드" required error={errors.brand}>
              <Input
                aria-label="브랜드 이름"
                aria-required
                aria-invalid={!!errors.brand}
                className={INPUT}
                value={guestBrand}
                maxLength={100}
                placeholder="브랜드 이름"
                onChange={(e) => setGuestBrand(e.target.value)}
              />
            </Field>
          </>
        ) : (
          <>
            <Field label="광고주 회원" required error={errors.advertiser}>
              <AdvertiserPicker
                value={member}
                onChange={pick}
                invalid={!!errors.advertiser}
              />
            </Field>
            <Field label="브랜드" required error={errors.brand}>
              <MemberBrandSelect
                member={member}
                value={brandId}
                onChange={setBrandId}
                invalid={!!errors.brand}
              />
            </Field>
          </>
        )}
      </div>
    </div>
  );

  return (
    // 라디오 · 체크 색은 HeroUI 기본(보라 바탕 · 흰 점) — 콜라보 화면(workspaceUi)과 같은 틀(11-27 사용자 "Radio 버튼 UI가 왜이래?").
    <div className={HEROUI_ACCENT_SCOPE}>
    <RequestForm
      initial={initial}
      editing={false}
      brands={[]}
      sources={{
        stores: items,
        storesLoading: stores.isLoading,
        me: undefined,
        // 아직 정하지 않은 매장 금액 — 맨 앞 매장 유형의 등급 금액(광고주 화면과 같은 값).
        gradeFees: storeTypes[0]?.gradeFees ?? null,
      }}
      admin={{
        advertiser,
        dirty: !!member || !!guestCompany.trim() || !!guestBrand.trim(),
        validate: () => {
          setChecked(true);
          return errorsNow();
        },
        contactSource: isGuest ? null : contactOf(member?.brands.find((b) => b.id === brandId)),
        // 가입 안 한 광고주는 등록한 브랜드가 없다 — "브랜드 담당자와 같아요"를 숨긴다.
        sameContact: !isGuest,
        summaryRows: [
          ["광고주", company],
          ["브랜드", brandName],
        ],
        // 누구 의뢰인지 한눈에 — 안내 한 줄 + 이름표와 값을 줄 맞춘 회색 상자(11-27 사용자 "좀 더 보기 쉽게, 간결하게").
        // 매장 모집 시작 확인 창과 같은 어드민 확인 창 · 같은 모양(같은 날 "UI가 좀 틀어진 거 같은데").
        confirm: (title) =>
          confirm({
            title: "의뢰서를 올리시겠습니까?",
            description: (
              <span className="flex flex-col gap-[12px]">
                <span>
                  {isGuest
                    ? "가입 안 한 광고주라 확정은 admix가 대신 합니다."
                    : "광고주 화면에도 보입니다."}
                </span>
                <span className="grid grid-cols-[auto_1fr] items-baseline gap-x-[16px] gap-y-[8px] rounded-[10px] bg-gray-50 px-[14px] py-[12px] whitespace-normal">
                  {[
                    ["광고주", company],
                    ["브랜드", brandName],
                    ["캠페인명", title],
                  ].map(([label, value]) => (
                    <span key={label} className="contents">
                      <span className="text-tone-4a5565">{label}</span>
                      <span className="min-w-0 font-semibold break-keep text-black">
                        {value}
                      </span>
                    </span>
                  ))}
                </span>
              </span>
            ),
            cancelText: "취소",
            confirmText: "올리기",
          }),
        onSend,
        backHref: LIST_HREF,
        doneHref: advRequestHref,
      }}
    />
    {confirmDialog}
    </div>
  );
}

/** 고른 회원의 브랜드 — 고르면 이름 · 사진이 의뢰에 붙는다. 회원을 고르면 첫 브랜드로 미리 고른다. */
function MemberBrandSelect({
  member,
  value,
  onChange,
  invalid,
}: {
  member: AdminAdvertiserMember | null;
  value: string;
  onChange: (id: string) => void;
  invalid: boolean;
}) {
  const brands = member?.brands ?? [];
  const picked = brands.find((b) => b.id === value);
  return (
    <Select
      aria-label="브랜드"
      placeholder="브랜드 선택"
      isDisabled={!member || !brands.length}
      isInvalid={invalid}
      selectedKey={picked ? picked.id : null}
      onSelectionChange={(key) => onChange(key == null ? "" : String(key))}
    >
      <Select.Trigger className={cn(INPUT, "px-[12px]")}>
        <Select.Value className="flex items-center">
          {({ isPlaceholder }) =>
            isPlaceholder || !picked ? (
              <span className="text-gray-400">
                {member
                  ? brands.length
                    ? "브랜드 선택"
                    : "등록한 브랜드 없음"
                  : "광고주 회원 먼저 선택"}
              </span>
            ) : (
              <span className="flex min-w-0 items-center gap-[8px]">
                <BrandAvatar
                  src={picked.imageUrl}
                  name={picked.name}
                  className="size-[24px] rounded-[8px] border border-gray-200 bg-surface text-[13px]"
                />
                <span className="truncate">{picked.name}</span>
              </span>
            )
          }
        </Select.Value>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {brands.map((b) => (
            <ListBox.Item key={b.id} id={b.id} textValue={b.name}>
              <BrandAvatar
                src={b.imageUrl}
                name={b.name}
                className="size-[24px] rounded-[8px] border border-gray-200 bg-surface text-[13px]"
              />
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

/**
 * 광고주 회원 고르기 — 회사명 · 이름 · 아이디 · 이메일 · 전화번호로 찾는다(서버 검색, 사업자 인증을 마친 광고주만).
 * 고르면 회사명 · 아이디를 보여 주고 "바꾸기"로 다시 찾는다.
 */
function AdvertiserPicker({
  value,
  onChange,
  invalid,
}: {
  value: AdminAdvertiserMember | null;
  onChange: (m: AdminAdvertiserMember | null) => void;
  invalid: boolean;
}) {
  const [query, setQuery] = useState("");
  const keyword = useDeferredValue(query.trim());
  const list = useCollabAdvertisers({
    keyword: keyword || undefined,
    biz: "verified",
    page: 1,
    page_size: 20,
  });
  const items = list.data?.items ?? [];

  if (value)
    return (
      // 고른 뒤에도 옆 브랜드 칸과 같은 높이(44px) 한 줄 — 회사명 뒤에 이름 · 아이디를 흐리게(11-27 사용자 "높이 맞춰줘").
      <div className="flex h-[44px] items-center gap-[10px] rounded-[19px] bg-gray-50 pr-[6px] pl-[14px]">
        <span className="min-w-0 flex-1 truncate text-[14px]">
          <span className="font-semibold text-gray-900">
            {advertiserName(value)}
          </span>
          <span className="text-gray-500">
            {[value.name, value.loginId, formatPhone(value.phone)]
              .filter((x) => x && x !== "-")
              .map((x) => ` · ${x}`)
              .join("")}
          </span>
        </span>
        <Button size="sm" variant="tertiary" onPress={() => onChange(null)}>
          바꾸기
        </Button>
      </div>
    );

  return (
    <ComboBox
      aria-label="광고주 회원 찾기"
      menuTrigger="focus"
      inputValue={query}
      onInputChange={setQuery}
      selectedKey={null}
      onSelectionChange={(key) => {
        const m = items.find((x) => x.id === key);
        if (m) onChange(m);
        setQuery("");
      }}
      // 서버가 찾은 목록을 그대로 — 화면에서 한 번 더 거르지 않는다(전화번호 · 이메일로 찾은 줄도 남게).
      defaultFilter={() => true}
      isInvalid={invalid}
      className="w-full"
    >
      {/* 칸 높이 · 곡률은 입력칸에 — 옆 브랜드 고르기와 같은 44px(11-27 사용자 "옆에 Input과 높이 맞춰줘"). */}
      <ComboBox.InputGroup className="w-full">
        <Input
          className={cn(INPUT, "w-full")}
          placeholder="회사명 · 이름 · 아이디로 찾기"
        />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox
          renderEmptyState={() => (
            <p className="px-[12px] py-[8px] text-[13px] text-gray-500">
              {list.isFetching ? "찾는 중" : "찾는 광고주 없음"}
            </p>
          )}
        >
          {items.map((m) => (
            <ListBox.Item key={m.id} id={m.id} textValue={advertiserName(m)}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[14px] text-gray-900">
                  {advertiserName(m)}
                </span>
                <span className="truncate text-[12px] text-gray-500">
                  {[
                    m.name,
                    m.loginId,
                    m.brands.length
                      ? `브랜드 ${m.brands.map((b) => b.name).join(" · ")}`
                      : "브랜드 없음",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </ListBox.Item>
          ))}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}
