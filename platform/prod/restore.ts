// Restore a backup folder into an EMPTY, isolated database and data folder:
//   bun prod/restore.ts <backup-folder> <target-database-url> <target-data-dir>
// Applies migrations to the target first. Refuses a target that already has entries.
import { resolve } from "node:path";
import { openDb } from "../src/db/client";
import { restoreBackup, verifyBackup } from "../src/server/backup";
import { runMigrations } from "./migrate";

const [dir, url, dataDir] = process.argv.slice(2);
if (!dir || !url || !dataDir) {
  console.error(
    "usage: bun prod/restore.ts <backup-folder> <target-database-url> <target-data-dir>",
  );
  process.exit(2);
}
if (url === process.env.DATABASE_URL) {
  console.error(
    "refusing to restore over the running journal database; restore into a separate one",
  );
  process.exit(2);
}
await runMigrations(url);
const target = openDb(url);
const counts = await restoreBackup(resolve(dir), target, resolve(dataDir));
const v = await verifyBackup(resolve(dir), target, resolve(dataDir));
console.log(`restored: ${JSON.stringify(counts)}`);
console.log(
  v.ok
    ? "verified: every record and file matches the backup"
    : `PROBLEMS:\n${v.problems.join("\n")}`,
);
await target.$sql.end();
process.exit(v.ok ? 0 : 1);
