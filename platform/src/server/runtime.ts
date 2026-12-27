// The running diary: configuration from the environment, scheduled backups and off-site copies.
// Carried over from server/src/main.ts. Started by the first request; prod/server.ts sends one
// at boot, so backups do not wait for a reader.
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import pkg from "../../package.json";
import { db } from "../db/client";
import { configuredPassword } from "./auth";
import { createDiary } from "./diary";
import { createHttp, createLocalHttp } from "./http";
import { Sealer, s3Store, syncOffsite } from "./offsite";
import { pruneMutations } from "./records";

const env = (k: string, d: string) => process.env[k] || d;

async function start() {
  const root = process.cwd();
  const build = `${pkg.version}+${env("BUILD_ID", "local")}`;
  const space = env("JOURNAL_SPACE", "personal");
  if (env("JOURNAL_LOCAL_ONLY", "0") === "1") {
    console.log(`Ursa Journal ${build} · local-only mode (no server storage)`);
    return createLocalHttp({ clientDir: process.env.CLIENT_DIR, space });
  }
  const dataDir = resolve(root, env("DATA_DIR", "./data/personal"));
  const backupDir = resolve(root, env("BACKUP_DIR", "./backups/personal"));
  await mkdir(dataDir, { recursive: true });
  await mkdir(backupDir, { recursive: true });

  if (!configuredPassword())
    console.warn("JOURNAL_PASSWORD is missing or shorter than 12 characters: sign-in is disabled");

  // Encrypted off-site copy: on only when the bucket and the passphrase are both configured.
  const store = s3Store();
  const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
  const offsite = {
    enabled: Boolean(store && passphrase),
    lastSync: null as string | null,
    latest: null as string | null,
    error:
      store && !passphrase
        ? "BACKUP_PASSPHRASE is missing"
        : !store && passphrase
          ? "S3_* settings are incomplete"
          : (null as string | null),
  };

  const diary = createDiary({ db: db(), dataDir, backupDir, build });

  // Scheduled backups: at start if the last one is older than the interval, then on the interval.
  const everyH = Number(env("BACKUP_EVERY_HOURS", "24"));
  const keep = Number(env("BACKUP_KEEP", "14"));
  async function backupIfDue() {
    try {
      const last = await diary.latestBackup();
      if (!last || Date.now() - last.at.getTime() >= everyH * 3600e3 * 0.95) {
        const b = await diary.backup(keep);
        console.log(`backup written: ${b.name} (${b.files} files)`);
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
      const b = await diary.backup(keep);
      console.log(`backup written on request: ${b.name} (${b.files} files)`);
      await offsiteSync();
      return { backup: b.name, counts: b.counts, files: b.files, offsite };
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
        console.log(
          `offsite: uploaded ${r.uploaded} copies, ${r.photos} photos; kept ${r.kept}, removed ${r.removed} copies, ${r.photosRemoved} photos`,
        );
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
  console.log(`Ursa Journal ${build} · space ${space}`);

  return createHttp({
    db: db(),
    diary,
    clientDir: process.env.CLIENT_DIR,
    space,
    trustProxy: env("TRUST_PROXY", "0") === "1",
    offsite: () => offsite,
    backupNow,
  });
}

// Kept on globalThis so a hot reload in development does not start a second backup timer.
const shared = globalThis as { ursaJournal?: ReturnType<typeof start> };
export const http = () => (shared.ursaJournal ??= start());

/** Set by prod/server.ts from the connection; any value sent by a client is removed there. */
export const CLIENT_IP_HEADER = "x-journal-client-ip";
