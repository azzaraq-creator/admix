"use client";

import { Button, Input, Modal, Separator, Tabs } from "@heroui/react";
import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { HeroField } from "@/app/admin/(main)/media/_components/heroFields";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import {
  useCreateStoreType,
  useDeleteStoreType,
  useStoreTypes,
  useUpdateStoreType,
} from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import {
  COLLAB_GRADES,
  typeGradeFee,
  type CollabGrade,
  type StoreType,
} from "@/lib/partners";

import { CollabPageHead } from "../../_components/collabUi";

const NAME_MAX = 20;

type FeeTexts = Record<CollabGrade, string>;

/** 유형의 등급별 하루 금액 → 만 원 글자 칸. */
const feeTextsOf = (type: StoreType): FeeTexts =>
  Object.fromEntries(
    COLLAB_GRADES.map((g) => [g, String(typeGradeFee(type, g) / 10_000)]),
  ) as FeeTexts;

/** 만 원 글자 → 원. 비었거나 숫자가 아니면 null. */
function feeWon(text: string): number | null {
  const t = text.replaceAll(",", "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10_000) : null;
}

/**
 * 매장 유형 관리(/admin/collab/store-options) — 매장 유형(카페 · 식당 …)을 추가 · 삭제하고, 이름과
 * 등급별 하루 금액(135)을 고친다. 매장 편집에서 등급을 고르면 그 유형의 등급 금액이 매장 금액에 채워지고,
 * 광고주 매장 팜플렛 · 의뢰서 예상 비용도 이 금액을 쓴다.
 */
export function StoreOptionsView() {
  const { data: types, isLoading } = useStoreTypes();
  const [picked, setPicked] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const list = types ?? [];
  // 고른 유형이 지워졌거나 아직 안 골랐으면 첫 유형.
  const current = list.find((t) => t.id === picked) ?? list[0];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead title="매장 유형 관리">
        <Button variant="primary" onPress={() => setAdding(true)}>
          <Plus className="size-[16px]" />
          유형 추가
        </Button>
      </CollabPageHead>

      {isLoading ? (
        <LoadingState />
      ) : !current ? (
        <AdminPanel>
          <p className="py-[40px] text-center text-sm text-disabled">
            아직 매장 유형이 없습니다. &quot;유형 추가&quot;로 카페 · 식당 같은
            유형을 만들어 주시기 바랍니다.
          </p>
        </AdminPanel>
      ) : (
        <>
          <Tabs
            selectedKey={String(current.id)}
            onSelectionChange={(key) => setPicked(Number(key))}
          >
            <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px]">
              <Tabs.List aria-label="매장 유형">
                {list.map((t) => (
                  <Tabs.Tab
                    key={t.id}
                    id={String(t.id)}
                    className="whitespace-nowrap rounded-[13px]"
                  >
                    {t.name}
                    <span className="ml-[4px] text-xs font-medium text-disabled">
                      {t.storeCount}
                    </span>
                    <Tabs.Indicator className="rounded-[13px]" />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>
          {/* 유형을 바꾸면 편집 칸을 새로 — 저장 안 한 글이 다른 유형으로 넘어가지 않게. */}
          <TypeEditor
            key={`${current.id}-${current.name}`}
            type={current}
            onDeleted={() => setPicked(null)}
          />
        </>
      )}

      <AddTypeModal
        isOpen={adding}
        onOpenChange={setAdding}
        onCreated={(t) => {
          setPicked(t.id);
          setAdding(false);
        }}
      />
    </div>
  );
}

function TypeEditor({
  type,
  onDeleted,
}: {
  type: StoreType;
  onDeleted: () => void;
}) {
  const update = useUpdateStoreType();
  const remove = useDeleteStoreType();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const [name, setName] = useState(type.name);
  const [fees, setFees] = useState<FeeTexts>(() => feeTextsOf(type));
  const feesDirty = COLLAB_GRADES.some(
    (g) => feeWon(fees[g]) !== typeGradeFee(type, g),
  );
  const dirty = name.trim() !== type.name || feesDirty;

  const save = async () => {
    if (!name.trim()) {
      await alert({
        title: "유형 이름 입력 필요",
        confirmText: "확인",
      });
      return;
    }
    const missing = COLLAB_GRADES.find((g) => feeWon(fees[g]) == null);
    if (missing) {
      await alert({
        title: "금액 입력 필요",
        description: `${missing}등급 하루 금액을 숫자로 적어 주시기 바랍니다.`,
        confirmText: "확인",
      });
      return;
    }
    try {
      const saved = await update.mutateAsync({
        id: type.id,
        payload: {
          name: name.trim(),
          grade_fees: Object.fromEntries(
            COLLAB_GRADES.map((g) => [g, feeWon(fees[g]) ?? 0]),
          ),
        },
      });
      const applied = saved.feeApplied ?? 0;
      const kept = saved.feeKept ?? 0;
      success(
        "매장 유형 저장 완료",
        applied || kept
          ? [
              applied && `매장 ${applied}곳 금액 반영`,
              kept && `따로 적은 금액 ${kept}곳 유지`,
            ]
              .filter(Boolean)
              .join(", ")
          : undefined,
      );
    } catch (err) {
      await alert({
        title: "저장 실패",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  const del = async () => {
    const ok = await confirm({
      title: `'${type.name}' 유형을 지우시겠습니까?`,
      description: type.storeCount
        ? `이 유형인 매장 ${type.storeCount}곳은 "미지정"이 됩니다.`
        : undefined,
      confirmText: "삭제",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(type.id);
      onDeleted();
    } catch (err) {
      await alert({
        title: "삭제 실패",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  // 한 판 안에 줄마다 이름 | 칸(매장 관리 목록의 조건 칸과 같은 모양) — 2026-11-12 사용자: 깔끔하게.
  return (
    // 흰 카드 하나(테두리 없이) — 줄 사이는 Separator, 맨 아래 삭제 | 되돌리기 · 저장(2026-11-12 어드민 전체 모양).
    <AdminPanel contentClassName="gap-[20px]">
      <OptionRow label="유형 이름" required>
        <Input
          variant="secondary"
          className="w-full max-w-[320px]"
          aria-label="유형 이름"
          maxLength={NAME_MAX}
          placeholder="예: 카페"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </OptionRow>
      <Separator />

      <OptionRow label="등급별 하루 금액">
        <div className="grid max-w-[640px] grid-cols-2 gap-[12px] md:grid-cols-4">
          {COLLAB_GRADES.map((g) => (
            <HeroField key={g} label={`${g}등급`}>
              <div className="flex items-center gap-[8px]">
                <Input
                  variant="secondary"
                  fullWidth
                  inputMode="decimal"
                  aria-label={`${g}등급 하루 금액(만 원)`}
                  value={fees[g]}
                  onChange={(e) =>
                    setFees((prev) => ({ ...prev, [g]: e.target.value }))
                  }
                />
                <span className="shrink-0 text-sm text-disabled">만 원</span>
              </div>
            </HeroField>
          ))}
        </div>
      </OptionRow>
      <Separator />

      <div className="flex items-center justify-between gap-[8px]">
        <Button
          size="sm"
          variant="ghost"
          className="text-[var(--danger)]"
          onPress={del}
          isDisabled={remove.isPending}
        >
          유형 삭제
        </Button>
        <div className="flex items-center gap-[8px]">
          {dirty && (
            <Button
              variant="tertiary"
              onPress={() => {
                setName(type.name);
                setFees(feeTextsOf(type));
              }}
            >
              되돌리기
            </Button>
          )}
          <Button
            variant="primary"
            onPress={save}
            isDisabled={!dirty || update.isPending}
          >
            {update.isPending ? "저장 중…" : "저장"}
          </Button>
        </div>
      </div>
      {confirmDialog}
    </AdminPanel>
  );
}

/** 편집 한 줄 — 왼쪽 이름(개수) · 설명 | 오른쪽 칸. 모바일은 위아래. */
function OptionRow({
  label,
  required,
  count,
  help,
  children,
}: {
  label: string;
  required?: boolean;
  count?: number;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[10px] md:flex-row md:gap-[24px]">
      <div className="flex shrink-0 flex-col gap-[4px] md:w-[220px]">
        <span className="text-sm font-semibold text-black">
          {label}
          {required && <span className="ml-[2px] text-[var(--danger)]">*</span>}
          {count != null && (
            <span className="ml-[6px] font-medium text-disabled">
              {count}개
            </span>
          )}
        </span>
        {help && (
          <span className="text-xs leading-[18px] text-disabled">{help}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** 유형 추가 — 이름만 받고 만든 뒤 그 유형 탭으로 간다. */
function AddTypeModal({
  isOpen,
  onOpenChange,
  onCreated,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (t: StoreType) => void;
}) {
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="유형 추가"
          className="flex w-full max-w-[420px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[24px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="right-[16px] top-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
            <Modal.Heading className="text-lg font-bold leading-[26px] text-black">
              유형 추가
            </Modal.Heading>
          </Modal.Header>
          {isOpen && (
            <AddTypeBody
              onCancel={() => onOpenChange(false)}
              onCreated={onCreated}
            />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function AddTypeBody({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (t: StoreType) => void;
}) {
  const create = useCreateStoreType();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) {
      setError("유형 이름을 적어 주시기 바랍니다.");
      return;
    }
    try {
      onCreated(await create.mutateAsync({ name: name.trim() }));
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <>
      <HeroField label="유형 이름" required error={error ?? undefined}>
        <Input
          variant="secondary"
          fullWidth
          autoFocus
          aria-label="새 유형 이름"
          maxLength={NAME_MAX}
          placeholder="예: 베이커리"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
        />
      </HeroField>
      <div className="flex justify-end gap-[8px]">
        <Button variant="tertiary" onPress={onCancel}>
          취소
        </Button>
        <Button
          variant="primary"
          onPress={submit}
          isDisabled={create.isPending}
        >
          {create.isPending ? "만드는 중…" : "만들기"}
        </Button>
      </div>
    </>
  );
}
