// Compare a backup with a database and data folder:
//   bun prod/verify-backup.ts <backup-folder> [database-url] [data-dir]
import { resolve } from "node:path";
import { openDb } from "../src/db/client";
import { verifyBackup } from "../src/server/backup";

const [dir, url = process.env.DATABASE_URL, dataDir = process.env.DATA_DIR || "./data/personal"] =
  process.argv.slice(2);
if (!dir || !url) {
  console.error("usage: bun prod/verify-backup.ts <backup-folder> [database-url] [data-dir]");
  process.exit(2);
}
const target = openDb(url);
const v = await verifyBackup(resolve(dir), target, resolve(dataDir));
console.log(
  v.ok ? `ok: ${JSON.stringify(v.counts)}` : `PROBLEMS:\n${v.problems.slice(0, 50).join("\n")}`,
);
await target.$sql.end();
process.exit(v.ok ? 0 : 1);
