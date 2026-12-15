"use client";

import { Button, Checkbox, Chip, Input, Label, Modal } from "@heroui/react";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { useApplyCandidates, useProxyApply } from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { PARTICIPANT_STATUS_LABEL } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import {
  PROXY_BLOCK_LABEL,
  canProxyApply,
  overlapText,
  type ApplyCandidate,
} from "@/lib/collabProxy";
import type { AdminCollabDetail } from "@/lib/partners";
import { cn } from "@/lib/utils";

const CHECKBOX_ACCENT =
  "[--app-accent:var(--accent)] [--app-accent-foreground:var(--accent-foreground)]";

/**
 * 매장 모집 탭 "대신 신청" — 전화 등으로 받은 신청을 협업 확정 매장 여러 곳에 한 번에 넣는다.
 * 모집을 마감하기 전까지(모집 기간이 지나도). 기간이 겹치는 콜라보에 잡혀 있는 매장은 한 번 더 묻는다.
 */
export function ProxyApplyButton({ c }: { c: AdminCollabDetail }) {
  const [open, setOpen] = useState(false);
  if (!canProxyApply(c)) return null;
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        대신 신청
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container placement="center" className="px-[16px] sm:px-0">
          <Modal.Dialog
            aria-label="대신 신청"
            className="flex h-[min(680px,90dvh)] w-full max-w-[560px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
          >
            <Modal.CloseTrigger
              aria-label="닫기"
              className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
            >
              <X className="size-[18px]" />
            </Modal.CloseTrigger>
            {open && <ApplyForm c={c} onDone={() => setOpen(false)} />}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

function ApplyForm({
  c,
  onDone,
}: {
  c: AdminCollabDetail;
  onDone: () => void;
}) {
  const apply = useProxyApply();
  const { success, error } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setKeyword(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);
  const list = useApplyCandidates(c.id, keyword);
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  // 고른 매장은 검색어를 바꿔도 남는다.
  const [picked, setPicked] = useState<Map<string, ApplyCandidate>>(
    () => new Map(),
  );
  const chosen = [...picked.values()];
  const overlapped = chosen.filter((s) => s.state === "overlap");

  const toggle = (s: ApplyCandidate, on: boolean) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (on) next.set(s.id, s);
      else next.delete(s.id);
      return next;
    });

  const submit = async () => {
    if (
      overlapped.length &&
      !(await confirm({
        title: "기간이 겹치는 매장이 있어요",
        description: (
          <span className="flex flex-col gap-[4px]">
            {overlapped.map((s) => (
              <span key={s.id}>
                {s.name}
                {s.overlap && ` · ${s.overlap.brandName} ${s.overlap.title}`}
              </span>
            ))}
            <span>그래도 신청할까요?</span>
          </span>
        ),
        confirmText: "신청",
      }))
    )
      return;
    try {
      await apply.mutateAsync({
        collabId: c.id,
        storeIds: chosen.map((s) => s.id),
        force: overlapped.length > 0,
      });
      success(`${chosen.length}곳을 대신 신청했어요.`);
      onDone();
    } catch (err) {
      error("신청하지 못했어요.", extractApiError(err));
    }
  };

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
          대신 신청
        </Modal.Heading>
        <p className="truncate text-sm text-tone-4a5565">
          {c.brandName} · {c.title}
        </p>
      </Modal.Header>

      <Input
        variant="secondary"
        aria-label="매장 찾기"
        placeholder="매장 ID · 매장명 · 주소 · 회원으로 찾기"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-1 flex-col overflow-y-auto p-0 px-[4px]">
        {list.isLoading ? (
          <p className="py-[12px] text-sm text-disabled">불러오는 중…</p>
        ) : items.length ? (
          <ul className="flex flex-col">
            {items.map((s, i) => (
              <li
                key={s.id}
                className={i > 0 ? "border-t border-gray-100" : undefined}
              >
                <CandidateRow
                  s={s}
                  picked={picked.has(s.id)}
                  onPick={(on) => toggle(s, on)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-[12px] text-sm text-disabled">찾는 매장이 없어요.</p>
        )}
        {total > items.length && (
          <p className="py-[8px] text-xs text-disabled">
            {total}곳 중 {items.length}곳만 보여요. 검색으로 좁혀 주세요.
          </p>
        )}
      </Modal.Body>

      <Modal.Footer className="flex items-center justify-end gap-[8px] p-0">
        {chosen.length > 0 && (
          <Button
            variant="ghost"
            className="mr-auto"
            onPress={() => setPicked(new Map())}
          >
            선택 풀기
          </Button>
        )}
        <Button variant="secondary" onPress={onDone}>
          닫기
        </Button>
        <Button
          variant="primary"
          isDisabled={!chosen.length || apply.isPending}
          onPress={() => void submit()}
          className="font-semibold"
        >
          {chosen.length ? `${chosen.length}곳 신청` : "매장을 골라 주세요"}
        </Button>
      </Modal.Footer>
      {confirmDialog}
    </>
  );
}

/** 매장 한 줄 — 신청할 수 없는 매장은 흐리게, 까닭 · 기간 겹침 · 지난 답은 아랫줄에. */
function CandidateRow({
  s,
  picked,
  onPick,
}: {
  s: ApplyCandidate;
  picked: boolean;
  onPick: (on: boolean) => void;
}) {
  const block = PROXY_BLOCK_LABEL[s.state];
  const sub = [
    s.storeCode,
    s.members.length ? s.members.join(", ") : "회원 없음",
    s.address,
  ]
    .filter(Boolean)
    .join(" · ");
  const note =
    s.state === "joined" && s.status
      ? `참여 중 · ${PARTICIPANT_STATUS_LABEL[s.status]}`
      : block
        ? block
        : s.status
          ? `${PARTICIPANT_STATUS_LABEL[s.status]} → 다시 신청`
          : null;
  return (
    <Checkbox
      isSelected={picked}
      isDisabled={!!block}
      onChange={onPick}
      className={cn(CHECKBOX_ACCENT, "w-full min-w-0")}
    >
      <Checkbox.Content className="w-full cursor-pointer items-center gap-[10px] py-[12px] data-[disabled=true]:cursor-default">
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="flex min-w-0 items-center gap-[6px]">
            <Label
              elementType="span"
              className="cursor-[inherit] truncate text-sm font-semibold text-black"
            >
              {s.name}
            </Label>
            {s.hidden && (
              <Chip size="sm" variant="soft" className="shrink-0">
                비공개
              </Chip>
            )}
          </span>
          <span className="truncate text-xs text-disabled">{sub}</span>
          {note && <span className="text-xs text-tone-4a5565">{note}</span>}
          {s.overlap && (
            <span className="text-xs text-warning">{overlapText(s.overlap)}</span>
          )}
        </span>
      </Checkbox.Content>
    </Checkbox>
  );
}
