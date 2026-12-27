// How an entry's text is cut into pieces for drawing and quoting. Pure functions.
import type { CSSProperties } from "react";
import { type Entry, type Note, type PhotoLayout, today } from "~/data/journal";
import { formatsOf } from "./tiptap-doc";

export const icons = (n: Note) =>
  [n.sign, n.comments?.length ? "comment" : null, n.links?.length ? "link" : null].filter(
    (k): k is string => !!k,
  );
export const styleOf = (n: Note) => (n.color || "") + (n.under ? " under" : "");
export const label = (e: Entry) => `${e.date} · ${e.title || e.text.slice(0, 55) || "Blank sheet"}`;
export const longDate = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + "T12:00").toLocaleDateString("en-GB", options);
export const dated = (date: string) =>
  longDate(date, {
    day: "numeric",
    month: "long",
    ...(date.slice(0, 4) === today().slice(0, 4) ? {} : { year: "numeric" }),
  });
export const shortDated = (date: string) =>
  longDate(date, {
    day: "numeric",
    month: "short",
    ...(date.slice(0, 4) === today().slice(0, 4) ? {} : { year: "numeric" }),
  });

export type Piece = { text: string; lead?: string; style?: CSSProperties; className: string };
/** The text between two offsets, cut wherever a mark begins or ends. */
export function pieces(e: Entry, from = 0, to = e.text.length): Piece[] {
  // Once the editor has written the entry, its formatting replaces what the marks carried before.
  const formats = formatsOf(e);
  const cuts = [...e.notes, ...(formats ?? [])].flatMap((n) => [n.start, n.end]);
  const offsets = [...new Set([from, to, ...cuts])]
    .filter((x) => x >= from && x <= to)
    .sort((a, b) => a - b);
  return offsets.slice(1).map((end, i) => {
    const start = offsets[i]!;
    const piece: Piece = { text: e.text.slice(start, end), className: "" };
    for (const n of e.notes.filter((n) => n.start <= start && n.end >= end)) {
      piece.className = [styleOf(n), !formats && n.blockquote ? "quoted" : ""]
        .filter(Boolean)
        .join(" ");
      if (formats) continue;
      const style: CSSProperties = (piece.style ??= {});
      if (n.bold) style.textShadow = "0.6px 0 currentColor,-0.4px 0 currentColor";
      if (n.italic || n.blockquote) style.fontStyle = "italic";
      if (n.blockquote) style.opacity = 0.86;
      if (n.url) Object.assign(style, { color: "var(--accent)", textDecoration: "underline" });
    }
    for (const f of formats ?? []) {
      if (f.start > start || f.end < end) continue;
      const style: CSSProperties = (piece.style ??= {});
      if (f.heading) {
        style.fontSize = ["1.45em", "1.25em", "1.12em"][f.heading - 1] ?? "1.12em";
        style.fontWeight ??= 500;
      }
      if (f.bold) style.fontWeight = 700;
      if (f.italic || f.quote) style.fontStyle = "italic";
      if (f.quote) style.opacity = 0.86;
      if (f.url) style.color = "var(--accent)";
      const line = [f.underline || f.url ? "underline" : "", f.strike ? "line-through" : ""];
      if (line.some(Boolean)) style.textDecoration = line.filter(Boolean).join(" ");
      if (f.lead && f.start === start) piece.lead = f.lead;
    }
    return piece;
  });
}

export const photoOptions = (
  e: Entry,
  layout: Partial<PhotoLayout> | null | undefined = e.photoLayout,
): PhotoLayout => ({
  placement: "above",
  size: "full",
  crop: false,
  anchor: 0,
  ...layout,
});
/** Where the text is parted by a photograph inside it, or -1. */
export function photoBreak(e: Entry) {
  const first = e.photos?.[0];
  const p = photoOptions(e, first ? first.layout : e.photoLayout);
  if (!(first?.url || e.photo) || p.placement !== "inline") return -1;
  const end = e.text.indexOf("\n", Math.min(p.anchor, e.text.length));
  return end < 0 ? e.text.length : end + 1;
}
/** The photograph stays with its paragraph when the text changes. */
export function movePhoto(e: Entry, start: number, end: number, shift: number, text: string) {
  const layouts = [e.photoLayout, ...(e.photos || []).map((p) => p.layout)].filter(
    (l): l is Partial<PhotoLayout> => !!l,
  );
  for (const layout of new Set(layouts)) {
    let pos = layout.anchor || 0;
    if (pos >= end) pos += shift;
    else if (pos > start) pos = start;
    layout.anchor = pos > 0 ? text.lastIndexOf("\n", pos - 1) + 1 : 0;
  }
}

export type Sentence = { e: Entry; start: number; end: number; long: boolean; marked: boolean };
export function sentences(e: Entry): Sentence[] {
  const all: Sentence[] = [];
  for (const m of e.text.matchAll(/[^.!?…\n]+[.!?…]*[»”")]*/gu)) {
    const start = m.index + m[0].length - m[0].trimStart().length;
    let end = m.index + m[0].trimEnd().length;
    if (end <= start) continue;
    const long = end - start > 150;
    if (long) end = start + e.text.slice(start, start + 140).replace(/\s+\S*$/u, "").length;
    all.push({ e, start, end, long, marked: e.notes.some((n) => n.start < end && n.end > start) });
  }
  const full = all.filter((f) => f.end - f.start > 11);
  return full.length ? full : all;
}
export function opening(e: Entry) {
  const f = sentences(e)[0];
  if (e.title) return e.title;
  if (f) return e.text.slice(f.start, f.end) + (f.long ? "…" : "");
  return e.photo ? "Photograph" : "Blank sheet";
}
