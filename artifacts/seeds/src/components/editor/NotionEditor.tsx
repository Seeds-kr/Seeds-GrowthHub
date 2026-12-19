import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { Extension, type Range } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { Image } from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { api } from "@/lib/mvp3-api";
import { toast } from "@/hooks/use-toast";
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from "@tiptap/suggestion";
import {
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Minus,
  Quote,
  Table2,
  Type,
} from "lucide-react";

/**
 * 노션처럼 바로 쓰는 편집기(2026-12-19 피드백).
 *
 *  - 따로 「수정」 을 누르지 않는다 — 들어가서 바로 쓰고, 부모가 자동 저장한다.
 *  - `# ` → 제목, `- ` → 목록, `[] ` → 할 일, `> ` → 인용 처럼 마크다운 단축 입력이 그대로 된다.
 *  - 줄 처음에 `/` 를 치면 블록 메뉴가 뜬다.
 *  - 저장 형식은 마크다운이다(기존 회의록·문서·템플릿과 그대로 호환, 결정사항 따로 뽑기 ADR-006).
 */

type Cmd = { title: string; hint: string; icon: typeof Type; keys: string[]; run: (e: Editor, r: Range) => void };
const COMMANDS: Cmd[] = [
  { title: "본문", hint: "그냥 글", icon: Type, keys: ["본문", "text", "p"], run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { title: "제목 1", hint: "# ", icon: Heading1, keys: ["제목", "h1", "heading"], run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { title: "제목 2", hint: "## ", icon: Heading2, keys: ["제목", "h2"], run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { title: "제목 3", hint: "### ", icon: Heading3, keys: ["제목", "h3"], run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { title: "할 일 목록", hint: "[] ", icon: CheckSquare, keys: ["할일", "할 일", "todo", "체크"], run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { title: "글머리 목록", hint: "- ", icon: List, keys: ["목록", "bullet", "list"], run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { title: "번호 목록", hint: "1. ", icon: ListOrdered, keys: ["번호", "ordered", "number"], run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { title: "인용", hint: "> ", icon: Quote, keys: ["인용", "quote"], run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { title: "코드", hint: "```", icon: Code2, keys: ["코드", "code"], run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { title: "구분선", hint: "---", icon: Minus, keys: ["구분선", "divider", "hr"], run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  { title: "표", hint: "3×3", icon: Table2, keys: ["표", "table"], run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
];

/** 붙여넣기·끌어놓기 이미지 올리기 — 기존 MarkdownEditor 와 같은 길(첨부 비공개, 내려받기 주소로 넣는다). */
export type UploadTarget = { linkedObjectType: string; linkedObjectId: number };
async function uploadImage(file: File, target: UploadTarget) {
  const stored = await api<{ relPath: string; sizeBytes: number }>("/admin/attachments/upload", {
    method: "POST",
    body: file,
    headers: { "content-type": file.type },
  });
  const row = await api<{ id: number; fileName: string }>("/admin/attachments", {
    method: "POST",
    body: {
      objectPath: stored.relPath,
      fileName: file.name || "image.png",
      mimeType: file.type || null,
      sizeBytes: stored.sizeBytes,
      ...target,
    },
  });
  return { src: `/api/attachments/${row.id}/download`, alt: row.fileName };
}

type MenuState = { items: Cmd[]; index: number; rect: DOMRect | null; pick: (c: Cmd) => void } | null;

/** `/` 블록 메뉴. 메뉴 상태는 React 쪽 setter 로 넘긴다(포털로 그린다). */
function slashCommands(setMenu: (m: MenuState) => void) {
  return Extension.create({
    name: "slashCommands",
    addProseMirrorPlugins() {
      return [
        Suggestion<Cmd>({
          editor: this.editor,
          char: "/",
          startOfLine: false,
          allowSpaces: false,
          items: ({ query }) => {
            const q = query.trim().toLowerCase();
            return q ? COMMANDS.filter((c) => c.title.includes(q) || c.keys.some((k) => k.toLowerCase().includes(q))) : COMMANDS;
          },
          command: ({ editor, range, props }) => props.run(editor, range),
          render: () => {
            // 메뉴 상태는 여기(클로저)가 정본이고, React 쪽은 그리기만 한다 — 키 처리가 동기로 읽어야 해서.
            let current: SuggestionProps<Cmd> | null = null;
            let index = 0;
            const paint = () => {
              const p = current;
              if (!p) return;
              setMenu({ items: p.items, index, rect: p.clientRect?.() ?? null, pick: (c) => p.command(c) });
            };
            const show = (p: SuggestionProps<Cmd>) => {
              if (!current || current.items !== p.items) index = 0;
              current = p;
              paint();
            };
            return {
              onStart: show,
              onUpdate: show,
              onKeyDown: ({ event }: SuggestionKeyDownProps) => {
                if (!current || current.items.length === 0) return false;
                const n = current.items.length;
                if (event.key === "ArrowDown") { index = (index + 1) % n; paint(); return true; }
                if (event.key === "ArrowUp") { index = (index - 1 + n) % n; paint(); return true; }
                if (event.key === "Enter") { current.command(current.items[index]); return true; }
                if (event.key === "Escape") { current = null; setMenu(null); return true; }
                return false;
              },
              onExit: () => { current = null; setMenu(null); },
            };
          },
        }),
      ];
    },
  });
}

export function NotionEditor({
  value,
  onChange,
  placeholder = "여기에 바로 쓰세요. '/' 를 치면 제목·할 일·목록 같은 블록을 고를 수 있습니다.",
  editable = true,
  className = "",
  testId,
  uploadTarget,
}: {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  editable?: boolean;
  className?: string;
  testId?: string;
  /** 있으면 이미지를 붙여넣거나 끌어다 놓을 수 있다. */
  uploadTarget?: UploadTarget;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // 마지막으로 내보낸 값 — 부모가 같은 값을 되돌려 줄 때 커서가 튀지 않게 다시 넣지 않는다.
  const lastOut = useRef(value);
  const targetRef = useRef(uploadTarget);
  targetRef.current = uploadTarget;
  const editorRef = useRef<Editor | null>(null);
  const onFiles = (files: FileList | File[] | null | undefined) => {
    const imgs = Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));
    const target = targetRef.current;
    if (!imgs.length || !target) return false;
    for (const f of imgs) {
      uploadImage(f, target)
        .then((img) => editorRef.current?.chain().focus().setImage(img).run())
        .catch(() => toast({ title: "이미지를 올리지 못했습니다", variant: "destructive" }));
    }
    return true;
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Image,
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === "paragraph" ? placeholder : "") }),
      Markdown,
      slashCommands(setMenu),
    ],
    content: value,
    contentType: "markdown",
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "notion-editor prose prose-sm max-w-none min-h-[8rem] focus:outline-none dark:prose-invert",
        ...(testId ? { "data-testid": testId } : {}),
      },
      handlePaste: (_view, event) => onFiles(event.clipboardData?.files),
      handleDrop: (_view, event) => onFiles((event as DragEvent).dataTransfer?.files),
    },
    onUpdate: ({ editor }) => {
      const md = editor.getMarkdown();
      lastOut.current = md;
      onChangeRef.current(md);
    },
  });

  editorRef.current = editor;

  // 바깥에서 내용이 바뀌면(충돌 뒤 새로 받기 등) 편집기에 반영한다.
  useEffect(() => {
    if (!editor || value === lastOut.current) return;
    lastOut.current = value;
    editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  return (
    <div className={`relative ${className}`}>
      <EditorContent editor={editor} />
      {menu && menu.rect && menu.items.length > 0
        ? createPortal(
            <div
              className="fixed z-50 w-60 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
              style={{ top: Math.min(menu.rect.bottom + 6, window.innerHeight - 320), left: Math.min(menu.rect.left, window.innerWidth - 250) }}
              role="listbox"
              aria-label="블록 고르기"
            >
              {menu.items.map((c, i) => {
                const Icon = c.icon;
                return (
                  <button
                    key={c.title}
                    type="button"
                    role="option"
                    aria-selected={i === menu.index}
                    onMouseDown={(e) => { e.preventDefault(); menu.pick(c); }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${i === menu.index ? "bg-muted" : "hover:bg-muted/60"}`}
                  >
                    <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                    <span className="flex-1">{c.title}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{c.hint}</span>
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
