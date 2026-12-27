// Parser for Obsidian Markdown notes and transcribed paper-diary files.
// Preserves original dates, titles, tags, dream markers and a stable hash for idempotent re-imports.
import { clean } from "~/data/journal";

export type ParsedImportEntry = {
  source: string;
  date: string;
  time: string;
  title: string | null;
  text: string;
  tags: string[];
  dream: boolean;
  hash: string;
};

const ISO_DATE = /(\d{4})[-_.](\d{2})[-_.](\d{2})(?:[T _](\d{2})[:.](\d{2}))?/;
const DMY_DATE = /(\d{2})\.(\d{2})\.(\d{4})(?:[ ,T]+(\d{2}):(\d{2}))?/;

function validDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function extractDate(raw: string): { date: string; time?: string; matched: string } | null {
  const iso = raw.match(ISO_DATE);
  if (iso) {
    const date = validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (date) {
      const time = iso[4] && iso[5] ? `${iso[4]}:${iso[5]}` : undefined;
      return { date, time, matched: iso[0] };
    }
  }
  const dmy = raw.match(DMY_DATE);
  if (dmy) {
    const date = validDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
    if (date) {
      const time = dmy[4] && dmy[5] ? `${dmy[4]}:${dmy[5]}` : undefined;
      return { date, time, matched: dmy[0] };
    }
  }
  return null;
}

function parseFrontmatter(raw: string): { meta: Record<string, string | string[]>; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: raw };
  const meta: Record<string, string | string[]> = {};
  let listKey: string | null = null;
  for (const line of m[1]!.split(/\r?\n/)) {
    const listItem = line.match(/^\s*-\s+(.+)$/);
    if (listItem && listKey) {
      const arr = Array.isArray(meta[listKey]) ? (meta[listKey] as string[]) : [];
      arr.push(stripQuotes(listItem[1]!));
      meta[listKey] = arr;
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) {
      listKey = null;
      continue;
    }
    const key = kv[1]!.toLowerCase();
    const val = kv[2]!.trim();
    if (!val) {
      listKey = key;
      meta[key] = [];
    } else if (val.startsWith("[") && val.endsWith("]")) {
      listKey = null;
      meta[key] = val
        .slice(1, -1)
        .split(",")
        .map((s) => stripQuotes(s.trim()))
        .filter(Boolean);
    } else {
      listKey = null;
      meta[key] = stripQuotes(val);
    }
  }
  return { meta, body: raw.slice(m[0].length) };
}

function stripQuotes(s: string) {
  return s.replace(/^["']|["']$/g, "").trim();
}

/** Stable 64-bit FNV-1a hex hash so repeated imports never duplicate an entry. */
export function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function parseArchiveFile(
  filename: string,
  content: string,
  fallbackDate = new Date().toLocaleDateString("sv-SE"),
): ParsedImportEntry | null {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;

  const { meta, body: rawBody } = parseFrontmatter(normalized);
  let body = rawBody.trim();

  // 1. Date & time: frontmatter -> filename -> first line -> fallback
  const fmDateRaw =
    (typeof meta.date === "string" && meta.date) ||
    (typeof meta.created === "string" && meta.created) ||
    (typeof meta.created_at === "string" && meta.created_at) ||
    "";
  const baseName = filename
    .split("/")
    .pop()!
    .replace(/\.(md|markdown|txt)$/i, "");
  const fmDate = fmDateRaw ? extractDate(fmDateRaw) : null;
  const fileDate = extractDate(baseName);

  let firstLineDate: { date: string; time?: string; matched: string } | null = null;
  const lines = body.split("\n");
  if (!fmDate && !fileDate && lines[0]) {
    const candidate = lines[0].trim();
    if (candidate.length <= 24) {
      firstLineDate = extractDate(candidate);
      if (firstLineDate) body = lines.slice(1).join("\n").trim();
    }
  }

  const found = fmDate ?? fileDate ?? firstLineDate;
  const date = found?.date ?? fallbackDate;
  const time =
    (typeof meta.time === "string" && /^\d{2}:\d{2}/.test(meta.time)
      ? meta.time.slice(0, 5)
      : found?.time) ?? "12:00";

  // 2. Title: frontmatter -> leading H1 -> filename remainder
  let title: string | null =
    typeof meta.title === "string" && meta.title ? clean(meta.title) : null;
  if (!title) {
    const h1 = body.match(/^#\s+(.+?)\n+([\s\S]*)$/);
    if (h1) {
      title = clean(h1[1]!);
      body = h1[2]!.trim();
    }
  }
  if (!title && fileDate) {
    const remainder = clean(baseName.replace(fileDate.matched, "").replace(/^[-–—\s_]+/, ""));
    if (remainder) title = remainder;
  }

  // 3. Tags & Dream
  const rawTags = Array.isArray(meta.tags)
    ? meta.tags
    : typeof meta.tags === "string"
      ? meta.tags.split(/[,\s]+/)
      : [];
  const tags = [
    ...new Set(rawTags.map((t) => clean(t.replace(/^#/, ""))).filter((t) => t.length > 0)),
  ];
  const dream =
    meta.dream === "true" ||
    (typeof meta.type === "string" && meta.type.toLowerCase() === "dream") ||
    (typeof meta.kind === "string" && meta.kind.toLowerCase() === "dream") ||
    tags.some((t) => t.toLowerCase() === "dream" || t.toLowerCase() === "сон");

  if (!body && !title) return null;

  const hash = stableHash(`${date}|${time}|${title || ""}|${body}`);
  return {
    source: filename,
    date,
    time,
    title,
    text: body,
    tags: tags.filter((t) => t.toLowerCase() !== "dream"),
    dream,
    hash,
  };
}
