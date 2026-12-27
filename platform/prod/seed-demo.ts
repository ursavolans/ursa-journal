// Fictitious examples for the demo space only (several years: home, mornings, the birch, a photo book).
// The space label alone cannot distinguish the live diary from a local demo.
// Safe to repeat: fixed ids and mutation ids, nothing is duplicated.
import { ensureLocalDatabase, localDatabase } from "./local-data";
import { runMigrations } from "./migrate";
import { join, resolve } from "node:path";
import { createDiary } from "../src/server/diary";
import { createHttp } from "../src/server/http";
import { closeDb, db } from "../src/db/client";

const root = resolve(import.meta.dir, "..");
const url = localDatabase(process.env.DATABASE_URL, "ursa_journal_platform_demo");
const dataDir = resolve(root, process.env.DATA_DIR || "./data/demo");
if (
  process.env.JOURNAL_SPACE !== "demo" ||
  process.env.NODE_ENV === "production" ||
  dataDir !== join(root, "data/demo")
) {
  console.error("Seeding requires the local demo space and data/demo folder.");
  process.exit(1);
}
process.env.JOURNAL_PASSWORD ||= "seed-only-password";
await ensureLocalDatabase(url);
await runMigrations(url);
const backupDir = resolve(root, process.env.BACKUP_DIR || "./backups/demo");
const app = createHttp({
  db: db(),
  diary: createDiary({ db: db(), dataDir, backupDir, build: "seed" }),
  space: "demo",
  trustProxy: false,
  log: () => {},
});
const O = "http://seed.local";
const login = await app.fetch(
  new Request(`${O}/login`, {
    method: "POST",
    headers: { Origin: O, "Content-Type": "application/x-www-form-urlencoded" },
    body: `password=${encodeURIComponent(process.env.JOURNAL_PASSWORD!)}`,
  }),
);
const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
const call = (path: string, init: RequestInit = {}) =>
  app.fetch(
    new Request(`${O}${path}`, {
      ...init,
      headers: { ...(init.headers as object), cookie, Origin: O, "X-Journal-Client": "1" },
    }),
  );

type E = { id: string; at: string; text: string; kind?: string; title?: string };
const E = (id: string, at: string, text: string, extra: Partial<E> = {}): E => ({
  id,
  at,
  text,
  ...extra,
});
const entries: E[] = [
  E(
    "demo-2023-house",
    "2023-04-02T09:12",
    "Первый день в доме. Пахнет деревом и краской.\nУтром свет ложится на пол полосами, как в детстве у бабушки.",
  ),
  E(
    "demo-2023-birch",
    "2023-10-14T07:40",
    "Берёза под окном пожелтела за одну ночь.\nХочу снимать её каждый день до весны.",
  ),
  E("demo-2023-unmarked", "2023-11-03T21:05", "Просто вечер. Чай, плед, дождь по крыше."),
  E(
    "demo-2024-morning1",
    "2024-01-11T06:55",
    "Утро. Иней на берёзе, снегири на перилах.\nКажется, утренние страницы начинают получаться.",
  ),
  E(
    "demo-2024-morning2",
    "2024-01-11T13:20",
    "Днём ещё раз вышла к берёзе с камерой. Свет совсем другой.",
  ),
  E(
    "demo-2024-morning3",
    "2024-01-11T22:48",
    "Третья запись за день. Перебирала снимки — их уже на маленькую книгу.",
  ),
  E(
    "demo-2024-dream",
    "2024-02-18T04:30",
    "Снился дом с лишней комнатой. В ней стояла берёза, прямо сквозь пол.",
    { kind: "dream" },
  ),
  // a gap of several weeks
  E(
    "demo-2024-book",
    "2024-04-07T10:00",
    "Собрала макет фотокниги: сорок снимков берёзы, от листопада до почек.\nНазвание пока «Одно дерево».",
  ),
  E(
    "demo-2025-return",
    "2025-03-30T08:05",
    "Перечитала прошлогодние утра. Удивительно, как повторяются одни и те же мысли о доме.",
  ),
  E(
    "demo-2026-now",
    "2026-12-14T08:30",
    "Снова декабрь. Берёза в инее, как три года назад.\nХочется продолжить книгу второй частью.",
  ),
];

const mutations: unknown[] = [];
let n = 0;
const put = (type: string, id: string, data: unknown) =>
  mutations.push({ mid: `seed.demo.${n++}`, type, id, op: "put", data });
for (const e of entries) {
  const [d, t] = e.at.split("T");
  put("entry", e.id, {
    writtenAt: `${e.at}:00+02:00`,
    tz: "Europe/Helsinki",
    localDate: d,
    localTime: t,
    kind: e.kind ?? null,
    title: e.title ?? null,
    text: e.text,
    doc: null,
    meta: null,
  });
}
const topics: [string, string][] = [
  ["t-home", "Дом"],
  ["t-morning", "Утро"],
  ["t-birch", "Берёза"],
  ["t-book", "Фотокнига"],
];
for (const [id, name] of topics) put("topic", id, { name });
const tag = (entryId: string, topicId: string, pos = 0) =>
  put("entryTopic", `${entryId}~${topicId}`, { entryId, topicId, pos });
