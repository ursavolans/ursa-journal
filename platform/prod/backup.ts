// Manual backup now: bun prod/backup.ts (uses DATABASE_URL, DATA_DIR, BACKUP_DIR, BACKUP_KEEP).
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { closeDb, db } from "../src/db/client";
import { createBackup, pruneBackups } from "../src/server/backup";
import pkg from "../package.json";

const root = resolve(import.meta.dir, "..");
const dataDir = resolve(root, process.env.DATA_DIR || "./data/personal");
const backupDir = resolve(root, process.env.BACKUP_DIR || "./backups/personal");
await mkdir(backupDir, { recursive: true });
const b = await createBackup(
  db(),
  dataDir,
  backupDir,
  `${pkg.version}+${process.env.BUILD_ID || "local"}`,
);
await pruneBackups(backupDir, Number(process.env.BACKUP_KEEP || 14));
console.log(`backup: ${b.path}`);
console.log(JSON.stringify(b.counts));
await closeDb();
