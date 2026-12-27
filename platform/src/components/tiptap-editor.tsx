// Tiptap rich-text editor for the sheet.
import { useEffect, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { toggleMark } from "@tiptap/pm/commands";
import type { Node as PMNode } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import type { Diary } from "~/data/diary";
import { nodeFromEntry, plainTextFromDoc, pmToPlain, rectsForPlainRange } from "~/lib/tiptap-doc";

/** The B, I and U of the system: the iPadOS keyboard bar and the menu over a selection. */
const systemFormats: Record<string, string> = {
  formatBold: "bold",
  formatItalic: "italic",
  formatUnderline: "underline",
};

export function RichEditor({ diary, placeholder }: { diary: Diary; placeholder: string }) {
  const loadedId = useRef<string | null>(null);
  /** What the editor was last given or wrote itself. */
  const loaded = useRef<PMNode | null>(null);
  const written = useRef<unknown>(null);

  /** Shows the entry as the diary holds it. A fresh state, so that undo never reaches back into
   * another entry or behind a change from another device. */
  const load = (ed: Editor) => {
    const entry = diary.data;
    const doc = nodeFromEntry(ed.schema, entry);
    const same = loadedId.current === entry.id;
    if (same && loaded.current?.eq(doc)) return;
    const { from, to } = ed.state.selection;
    const place = (pos: number) => doc.resolve(Math.min(pos, doc.content.size));
    loadedId.current = entry.id;
    loaded.current = doc;
    ed.view.updateState(
      EditorState.create({
        doc,
        selection: same ? TextSelection.between(place(from), place(to)) : undefined,
        plugins: ed.state.plugins,
      }),
    );
    // Lets the editor add its empty last line without counting it as writing.
    ed.view.dispatch(ed.state.tr.setMeta("preventUpdate", true).setMeta("addToHistory", false));
    diary.draw();
  };

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          link: {
            openOnClick: false,
            autolink: true,
            HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
          },
        }),
        Placeholder.configure({ placeholder }),
      ],
      editorProps: {
        attributes: {
          "aria-label": "Freewriting",
          spellcheck: "false",
        },
        handleDOMEvents: {
          // Without a selection WebKit only remembers the style, and the editor never hears of it.
          beforeinput(view, event) {
            const mark = view.state.schema.marks[systemFormats[event.inputType] ?? ""];
            if (!mark) return false;
            event.preventDefault();
            toggleMark(mark)(view.state, view.dispatch);
            return true;
          },
        },
      },
      onUpdate({ editor: ed }) {
        const text = plainTextFromDoc(ed.state.doc);
        const json = ed.getJSON();
        loaded.current = ed.state.doc;
        written.current = json;
        diary.typedRich(text, json);
        // The person kept a passage the edit would have detached: the words come back.
        if (diary.data.text !== text) load(ed);
      },
      onSelectionUpdate({ editor: ed }) {
        const { from, to } = ed.state.selection;
        const start = pmToPlain(ed.state.doc, from);
        const end = pmToPlain(ed.state.doc, to);
        const rects = start !== end ? rectsForPlainRange(ed, start, end) : [];
        diary.selectedRich(start, end, rects[0] ?? null);
      },
    },
    [],
  );

  // Keep Surface wired to the live Tiptap editor instance.
  useEffect(() => {
    diary.surface.rich = editor;
    return () => {
      if (diary.surface.rich === editor) diary.surface.rich = null;
    };
  }, [diary, editor]);

  // Sync content when switching entries or receiving remote edits.
  const entry = diary.data;
  const stored = entry.doc?.tiptap;
  useEffect(() => {
    if (!editor || (stored && stored === written.current && loadedId.current === entry.id)) return;
    load(editor);
  }, [editor, entry, entry.id, entry.text, stored, diary]);

  return (
    <div className="tiptap-sheet">
      <EditorContent editor={editor} />
    </div>
  );
}
