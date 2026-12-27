// Record types, validation and the mutation engine behind POST /api/sync.
// The server does not know how the diary looks; it only guarantees ids, versions, order,
// idempotent retries, preserved conflicts and no silent loss of comments and links.
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import * as t from "../db/schema";

const idRe = /^[A-Za-z0-9_-]{1,64}$/;
const id = z.string().regex(idRe);
const iso = z.iso.datetime({ offset: true });
const tz = z.string().min(1).max(64);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().max(max);

export const shapes = {
  entry: z.strictObject({
    writtenAt: iso,
    tz,
    localDate: day,
    localTime: z.string().regex(/^\d{2}:\d{2}$/),
    kind: text(40).nullable().default(null),
    title: text(500).nullable().default(null),
    text: text(2_000_000),
    doc: z.unknown().nullable().default(null),
    meta: z.unknown().nullable().default(null),
  }),
  topic: z.strictObject({ name: z.string().trim().min(1).max(200) }),
  entryTopic: z.strictObject({ entryId: id, topicId: id, pos: z.int().min(0) }),
  fragment: z.strictObject({
    entryId: id,
    start: z.int().min(0),
    end: z.int().min(0),
    quote: text(200_000),
    prefix: text(200).default(""),
    suffix: text(200).default(""),
    signs: z
      .array(z.enum(["☆", "✧", "□", "↗", "?"]))
      .max(5)
      .default([]),
    color: text(40).nullable().default(null),
    underline: z.boolean().default(false),
    detached: z.boolean().default(false),
  }),
  comment: z.strictObject({ fragmentId: id, writtenAt: iso, tz, text: text(100_000) }),
  link: z.strictObject({
    fragmentId: id,
    sourceEntryId: id,
    targetEntryId: id,
    continuation: z.boolean().default(false),
  }),
  collection: z.strictObject({ name: z.string().trim().min(1).max(200), sortKey: text(64) }),
  collectionItem: z.strictObject({
    collectionId: id,
    entryId: id,
    fragmentId: id.nullable().default(null),
    sortKey: text(64),
  }),
  attachment: z.strictObject({
    entryId: id.nullable().default(null),
    mime: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/gif"]),
    bytes: z
      .int()
      .min(1)
      .max(25 * 1024 * 1024),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    width: z.int().positive().nullable().default(null),
    height: z.int().positive().nullable().default(null),
  }),
  setting: z.strictObject({ value: z.unknown() }),
} as const;

export type RecordType = keyof typeof shapes | "conflict";

export const tables = {
  entry: t.entries,
  topic: t.topics,
  entryTopic: t.entryTopics,
  fragment: t.fragments,
  comment: t.comments,
  link: t.links,
  collection: t.collections,
  collectionItem: t.collectionItems,
  attachment: t.attachments,
  setting: t.settings,
  conflict: t.conflicts,
} as const;

/** Order in which records must be written so that references exist (snapshot restore, batches). */
export const typeOrder: RecordType[] = [
  "entry",
  "topic",
  "collection",
  "setting",
  "attachment",
  "entryTopic",
  "fragment",
  "comment",
  "link",
  "collectionItem",
  "conflict",
];

/** Join records carry deterministic ids, so a repeated save can never create a copy. */
export function expectedId(type: string, d: Record<string, unknown>): string | null {
  if (type === "entryTopic") return `${d.entryId}~${d.topicId}`;
  if (type === "link") return `${d.fragmentId}~${d.targetEntryId}`;
  if (type === "collectionItem") return `${d.collectionId}~${d.entryId}~${d.fragmentId ?? "-"}`;
  return null;
}

export const topicKey = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");

export type Mutation = {
  mid: string;
  type: RecordType;
  id: string;
  op: "put" | "delete" | "merge" | "resolve";
  base?: number | null;
  data?: unknown;
  confirm?: boolean;
  into?: string;
  device?: string;
};

export type Result = {
  mid: string;
  status: "ok" | "conflict" | "protected" | "exists" | "invalid" | "missing" | "rolled-back";
  record?: Wire;
  server?: Wire | null;
  conflict?: Wire;
  detail?: unknown;
  changed?: Wire[];
};

export type Wire = Record<string, unknown> & { type: RecordType; id: string; seq: number };

