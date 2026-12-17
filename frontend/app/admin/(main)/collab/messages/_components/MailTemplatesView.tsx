"use client";

import {
  Button,
  Chip,
  Input,
  Modal,
  Separator,
  Switch,
  Tabs,
  Tooltip,
} from "@heroui/react";
import type { JSONContent } from "@tiptap/react";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import {
  useMailPreview,
  useMailTemplates,
  useSaveMailTemplate,
  useTestMailTemplate,
  useUploadMailImage,
  type MailDraft,
  type MailMember,
  type MailTemplate,
  type MailTemplateBoard,
  type MailVariable,
} from "@/hooks/adminMail";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { API_BASE_URL } from "@/lib/api";
import { extractApiError } from "@/lib/apiError";
import { dotDateTime } from "@/lib/adminCollab";
import { cn } from "@/lib/utils";

import { MailBodyEditor, docKey, hasButton, useMailBodyEditor } from "./MailBodyEditor";
import { MailButtonStyleField } from "./MailButtonStyleField";
import {
  EditRow,
  InfoList,
  KindField,
  LinkInfo,
  SituationList,
  useDebounced,
} from "./messageUi";

const TEST_EMAIL_KEY = "admix-mail-test-email";
const MEMBER_LABEL = { advertiser: "광고주", partner: "제휴사" } as const;
const AD_PREFIX = "(광고) ";

type Target = "subject" | "body" | "button";

function sameFields(a: MailDraft, b: MailDraft) {
  return (
    a.enabled === b.enabled &&
    a.subject === b.subject &&
    a.button === b.button &&
    a.ad === b.ad &&
    JSON.stringify(a.buttonStyle) === JSON.stringify(b.buttonStyle) &&
    docKey(a.body) === docKey(b.body)
  );
}

/**
 * 메일 탭 — 상황마다 켜고 끄기 · 제목 · 본문 전체(에디터) · 버튼(이름 · 색 · 모양 · 주소) · 안내/광고를 고친다.
 * 로고 · 광고 메일 수신거부 바닥글은 서버가 붙이고, 미리보기는 서버가 만든 실제 메일이다.
 */
export function MailTemplatesView() {
  const { data, isLoading } = useMailTemplates();
  const [picked, setPicked] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const { confirm, confirmDialog } = useAdminConfirm();

  if (isLoading || !data) return <LoadingState />;
  const current =
    data.templates.find((t) => t.key === picked) ?? data.templates[0];

  const leave = async () =>
    !dirty ||
    (await confirm({
      title: "저장하지 않은 내용이 있습니다",
      description: "다른 메일로 가면 고친 내용이 사라집니다.",
      confirmText: "이동",
    }));

  const pick = async (key: string) => {
    if (key === current.key || !(await leave())) return;
    setDirty(false);
    setPicked(key);
  };

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex flex-col gap-[16px] lg:flex-row lg:items-start">
        <SituationList
          items={data.templates.map((t) => ({
            key: t.key,
            label: t.label,
            group: t.group,
            when: t.when,
            muted: !t.current.enabled,
            tags: t.members.map((m) => (
              <Chip
                key={m}
                size="sm"
                variant="soft"
                color={m === "advertiser" ? "accent" : "warning"}
              >
                {MEMBER_LABEL[m]}
              </Chip>
            )),
            chips: (
              <>
                {t.current.ad && <Chip size="sm">광고</Chip>}
                {!t.current.enabled && <Chip size="sm">꺼짐</Chip>}
              </>
            ),
          }))}
          current={current.key}
          onPick={pick}
        />
        <MailEditor
          key={`${current.key}-${current.updatedAt ?? ""}`}
          board={data}
          template={current}
          onDirty={setDirty}
        />
      </div>
      {confirmDialog}
    </div>
  );
}

