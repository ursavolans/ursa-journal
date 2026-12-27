// Backups, restore, verification and the owner's take-out archive.
// A backup is a folder: journal.json (every record, deleted ones included), attachments/ with the
// photo files, and manifest.json with counts and checksums. It is written to a temporary folder
// and renamed only when complete, so a half-written backup never looks valid.
import { createHash } from "node:crypto";
import { mkdir, readdir, rename, rm, stat, writeFile, readFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { changesSince, tables, typeOrder, type RecordType, type Wire } from "./records";

export const FORMAT = 1;
const dateKeys = ["createdAt", "updatedAt", "deletedAt", "writtenAt", "resolvedAt"];
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

export const attachmentPath = (dataDir: string, id: string) =>
  join(dataDir, "attachments", id.slice(0, 2), id);

export async function readAll(db: Db) {
  const byType: Record<string, Wire[]> = {};
  for (const type of typeOrder) byType[type] = [];
  let since = 0;
  let head = 0;
  for (;;) {
    const page = await changesSince(db, since, 5000);
    for (const r of page.records) byType[r.type]!.push(r);
    since = page.cursor;
    head = page.head;
    if (!page.more) break;
  }
  return { byType, head };
}

export async function createBackup(db: Db, dataDir: string, backupDir: string, build: string) {
  const { byType, head } = await readAll(db);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const name = `journal-${stamp}`;
  const tmp = join(backupDir, `.${name}.tmp`);
  await mkdir(join(tmp, "attachments"), { recursive: true });
  const json = JSON.stringify({
    format: FORMAT,
    build,
    createdAt: new Date().toISOString(),
    head,
    records: byType,
  });
  await writeFile(join(tmp, "journal.json"), json);
  const files: Record<string, string> = {};
  for (const a of byType.attachment ?? []) {
    if (!a.uploaded) continue;
    const src = attachmentPath(dataDir, a.id);
    const buf = await readFile(src).catch(() => null);
    if (!buf) throw new Error(`attachment file missing: ${a.id}`);
    await writeFile(join(tmp, "attachments", a.id), buf);
    files[a.id] = sha(buf);
  }
  const counts = Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, v.length]));
  await writeFile(
    join(tmp, "manifest.json"),
    JSON.stringify(
      { format: FORMAT, build, head, counts, journalSha256: sha(json), files },
      null,
      2,
    ),
  );
  const final = join(backupDir, name);
  await rename(tmp, final);
  return { path: final, counts, files: Object.keys(files).length, head };
}

export async function pruneBackups(backupDir: string, keep: number) {
  const names = (await readdir(backupDir).catch(() => []))
    .filter((n) => n.startsWith("journal-"))
    .sort();
  for (const n of names.slice(0, Math.max(0, names.length - keep))) {
    await rm(join(backupDir, n), { recursive: true, force: true });
  }
  return names.slice(-keep);
}

export async function latestBackup(backupDir: string) {
  const names = (await readdir(backupDir).catch(() => []))
    .filter((n) => n.startsWith("journal-"))
    .sort();
  const last = names.at(-1);
  if (!last) return null;
  const s = await stat(join(backupDir, last));
  return { name: last, at: s.mtime };
}

async function loadBackup(dir: string) {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
  const json = await readFile(join(dir, "journal.json"), "utf8");
  if (sha(json) !== manifest.journalSha256) throw new Error("journal.json checksum mismatch");
  const data = JSON.parse(json) as {
    format: number;
    head: number;
    records: Record<string, Wire[]>;
  };
  if (data.format !== FORMAT) throw new Error(`unknown backup format ${data.format}`);
  return { manifest, data };
}

function toRow(w: Wire) {
  const { type: _t, ...rest } = w;
  for (const k of dateKeys) if (typeof rest[k] === "string") rest[k] = new Date(rest[k] as string);
  return rest;
}

/** Restores into an empty journal database (migrations must already be applied). */
export async function restoreBackup(dir: string, db: Db, dataDir: string) {
  const { manifest, data } = await loadBackup(dir);
  const [{ n }] = (await db.execute(
    sql`select count(*)::int as n from journal.entries`,
  )) as unknown as [{ n: number }];
  if (n > 0)
    throw new Error("target database is not empty; restore only into an empty, isolated database");
  for (const [id, hash] of Object.entries(manifest.files as Record<string, string>)) {
    const buf = await readFile(join(dir, "attachments", id));
    if (sha(buf) !== hash) throw new Error(`attachment checksum mismatch: ${id}`);
    const target = attachmentPath(dataDir, id);
    await mkdir(join(target, ".."), { recursive: true });
    await copyFile(join(dir, "attachments", id), target);
  }
  await db.transaction(async (tx) => {
    for (const type of typeOrder) {
      const rows = (data.records[type] ?? []).map(toRow);
      const table = tables[type as RecordType] as typeof tables.entry;
      for (let i = 0; i < rows.length; i += 500) {
        await tx.insert(table).values(rows.slice(i, i + 500) as never);
      }
    }
    if (data.head > 0)
      await tx.execute(sql`select setval('journal.change_seq', ${data.head}, true)`);
  });
  return manifest.counts as Record<string, number>;
}

/** Compares a backup with a database and data folder, record by record and file by file. */
export async function verifyBackup(dir: string, db: Db, dataDir: string) {
  const { manifest, data } = await loadBackup(dir);
  const { byType } = await readAll(db);
  const problems: string[] = [];
  for (const type of typeOrder) {
    const want = new Map((data.records[type] ?? []).map((r) => [r.id, JSON.stringify(r)]));
    const got = new Map((byType[type] ?? []).map((r) => [r.id, JSON.stringify(r)]));
    for (const [id, v] of want) {
      if (!got.has(id)) problems.push(`${type} ${id} missing`);
      else if (got.get(id) !== v) problems.push(`${type} ${id} differs`);
    }
  }
  for (const [id, hash] of Object.entries(manifest.files as Record<string, string>)) {
    const buf = await readFile(attachmentPath(dataDir, id)).catch(() => null);
    if (!buf) problems.push(`file ${id} missing`);
    else if (sha(buf) !== hash) problems.push(`file ${id} differs`);
  }
  return { ok: problems.length === 0, problems, counts: manifest.counts as Record<string, number> };
}

/** Minimal POSIX tar for "download everything": journal.json plus photo files. */
export function tar(files: { name: string; data: Uint8Array }[]) {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const f of files) {
    const h = new Uint8Array(512);
    const put = (s: string, off: number, len: number) => h.set(enc.encode(s).slice(0, len), off);
    put(f.name, 0, 100);
    put("0000644\0", 100, 8);
    put("0000000\0", 108, 8);
    put("0000000\0", 116, 8);
    put(f.data.length.toString(8).padStart(11, "0") + "\0", 124, 12);
    put(
      Math.floor(Date.now() / 1000)
        .toString(8)
        .padStart(11, "0") + "\0",
      136,
      12,
    );
    put("        ", 148, 8);
    put("0", 156, 1);
    put("ustar\0", 257, 6);
    put("00", 263, 2);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
    parts.push(h, f.data, new Uint8Array((512 - (f.data.length % 512)) % 512));
  }
  parts.push(new Uint8Array(1024));
  return Buffer.concat(parts);
}
