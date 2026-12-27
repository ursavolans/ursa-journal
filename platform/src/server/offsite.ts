// Encrypted off-site copies (Cloudflare R2 or any S3-compatible bucket).
//
// Everything is encrypted on the server before upload with a passphrase that never leaves the
// environment (BACKUP_PASSPHRASE): AES-256-GCM, key from scrypt with a random salt per upload run.
// The bucket only ever sees opaque objects:
//   photos/<hmac>.enc            one object per distinct photo, uploaded once and shared by all copies;
//                                the name is an HMAC of the photo's SHA-256, so it reveals nothing
//   backups/journal-<stamp>.enc  journal.json + manifest + a map attachment id → photo object
// A copy is uploaded after all its photos, so a listed copy is always complete. Retention keeps the
// newest BACKUP_KEEP copies and then removes photo objects no kept copy refers to.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
} from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const MAGIC = Buffer.from("UJE1");
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const NAME_SALT = Buffer.from("ursa-journal/offsite/object-names/v1");
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

/** The few bucket operations used here; S3 in production, a Map in tests. */
export interface ObjectStore {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  exists(key: string): Promise<boolean>;
  list(prefix: string): Promise<string[]>;
  remove(key: string): Promise<void>;
}

export function s3Store(env: Record<string, string | undefined> = process.env): ObjectStore | null {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
  const client = new Bun.S3Client({
    endpoint: S3_ENDPOINT.replace(/\/+$/, ""),
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    region: "auto",
  });
  return {
    put: async (key, data) => void (await client.write(key, data)),
    get: async (key) => new Uint8Array(await client.file(key).arrayBuffer()),
    exists: (key) => client.exists(key),
    remove: (key) => client.delete(key),
    async list(prefix) {
      const keys: string[] = [];
      let continuationToken: string | undefined;
      do {
        const page = await client.list({ prefix, maxKeys: 1000, continuationToken });
        for (const o of page.contents ?? []) keys.push(o.key);
        continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
      } while (continuationToken);
      return keys;
    },
  };
}

const deriveKey = (passphrase: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) =>
    scrypt(passphrase, salt, 32, SCRYPT, (e, k) => (e ? fail(e) : ok(k))),
  );

export class Sealer {
  private keys = new Map<string, Promise<Buffer>>();
  private salt = randomBytes(16);
  private nameKey: Promise<Buffer>;
  constructor(private passphrase: string) {
    if (passphrase.length < 16) throw new Error("BACKUP_PASSPHRASE must be at least 16 characters");
    this.nameKey = deriveKey(passphrase, NAME_SALT);
  }
  private key(salt: Buffer) {
    const id = salt.toString("hex");
    if (!this.keys.has(id)) this.keys.set(id, deriveKey(this.passphrase, salt));
    return this.keys.get(id)!;
  }
  async seal(plain: Uint8Array) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", await this.key(this.salt), iv);
    c.setAAD(MAGIC);
    const body = Buffer.concat([c.update(plain), c.final()]);
    return new Uint8Array(Buffer.concat([MAGIC, this.salt, iv, c.getAuthTag(), body]));
  }
  async open(sealed: Uint8Array) {
    const b = Buffer.from(sealed);
    if (b.length < 48 || !b.subarray(0, 4).equals(MAGIC))
      throw new Error("not an encrypted Ursa Journal object");
    const d = createDecipheriv(
      "aes-256-gcm",
      await this.key(b.subarray(4, 20)),
      b.subarray(20, 32),
    );
    d.setAAD(MAGIC);
    d.setAuthTag(b.subarray(32, 48));
    try {
      return new Uint8Array(Buffer.concat([d.update(b.subarray(48)), d.final()]));
    } catch {
      throw new Error("cannot decrypt: wrong BACKUP_PASSPHRASE or damaged object");
    }
  }
  async photoKey(photoSha256: string) {
    return `photos/${createHmac("sha256", await this.nameKey)
      .update(photoSha256)
      .digest("hex")}.enc`;
  }
}

type CopyFile = {
  format: 1;
  name: string;
  manifest: {
    files: Record<string, string>;
    counts: Record<string, number>;
    journalSha256: string;
  };
  journal: string;
  photos: Record<string, string>;
};

const copyKey = (name: string) => `backups/${name}.enc`;