const mutationShape = z.strictObject({
  mid: z.string().regex(/^[A-Za-z0-9_.:-]{8,100}$/),
  type: z.enum(Object.keys(tables) as [RecordType, ...RecordType[]]),
  id: z.string().regex(/^[A-Za-z0-9_~-]{1,200}$/),
  op: z.enum(["put", "delete", "merge", "resolve"]),
  base: z.int().min(0).nullable().optional(),
  data: z.unknown().optional(),
  confirm: z.boolean().optional(),
  into: id.optional(),
  device: z.string().max(80).optional(),
});
export const batchShape = z.strictObject({
  mutations: z.array(mutationShape).min(1).max(500),
  atomic: z.boolean().optional(),
});

/** Database row → JSON for the client: dates as ISO strings, plus the record type. */
export function toWire(type: RecordType, row: Record<string, unknown>): Wire {
  const out: Record<string, unknown> = { type };
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Date ? v.toISOString() : v;
  return out as Wire;
}

function fromData(type: keyof typeof shapes, data: Record<string, unknown>) {
  const row: Record<string, unknown> = { ...data };
  if ("writtenAt" in row) row.writtenAt = new Date(row.writtenAt as string);
  if (type === "topic") row.nameKey = topicKey(row.name as string);
  return row;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

class Rollback extends Error {
  constructor(public result: Result) {
    super("rollback");
  }
}

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join(".")}: ${i.message}`);

const nextSeq = async (tx: Tx) =>
  Number((await tx.execute(sql`select nextval('journal.change_seq') as n`))[0]!.n);

async function getRow(tx: Tx, type: RecordType, rid: string) {
  const table = tables[type] as typeof t.entries;
  const [row] = await tx.select().from(table).where(eq(table.id, rid)).for("update");
  return row as Record<string, unknown> | undefined;
}

function sameContent(row: Record<string, unknown>, data: Record<string, unknown>) {
  for (const [k, v] of Object.entries(data)) {
    const a = row[k] instanceof Date ? (row[k] as Date).toISOString() : row[k];
    const b = v instanceof Date ? v.toISOString() : v;
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) return false;
  }
  return !row.deletedAt;
}

/** Applies a batch. Every write takes one advisory lock, so commit order equals `seq` order. */
export async function applyBatch(
  db: Db,
  body: unknown,
  now = () => new Date(),
): Promise<{ results: Result[] } | { error: string; issues?: unknown }> {
  const parsed = batchShape.safeParse(body);
  if (!parsed.success) return { error: "invalid batch", issues: issues(parsed.error) };
  const { mutations, atomic } = parsed.data as { mutations: Mutation[]; atomic?: boolean };

  if (atomic) {
    try {
      const results = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(424242)`);
        const out: Result[] = [];
        for (const m of mutations) {
          const r = await applyOne(tx, m, now());
          if (r.status !== "ok") throw new Rollback(r);
          out.push(r);
        }
        return out;
      });
      return { results };
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
      // Nothing was applied. Report the failing mutation; record a conflict outside the rollback.
      let failed = e.result;
      if (failed.status === "conflict") {
        const m = mutations.find((x) => x.mid === failed.mid)!;
        failed = await db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(424242)`);
          return applyOne(tx, m, now());
        });
      }
      return {
        results: mutations.map((m) =>
          m.mid === failed.mid ? failed : { mid: m.mid, status: "rolled-back" as const },
        ),
      };
    }
  }

  const results: Result[] = [];
  for (const m of mutations) {
    results.push(
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(424242)`);
        return applyOne(tx, m, now());
      }),
    );
  }
  return { results };
}

async function applyOne(tx: Tx, m: Mutation, now: Date): Promise<Result> {
  const [seen] = await tx.select().from(t.mutations).where(eq(t.mutations.id, m.mid));
  if (seen) return seen.result as Result;

  const result = await dispatch(tx, m, now);
  if (result.status !== "invalid") {
    await tx.insert(t.mutations).values({ id: m.mid, result, createdAt: now });
  }
  return result;
}

async function dispatch(tx: Tx, m: Mutation, now: Date): Promise<Result> {
  if (m.op === "put") return put(tx, m, now);
  if (m.op === "delete") return remove(tx, m, now);
  if (m.op === "merge") return merge(tx, m, now);
  return resolve(tx, m, now);
}

