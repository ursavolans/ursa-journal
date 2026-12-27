# Technical Specification — Ursa Journal

> **About this document**
> Authoritative specification of **how** Ursa Journal is built and operated. It describes the live diary. Anything not built yet is marked *Planned*.
> - What the diary does and why: [product-spec.md](product-spec.md). Look and layout: [design-spec.md](design-spec.md).
> - Running, backups, restore and deployment step by step: [server/README.md](../server/README.md).
> - Columns, types and indexes: [server/src/db/schema.ts](../server/src/db/schema.ts). Task status: GitHub Issues.

## 1. Current State vs Target Architecture

- **Live diary (today):** full-stack **TanStack Start** application in [`platform/`](../platform/README.md) (React, Bun, Drizzle, PostgreSQL 18 `journal` schema, disk attachments on `/data`, encrypted Cloudflare R2 backups), deployed via [platform/Dockerfile](../platform/Dockerfile) since 2026-12-22. `JOURNAL_SPACE=demo` is only a legacy label that selects browser storage keys.
- **Live editor:** **Tiptap** rich-text editor in `platform/` (headings, lists, blockquotes, bold, italic, straight underline and links stored in `doc.tiptap`; canonical plain text kept in `entries.text` for search, Overview, Marginalia, MCP and anchor rebasing; legacy `doc.ursa` entries convert automatically on open). Marks, wavy underlines and highlights are drawn over the editor.
- **Legacy (`journal.html` and `server/`):** kept in the repository for rollback until at least two weeks of normal use after the switch (Section 10.3).

## 2. Stack