/** Uploads one local backup folder unless the bucket already has it. */
export async function uploadBackup(store: ObjectStore, sealer: Sealer, dir: string, name: string) {
  if (await store.exists(copyKey(name))) return { uploaded: false, photos: 0 };
  const manifest = JSON.parse(
    await readFile(join(dir, "manifest.json"), "utf8"),
  ) as CopyFile["manifest"];
  const journal = await readFile(join(dir, "journal.json"), "utf8");
  if (sha(journal) !== manifest.journalSha256)
    throw new Error("local backup journal.json checksum mismatch");
  const photos: Record<string, string> = {};
  let sent = 0;
  for (const [id, hash] of Object.entries(manifest.files)) {
    const key = await sealer.photoKey(hash);
    photos[id] = key;
    if (await store.exists(key)) continue;
    const buf = await readFile(join(dir, "attachments", id));
    if (sha(buf) !== hash) throw new Error(`local backup photo checksum mismatch: ${id}`);
    await store.put(key, await sealer.seal(buf));
    sent++;
  }
  const copy: CopyFile = { format: 1, name, manifest, journal, photos };
  await store.put(copyKey(name), await sealer.seal(new TextEncoder().encode(JSON.stringify(copy))));
  return { uploaded: true, photos: sent };
}

export async function listCopies(store: ObjectStore) {
  return (await store.list("backups/"))
    .filter((k) => k.endsWith(".enc"))
    .map((k) => k.slice("backups/".length, -".enc".length))
    .sort();
}

async function readCopy(store: ObjectStore, sealer: Sealer, name: string) {
  const copy = JSON.parse(
    new TextDecoder().decode(await sealer.open(await store.get(copyKey(name)))),
  ) as CopyFile;
  if (copy.format !== 1 || copy.name !== name) throw new Error(`unexpected copy contents: ${name}`);
  return copy;
}

/** Keeps the newest `keep` copies, then deletes photo objects no kept copy refers to. */
export async function pruneCopies(store: ObjectStore, sealer: Sealer, keep: number) {
  const names = await listCopies(store);
  const drop = names.slice(0, Math.max(0, names.length - keep));
  for (const n of drop) await store.remove(copyKey(n));
  const kept = names.slice(drop.length);
  // Read every kept copy first; if any fails to decrypt, delete no photos at all.
  const referenced = new Set<string>();
  for (const n of kept)
    for (const k of Object.values((await readCopy(store, sealer, n)).photos)) referenced.add(k);
  let photosRemoved = 0;
  for (const k of await store.list("photos/")) {
    if (!referenced.has(k)) {
      await store.remove(k);
      photosRemoved++;
    }
  }
  return { kept: kept.length, removed: drop.length, photosRemoved };
}

/**
 * Uploads local copies missing from the bucket (newest `keep` only), then applies retention.
 * Retention reads every kept copy, so it runs only when something was uploaded or when forced.
 */
export async function syncOffsite(
  store: ObjectStore,
  sealer: Sealer,
  backupDir: string,
  keep: number,
  force = false,
) {
  const local = (await readdir(backupDir).catch(() => []))
    .filter((n) => n.startsWith("journal-"))
    .sort()
    .slice(-keep);
  let uploaded = 0;
  let photos = 0;
  for (const name of local) {
    const r = await uploadBackup(store, sealer, join(backupDir, name), name);
    if (r.uploaded) uploaded++;
    photos += r.photos;
  }
  const pruned =
    uploaded || force
      ? await pruneCopies(store, sealer, keep)
      : { kept: 0, removed: 0, photosRemoved: 0 };
  const latest = (await listCopies(store)).at(-1) ?? null;
  return { uploaded, photos, latest, ...pruned };
}

/**
 * Downloads and decrypts one copy into a local backup folder in the usual format
 * (journal.json, manifest.json, attachments/), ready for scripts/restore.ts.
 */
export async function fetchCopy(
  store: ObjectStore,
  sealer: Sealer,
  name: string,
  targetDir: string,
) {
  const copy = await readCopy(store, sealer, name);
  if (sha(copy.journal) !== copy.manifest.journalSha256)
    throw new Error("journal checksum mismatch after decrypt");
  await mkdir(join(targetDir, "attachments"), { recursive: true });
  await writeFile(join(targetDir, "journal.json"), copy.journal);
  await writeFile(join(targetDir, "manifest.json"), JSON.stringify(copy.manifest, null, 2));
  for (const [id, hash] of Object.entries(copy.manifest.files)) {
    const buf = await sealer.open(await store.get(copy.photos[id]!));
    if (sha(buf) !== hash) throw new Error(`photo checksum mismatch after decrypt: ${id}`);
    await writeFile(join(targetDir, "attachments", id), buf);
  }
  return { name, files: Object.keys(copy.manifest.files).length, counts: copy.manifest.counts };
}
