// The built app as it runs in production, on the disposable test database and its own folders.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PASSWORD, resetDb, TEST_DB } from "./helpers";

export async function startBuilt() {
  if (process.env.JOURNAL_URL)
    throw new Error("Remote test targets are disabled. Unset JOURNAL_URL.");
  await resetDb();
  const dir = await mkdtemp(join(tmpdir(), "journal-built-"));
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port!;
  await probe.stop(true);
  const proc = Bun.spawn(["bun", join(import.meta.dir, "../prod/server.ts")], {
    cwd: dir, // the server must find its own files from anywhere
    // Only these variables: a local .env must not reach the test server.
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: "production",
      DATABASE_URL: TEST_DB,
      JOURNAL_PASSWORD: PASSWORD,
      JOURNAL_SPACE: "test",
      DATA_DIR: join(dir, "data"),
      BACKUP_DIR: join(dir, "backups"),
      HOST: "127.0.0.1",
      PORT: String(port),
      TRUST_PROXY: "0",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const output = Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]).then((o) => o.join("\n"));
  const baseUrl = `http://127.0.0.1:${port}`;
  const stop = async () => {
    proc.kill();
    await proc.exited;
    await rm(dir, { recursive: true, force: true });
    return output;
  };
  for (let i = 0; ; i++) {
    if (
      await fetch(`${baseUrl}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 100 || proc.exitCode !== null)
      throw new Error(`the built server did not start:\n${await stop()}`);
    await Bun.sleep(100);
  }
  return { baseUrl, dir, /** Stops the server and returns everything it logged. */ stop };
}

/** Signs in over the network and returns a fetch with that session. */
export async function signInTo(baseUrl: string) {
  const res = await fetch(`${baseUrl}/login`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: baseUrl },
    body: new URLSearchParams({ password: PASSWORD, next: "/" }),
  });
  if (res.status !== 303) throw new Error(`login ${res.status}`);
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  return ((input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("cookie", cookie);
    headers.set("origin", baseUrl);
    return fetch(new URL(String(input), baseUrl), { redirect: "manual", ...init, headers });
  }) as typeof fetch;
}
