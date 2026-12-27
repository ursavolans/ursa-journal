// Conversion between Ursa Journal's canonical plain text + doc.ursa and Tiptap/ProseMirror docs,
// plus exact bidirectional mapping between plain-text UTF-16 offsets and ProseMirror positions.
import type { Editor } from "@tiptap/react";
import type { Node as PMNode, Schema } from "@tiptap/pm/model";
import type { Entry } from "~/data/journal";

type TipNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
  content?: TipNode[];
};

/** Converts an existing plain-text + doc.ursa entry into a Tiptap JSON document. */
export function docFromEntry(e: Entry): TipNode {
  const existing = e.doc?.tiptap as TipNode | undefined;
  if (existing && existing.type === "doc" && Array.isArray(existing.content)) return existing;

  const lines = e.text.split("\n");
  const content: TipNode[] = [];
  let offset = 0;

  for (const line of lines) {
    const lineStart = offset;
    const lineEnd = offset + line.length;
    offset = lineEnd + 1;

    const isQuote =
      line.length > 0 &&
      e.notes.some((n) => n.blockquote && n.start <= lineStart && n.end >= lineEnd);

    const cuts = [
      ...new Set([
        lineStart,
        lineEnd,
        ...e.notes.flatMap((n) => [n.start, n.end]).filter((x) => x > lineStart && x < lineEnd),
      ]),
    ].sort((a, b) => a - b);

    const inline: TipNode[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const s = cuts[i]!;
      const end = cuts[i + 1]!;
      const chunk = e.text.slice(s, end);
      if (!chunk) continue;
      const marks: { type: string; attrs?: Record<string, unknown> }[] = [];
      let bold = false;
      let italic = false;
      let href: string | null = null;
      for (const n of e.notes) {
        if (n.start <= s && n.end >= end) {
          if (n.bold) bold = true;
          if (n.italic) italic = true;
          if (n.url) href = n.url;
        }
      }
      if (bold) marks.push({ type: "bold" });
      if (italic) marks.push({ type: "italic" });
      if (href) marks.push({ type: "link", attrs: { href } });
      inline.push(
        marks.length ? { type: "text", text: chunk, marks } : { type: "text", text: chunk },
      );
    }

    const paragraph: TipNode = inline.length
      ? { type: "paragraph", content: inline }
      : { type: "paragraph" };
    content.push(isQuote ? { type: "blockquote", content: [paragraph] } : paragraph);
  }

  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** The entry as an editor document. The plain text decides: a stored document that cannot be read
 * or says something else is built again from the words. */
export function nodeFromEntry(schema: Schema, e: Entry): PMNode {
  if (e.doc?.tiptap)
    try {
      const node = schema.nodeFromJSON(docFromEntry(e));
      node.check();
      if (plainTextFromDoc(node) === e.text) return node;
    } catch {}
  return schema.nodeFromJSON(docFromEntry({ ...e, doc: null }));
}

/** Formatting of a stretch of the plain text, for reading views that have no editor. */
export type Format = {
  start: number;
  end: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  url?: string;
  quote?: boolean;
  heading?: number;
  /** What stands before a list item: a bullet or its number. */
  lead?: string;
};

/** Formats of the stored document by plain-text offsets, or null when it does not match the text. */
export function formatsOf(e: Entry): Format[] | null {
  const doc = e.doc?.tiptap as TipNode | undefined;
  if (doc?.type !== "doc" || !Array.isArray(doc.content)) return null;
  const formats: Format[] = [];
  let text = "";
  let first = true;
  const walk = (node: TipNode, quote: boolean, depth: number, lead?: string) => {
    if (node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock") {
      if (!first) text += "\n";
      first = false;
      const start = text.length;
      for (const child of node.content ?? []) {
        const from = text.length;
        text += child.type === "hardBreak" ? "\n" : (child.text ?? "");
        const format: Format = { start: from, end: text.length };
        for (const { type, attrs } of child.marks ?? []) {
          if (type === "bold" || type === "italic" || type === "underline" || type === "strike")
            format[type] = true;
          if (type === "link" && /^https?:\/\//i.test(String(attrs?.href)))
            format.url = String(attrs!.href);
        }
        if (Object.keys(format).length > 2) formats.push(format);
      }
      const heading = node.type === "heading" ? Number(node.attrs?.level) || 1 : undefined;
      if (text.length > start && (quote || heading || lead))
        formats.push({ start, end: text.length, quote, heading, lead });
      return;
    }
    const list = node.type === "bulletList" || node.type === "orderedList";
    const from = Number(node.attrs?.start ?? 1);
    node.content?.forEach((child, i) => {
      if (list) {
        const sign = node.type === "bulletList" ? "• " : `${from + i}. `;
        walk(child, quote, depth + 1, "\u2003".repeat(depth) + sign);
      } else walk(child, quote || node.type === "blockquote", depth, i === 0 ? lead : undefined);
    });
  };
  walk(doc, false, 0);
  return text === e.text ? formats : null;
}

type Segment = { plainStart: number; plainEnd: number; pmStart: number; pmEnd: number };

function buildSegments(doc: PMNode): { text: string; segments: Segment[] } {
  const parts: string[] = [];
  const segments: Segment[] = [];
  let plain = 0;
  let firstBlock = true;

  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (!firstBlock) {
        parts.push("\n");
        plain += 1;
      }
      firstBlock = false;
      const blockStart = pos + 1;
      let cursor = blockStart;
      node.forEach((child) => {
        if (child.isText && child.text) {
          const len = child.text.length;
          parts.push(child.text);
          segments.push({
            plainStart: plain,
            plainEnd: plain + len,
            pmStart: cursor,
            pmEnd: cursor + len,
          });
          plain += len;
        } else if (child.type.name === "hardBreak") {
          parts.push("\n");
          segments.push({
            plainStart: plain,
            plainEnd: plain + 1,
            pmStart: cursor,
            pmEnd: cursor + 1,
          });
          plain += 1;
        }
        cursor += child.nodeSize;
      });
      if (node.content.size === 0) {
        segments.push({
          plainStart: plain,
          plainEnd: plain,
          pmStart: blockStart,
          pmEnd: blockStart,
        });
      }
      return false;
    }
    return true;
  });

  return { text: parts.join(""), segments };
}

