"use client";

import {
  Button,
  Dropdown,
  Input,
  Popover,
  Separator,
  Spinner,
  ToggleButton,
  Toolbar,
  Tooltip,
} from "@heroui/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  EditorContent,
  Extension,
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  mergeAttributes,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
  type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  ImageIcon,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  RectangleHorizontal,
  TextQuote,
  Underline,
  X,
} from "lucide-react";
import Image from "next/image";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { MailButtonStyle, MailDoc } from "@/hooks/adminMail";
import { isOptimizable, mediaSrc } from "@/lib/media";
import { cn } from "@/lib/utils";

/** 서버 mail_doc 가 그리는 것만 — 형식 · 꾸밈이 같아야 미리보기와 실제 메일이 같다. */
const MARKS = new Set(["bold", "italic", "underline", "link"]);
const VAR_RE = /#\{[^{}\s]+\}/g;

/** 본문 버튼 블록 — 이름 · 모양은 버튼 칸에서, 주소는 상황마다 서버가 정한다. */
const ButtonLook = createContext<{ label: string; style: MailButtonStyle } | null>(null);

export function buttonBackground(style: MailButtonStyle) {
  return style.style === "gradient"
    ? `linear-gradient(90deg, ${style.from} 0%, ${style.via} 50%, ${style.to} 100%)`
    : style.color;
}

/** 메일 버튼 모양 그대로(서버 mail_doc.button_html 과 같은 크기 · 둥글기).
 * 그라데이션은 눈에 띄는 알약(화살표), 단색은 문의 답변 메일과 같은 수수한 버튼. */
export function MailButtonSample({
  label,
  style,
}: {
  label: string;
  style: MailButtonStyle;
}) {
  const gradient = style.style === "gradient";
  return (
    <span
      className={cn(
        "inline-flex text-[15px] text-white",
        gradient
          ? "px-[28px] py-[13px] font-bold leading-[22px] tracking-[-0.2px]"
          : "px-[24px] py-[12px] font-semibold leading-none",
      )}
      style={{
        background: buttonBackground(style),
        borderRadius: style.shape === "pill" ? 999 : 8,
      }}
    >
      {label || "버튼 이름"}
      {gradient && <>&nbsp;&nbsp;→</>}
    </span>
  );
}

function MailButtonView() {
  const look = useContext(ButtonLook);
  if (!look) return null;
  return (
    <NodeViewWrapper className="mb-[20px] mt-[4px]" data-drag-handle>
      <div
        contentEditable={false}
        suppressContentEditableWarning
        className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] select-none"
      >
        <MailButtonSample label={look.label} style={look.style} />
      </div>
    </NodeViewWrapper>
  );
}

const MailButtonNode = Node.create({
  name: "mailButton",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML() {
    return [{ tag: "div[data-mail-button]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-mail-button": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MailButtonView);
  },
});

/** 본문 사진 — 올린 사진(src) 또는 콜라보 브랜드 사진(보낼 때 그 콜라보의 사진이 들어간다). */
function MailImageView({ node, deleteNode }: NodeViewProps) {
  const src = node.attrs.kind === "upload" ? (node.attrs.src as string | null) : null;
  return (
    <NodeViewWrapper className="group relative mb-[17px]" data-drag-handle>
      <div
        contentEditable={false}
        suppressContentEditableWarning
        className={cn("relative select-none", !src && "w-fit")}
      >
        {src ? (
          <Image
            src={mediaSrc(src)}
            alt=""
            width={600}
            height={400}
            unoptimized={!isOptimizable(src)}
            draggable={false}
            className="block h-auto w-full rounded-[8px]"
          />
        ) : (
          // 메일에선 120px 정사각형으로 고정(mail_doc BRAND_IMAGE_SIZE)
          <div className="flex size-[120px] flex-col items-center justify-center gap-[4px] rounded-[12px] bg-gray-100 px-[8px] text-center text-xs text-disabled">
            <ImageIcon className="size-[18px]" />
            콜라보 브랜드 사진
          </div>
        )}
        <Button
          isIconOnly
          size="sm"
          variant="secondary"
          aria-label="사진 빼기"
          onPress={deleteNode}
          className="absolute top-[8px] right-[8px] size-[28px] min-w-0 rounded-full opacity-0 shadow-sm group-hover:opacity-100 data-[focus-visible=true]:opacity-100"
        >
          <X className="size-[14px]" />
        </Button>
      </div>
    </NodeViewWrapper>
  );
}

const MailImageNode = Node.create({
  name: "mailImage",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      kind: {
        default: "upload",
        parseHTML: (el) => el.getAttribute("data-kind") ?? "upload",
        renderHTML: (a) => ({ "data-kind": a.kind }),
      },
      src: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-src"),
        renderHTML: (a) => (a.src ? { "data-src": a.src } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-mail-image]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-mail-image": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MailImageView);
  },
});

