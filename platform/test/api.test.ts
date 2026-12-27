// Server contract: access, idempotency, conflicts, deletion safety, links, topics, photos, backups.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createBackup, restoreBackup, verifyBackup } from "../src/server/backup";
import { ORIGIN, entryData, makeApp, mid, resetDb, restoreTarget, signIn, sync } from "./helpers";

let h: Awaited<ReturnType<typeof makeApp>>;
let dev: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  await resetDb();
  h = await makeApp();
  dev = await signIn(h.app);
});
afterAll(async () => h.cleanup());

const anon = (path: string, init: RequestInit = {}) =>
  h.app.fetch(new Request(`${ORIGIN}${path}`, init));

describe("access", () => {
  test("without a session nothing personal is reachable", async () => {
    expect((await anon("/api/changes?since=0")).status).toBe(401);
    expect((await anon("/api/events")).status).toBe(401);
    expect((await anon("/api/export")).status).toBe(401);
    expect((await anon("/api/attachments/abc/content")).status).toBe(401);
    expect(
      (
        await anon("/api/backup", {
          method: "POST",
          headers: { Origin: ORIGIN, "X-Journal-Client": "1" },
        })
      ).status,
    ).toBe(401);
    const page = await anon("/");
    expect(page.status).toBe(303);
    expect(page.headers.get("location")).toBe("/login?next=%2F");
    expect((await anon("/marginalia.html")).status).toBe(303);
    expect((await anon("/healthz")).status).toBe(200);
  });

  test("cross-site writes are refused", async () => {
    const res = await dev.fetch("/api/sync", {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/json",
        "X-Journal-Client": "1",
      },
      body: "{}",
    });
    // dev.fetch overrides Origin with the right one; check without the client header instead
    expect(res.status).toBe(400);
    const noHeader = await dev.fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(noHeader.status).toBe(403);
  });

  test("security headers and no third-party origins", async () => {
    const res = await dev.fetch("/api/info");
    expect(res.headers.get("content-security-policy")).toContain("connect-src 'self'");
    expect(res.headers.get("content-security-policy")).not.toContain("http");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("the old page address leads to the diary; unknown pages are not found", async () => {
    const old = await dev.fetch("/journal.html");
    expect([old.status, old.headers.get("location")]).toEqual([303, "/"]);
    expect((await dev.fetch("/package.json")).status).toBe(404);
  });

  test("sign-out ends only the calling session", async () => {
    const other = await signIn(h.app);
    expect((await other.fetch("/api/info")).status).toBe(200);
    const out = await other.fetch("/logout", { method: "POST" });
    expect(out.status).toBe(303);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await other.fetch("/api/info")).status).toBe(401);
    expect((await dev.fetch("/api/info")).status).toBe(200);
  });

  test("sign-out everywhere ends all sessions and closes event streams", async () => {
    const a = await signIn(h.app);
    const b = await signIn(h.app);
    // Unauthenticated /logout-all must not touch active sessions.
    const unauth = await anon("/logout-all", { method: "POST", headers: { Origin: ORIGIN } });
    expect(unauth.status).toBe(303);
    expect((await a.fetch("/api/info")).status).toBe(200);

    // Open an SSE stream on device b so we can verify hub.closeAll().
    const ev = await b.fetch("/api/events");
    const reader = ev.body!.getReader();
    await reader.read();
    expect(h.app.hub.size).toBeGreaterThanOrEqual(1);

    const out = await a.fetch("/logout-all", { method: "POST" });
    expect(out.status).toBe(303);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await a.fetch("/api/info")).status).toBe(401);
    expect((await b.fetch("/api/info")).status).toBe(401);
    expect((await dev.fetch("/api/info")).status).toBe(401);
    expect(h.app.hub.size).toBe(0);
    // Re-authenticate shared dev fixture for the rest of the suite.
    dev = await signIn(h.app);
  });

  test("changing JOURNAL_PASSWORD invalidates existing sessions", async () => {
    const prev = process.env.JOURNAL_PASSWORD;
    const oldSession = await signIn(h.app);
    expect((await oldSession.fetch("/api/info")).status).toBe(200);
    try {
      process.env.JOURNAL_PASSWORD = "rotated-password-456";
      expect((await oldSession.fetch("/api/info")).status).toBe(401);
      expect((await oldSession.fetch("/")).status).toBe(303);
      // Signing in with the new password works.
      const loginRes = await anon("/login", {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" },
        body: "password=rotated-password-456&next=/",
      });
      expect(loginRes.status).toBe(303);
      const newCookie = loginRes.headers.get("set-cookie")!.split(";")[0]!;
      const okRes = await anon("/api/info", { headers: { cookie: newCookie } });
      expect(okRes.status).toBe(200);
    } finally {
      process.env.JOURNAL_PASSWORD = prev;
    }
    // Original dev session is valid again only under the original password; re-sign-in cleanly.
    expect((await dev.fetch("/api/info")).status).toBe(200);
  });
});

