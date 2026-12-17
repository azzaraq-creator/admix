"use client";

import { Button, Input, Table, ToggleButton } from "@heroui/react";
import { type ReactNode, useState } from "react";

import {
  type PopAge,
  type PopMetric,
  type PopSex,
  type PopTarget,
  type PopTargetInput,
  useAdminPopTargetCreate,
  useAdminPopTargetDelete,
  useAdminPopTargets,
  useAdminPopTargetUpdate,
} from "@/hooks/popGrid";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import { popTargetText } from "@/lib/popGrid/targetText";
import { cn } from "@/lib/utils";

// 매체 찾기 인구 분포 창과 같은 자료·순서 — 여러 개를 고르면 앞의 것이 첫 자료(칸 색 기준), 나머지는 겹쳐 본다.
const METRICS: { key: PopMetric; label: string }[] = [
  { key: "live", label: "생활인구" },
  { key: "subway", label: "지하철" },
  { key: "household", label: "거주인구" },
];
const SEXES: { key: PopSex; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "M", label: "남성" },
  { key: "F", label: "여성" },
];
const AGES: { key: PopAge; label: string }[] = [
  { key: "10", label: "10대" },
  { key: "20", label: "20대" },
  { key: "30", label: "30대" },
  { key: "40", label: "40대" },
  { key: "50", label: "50대" },
  { key: "60", label: "60대 이상" },
];

const EMPTY: PopTargetInput = {
  label: "",
  metric: "live",
  extras: [],
  sex: "all",
  ages: [],
  sortOrder: 0,
  isPublished: true,
};

const updatedText = (t: PopTarget) => {
  if (!t.updatedAt) return "-";
  const d = new Date(t.updatedAt);
  return `${d.toLocaleDateString("ko-KR")}${t.updatedBy ? ` · ${t.updatedBy}` : ""}`;
};

/**
 * 어드민 "타깃 관리" — 매체 찾기 위쪽 줄 "타깃" 버튼 목록. 고르면 인구 분포를 켜고 여기서 정한 자료·성별·연령으로 맞춘다.
 * 노출한 것만 순서(작은 수부터)대로 나온다.
 */