/** #{변수}를 연보라 칩처럼 — 글자는 그대로라 지우고 고치기 쉽다. */
const VarHighlight = Extension.create({
  name: "mailVarHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("mailVarHighlight"),
        props: {
          decorations(state) {
            const found: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!node.isText || !node.text) return;
              for (const m of node.text.matchAll(VAR_RE)) {
                const from = pos + (m.index ?? 0);
                found.push(
                  Decoration.inline(from, from + m[0].length, {
                    class: "rounded-[5px] bg-primary-50 px-[2px] text-primary-700",
                  }),
                );
              }
            });
            return DecorationSet.create(state.doc, found);
          },
        },
      }),
    ];
  },
});

/** 메일 앱에서 보이는 모양에 맞춘 글 칸(서버 mail_doc 의 글자 크기 · 간격). */
const CONTENT_CLASS = cn(
  "min-h-[320px] px-[20px] py-[18px] text-[16px] font-medium leading-[24px] text-gray-900 outline-none",
  "[&_p]:mb-[17px] [&_p:last-child]:mb-0",
  "[&_h1]:mb-[17px] [&_h1]:text-[20px] [&_h1]:font-semibold [&_h1]:leading-[28px]",
  "[&_h2]:mb-[17px] [&_h2]:text-[18px] [&_h2]:font-semibold [&_h2]:leading-[26px]",
  "[&_h3]:mb-[17px] [&_h3]:text-[16px] [&_h3]:font-bold",
  "[&_ul]:mb-[17px] [&_ul]:list-disc [&_ul]:pl-[24px] [&_ol]:mb-[17px] [&_ol]:list-decimal [&_ol]:pl-[24px]",
  "[&_li_p]:mb-0 [&_li+li]:mt-[4px] [&_li_ul]:mb-0 [&_li_ul]:mt-[4px] [&_li_ul]:list-[circle] [&_li_ul]:pl-[20px]",
  "[&_blockquote]:mb-[17px] [&_blockquote]:border-l-[3px] [&_blockquote]:border-primary-500 [&_blockquote]:py-[2px] [&_blockquote]:pl-[14px] [&_blockquote_p]:mb-0",
  "[&_hr]:mb-[20px] [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-gray-200",
  "[&_a]:text-primary-600 [&_a]:underline",
  "[&_.ProseMirror-selectednode]:rounded-[12px] [&_.ProseMirror-selectednode]:outline-2 [&_.ProseMirror-selectednode]:outline-offset-4 [&_.ProseMirror-selectednode]:outline-primary-300",
);

export function useMailBodyEditor(initial: MailDoc, onChange: (doc: MailDoc) => void) {
  return useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        code: false,
        codeBlock: false,
        strike: false,
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: "https",
          protocols: ["mailto"],
        },
      }),
      MailButtonNode,
      MailImageNode,
      VarHighlight,
    ],
    content: initial as JSONContent,
    editorProps: { attributes: { class: CONTENT_CLASS, "aria-label": "본문" } },
    onUpdate: ({ editor }) => onChange(editor.getJSON() as MailDoc),
  });
}

export function hasButton(doc: MailDoc | JSONContent | undefined): boolean {
  if (!doc) return false;
  const node = doc as JSONContent;
  return node.type === "mailButton" || (node.content ?? []).some((c) => hasButton(c));
}

/** 서버 mail_doc.clean 과 같은 정리 — 고친 곳이 있는지 비교할 때만 쓴다. */
function normalize(node: JSONContent): JSONContent {
  const out: JSONContent = { type: node.type };
  if (node.type === "text") {
    out.text = node.text;
    const marks = (node.marks ?? [])
      .filter((m) => MARKS.has(m.type))
      .map((m) =>
        m.type === "link"
          ? { type: "link", attrs: { href: String(m.attrs?.href ?? "") } }
          : { type: m.type },
      );
    if (marks.length) out.marks = marks;
    return out;
  }
  if (node.type === "heading") out.attrs = { level: node.attrs?.level ?? 1 };
  if (node.type === "orderedList") out.attrs = { start: node.attrs?.start ?? 1 };
  if (node.type === "mailImage")
    return {
      type: node.type,
      attrs:
        node.attrs?.kind === "brand"
          ? { kind: "brand" }
          : { kind: "upload", src: String(node.attrs?.src ?? "") },
    };
  let content = node.content ?? [];
  if (node.type === "doc") {
    while (content.length && content.at(-1)?.type === "paragraph" && !content.at(-1)?.content?.length)
      content = content.slice(0, -1);
  }
  if (content.length) out.content = content.map(normalize);
  return out;
}