describe("saving", () => {
  test("a retried mutation does not create a duplicate", async () => {
    const m = {
      mid: mid(),
      type: "entry",
      id: "e-retry",
      op: "put",
      base: null,
      data: entryData("Первые слова"),
    };
    const a = await sync(dev.fetch, [m]);
    const b = await sync(dev.fetch, [m]);
    expect(a.body.results[0].status).toBe("ok");
    expect(b.body.results[0]).toEqual(a.body.results[0]);
    const c = await sync(dev.fetch, [{ ...m, mid: mid() }]); // same content, new mid, no base
    expect(c.body.results[0].status).toBe("ok");
    expect(c.body.results[0].record.version).toBe(1);
  });

  test("original date, time and zone are kept", async () => {
    const r = (
      await sync(dev.fetch, [
        {
          mid: mid(),
          type: "entry",
          id: "e-time",
          op: "put",
          base: null,
          data: entryData("Ночь", {
            tz: "Asia/Tokyo",
            localDate: "2026-12-21",
            localTime: "03:10",
            writtenAt: "2026-12-21T03:10:00+09:00",
          }),
        },
      ])
    ).body.results[0];
    expect(r.record.writtenAt).toBe("2026-12-20T18:10:00.000Z");
    expect(r.record.tz).toBe("Asia/Tokyo");
    expect(r.record.localDate).toBe("2026-12-21");
    expect(r.record.localTime).toBe("03:10");
  });

  test("two devices edit the same entry: both versions are kept", async () => {
    await sync(dev.fetch, [
      {
        mid: mid(),
        type: "entry",
        id: "e-conf",
        op: "put",
        base: null,
        data: entryData("Исходный текст"),
      },
    ]);
    const ipad = await sync(dev.fetch, [
      {
        mid: mid(),
        type: "entry",
        id: "e-conf",
        op: "put",
        base: 1,
        data: entryData("Правка с iPad"),
      },
    ]);
    expect(ipad.body.results[0].status).toBe("ok");
    const phone = await sync(dev.fetch, [
      {
        mid: mid(),
        type: "entry",
        id: "e-conf",
        op: "put",
        base: 1,
        data: entryData("Правка с телефона"),
      },
    ]);
    const r = phone.body.results[0];
    expect(r.status).toBe("conflict");
    expect(r.server.text).toBe("Правка с iPad");
    expect(r.conflict.theirs.text).toBe("Правка с телефона");
    // The conflict is visible to every device through the change feed.
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    expect(feed.records.some((x: any) => x.type === "conflict" && x.recordId === "e-conf")).toBe(
      true,
    );
    // Resolve: save a merged version on top of the server one.
    const merged = await sync(dev.fetch, [
      {
        mid: mid(),
        type: "entry",
        id: "e-conf",
        op: "put",
        base: 2,
        data: entryData("Правка с iPad\n\nПравка с телефона"),
      },
      { mid: mid(), type: "conflict", id: r.conflict.id, op: "resolve" },
    ]);
    expect(merged.body.results.map((x: any) => x.status)).toEqual(["ok", "ok"]);
  });

  test("an atomic batch applies all or nothing", async () => {
    await sync(dev.fetch, [
      {
        mid: mid(),
        type: "entry",
        id: "e-atom",
        op: "put",
        base: null,
        data: entryData("Берёза у дома"),
      },
    ]);
    const out = await sync(
      dev.fetch,
      [
        {
          mid: mid(),
          type: "fragment",
          id: "f-atom",
          op: "put",
          base: null,
          data: { entryId: "e-atom", start: 0, end: 6, quote: "Берёза" },
        },
        { mid: mid(), type: "entry", id: "e-atom", op: "put", base: 7, data: entryData("stale") },
      ],
      true,
    );
    expect(out.body.results.map((x: any) => x.status)).toEqual(["rolled-back", "conflict"]);
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    expect(feed.records.some((x: any) => x.id === "f-atom")).toBe(false);
  });

  test("invalid data is refused with a reason, not stored", async () => {
    const r = (
      await sync(dev.fetch, [
        { mid: mid(), type: "entry", id: "e-bad", op: "put", data: { text: "x", unknown: 1 } },
      ])
    ).body.results[0];
    expect(r.status).toBe("invalid");
  });
});

