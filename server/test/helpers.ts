// Test harness: a fresh `journal` schema in the ursa_journal_test database and an in-process app.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { createApp } from "../src/app";
import { openDb } from "../src/db/client";
import { runMigrations } from "../scripts/migrate";
import { localDatabase } from "../scripts/local-data";

export const TEST_DB = localDatabase(process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/ursa_journal_test", "ursa_journal_test");
export const PASSWORD = "test-password-123";
export const ORIGIN = "http://journal.test";

async function resetTestSchema(url: string) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`drop schema if exists journal cascade`;
  } finally {
    await sql.end();
  }
  await runMigrations(url);
}

export const resetDb = () => resetTestSchema(TEST_DB);

export async function restoreTarget() {
  const url = new URL(TEST_DB);
  url.pathname = "/postgres";
  const admin = postgres(url.href, { max: 1, onnotice: () => {} });
  try {
    const existing = await admin`select 1 from pg_database where datname = 'ursa_journal_restore_test'`;
    if (!existing.length) await admin`create database ursa_journal_restore_test`;
  } finally {
    await admin.end();
  }
  url.pathname = "/ursa_journal_restore_test";
  await resetTestSchema(url.href);
  return openDb(url.href);
}

export async function makeApp(uiDir = join(import.meta.dir, "fixtures"), publicDir = join(import.meta.dir, "..", "public")) {
  process.env.JOURNAL_PASSWORD = PASSWORD;
  const dir = await mkdtemp(join(tmpdir(), "journal-test-"));
  const db = openDb(TEST_DB);
  const logs: string[] = [];
  const app = createApp({
    db,
    dataDir: join(dir, "data"),
    backupDir: join(dir, "backups"),
    uiDir,
    publicDir,
    space: "test",
    build: "0.0.0+test",
    trustProxy: false,
    log: (l) => logs.push(l),
  });
  return { app, db, dir, logs, cleanup: async () => { await db.$sql.end(); await rm(dir, { recursive: true, force: true }); } };
}

/** Browser suites always own their server, password and temporary file storage. `root` is the checkout to show. */
export async function startBrowserTest(root = join(import.meta.dir, "../..")) {
  if (process.env.JOURNAL_URL) throw new Error("Remote test targets are disabled. Unset JOURNAL_URL.");
  await resetDb();
  const h = await makeApp(root, join(root, "server/public"));
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 60, // as in src/main.ts, so live updates stay connected
    fetch: (req, s) => h.app.fetch(req, s.requestIP(req)?.address),
  });
  return {
    baseUrl: server.url.origin,
    app: h.app,
    async stop() {
      server.stop(true);
      await h.cleanup();
    },
  };
}

/** The same for the next version (`platform/`): its built server on this suite's database. */
export async function startNextTest() {
  if (process.env.JOURNAL_URL) throw new Error("Remote test targets are disabled. Unset JOURNAL_URL.");
  const platform = join(import.meta.dir, "../../platform");
  if (!(await Bun.file(join(platform, "dist/server/server.js")).exists())) throw new Error("Build the next version first: bun run build in platform/.");
  await resetDb();
  const dir = await mkdtemp(join(tmpdir(), "journal-next-"));
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const baseUrl = probe.url.origin;
  await probe.stop(true);
  const server = Bun.spawn(["bun", join(platform, "prod/server.ts")], {
    cwd: dir,
    // Only these variables: a local .env must not reach the test server.
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", DATABASE_URL: TEST_DB, JOURNAL_PASSWORD: PASSWORD, JOURNAL_SPACE: "test",
      DATA_DIR: join(dir, "data"), BACKUP_DIR: join(dir, "backups"), HOST: "127.0.0.1", PORT: new URL(baseUrl).port, TRUST_PROXY: "0",
    },
    stdout: "ignore",
    stderr: "inherit",
  });
  const stop = async () => {
    server.kill();
    await server.exited;
    await rm(dir, { recursive: true, force: true });
  };
  for (let i = 0; !(await fetch(`${baseUrl}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 100 || server.exitCode !== null) {
      await stop();
      throw new Error("The next version did not start.");
    }
    await Bun.sleep(100);
  }
  return {
    baseUrl,
    /** Requests addressed to the test origin, sent over the network. */
    app: {
      async fetch(req: Request) {
        const headers = new Headers(req.headers);
        headers.set("origin", baseUrl);
        headers.delete("host");
        const { pathname, search } = new URL(req.url);
        return fetch(baseUrl + pathname + search, { method: req.method, headers, body: req.body && (await req.arrayBuffer()), redirect: "manual" });
      },
    },
    stop,
  };
}

type App = { fetch(req: Request): Response | Promise<Response> };

/** A signed-in device: keeps its own cookie, sends same-origin requests. */
export async function signIn(app: App) {
  const res = await app.fetch(new Request(`${ORIGIN}/login`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `password=${PASSWORD}&next=/` }));
  if (res.status !== 303) throw new Error(`login ${res.status}`);
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const fetchFn = (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), ORIGIN);
    const headers = new Headers(init.headers);
    headers.set("cookie", cookie);
    headers.set("origin", ORIGIN);
    headers.set("host", "journal.test");
    return app.fetch(new Request(url, { ...init, headers }));
  };
  return { cookie, fetch: fetchFn as typeof fetch };
}

export const entryData = (text: string, extra: Record<string, unknown> = {}) => ({
  writtenAt: "2026-12-20T08:15:00+02:00",
  tz: "Europe/Helsinki",
  localDate: "2026-12-20",
  localTime: "08:15",
  text,
  ...extra,
});

let n = 0;
export const mid = () => `test.${Date.now().toString(36)}.${(n++).toString(36)}`;

export async function sync(f: typeof fetch, mutations: unknown[], atomic = false) {
  const res = await f("/api/sync", { method: "POST", headers: { "Content-Type": "application/json", "X-Journal-Client": "1" }, body: JSON.stringify({ mutations, atomic }) });
  return { status: res.status, body: (await res.json()) as { results: any[] } };
}
