"use client";

import {
  Button,
  Chip,
  Input,
  Label,
  Modal,
  Radio,
  RadioGroup,
  Separator,
  Switch,
  TextArea,
  Tooltip,
} from "@heroui/react";
import { ImageIcon, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";

import { HEROUI_ACCENT_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import { HeroField } from "@/app/admin/(main)/media/_components/heroFields";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import {
  useKakaoTemplates,
  useSaveKakaoFrame,
  useSaveKakaoTemplate,
  useTestKakaoTemplate,
  useUploadKakaoImage,
  type KakaoAlimtalk,
  type KakaoImageMode,
  type KakaoTemplate,
  type KakaoTemplateBoard,
  type KakaoTemplateFields,
} from "@/hooks/adminKakao";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import { dotDateTime } from "@/lib/adminCollab";
import { isOptimizable, mediaSrc } from "@/lib/media";
import { cn } from "@/lib/utils";

import {
  EditRow,
  InfoList,
  LinkInfo,
  SituationList,
} from "./messageUi";

const IMAGE_LABEL: Record<KakaoImageMode, string> = {
  none: "글만",
  brand: "콜라보 브랜드 사진",
  upload: "사진 올리기",
};
const VAR_RE = /#\{([^{}\s]+)\}/g;
const TEST_PHONE_KEY = "admix-kakao-test-phone";

/** 백엔드 kakao_template_service.fill 과 같은 규칙 — 값이 빈 변수가 든 줄은 빼고, 빈 줄이 겹치면 하나로. */
function fill(body: string, values: Record<string, string>) {
  const out: string[] = [];
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const names = [...line.matchAll(VAR_RE)].map((m) => m[1]);
    if (names.some((n) => !(values[n] ?? "").trim())) continue;
    const filled = line.replace(VAR_RE, (_, n: string) => values[n]);
    if (!filled.trim() && (!out.length || !out[out.length - 1].trim()))
      continue;
    out.push(filled.trimEnd());
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join("\n");
}

type KakaoDraft = KakaoTemplateFields;

const sameFields = (a: KakaoDraft, b: KakaoDraft) =>
  a.enabled === b.enabled &&
  a.ad === b.ad &&
  a.body === b.body &&
  a.button === b.button &&
  a.imageMode === b.imageMode &&
  (a.imageMode !== "upload" || a.imageUrl === b.imageUrl);

/**
 * 카카오톡 탭(/admin/collab/messages?tab=kakao) — 제휴사에게 가는 카카오 브랜드메시지의 상황별 문구 · 버튼 이름 · 사진.
 * 보내기는 자유형이라 솔라피에 템플릿을 등록하지 않고, 여기서 저장하면 다음에 보내는 것부터 바뀐다.
 * 알림톡으로 바뀐 상황은 카카오 검수를 받은 문구 그대로만 나가 보기만 하고 켜고 끄기만 저장한다(AlimtalkEditor).
 * 안내 / 광고는 상황마다 정해져 있다(새 콜라보 소식은 광고) — 화면에서 고르지 않는다.
 * 안내는 본문만, 광고는 끝에 수신거부 · 문의 줄이 붙고 밤엔 아침 8시에 간다.
 * "(광고) admix"는 카카오가 말풍선 위 채널 이름에 붙여 본문엔 넣지 않는다.
 * 수신거부 · 문의 줄은 광고에 똑같이 붙는 공통 칸이라 본문과 따로 "수정" 창에서 고친다.
 */
export function KakaoTemplatesView() {
  const { data, isLoading } = useKakaoTemplates();
  const [picked, setPicked] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const { confirm, confirmDialog } = useAdminConfirm();

  if (isLoading || !data) return <LoadingState />;
  const current =
    data.templates.find((t) => t.key === picked) ?? data.templates[0];

  const leave = async () =>
    !dirty ||
    (await confirm({
      title: "저장하지 않은 내용이 있어요",
      description: "다른 카카오톡으로 가면 고친 내용이 사라져요.",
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
            chips: (
              <>
                {t.alimtalk && <Chip size="sm">알림톡</Chip>}
                {!t.alimtalk && t.current.ad && <Chip size="sm">광고</Chip>}
                {!t.current.enabled && <Chip size="sm">꺼짐</Chip>}
              </>
            ),
          }))}
          current={current.key}
          onPick={pick}
        />
        {current.alimtalk ? (
          <AlimtalkEditor
            key={`${current.key}-${current.current.enabled}`}
            template={current}
            alimtalk={current.alimtalk}
            onDirty={setDirty}
          />
        ) : (
          <TemplateEditor
            key={`${current.key}-${current.updatedAt ?? ""}-${current.current.enabled}`}
            board={data}
            template={current}
            onDirty={setDirty}
          />
        )}
      </div>
      {confirmDialog}
    </div>
  );
}