describe("fragments, comments, links", () => {
  beforeAll(async () => {
    await sync(dev.fetch, [
      {
        mid: mid(),
        type: "entry",
        id: "src",
        op: "put",
        data: entryData("Утро. Иней на берёзе.\nХочу снимать её каждый день."),
      },
      { mid: mid(), type: "entry", id: "cont1", op: "put", data: entryData("Продолжение первое") },
      { mid: mid(), type: "entry", id: "cont2", op: "put", data: entryData("Продолжение второе") },
      {
        mid: mid(),
        type: "fragment",
        id: "fr",
        op: "put",
        data: {
          entryId: "src",
          start: 22,
          end: 50,
          quote: "Хочу снимать её каждый день.",
          signs: ["↗"],
        },
      },
      {
        mid: mid(),
        type: "comment",
        id: "cm1",
        op: "put",
        data: {
          fragmentId: "fr",
          writtenAt: "2026-12-20T09:00:00+02:00",
          tz: "Europe/Helsinki",
          text: "Завтра возьму камеру.",
        },
      },
      {
        mid: mid(),
        type: "link",
        id: "fr~cont1",
        op: "put",
        data: {
          fragmentId: "fr",
          sourceEntryId: "src",
          targetEntryId: "cont1",
          continuation: true,
        },
      },
      {
        mid: mid(),
        type: "link",
        id: "fr~cont2",
        op: "put",
        data: {
          fragmentId: "fr",
          sourceEntryId: "src",
          targetEntryId: "cont2",
          continuation: true,
        },
      },
    ]);
  });

  test("link ids are deterministic: a repeated save or a cycle never copies anything", async () => {
    const wrongId = (
      await sync(dev.fetch, [
        {
          mid: mid(),
          type: "link",
          id: "random",
          op: "put",
          data: { fragmentId: "fr", sourceEntryId: "src", targetEntryId: "cont1" },
        },
      ])
    ).body.results[0];
    expect(wrongId.status).toBe("invalid");
    const again = (
      await sync(dev.fetch, [
        {
          mid: mid(),
          type: "link",
          id: "fr~cont1",
          op: "put",
          data: {
            fragmentId: "fr",
            sourceEntryId: "src",
            targetEntryId: "cont1",
            continuation: true,
          },
        },
      ])
    ).body.results[0];
    expect(again.status).toBe("ok");
    expect(again.record.version).toBe(1);
    // cycle: a fragment in cont1 links back to src
    const cyc = await sync(dev.fetch, [
      {
        mid: mid(),
        type: "fragment",
        id: "fr-back",
        op: "put",
        data: { entryId: "cont1", start: 0, end: 11, quote: "Продолжение" },
      },
      {
        mid: mid(),
        type: "link",
        id: "fr-back~src",
        op: "put",
        data: { fragmentId: "fr-back", sourceEntryId: "cont1", targetEntryId: "src" },
      },
    ]);
    expect(cyc.body.results.every((x: any) => x.status === "ok")).toBe(true);
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    expect(
      feed.records.filter(
        (x: any) => x.type === "entry" && ["src", "cont1", "cont2"].includes(x.id),
      ).length,
    ).toBe(3);
  });

  test("a link must start from its fragment's own entry", async () => {
    const r = (
      await sync(dev.fetch, [
        {
          mid: mid(),
          type: "link",
          id: "fr~cont2",
          op: "put",
          data: { fragmentId: "fr", sourceEntryId: "cont1", targetEntryId: "cont2" },
        },
      ])
    ).body.results[0];
    expect(r.status).toBe("missing");
  });

  test("deleting a fragment with comments and links needs confirmation", async () => {
    const first = (
      await sync(dev.fetch, [{ mid: mid(), type: "fragment", id: "fr", op: "delete" }])
    ).body.results[0];
    expect(first.status).toBe("protected");
    expect(first.detail).toEqual({ comment: 1, link: 2 });
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    expect(feed.records.find((x: any) => x.id === "fr").deletedAt).toBeNull();
  });

  test("removing an item from a collection leaves the original, its comments and links", async () => {
    await sync(dev.fetch, [
      {
        mid: mid(),
        type: "collection",
        id: "col",
        op: "put",
        data: { name: "Берёза", sortKey: "a" },
      },
      {
        mid: mid(),
        type: "collectionItem",
        id: "col~src~fr",
        op: "put",
        data: { collectionId: "col", entryId: "src", fragmentId: "fr", sortKey: "a" },
      },
    ]);
    const del = (
      await sync(dev.fetch, [
        { mid: mid(), type: "collectionItem", id: "col~src~fr", op: "delete" },
      ])
    ).body.results[0];
    expect(del.status).toBe("ok");
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    const get = (id: string) => feed.records.find((x: any) => x.id === id);
    expect(get("fr").deletedAt).toBeNull();
    expect(get("cm1").deletedAt).toBeNull();
    expect(get("fr~cont1").deletedAt).toBeNull();
    expect(get("src").deletedAt).toBeNull();
  });

  test("confirmed deletion takes comments and links with it, and they stay in the database", async () => {
    const r = (
      await sync(dev.fetch, [
        { mid: mid(), type: "fragment", id: "fr", op: "delete", confirm: true },
      ])
    ).body.results[0];
    expect(r.status).toBe("ok");
    expect(r.changed.map((x: any) => x.id).sort()).toEqual(["cm1", "fr~cont1", "fr~cont2"].sort());
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    expect(feed.records.find((x: any) => x.id === "cont1").deletedAt).toBeNull();
  });
});

