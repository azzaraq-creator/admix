"use client";

import { Button, Checkbox, Input, Label, Modal } from "@heroui/react";
import { ArrowDown, ArrowUp, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { HEROUI_CHECKBOX_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { LoadingState } from "@/components/common/RouteStates";
import {
  useIndustryPresets,
  useSaveIndustryPresets,
  type IndustryPreset,
} from "@/hooks/industryPresets";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { ITEM_LABEL, type BaseItem } from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";

const BASE_ITEMS = Object.keys(ITEM_LABEL) as BaseItem[];
const MAX_PRESETS = 20;
const LABEL_MAX = 20;

type Row = { k: string; id: string | null; label: string; items: BaseItem[] };

const toRows = (list: IndustryPreset[]): Row[] =>
  list.map((p) => ({ k: p.id, id: p.id, label: p.label, items: p.items }));
const toPayload = (rows: Row[]) =>
  rows.map(({ id, label, items }) => ({
    id,
    label: label.trim(),
    items: BASE_ITEMS.filter((i) => items.includes(i)),
  }));
const rowError = (r: Row, rows: Row[]) => {
  const label = r.label.trim();
  if (!label) return "업종 이름 입력";
  if (rows.some((o) => o.k !== r.k && o.label.trim() === label)) return "같은 업종 이름 있음";
  if (!r.items.length) return "기본안 1개 이상 선택";
  return null;
};

/** 콜라보 의뢰 머리 버튼 — 의뢰서 "업종별 추천" 칩(업종 이름 + 누르면 골라 줄 기본안)을 고치는 창. */
export function IndustryPresetsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* 흰 바탕 + 테두리 — 회색 바탕 머리 줄에서 회색 버튼은 묻힌다(매장 관리 엑셀 다운로드와 같은 모양). */}
      <Button variant="outline" onPress={() => setOpen(true)} className="bg-surface font-semibold text-black data-[hovered=true]:bg-gray-50">
        <SlidersHorizontal className="size-[16px]" />
        업종별 추천 관리
      </Button>
      {open && <IndustryPresetsModal onClose={() => setOpen(false)} />}
    </>
  );
}

