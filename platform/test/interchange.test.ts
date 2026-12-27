// The live server (server/) and this one must read each other's data, or the switch and a
// rollback are not safe: backups in both directions, sealed copies, migrations and the unsent
// changes kept in a browser.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import * as oldOffsite from "../../server/src/offsite";
import { openJournal } from "../src/data/journal-store";
import { Sealer } from "../src/server/offsite";
import {
  entryData,
  makeApp,
  mid,
  resetDb,
  restoreTargetUrl,
  signIn,
  sync,
  TEST_DB,
} from "./helpers";

const PLATFORM = join(import.meta.dir, "..");
const SERVER = join(PLATFORM, "../server");
const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

let h: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => {
  await resetDb();
  h = await makeApp();
});
afterAll(async () => h.cleanup());

async function run(script: string, args: string[] = [], env: Record<string, string> = {}) {
  const proc = Bun.spawn(["bun", script, ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`${script} exited with ${code}:\n${out}${err}`);
  return out;
}

/** One record of every type, a photo, a conflict and a deleted passage. */
async function fill() {
  const { fetch } = await signIn(h.app);
  const put = (type: string, id: string, data: unknown, base: number | null = null) => ({
    mid: mid(),
    type,
    id,
    op: "put",
    base,
    data,
  });
  const text = "Утро. Иней на берёзе 🌲.\nХочу снимать её каждый день.";
  const passage = { entryId: "e1", start: 0, end: 4, quote: "Утро", signs: ["☆"], color: "gold" };
  const first = await sync(fetch, [
    put("entry", "e1", entryData(text)),
    put("entry", "e2", entryData("Сон про дом", { kind: "dream", title: "Дом" })),
    put("topic", "t1", { name: "Берёза" }),
    put("entryTopic", "e1~t1", { entryId: "e1", topicId: "t1", pos: 5 }),
    put("fragment", "f1", passage),
    put("fragment", "f2", { ...passage, signs: ["?"] }),
    put("comment", "c1", {
      fragmentId: "f1",
      writtenAt: "2026-12-20T09:00:00+02:00",
      tz: "Europe/Helsinki",
      text: "Завтра возьму камеру.",
    }),
    put("link", "f1~e2", {
      fragmentId: "f1",
      sourceEntryId: "e1",
      targetEntryId: "e2",
      continuation: true,
    }),
    put("collection", "col", { name: "Зима", sortKey: "a" }),
    put("collectionItem", "col~e1~f1", {
      collectionId: "col",
      entryId: "e1",
      fragmentId: "f1",
      sortKey: "a",
    }),
    put("setting", "theme", { value: "cloud" }),
  ]);
  expect(first.body.results.filter((r) => r.status !== "ok")).toEqual([]);
  const upload = await fetch("/api/attachments/p1/content", {
    method: "PUT",
    headers: { "Content-Type": "image/png", "X-Journal-Client": "1", "X-Entry-Id": "e1" },
    body: png,
  });
  expect(upload.status).toBe(200);
  const later = await sync(fetch, [
    { mid: mid(), type: "fragment", id: "f2", op: "delete" },
    put("entry", "e2", entryData("Сон про дом, другая версия"), 7),
  ]);
  expect(later.body.results.map((r) => r.status)).toEqual(["ok", "conflict"]);
}

const newest = async (dir: string) => join(dir, (await readdir(dir)).sort().at(-1)!);
const contents = async (dir: string) => {
  const { head, records } = JSON.parse(await readFile(join(dir, "journal.json"), "utf8"));
  return { head, records, photo: await readFile(join(dir, "attachments/p1")) };
};
const VERIFIED = "verified: every record and file matches the backup";

test("server → platform → server: every record and photo survives the round trip", async () => {
  await fill();
  const at = (name: string) => join(h.dir, name);

  // A backup made by the live server restores here.
  await run(join(SERVER, "scripts/backup.ts"), [], {
    DATABASE_URL: TEST_DB,
    DATA_DIR: at("data"),
    BACKUP_DIR: at("from-server"),
  });
  const fromServer = await newest(at("from-server"));
  const here = await restoreTargetUrl();
  expect(
    await run(join(PLATFORM, "prod/restore.ts"), [fromServer, here, at("data-here")]),
  ).toContain(VERIFIED);

  // A backup made here restores into the live server.
  await run(join(PLATFORM, "prod/backup.ts"), [], {
    DATABASE_URL: here,
    DATA_DIR: at("data-here"),
    BACKUP_DIR: at("from-platform"),
  });
  const fromPlatform = await newest(at("from-platform"));
  await resetDb();
  const back = [fromPlatform, TEST_DB, at("data-back")];
  expect(await run(join(SERVER, "scripts/restore.ts"), back)).toContain(VERIFIED);

  const [a, b] = [await contents(fromServer), await contents(fromPlatform)];
  for (const [type, records] of Object.entries(a.records))
    expect([type, (records as unknown[]).length > 0]).toEqual([type, true]);
  expect(b).toEqual(a);
  expect(new Uint8Array(b.photo)).toEqual(png);
});

test("both servers share one migration history", async () => {
  const url = await restoreTargetUrl(); // migrated by the platform
  await run(join(SERVER, "scripts/migrate.ts"), [], { DATABASE_URL: url });
  const sql = postgres(url, { max: 1 });
  const [{ n }] = (await sql`select count(*)::int as n from journal.__drizzle_migrations`) as any;
  await sql.end();
  const files = (await readdir(join(PLATFORM, "drizzle"))).filter((f) => f.endsWith(".sql"));
  expect(n).toBe(files.length);
});

test("an encrypted copy made by either server opens in the other", async () => {
  const pass = "correct horse battery staple, offsite";
  const secret = new TextEncoder().encode("Тайная берёза");
  const [mine, theirs] = [new Sealer(pass), new oldOffsite.Sealer(pass)];
  expect(new Uint8Array(await mine.open(await theirs.seal(secret)))).toEqual(secret);
  expect(new Uint8Array(await theirs.open(await mine.seal(secret)))).toEqual(secret);
});

test("changes left unsent in the browser by either version are sent by the other", async () => {
  await resetDb();
  await import("../../server/public/journal-store.js" as string);
  const old = (globalThis as any).UrsaJournalStore;
  type Open = typeof openJournal;
  const handover = async (from: Open, to: Open) => {
    const { fetch: online } = await signIn(h.app);
    const m = new Map<string, string>();
    const storage = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
    let up = true;
    const flaky = ((i: any, o: any) =>
      up ? online(i, o) : Promise.reject(new TypeError("Load failed"))) as typeof fetch;
    const before = await from({ fetch: flaky, storage });
    const { id, saved } = before.createEntry("Начало");
    await saved;
    up = false;
    void before.put("entry", id, { text: "Начало, дописано без сети" });
    before.stopped = true;
    await Bun.sleep(400); // the attempt to send fails and stays in the outbox
    const after = await to({ fetch: online, storage });
    expect(after.get("entry", id)!.text).toBe("Начало, дописано без сети");
    for (let i = 0; after.status().pending && i < 200; i++) await Bun.sleep(20);
    expect(after.status().state).toBe("saved");
    const { records } = await (await online("/api/changes?since=0")).json();
    const stored = records.filter((r: any) => r.id === id);
    expect(stored.map((r: any) => [r.text, r.version])).toEqual([["Начало, дописано без сети", 2]]);
    after.stopped = true;
  };
  await handover(old.open, openJournal);
  await handover(openJournal, old.open);
});