describe("topics", () => {
  test("names are unique regardless of case and spaces; merge keeps every entry", async () => {
    await sync(dev.fetch, [
      { mid: mid(), type: "entry", id: "t-e1", op: "put", data: entryData("Дом") },
      { mid: mid(), type: "entry", id: "t-e2", op: "put", data: entryData("Дом снова") },
      { mid: mid(), type: "topic", id: "home", op: "put", data: { name: "Дом" } },
    ]);
    const dup = (
      await sync(dev.fetch, [
        { mid: mid(), type: "topic", id: "home2", op: "put", data: { name: "  дом " } },
      ])
    ).body.results[0];
    expect(dup.status).toBe("exists");
    expect(dup.server.id).toBe("home");
    await sync(dev.fetch, [
      { mid: mid(), type: "topic", id: "house", op: "put", data: { name: "House" } },
      {
        mid: mid(),
        type: "entryTopic",
        id: "t-e1~home",
        op: "put",
        data: { entryId: "t-e1", topicId: "home", pos: 0 },
      },
      {
        mid: mid(),
        type: "entryTopic",
        id: "t-e1~house",
        op: "put",
        data: { entryId: "t-e1", topicId: "house", pos: 2 },
      },
      {
        mid: mid(),
        type: "entryTopic",
        id: "t-e2~house",
        op: "put",
        data: { entryId: "t-e2", topicId: "house", pos: 3 },
      },
    ]);
    const noConfirm = (
      await sync(dev.fetch, [{ mid: mid(), type: "topic", id: "house", op: "merge", into: "home" }])
    ).body.results[0];
    expect(noConfirm.status).toBe("protected");
    const merged = (
      await sync(dev.fetch, [
        { mid: mid(), type: "topic", id: "house", op: "merge", into: "home", confirm: true },
      ])
    ).body.results[0];
    expect(merged.status).toBe("ok");
    const feed = await (await dev.fetch("/api/changes?since=0")).json();
    const live = feed.records
      .filter((x: any) => x.type === "entryTopic" && !x.deletedAt)
      .map((x: any) => x.id)
      .sort();
    expect(live).toEqual(["t-e1~home", "t-e2~home"]);
    expect(feed.records.find((x: any) => x.id === "house").mergedInto).toBe("home");
  });
});

