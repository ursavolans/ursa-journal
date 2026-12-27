// Read-only MCP endpoint (/mcp) over Streamable HTTP (JSON-RPC 2.0) with bearer tokens and an
// in-app read log. Tokens are stored only as HMAC-SHA256 hashes (keyed by JOURNAL_PASSWORD),
// checked for revocation on every request, and every tool read is recorded in mcp_reads without
// logging diary text or search queries.
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { configuredPassword, hashToken } from "./auth";
import type { Diary } from "./diary";

const PROTOCOL_VERSION = "2025-03-26";
const MAX_READ_LOG = 50;

export async function createMcpToken(db: Db, rawLabel: string, now = new Date()) {
  const password = configuredPassword();
  if (!password) throw new Error("password not configured");
  const label = rawLabel.trim().replace(/\s+/g, " ").slice(0, 100) || "Agent";
  const id = randomBytes(12).toString("base64url");
  const token = "uj_" + randomBytes(32).toString("base64url");
  await db.insert(t.mcpTokens).values({
    id,
    label,
    tokenHash: hashToken(token, password),
    createdAt: now,
  });
  return { id, label, token, createdAt: now.toISOString() };
}

export async function listMcpAccess(db: Db) {
  const tokens = await db
    .select({
      id: t.mcpTokens.id,
      label: t.mcpTokens.label,
      createdAt: t.mcpTokens.createdAt,
      lastUsedAt: t.mcpTokens.lastUsedAt,
      revokedAt: t.mcpTokens.revokedAt,
    })
    .from(t.mcpTokens)
    .orderBy(desc(t.mcpTokens.createdAt));

  const labelById = new Map(tokens.map((x) => [x.id, x.label]));
  const reads = await db
    .select({
      id: t.mcpReads.id,
      tokenId: t.mcpReads.tokenId,
      tool: t.mcpReads.tool,
      summary: t.mcpReads.summary,
      createdAt: t.mcpReads.createdAt,
    })
    .from(t.mcpReads)
    .orderBy(desc(t.mcpReads.createdAt))
    .limit(MAX_READ_LOG);

  return {
    tokens: tokens.map((x) => ({
      id: x.id,
      label: x.label,
      createdAt: x.createdAt.toISOString(),
      lastUsedAt: x.lastUsedAt?.toISOString() ?? null,
      revokedAt: x.revokedAt?.toISOString() ?? null,
    })),
    reads: reads.map((r) => ({
      id: r.id,
      tokenId: r.tokenId,
      tokenLabel: labelById.get(r.tokenId) ?? "Agent",
      tool: r.tool,
      summary: r.summary,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function revokeMcpToken(db: Db, id: string, now = new Date()) {
  const rows = await db
    .update(t.mcpTokens)
    .set({ revokedAt: now })
    .where(and(eq(t.mcpTokens.id, id), isNull(t.mcpTokens.revokedAt)))
    .returning({ id: t.mcpTokens.id });
  return rows.length > 0;
}

export async function verifyMcpToken(db: Db, authHeader: string | null) {
  const password = configuredPassword();
  if (!password || !authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(\S+)$/i);
  const raw = match?.[1];
  if (!raw || raw.length > 200) return null;
  const rows = await db
    .select({ id: t.mcpTokens.id, label: t.mcpTokens.label })
    .from(t.mcpTokens)
    .where(and(eq(t.mcpTokens.tokenHash, hashToken(raw, password)), isNull(t.mcpTokens.revokedAt)))
    .limit(1);
  const found = rows[0];
  if (!found) return null;
  await db.update(t.mcpTokens).set({ lastUsedAt: new Date() }).where(eq(t.mcpTokens.id, found.id));
  return found;
}

const TOOLS = [
  {
    name: "list_entries",
    description:
      "List recent diary entries (read-only). Optional date range (YYYY-MM-DD), topic name, dream filter, and limit.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Start date inclusive (YYYY-MM-DD)" },
        to: { type: "string", description: "End date inclusive (YYYY-MM-DD)" },
        topic: { type: "string", description: "Filter by topic name (case-insensitive)" },
        dream: { type: "boolean", description: "If true, only dreams; if false, exclude dreams" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_entries",
    description:
      "Search diary entries by keyword across entry text, titles, topics, and comments (read-only).",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", description: "Search text (case-insensitive)" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_entry",
    description:
      "Read a single diary entry by id, including full text, topics, marked passages, comments, and links (read-only).",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Entry ID" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_topics",
    description: "List all diary topics with their entry counts (read-only).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_marginalia",
    description:
      "List marked passages and their comments across the diary (read-only). Optional mark filter (☆, ✧, □, ↗, ?, comment, link, under, gold, blue) and year (YYYY).",
    inputSchema: {
      type: "object",
      properties: {
        mark: { type: "string", description: "Optional mark/sign/color filter" },
        year: { type: "string", description: "Optional 4-digit year (YYYY)" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_collections",
    description: "List all manual collections and their referenced entries/passages (read-only).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

async function loadSnapshot(db: Db) {
  const [entries, topics, entryTopics, fragments, comments, links, collections, collectionItems] =
    await Promise.all([
      db
        .select()
        .from(t.entries)
        .where(isNull(t.entries.deletedAt))
        .orderBy(desc(t.entries.writtenAt)),
      db.select().from(t.topics).where(isNull(t.topics.deletedAt)),
      db.select().from(t.entryTopics).where(isNull(t.entryTopics.deletedAt)),
      db.select().from(t.fragments).where(isNull(t.fragments.deletedAt)),
      db.select().from(t.comments).where(isNull(t.comments.deletedAt)),
      db.select().from(t.links).where(isNull(t.links.deletedAt)),
      db.select().from(t.collections).where(isNull(t.collections.deletedAt)),
      db.select().from(t.collectionItems).where(isNull(t.collectionItems.deletedAt)),
    ]);

  const topicName = new Map(topics.map((x) => [x.id, x.name]));
  const topicsByEntry = new Map<string, string[]>();
  for (const et of entryTopics) {
    const name = topicName.get(et.topicId);
    if (!name) continue;
    const list = topicsByEntry.get(et.entryId) ?? [];
    list.push(name);
    topicsByEntry.set(et.entryId, list);
  }
  const commentsByFrag = new Map<string, typeof comments>();
  for (const c of comments.sort((a, b) => a.writtenAt.getTime() - b.writtenAt.getTime())) {
    const list = commentsByFrag.get(c.fragmentId) ?? [];
    list.push(c);
    commentsByFrag.set(c.fragmentId, list);
  }
  const linksByFrag = new Map<string, typeof links>();
  const backlinksByEntry = new Map<string, { sourceEntryId: string; fragmentId: string }[]>();
  for (const l of links) {
    const list = linksByFrag.get(l.fragmentId) ?? [];
    list.push(l);
    linksByFrag.set(l.fragmentId, list);
    const back = backlinksByEntry.get(l.targetEntryId) ?? [];
    back.push({ sourceEntryId: l.sourceEntryId, fragmentId: l.fragmentId });
    backlinksByEntry.set(l.targetEntryId, back);
  }
  const fragsByEntry = new Map<string, typeof fragments>();
  for (const f of fragments.sort((a, b) => a.start - b.start)) {
    if (f.detached) continue;
    const list = fragsByEntry.get(f.entryId) ?? [];
    list.push(f);
    fragsByEntry.set(f.entryId, list);
  }

  return {
    entries,
    topics,
    topicsByEntry,
    fragsByEntry,
    commentsByFrag,
    linksByFrag,
    backlinksByEntry,
    collections,
    collectionItems,
  };
}

async function runTool(
  db: Db,
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: unknown; summary: string } | { error: string }> {
  const clamp = (v: unknown, def: number, max: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : def;
    return Math.max(1, Math.min(max, n));
  };
  const snap = await loadSnapshot(db);

  if (name === "list_entries") {
    const from = typeof args.from === "string" ? args.from : "";
    const to = typeof args.to === "string" ? args.to : "";
    const topic = typeof args.topic === "string" ? norm(args.topic) : "";
    const dream = typeof args.dream === "boolean" ? args.dream : undefined;
    const limit = clamp(args.limit, 20, 50);
    const matched = snap.entries
      .filter((e) => {
        if (from && e.localDate < from) return false;
        if (to && e.localDate > to) return false;
        if (dream !== undefined && (e.kind === "dream") !== dream) return false;
        if (topic && !(snap.topicsByEntry.get(e.id) ?? []).some((n) => norm(n) === topic))
          return false;
        return true;
      })
      .slice(0, limit)
      .map((e) => ({
        id: e.id,
        date: e.localDate,
        time: e.localTime,
        title: e.title,
        dream: e.kind === "dream",
        topics: snap.topicsByEntry.get(e.id) ?? [],
        preview: e.text.slice(0, 240) + (e.text.length > 240 ? "…" : ""),
        marksCount: (snap.fragsByEntry.get(e.id) ?? []).length,
      }));
    return { data: { entries: matched }, summary: `${matched.length} entries` };
  }

  if (name === "search_entries") {
    const query = typeof args.query === "string" ? norm(args.query) : "";
    if (!query) return { error: "query is required" };
    const limit = clamp(args.limit, 20, 50);
    const matched = snap.entries
      .filter((e) => {
        const topics = snap.topicsByEntry.get(e.id) ?? [];
        const comments = (snap.fragsByEntry.get(e.id) ?? []).flatMap((f) =>
          (snap.commentsByFrag.get(f.id) ?? []).map((c) => c.text),
        );
        return norm([e.text, e.title ?? "", ...topics, ...comments].join(" ")).includes(query);
      })
      .slice(0, limit)
      .map((e) => ({
        id: e.id,
        date: e.localDate,
        time: e.localTime,
        title: e.title,
        dream: e.kind === "dream",
        topics: snap.topicsByEntry.get(e.id) ?? [],
        preview: e.text.slice(0, 240) + (e.text.length > 240 ? "…" : ""),
      }));
    return { data: { entries: matched }, summary: `${matched.length} entries` };
  }

  if (name === "get_entry") {
    const id = typeof args.id === "string" ? args.id : "";
    const e = snap.entries.find((x) => x.id === id);
    if (!e) return { error: "entry not found" };
    const marks = (snap.fragsByEntry.get(e.id) ?? []).map((f) => ({
      id: f.id,
      quote: f.quote,
      signs: f.signs,
      color: f.color,
      underline: f.underline,
      comments: (snap.commentsByFrag.get(f.id) ?? []).map((c) => ({
        date: c.writtenAt.toISOString().slice(0, 10),
        text: c.text,
      })),
      links: (snap.linksByFrag.get(f.id) ?? []).map((l) => ({
        targetEntryId: l.targetEntryId,
        continuation: l.continuation,
      })),
    }));
    return {
      data: {
        id: e.id,
        date: e.localDate,
        time: e.localTime,
        title: e.title,
        dream: e.kind === "dream",
        topics: snap.topicsByEntry.get(e.id) ?? [],
        text: e.text,
        marks,
        backlinks: snap.backlinksByEntry.get(e.id) ?? [],
      },
      summary: `entry ${e.localDate}`,
    };
  }

  if (name === "list_topics") {
    const counts = new Map<string, number>();
    for (const list of snap.topicsByEntry.values())
      for (const n of list) counts.set(n, (counts.get(n) ?? 0) + 1);
    const items = [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "ru"))
      .map(([topic, count]) => ({ name: topic, count }));
    return { data: { topics: items }, summary: `${items.length} topics` };
  }

  if (name === "list_marginalia") {
    const mark = typeof args.mark === "string" ? args.mark : "";
    const year = typeof args.year === "string" ? args.year : "";
    const limit = clamp(args.limit, 30, 100);
    const out: unknown[] = [];
    for (const e of snap.entries) {
      if (year && !e.localDate.startsWith(year)) continue;
      for (const f of snap.fragsByEntry.get(e.id) ?? []) {
        const cList = snap.commentsByFrag.get(f.id) ?? [];
        const lList = snap.linksByFrag.get(f.id) ?? [];
        const icons = [
          ...(f.signs ?? []),
          cList.length ? "comment" : null,
          lList.length ? "link" : null,
        ].filter(Boolean);
        if (mark && !icons.includes(mark) && !(mark === "under" && f.underline) && f.color !== mark)
          continue;
        if (!icons.length && !f.color && !f.underline) continue;
        out.push({
          entryId: e.id,
          date: e.localDate,
          quote: f.quote,
          signs: f.signs,
          color: f.color,
          underline: f.underline,
          comments: cList.map((c) => ({
            date: c.writtenAt.toISOString().slice(0, 10),
            text: c.text,
          })),
          linksCount: lList.length,
        });
        if (out.length >= limit) break;
      }
      if (out.length >= limit) break;
    }
    return { data: { passages: out }, summary: `${out.length} passages` };
  }

  if (name === "list_collections") {
    const byCol = new Map<string, { entryId: string; fragmentId: string | null }[]>();
    for (const ci of snap.collectionItems.sort((a, b) => a.sortKey.localeCompare(b.sortKey))) {
      const list = byCol.get(ci.collectionId) ?? [];
      list.push({ entryId: ci.entryId, fragmentId: ci.fragmentId });
      byCol.set(ci.collectionId, list);
    }
    const items = snap.collections
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .map((c) => ({ id: c.id, name: c.name, items: byCol.get(c.id) ?? [] }));
    return { data: { collections: items }, summary: `${items.length} collections` };
  }

  return { error: `unknown tool: ${name}` };
}

export async function handleMcp(
  req: Request,
  db: Db,
  diary: Diary,
  reply: (body: unknown, status?: number, extra?: Record<string, string>) => Response,
): Promise<Response> {
  if (req.method !== "POST") return reply({ error: "method not allowed" }, 405, { Allow: "POST" });

  const token = await verifyMcpToken(db, req.headers.get("authorization"));
  if (!token)
    return reply({ error: "unauthorized" }, 401, { "WWW-Authenticate": 'Bearer realm="mcp"' });

  const rpc = (await req.json().catch(() => null)) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  } | null;

  if (!rpc || rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string")
    return reply(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } },
      400,
    );

  const id = rpc.id ?? null;
  if (rpc.method === "notifications/initialized" || rpc.id === undefined)
    return new Response(null, { status: 202 });

  if (rpc.method === "initialize") {
    return reply({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "ursa-journal", version: diary.build },
      },
    });
  }

  if (rpc.method === "ping") return reply({ jsonrpc: "2.0", id, result: {} });

  if (rpc.method === "tools/list") return reply({ jsonrpc: "2.0", id, result: { tools: TOOLS } });

  if (rpc.method === "tools/call") {
    const toolName = typeof rpc.params?.name === "string" ? rpc.params.name : "";
    const toolArgs =
      rpc.params?.arguments && typeof rpc.params.arguments === "object"
        ? (rpc.params.arguments as Record<string, unknown>)
        : {};
    const out = await runTool(db, toolName, toolArgs);
    if ("error" in out) {
      return reply({
        jsonrpc: "2.0",
        id,
        result: { isError: true, content: [{ type: "text", text: out.error }] },
      });
    }
    await db.insert(t.mcpReads).values({
      id: randomBytes(12).toString("base64url"),
      tokenId: token.id,
      tool: toolName,
      summary: out.summary,
      createdAt: new Date(),
    });
    return reply({
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: JSON.stringify(out.data, null, 2) }] },
    });
  }

  return reply({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${rpc.method}` },
  });
}
