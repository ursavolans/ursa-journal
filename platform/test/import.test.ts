import { expect, test } from "bun:test";
import { parseArchiveFile } from "~/lib/import";

test("parses Obsidian frontmatter with Cyrillic text, tags, title and dream", () => {
  const md = `---
date: 2024-05-14 08:25
title: Утро у окна
tags:
  - Дом
  - Творчество
type: dream
---
Снилась длинная лестница и тихий ветер.`;
  const parsed = parseArchiveFile("vault/2024-05-14.md", md);
  expect(parsed).not.toBeNull();
  expect(parsed!.date).toBe("2024-05-14");
  expect(parsed!.time).toBe("08:25");
  expect(parsed!.title).toBe("Утро у окна");
  expect(parsed!.tags).toEqual(["Дом", "Творчество"]);
  expect(parsed!.dream).toBe(true);
  expect(parsed!.text).toBe("Снилась длинная лестница и тихий ветер.");
});

test("parses date and title from filename or first line of a paper-diary transcript", () => {
  const fromName = parseArchiveFile("2023-11-02 Осенняя прогулка.md", "Шли по парку под дождём.");
  expect(fromName!.date).toBe("2023-11-02");
  expect(fromName!.title).toBe("Осенняя прогулка");

  const fromLine = parseArchiveFile("page-12.txt", "19.07.2022\nТёплый вечер на балконе.");
  expect(fromLine!.date).toBe("2022-07-19");
  expect(fromLine!.text).toBe("Тёплый вечер на балконе.");
});

test("produces a deterministic hash so repeated imports skip duplicates", () => {
  const a = parseArchiveFile("2024-01-10.md", "Одна и та же запись.");
  const b = parseArchiveFile("other-folder/2024-01-10.md", "Одна и та же запись.");
  expect(a!.hash).toBe(b!.hash);
});
