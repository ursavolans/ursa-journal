import { expect, test } from "bun:test";
import type { Entry } from "~/data/journal";
import { entriesToMarkdown, entriesToPrintHtml } from "~/lib/export";

const sample: Entry[] = [
  {
    id: "e1",
    date: "2026-12-23",
    time: "09:15",
    title: "Утренний свет",
    dream: true,
    text: "Тихое утро и тёплая чашка на столе.",
    tags: [{ name: "Дом", pos: 0 }],
    notes: [
      {
        start: 0,
        end: 10,
        comments: [{ text: "Запомнить это чувство", date: "2026-12-23" }],
      },
    ],
    photos: [],
  },
];

test("exports Cyrillic entries with topics, dream flag and margin comments to Markdown", () => {
  const md = entriesToMarkdown(sample, "My Diary");
  expect(md).toContain("# My Diary");
  expect(md).toContain("## 2026-12-23 · 09:15 — Утренний свет");
  expect(md).toContain("☾ Dream · #Дом");
  expect(md).toContain("Тихое утро и тёплая чашка на столе.");
  expect(md).toContain("Запомнить это чувство");
});

test("exports print-ready HTML safely escaping special characters", () => {
  const html = entriesToPrintHtml(sample, "My <Diary>");
  expect(html).toContain("✧ My &lt;Diary&gt;");
  expect(html).toContain("Утренний свет");
  expect(html).toContain("Запомнить это чувство");
});
