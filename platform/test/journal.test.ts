// The view the screens work on (src/data/journal.ts) against the real server: what is sent, and
// what stays untouched.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Journal } from "~/data/journal";
import { openJournal } from "~/data/journal-store";
import { phrases } from "~/lib/memories";
import { movePhoto, opening, photoBreak, pieces, sentences } from "~/lib/text";
import { docFromEntry, formatsOf } from "~/lib/tiptap-doc";
import { makeApp, resetDb, signIn } from "./helpers";

let h: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => {
  await resetDb();
  h = await makeApp();
});
afterAll(async () => h.cleanup());

async function device() {
  const m = new Map<string, string>();
  const storage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
  const store = await openJournal({ fetch: (await signIn(h.app)).fetch, storage });
  return { store, journal: new Journal(store) };
}
const settled = async (store: { status(): { state: string } }) => {
  for (let i = 0; store.status().state !== "saved"; i++) {
    if (i > 300) throw new Error("not saved");
    await Bun.sleep(10);
  }
};

test("an entry travels with its topics, marks, comments and links, and reading it sends nothing", async () => {
  const a = await device();
  const [first, next] = [a.journal.blank(), a.journal.blank()];
  Object.assign(first, { text: "Иней на берёзе. Тихо.", time: "08:00", title: "Утро" });
  Object.assign(next, { text: "Берёза оттаяла.", time: "09:00", dream: true });
  first.tags.push({ name: "Дом", pos: 0 }, { name: "Лес", pos: 5 });
  first.notes.push({
    start: 0,
    end: 4,
    sign: "☆",
    bold: true,
    comments: [{ text: "Запомнить.", date: first.date }],
    links: [next.id],
    continued: [next.id],
  });
  a.journal.entries.push(first, next);
  a.journal.sync();
  await settled(a.store);

  const b = await device();
  const got = b.journal.entries.find((e) => e.id === first.id)!;
  expect(got).toMatchObject({ text: first.text, title: "Утро", dream: false, time: "08:00" });
  expect(got.tags.map((t) => t.name).sort()).toEqual(["Дом", "Лес"]);
  expect(got.notes).toHaveLength(1);
  expect(got.notes[0]).toMatchObject({ start: 0, end: 4, sign: "☆", bold: true });
  expect(got.notes[0]!.comments!.map((c) => c.text)).toEqual(["Запомнить."]);
  expect([got.notes[0]!.links, got.notes[0]!.continued]).toEqual([[next.id], [next.id]]);
  expect(b.journal.entries.find((e) => e.id === next.id)!.dream).toBe(true);
  b.journal.sync();
  expect(b.store.status().pending).toBe(0);
});

test("a passage that leaves the text is detached with its discussion; its topic stays known", async () => {
  const { store, journal } = await device();
  const e = journal.entries.find((x) => x.title === "Утро")!;
  const [{ id, comments }] = e.notes as [(typeof e.notes)[0]];
  e.notes = [];
  e.tags = e.tags.filter((t) => t.name !== "Лес");
  journal.sync();
  await settled(store);
  expect(store.get("fragment", id!)!.detached).toBe(true);
  expect(store.get("comment", comments![0]!.id!)!.text).toBe("Запомнить.");
  expect(store.all("entryTopic").filter((t) => t.entryId === e.id)).toHaveLength(1);
  expect(store.all("topic").some((t) => t.name === "Лес")).toBe(true);
});

test("entries keep their identity when the diary is read again", async () => {
  const { journal } = await device();
  const [e] = journal.entries;
  journal.read();
  expect(journal.entries.find((x) => x.id === e!.id)).toBe(e!);
});

test("deleting an entry takes away the links that led to it", async () => {
  const { store, journal } = await device();
  const [from, to] = [journal.blank(), journal.blank()];
  Object.assign(from, { text: "Начало", time: "10:00" });
  Object.assign(to, { text: "Конец", time: "10:01" });
  from.notes.push({ start: 0, end: 6, links: [to.id], continued: [to.id] });
  journal.entries.push(from, to);
  journal.sync();
  await settled(store);
  journal.remove(to);
  await settled(store);
  expect(from.notes[0]).toMatchObject({ links: [], continued: [] });
  expect(store.get("entry", to.id)).toBeFalsy();
  expect(journal.entries.includes(to)).toBe(false);
});

