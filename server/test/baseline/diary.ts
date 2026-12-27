// A fictitious diary with fixed ids and dates. It is written through the public API,
// so the same diary can be shown by the current interface and by the next one.
import { join } from "node:path";
import "../../public/anchors.js";
import { mid, signIn, startBrowserTest, startNextTest, sync } from "../helpers";

const { makeAnchor } = (globalThis as any).UrsaAnchors;

export const NOW = "2026-12-22T10:15:00+02:00";
export const LAKE =
  "Я вышла к озеру ещё до завтрака и долго стояла на мостках. Было так тихо, что я слышала, как по другой стороне бухты кто-то идёт по гравию.\n\n" +
  "Мне хочется запомнить этот звук, цвет воды и то, как пахли доски. Кажется, именно эти десять минут до начала дня мне и нужны.\n\n" +
  "На обратном пути остановилась у старой яблони. Надо спросить у соседки, кто её посадил. Может быть, она помнит, каким был этот дом раньше.\n\n" +
  "Вечером разложила краски и попробовала найти тот серый цвет. Не получилось, зато получилось небо.";

type Entry = { id: string; at: string; text: string; kind?: string; title?: string; meta?: object };
const entries: Entry[] = [
  { id: "home", at: "2023-02-13T08:24", text: "Решили переезжать. Заберу с собой черенок от маминой герани.\n\nВот чего мне будет не хватать по утрам: света в старой кухне." },
  { id: "cup", at: "2024-06-03T07:50", text: "Утром рисовала тени от чашки." },
  { id: "dream", at: "2025-04-04T06:10", text: "Снилось, что все комнаты нашего старого дома выходят в один сад.", kind: "dream" },
  { id: "lake", at: "2025-09-19T08:24", text: LAKE, title: "До завтрака" },
  { id: "hill", at: "2025-10-12T16:40", text: "Поднялась на холм до дождя. Отсюда видно обе дороги к дому." },
  { id: "snow", at: "2025-11-16T09:05", text: "Первый снег. В комнате сразу стало светлее, можно читать у окна без лампы." },
  { id: "tree", at: "2026-01-10T19:10", text: "Хочу попробовать целый месяц фотографировать одно и то же дерево.\n\nИнтересно, когда я перестану искать удачный кадр и начну замечать само дерево?" },
  { id: "birch", at: "2026-01-12T12:30", text: "Нашла свою берёзу. Растёт у остановки, так что мимо не пройду." },
  { id: "branches", at: "2026-02-18T17:20", text: "Сегодня на снимке впервые заметила, как сильно ветки тянутся к воде.", meta: { photoLayout: { placement: "above", size: "full", crop: false, anchor: 0 } } },
  { id: "geranium", at: "2026-07-21T21:15", text: "Весь вечер пересаживала герань. Соседка принесла землю и рассказала, что яблоню во дворе посадил её отец." },
  { id: "table", at: "2026-12-17T08:24", text: "Весь день переставляла стол. Теперь из-за монитора видно старую яблоню.\n\nХочу завтра до работы сесть здесь с красками." },
  { id: "book", at: "2026-12-17T19:10", text: "Вечером разложила снимки для фотокниги. На каждом втором свет из окна.", meta: { keep: true } },
];
const topics = { t_home: "Дом", t_morning: "Утро", t_art: "Творчество", t_book: "Фотокнига" };
const tags: [string, keyof typeof topics, string?][] = [
  ["home", "t_home"], ["home", "t_morning", "Вот чего"], ["cup", "t_art"], ["dream", "t_home"], ["lake", "t_morning"], ["lake", "t_home", "На обратном"],
  ["hill", "t_home"], ["snow", "t_morning"], ["tree", "t_art"], ["birch", "t_art"], ["branches", "t_art"], ["geranium", "t_home"], ["table", "t_home"], ["table", "t_art", "Хочу"], ["book", "t_book"],
];
const marks: [id: string, entry: string, quote: string, sign: string | null, color?: string, underline?: boolean][] = [
  ["m_sound", "lake", "запомнить этот звук", "☆"],
  ["m_minutes", "lake", "эти десять минут до начала дня", "✧", "gold"],
  ["m_ask", "lake", "Надо спросить у соседки, кто её посадил.", "?"],
  ["m_grey", "lake", "тот серый цвет", "↗", "blue"],
  ["m_tree", "tree", "одно и то же дерево", "↗"],
  ["m_home", "home", "света в старой кухне", null, "gold", true],
  ["m_paint", "table", "Хочу завтра до работы сесть здесь с красками.", "□"],
  // Four marks on one short line: the third place opens the rest.
  ["m_a", "birch", "Нашла", "☆"], ["m_b", "birch", "свою", "✧"], ["m_c", "birch", "берёзу", "?"], ["m_d", "birch", "Растёт", "□"],
];
const comments: [string, string, string, string][] = [
  ["c_1", "m_sound", "2025-10-02T09:00", "Гравий хрустел точно так же у бабушкиного дома."],
  ["c_2", "m_tree", "2026-01-11T09:00", "Завтра возьму с собой камеру."],
  ["c_3", "m_tree", "2026-02-20T09:00", "Уже больше месяца. Хочу продолжать до весны."],
];
const links: [string, string, string, boolean][] = [["m_ask", "lake", "geranium", false], ["m_tree", "tree", "birch", true], ["m_tree", "tree", "branches", true]];
const photos: [string, string, string][] = [["p_branches", "branches", "forest.jpg"], ["p_hill", "hill", "hills.jpg"]];

