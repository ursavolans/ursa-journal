// Encrypted off-site copies against an in-memory bucket: nothing readable leaves the server,
// photos are stored once, retention cleans up, and a copy restores identically.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createBackup, restoreBackup, verifyBackup } from "../src/server/backup";
import {
  fetchCopy,
  listCopies,
  pruneCopies,
  Sealer,
  syncOffsite,
  type ObjectStore,
} from "../src/server/offsite";
import { entryData, makeApp, mid, resetDb, restoreTarget, signIn, sync } from "./helpers";

const PASS = "correct horse battery staple, offsite";
const memStore = () => {
  const m = new Map<string, Uint8Array>();
  const store: ObjectStore = {
    put: async (k, d) => void m.set(k, d),
    get: async (k) => {
      const v = m.get(k);
      if (!v) throw new Error(`no such key ${k}`);
      return v;
    },
    exists: async (k) => m.has(k),
    list: async (p) => [...m.keys()].filter((k) => k.startsWith(p)).sort(),
    remove: async (k) => void m.delete(k),
  };
  return { m, store };
};
const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

let h: Awaited<ReturnType<typeof makeApp>>;
let dev: Awaited<ReturnType<typeof signIn>>;
const backups = () => join(h.dir, "backups");
const data = () => join(h.dir, "data");

beforeAll(async () => {
  await resetDb();
  h = await makeApp();
  dev = await signIn(h.app);
  await sync(dev.fetch, [
    { mid: mid(), type: "entry", id: "e1", op: "put", data: entryData("Тайная берёза у мостков") },
  ]);
  const r = await dev.fetch("/api/attachments/p1/content", {
    method: "PUT",
    headers: { "Content-Type": "image/png", "X-Journal-Client": "1", "X-Entry-Id": "e1" },
    body: png,
  });
  expect(r.status).toBe(200);
});
afterAll(() => h.cleanup());

describe("off-site copies", () => {
  const { m, store } = memStore();
  const sealer = new Sealer(PASS);
  let first = "";

  test("uploads only encrypted objects with opaque names", async () => {
    const b = await createBackup(h.db, data(), backups(), "test");
    first = b.path.split("/").at(-1)!;
    const r = await syncOffsite(store, sealer, backups(), 14);
    expect(r).toMatchObject({ uploaded: 1, photos: 1, latest: first });
    expect([...m.keys()].filter((k) => k.startsWith("backups/"))).toEqual([`backups/${first}.enc`]);
    const photoKeys = [...m.keys()].filter((k) => k.startsWith("photos/"));
    expect(photoKeys).toHaveLength(1);
    expect(photoKeys[0]).not.toContain("p1");
    const all = Buffer.concat([...m.values()].map((v) => Buffer.from(v)));
    expect(all.includes(Buffer.from("берёза"))).toBe(false);
    expect(all.includes(Buffer.from("Тайная"))).toBe(false);
    expect(all.includes(Buffer.from(png.subarray(8, 24)))).toBe(false);
  });

  test("a repeated sync uploads nothing; a new copy reuses the stored photo", async () => {
    expect((await syncOffsite(store, sealer, backups(), 14)).uploaded).toBe(0);
    await Bun.sleep(1100); // backup names have one-second resolution
    await sync(dev.fetch, [
      { mid: mid(), type: "entry", id: "e2", op: "put", data: entryData("Вторая запись") },
    ]);
    await createBackup(h.db, data(), backups(), "test");
    const r = await syncOffsite(store, new Sealer(PASS), backups(), 14);
    expect(r).toMatchObject({ uploaded: 1, photos: 0 });
    expect(await listCopies(store)).toHaveLength(2);
    expect([...m.keys()].filter((k) => k.startsWith("photos/"))).toHaveLength(1);
  });

  test("wrong passphrase or a damaged object cannot be read", async () => {
    const key = `backups/${first}.enc`;
    await expect(new Sealer("another passphrase, long enough").open(m.get(key)!)).rejects.toThrow(
      /cannot decrypt/,
    );
    const bad = Uint8Array.from(m.get(key)!);
    bad[bad.length - 1]! ^= 1;
    await expect(sealer.open(bad)).rejects.toThrow(/cannot decrypt/);
    expect(() => new Sealer("short")).toThrow(/16 characters/);
  });

  test("a copy downloads, decrypts and restores identically into an isolated database", async () => {
    const latest = (await listCopies(store)).at(-1)!;
    const dir = join(h.dir, "fetched");
    const f = await fetchCopy(store, new Sealer(PASS), latest, dir);
    expect(f.files).toBe(1);
    const target = await restoreTarget();
    const restoredData = join(h.dir, "restored-offsite");
    await restoreBackup(dir, target, restoredData);
    const v = await verifyBackup(dir, target, restoredData);
    expect(v.problems).toEqual([]);
    expect(v.counts.entry).toBe(2);
    await target.$sql.end();
  });

  test("retention keeps the newest copies and drops photos nobody refers to", async () => {
    m.set("photos/orphan.enc", await sealer.seal(new Uint8Array([1, 2, 3])));
    const r = await pruneCopies(store, sealer, 1);
    expect(r).toEqual({ kept: 1, removed: 1, photosRemoved: 1 });
    expect(await listCopies(store)).toHaveLength(1);
    expect([...m.keys()].filter((k) => k.startsWith("photos/"))).toHaveLength(1);
  });

  test("retention deletes no photos when a kept copy cannot be read", async () => {
    m.set("photos/orphan.enc", new Uint8Array([9]));
    const wrong = new Sealer("another passphrase, long enough");
    await expect(pruneCopies(store, wrong, 14)).rejects.toThrow(/cannot decrypt/);
    expect(m.has("photos/orphan.enc")).toBe(true);
  });
});
