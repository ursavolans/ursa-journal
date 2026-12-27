# Ursa Journal · legacy diary server

Kept for rollback; the live diary runs [platform/](../platform/README.md). This server handles sign-in, storage, sync between devices, photos, backups and restore. The diary interface (`journal.html`) is connected through the storage contract in [docs/tech-spec.md](../docs/tech-spec.md). There is no second editor here. The technical page `/_journal/check.html` exists only to check sync on fictitious text.

## Relation to Ursa App

- Same stack: Bun, PostgreSQL, Drizzle, Zod. Sign-in works as in Ursa App: one password from the environment, a random token in an HttpOnly cookie, only its hash in the database; after 5 failed attempts sign-in from that address is locked for 15 minutes.
- Fully isolated. Separate database (`ursa_journal`, demo `ursa_journal_demo`), own schema `journal`, own migrations and migration table, own password, port and data folders. The server never touches the `ursa` schema or Ursa App data. Ursa App production was not used.
- Difference: plain `Bun.serve` instead of TanStack Start, because the interface is static files. The application in [platform/](../platform/README.md) uses TanStack Start. Shared sign-in with Ursa App is not built.

## Running on a Mac for local development

Local instances have separate storage and do not sync with the live journal. Use fictitious data for development. Requires DBngin with PostgreSQL on port 5432, and Bun.

```bash
cd server
bun install
bun run personal     # personal space:      http://<Mac IP>:4400
bun run demo         # fictitious examples:  http://<Mac IP>:4401
```

Passwords are in `server/.env` and `server/.env.demo`, line `JOURNAL_PASSWORD`. These files never go into git or chats. Replace the password with your own (12+ characters) and restart the server.

From an iPad or phone, open `http://<Mac IP>:4400` in Safari on the same Wi-Fi network. The Mac's address: System Settings → Wi-Fi → Details → IP address.

Over plain `http`, Safari does not treat the page as secure: the password and entries cross Wi-Fi unencrypted, the cookie has no `Secure` flag, and the clipboard uses a fallback. Acceptable at home; for the personal archive and use outside home, use HTTPS (see below).

## Where things are stored

| What | Where |
| --- | --- |
| Entries, topics, fragments, comments, links, collections, settings, conflicts | PostgreSQL, database `ursa_journal`, schema `journal` |
| Photos | `server/data/personal/attachments/` (demo: `data/demo/`); served only after sign-in |
| Backups | `server/backups/personal/journal-YYYYMMDD-HHMMSS/` (demo: `backups/demo/`) |
| Unsent edits on a device | browser localStorage, keys `ursa-journal-server:*` |

Deletion is soft: deleted records stay in the database and in backups and can be brought back by a restore.

## Backups

- While the server runs, a backup is made on start if the last one is older than a day, then once a day. The last 14 are kept. Set by `BACKUP_EVERY_HOURS` and `BACKUP_KEEP`.
- Back up now: after sign-in, `POST /api/backup` (or locally `bun --env-file=.env run backup`). Do this before an update.
- A backup contains `journal.json` (all records, including deleted ones), `attachments/` (photos) and `manifest.json` (counts and checksums). It appears under its final name only once fully written.
- Take everything with you: after sign-in, open `/api/export` to download a `.tar` with `journal.json` and the photos.

### Encrypted off-site copy (Cloudflare R2)

Each backup is also uploaded, encrypted, to a private R2 bucket, so data survives the loss of the whole VPS.

- **Encryption** happens on the server before upload: AES-256-GCM with a key derived by scrypt from `BACKUP_PASSPHRASE`. Cloudflare sees only opaque objects. **Without the passphrase the copies cannot be read** — it is kept in the owner's password manager as well as in the hosting settings.
- **Layout:** `backups/journal-<stamp>.enc` (records + manifest) and `photos/<hmac>.enc` (each photo once, shared by all copies; names reveal nothing).
- **When:** right after each local backup, and on start / every hour for any local copy not yet uploaded. The newest 14 copies are kept; photos no kept copy refers to are deleted.
- **Status:** `/api/info` → `offsite` shows `lastSync`, `latest` and the last `error` (no secrets).
- **Settings** (runtime environment): `S3_ENDPOINT` (`https://<account>.r2.cloudflarestorage.com`, no bucket path), `S3_BUCKET`, `S3_ACCESS_KEY_ID` (32 chars), `S3_SECRET_ACCESS_KEY` (64 chars), `BACKUP_PASSPHRASE`. The R2 token has Object Read & Write on this one bucket only. Changes take effect after Deploy.

