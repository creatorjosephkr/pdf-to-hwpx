import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { searchKeymap } from "@codemirror/search";
import type { ToolbarAction } from "./EditorToolbar";

export interface MarkdownEditorHandle {
  applyFormat: (action: ToolbarAction) => void;
  insertText: (text: string) => void;
  scrollToText: (snippet: string) => void;
  focus: () => void;
}

export interface MarkdownLineClickInfo {
  lineText: string;
  contextText: string;
  lineNumber: number;
  totalLines: number;
}

interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  onImagePaste?: (file: File) => Promise<string | null>;
  onLineClick?: (info: MarkdownLineClickInfo) => void;
  placeholder?: string;
}

function wrapInlineSelection(view: EditorView, marker: string, fallbackText: string): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);

  if (selected.length > 0) {
    if (
      selected.startsWith(marker) &&
      selected.endsWith(marker) &&
      selected.length >= marker.length * 2
    ) {
      const unwrapped = selected.slice(marker.length, -marker.length);
      view.dispatch({
        changes: { from, to, insert: unwrapped },
        selection: { anchor: from, head: from + unwrapped.length },
      });
    } else {
      view.dispatch({
        changes: { from, to, insert: `${marker}${selected}${marker}` },
        selection: { anchor: from + marker.length, head: to + marker.length },
      });
    }
    return;
  }

  const inserted = `${marker}${fallbackText}${marker}`;
  view.dispatch({
    changes: { from, to, insert: inserted },
    selection: {
      anchor: from + marker.length,
      head: from + marker.length + fallbackText.length,
    },
  });
}