async function put(tx: Tx, m: Mutation, now: Date): Promise<Result> {
  if (m.type === "conflict")
    return { mid: m.mid, status: "invalid", detail: "conflicts are read-only" };
  if (m.type === "attachment")
    return {
      mid: m.mid,
      status: "invalid",
      detail: "photos are created by PUT /api/attachments/:id/content",
    };
  if (!idRe.test(m.id) && !expectedId(m.type, {})) {
    return { mid: m.mid, status: "invalid", detail: "bad id" };
  }
  const parsed = shapes[m.type].safeParse(m.data);
  if (!parsed.success) {
    return { mid: m.mid, status: "invalid", detail: issues(parsed.error) };
  }
  const data = parsed.data as Record<string, unknown>;
  const must = expectedId(m.type, data);
  if (must ? m.id !== must : !idRe.test(m.id)) {
    return { mid: m.mid, status: "invalid", detail: `id must be ${must ?? "[A-Za-z0-9_-]{1,64}"}` };
  }
  if (m.type === "fragment" && (data.end as number) < (data.start as number)) {
    return { mid: m.mid, status: "invalid", detail: "end < start" };
  }
  const row = fromData(m.type, data);
  const table = tables[m.type] as typeof t.entries;
  const existing = await getRow(tx, m.type, m.id);

  if (m.type === "topic") {
    const [twin] = await tx
      .select()
      .from(t.topics)
      .where(and(eq(t.topics.nameKey, row.nameKey as string), isNull(t.topics.deletedAt)));
    if (twin && twin.id !== m.id) {
      return { mid: m.mid, status: "exists", server: toWire("topic", twin) };
    }
  }

  const missingRef = await checkRefs(tx, m.type, data);
  if (missingRef) return { mid: m.mid, status: "missing", detail: missingRef };

  if (!existing) {
    if (m.base) return { mid: m.mid, status: "missing", detail: "record does not exist" };
    const seq = await nextSeq(tx);
    const [saved] = await tx
      .insert(table)
      .values({
        ...(row as object),
        id: m.id,
        version: 1,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        seq,
      } as never)
      .returning();
    return { mid: m.mid, status: "ok", record: toWire(m.type, saved!) };
  }

  if (sameContent(existing, row)) {
    return { mid: m.mid, status: "ok", record: toWire(m.type, existing) };
  }
  // A join record (topic on entry, link, collection item) has no content worth a conflict:
  // re-adding after removal or a repeated save simply revives it.
  const joinType = expectedId(m.type, data) !== null;
  if (!joinType && (m.base ?? 0) !== existing.version) {
    return conflict(tx, m, existing, data, now);
  }
  const seq = await nextSeq(tx);
  const [saved] = await tx
    .update(table)
    .set({
      ...(row as object),
      version: (existing.version as number) + 1,
      updatedAt: now,
      deletedAt: null,
      seq,
    } as never)
    .where(eq(table.id, m.id))
    .returning();
  return { mid: m.mid, status: "ok", record: toWire(m.type, saved!) };
}

async function conflict(
  tx: Tx,
  m: Mutation,
  existing: Record<string, unknown>,
  theirs: unknown,
  now: Date,
): Promise<Result> {
  const seq = await nextSeq(tx);
  const [c] = await tx
    .insert(t.conflicts)
    .values({
      id: `c${seq}`,
      version: 1,
      createdAt: now,
      updatedAt: now,
      seq,
      recordType: m.type,
      recordId: m.id,
      baseVersion: m.base ?? null,
      serverVersion: existing.version as number,
      theirs: theirs ?? { deleted: true },
      device: m.device ?? null,
    })
    .returning();
  return {
    mid: m.mid,
    status: "conflict",
    server: toWire(m.type, existing),
    conflict: toWire("conflict", c!),
  };
}

async function checkRefs(tx: Tx, type: RecordType, d: Record<string, unknown>) {
  const refs: [RecordType, unknown][] = [];
  if (type === "entryTopic") refs.push(["entry", d.entryId], ["topic", d.topicId]);
  if (type === "fragment") refs.push(["entry", d.entryId]);
  if (type === "comment") refs.push(["fragment", d.fragmentId]);
  if (type === "link")
    refs.push(["fragment", d.fragmentId], ["entry", d.sourceEntryId], ["entry", d.targetEntryId]);
  if (type === "collectionItem") {
    refs.push(["collection", d.collectionId], ["entry", d.entryId]);
    if (d.fragmentId) refs.push(["fragment", d.fragmentId]);
  }
  if (type === "attachment" && d.entryId) refs.push(["entry", d.entryId]);
  for (const [rt, rid] of refs) {
    const table = tables[rt] as typeof t.entries;
    const [r] = await tx
      .select({ id: table.id })
      .from(table)
      .where(eq(table.id, rid as string));
    if (!r) return `${rt} ${rid} does not exist`;
  }
  if (type === "link") {
    const [f] = await tx
      .select()
      .from(t.fragments)
      .where(eq(t.fragments.id, d.fragmentId as string));
    if (f!.entryId !== d.sourceEntryId) return "sourceEntryId must be the fragment's entry";
  }
  return null;
}