export const docKey = (doc: MailDoc) => JSON.stringify(normalize(doc as JSONContent));

function ToolButton({
  label,
  active,
  disabled,
  onPress,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip delay={300} closeDelay={0}>
      <ToggleButton
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={label}
        isSelected={!!active}
        isDisabled={disabled}
        onChange={onPress}
        className="size-[30px] min-w-0"
      >
        {children}
      </ToggleButton>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

const ICON = "size-[16px]";

function LinkButton({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const apply = () => {
    const raw = url.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!raw) chain.unsetLink().run();
    else {
      const href = /^(https?:\/\/|mailto:)/i.test(raw)
        ? raw
        : raw.includes("@") && !raw.includes("/")
          ? `mailto:${raw}`
          : `https://${raw}`;
      if (editor.state.selection.empty && !active)
        chain.insertContent({ type: "text", text: raw, marks: [{ type: "link", attrs: { href } }] }).run();
      else chain.setLink({ href }).run();
    }
    setOpen(false);
  };
  return (
    <Popover
      isOpen={open}
      onOpenChange={(next) => {
        if (next) setUrl(String(editor.getAttributes("link").href ?? ""));
        setOpen(next);
      }}
    >
      <Popover.Trigger
        aria-label="링크"
        className={cn(
          "inline-flex size-[30px] items-center justify-center rounded-[10px] text-gray-700 outline-none data-[hovered=true]:bg-gray-100",
          active && "bg-primary-50 text-primary-700",
        )}
      >
        <Link2 className={ICON} />
      </Popover.Trigger>
      <Popover.Content placement="bottom start" offset={6} className="w-[320px] rounded-[16px]">
        <Popover.Dialog aria-label="링크 걸기" className="flex flex-col gap-[10px] p-[14px] outline-none">
          <Input
            variant="secondary"
            fullWidth
            autoFocus
            aria-label="링크 주소"
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                apply();
              }
            }}
          />
          <div className="flex justify-end gap-[6px]">
            {active && (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setOpen(false);
                }}
              >
                링크 빼기
              </Button>
            )}
            <Button size="sm" variant="primary" onPress={apply} isDisabled={!url.trim()}>
              걸기
            </Button>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** 본문 사진 넣기 — 지금 줄이 든 맨 바깥 묶음 바로 아래에(목록 · 인용 안엔 넣지 않는다). */
function insertImage(editor: Editor, attrs: { kind: "upload" | "brand"; src?: string }) {
  const { $from } = editor.state.selection;
  const at = $from.depth ? $from.after(1) : $from.pos;
  editor
    .chain()
    .focus()
    .insertContentAt(at, { type: "mailImage", attrs: { src: null, ...attrs } })
    .run();
}

export interface MailImageOptions {
  /** 콜라보 브랜드 사진을 넣을 수 있는 메일인지 */
  brand: boolean;
  /** 사진을 올리고 주소를 돌려준다(실패면 null). */
  upload: (file: File) => Promise<string | null>;
}

const TOOL_ICON_TRIGGER =
  "inline-flex size-[30px] items-center justify-center rounded-[10px] text-gray-700 outline-none data-[hovered=true]:bg-gray-100 data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-primary-300 data-[disabled=true]:opacity-50";

function ImageButton({ editor, image }: { editor: Editor; image: MailImageOptions }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const src = await image.upload(file);
      if (src) insertImage(editor, { kind: "upload", src });
    } finally {
      setBusy(false);
    }
  };
  const icon = busy ? <Spinner size="sm" /> : <ImagePlus className={ICON} />;
  return (
    <>
      {image.brand ? (
        <Dropdown>
          <Dropdown.Trigger aria-label="사진 넣기" isDisabled={busy} className={TOOL_ICON_TRIGGER}>
            {icon}
          </Dropdown.Trigger>
          <Dropdown.Popover placement="bottom start" className="w-[248px]">
            <Dropdown.Menu
              aria-label="사진 넣기"
              onAction={(key) => {
                if (key === "upload") fileRef.current?.click();
                else insertImage(editor, { kind: "brand" });
              }}
            >
              <Dropdown.Item id="upload" textValue="사진 올리기">
                <span className="text-sm">사진 올리기</span>
              </Dropdown.Item>
              <Dropdown.Item id="brand" textValue="콜라보 브랜드 사진">
                <span className="flex flex-col">
                  <span className="text-sm">콜라보 브랜드 사진</span>
                  <span className="text-xs text-disabled">콜라보마다 해당 브랜드 사진이 들어갑니다.</span>
                </span>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : (
        <ToolButton label="사진 넣기" disabled={busy} onPress={() => fileRef.current?.click()}>
          {icon}
        </ToolButton>
      )}
      {/* 숨긴 파일 입력 — "사진 올리기"가 연다. */}
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );
}