test("a photograph inside the text stays with its paragraph", () => {
  const e: any = {
    text: "Раз\nДва\nТри",
    photo: "x",
    photoLayout: { placement: "inline", anchor: 4 },
    notes: [],
  };
  expect(photoBreak(e)).toBe(8);
  const text = "Ноль\n" + e.text;
  movePhoto(e, 0, 0, 5, text);
  e.text = text;
  expect(e.text.slice(0, photoBreak(e))).toBe("Ноль\nРаз\nДва\n");
});

test("a neighbour is named by its title, its first sentence or its photograph", () => {
  const e: any = { text: "Да. Сегодня выпал первый снег. Тихо.", notes: [] };
  expect(sentences(e).map((s) => e.text.slice(s.start, s.end))).toEqual([
    "Сегодня выпал первый снег.",
  ]);
  expect(opening(e)).toBe("Сегодня выпал первый снег.");
  expect(opening({ ...e, title: "Снег" })).toBe("Снег");
  expect(opening({ ...e, text: "", photo: "x" })).toBe("Photograph");
  expect(opening({ ...e, text: "" })).toBe("Blank sheet");
});

test("Overview picks a marked phrase first, or a phrase near the chosen topic, then scatters the rest", () => {
  const a: any = {
    id: "a",
    text: "Первая строка без знаков.\nВторая строка о доме.\nТретья строка с пометкой.",
    tags: [{ name: "Дом", pos: 26 }],
    notes: [{ start: 48, end: 73, sign: "☆" }],
  };
  expect(phrases([a], []).map((p) => a.text.slice(p.start, p.end))[0]).toBe(
    "Третья строка с пометкой.",
  );
  expect(phrases([a], ["Дом"]).map((p) => a.text.slice(p.start, p.end))[0]).toBe(
    "Вторая строка о доме.",
  );
  expect(phrases([a], [])).toHaveLength(3);
});

test("renaming a topic into an existing one merges both on the server", async () => {
  const { store, journal } = await device();
  const [a, b] = [journal.blank(), journal.blank()];
  Object.assign(a, { text: "Запись первая", time: "11:00" });
  Object.assign(b, { text: "Запись вторая", time: "11:05" });
  a.tags.push({ name: "Рассвет", pos: 0 });
  b.tags.push({ name: "Утро", pos: 0 });
  journal.entries.push(a, b);
  journal.sync();
  await settled(store);

  a.tags[0]!.name = "Утро";
  journal.renameTopic("Рассвет", "Утро", "Утро");
  journal.sync();
  await settled(store);

  const check = await device();
  expect(check.journal.topics()).toContain("Утро");
  expect(check.journal.topics()).not.toContain("Рассвет");
  const merged = check.journal.entries.filter((e) => e.tags.some((t) => t.name === "Утро"));
  expect(merged.map((e) => e.id).sort()).toEqual([a.id, b.id].sort());
});

test("editing and deleting a comment syncs cleanly to the server", async () => {
  const { store, journal } = await device();
  const e = journal.blank();
  Object.assign(e, { text: "Запись для комментария", time: "12:00" });
  e.notes.push({
    start: 0,
    end: 6,
    comments: [{ text: "Первая мысль", date: e.date }],
  });
  journal.entries.push(e);
  journal.sync();
  await settled(store);

  const comment = e.notes[0]!.comments![0]!;
  comment.text = "Уточнённая мысль";
  journal.sync();
  await settled(store);

  const afterEdit = await device();
  const edited = afterEdit.journal.entries.find((x) => x.id === e.id)!;
  expect(edited.notes[0]!.comments!.map((c) => c.text)).toEqual(["Уточнённая мысль"]);

  journal.removeComment(e.notes[0]!, comment);
  journal.sync();
  await settled(store);

  const afterDelete = await device();
  const cleared = afterDelete.journal.entries.find((x) => x.id === e.id)!;
  expect(cleared.notes[0]?.comments ?? []).toEqual([]);
});