tag("demo-2023-house", "t-home");
tag("demo-2023-birch", "t-birch");
tag("demo-2024-morning1", "t-morning");
tag("demo-2024-morning1", "t-birch", 22);
tag("demo-2024-morning3", "t-book");
tag("demo-2024-book", "t-book");
tag("demo-2024-book", "t-birch");
tag("demo-2025-return", "t-home");
tag("demo-2026-now", "t-birch");

const text = (id: string) => entries.find((e) => e.id === id)!.text;
const frag = (id: string, entryId: string, quote: string, extra: Record<string, unknown> = {}) => {
  const t = text(entryId);
  const start = t.indexOf(quote);
  if (start < 0) throw new Error(`quote not found: ${quote}`);
  put("fragment", id, {
    entryId,
    start,
    end: start + quote.length,
    quote,
    prefix: t.slice(Math.max(0, start - 32), start),
    suffix: t.slice(start + quote.length, start + quote.length + 32),
    signs: [],
    color: null,
    underline: false,
    detached: false,
    ...extra,
  });
};
frag("f-birch-daily", "demo-2023-birch", "Хочу снимать её каждый день до весны.", {
  signs: ["↗", "☆"],
});
frag("f-light", "demo-2023-house", "Утром свет ложится на пол полосами", {
  color: "gold",
  underline: true,
});
frag("f-pages", "demo-2024-morning1", "Кажется, утренние страницы начинают получаться.", {
  signs: ["✧"],
});
frag("f-book", "demo-2024-morning3", "их уже на маленькую книгу", { signs: ["□"] });
frag("f-dream", "demo-2024-dream", "В ней стояла берёза, прямо сквозь пол.", { signs: ["?"] });
frag("f-repeat", "demo-2025-return", "как повторяются одни и те же мысли о доме", {
  signs: ["↗"],
  color: "blue",
});
frag("f-second", "demo-2026-now", "Хочется продолжить книгу второй частью.", { signs: ["↗"] });

const comment = (id: string, fragmentId: string, at: string, t: string) =>
  put("comment", id, { fragmentId, writtenAt: `${at}:00+02:00`, tz: "Europe/Helsinki", text: t });
comment("c-1", "f-birch-daily", "2023-10-15T08:00", "Завтра возьму с собой камеру.");
comment("c-2", "f-birch-daily", "2023-11-20T08:10", "Уже больше месяца. Хочу продолжать до весны.");
comment("c-3", "f-dream", "2024-02-18T09:00", "Может, это про то, что дом вырос вокруг меня?");
comment("c-4", "f-book", "2024-03-01T19:00", "Нашла типографию для пробного экземпляра.");

const link = (fragmentId: string, source: string, target: string, continuation = true) =>
  put("link", `${fragmentId}~${target}`, {
    fragmentId,
    sourceEntryId: source,
    targetEntryId: target,
    continuation,
  });
link("f-birch-daily", "demo-2023-birch", "demo-2024-morning2");
link("f-birch-daily", "demo-2023-birch", "demo-2024-book");
link("f-repeat", "demo-2025-return", "demo-2023-house", false);
link("f-second", "demo-2026-now", "demo-2024-book", false);
// a cycle: the book links back to the original birch entry
frag("f-one-tree", "demo-2024-book", "Название пока «Одно дерево».", { signs: ["☆"] });
link("f-one-tree", "demo-2024-book", "demo-2023-birch", false);

put("collection", "col-birch", { name: "Берёза по сезонам", sortKey: "a" });
put("collectionItem", "col-birch~demo-2023-birch~f-birch-daily", {
  collectionId: "col-birch",
  entryId: "demo-2023-birch",
  fragmentId: "f-birch-daily",
  sortKey: "a",
});
put("collectionItem", "col-birch~demo-2024-morning1~-", {
  collectionId: "col-birch",
  entryId: "demo-2024-morning1",
  fragmentId: null,
  sortKey: "b",
});
put("collectionItem", "col-birch~demo-2026-now~-", {
  collectionId: "col-birch",
  entryId: "demo-2026-now",
  fragmentId: null,
  sortKey: "c",
});

const res = await call("/api/sync", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ mutations }),
});
const out = (await res.json()) as { results: { status: string; mid: string; detail?: unknown }[] };
const bad = out.results.filter((r) => r.status !== "ok");
if (bad.length) console.error("not seeded:", bad);

const photos: [string, string, string][] = [
  ["ph-birch-1", "demo-2024-morning2", "forest.jpg"],
  ["ph-house-1", "demo-2023-house", "hills.jpg"],
  ["ph-book-1", "demo-2024-book", "lake.jpg"],
];
for (const [id, entryId, file] of photos) {
  const buf = await Bun.file(resolve(root, "..", file))
    .arrayBuffer()
    .catch(() => null);
  if (!buf) continue;
  const r = await call(`/api/attachments/${id}/content`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg", "X-Entry-Id": entryId },
    body: buf,
  });
  if (r.status !== 200) console.error(`photo ${id}: ${r.status}`);
}
console.log(`demo seeded: ${out.results.length - bad.length} records, ${photos.length} photos`);
await closeDb();
