"use client";

import {
  Button,
  Checkbox,
  Chip,
  Input,
  Link as HeroLink,
  Modal,
  Table,
} from "@heroui/react";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Selection } from "react-aria-components";

import { StorePamphletModal } from "@/app/(client)/(main)/fixed/_components/StorePamphlet";
import { HEROUI_CHECKBOX_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { toMediaDetailViewModel } from "@/components/common/media-detail/useMediaDetailViewModel";
import { useApplyCandidates, useProxyApply } from "@/hooks/adminCollab";
import { useAdminPartnersStore } from "@/hooks/adminPartners";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useMediaDetail } from "@/hooks/media";
import { useSonner } from "@/hooks/useSonner";
import { PARTICIPANT_STATUS_LABEL } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import {
  PROXY_BLOCK_LABEL,
  canProxyApply,
  type ApplyCandidate,
} from "@/lib/collabProxy";
import {
  scopeEntries,
  type AdminCollabDetail,
  type CollabScope,
} from "@/lib/partners";
import { cn } from "@/lib/utils";

/** 고른 줄 바탕 — 공용 표(CommonTable)와 같은 연보라. */
const SELECTED_ROW = "[&[data-selected=true]>td]:bg-primary-50";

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
            className="flex h-[min(760px,90dvh)] w-full max-w-[1080px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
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
  // 매장 이름을 누르면 광고주가 보는 매장 정보 창(팜플렛).
  const [infoId, setInfoId] = useState<string | null>(null);
  const overlapped = chosen.filter((s) => s.state === "overlap");

  const blocked = items.filter((s) => PROXY_BLOCK_LABEL[s.state]);
  // 표는 지금 보이는 매장만 다룬다 — 검색으로 안 보이는 고른 매장은 그대로 둔다.
  const onSelect = (keys: Selection) =>
    setPicked((prev) => {
      const next = new Map(prev);
      for (const s of items) {
        if (PROXY_BLOCK_LABEL[s.state]) continue;
        if (keys === "all" || keys.has(s.id)) next.set(s.id, s);
        else next.delete(s.id);
      }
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
      </Modal.Header>

      <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-[12px] gap-y-[6px] rounded-[14px] bg-gray-50 px-[16px] py-[12px] text-sm">
        <dt className="text-disabled">브랜드</dt>
        <dd className="min-w-0 break-words text-black">{c.brandName}</dd>
        <dt className="text-disabled">캠페인명</dt>
        <dd className="min-w-0 break-words text-black">{c.title}</dd>
      </dl>

      <Input
        variant="secondary"
        aria-label="매장 찾기"
        placeholder="매장 ID · 매장명 · 주소 · 회원으로 찾기"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-1 flex-col gap-[8px] overflow-y-auto p-0 px-[4px]">
        <Table>
          <Table.ScrollContainer>
            <Table.Content
              aria-label="신청할 매장"
              className="min-w-[920px]"
              selectionMode="multiple"
              selectedKeys={new Set(picked.keys())}
              disabledKeys={blocked.map((s) => s.id)}
              // 막힌 매장도 이름을 눌러 매장 정보는 본다 — 고르기만 막는다.
              disabledBehavior="selection"
              onSelectionChange={onSelect}
            >
              <Table.Header>
                <Table.Column className="w-[48px] min-w-[48px] pr-0">
                  <SelectionCheckbox label="보이는 매장 모두 고르기" />
                </Table.Column>
                <Table.Column isRowHeader className="whitespace-nowrap">
                  매장
                </Table.Column>
                <Table.Column className="whitespace-nowrap">회원 연결</Table.Column>
                <Table.Column className="whitespace-nowrap">주소</Table.Column>
                <Table.Column className="whitespace-nowrap">가능 범위</Table.Column>
                <Table.Column className="whitespace-nowrap">콜라보 참여</Table.Column>
              </Table.Header>
              <Table.Body
                renderEmptyState={() => (
                  <p className="py-[40px] text-center text-sm font-medium text-disabled">
                    {list.isLoading ? "불러오는 중…" : "찾는 매장이 없어요."}
                  </p>
                )}
              >
                {items.map((s) => (
                  <CandidateRow key={s.id} s={s} onOpen={setInfoId} />
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
        {total > items.length && (
          <p className="text-xs text-disabled">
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
        <Button variant="tertiary" onPress={onDone}>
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
      {infoId && (
        <StoreInfoModal id={infoId} onClose={() => setInfoId(null)} />
      )}
    </>
  );
}

/** 매장 정보 — 광고주 콜라보 화면과 같은 팜플렛(가능 범위 · 금액까지). 비공개 매장도 관리자는 본다. */
function StoreInfoModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: store, isError } = useAdminPartnersStore(id);
  // 가까운 역 — 같은 매체 ID 의 매체 상세. 못 받아도 매장 내용은 그대로.
  const media = useMediaDetail(store?.mediaId ?? null);
  const vm = media.data ? toMediaDetailViewModel(media.data) : null;
  return (
    <StorePamphletModal
      store={store && !media.isLoading ? store : undefined}
      vm={vm}
      isError={isError}
      showFee
      showScope
      footer={null}
      onClose={onClose}
    />
  );
}

/**
 * 매장 한 줄 — 이름을 누르면 매장 정보. 신청할 수 없는 매장(폐업 · 테스트 대상 아님 · 이 콜라보 참여 중)은 못 고르고 흐리게.
 * 콜라보 참여 칸 — 이 콜라보 참여, 지금 잡혀 있는 다른 콜라보(기간이 겹치면 주황), 이 콜라보에 지난번 한 답.
 */
function CandidateRow({
  s,
  onOpen,
}: {
  s: ApplyCandidate;
  onOpen: (id: string) => void;
}) {
  const block = PROXY_BLOCK_LABEL[s.state];
  const here = s.state === "joined" ? s.status : null;
  const before = !here ? s.status : null;
  return (
    <Table.Row
      id={s.id}
      className={cn(SELECTED_ROW, block && "[&>td]:opacity-50")}
    >
      <Table.Cell className="pr-0">
        <SelectionCheckbox label={`${s.name} 고르기`} />
      </Table.Cell>
      <Table.Cell className="whitespace-nowrap">
        <span className="flex items-center gap-[6px]">
          {/* HeroUI Link 라 누르면 줄 고르기로 번지지 않는다. */}
          <HeroLink
            onPress={() => onOpen(s.id)}
            className="cursor-pointer font-semibold text-black underline underline-offset-2"
          >
            {s.name}
          </HeroLink>
          {s.hidden && (
            <Chip size="sm" variant="soft" className="shrink-0">
              비공개
            </Chip>
          )}
          {block && s.state !== "joined" && (
            <Chip size="sm" variant="soft" className="shrink-0">
              {block}
            </Chip>
          )}
        </span>
      </Table.Cell>
      <Table.Cell className="whitespace-nowrap">
        {s.linked ? "연결됨" : <span className="text-disabled">연결 전</span>}
      </Table.Cell>
      <Table.Cell className="min-w-[260px] break-keep">
        {s.address ?? "-"}
      </Table.Cell>
      <Table.Cell className="min-w-[200px]">
        <ScopeChips scope={s.scope} />
      </Table.Cell>
      <Table.Cell className="min-w-[200px] break-keep">
        <span className="flex flex-col gap-[2px]">
          {here ? (
            <span className="font-medium text-black">
              이 콜라보 {PARTICIPANT_STATUS_LABEL[here]}
            </span>
          ) : s.engaged.length ? (
            <span className="font-medium text-black">참여 중</span>
          ) : (
            <span className="text-disabled">참여 안 함</span>
          )}
          {s.engaged.map((e) => (
            <span
              key={e.id}
              className={cn("text-xs", e.overlap ? "text-warning" : "text-disabled")}
            >
              {e.brandName} {e.title} · {PARTICIPANT_STATUS_LABEL[e.status]}
              {e.overlap && " · 기간 겹침"}
            </span>
          ))}
          {before && (
            <span className="text-xs text-disabled">
              이 콜라보 {PARTICIPANT_STATUS_LABEL[before]} → 다시 신청
            </span>
          )}
        </span>
      </Table.Cell>
    </Table.Row>
  );
}

/** 가능 범위 — 가능은 초록 칩, 불가능은 빨강 칩(항목 순서대로). 고른 게 없으면 "-". */
function ScopeChips({ scope }: { scope: CollabScope }) {
  const entries = scopeEntries(scope);
  if (!entries.length) return <span className="text-disabled">-</span>;
  return (
    <span className="flex flex-wrap gap-[4px]">
      {entries.map((e) => (
        <Chip
          key={e.key}
          size="sm"
          variant="soft"
          color={e.value === "ok" ? "success" : "danger"}
        >
          {e.label}
        </Chip>
      ))}
    </span>
  );
}

/** 표 고르기 칸 — slot="selection"이라 표가 고름 · 머리 칸 전체 고르기를 맞춰 준다(공용 표와 같은 모양). */
function SelectionCheckbox({ label }: { label: string }) {
  return (
    <Checkbox slot="selection" aria-label={label} className={HEROUI_CHECKBOX_SCOPE}>
      <Checkbox.Content>
        <Checkbox.Control className="dark:outline-1 dark:outline-solid dark:-outline-offset-1 dark:outline-white/25">
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}
