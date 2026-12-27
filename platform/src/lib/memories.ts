// Pure helpers for Overview: choosing phrases for each period.
import type { Entry } from "~/data/journal";
import { longDate, type Sentence, sentences } from "./text";

export function scatter(text: string) {
  let h = 7;
  for (const c of text) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h;
}

/**
 * The first choice is a marked phrase or an opening line. Shuffle then walks through every other
 * sentence of the period, including the unmarked ones.
 */
export function phrases(group: Entry[], selection: string[]): Sentence[] {
  const all = group.flatMap(sentences);
  const near = (f: Sentence) => {
    const at = f.e.tags.find((t) => t.name === selection[0])?.pos;
    return at !== undefined && f.end > at && !f.e.text.slice(at, f.start).includes("\n");
  };
  const first = (selection.length && all.find(near)) || all.find((f) => f.marked) || all[0];
  return first
    ? [
        first,
        ...all
          .filter((f) => f !== first)
          .sort((a, b) => scatter(a.e.id + a.start) - scatter(b.e.id + b.start)),
      ]
    : [];
}

export const longDay = (e: Entry) => longDate(e.date, { day: "numeric", month: "long" });