function prefixSelectedLines(view: EditorView, prefix: string): void {
  const { from, to } = view.state.selection.main;
  const startLine = view.state.doc.lineAt(from);
  const endLine = view.state.doc.lineAt(to);
  const changes: Array<{ from: number; to: number; insert: string }> = [];

  for (let lineNum = startLine.number; lineNum <= endLine.number; lineNum += 1) {
    const line = view.state.doc.line(lineNum);
    if (line.text.startsWith(prefix)) {
      changes.push({ from: line.from, to: line.from + prefix.length, insert: "" });
    } else {
      const stripped = line.text.replace(/^#{1,6}\s+/, "");
      if (prefix.startsWith("#") && stripped !== line.text) {
        changes.push({ from: line.from, to: line.to, insert: `${prefix}${stripped}` });
      } else {
        changes.push({ from: line.from, to: line.from, insert: prefix });
      }
    }
  }

  view.dispatch({ changes });
}

function insertBlockAtCursor(view: EditorView, snippet: string): void {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const needsLeadingNewline = line.text.trim().length > 0;
  const finalText = `${needsLeadingNewline ? "\n\n" : ""}${snippet}\n`;
  view.dispatch({
    changes: { from, to, insert: finalText },
    selection: { anchor: from + finalText.length },
  });
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor({ value, onChange, onImagePaste, onLineClick }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onImagePasteRef = useRef(onImagePaste);
    const onLineClickRef = useRef(onLineClick);
    onChangeRef.current = onChange;
    onImagePasteRef.current = onImagePaste;
    onLineClickRef.current = onLineClick;

    useEffect(() => {
      if (!containerRef.current) return;

      const state = EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          history(),
          markdown(),
          EditorView.lineWrapping,
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          EditorView.domEventHandlers({
            mouseup(event, view) {
              const handler = onLineClickRef.current;
              if (!handler) return false;
              const pos =
                view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                view.state.selection.main.head;
              const doc = view.state.doc;
              const line = doc.lineAt(Math.max(0, Math.min(doc.length, pos)));
              const prevText = line.number > 1 ? doc.line(line.number - 1).text : "";
              const nextText = line.number < doc.lines ? doc.line(line.number + 1).text : "";
              handler({
                lineText: line.text,
                contextText: `${prevText}\n${line.text}\n${nextText}`,
                lineNumber: line.number,
                totalLines: doc.lines,
              });
              return false;
            },
            paste(event, view) {
              const items = event.clipboardData?.items;
              if (!items) return false;
              for (const item of Array.from(items)) {
                if (item.type.startsWith("image/")) {
                  const file = item.getAsFile();
                  if (!file) continue;
                  event.preventDefault();
                  const pasteHandler = onImagePasteRef.current;
                  if (pasteHandler) {
                    void pasteHandler(file).then((snippet) => {
                      if (!snippet) return;
                      const { from, to } = view.state.selection.main;
                      view.dispatch({
                        changes: { from, to, insert: snippet },
                        selection: { anchor: from + snippet.length },
                      });
                    });
                    return true;
                  }
                  const reader = new FileReader();
                  reader.onload = () => {
                    const dataUrl = typeof reader.result === "string" ? reader.result : "";
                    if (!dataUrl) return;
                    const snippet = `\n\n![붙여넣은 이미지](${dataUrl})\n\n`;
                    const { from, to } = view.state.selection.main;
                    view.dispatch({
                      changes: { from, to, insert: snippet },
                      selection: { anchor: from + snippet.length },
                    });
                  };
                  reader.readAsDataURL(file);
                  return true;
                }
              }
              return false;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });
      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // Mount once; external value updates are synced below
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (current !== value) {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
        });
      }
    }, [value]);

    useImperativeHandle(
      ref,
      () => ({
        applyFormat(action: ToolbarAction) {
          const view = viewRef.current;
          if (!view) return;
          view.focus();

          switch (action) {
            case "h1":
              prefixSelectedLines(view, "# ");
              break;
            case "h2":
              prefixSelectedLines(view, "## ");
              break;
            case "h3":
              prefixSelectedLines(view, "### ");
              break;
            case "bold":
              wrapInlineSelection(view, "**", "굵은 텍스트");
              break;
            case "italic":
              wrapInlineSelection(view, "*", "기울임 텍스트");
              break;
            case "strike":
              wrapInlineSelection(view, "~~", "취소선 텍스트");
              break;
            case "code":
              wrapInlineSelection(view, "`", "code");
              break;
            case "ul":
              prefixSelectedLines(view, "- ");
              break;
            case "ol":
              prefixSelectedLines(view, "1. ");
              break;
            case "task":
              prefixSelectedLines(view, "- [ ] ");
              break;
            case "quote":
              prefixSelectedLines(view, "> ");
              break;
            case "link": {
              const { from, to } = view.state.selection.main;
              const selected = view.state.sliceDoc(from, to) || "링크 제목";
              const inserted = `[${selected}](https://example.com)`;
              view.dispatch({
                changes: { from, to, insert: inserted },
                selection: {
                  anchor: from + selected.length + 3,
                  head: from + inserted.length - 1,
                },
              });
              break;
            }
            case "image": {
              const { from, to } = view.state.selection.main;
              const alt = view.state.sliceDoc(from, to) || "이미지 설명";
              const inserted = `![${alt}](이미지경로)`;
              view.dispatch({
                changes: { from, to, insert: inserted },
                selection: {
                  anchor: from + alt.length + 4,
                  head: from + inserted.length - 1,
                },
              });
              break;
            }
            case "table":
              insertBlockAtCursor(
                view,
                "| 항목 | 내용 | 비고 |\n| :--- | :--- | :--- |\n| 예시 1 | 설명 | - |\n| 예시 2 | 설명 | - |",
              );
              break;
            case "codeblock":
              insertBlockAtCursor(view, '```text\n내용을 입력하세요\n```');
              break;
            case "math":
              insertBlockAtCursor(view, "$$\nE = mc^2\n$$");
              break;
            case "mermaid":
              insertBlockAtCursor(view, "```mermaid\nflowchart LR\n  A[시작] --> B[완료]\n```");
              break;
            case "pagebreak":
              insertBlockAtCursor(view, "<!-- pagebreak -->");
              break;
            default:
              break;
          }
        },
        insertText(text: string) {
          const view = viewRef.current;
          if (!view) return;
          view.focus();
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
          });
        },
        scrollToText(snippet: string) {
          const view = viewRef.current;
          const clean = snippet.trim();
          if (!view || !clean) return;
          const docStr = view.state.doc.toString();
          const candidates = [clean, clean.slice(0, 40), clean.slice(0, 20)].filter(Boolean);
          let idx = -1;
          let matchLen = 0;
          for (const c of candidates) {
            idx = docStr.indexOf(c);
            if (idx !== -1) {
              matchLen = c.length;
              break;
            }
          }
          if (idx === -1) return;
          view.dispatch({
            selection: { anchor: idx, head: idx + matchLen },
            effects: EditorView.scrollIntoView(idx, { y: "center" }),
          });
          view.focus();
        },
        focus() {
          viewRef.current?.focus();
        },
      }),
      [],
    );

    return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
  },
);