function IndustryPresetsModal({ onClose }: { onClose: () => void }) {
  const { data, refetch } = useIndustryPresets();
  const save = useSaveIndustryPresets();
  const { success, error } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  // 고치기 전엔 서버 목록을 그대로 보여 준다 — 처음 고칠 때 그 목록으로 초안을 만든다.
  const [draft, setDraft] = useState<Row[] | null>(null);
  const [tried, setTried] = useState(false);
  const nextKey = useRef(0);

  // 다른 관리자가 고쳤을 수 있어 창을 열 때마다 다시 받는다.
  useEffect(() => {
    void refetch();
  }, [refetch]);

  const rows = draft ?? (data ? toRows(data) : null);
  const dirty =
    !!draft && !!data && JSON.stringify(toPayload(draft)) !== JSON.stringify(toPayload(toRows(data)));
  const edit = (fn: (rows: Row[]) => Row[]) => setDraft(fn(rows ?? []));
  const patch = (k: string, next: Partial<Row>) =>
    edit((list) => list.map((r) => (r.k === k ? { ...r, ...next } : r)));
  const move = (i: number, d: -1 | 1) =>
    edit((list) => {
      const next = [...list];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  const add = () =>
    edit((list) => [...list, { k: `new-${nextKey.current++}`, id: null, label: "", items: [] }]);

  const requestClose = async () => {
    if (
      dirty &&
      !(await confirm({
        title: "저장하지 않고 닫으시겠습니까?",
        description: "고친 내용은 사라집니다.",
        confirmText: "닫기",
        cancelText: "계속 고치기",
      }))
    )
      return;
    onClose();
  };

  const submit = async () => {
    if (!rows) return;
    if (rows.some((r) => rowError(r, rows))) {
      setTried(true);
      return;
    }
    try {
      await save.mutateAsync(toPayload(rows));
      success("업종별 추천 저장 완료");
      onClose();
    } catch (err) {
      error("저장 실패", extractApiError(err));
    }
  };

  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && void requestClose()}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="업종별 추천"
          className="flex h-[min(720px,90dvh)] w-full max-w-[720px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
        >
          <Button
            isIconOnly
            variant="ghost"
            aria-label="닫기"
            onPress={() => void requestClose()}
            className="absolute top-[16px] right-[16px] size-[32px] min-w-0 rounded-[13px] text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Button>
          <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
            <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
              업종별 추천
            </Modal.Heading>
            <p className="text-sm text-disabled">의뢰서 기본안 프리셋</p>
          </Modal.Header>

          <Modal.Body className="-mx-[4px] flex min-h-0 flex-1 flex-col gap-[8px] overflow-y-auto p-0 px-[4px]">
            {!rows ? (
              <LoadingState />
            ) : (
              <>
                {rows.length === 0 && (
                  <p className="rounded-[14px] bg-gray-50 py-[32px] text-center text-sm font-medium text-disabled">
                    등록된 업종 없음 · 의뢰서에 업종별 추천이 표시되지 않습니다.
                  </p>
                )}
                {rows.map((r, i) => {
                  const err = tried ? rowError(r, rows) : null;
                  return (
                    <div
                      key={r.k}
                      className="flex flex-col gap-[10px] rounded-[14px] border border-gray-200 px-[14px] py-[12px]"
                    >
                      <div className="flex items-center gap-[8px]">
                        <Input
                          variant="secondary"
                          aria-label="업종 이름"
                          placeholder="업종 이름"
                          value={r.label}
                          maxLength={LABEL_MAX}
                          aria-invalid={!!err && !r.label.trim()}
                          onChange={(e) => patch(r.k, { label: e.target.value })}
                          className="w-[200px]"
                        />
                        {err && <span className="text-xs font-medium text-danger">{err}</span>}
                        <div className="ml-auto flex items-center gap-[2px]">
                          <IconButton label="위로" isDisabled={i === 0} onPress={() => move(i, -1)}>
                            <ArrowUp />
                          </IconButton>
                          <IconButton label="아래로" isDisabled={i === rows.length - 1} onPress={() => move(i, 1)}>
                            <ArrowDown />
                          </IconButton>
                          <IconButton label="삭제" onPress={() => edit((list) => list.filter((x) => x.k !== r.k))}>
                            <Trash2 />
                          </IconButton>
                        </div>
                      </div>
                      <div role="group" aria-label={`${r.label || "새 업종"} 기본안`} className="flex flex-wrap gap-x-[18px] gap-y-[8px]">
                        {BASE_ITEMS.map((item) => (
                          <Checkbox
                            key={item}
                            isSelected={r.items.includes(item)}
                            onChange={(on) =>
                              patch(r.k, { items: on ? [...r.items, item] : r.items.filter((x) => x !== item) })
                            }
                            className={HEROUI_CHECKBOX_SCOPE}
                          >
                            <Checkbox.Content className="cursor-pointer items-center gap-[6px]">
                              <Checkbox.Control className="border border-gray-300 in-data-[selected=true]:border-accent in-data-[selected=true]:bg-accent">
                                <Checkbox.Indicator />
                              </Checkbox.Control>
                              <Label elementType="span" className="cursor-pointer text-sm font-medium text-black">
                                {ITEM_LABEL[item]}
                              </Label>
                            </Checkbox.Content>
                          </Checkbox>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {rows.length < MAX_PRESETS && (
                  <Button variant="ghost" size="sm" onPress={add} className="self-start">
                    <Plus className="size-[16px]" />
                    업종 추가
                  </Button>
                )}
              </>
            )}
          </Modal.Body>

          <Modal.Footer className="flex items-center justify-end gap-[8px] p-0">
            <Button variant="tertiary" onPress={() => void requestClose()}>
              닫기
            </Button>
            <Button
              variant="primary"
              isDisabled={!dirty || save.isPending}
              onPress={() => void submit()}
              className="font-semibold"
            >
              저장
            </Button>
          </Modal.Footer>
          {confirmDialog}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function IconButton({
  label,
  isDisabled,
  onPress,
  children,
}: {
  label: string;
  isDisabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={label}
      isDisabled={isDisabled}
      onPress={onPress}
      className="size-[32px] min-w-0 text-gray-500 [&_svg]:size-[16px]"
    >
      {children}
    </Button>
  );
}