export function plainTextFromDoc(doc: PMNode): string {
  return buildSegments(doc).text;
}

export function plainToPm(doc: PMNode, offset: number): number {
  const { segments } = buildSegments(doc);
  if (!segments.length) return 1;
  const clamped = Math.max(0, offset);
  for (const s of segments) {
    if (clamped >= s.plainStart && clamped <= s.plainEnd) {
      return s.pmStart + Math.min(clamped - s.plainStart, s.pmEnd - s.pmStart);
    }
    if (clamped < s.plainStart) return s.pmStart;
  }
  return segments.at(-1)!.pmEnd;
}

export function pmToPlain(doc: PMNode, pmPos: number): number {
  const { segments } = buildSegments(doc);
  if (!segments.length) return 0;
  for (const s of segments) {
    if (pmPos >= s.pmStart && pmPos <= s.pmEnd) {
      return s.plainStart + Math.min(pmPos - s.pmStart, s.plainEnd - s.plainStart);
    }
    if (pmPos < s.pmStart) return s.plainStart;
  }
  return segments.at(-1)!.plainEnd;
}

/** Measures exact DOM client rects for a plain-text offset range inside a Tiptap editor. */
export function rectsForPlainRange(editor: Editor, start: number, end: number): DOMRect[] {
  const { doc } = editor.state;
  const pmStart = plainToPm(doc, start);
  const pmEnd = plainToPm(doc, Math.max(start, end));
  try {
    const a = editor.view.domAtPos(pmStart);
    const b = editor.view.domAtPos(pmEnd);
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    // Only the text is measured: the range itself also reports the boxes of <strong>, <p>…
    const rects: DOMRect[] = [];
    const root = range.commonAncestorContainer;
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = root.nodeType === 3 ? root : nodes.nextNode(); n; n = nodes.nextNode()) {
      if (!range.intersectsNode(n)) continue;
      const part = document.createRange();
      part.setStart(n, n === range.startContainer ? range.startOffset : 0);
      part.setEnd(n, n === range.endContainer ? range.endOffset : n.textContent!.length);
      rects.push(...[...part.getClientRects()].filter((r) => r.width > 0));
    }
    if (rects.length) return rects;
    const coords = editor.view.coordsAtPos(pmStart);
    return [
      new DOMRect(
        coords.left,
        coords.top,
        Math.max(2, coords.right - coords.left),
        Math.max(18, coords.bottom - coords.top),
      ),
    ];
  } catch {
    return [];
  }
}