/** What a deletion would take with it. Comments and links are never lost without confirmation. */
async function dependents(tx: Tx, type: RecordType, rid: string) {
  const live = <T extends typeof t.comments>(table: T) => isNull(table.deletedAt);
  const found: { type: RecordType; id: string }[] = [];
  const add = (rt: RecordType, rows: { id: string }[]) =>
    rows.forEach((r) => found.push({ type: rt, id: r.id }));
  const fragmentDeps = async (ids: string[]) => {
    if (!ids.length) return;
    add(
      "comment",
      await tx
        .select({ id: t.comments.id })
        .from(t.comments)
        .where(and(inArray(t.comments.fragmentId, ids), live(t.comments))),
    );
    add(
      "link",
      await tx
        .select({ id: t.links.id })
        .from(t.links)
        .where(and(inArray(t.links.fragmentId, ids), isNull(t.links.deletedAt))),
    );
    add(
      "collectionItem",
      await tx
        .select({ id: t.collectionItems.id })
        .from(t.collectionItems)
        .where(
          and(inArray(t.collectionItems.fragmentId, ids), isNull(t.collectionItems.deletedAt)),
        ),
    );
  };
  if (type === "fragment") await fragmentDeps([rid]);
  if (type === "entry") {
    const frs = await tx
      .select({ id: t.fragments.id })
      .from(t.fragments)
      .where(and(eq(t.fragments.entryId, rid), isNull(t.fragments.deletedAt)));
    add("fragment", frs);
    await fragmentDeps(frs.map((f) => f.id));
    add(
      "link",
      await tx
        .select({ id: t.links.id })
        .from(t.links)
        .where(and(eq(t.links.targetEntryId, rid), isNull(t.links.deletedAt))),
    );
    add(
      "entryTopic",
      await tx
        .select({ id: t.entryTopics.id })
        .from(t.entryTopics)
        .where(and(eq(t.entryTopics.entryId, rid), isNull(t.entryTopics.deletedAt))),
    );
    add(
      "collectionItem",
      await tx
        .select({ id: t.collectionItems.id })
        .from(t.collectionItems)
        .where(and(eq(t.collectionItems.entryId, rid), isNull(t.collectionItems.deletedAt))),
    );
    add(
      "attachment",
      await tx
        .select({ id: t.attachments.id })
        .from(t.attachments)
        .where(and(eq(t.attachments.entryId, rid), isNull(t.attachments.deletedAt))),
    );
  }
  if (type === "collection") {
    add(
      "collectionItem",
      await tx
        .select({ id: t.collectionItems.id })
        .from(t.collectionItems)
        .where(and(eq(t.collectionItems.collectionId, rid), isNull(t.collectionItems.deletedAt))),
    );
  }
  if (type === "topic") {
    add(
      "entryTopic",
      await tx
        .select({ id: t.entryTopics.id })
        .from(t.entryTopics)
        .where(and(eq(t.entryTopics.topicId, rid), isNull(t.entryTopics.deletedAt))),
    );
  }
  return [...new Map(found.map((f) => [`${f.type}:${f.id}`, f])).values()];
}

const precious: RecordType[] = ["comment", "link", "collectionItem", "attachment"];

async function softDelete(tx: Tx, type: RecordType, rid: string, now: Date) {
  const table = tables[type] as typeof t.entries;
  const seq = await nextSeq(tx);
  const [row] = await tx
    .update(table)
    .set({ deletedAt: now, updatedAt: now, version: sql`${table.version} + 1`, seq } as never)
    .where(and(eq(table.id, rid), isNull(table.deletedAt)))
    .returning();
  return row ? toWire(type, row) : null;
}

async function remove(tx: Tx, m: Mutation, now: Date): Promise<Result> {
  if (m.type === "conflict") return { mid: m.mid, status: "invalid", detail: "use resolve" };
  const existing = await getRow(tx, m.type, m.id);
  if (!existing || existing.deletedAt)
    return { mid: m.mid, status: "ok", record: existing ? toWire(m.type, existing) : undefined };
  if (m.base != null && m.base !== existing.version && !expectedId(m.type, existing)) {
    return conflict(tx, m, existing, { deleted: true }, now);
  }
  const deps = await dependents(tx, m.type, m.id);
  const risky = deps.filter((d) => precious.includes(d.type) || d.type === "fragment");
  if (risky.length && !m.confirm) {
    const counts: Record<string, number> = {};
    for (const d of risky) counts[d.type] = (counts[d.type] ?? 0) + 1;
    return { mid: m.mid, status: "protected", detail: counts };
  }
  const changed: Wire[] = [];
  for (const d of deps) {
    const w = await softDelete(tx, d.type, d.id, now);
    if (w) changed.push(w);
  }
  const record = (await softDelete(tx, m.type, m.id, now))!;
  return { mid: m.mid, status: "ok", record, changed };
}

