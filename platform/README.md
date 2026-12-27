# Ursa Journal · application

The live diary on the Ursa App stack: TanStack Start, React and Bun, deployed via [Dockerfile](Dockerfile). Legacy `journal.html` and [server/](../server/README.md) remain in the repository for rollback for at least two weeks after the switch (2026-12-22); see [tech-spec §10](../docs/tech-spec.md#10-migration-plan-live-diary--platform).

Includes sign-in, storage, sync, live updates, photos, export, backups and off-site copies; the sheet with its editor, margin, themes and skies; and all reading views (feed, search, filters, Overview, calendar, Marginalia, Topics, Collections, Connections and Menu).

## Running on a Mac

Requires Bun and DBngin with PostgreSQL on port 5432. Fictitious data only.

```bash
cd platform
bun install
cp .env.example .env     # set your own JOURNAL_PASSWORD
bun run seed:demo        # creates ursa_journal_platform_demo with fictitious entries
bun run dev              # http://localhost:3001
```

`bun run build && bun run start` runs it as in production, on port 4400. Environment variables are those of the live server ([tech-spec §9.3](../docs/tech-spec.md#93-runtime-environment-variables)), without `UI_DIR`.

## Checks

```bash
(cd ../server && bun install)   # the tests also run the live server's scripts
bun run check                   # lint, format, types, OpenSpec changes, tests
bun run test:e2e                # builds the app and checks it in WebKit and over HTTP
bun run audit
```

They use their own local databases, `ursa_journal_platform_test` and `ursa_journal_platform_restore_test`, created on the first run. Run the two suites one after the other.

- `test/interchange.test.ts`: backups, sealed copies, migrations and unsent browser changes pass between the live server and this one in both directions.
- `test/ported.test.ts`: fails when a file of the live server changes and the fix has not been carried over here. The file explains what to do then. It also keeps the stylesheets the same in both.
- `test/journal.test.ts`: what the screens send, and what stays untouched when they only read.

The polished details are compared with the live diary by its own baseline, on the database of `server/`:

```bash
bun run build
cd ../server
bun run test:baseline --next    # behaviour of the whole diary
bun run test:motion --next      # what moves, for how long and how softly
bun run test:pictures --next    # 196 screens side by side
```

## How a request travels

`prod/server.ts` → `src/start.ts` → `src/server/http.ts`. The HTTP layer answers sign-in, `/api/*` and refusals itself. Pages and built files are given only to a signed-in reader. All reads and writes go through `src/server/diary.ts`, which receives the diary it works on.

The sign-in page keeps its own stylesheet, `public/_journal/login.css`, as in the live diary: it is the only file served without a session.

## How the page works

`src/components/app.tsx` shows one `Diary` object (`src/data/diary.ts`): what is open and everything a person can do. The rest is described in [tech-spec §2.2](../docs/tech-spec.md#22-layout-of-platform).

## Commands

`backup`, `restore`, `verify-backup` and `offsite` work as described in [server/README.md](../server/README.md), run from this folder. A schema change is made in `server/` first (`bun run db:generate` there), then the schema and the migration files are copied here: until the switch both must hold the same history.
