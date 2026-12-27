// Entry point: bun src/main.ts (after migrations). Config comes only from the environment.
import { resolve, join } from "node:path";
import { mkdir } from "node:fs/promises";
import { db } from "./db/client";
import { createApp } from "./app";
import { configuredPassword } from "./auth";
import { createBackup, latestBackup, pruneBackups } from "./backup";
import { Sealer, s3Store, syncOffsite } from "./offsite";
import { pruneMutations } from "./records";
import pkg from "../package.json";

const root = resolve(import.meta.dir, "..");
const env = (k: string, d: string) => process.env[k] || d;
const dataDir = resolve(root, env("DATA_DIR", "./data/personal"));
const backupDir = resolve(root, env("BACKUP_DIR", "./backups/personal"));
const build = `${pkg.version}+${env("BUILD_ID", "local")}`;
await mkdir(dataDir, { recursive: true });
await mkdir(backupDir, { recursive: true });

if (!configuredPassword()) console.warn("JOURNAL_PASSWORD is missing or shorter than 12 characters: sign-in is disabled");

// Encrypted off-site copy: on only when the bucket and the passphrase are both configured.
const store = s3Store();
const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
const offsite: { enabled: boolean; lastSync: string | null; latest: string | null; error: string | null } = {
  enabled: Boolean(store && passphrase),
  lastSync: null,
  latest: null,
  error: store && !passphrase ? "BACKUP_PASSPHRASE is missing" : !store && passphrase ? "S3_* settings are incomplete" : null,
};

const app = createApp({
  db: db(),
  dataDir,
  backupDir,
  uiDir: resolve(root, env("UI_DIR", "..")),
  publicDir: join(root, "public"),
  space: env("JOURNAL_SPACE", "personal"),
  build,
  trustProxy: env("TRUST_PROXY", "0") === "1",
  offsite: () => offsite,
  backupNow: () => backupNow(),
});

const port = Number(env("PORT", "4400"));
const server = Bun.serve({
  port,
  hostname: env("HOST", "0.0.0.0"),
  idleTimeout: 60, // SSE sends a ping every 15 s
  maxRequestBodySize: 30 * 1024 * 1024,
  fetch: (req, srv) => app.fetch(req, srv.requestIP(req)?.address),
});

// Scheduled backups: at start if the last one is older than the interval, then on the interval.
const everyH = Number(env("BACKUP_EVERY_HOURS", "24"));
const keep = Number(env("BACKUP_KEEP", "14"));
async function backupIfDue() {
  try {
    const last = await latestBackup(backupDir);
    if (!last || Date.now() - last.at.getTime() >= everyH * 3600e3 * 0.95) {
      const b = await createBackup(db(), dataDir, backupDir, build);
      await pruneBackups(backupDir, keep);
      console.log(`backup written: ${b.path.split("/").at(-1)} (${b.files} files)`);
    }
  } catch (e) {
    console.error(`backup failed: ${(e as Error).name}`);
  }
  await offsiteSync();
}
// Owner-triggered (POST /api/backup), e.g. before an update. Returns names and counts only.
let running: Promise<unknown> | null = null;
function backupNow() {
  running ??= (async () => {
    const b = await createBackup(db(), dataDir, backupDir, build);
    await pruneBackups(backupDir, keep);
    console.log(`backup written on request: ${b.path.split("/").at(-1)} (${b.files} files)`);
    await offsiteSync();
    return { backup: b.path.split("/").at(-1), counts: b.counts, files: b.files, offsite };
  })().finally(() => (running = null));
  return running;
}
// Runs after every backup check, so a local copy that was never sent (first start, earlier
// failure) goes out on the next hourly tick. Logs carry names and counts only, never content.
let sealer: Sealer | null = null;
async function offsiteSync() {
  if (!offsite.enabled || !store) return;
  try {
    const first = !sealer;
    sealer ??= new Sealer(passphrase);
    const r = await syncOffsite(store, sealer, backupDir, keep, first);
    offsite.lastSync = new Date().toISOString();
    offsite.latest = r.latest;
    offsite.error = null;
    if (r.uploaded || r.removed || r.photosRemoved)
      console.log(`offsite: uploaded ${r.uploaded} copies, ${r.photos} photos; kept ${r.kept}, removed ${r.removed} copies, ${r.photosRemoved} photos`);
  } catch (e) {
    offsite.error = (e as Error).message.replace(/https?:\/\/\S+/g, "<url>").slice(0, 200);
    console.error(`offsite failed: ${(e as Error).name}: ${offsite.error}`);
  }
}
if (everyH > 0) {
  void backupIfDue();
  setInterval(backupIfDue, Math.min(everyH, 1) * 3600e3);
}
void pruneMutations(db());

console.log(`Ursa Journal ${build} · space ${env("JOURNAL_SPACE", "personal")} · http://localhost:${server.port}`);