function MailEditor({
  board,
  template,
  onDirty,
}: {
  board: MailTemplateBoard;
  template: MailTemplate;
  onDirty: (dirty: boolean) => void;
}) {
  const save = useSaveMailTemplate();
  const { alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const saved = template.current;
  const [form, setForm] = useState<MailDraft>(saved);
  const [testing, setTesting] = useState(false);
  // 미리보기 · 시험 보내기 예시의 회원 유형(광고주 · 제휴사가 같이 받는 메일).
  const [member, setMember] = useState<MailMember>(template.members[0]);
  // 넣을 값이 들어갈 칸 — 마지막으로 누른 칸(처음엔 본문).
  const [target, setTarget] = useState<Target>("body");
  const subjectRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLInputElement>(null);

  const { limits } = board;
  const dirty = !sameFields(form, saved);
  // 에디터 onUpdate 는 처음 만든 함수를 계속 쓰므로 앞 값에 덧붙인다.
  const set = (patch: Partial<MailDraft>) =>
    setForm((prev) => ({ ...prev, ...patch }));
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const editor = useMailBodyEditor(template.current.body, (body) => set({ body }));
  const load = (fields: MailDraft) => {
    editor?.commands.setContent(fields.body as JSONContent, { emitUpdate: false });
    setForm(fields);
  };

  // 광고로 바꾸면 제목 앞에 (광고)를 붙이고, 안내로 바꾸면 뗀다.
  const setAd = (ad: boolean) => {
    const bare = form.subject.startsWith(AD_PREFIX.trim())
      ? form.subject.slice(AD_PREFIX.trim().length).trimStart()
      : form.subject;
    set({ ad, subject: ad ? AD_PREFIX + bare : bare });
  };

  const insertVar = (v: MailVariable) => {
    const token = `#{${v.name}}`;
    if (target === "body") {
      if (!editor) return;
      const chain = editor.chain().focus();
      // 묶음 값(목록)은 문단 하나에 혼자 있어야 목록으로 그려진다.
      if (v.block)
        chain.insertContent({ type: "paragraph", content: [{ type: "text", text: token }] }).run();
      else chain.insertContent(token).run();
      return;
    }
    const el = (target === "subject" ? subjectRef : buttonRef).current;
    const value = target === "subject" ? form.subject : form.button;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? start;
    set({ [target]: value.slice(0, start) + token + value.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const fail = (title: string) => async (err: unknown) => {
    await alert({ title, description: extractApiError(err), confirmText: "확인" });
  };

  const upload = useUploadMailImage();
  const uploadImage = async (file: File) => {
    try {
      return await upload.mutateAsync(file);
    } catch (err) {
      await fail("사진 올리기 실패")(err);
      return null;
    }
  };

  const submit = async () => {
    try {
      await save.mutateAsync({ key: template.key, fields: form });
      success(`'${template.label}' 메일 저장 완료`);
    } catch (err) {
      await fail("저장 실패")(err);
    }
  };



  const bodyHasButton = hasButton(form.body);
  const variables = (
    <div className="flex flex-wrap items-center gap-[6px] border-b border-gray-100 px-[12px] py-[8px]">
      <span className="mr-[2px] text-xs text-disabled">넣을 값</span>
      {template.variables.map((v) => (
        <Tooltip key={v.name} delay={200} closeDelay={0}>
          <Button
            size="sm"
            variant="tertiary"
            aria-label={`${v.name} 넣기 — ${v.desc}`}
            onPress={() => insertVar(v)}
            className="h-[26px] min-w-0 rounded-[8px] px-[8px] text-[12px]"
          >
            {`#{${v.name}}`}
          </Button>
          <Tooltip.Content className="max-w-[280px]">
            {v.desc}
            {v.block && " · 한 줄에 이것만 두면 목록으로 들어갑니다."}
          </Tooltip.Content>
        </Tooltip>
      ))}
      {template.variables.length === 0 && (
        <span className="text-xs text-disabled">없음</span>
      )}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[16px] xl:flex-row xl:items-start">
      <AdminPanel
        className="min-w-0 flex-1"
        contentClassName="gap-[20px]"
        title={template.label}
        right={
          <Switch
            size="sm"
            className="[--switch-control-bg-checked:var(--color-primary)] [--switch-control-bg-checked-hover:var(--color-primary-600)]"
            isSelected={form.enabled}
            onChange={(enabled) => set({ enabled })}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb className="bg-surface!" />
              </Switch.Control>
              <span className="text-sm text-gray-600">
                {form.enabled ? "자동 발송 켜짐" : "자동 발송 꺼짐"}
              </span>
            </Switch.Content>
          </Switch>
        }
      >
        <InfoList
          rows={[
            ["보내는 때", template.when],
            ["받는 사람", template.to],
          ]}
        />

        <EditRow label="종류">
          <KindField
            ad={form.ad}
            onChange={setAd}
            help="마케팅 이메일에 동의한 회원에게만 갑니다."
          />
        </EditRow>

        <EditRow label="제목">
          <Input
            variant="secondary"
            fullWidth
            aria-label="제목"
            maxLength={limits.subject}
            ref={subjectRef}
            value={form.subject}
            onFocus={() => setTarget("subject")}
            onChange={(e) => set({ subject: e.target.value })}
          />
          {form.ad && (
            <p className="mt-[6px] text-xs text-disabled">광고는 (광고)로 시작합니다.</p>
          )}
        </EditRow>

        <div className="flex flex-col gap-[8px]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
            <span className="text-sm font-semibold text-black">본문</span>
            <span className="text-xs text-disabled">
              {form.ad ? "로고 · 수신거부는 자동으로 붙습니다." : "로고는 자동으로 붙습니다."}
            </span>
          </div>
          <div onFocusCapture={() => setTarget("body")}>
            <MailBodyEditor
              editor={editor}
              variables={variables}
              button={{ label: form.button, style: form.buttonStyle }}
              image={{ brand: template.brandImage, upload: uploadImage }}
            />
          </div>
        </div>

        <EditRow
          label="버튼"
          help={bodyHasButton ? undefined : "본문에 버튼이 없습니다. 툴바의 [버튼]으로 넣습니다."}
        >
          <MailButtonStyleField
            label={form.button}
            style={form.buttonStyle}
            maxLength={limits.button}
            labelRef={buttonRef}
            onLabel={(button) => set({ button })}
            onLabelFocus={() => setTarget("button")}
            onStyle={(patch) => set({ buttonStyle: { ...form.buttonStyle, ...patch } })}
          />
        </EditRow>

        <LinkInfo url={template.linkUrl} />
        <Separator />

        <div className="flex flex-wrap items-center justify-end gap-[8px]">
          {dirty && (
            <Button variant="tertiary" onPress={() => load(saved)}>
              취소
            </Button>
          )}
          <Button variant="tertiary" onPress={() => setTesting(true)}>
            시험 보내기
          </Button>
          <Button
            variant="primary"
            onPress={submit}
            isDisabled={!dirty || save.isPending}
          >
            {save.isPending ? "저장 중…" : "저장"}
          </Button>
        </div>
        {template.updatedAt && (
          <p className="-mt-[12px] text-xs text-disabled">
            {dotDateTime(template.updatedAt)} {template.updatedBy ?? ""} 저장
          </p>
        )}
      </AdminPanel>

      <MailPreviewPane
        templateKey={template.key}
        fields={form}
        members={template.members}
        member={member}
        onMember={setMember}
      />
      <TestSendModal
        isOpen={testing}
        onOpenChange={setTesting}
        templateKey={template.key}
        fields={form}
        member={member}
      />
      {confirmDialog}
    </div>
  );
}

/** 미리보기 — 서버가 예시 값으로 만든 실제 메일. 글이 맞지 않으면 앞 미리보기를 흐리게 두고 이유를 보여 준다.
 * 광고주 · 제휴사가 같이 받는 메일은 오른쪽 위에서 어느 유형의 예시로 볼지 고른다. */
function MailPreviewPane({
  templateKey,
  fields,
  members,
  member,
  onMember,
}: {
  templateKey: string;
  fields: MailDraft;
  members: MailMember[];
  member: MailMember;
  onMember: (member: MailMember) => void;
}) {
  const debounced = useDebounced(fields, 400);
  const { data } = useMailPreview(templateKey, debounced, member);
  const [shown, setShown] = useState<{ subject: string; html: string } | null>(
    null,
  );
  const [height, setHeight] = useState(480);
  if (data?.html != null && (data.html !== shown?.html || data.subject !== shown?.subject))
    setShown({ subject: data.subject, html: data.html });
  const error = data?.error ?? null;

  return (
    <div className="flex flex-col gap-[8px] xl:sticky xl:top-[24px] xl:w-[480px] xl:shrink-0">
      <div className="flex items-end justify-between gap-[12px] px-[4px]">
        <div className="flex flex-col gap-[2px]">
          <p className="text-xs font-semibold text-disabled">미리보기</p>
          <p className="text-xs text-disabled">아래 내용은 예시 값입니다.</p>
        </div>
        {members.length > 1 && (
          <Tabs
            selectedKey={member}
            onSelectionChange={(key) => onMember(key as MailMember)}
          >
            <Tabs.ListContainer className="w-fit rounded-[14px]">
              <Tabs.List aria-label="예시 회원 유형">
                {members.map((m) => (
                  <Tabs.Tab
                    key={m}
                    id={m}
                    className="h-[28px] rounded-[10px] px-[10px] text-xs whitespace-nowrap"
                  >
                    {MEMBER_LABEL[m]} 버전
                    <Tabs.Indicator className="rounded-[10px]" />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>
        )}
      </div>
      <div
        className={cn(
          "overflow-hidden rounded-[20px] bg-surface ring-1 ring-gray-200",
          error && "opacity-50",
        )}
      >
        {shown ? (
          <>
            <div className="flex flex-col gap-[2px] border-b border-gray-100 px-[16px] py-[12px]">
              <span className="text-xs text-disabled">admix</span>
              <span className="break-keep text-sm font-semibold text-black">
                {shown.subject}
              </span>
            </div>
            <iframe
              title="메일 미리보기"
              sandbox="allow-same-origin"
              srcDoc={`<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">${shown.html.replaceAll('src="/uploads/', `src="${API_BASE_URL}/uploads/`)}</body></html>`}
              className="block w-full"
              style={{ height }}
              onLoad={(e) => {
                const doc = e.currentTarget.contentDocument;
                if (doc) setHeight(doc.body.scrollHeight);
              }}
            />
          </>
        ) : (
          <LoadingState />
        )}
      </div>
      {error && (
        <p className="px-[4px] text-xs text-[var(--danger)]">{error}</p>
      )}
    </div>
  );
}

/** 시험 보내기 — 화면의(저장 전) 글을 예시 값으로 채워 주소 하나에. */
function TestSendModal({
  isOpen,
  onOpenChange,
  templateKey,
  fields,
  member,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  templateKey: string;
  fields: MailDraft;
  member: MailMember;
}) {
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="시험 보내기"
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
              시험 보내기
            </Modal.Heading>
          </Modal.Header>
          {isOpen && (
            <TestSendBody
              templateKey={templateKey}
              fields={fields}
              member={member}
              onClose={() => onOpenChange(false)}
            />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function TestSendBody({
  templateKey,
  fields,
  member,
  onClose,
}: {
  templateKey: string;
  fields: MailDraft;
  member: MailMember;
  onClose: () => void;
}) {
  const test = useTestMailTemplate();
  const { success } = useSonner();
  const [email, setEmail] = useState(
    () =>
      (typeof window !== "undefined" &&
        window.localStorage.getItem(TEST_EMAIL_KEY)) ||
      "",
  );
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    try {
      await test.mutateAsync({ key: templateKey, fields, email, member });
      window.localStorage.setItem(TEST_EMAIL_KEY, email);
      success("보냈습니다. 메일함을 확인해 주시기 바랍니다.");
      onClose();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <>
      <div className="flex flex-col gap-[6px]">
        <Input
          variant="secondary"
          fullWidth
          autoFocus
          type="email"
          aria-label="받을 이메일 주소"
          placeholder="받을 이메일 주소"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
        />
        {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      </div>
      <div className="flex justify-end gap-[8px]">
        <Button variant="tertiary" onPress={onClose}>
          취소
        </Button>
        <Button
          variant="primary"
          onPress={send}
          isDisabled={!email.trim() || test.isPending}
        >
          {test.isPending ? "보내는 중…" : "보내기"}
        </Button>
      </div>
    </>
  );
}