/** Topic merge: moves the topic from every entry to `into`, without duplicates, then retires it. */
async function merge(tx: Tx, m: Mutation, now: Date): Promise<Result> {
  if (m.type !== "topic" || !m.into || m.into === m.id)
    return { mid: m.mid, status: "invalid", detail: "merge needs topic and into" };
  if (!m.confirm) return { mid: m.mid, status: "protected", detail: "merge needs confirm" };
  const from = await getRow(tx, "topic", m.id);
  const into = await getRow(tx, "topic", m.into);
  if (!from || !into || into.deletedAt) return { mid: m.mid, status: "missing" };
  const changed: Wire[] = [];
  const rows = await tx
    .select()
    .from(t.entryTopics)
    .where(and(eq(t.entryTopics.topicId, m.id), isNull(t.entryTopics.deletedAt)));
  for (const r of rows) {
    const newId = `${r.entryId}~${m.into}`;
    const twin = await getRow(tx, "entryTopic", newId);
    if (!twin) {
      const seq = await nextSeq(tx);
      const [s] = await tx
        .insert(t.entryTopics)
        .values({
          id: newId,
          entryId: r.entryId,
          topicId: m.into,
          pos: r.pos,
          version: 1,
          createdAt: now,
          updatedAt: now,
          seq,
        })
        .returning();
      changed.push(toWire("entryTopic", s!));
    } else if (twin.deletedAt) {
      const seq = await nextSeq(tx);
      const [s] = await tx
        .update(t.entryTopics)
        .set({
          deletedAt: null,
          pos: r.pos,
          version: (twin.version as number) + 1,
          updatedAt: now,
          seq,
        })
        .where(eq(t.entryTopics.id, newId))
        .returning();
      changed.push(toWire("entryTopic", s!));
    }
    changed.push((await softDelete(tx, "entryTopic", r.id, now))!);
  }
  const seq = await nextSeq(tx);
  const [s] = await tx
    .update(t.topics)
    .set({
      mergedInto: m.into,
      deletedAt: now,
      updatedAt: now,
      version: (from.version as number) + 1,
      seq,
    })
    .where(eq(t.topics.id, m.id))
    .returning();
  return { mid: m.mid, status: "ok", record: toWire("topic", s!), changed };
}

async function resolve(tx: Tx, m: Mutation, now: Date): Promise<Result> {
  const c = await getRow(tx, "conflict", m.id);
  if (!c) return { mid: m.mid, status: "missing" };
  if (c.resolvedAt) return { mid: m.mid, status: "ok", record: toWire("conflict", c) };
  const seq = await nextSeq(tx);
  const [s] = await tx
    .update(t.conflicts)
    .set({ resolvedAt: now, updatedAt: now, version: (c.version as number) + 1, seq })
    .where(eq(t.conflicts.id, m.id))
    .returning();
  return { mid: m.mid, status: "ok", record: toWire("conflict", s!) };
}

/** Everything changed after `since`, in commit order. `since = 0` gives the whole journal. */
export async function changesSince(db: Db, since: number, limit = 1000) {
  const all: Wire[] = [];
  for (const type of typeOrder) {
    const table = tables[type] as typeof t.entries;
    const rows = await db
      .select()
      .from(table)
      .where(gt(table.seq, since))
      .orderBy(table.seq)
      .limit(limit);
    for (const r of rows) all.push(toWire(type, r));
  }
  all.sort((a, b) => a.seq - b.seq);
  const records = all.slice(0, limit);
  const cursor = records.length ? records.at(-1)!.seq : since;
  const [{ n }] = (await db.execute(
    sql`select coalesce((select last_value from journal.change_seq where is_called), 0) as n`,
  )) as unknown as [{ n: string }];
  return { records, cursor, more: all.length > limit, head: Number(n) };
}

export async function pruneMutations(db: Db, olderThanDays = 60) {
  await db
    .delete(t.mutations)
    .where(lt(t.mutations.createdAt, new Date(Date.now() - olderThanDays * 864e5)));
}
