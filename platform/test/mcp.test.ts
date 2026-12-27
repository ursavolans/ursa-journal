// Read-only MCP endpoint (/mcp), token creation/revocation, and in-app read log.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { makeApp, resetDb, signIn } from "./helpers";

let h: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => {
  await resetDb();
  h = await makeApp();
});
afterAll(async () => h.cleanup());

test("MCP requires a valid bearer token, serves read-only tools, logs reads without diary text, and honours immediate revocation", async () => {
  // 1. Unauthenticated /mcp is refused.
  const denied = await h.app.fetch(
    new Request("http://test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    }),
  );
  expect(denied.status).toBe(401);

  // 2. Seed one entry with a topic and comment as the signed-in owner.
  const owner = await signIn(h.app);
  const sync = await owner.fetch("http://test/api/sync", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://test",
      "x-journal-client": "1",
    },
    body: JSON.stringify({
      atomic: true,
      mutations: [
        {
          mid: "mcp-seed-1",
          op: "put",
          type: "entry",
          id: "e_mcp",
          data: {
            writtenAt: "2026-12-22T10:00:00.000Z",
            tz: "UTC",
            localDate: "2026-12-22",
            localTime: "10:00",
            kind: null,
            title: "Зимнее утро",
            text: "Секретный секрет в снегу. Очень тихо.",
            meta: {},
            doc: {},
          },
        },
        {
          mid: "mcp-seed-2",
          op: "put",
          type: "topic",
          id: "t_winter",
          data: { name: "Зима" },
        },
        {
          mid: "mcp-seed-3",
          op: "put",
          type: "entryTopic",
          id: "e_mcp~t_winter",
          data: { entryId: "e_mcp", topicId: "t_winter", pos: 0 },
        },
      ],
    }),
  });
  expect(sync.status).toBe(200);

  // 3. Owner creates a read-only token.
  const createdRes = await owner.fetch("http://test/api/mcp/tokens", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://test",
      "x-journal-client": "1",
    },
    body: JSON.stringify({ label: "Test Agent" }),
  });
  expect(createdRes.status).toBe(201);
  const created = (await createdRes.json()) as { id: string; label: string; token: string };
  expect(created.token.startsWith("uj_")).toBe(true);

  const callMcp = async (method: string, params?: Record<string, unknown>) => {
    const res = await h.app.fetch(
      new Request("http://test/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
    );
    return { status: res.status, body: (await res.json()) as any };
  };

  // 4. initialize + tools/list
  const init = await callMcp("initialize");
  expect(init.status).toBe(200);
  expect(init.body.result.serverInfo.name).toBe("ursa-journal");

  const listed = await callMcp("tools/list");
  expect(listed.body.result.tools.map((t: any) => t.name)).toEqual([
    "list_entries",
    "search_entries",
    "get_entry",
    "list_topics",
    "list_marginalia",
    "list_collections",
  ]);

  // 5. search_entries + get_entry + list_topics
  const searched = await callMcp("tools/call", {
    name: "search_entries",
    arguments: { query: "секрет" },
  });
  const searchPayload = JSON.parse(searched.body.result.content[0].text);
  expect(searchPayload.entries).toHaveLength(1);
  expect(searchPayload.entries[0].id).toBe("e_mcp");

  const entry = await callMcp("tools/call", { name: "get_entry", arguments: { id: "e_mcp" } });
  const entryPayload = JSON.parse(entry.body.result.content[0].text);
  expect(entryPayload.text).toBe("Секретный секрет в снегу. Очень тихо.");
  expect(entryPayload.topics).toEqual(["Зима"]);

  // 6. Read log records both reads with zero diary text or query leakage.
  const accessRes = await owner.fetch("http://test/api/mcp/tokens");
  const access = (await accessRes.json()) as { tokens: any[]; reads: any[] };
  expect(access.tokens).toHaveLength(1);
  expect(access.tokens[0].lastUsedAt).toBeTruthy();
  expect(access.reads).toHaveLength(2);
  expect(JSON.stringify(access.reads)).not.toContain("секрет");
  expect(access.reads.map((r) => r.tool).sort()).toEqual(["get_entry", "search_entries"]);

  // 7. Revoking immediately blocks the token.
  const rev = await owner.fetch(`http://test/api/mcp/tokens/${created.id}`, {
    method: "DELETE",
    headers: { origin: "http://test", "x-journal-client": "1" },
  });
  expect(rev.status).toBe(200);

  const afterRevoke = await callMcp("tools/list");
  expect(afterRevoke.status).toBe(401);
});