function MailToolbar({ editor, image }: { editor: Editor; image: MailImageOptions }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      link: e.isActive("link"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      button: hasButton(e.state.doc.toJSON()),
    }),
  });
  const run = () => editor.chain().focus();
  const toggleButton = () => {
    if (s.button) {
      const { tr, doc } = editor.state;
      const at: number[] = [];
      doc.descendants((n, pos) => {
        if (n.type.name === "mailButton") at.push(pos);
      });
      at.reverse().forEach((pos) => tr.delete(pos, pos + 1));
      editor.view.dispatch(tr);
      editor.commands.focus();
    } else run().insertContent({ type: "mailButton" }).run();
  };

  return (
    <Toolbar
      aria-label="본문 꾸미기"
      className="flex w-full flex-wrap items-center gap-[2px] border-b border-gray-100 px-[8px] py-[6px]"
    >
      <ToolButton label="굵게" active={s.bold} onPress={() => run().toggleBold().run()}>
        <Bold className={ICON} />
      </ToolButton>
      <ToolButton label="기울임" active={s.italic} onPress={() => run().toggleItalic().run()}>
        <Italic className={ICON} />
      </ToolButton>
      <ToolButton label="밑줄" active={s.underline} onPress={() => run().toggleUnderline().run()}>
        <Underline className={ICON} />
      </ToolButton>
      <LinkButton editor={editor} active={s.link} />
      <Separator orientation="vertical" className="mx-[2px] h-[18px]" />
      <ToolButton label="큰 제목" active={s.h1} onPress={() => run().toggleHeading({ level: 1 }).run()}>
        <Heading1 className={ICON} />
      </ToolButton>
      <ToolButton label="중간 제목" active={s.h2} onPress={() => run().toggleHeading({ level: 2 }).run()}>
        <Heading2 className={ICON} />
      </ToolButton>
      <ToolButton label="작은 제목" active={s.h3} onPress={() => run().toggleHeading({ level: 3 }).run()}>
        <Heading3 className={ICON} />
      </ToolButton>
      <Separator orientation="vertical" className="mx-[2px] h-[18px]" />
      <ToolButton label="글머리 목록" active={s.bullet} onPress={() => run().toggleBulletList().run()}>
        <List className={ICON} />
      </ToolButton>
      <ToolButton label="번호 목록" active={s.ordered} onPress={() => run().toggleOrderedList().run()}>
        <ListOrdered className={ICON} />
      </ToolButton>
      <ToolButton label="강조 묶음" active={s.quote} onPress={() => run().toggleBlockquote().run()}>
        <TextQuote className={ICON} />
      </ToolButton>
      <ToolButton label="구분선" onPress={() => run().setHorizontalRule().run()}>
        <Minus className={ICON} />
      </ToolButton>
      <ImageButton editor={editor} image={image} />
      <Separator orientation="vertical" className="mx-[2px] h-[18px]" />
      <ToggleButton
        size="sm"
        variant="ghost"
        isSelected={s.button}
        onChange={toggleButton}
        aria-label={s.button ? "버튼 빼기" : "버튼 넣기"}
        className="h-[30px] gap-[4px] px-[8px] text-[13px]"
      >
        <RectangleHorizontal className={ICON} />
        버튼
      </ToggleButton>
    </Toolbar>
  );
}

/** 본문 에디터 — 툴바 · 넣을 값 줄 · 글 칸. 버튼 블록은 button 의 이름 · 모양으로 그린다. */
export function MailBodyEditor({
  editor,
  button,
  image,
  variables,
}: {
  editor: Editor | null;
  button: { label: string; style: MailButtonStyle };
  image: MailImageOptions;
  variables: ReactNode;
}) {
  return (
    <ButtonLook.Provider value={button}>
      <div className="overflow-hidden rounded-[19px] bg-surface ring-1 ring-gray-200 focus-within:ring-primary-300">
        {editor && <MailToolbar editor={editor} image={image} />}
        {variables}
        <EditorContent editor={editor} />
      </div>
    </ButtonLook.Provider>
  );
}
