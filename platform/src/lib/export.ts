// Markdown and print-ready HTML/PDF export for Ursa Journal entries.
import { type Entry, quote } from "~/data/journal";
import { longDate, shortDated } from "~/lib/text";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function entriesToMarkdown(entries: Entry[], heading = "Ursa Journal"): string {
  const sorted = [...entries].sort((a, b) =>
    (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")),
  );
  const parts: string[] = [`# ${heading}`, ""];
  for (const e of sorted) {
    const titlePart = e.title ? ` — ${e.title}` : "";
    const timePart = e.time ? ` · ${e.time}` : "";
    parts.push(`## ${e.date}${timePart}${titlePart}`);
    const meta: string[] = [];
    if (e.dream) meta.push("☾ Dream");
    for (const t of e.tags) meta.push(`#${t.name}`);
    if (meta.length) parts.push(`*${meta.join(" · ")}*`);
    parts.push("");
    if (e.text.trim()) {
      parts.push(e.text.trim());
      parts.push("");
    }
    const noted = e.notes.filter((n) => n.comments?.length);
    if (noted.length) {
      for (const n of noted) {
        const q = quote(e, n).trim();
        if (q) parts.push(`> “${q}”`);
        for (const c of n.comments ?? []) {
          parts.push(`> — ${c.text} *(${shortDated(c.date)})*`);
        }
        parts.push("");
      }
    }
    parts.push("---", "");
  }
  return parts.join("\n").trimEnd() + "\n";
}

export function entriesToPrintHtml(entries: Entry[], heading = "Ursa Journal"): string {
  const sorted = [...entries].sort((a, b) =>
    (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")),
  );
  const blocks = sorted
    .map((e) => {
      const dateStr = longDate(e.date, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      const tags = [...(e.dream ? ["☾ Dream"] : []), ...e.tags.map((t) => t.name)];
      const paragraphs = e.text
        .split(/\n+/)
        .filter((l) => l.trim())
        .map((l) => `<p>${esc(l)}</p>`)
        .join("");
      const comments = e.notes
        .filter((n) => n.comments?.length)
        .map((n) => {
          const q = quote(e, n).trim();
          const items = (n.comments ?? [])
            .map(
              (c) =>
                `<div class="note">${esc(c.text)} <time>${esc(shortDated(c.date))}</time></div>`,
            )
            .join("");
          return `<aside class="margin">${q ? `<blockquote>${esc(q)}</blockquote>` : ""}${items}</aside>`;
        })
        .join("");
      return `<article>
        <header>
          <time>${esc(dateStr)}${e.time ? ` · ${esc(e.time)}` : ""}</time>
          ${e.title ? `<h2>${esc(e.title)}</h2>` : ""}
          ${tags.length ? `<div class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
        </header>
        <div class="body">${paragraphs}</div>
        ${comments}
      </article>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(heading)}</title>
<style>
  @page { margin: 22mm 20mm; }
  body { max-width: 660px; margin: 32px auto; padding: 0 20px; color: #26221c; background: #fff; font: 16px/1.68 "PT Serif", Georgia, serif; }
  h1 { font-weight: 400; font-size: 26px; border-bottom: 1px solid #ddd3c2; padding-bottom: 10px; margin: 0 0 28px; }
  article { margin: 0 0 32px; padding-bottom: 24px; border-bottom: 1px solid #eee6d8; break-inside: avoid; }
  article header time { font: 500 12px/1.3 system-ui, sans-serif; color: #7a6f62; letter-spacing: .02em; }
  article h2 { font-weight: 600; font-size: 19px; margin: 4px 0 6px; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
  .tags span { font: 500 11px/1.3 system-ui, sans-serif; color: #7a5a3a; background: #f6f1e7; padding: 2px 8px; border-radius: 999px; }
  .body p { margin: 0 0 10px; }
  .margin { margin: 12px 0 0 16px; padding-left: 12px; border-left: 2px solid #d8cdbb; color: #5b5247; font-size: 14px; }
  .margin blockquote { margin: 0 0 4px; font-style: italic; }
  .margin .note { margin: 4px 0; }
  .margin time { font: 11px/1.2 system-ui, sans-serif; color: #8c8173; }
</style>
</head>
<body>
  <h1>✧ ${esc(heading)}</h1>
  ${blocks}
</body>
</html>`;
}