Restore from R2 on any machine with Bun and PostgreSQL (values from the password manager):

```bash
cd server
export S3_ENDPOINT=… S3_BUCKET=… S3_ACCESS_KEY_ID=… S3_SECRET_ACCESS_KEY=… BACKUP_PASSPHRASE=…
bun scripts/offsite.ts list                                   # copies, oldest first
bun scripts/offsite.ts fetch latest /tmp/journal-copy           # download + decrypt + check
createdb -h localhost -U postgres ursa_journal_restore
bun scripts/restore.ts /tmp/journal-copy postgres://postgres@localhost:5432/ursa_journal_restore /tmp/journal-data
```

Checked on 2026-12-21: a copy made on the live server was downloaded from R2, decrypted and restored into an empty database; every record and photo matched the live server exactly.

## Restore

Restore goes only into an empty separate database; the script refuses to overwrite a working one.

```bash
createdb -h localhost -U postgres ursa_journal_restore      # DBngin: /Users/Shared/DBngin/postgresql/18.4_arm/bin/createdb
bun scripts/restore.ts backups/personal/journal-… postgres://postgres@localhost:5432/ursa_journal_restore ./data/restore
```

The script applies migrations, loads records and photos, then checks every record and file against the backup. To switch to the restored database, set the new `DATABASE_URL` and `DATA_DIR` in `.env` and restart the server.

## Updating and rolling back (local)

- Update: stop the server (Ctrl+C), run `bun --env-file=.env run backup`, update the files, start again. Migrations run automatically before start. The build version is shown at `/api/info` and in the status line of the check page.
- Roll back code: restore the previous `server/` files and start. Migrations so far only add, so the older version reads the database as before.
- If a new version changed data irreversibly, restore the backup taken before the update into a separate database (see above) and point `.env` at it.

## Checks

```bash
bun run check          # Type checking; server, adapter, restore, isolation and documentation tests
bun run test:e2e       # WebKit tests of journal.html
bun run test:webkit    # WebKit sync scenarios with emulated iPad, desktop and iPhone
bun run test:baseline  # Polished details listed in docs/baseline.md
bun run test:pictures --against <revision>   # This checkout beside a revision, about 8 minutes
bun run test:motion --against <revision>     # The same for 46 moments of motion, about 7 minutes
```

`--next` runs any of the three against the built next version (`bun run build` in `platform/` first) and compares it with the live diary; what it does not have yet is left out. `test:pictures` draws 196 screens with fictitious entries and writes a side-by-side page to `test/.baseline/index.html` (git-ignored, about 360 MB with a comparison). `test:motion` lists what moves, for how long and between which values. Words after the options narrow both: `iphone cloud`. `test:baseline` accepts check names, and `--root <folder>` to show another copy of the interface.

Run these commands sequentially. The WebKit suites start their own loopback server and refuse `JOURNAL_URL`. Tests reset the journal schema in local `ursa_journal_test` and `ursa_journal_restore_test` only. Demo seeding requires local `ursa_journal_demo` and `data/demo`. Never use the live site for test writes or run the technical check page against personal data.

### GitHub checks

One workflow, [check.yml](../.github/workflows/check.yml). It runs `bun run check` in `platform/` and `server/` and the OpenSpec merge gate on every pull request, against an empty disposable PostgreSQL. It uses no secrets and never reaches the live diary. Standard runners are free for public repositories.

- It is one job, it does not run again after the merge, and a new push cancels the previous run.
- The WebKit suites, pictures and motion are slower and run only locally, before a release or when the look may have changed.

## Live server

The address, the names of the services and their settings are in the owner's private archive, not here. What matters for the code:

- The live diary contains private entries. Its original `JOURNAL_SPACE=demo` value selects the browser cache and pending edits queue. Changing it without migrating browser data can strand unsent edits. Preserve the current database, volume, backups and client queues through every upgrade. Never seed this deployment or switch it to an empty database.
- Every push to `main` rebuilds the application, and migrations run on start. Roll back by redeploying the previous build, or with `git revert`. If a version changed data irreversibly, restore a backup into a separate database (see above).
- Local copies are on the `/data` volume, encrypted copies in Cloudflare R2 (see Backups above).