export function PopTargetAdminView() {
  const { data: targets = [], isLoading } = useAdminPopTargets();
  const remove = useAdminPopTargetDelete();
  const { success, error } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  // 고치는 중인 타깃 — "new"는 새로 만들기.
  const [editing, setEditing] = useState<number | "new" | null>(null);

  const handleDelete = async (t: PopTarget) => {
    const ok = await confirm({
      title: `「${t.label}」 타깃을 지우시겠습니까?`,
      description: "매체 찾기 타깃 목록에서 바로 빠집니다. 되살릴 수 없습니다.",
      confirmText: "지우기",
      cancelText: "취소",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(t.id);
      if (editing === t.id) setEditing(null);
      success(`「${t.label}」 타깃 삭제 완료`);
    } catch (err) {
      error(
        extractApiError(
          err,
          "지우지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.",
        ),
      );
    }
  };

  const editingTarget =
    editing === "new" ? null : targets.find((t) => t.id === editing);

  return (
    // 회색 바탕 위 흰 카드(AdminPanel) — 고치는 칸 · 타깃 목록을 각각 카드로(2026-11-12).
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      {confirmDialog}
      <div className="flex items-start justify-between gap-[16px]">
        <div className="flex flex-col gap-[8px]">
          <h1 className="text-2xl leading-[32px] font-bold text-black">
            타깃 관리
          </h1>
          <p className="text-sm leading-[20px] text-gray-600">
            매체 찾기 위쪽 줄 「타깃」 버튼 목록입니다. 고르면 인구 분포를 켜고
            여기서 정한 자료·성별·연령으로 맞춥니다(기간·시간대는 그대로).
            성별·연령은 생활인구에만 걸립니다.
          </p>
        </div>
        <Button
          className="shrink-0"
          onPress={() => setEditing("new")}
          isDisabled={editing === "new"}
        >
          타깃 추가
        </Button>
      </div>

      {editing != null && (editing === "new" || editingTarget) && (
        <TargetForm
          key={editing}
          target={editingTarget ?? null}
          nextOrder={Math.max(0, ...targets.map((t) => t.sortOrder)) + 1}
          onDone={() => setEditing(null)}
        />
      )}

      <AdminPanel contentClassName="gap-[12px]">
        <h2 className="text-base leading-[24px] font-semibold text-black">
          타깃 {targets.length ? `${targets.length}개` : ""}
        </h2>
        {isLoading ? (
          <p className="text-sm text-gray-500">불러오는 중…</p>
        ) : targets.length === 0 ? (
          <p className="text-sm text-gray-500">
            아직 타깃이 없습니다. 「타깃 추가」로 만들면 매체 찾기에 「타깃」
            버튼이 생깁니다.
          </p>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="타깃 목록" className="min-w-[760px]">
                <Table.Header>
                  <Table.Column id="order" className="w-[64px] text-center">
                    순서
                  </Table.Column>
                  <Table.Column id="label" isRowHeader>
                    이름
                  </Table.Column>
                  <Table.Column id="condition">조건</Table.Column>
                  <Table.Column id="published" className="text-center">
                    노출
                  </Table.Column>
                  <Table.Column id="updated">수정일</Table.Column>
                  <Table.Column id="actions" textValue="작업">
                    <span className="sr-only">작업</span>
                  </Table.Column>
                </Table.Header>
                <Table.Body>
                  {targets.map((t) => (
                    // 고치는 중인 줄은 연보라 — HeroUI 표는 칸(td)에 흰 바탕이 있어 칸마다 칠한다.
                    <Table.Row
                      key={t.id}
                      id={String(t.id)}
                      className={cn(editing === t.id && "*:bg-primary-50")}
                    >
                      <Table.Cell className="text-center text-gray-600">
                        {t.sortOrder}
                      </Table.Cell>
                      <Table.Cell className="font-semibold whitespace-nowrap text-black">
                        {t.label}
                      </Table.Cell>
                      <Table.Cell className="text-gray-700">
                        {popTargetText(t)}
                      </Table.Cell>
                      <Table.Cell className="text-center">
                        {t.isPublished ? (
                          <span className="text-success">●</span>
                        ) : (
                          <span className="text-gray-400">숨김</span>
                        )}
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-gray-600">
                        {updatedText(t)}
                      </Table.Cell>
                      <Table.Cell className="text-right whitespace-nowrap">
                        <div className="inline-flex gap-[8px]">
                          <Button
                            size="sm"
                            variant="outline"
                            onPress={() => setEditing(t.id)}
                          >
                            수정
                          </Button>
                          <Button
                            size="sm"
                            variant="tertiary"
                            onPress={() => handleDelete(t)}
                            isDisabled={remove.isPending}
                          >
                            지우기
                          </Button>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </AdminPanel>
    </div>
  );
}

/**
 * 고르는 칩 하나 — HeroUI ToggleButton(aria-pressed). 고르면 연보라 바탕.
 * 눌렀을 때 켜고 끄는 건 부르는 쪽(onClick)이 정한다 — 이미 켜진 "보이기"를 다시 눌러도 켜진 그대로.
 */
function ChoiceChip({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <ToggleButton isSelected={on} isDisabled={disabled} onChange={onClick}>
      {children}
    </ToggleButton>
  );
}

function FieldRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-[16px] max-sm:flex-col max-sm:gap-[8px]">
      <span className="flex h-[36px] w-[80px] shrink-0 items-center text-sm font-semibold text-black">
        {label}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
        {children}
        {hint && <p className="text-xs text-gray-500">{hint}</p>}
      </div>
    </div>
  );
}

/** 타깃 만들기·고치기 — 고르는 대로 아래에 매체 찾기에 보일 조건 한 줄을 보여 준다. */
function TargetForm({
  target,
  nextOrder,
  onDone,
}: {
  target: PopTarget | null;
  nextOrder: number;
  onDone: () => void;
}) {
  const create = useAdminPopTargetCreate();
  const update = useAdminPopTargetUpdate();
  const { success, error } = useSonner();
  const [form, setForm] = useState<PopTargetInput>(
    target
      ? {
          label: target.label,
          metric: target.metric,
          extras: target.extras,
          sex: target.sex,
          ages: target.ages,
          sortOrder: target.sortOrder,
          isPublished: target.isPublished,
        }
      : { ...EMPTY, sortOrder: nextOrder },
  );
  const picked = [form.metric, ...form.extras];
  const segOk = form.metric === "live";

  const pickMetric = (key: PopMetric) => {
    const next = picked.includes(key)
      ? picked.filter((k) => k !== key)
      : [...picked, key];
    if (!next.length) return;
    // 위 순서대로 — 앞의 것이 첫 자료.
    const ordered = METRICS.map((m) => m.key).filter((k) => next.includes(k));
    setForm((f) => ({ ...f, metric: ordered[0], extras: ordered.slice(1) }));
  };

  const save = async () => {
    try {
      if (target) await update.mutateAsync({ id: target.id, ...form });
      else await create.mutateAsync(form);
      success(
        target
          ? `「${form.label.trim()}」 타깃 수정 완료`
          : `「${form.label.trim()}」 타깃 생성 완료`,
      );
      onDone();
    } catch (err) {
      error(
        extractApiError(
          err,
          "저장하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.",
        ),
      );
    }
  };

  const saving = create.isPending || update.isPending;

  return (
    <AdminPanel contentClassName="gap-[20px]">
      <h2 className="text-base leading-[24px] font-bold text-black">
        {target ? `「${target.label}」 수정` : "새 타깃"}
      </h2>

      <FieldRow label="이름">
        <Input
          aria-label="타깃 이름"
          value={form.label}
          maxLength={40}
          onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
          placeholder="예: 뷰티 2030"
          className="w-full max-w-[320px]"
        />
      </FieldRow>

      <FieldRow
        label="자료"
        hint="여러 개를 고르면 앞의 것으로 칸 색을 칠하고, 나머지는 그 위에 겹쳐 보입니다."
      >
        <div className="flex flex-wrap gap-[8px]">
          {METRICS.map((m) => (
            <ChoiceChip
              key={m.key}
              on={picked.includes(m.key)}
              onClick={() => pickMetric(m.key)}
            >
              {m.label}
            </ChoiceChip>
          ))}
        </div>
      </FieldRow>

      <FieldRow
        label="성별"
        hint={segOk ? undefined : "생활인구를 고를 때만 걸립니다."}
      >
        <div className="flex flex-wrap gap-[8px]">
          {SEXES.map((s) => (
            <ChoiceChip
              key={s.key}
              on={form.sex === s.key}
              disabled={!segOk}
              onClick={() => setForm((f) => ({ ...f, sex: s.key }))}
            >
              {s.label}
            </ChoiceChip>
          ))}
        </div>
      </FieldRow>

      <FieldRow
        label="연령"
        hint={
          segOk
            ? "여러 개를 고를 수 있습니다. 하나도 안 고르면 전 연령입니다."
            : "생활인구를 고를 때만 걸립니다."
        }
      >
        <div className="flex flex-wrap gap-[8px]">
          <ChoiceChip
            on={!form.ages.length}
            disabled={!segOk}
            onClick={() => setForm((f) => ({ ...f, ages: [] }))}
          >
            전체
          </ChoiceChip>
          {AGES.map((a) => (
            <ChoiceChip
              key={a.key}
              on={form.ages.includes(a.key)}
              disabled={!segOk}
              onClick={() =>
                setForm((f) => ({
                  ...f,
                  ages: f.ages.includes(a.key)
                    ? f.ages.filter((x) => x !== a.key)
                    : AGES.map((x) => x.key).filter(
                        (k) => k === a.key || f.ages.includes(k),
                      ),
                }))
              }
            >
              {a.label}
            </ChoiceChip>
          ))}
        </div>
      </FieldRow>

      <FieldRow label="순서" hint="작은 수부터 위에 나옵니다.">
        <Input
          type="number"
          aria-label="타깃 순서"
          value={form.sortOrder}
          onChange={(e) =>
            setForm((f) => ({ ...f, sortOrder: Number(e.target.value) || 0 }))
          }
          className="w-[100px]"
        />
      </FieldRow>

      <FieldRow label="노출">
        <div className="flex flex-wrap gap-[8px]">
          <ChoiceChip
            on={form.isPublished}
            onClick={() => setForm((f) => ({ ...f, isPublished: true }))}
          >
            보이기
          </ChoiceChip>
          <ChoiceChip
            on={!form.isPublished}
            onClick={() => setForm((f) => ({ ...f, isPublished: false }))}
          >
            숨기기
          </ChoiceChip>
        </div>
      </FieldRow>

      <div className="flex flex-wrap items-center justify-between gap-[12px] border-t border-separator pt-[16px]">
        <p className="text-sm text-gray-700">
          매체 찾기에 보일 조건:{" "}
          <span className="font-semibold text-primary">
            {popTargetText(form)}
          </span>
        </p>
        <div className="flex gap-[8px]">
          <Button variant="tertiary" onPress={onDone} isDisabled={saving}>
            취소
          </Button>
          <Button onPress={save} isDisabled={saving || !form.label.trim()}>
            {target ? "저장" : "만들기"}
          </Button>
        </div>
      </div>
    </AdminPanel>
  );
}
