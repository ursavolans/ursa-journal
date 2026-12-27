// Test harness: a fresh `journal` schema in the ursa_journal_platform_test database and an in-process app.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { openDb } from "../src/db/client";
import { createDiary } from "../src/server/diary";
import { createHttp } from "../src/server/http";
import { runMigrations } from "../prod/migrate";
import { ensureLocalDatabase, localDatabase } from "../prod/local-data";

export const TEST_DB = localDatabase(
  process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/ursa_journal_platform_test",
  "ursa_journal_platform_test",
);
export const PASSWORD = "test-password-123";
export const ORIGIN = "http://journal.test";

async function resetTestSchema(url: string) {
  await ensureLocalDatabase(url);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`drop schema if exists journal cascade`;
  } finally {
    await sql.end();
  }
  await runMigrations(url);
}

export const resetDb = () => resetTestSchema(TEST_DB);

export async function restoreTargetUrl() {
  const url = new URL(TEST_DB);
  url.pathname = "/ursa_journal_platform_restore_test";
  await resetTestSchema(url.href);
  return url.href;
}
export const restoreTarget = async () => openDb(await restoreTargetUrl());

export async function makeApp() {
  process.env.JOURNAL_PASSWORD = PASSWORD;
  const dir = await mkdtemp(join(tmpdir(), "journal-test-"));
  const db = openDb(TEST_DB);
  const logs: string[] = [];
  const dataDir = join(dir, "data");
  const backupDir = join(dir, "backups");
  const app = createHttp({
    db,
    diary: createDiary({ db, dataDir, backupDir, build: "0.0.0+test" }),
    space: "test",
    trustProxy: false,
    log: (l) => logs.push(l),
  });
  return {
    app,
    db,
    dir,
    logs,
    cleanup: async () => {
      await db.$sql.end();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

type App = Awaited<ReturnType<typeof makeApp>>["app"];

/** A signed-in device: keeps its own cookie, sends same-origin requests. */
export async function signIn(app: App) {
  const res = await app.fetch(
    new Request(`${ORIGIN}/login`, {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" },
      body: `password=${PASSWORD}&next=/`,
    }),
  );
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
  const res = await f("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Journal-Client": "1" },
    body: JSON.stringify({ mutations, atomic }),
  });
  return { status: res.status, body: (await res.json()) as { results: any[] } };
}