function TemplateEditor({
  board,
  template,
  onDirty,
}: {
  board: KakaoTemplateBoard;
  template: KakaoTemplate;
  onDirty: (dirty: boolean) => void;
}) {
  const save = useSaveKakaoTemplate();
  const upload = useUploadKakaoImage();
  const { alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const saved = template.current;
  const [form, setForm] = useState<KakaoDraft>(saved);
  const [testing, setTesting] = useState(false);
  const [framing, setFraming] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { limits, frame } = board;
  const dirty = !sameFields(form, saved);
  const set = (patch: Partial<KakaoDraft>) => {
    const next = { ...form, ...patch };
    setForm(next);
    onDirty(!sameFields(next, saved));
  };

  const samples = Object.fromEntries(
    template.variables.map((v) => [v.name, v.sample]),
  );
  const filled = fill(form.body, samples);
  const text = (
    form.ad ? [filled, "", frame.optOut, frame.contact] : [filled]
  ).join("\n");
  const withImage = form.imageMode !== "none";
  const maxLen = withImage ? limits.imageText : limits.text;
  const maxBreaks = withImage ? limits.imageBreaks : limits.textBreaks;
  const breaks = text.split("\n").length - 1;
  const over = text.length > maxLen || breaks > maxBreaks;

  const insertVar = (name: string) => {
    const el = bodyRef.current;
    const token = `#{${name}}`;
    const start = el?.selectionStart ?? form.body.length;
    const end = el?.selectionEnd ?? start;
    set({ body: form.body.slice(0, start) + token + form.body.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const url = await upload.mutateAsync(file);
      set({ imageMode: "upload", imageUrl: url });
    } catch (err) {
      await alert({
        title: "사진을 올리지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  const submit = async () => {
    try {
      await save.mutateAsync({ key: template.key, fields: form });
      onDirty(false);
      success(`'${template.label}' 카카오톡을 저장했어요.`);
    } catch (err) {
      await alert({
        title: "저장하지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };



  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[16px] xl:flex-row xl:items-start">
      <AdminPanel
        className="min-w-0 flex-1"
        contentClassName="gap-[20px]"
        title={template.label}
        right={
          <AutoSendSwitch
            on={form.enabled}
            onChange={(v) => set({ enabled: v })}
          />
        }
      >
        <InfoList
          rows={[
            ["보내는 때", template.when],
            ["받는 사람", template.to],
          ]}
        />

        <EditRow label="사진" help={`사진이 있으면 ${limits.imageText}자까지`}>
          <div className={cn(HEROUI_ACCENT_SCOPE, "flex flex-col gap-[12px]")}>
            <RadioGroup
              aria-label="사진"
              orientation="horizontal"
              value={form.imageMode}
              onChange={(v) => {
                const mode = v as KakaoImageMode;
                if (mode === "upload" && !form.imageUrl) {
                  fileRef.current?.click();
                  return;
                }
                set({ imageMode: mode });
              }}
              className="flex flex-wrap gap-x-[20px] gap-y-[8px]"
            >
              {template.imageModes.map((m) => (
                <Radio key={m} value={m} className="mt-0">
                  <Radio.Content className="flex cursor-pointer items-center gap-[8px]">
                    <Radio.Control>
                      <Radio.Indicator />
                    </Radio.Control>
                    <Label className="cursor-pointer text-sm text-gray-900">
                      {IMAGE_LABEL[m]}
                    </Label>
                  </Radio.Content>
                </Radio>
              ))}
            </RadioGroup>
            {form.imageMode === "brand" && (
              <p className="text-xs text-disabled">
                콜라보마다 해당 브랜드 사진이 붙어요.
              </p>
            )}
            {form.imageMode === "upload" && form.imageUrl && (
              <div className="flex items-end gap-[12px]">
                <div className="w-[160px] overflow-hidden rounded-[12px] bg-gray-100">
                  <Image
                    src={mediaSrc(form.imageUrl)}
                    alt="보낼 사진"
                    width={800}
                    height={400}
                    unoptimized={!isOptimizable(form.imageUrl)}
                    className="h-auto w-full"
                  />
                </div>
                <Button
                  size="sm"
                  variant="tertiary"
                  onPress={() => fileRef.current?.click()}
                  isDisabled={upload.isPending}
                >
                  {upload.isPending ? "올리는 중…" : "사진 바꾸기"}
                </Button>
              </div>
            )}
            {form.imageMode === "upload" && (
              <p className="text-xs text-disabled">
                가로 800px 권장 · 2:1 ~ 3:4 밖은 잘려요.
              </p>
            )}
            {/* 숨긴 파일 입력 — "사진 올리기" · "사진 바꾸기"가 연다. */}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </EditRow>
        <Separator />

        <EditRow label="본문">
          <div className="flex flex-col gap-[8px]">
            <TextArea
              ref={bodyRef}
              aria-label="본문"
              rows={12}
              className="resize-y rounded-[19px] leading-[22px]"
              value={form.body}
              onChange={(e) => set({ body: e.target.value })}
            />
            {form.ad && (
              <FrameBox
                text={`${frame.optOut}\n${frame.contact}`}
                onEdit={() => setFraming(true)}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-[8px]">
              <div className="flex flex-wrap gap-[6px]">
                {template.variables.map((v) => (
                  <Tooltip key={v.name} delay={200} closeDelay={0}>
                    <Button
                      size="sm"
                      variant="tertiary"
                      aria-label={`${v.name} 넣기 — ${v.desc}`}
                      onPress={() => insertVar(v.name)}
                    >
                      {`#{${v.name}}`}
                    </Button>
                    <Tooltip.Content className="max-w-[280px]">
                      {v.desc}
                    </Tooltip.Content>
                  </Tooltip>
                ))}
                {template.variables.length === 0 && (
                  <span className="text-xs text-disabled">
                    이 상황엔 넣을 값이 없어요.
                  </span>
                )}
              </div>
              <span
                className={cn(
                  "text-xs",
                  over ? "font-semibold text-[var(--danger)]" : "text-disabled",
                )}
              >
                {text.length.toLocaleString()} / {maxLen.toLocaleString()}자 ·
                줄바꿈 {breaks} / {maxBreaks}
              </span>
            </div>
          </div>
        </EditRow>
        <Separator />

        <EditRow label="버튼 이름">
          <Input
            variant="secondary"
            aria-label="버튼 이름"
            className="w-full max-w-[320px]"
            maxLength={limits.button}
            value={form.button}
            onChange={(e) => set({ button: e.target.value })}
          />
          <p className="mt-[6px] text-xs text-disabled">
            {form.button.length} / {limits.button}자
          </p>
        </EditRow>
        <LinkInfo url={template.linkUrl} />
        <Separator />

        <div className="flex flex-wrap items-center justify-end gap-[8px]">
          {dirty && (
            <Button
              variant="tertiary"
              onPress={() => {
                setForm(template.current);
                onDirty(false);
              }}
            >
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

      <KakaoPreview
        text={text}
        button={form.button}
        imageMode={form.imageMode}
        imageUrl={form.imageUrl}
        ad={form.ad}
        off={!form.enabled}
      />
      <FrameModal
        isOpen={framing}
        onOpenChange={setFraming}
        board={board}
      />
      <TestSendModal
        isOpen={testing}
        onOpenChange={setTesting}
        templateKey={template.key}
        fields={form}
      />
      {confirmDialog}
    </div>
  );
}

function AutoSendSwitch({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Switch
      size="sm"
      className="[--switch-control-bg-checked:var(--color-primary)] [--switch-control-bg-checked-hover:var(--color-primary-600)]"
      isSelected={on}
      onChange={onChange}
    >
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb className="bg-surface!" />
        </Switch.Control>
        <span className="text-sm text-gray-600">
          {on ? "자동 발송 켜짐" : "자동 발송 꺼짐"}
        </span>
      </Switch.Content>
    </Switch>
  );
}

/** 알림톡 — 카카오에 등록한 문구 그대로라 보여만 주고, 켜고 끄기(누르면 바로 저장) · 시험 보내기만. */
function AlimtalkEditor({
  template,
  alimtalk,
  onDirty,
}: {
  template: KakaoTemplate;
  alimtalk: KakaoAlimtalk;
  onDirty: (dirty: boolean) => void;
}) {
  const save = useSaveKakaoTemplate();
  const { alert, confirm, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const [enabled, setEnabled] = useState(template.current.enabled);
  const [testing, setTesting] = useState(false);
  const fields = { ...template.current, enabled };

  // 저장 버튼 없이 스위치가 바로 저장한다 — 끌 때만 한 번 묻는다(실제 발송이 멈춘다).
  const toggle = async (on: boolean) => {
    if (save.isPending) return;
    if (
      !on &&
      !(await confirm({
        title: "자동 발송을 끌까요?",
        description: `끄면 '${template.label}' 알림톡이 가지 않아요.`,
        confirmText: "끄기",
        destructive: true,
      }))
    )
      return;
    setEnabled(on);
    try {
      await save.mutateAsync({
        key: template.key,
        fields: { ...template.current, enabled: on },
      });
      onDirty(false);
      success(on ? "자동 발송을 켰어요." : "자동 발송을 껐어요.");
    } catch (err) {
      setEnabled(!on);
      await alert({
        title: "저장하지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[16px] xl:flex-row xl:items-start">
      <AdminPanel
        className="min-w-0 flex-1"
        contentClassName="gap-[20px]"
        title={template.label}
        right={
          <AutoSendSwitch on={enabled} onChange={(v) => void toggle(v)} />
        }
      >
        <InfoList
          rows={[
            ["보내는 때", template.when],
            [
              "받는 사람",
              template.to,
              "알림톡은 마케팅 동의나 채널 친구가 아니어도 받아요.",
            ],
            [
              "보내는 방식",
              "알림톡",
              <span key="id" className="break-all">
                {alimtalk.templateId}
              </span>,
            ],
          ]}
        />
        <p className="text-xs text-disabled">
          카카오 검수를 받은 문구 그대로만 보낼 수 있어 여기서는 고칠 수 없어요.
          문구를 바꾸려면 솔라피에서 새 템플릿을 검수받아야 해요.
        </p>
        <Separator />

        <EditRow label="본문">
          <div className="flex flex-col gap-[8px]">
            {alimtalk.title && (
              <p className="text-sm font-semibold text-gray-900">
                {alimtalk.title}
              </p>
            )}
            <p className="whitespace-pre-wrap break-keep rounded-[19px] bg-gray-50 px-[16px] py-[12px] text-sm leading-[22px] text-gray-900">
              {alimtalk.body}
            </p>
            {alimtalk.extra && (
              <p className="break-keep px-[4px] text-xs text-gray-600">
                부가 정보 · {alimtalk.extra}
              </p>
            )}
          </div>
        </EditRow>
        <Separator />

        <EditRow label="버튼 이름">
          <p className="text-sm text-gray-900">{alimtalk.button}</p>
        </EditRow>
        {alimtalk.link && <LinkInfo url={alimtalk.link} />}
        <Separator />

        <div className="flex flex-wrap items-center justify-end gap-[8px]">
          <Button variant="tertiary" onPress={() => setTesting(true)}>
            시험 보내기
          </Button>
        </div>
      </AdminPanel>

      <KakaoPreview
        text={alimtalk.sample}
        title={alimtalk.title}
        extra={alimtalk.extra}
        button={alimtalk.button}
        imageMode="none"
        imageUrl={null}
        ad={false}
        off={!enabled}
      />
      <TestSendModal
        isOpen={testing}
        onOpenChange={setTesting}
        templateKey={template.key}
        fields={fields}
      />
      {confirmDialog}
    </div>
  );
}

/** 공통 줄(수신거부 · 문의) — 광고 카카오톡 끝에 똑같이 붙어 여기선 보여만 주고 "고치기" 창에서 고친다. */
function FrameBox({ text, onEdit }: { text: string; onEdit: () => void }) {
  return (
    <div className="flex items-start justify-between gap-[8px] rounded-[14px] bg-gray-50 py-[6px] pr-[6px] pl-[14px]">
      <p className="min-w-0 whitespace-pre-wrap break-keep py-[2px] text-sm leading-[22px] text-gray-500">
        {text}
      </p>
      <Button
        size="sm"
        variant="ghost"
        className="shrink-0 text-xs text-gray-500"
        aria-label="공통 줄 수정"
        onPress={onEdit}
      >
        수정
      </Button>
    </div>
  );
}

/** 공통 줄 수정 — 광고 메시지에 꼭 있어야 하는 것(수신거부 · 문의 전화번호)은 서버가 다시 본다. */
function FrameModal({
  isOpen,
  onOpenChange,
  board,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  board: KakaoTemplateBoard;
}) {
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="공통 줄 수정"
          className="flex w-full max-w-[520px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[24px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="right-[16px] top-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
            <Modal.Heading className="text-lg font-bold leading-[26px] text-black">
              공통 줄 수정
            </Modal.Heading>
            <p className="text-sm text-disabled">
              광고 카카오톡 끝에 똑같이 붙어요. (광고) admix는 카카오가 채널 이름에 붙여요.
            </p>
          </Modal.Header>
          {isOpen && (
            <FrameBody board={board} onClose={() => onOpenChange(false)} />
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function FrameBody({
  board,
  onClose,
}: {
  board: KakaoTemplateBoard;
  onClose: () => void;
}) {
  const save = useSaveKakaoFrame();
  const { success } = useSonner();
  const { frame, limits } = board;
  const [optOut, setOptOut] = useState(frame.optOut);
  const [contact, setContact] = useState(frame.contact);
  const [error, setError] = useState<string | null>(null);
  const isDefault =
    optOut.trim() === frame.defaultOptOut &&
    contact.trim() === frame.defaultContact;

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({ optOut, contact });
      success("공통 줄을 저장했어요.");
      onClose();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  // 처음 값을 칸에 채운다 — 저장해야 바뀐다.
  const toInitial = () => {
    setError(null);
    setOptOut(frame.defaultOptOut);
    setContact(frame.defaultContact);
  };

  return (
    <>
      <HeroField label="수신거부" required>
        <TextArea
          aria-label="수신거부"
          rows={2}
          className="resize-none rounded-[19px] leading-[22px]"
          maxLength={limits.optOut}
          value={optOut}
          onChange={(e) => {
            setOptOut(e.target.value);
            setError(null);
          }}
        />
      </HeroField>
      <HeroField label="문의" required>
        <Input
          variant="secondary"
          fullWidth
          aria-label="문의"
          maxLength={limits.contact}
          placeholder={frame.defaultContact}
          value={contact}
          onChange={(e) => {
            setContact(e.target.value);
            setError(null);
          }}
        />
      </HeroField>
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      {frame.updatedAt && (
        <p className="text-xs text-disabled">
          {dotDateTime(frame.updatedAt)} {frame.updatedBy ?? ""}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <Button
          size="sm"
          variant="ghost"
          onPress={toInitial}
          isDisabled={isDefault}
        >
          처음 값으로 되돌리기
        </Button>
        <div className="flex gap-[8px]">
          <Button variant="tertiary" onPress={onClose}>
            취소
          </Button>
          <Button
            variant="primary"
            onPress={submit}
            isDisabled={save.isPending}
          >
            {save.isPending ? "저장 중…" : "저장"}
          </Button>
        </div>
      </div>
    </>
  );
}

/** 카카오톡 말풍선 미리보기 — 변수는 예시 값으로. */
function KakaoPreview({
  text,
  title,
  extra,
  button,
  imageMode,
  imageUrl,
  ad,
  off,
}: {
  text: string;
  /** 알림톡 강조 표기 제목 */
  title?: string;
  /** 알림톡 부가 정보(본문 아래 작은 글) */
  extra?: string;
  button: string;
  imageMode: KakaoImageMode;
  imageUrl: string | null;
  ad: boolean;
  off: boolean;
}) {
  return (
    <div className="flex flex-col gap-[8px] xl:sticky xl:top-[24px] xl:w-[340px] xl:shrink-0">
      <div className="flex flex-col gap-[2px] px-[4px]">
        <p className="text-xs font-semibold text-disabled">미리보기</p>
        <p className="text-xs text-disabled">아래 내용은 예시 값이에요.</p>
      </div>
      <div
        className={cn(
          // 다크 모드는 카카오톡 다크 테마처럼 어두운 대화방 · 회색 말풍선.
          "rounded-[20px] bg-[#c6d4e2] p-[16px] dark:bg-[#22262e]",
          off && "opacity-50",
        )}
      >
        <div className="flex gap-[8px]">
          <span className="grid size-[36px] shrink-0 place-items-center rounded-[14px] bg-white">
            <Image
              src="/service/symbol.svg"
              alt="admix"
              width={22}
              height={22}
              className="size-[22px] object-contain"
            />
          </span>
          <div className="flex min-w-0 max-w-[250px] flex-1 flex-col gap-[4px]">
            <span className="text-xs text-gray-700">
              {ad ? "(광고) admix" : "admix"}
            </span>
            <div className="overflow-hidden rounded-[14px] bg-surface dark:bg-[#30343d]">
              {imageMode === "upload" && imageUrl && (
                <Image
                  src={mediaSrc(imageUrl)}
                  alt="보낼 사진"
                  width={800}
                  height={400}
                  unoptimized={!isOptimizable(imageUrl)}
                  className="h-auto w-full"
                />
              )}
              {imageMode === "brand" && (
                <div className="flex aspect-[2/1] flex-col items-center justify-center gap-[4px] bg-gray-100 text-xs text-disabled dark:bg-[#3d424c]">
                  <ImageIcon className="size-[20px]" />
                  콜라보 브랜드 사진
                </div>
              )}
              {title && (
                <p className="break-keep px-[12px] pt-[12px] text-[15px] font-bold leading-[22px] text-black">
                  {title}
                </p>
              )}
              <p className="whitespace-pre-wrap break-keep px-[12px] py-[12px] text-[13px] leading-[20px] text-black">
                {text}
              </p>
              {extra && (
                <p className="-mt-[4px] break-keep px-[12px] pb-[12px] text-[12px] leading-[18px] text-gray-500">
                  {extra}
                </p>
              )}
              {button && (
                <div className="px-[12px] pb-[12px]">
                  <span className="block rounded-[8px] bg-gray-100 py-[8px] text-center text-[13px] font-medium text-black dark:bg-[#3d424c]">
                    {button}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {off && (
        <p className="px-[4px] text-xs text-disabled">
          꺼 두면 이 상황엔 카카오톡을 보내지 않아요. 메일은 그대로 가요.
        </p>
      )}
    </div>
  );
}

/** 시험 보내기 — 화면의(저장 전) 문구를 예시 값으로 채워 번호 하나에. */
function TestSendModal({
  isOpen,
  onOpenChange,
  templateKey,
  fields,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  templateKey: string;
  fields: KakaoTemplateFields;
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
            <p className="text-sm text-disabled">
              그 번호의 카카오톡이 admix 채널 친구여야 받아요.
            </p>
          </Modal.Header>
          {isOpen && (
            <TestSendBody
              templateKey={templateKey}
              fields={fields}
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
  onClose,
}: {
  templateKey: string;
  fields: KakaoTemplateFields;
  onClose: () => void;
}) {
  const test = useTestKakaoTemplate();
  const { success } = useSonner();
  const [phone, setPhone] = useState(
    () =>
      (typeof window !== "undefined" &&
        window.localStorage.getItem(TEST_PHONE_KEY)) ||
      "",
  );
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    try {
      const res = await test.mutateAsync({ key: templateKey, fields, phone });
      window.localStorage.setItem(TEST_PHONE_KEY, phone);
      success(
        res.scheduledAt
          ? "보낼 수 없는 시간이라 아침 8시에 보내요."
          : "보냈어요. 카카오톡을 확인해 주세요.",
      );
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
          aria-label="받을 휴대폰 번호"
          inputMode="tel"
          placeholder="받을 휴대폰 번호"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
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
          isDisabled={!phone.trim() || test.isPending}
        >
          {test.isPending ? "보내는 중…" : "보내기"}
        </Button>
      </div>
    </>
  );
}
