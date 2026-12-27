// The one data-access layer. Everything that reads or changes a diary goes through here and
// says which diary it works on: the HTTP layer today, screens and agents later.
import { createHash } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { attachmentPath, createBackup, latestBackup, pruneBackups, readAll, tar } from "./backup";
import { applyBatch, changesSince, toWire, type Wire } from "./records";

export type DiaryConfig = { db: Db; dataDir: string; backupDir: string; build: string };

export type NewAttachment = {
  id: string;
  mime: string;
  entryId: string | null;
  width: number | null;
  height: number | null;
  bytes: Uint8Array;
};
export type SavedAttachment =
  | { status: "ok"; record: Wire; created: boolean }
  | { status: "different-bytes" }
  | { status: "no-entry" };

const EXTENSION: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/gif": ".gif",
};
export const ATTACHMENT_MIME = Object.keys(EXTENSION);

export type Diary = ReturnType<typeof createDiary>;

export function createDiary({ db, dataDir, backupDir, build }: DiaryConfig) {
  const attachment = async (id: string) =>
    (await db.select().from(t.attachments).where(eq(t.attachments.id, id)))[0];

  return {
    build,

    changes: (since: number, limit = 1000) => changesSince(db, since, limit),
    head: async () => (await changesSince(db, Number.MAX_SAFE_INTEGER, 1)).head,
    sync: (body: unknown) => applyBatch(db, body),

    /** Bytes first, then the record; the server computes size and checksum. */
    async saveAttachment(a: NewAttachment): Promise<SavedAttachment> {
      const { id, mime, entryId, width, height, bytes } = a;
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const existing = await attachment(id);
      if (existing) {
        // A retried upload of the same bytes is answered with the same record.
        if (existing.sha256 !== sha256) return { status: "different-bytes" };
        return { status: "ok", record: toWire("attachment", existing), created: false };
      }
      if (entryId) {
        const [e] = await db
          .select({ id: t.entries.id })
          .from(t.entries)
          .where(eq(t.entries.id, entryId));
        if (!e) return { status: "no-entry" };
      }
      const path = attachmentPath(dataDir, id);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.part`, bytes);
      await rename(`${path}.part`, path);
      const now = new Date();
      const row = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(424242)`);
        const [{ n }] = (await tx.execute(
          sql`select nextval('journal.change_seq') as n`,
        )) as unknown as [{ n: string }];
        const [r] = await tx
          .insert(t.attachments)
          .values({
            id,
            version: 1,
            createdAt: now,
            updatedAt: now,
            seq: Number(n),
            entryId,
            mime,
            bytes: bytes.length,
            sha256,
            width,
            height,
            uploaded: true,
          })
          .onConflictDoNothing()
          .returning();
        return r;
      });
      const saved = row ?? (await attachment(id));
      return { status: "ok", record: toWire("attachment", saved!), created: true };
    },

    /** A stored photo, or null when it does not exist or was deleted. */
    async readAttachment(id: string) {
      const meta = await attachment(id);
      if (!meta || !meta.uploaded || meta.deletedAt) return null;
      return { mime: meta.mime, sha256: meta.sha256, file: Bun.file(attachmentPath(dataDir, id)) };
    },

    /** "Download everything": a tar with journal.json and the photo files. */
    async exportArchive() {
      const { byType, head } = await readAll(db);
      const journal = {
        format: 1,
        build,
        exportedAt: new Date().toISOString(),
        head,
        records: byType,
      };
      const files = [
        {
          name: "journal.json",
          data: new Uint8Array(new TextEncoder().encode(JSON.stringify(journal, null, 1))),
        },
      ];
      for (const a of byType.attachment ?? []) {
        if (!a.uploaded) continue;
        files.push({
          name: `attachments/${a.id}${EXTENSION[a.mime as string] ?? ""}`,
          data: new Uint8Array(await Bun.file(attachmentPath(dataDir, a.id)).arrayBuffer()),
        });
      }
      return tar(files);
    },

    async backup(keep: number) {
      const b = await createBackup(db, dataDir, backupDir, build);
      await pruneBackups(backupDir, keep);
      return { name: b.path.split("/").at(-1)!, counts: b.counts, files: b.files };
    },
    latestBackup: () => latestBackup(backupDir),
  };
}