const text = (id: string) => entries.find((e) => e.id === id)!.text;
const zone = (at: string) => (Number(at.slice(5, 7)) >= 4 && Number(at.slice(5, 7)) <= 10 ? "+03:00" : "+02:00");

/** `root` is the checkout to show; "next" is the version in `platform/`. */
export async function startDiary(root?: string) {
  const test = await (root === "next" ? startNextTest() : startBrowserTest(root));
  const session = await signIn(test.app);
  const batch: unknown[] = [];
  const put = (type: string, id: string, data: object) => batch.push({ mid: mid(), type, id, op: "put", data });
  for (const e of entries)
    put("entry", e.id, { writtenAt: `${e.at}:00${zone(e.at)}`, tz: "Europe/Helsinki", localDate: e.at.slice(0, 10), localTime: e.at.slice(11), kind: e.kind ?? null, title: e.title ?? null, text: e.text, doc: null, meta: e.meta ?? null });
  for (const [id, name] of Object.entries(topics)) put("topic", id, { name });
  for (const [entryId, topicId, from] of tags) put("entryTopic", `${entryId}~${topicId}`, { entryId, topicId, pos: from ? text(entryId).indexOf(from) : 0 });
  for (const [id, entryId, quote, sign, color = null, underline = false] of marks) {
    const start = text(entryId).indexOf(quote);
    if (start < 0) throw new Error(`quote not found: ${quote}`);
    put("fragment", id, { entryId, ...makeAnchor(text(entryId), start, start + quote.length), signs: sign ? [sign] : [], color, underline, detached: false });
  }
  for (const [id, fragmentId, at, words] of comments) put("comment", id, { fragmentId, writtenAt: `${at}:00${zone(at)}`, tz: "Europe/Helsinki", text: words });
  for (const [fragmentId, sourceEntryId, targetEntryId, continuation] of links) put("link", `${fragmentId}~${targetEntryId}`, { fragmentId, sourceEntryId, targetEntryId, continuation });
  put("collection", "col", { name: "О доме", sortKey: "0000000000" });
  put("collectionItem", "col~lake~m_sound", { collectionId: "col", entryId: "lake", fragmentId: "m_sound", sortKey: "0000000000" });
  put("collectionItem", "col~geranium~-", { collectionId: "col", entryId: "geranium", fragmentId: null, sortKey: "0000000001" });
  const { body } = await sync(session.fetch, batch);
  const refused = body.results.filter((r) => r.status !== "ok");
  if (refused.length) throw new Error(`diary not written: ${JSON.stringify(refused[0])}`);
  for (const [id, entryId, file] of photos) {
    const res = await session.fetch(`/api/attachments/${id}/content`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", "X-Entry-Id": entryId, "X-Journal-Client": "1" },
      body: await Bun.file(join(import.meta.dir, "../../..", file)).arrayBuffer(),
    });
    if (!res.ok) throw new Error(`photo ${id}: ${res.status}`);
  }
  return {
    ...test,
    cookie: session.cookie,
    /** What the server holds, the only truth both interfaces share. */
    async records(type: string) {
      const res = await session.fetch("/api/changes?since=0");
      return ((await res.json()) as { records: Record<string, any>[] }).records.filter((r) => r.type === type);
    },
  };
}
export type Diary = Awaited<ReturnType<typeof startDiary>>;
