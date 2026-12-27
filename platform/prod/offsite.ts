// Off-site copies by hand. Needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
// and BACKUP_PASSPHRASE in the environment (from the password manager, never from files in git):
//   bun prod/offsite.ts list                       copies in the bucket, oldest first
//   bun prod/offsite.ts fetch <name|latest> <dir>  download + decrypt into a backup folder
//   bun prod/offsite.ts sync                       upload local copies from BACKUP_DIR now
// A fetched folder restores with: bun prod/restore.ts <dir> <empty-database-url> <data-dir>
import { resolve } from "node:path";
import { fetchCopy, listCopies, Sealer, s3Store, syncOffsite } from "../src/server/offsite";

const [cmd, arg, dir] = process.argv.slice(2);
const store = s3Store();
const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
if (!store || !passphrase) {
  console.error(
    "set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and BACKUP_PASSPHRASE",
  );
  process.exit(2);
}
const sealer = new Sealer(passphrase);

if (cmd === "list") {
  for (const n of await listCopies(store)) console.log(n);
} else if (cmd === "fetch" && arg && dir) {
  const name = arg === "latest" ? (await listCopies(store)).at(-1) : arg;
  if (!name) throw new Error("the bucket has no copies yet");
  const r = await fetchCopy(store, sealer, name, resolve(dir));
  console.log(
    `fetched ${r.name}: ${JSON.stringify(r.counts)}, ${r.files} photos → ${resolve(dir)}`,
  );
} else if (cmd === "sync") {
  const backupDir = resolve(import.meta.dir, "..", process.env.BACKUP_DIR || "./backups/personal");
  console.log(
    await syncOffsite(store, sealer, backupDir, Number(process.env.BACKUP_KEEP || 14), true),
  );
} else {
  console.error("usage: bun prod/offsite.ts list | fetch <name|latest> <dir> | sync");
  process.exit(2);
}
