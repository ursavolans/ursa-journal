// Journal tables. Everything lives in its own PostgreSQL schema `journal` (and, on a server,
// its own database and role), isolated from Ursa App's `ursa` schema and its migrations.
//
// Every synced table shares the same columns: a client-generated stable `id`, an optimistic
// `version`, timestamps, soft deletion (`deleted_at`) and `seq`, the global change number
// used by /api/changes to deliver missed changes after a reconnect.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const journal = pgSchema("journal");

export const changeSeq = journal.sequence("change_seq");

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

const common = {
  id: text().primaryKey(),
  version: integer().notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  deletedAt: ts("deleted_at"),
  seq: bigint({ mode: "number" }).notNull(),
};

/** A diary entry. `text` is the canonical plain text: fragment and topic positions index it. */
export const entries = journal.table(
  "entries",
  {
    ...common,
    writtenAt: ts("written_at").notNull(), // original moment of writing, never rewritten
    tz: text().notNull(), // IANA zone of the device at writing time, e.g. Europe/Helsinki
    localDate: text().notNull(), // YYYY-MM-DD in that zone
    localTime: text().notNull(), // HH:MM in that zone
    kind: text(), // null = plain entry; e.g. "dream"
    title: text(),
    text: text().notNull(),
    doc: jsonb(), // optional rich formatting owned by the UI (e.g. Tiptap JSON)
    meta: jsonb(), // UI-owned extras (reading position etc.)
  },
  (t) => [index("entries_seq").on(t.seq), index("entries_date").on(t.localDate)],
);

export const topics = journal.table(
  "topics",
  {
    ...common,
    name: text().notNull(),
    nameKey: text().notNull(), // trimmed, collapsed spaces, lower-case
    mergedInto: text(),
  },
  (t) => [
    uniqueIndex("topics_name_key")
      .on(t.nameKey)
      .where(sql`deleted_at is null`),
    index("topics_seq").on(t.seq),
  ],
);

/** Topic on an entry. id = `${entryId}~${topicId}`, so a repeated save cannot duplicate it. */
export const entryTopics = journal.table(
  "entry_topics",
  {
    ...common,
    entryId: text()
      .notNull()
      .references(() => entries.id),
    topicId: text()
      .notNull()
      .references(() => topics.id),
    pos: integer().notNull(), // where in the text the topic was added ("remembers its place")
  },
  (t) => [index("entry_topics_seq").on(t.seq), index("entry_topics_entry").on(t.entryId)],
);

/** A marked passage: signs, colour, underline. Anchored by offsets plus a quote with context. */
export const fragments = journal.table(
  "fragments",
  {
    ...common,
    entryId: text()
      .notNull()
      .references(() => entries.id),
    start: integer().notNull(),
    end: integer().notNull(),
    quote: text().notNull(),
    prefix: text().notNull(),
    suffix: text().notNull(),
    signs: text().array().notNull(),
    color: text(),
    underline: boolean().notNull(),
    // true when the passage disappeared from the text but its comments/links were kept
    detached: boolean().notNull(),
  },
  (t) => [index("fragments_seq").on(t.seq), index("fragments_entry").on(t.entryId)],
);

export const comments = journal.table(
  "comments",
  {
    ...common,
    fragmentId: text()
      .notNull()
      .references(() => fragments.id),
    writtenAt: ts("written_at").notNull(),
    tz: text().notNull(),
    text: text().notNull(),
  },
  (t) => [index("comments_seq").on(t.seq), index("comments_fragment").on(t.fragmentId)],
);

/** Fragment → entry. id = `${fragmentId}~${targetEntryId}`: re-saving or cycles never copy entries. */
export const links = journal.table(
  "links",
  {
    ...common,
    fragmentId: text()
      .notNull()
      .references(() => fragments.id),
    sourceEntryId: text()
      .notNull()
      .references(() => entries.id),
    targetEntryId: text()
      .notNull()
      .references(() => entries.id),
    continuation: boolean().notNull(), // created as "continue in a new entry"
  },
  (t) => [index("links_seq").on(t.seq), index("links_target").on(t.targetEntryId)],
);

export const collections = journal.table(
  "collections",
  { ...common, name: text().notNull(), sortKey: text().notNull() },
  (t) => [index("collections_seq").on(t.seq)],
);

/** A reference to an original entry or fragment. id = `${collectionId}~${entryId}~${fragmentId|-}`. */
export const collectionItems = journal.table(
  "collection_items",
  {
    ...common,
    collectionId: text()
      .notNull()
      .references(() => collections.id),
    entryId: text()
      .notNull()
      .references(() => entries.id),
    fragmentId: text().references(() => fragments.id),
    sortKey: text().notNull(),
  },
  (t) => [index("collection_items_seq").on(t.seq)],
);

/** Photo metadata. Bytes are stored as files in DATA_DIR/attachments, never in public folders. */
export const attachments = journal.table(
  "attachments",
  {
    ...common,
    entryId: text().references(() => entries.id),
    mime: text().notNull(),
    bytes: integer().notNull(),
    sha256: text().notNull(),
    width: integer(),
    height: integer(),
    uploaded: boolean().notNull(), // metadata may arrive before the bytes
  },
  (t) => [index("attachments_seq").on(t.seq)],
);

/** Explicitly chosen defaults only (e.g. "Set as default"). Temporary view state never comes here. */
export const settings = journal.table("settings", { ...common, value: jsonb().notNull() }, (t) => [
  index("settings_seq").on(t.seq),
]);

/** Both versions of a conflicting edit are kept until the owner chooses or merges. */
export const conflicts = journal.table(
  "conflicts",
  {
    ...common,
    recordType: text().notNull(),
    recordId: text().notNull(),
    baseVersion: integer(),
    serverVersion: integer().notNull(),
    theirs: jsonb().notNull(), // the version that was not applied
    device: text(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [index("conflicts_seq").on(t.seq)],
);

/** Idempotency: the stored answer to a mutation id, replayed when the client retries. */
export const mutations = journal.table("mutations", {
  id: text().primaryKey(),
  result: jsonb().notNull(),
  createdAt: ts("created_at").notNull(),
});

export const sessions = journal.table("sessions", {
  tokenHash: text().primaryKey(),
  createdAt: ts("created_at").notNull(),
  expiresAt: ts("expires_at").notNull(),
  device: text(),
});

/** Read-only bearer tokens for AI agents (/mcp). Only HMAC-SHA256 hashes are stored. */
export const mcpTokens = journal.table("mcp_tokens", {
  id: text().primaryKey(),
  label: text().notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: ts("created_at").notNull(),
  lastUsedAt: ts("last_used_at"),
  revokedAt: ts("revoked_at"),
});

/** In-app read log for /mcp. Stores non-content metadata only — never diary text or queries. */
export const mcpReads = journal.table(
  "mcp_reads",
  {
    id: text().primaryKey(),
    tokenId: text("token_id")
      .notNull()
      .references(() => mcpTokens.id, { onDelete: "cascade" }),
    tool: text().notNull(),
    summary: text().notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("mcp_reads_created").on(t.createdAt)],
);