test("an entry can hold multiple photographs with independent layouts", async () => {
  const { store, journal } = await device();
  const e = journal.blank();
  Object.assign(e, { text: "Прогулка с двумя снимками", time: "13:00" });
  journal.entries.push(e);
  journal.sync();
  await settled(store);

  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const first = await store.uploadPhoto(new Blob([bytes], { type: "image/jpeg" }), {
    entryId: e.id,
    width: 100,
    height: 100,
  });
  const second = await store.uploadPhoto(
    new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xd9])], { type: "image/jpeg" }),
    { entryId: e.id, width: 200, height: 150 },
  );
  e.photos.push(
    {
      id: first.id,
      url: store.photoUrl(first.id),
      layout: { placement: "above", size: "full", crop: false, anchor: 0 },
    },
    {
      id: second.id,
      url: store.photoUrl(second.id),
      layout: { placement: "attached", size: "medium", crop: true, anchor: 0 },
    },
  );
  journal.sync();
  await settled(store);

  const other = await device();
  const loaded = other.journal.entries.find((x) => x.id === e.id)!;
  expect(loaded.photos.map((p) => p.id)).toEqual([first.id, second.id]);
  expect(loaded.photos[0]!.layout).toMatchObject({ placement: "above", size: "full" });
  expect(loaded.photos[1]!.layout).toMatchObject({
    placement: "attached",
    size: "medium",
    crop: true,
  });
});

test("legacy doc.ursa formatting converts cleanly into a Tiptap document", () => {
  const e: any = {
    id: "legacy",
    text: "Обычное слово и жирное\nЦитата дня",
    notes: [
      { start: 16, end: 22, bold: true },
      { start: 23, end: 33, blockquote: true },
    ],
    tags: [],
    photos: [],
  };
  const doc = docFromEntry(e);
  expect(doc.type).toBe("doc");
  expect(doc.content).toHaveLength(2);
  expect(doc.content![0]!.content).toEqual([
    { type: "text", text: "Обычное слово и " },
    { type: "text", text: "жирное", marks: [{ type: "bold" }] },
  ]);
  expect(doc.content![1]!.type).toBe("blockquote");
});

test("a feed shows the editor's formatting, and only while it matches the words", () => {
  const p = (text: string, ...marks: object[]) => ({
    type: "paragraph",
    content: [{ type: "text", text, marks }],
  });
  const e: any = {
    id: "rich",
    text: "План\nхлеб\nсоль\nТихо.",
    notes: [{ start: 15, end: 20, bold: true, color: "gold" }],
    tags: [],
    photos: [],
    doc: {
      tiptap: {
        type: "doc",
        content: [
          { ...p("План"), type: "heading", attrs: { level: 2 } },
          {
            type: "orderedList",
            attrs: { start: 1 },
            content: [
              { type: "listItem", content: [p("хлеб", { type: "bold" })] },
              { type: "listItem", content: [p("соль")] },
            ],
          },
          p("Тихо."),
        ],
      },
    },
  };
  const shown = pieces(e).filter((x) => x.text.trim());
  expect(shown.map((x) => (x.lead ?? "") + x.text)).toEqual([
    "План",
    "1. хлеб",
    "2. соль",
    "Тихо.",
  ]);
  expect(shown[0]!.style!.fontSize).toBe("1.25em");
  expect(shown[1]!.style!.fontWeight).toBe(700);
  // Bold taken away in the editor does not come back from the older mark; its colour stays.
  expect(shown[3]!.style?.fontWeight).toBeUndefined();
  expect(shown[3]!.className).toContain("gold");
  expect(formatsOf({ ...e, text: "Другое" })).toBeNull();
});