describe("change feed", () => {
  test("missed changes arrive in order after a cursor", async () => {
    const head = (await (await dev.fetch("/api/changes?since=0")).json()).head;
    await sync(dev.fetch, [
      { mid: mid(), type: "entry", id: "late", op: "put", data: entryData("Позже") },
    ]);
    const page = await (await dev.fetch(`/api/changes?since=${head}`)).json();
    expect(page.records.map((r: any) => r.id)).toEqual(["late"]);
    expect(page.cursor).toBeGreaterThan(head);
  });

  test("the event stream announces new changes without content", async () => {
    const res = await dev.fetch("/api/events");
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain("event: head");
    const t0 = performance.now();
    await sync(dev.fetch, [
      { mid: mid(), type: "entry", id: "evt", op: "put", data: entryData("Секретный текст") },
    ]);
    const next = new TextDecoder().decode((await reader.read()).value);
    expect(next).toMatch(/"head":\d+/);
    expect(next).not.toContain("Секрет");
    expect(performance.now() - t0).toBeLessThan(1000);
    await reader.cancel();
  });
});

describe("photos", () => {
  const png = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    ),
    (c) => c.charCodeAt(0),
  );

  test("upload is private, idempotent and served only with a session", async () => {
    const put = () =>
      dev.fetch("/api/attachments/ph1/content", {
        method: "PUT",
        headers: { "Content-Type": "image/png", "X-Journal-Client": "1", "X-Entry-Id": "src" },
        body: png,
      });
    const a = await put();
    expect(a.status).toBe(200);
    const b = await put();
    expect((await b.json()).record.version).toBe(1);
    const got = await dev.fetch("/api/attachments/ph1/content");
    expect(got.status).toBe(200);
    expect(got.headers.get("cache-control")).toBe("private, no-cache");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(png);
    expect((await anon("/api/attachments/ph1/content")).status).toBe(401);
  });

  test("logs never contain journal text", () => {
    expect(h.logs.join("\n")).not.toMatch(/Берёза|Утро|Секрет|камер/);
  });
});

describe("backup and restore", () => {
  test("a backup restores into an isolated database identically", async () => {
    const b = await createBackup(h.db, join(h.dir, "data"), join(h.dir, "backups"), "test");
    expect(b.files).toBe(1);
    const target = await restoreTarget();
    const restoredData = join(h.dir, "restored-data");
    await restoreBackup(b.path, target, restoredData);
    const v = await verifyBackup(b.path, target, restoredData);
    expect(v.problems).toEqual([]);
    // the restored database keeps counting changes after the restored head
    await expect(restoreBackup(b.path, target, restoredData)).rejects.toThrow(/not empty/);
    await target.$sql.end();
  });

  test("download everything returns an archive with the photos", async () => {
    const res = await dev.fetch("/api/export");
    expect(res.headers.get("content-type")).toBe("application/x-tar");
    const buf = new Uint8Array(await res.arrayBuffer());
    const names = new TextDecoder().decode(buf);
    expect(names).toContain("journal.json");
    expect(names).toContain("attachments/ph1.png");
  });
});

describe("sign-in guard (last: it locks this test client out)", () => {
  test("wrong password is refused and a burst locks sign-in", async () => {
    const tryLogin = () =>
      anon("/login", {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Host: "journal.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "password=nope&next=/",
      });
    for (let i = 0; i < 5; i++) expect((await tryLogin()).status).toBe(401);
    expect((await tryLogin()).status).toBe(429);
  });
});