| Layer | Live | `platform/`, as in Ursa App |
| --- | --- | --- |
| Interface | Static HTML, CSS and JavaScript without a build step | **TanStack Start** (React, TanStack Router) with **Vite**. TanStack Query is not used: the browser store already keeps, sends and refreshes records |
| Server | **Bun** with `Bun.serve` | **Bun**; screens and `/api/*` in one application |
| Database | **PostgreSQL 18**, schema `journal`, own role | The same database |
| Schema and validation | **Drizzle** with generated migrations, **Zod** strict objects | The same, one migration history |
| Text editor | `<textarea>` with marks drawn over it | **Tiptap** (`doc.tiptap` ProseMirror JSON + canonical `entries.text`), with marks and wavy underlines drawn over it |
| Styling | Plain CSS; token files for Frosted Light and Cloud | The same stylesheets, read from the repository root until the switch, so the two looks cannot drift apart. **Tailwind CSS** with tokens and **shadcn/ui** are *planned* for components designed after it |
| Fonts | Local WOFF2 files | The same files |
| Checks | `tsc`, `bun test`, Playwright WebKit | The same plus **oxlint**, **oxfmt**, `bun audit` and **OpenSpec** validation of [planned changes](../AGENTS.md#planning-changes-openspec) |
| Local work | DBngin and Bun, no Docker | The same |

Versions are pinned in `package.json`, the lockfile and the Dockerfile, not here.

### 2.1 Isolation from Ursa App

- Separate repository, deployment container, secrets, password and database.
- Dedicated PostgreSQL schema **`journal`** with its own migrations table and role — never touches Ursa App's `ursa` schema, data, or settings.
- Designed so that if both apps later share one PostgreSQL server instance, the `journal` schema and migrations move over unchanged with zero naming collisions.
- **No premature shared package:** code stays independent in this repository until cross-app features (such as sending `□ Task` items to Ursa App) are scheduled.

### 2.2 Layout of `platform/`

It follows `../Ursa-app/platform/`.

| Folder | Holds | Comes from |
| --- | --- | --- |
| `src/routes/` | The page. The browser draws it from its own copy of the diary; the server sends only the shell | `journal.html` |
| `src/components/` | `app.tsx` (the page), `sheet.tsx` with `surface.ts` (text, topics, marks and their measuring), `margin.tsx`, `palette.tsx`, `panels.tsx` (the dialog), `frame.tsx` (header, dock, saving), `air.tsx` (skies and lake), `feed.tsx`, `memories.tsx` (Overview), `reading.tsx` (Topics, Marginalia, Collections, Connections) | `journal.html`, `journal*.js` |
| `src/data/` | `journal-store.ts` (outbox, live updates, conflicts), `journal.ts` (entries as the screens hold them, and what to send), `diary.ts` (what is on the screen and every action), `display.ts` (appearance on this device) | `server/public/journal-store.js`, `journal-sync.js`, `journal.html` |
| `src/lib/` | Pure functions: anchors, text, signs, icons, the lake, phrases for Overview (`memories.ts`) | `server/public/anchors.js`, `journal*.js` |
| `src/server/` | `http.ts` (sign-in, headers, `/api/*`), `diary.ts` (the data-access layer), sessions, records, backups, `runtime.ts` (settings and scheduled backups) | `server/src/` |
| `src/db/`, `drizzle/`, `prod/` | Schema, migrations, production start | `server/src/db/`, `server/drizzle/`, `server/scripts/` |
| `src/styles/` | `live.css`, the list of the live stylesheets, and `page.css`, the copy of the styles inside `journal.html` | `journal.html` |
| `test/`, `e2e/` | Server, store and interchange tests; the built app in WebKit. The baseline of `server/test/baseline/` runs against this version with `--next` | `server/test/` |

**How the sheet draws.** Entries are plain objects changed in place; the page follows a version number (`Diary.draw()`), and parts that need no measuring (saving state, the highlighted passage) follow their own values. The text fields keep their own text, caret and undo history: React never sets their value while a person types. Everything that depends on where words stand is placed in the same frame, after an invisible copy of the text has been measured. Element ids and classes are those of the live diary, because the stylesheets and the baseline are shared.

## 3. Relational Data Schema (`journal` Schema)

All domain tables live in PostgreSQL schema `journal` with global monotonic sequence `journal.change_seq`.

### 3.1 Universal Columns

Every synced table includes:

| Column | Type | Purpose |
| --- | --- | --- |
| `id` | `text` PK | Client-generated stable ID (or deterministic composite ID for join rows) |
| `version` | `integer` not null | Optimistic concurrency version incremented on each accepted write |
| `created_at` | `timestamptz` not null | Record creation timestamp (server-recorded) |
| `updated_at` | `timestamptz` not null | Last edit timestamp |
| `deleted_at` | `timestamptz` null | Soft deletion mark; deleted rows remain in DB, backups, and exports |
| `seq` | `bigint` not null | Global change number from `journal.change_seq` for incremental `/api/changes` |

All mutations acquiring `seq` run inside a transaction holding `pg_advisory_xact_lock(424242)` so sequence numbers never commit out of order relative to concurrent readers.

### 3.2 Domain Tables

| Table | Record `type` | Key Columns & Constraints | Notes |
| --- | --- | --- | --- |
| `entries` | `entry` | `written_at`, `tz` (IANA), `local_date` (`YYYY-MM-DD`), `local_time` (`HH:MM`), `kind` (null / `"dream"`), `title` (≤500), `text` (≤2 MB canonical plain text), `doc` (`jsonb`, passage formatting in `doc.ursa`), `meta` (`jsonb`: `keep`, `photoLayout`). Indexes: `seq`, `local_date`. | `written_at`/`tz`/`local_date`/`local_time` preserve original writing moment; never overwritten on edit. No 04:00 rollover. |
| `topics` | `topic` | `name` (≤200), `name_key` (normalized), `merged_into` (nullable). Partial unique index on `name_key WHERE deleted_at IS NULL`. Index: `seq`. | `topicKey(name) = name.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru")`. Duplicate creation returns `status: "exists"` with existing topic. |
| `entry_topics` | `entryTopic` | Deterministic ID `${entryId}~${topicId}`. `entry_id` FK, `topic_id` FK, `pos` (`int ≥ 0`). Indexes: `seq`, `entry_id`. | Applies to entire entry while remembering text offset where it was added. |
| `fragments` | `fragment` | `entry_id` FK, `start`, `end`, `quote` (≤200 KB), `prefix` (≤200), `suffix` (≤200), `signs` (`text[]`, subset of `["☆","✧","□","↗","?"]`, max 5), `color` (≤40), `underline` (`bool`), `detached` (`bool`). Indexes: `seq`, `entry_id`. | One range = one fragment holding all merged marks. `detached = true` preserves comments/links if the passage disappears from text. |
| `comments` | `comment` | `fragment_id` FK, `written_at`, `tz`, `text` (≤100 KB). Indexes: `seq`, `fragment_id`. | Shared history across entry, `Marginalia`, and `Collections`. |
| `links` | `link` | Deterministic ID `${fragmentId}~${targetEntryId}`. `fragment_id` FK, `source_entry_id` FK, `target_entry_id` FK, `continuation` (`bool`). Indexes: `seq`, `target_entry_id`. | Cycles and repeat saves never duplicate records or entries. Backlinks query `target_entry_id`. |
| `collections` | `collection` | `name` (≤200), `sort_key` (≤64). Index: `seq`. | Manual ordered collections. |
| `collection_items` | `collectionItem` | Deterministic ID `${collectionId}~${entryId}~${fragmentId ?? "-"}`. `collection_id` FK, `entry_id` FK, `fragment_id` FK (nullable), `sort_key` (≤64). Index: `seq`. | Reference to original only; deletion never affects entry, fragment, comments, or links. |
| `attachments` | `attachment` | `entry_id` FK (nullable), `mime` (`jpeg`/`png`/`webp`/`heic`/`gif`), `bytes` (1..25 MB), `sha256` (64 hex), `width`, `height`, `uploaded` (`bool`). Index: `seq`. | An entry can hold multiple photographs; the lead photo's layout is in `entries.meta.photoLayout` and additional photos' layouts in `entries.meta.photoLayouts`. Bytes stay on disk under `DATA_DIR/attachments/`, never in public folders or the database. |
| `settings` | `setting` | `value` (`jsonb`). Index: `seq`. | Explicit persisted defaults only (e.g. `default-filter`). Temporary UI state never written here. |
| `conflicts` | `conflict` | `record_type`, `record_id`, `base_version`, `server_version`, `theirs` (`jsonb`), `device`, `resolved_at`. Index: `seq`. | Stores rejected concurrent version until the owner resolves or merges. |
| `mutations` | — | `id` PK (`mid`), `result` (`jsonb`), `created_at`. | Idempotency log: retried mutations replay the original response without re-applying. |
| `sessions` | — | `token_hash` PK, `created_at`, `expires_at`, `device`. | Stores `HMAC-SHA256(token, JOURNAL_PASSWORD)` only — never raw tokens. |
| `mcp_tokens` | — | `id` PK, `label`, `token_hash` unique, `created_at`, `last_used_at`, `revoked_at`. | Read-only bearer tokens for AI agents (`/mcp`). Stores `HMAC-SHA256(token, JOURNAL_PASSWORD)` only; checked for revocation on every request. |
| `mcp_reads` | — | `id` PK, `token_id` FK (`mcp_tokens`), `tool`, `summary`, `created_at`. Index: `created_at`. | In-app read log for `/mcp`: records tool name and non-content summary only — never diary text or search queries. |

### 3.3 Validation and Dependency Order

- Every API record payload is validated by `z.strictObject(...)`: unknown fields are rejected immediately with `status: "invalid"`, surfacing UI/server contract mismatches at once.
- Record IDs match `/^[A-Za-z0-9_-]{1,64}$/` (deterministic join IDs allow `~`, up to 200 chars); mutation IDs (`mid`) match `/^[A-Za-z0-9_.:-]{8,100}$/`.
- Batch dependency ordering (`typeOrder`): `entry`, `topic`, `collection`, `setting`, `attachment`, `entryTopic`, `fragment`, `comment`, `link`, `collectionItem`, `conflict`.

## 4. Text, Marks and Anchors

1. **Plain text stays canonical.** `entries.text` holds the plain text of the entry for search, Overview, Marginalia, MCP and anchor rebasing. Rich formatting (headings, lists, blockquotes, bold, italic, straight underline and web links) is stored in `doc.tiptap`; legacy `doc.ursa` entries are converted on open. If `doc.tiptap` cannot be read or does not match `entries.text`, the editor is filled from the text. Reading views take formatting from `doc.tiptap` (`formatsOf` in `platform/src/lib/tiptap-doc.ts`). Photographs take no characters in the text.
2. **UTF-16 offsets:** fragment `start`/`end` and `entryTopic.pos` index `text` as JavaScript string positions. Cyrillic, emoji and line breaks are tested.
3. **Pure anchor functions** ([server/public/anchors.js](../server/public/anchors.js)):
   - `makeAnchor(text, start, end)` → `{ start, end, quote, prefix, suffix }` (`CONTEXT = 32` chars on each side).
   - `diffSpan(oldText, newText)` → `{ from, oldTo, newTo }`.
   - `rebase(oldText, newText, anchors)` → shifts/grows/shrinks anchors across one edit; returns `removed: true` when the entire marked passage is deleted.
   - `reanchor(text, anchor)` → verifies exact offset first, then searches quote matches scored by longest matching prefix/suffix context and nearest offset.
   - `rebasePos(oldText, newText, pos)` → shifts left-margin topic anchors cleanly.
4. **Atomic edits:** every text change that moves anchors sends `entry` + updated `fragment`/`entryTopic` records in one `atomic: true` sync batch. If a removed fragment has comments or links, it is updated with `detached: true` instead of deleted so history survives.

## 5. Client Data Layer, Sync Protocol, SSE, and Conflicts

Losing a paragraph or overwriting text being typed is unacceptable, so the client keeps every edit until the server confirms it. The storage contract is implemented by [journal-store.js](../server/public/journal-store.js); [journal-sync.js](../journal-sync.js) connects the interface to it.

### 5.1 Write Path and Local Outbox

- Every edit immediately writes into a persistent **localStorage outbox** (`ursa-journal-server:*` keys — never overlapping probe keys) with a unique `mid`.
- The adapter batches queued mutations and sends `POST /api/sync` after **~300 ms** (up to 50 independent edits at a time, or one atomic group; the server accepts 500). The UI never adds its own debounce on top of the adapter, preventing last-word loss on reload.
- **`Saved`** is shown **only** after the server confirms every queued mutation.
- On network drop or reload, unsent mutations stay in the localStorage outbox and replay with the same `mid`; the server returns the stored `mutations` result with zero duplicates.
- Sending on tab close (`beforeunload`/`sendBeacon`) is never relied upon.
- If localStorage writes fail (private mode, blocked storage, embedded viewer), `localSaving` becomes `false` and the UI surfaces a persistent warning with **`Copy all`** (`unsavedText()`).

### 5.2 Live Sync and Change Delivery

- Opening reads the cache on the device, then `GET /api/changes?since=<lastSeq>` (1000 rows per page).
- Authenticated **SSE stream (`GET /api/events`)** sends only `event: head` with `{"head": <seq>}` (never diary content), `retry: 3000`, `: ping` every 15 s, and `X-Accel-Buffering: no`.
- On receiving a higher `head`, the client fetches `GET /api/changes?since=<lastSeq>`, merges remote records, and notifies subscribers with `origin: "remote"`.
- **Active-input protection:** the editor never overwrites a record currently marked `pending` or `held`.

### 5.3 Conflicts, Protected Deletes, and Topic Merges

- **Conflicts:** if `base !== server.version`, the server leaves its current record intact, inserts a `conflicts` record containing `theirs`, and returns `status: "conflict"`. The client keeps the owner's local version visible (`held: true`), appends further typing to it, and resolves it with `"mine"`, `"theirs"` or `{ text: merged }`. The interface offers the first two; joining the texts is *planned*.
- **Protected deletes:** `delete` without `confirm: true` returns `status: "protected"` with dependent counts (e.g. `{ comment: 2, link: 1, attachment: 1 }`). Only confirmed deletion (`confirm: true`) sets `deleted_at`.
- **Topic merge:** `op: "merge"` with `into: targetTopicId` atomically re-points `entry_topics` (avoiding duplicates via deterministic IDs), marks `merged_into`, and soft-deletes the source topic.

### 5.4 HTTP API Surface

| Method & Path | Auth | Behavior |
| --- | --- | --- |
| `GET /healthz` | Public | Returns `200 ok` (`Cache-Control: no-store`) for container healthcheck |
| `GET /login`, `POST /login` | Public | Password form & session creation (same-origin + `LoginGuard`) |
| `POST /logout` | Session | Deletes calling session, clears cookie, closes that token's SSE streams |
| `POST /logout-all` | Session | Deletes all sessions, closes every active SSE stream |
| `GET /api/info` | Session | `{ space, build, lastBackup, offsite }` (no secrets) |
| `GET /api/changes?since=N` | Session | Up to 1000 changed records (including soft-deleted) + `head` |
| `POST /api/sync` | Session + CSRF | Applies batch of up to 500 mutations (`atomic` supported) |
| `GET /api/events` | Session | SSE stream emitting `{ head }` sequence updates only |
| `PUT /api/attachments/:id/content` | Session + CSRF | Uploads photo bytes (atomic `.part` → rename, SHA-256 idempotent) |
| `GET /api/attachments/:id/content` | Session | Streams photo bytes (`ETag`, `304`, `Cache-Control: private, no-cache`) |
| `GET /api/export` | Session | Downloads full `ursa-journal-YYYY-MM-DD.tar` (`journal.json` + `attachments/`) |
| `POST /api/backup` | Session + CSRF | Triggers immediate local backup + encrypted R2 upload |
| `GET /api/mcp/tokens`, `POST /api/mcp/tokens`, `DELETE /api/mcp/tokens/:id` | Session (+ CSRF on writes) | Lists agent tokens and recent read log; creates a read-only bearer token (shown once); revokes a token immediately |
| `POST /mcp` | Bearer token (`mcp_tokens`) | Read-only Streamable HTTP JSON-RPC 2.0 MCP server (`list_entries`, `search_entries`, `get_entry`, `list_topics`, `list_marginalia`, `list_collections`); checks revocation on every request and logs non-content summaries to `mcp_reads` |

Static files, all but the sign-in page behind the session: `/` and the interface files, `/_journal/*` for the adapter and the technical sync check page.

## 6. Photo Storage and Attachment Delivery

- The browser scales a photo to at most 1200 px on its long side and sends a JPEG (quality 0.85). Uploading needs a connection.
- Server validates `Content-Type` allowlist (`image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/gif`), enforces `25 MB` max size, computes `sha256`, writes bytes atomically to `DATA_DIR/attachments/<id>` via `<id>.part` + `rename`, and records metadata inside the serialized `change_seq` transaction.
- Retrying an upload with the same `id` and matching `sha256` returns `200 ok` with the existing record; mismatched bytes return `409`.
- Photos are **never** served from public static directories; every `GET` verifies the owner session cookie and returns `Cache-Control: private, no-cache` and `Content-Disposition: inline`.

## 7. Security and Privacy

- **Password & session tokens:** single owner password in `JOURNAL_PASSWORD` (≥ 12 chars, env-only, compared via `timingSafeEqual(sha256(a), sha256(b))`). Random 32-byte base64url session token in cookie `journal_session` (`HttpOnly; SameSite=Lax; Secure` on HTTPS, 180-day TTL). The database stores `HMAC-SHA256(token, JOURNAL_PASSWORD)`, so rotating `JOURNAL_PASSWORD` instantly invalidates all existing sessions.
- **Brute-force protection:** `LoginGuard` locks an IP for 15 minutes after 5 consecutive failed logins. Behind a reverse proxy (`TRUST_PROXY=1`), reads the **last** entry in `X-Forwarded-For` (never spoofable earlier entries).
- **CSRF protection:** every non-GET/HEAD request checks `sameOrigin`; `/api/*` writes additionally require `X-Journal-Client: 1`.
- **Security headers:** strict CSP (`default-src 'self'`, no third-party origins, `frame-ancestors 'none'`, `object-src 'none'`, `img-src 'self' data: blob:`, `connect-src 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Strict-Transport-Security: max-age=31536000` (over HTTPS), and `Cache-Control: no-store` on authenticated API/HTML/SSE responses.
- **Zero-content logging:** server logs record method, path, status, duration, and error class/code only — **never** diary text, titles, quotes, comments, cookies, passwords, tokens, or request bodies.
- **Space isolation:** `demo` and `personal` spaces never share a database, data volume, or backup directory.

## 8. Backups, Encrypted Off-Site Storage, Export, and Restore

1. **Local backups:** run on start if older than `BACKUP_EVERY_HOURS` (default `24`) and daily thereafter, keeping `BACKUP_KEEP` (default `14`) snapshots in `BACKUP_DIR/journal-YYYYMMDD-HHMMSS/`. Each snapshot contains `journal.json` (all records including soft-deleted rows), `attachments/`, and checksummed `manifest.json`, written atomically before moving to its final directory name.
2. **Encrypted off-site backups (Cloudflare R2):** uploaded immediately after each local backup (plus hourly catch-up for unsynced local snapshots) to one private bucket.
   - Encrypted **on the server before upload** using **AES-256-GCM** with a key derived via **scrypt** from `BACKUP_PASSPHRASE` (stored in the hosting settings and the owner's password manager). Cloudflare stores only opaque ciphertext.
   - Layout: `backups/journal-<stamp>.enc` (records + manifest) and content-addressed `photos/<hmac>.enc` (uploaded once, shared across snapshots).
   - Retention keeps the newest 14 copies and prunes unreferenced encrypted photos.
   - `/api/info` exposes `offsite` status (`lastSync`, `latest`, last `error`) without secrets.
   - Off-site R2 restore was verified end-to-end on 2026-12-21 against the live server.
3. **Full owner export:** `GET /api/export` downloads a `.tar` containing `journal.json` and all uploaded attachment files.
4. **Restore safety:** `scripts/restore.ts` restores **only into an empty database**, applies migrations, loads records + photos, and verifies every row count and SHA-256 checksum against the manifest. Use `scripts/offsite.ts list` and `scripts/offsite.ts fetch latest <dir>` to pull and decrypt from R2.

## 9. Local Setup, Testing, CI, and Deployment

### 9.1 Local Development (No Docker)

- Prerequisites: **DBngin** (PostgreSQL 18 on port `5432`) and **Bun**.
- Separate databases: `ursa_journal` (personal), `ursa_journal_demo` (demo), `ursa_journal_test` (automated tests). `platform/` has its own `ursa_journal_platform_*` databases.
- Commands are in [server/README.md](../server/README.md): `bun run check`, `bun run test:e2e` and `bun run test:webkit`, run one after another.
- `bun run check` also compares the documentation with the code, see Section 9.4.

### 9.2 Deployment

- **Host:** a self-hosted deployment platform on a VPS. HTTPS terminates at the reverse proxy (`X-Forwarded-Proto: https`, appended `X-Forwarded-For`). The address and settings are not kept in this repository.
- **Database:** a dedicated PostgreSQL 18, own volume, private network only.
- **App:** built from branch `main` on every push — **never merge half-done work**; verify `bun run check` first.
  - Image: [platform/Dockerfile](../platform/Dockerfile) on `oven/bun`, runs as non-root `bun`, mounts a persistent volume at `/data`, exposes `4400`, `HEALTHCHECK` against `/healthz`, applies migrations, then starts the server. (Legacy [server/Dockerfile](../server/Dockerfile) remains for rollback during the two-week window.)
- **Rollback:** redeploy the previous build or `git revert` and merge. If a migration changed data irreversibly, restore the pre-upgrade backup into a fresh DB and switch `DATABASE_URL`/`DATA_DIR`.

### 9.3 Runtime Environment Variables

Values live **only** in the hosting's runtime environment or git-ignored local `.env` files — never in the repository, Docker build args, logs, or chat.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for the `journal` database/role |
| `JOURNAL_PASSWORD` | Single-owner sign-in password (≥ 12 chars); rotating invalidates all sessions |
| `JOURNAL_SPACE` | Space label (`demo` or `personal`); displayed subtly when non-personal |
| `JOURNAL_LOCAL_ONLY` | Set to `1` to serve a local-only instance (no database, no login, no server storage; all data stays in the visitor's browser with local backup/restore) |
| `DATA_DIR` | Persistent attachment directory (in container: `/data/files`) |
| `BACKUP_DIR` | Local backup directory (in container: `/data/backups`) |
| `BACKUP_EVERY_HOURS` | Local backup interval (default `24`) |
| `BACKUP_KEEP` | Snapshots retained locally and in R2 (default `14`) |
| `PORT`, `HOST` | Address the server listens on (port `4400` by default) |
| `UI_DIR` | Folder with the interface files (set in the image) |
| `TRUST_PROXY` | Set to `1` behind a reverse proxy |
| `BUILD_ID` | Build identifier exposed at `/api/info` |
| `S3_ENDPOINT`, `S3_BUCKET` | Cloudflare R2 endpoint (no bucket path) and bucket |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Scoped R2 Object Read & Write token for this single bucket |
| `BACKUP_PASSPHRASE` | Server-side AES-256-GCM encryption passphrase (also stored in password manager) |

### 9.4 Workflow and Checks

- **Issue, branch, owner review, PR.** A merge to `main` deploys the live diary. Rules: [AGENTS.md](../AGENTS.md).
- **Documentation check** ([server/test/docs.test.ts](../server/test/docs.test.ts), part of `bun run check`): links and headings in every Markdown file, the list of files allowed in `docs/`, and agreement between this document and the code on API paths, tables and environment variables, and between the design specification and the code on the names of skies.
- **Public repository check** ([server/test/public.test.ts](../server/test/public.test.ts), part of `bun run check`): only known images, and no personal paths, email addresses or live address.
- **GitHub check** ([check.yml](../.github/workflows/check.yml)): `bun run check` in `platform/` and `server/` and the OpenSpec merge gate, on every pull request. Limits and further options: [server/README.md](../server/README.md#github-checks).

## 10. Migration Plan: Live Diary → `platform/`

Agreed with the owner on 2026-12-22. This replaces the earlier plan, which added new features during the move and ended with an empty diary.

### 10.1 Rules

- **Documents move with the code.** Each stage updates these specifications in the same PR.
- **Move only what exists.** No new features, redesign or wording changes until the switch is done. Improvements noticed on the way go into separate issues.
- **The live diary stays in use** and unchanged by this work until M4. Meanwhile the old interface receives fixes only. Every fix updates the baseline (M0).
- **A fix in `server/` is carried over to `platform/` in the same PR.** `platform/test/ported.test.ts` names every file that changed without it. A schema change starts in `server/`, and both keep the same migration files.
- **Proven code is carried over, not rewritten:** `server/src/` (records, sync, attachments, backups, off-site copies, sessions), `anchors.js` and `journal-store.js`, together with their tests.
- **One owner for now.** Accounts are not part of this work. All reads and writes go through one data-access layer that receives the diary it works on, so that an owner can be added later without touching the screens. The same layer will serve AI agents (MCP, Section 11). No unused columns are added in advance.
- **Development and tests use fictitious data only,** on disposable local databases.

### 10.2 Stages

Each stage has its own issue, branch and owner review. `platform/` can be merged to `main` before the switch because the live build uses `server/Dockerfile`, which does not copy it.

1. **M0 — Baseline of the live diary** (before any rewrite)
   - A list of polished details in [baseline.md](baseline.md): what is expected, in which theme and on which device, and how it is checked (behaviour test, reference picture or real device). Sources: the Status section of `AGENTS.md`, [design-spec](design-spec.md), closed issues and the current code.
   - Behaviour tests for listed details that have none. They select by role, label or stable `data-*` attributes where possible, so that the same tests can run against both versions.
   - Pictures in WebKit with a fixed date, fictitious entries and motion at rest: Basic, Frosted Light and Cloud, light and dark, on iPhone, iPad (both orientations) and desktop. Blank sheet, entry with marks, entry with a photo, feed and Overview are drawn in every combination; the other screens in the three light looks on iPhone and landscape iPad; each Cloud sky on the sheet of both.
   - The reference is a git revision drawn again on the same machine, not stored images: a picture depends on the engine and fonts that drew it. Once the owner accepts the list, that revision gets a git tag.
   - A score of the motion, compared in the same way: what moves at each moment, its duration, easing and values. The owner named the living light and soft animations among what matters most.
   - A short list for the owner's devices: status bar and its blur, safe areas, keyboard, touch selection and the installed app.
   - *Done when* the suite passes twice in a row on the live code and the owner has read the list and added what is missing.
2. **M1 — Foundation** (done)
   - `platform/` scaffold following Ursa App: TanStack Start, Bun, Vite, strict TypeScript, oxlint, oxfmt.
   - Sign-in, security headers, sync API, live updates, photos, export, backups and off-site copies, with the existing server tests passing.
   - Migration history continues from `server/drizzle/` in the same `journal.__drizzle_migrations` table, so an existing database is recognised and nothing is created twice.
   - *Done when* a backup made by the current server restores into `platform/`, and one made by `platform/` restores into the current server, with every record and photo matching.
3. **M2 — Sheet and editor** (done)
   - The textarea editor with marks, topics, comments, links, photo, margin notes, Focus, conflicts and the storage warning, in Basic, Frosted Light and Cloud, with the header, the dock and Appearance. The feed is a plain list that leads to entries. Places that belong to M3 open a short notice.
   - *Done when* the sheet's behaviour tests pass and every difference from its reference pictures is either fixed or accepted by the owner.
4. **M3 — Reading views** (done)
   - Feed, search, filters, Overview with Shuffle, calendar, Marginalia, Topics, Collections, Connections and Menu.
   - *Done when* the whole baseline passes in the same way.
5. **M4 — Rehearsal and switch** (done)
   - Rehearsal on an isolated restored backup, never on the live database. It holds real entries, so it stays local, outside the repository, and is deleted afterwards with the owner's knowledge.
   - Owner checks on a real iPhone, iPad and computer.
   - The switch itself, only on the owner's word: see 10.3.
   - `journal.html` and `server/` are removed in a separate change after at least two weeks of normal use.

### 10.3 The Switch

- **Before:** every device shows `Saved`; a fresh backup exists on the server and in R2 and passes verification; the previous build is noted for rollback.
- **Stays the same:** domain, database, `/data` volume, `JOURNAL_PASSWORD`, session cookie, `JOURNAL_SPACE` value, the `ursa-journal-server:*` cache and outbox keys and format, and `ursa.display`. This keeps devices signed in, delivers edits still waiting on a device and preserves its themes and entry skies, which exist only in that browser.
- **Change:** the Dockerfile path in the hosting settings moves to `platform/Dockerfile`. Database changes up to the end of the two weeks are additive only.
- **After:** compare record and photo counts with the backup, then check opening, writing and sync on two devices.
- **Rollback:** return the Dockerfile path and redeploy the previous build. It works on the same database because nothing was removed. No restore is needed and entries written in the meantime stay.

### 10.4 After the Switch

Each item is a separate decision for the owner: extended constellations, a public demo, and accounts for other people. The demo is postponed (owner, 2026-12-22). Multiple photographs per entry, read-only MCP access with an in-app read log and the Tiptap editor were added after the switch.

### 10.5 Main Risks

| Risk | Protection |
| --- | --- |
| Small details lost in the rewrite | M0 before any code; picture comparison at every stage |
| Differences visible only on real devices | Owner's device list; checks in M4 and earlier whenever a stage needs them |
| Typing or marks behave differently in React | The text field keeps its own value while typing; Cyrillic, selection, undo and anchor tests |
| Unsent edits lost at the switch | Same storage keys and format; a test that starts with an outbox written by the old version |
| The move drags on | No new features; stages reviewed one at a time |

## 11. Later (*Planned*)

- **MCP OAuth flow:** `/mcp` currently uses owner-issued read-only bearer tokens with per-request revocation and an in-app read log (`mcp_tokens`, `mcp_reads`). Mirroring Ursa App's Better Auth OAuth flow (`mcp()`, `cimd()`, `jwt()`, DCR fallback) is *planned* if remote OAuth clients need it.
- **Ursa App task bridge / shared PostgreSQL server:** optional migration of `journal` schema onto the shared Postgres instance and structured hand-off of `□ Task` items with back-references.
- **Idempotent archive importer:** import Obsidian vaults and digitized paper diaries preserving original dates, time zones, and provenance with safe repeat runs.
- **Full offline PWA:** Service Worker app shell caching, IndexedDB read cache, and deferred offline photo upload queue.
