# Agent guide — Ursa Journal

Read this before working in this folder. It is the handover point between chats and agents: what exists, where it lives, and which rules apply.

The owner speaks Russian in chat. The repository and its specifications (`docs/`) are kept in English, as in Ursa App: code, comments, docs, interface text and commit messages. Russian appears only in fictitious diary entries in demo data, probes and tests (the diary's user writes in Russian; Cyrillic is tested on purpose), and in owner-facing input validation messages.

## What this is

Ursa Journal is a diary: a companion to Ursa App (repo [`UrsaVolans/Ursa-app`](https://github.com/UrsaVolans/Ursa-app), sibling folder `../Ursa-app`), with separate code, database and deployment.

| Layer | Files |
| --- | --- |
| Specifications | [product-spec](docs/product-spec.md) (what and why), [design-spec](docs/design-spec.md) (look and layout), [tech-spec](docs/tech-spec.md) (how it is built), [baseline](docs/baseline.md) (details that must survive the move, and known defects) |
| Live application | [`platform/`](platform/README.md) (TanStack Start, React and Bun, built with [platform/Dockerfile](platform/Dockerfile)); shares the root `journal*.css`, `fonts/`, `frost-sky.webp` and `studies/cloud/` assets |
| Legacy (kept for rollback) | `journal.html`, `journal*.js` and `server/` (kept for at least two weeks of normal use after the switch on 2026-12-22) |

Design probes, mood boards and the history before this repository was opened are in the owner's private archive, see [What stays out](#what-stays-out-of-this-repository).

## Status (2026-12-27)

This section holds only what is true now. Replace lines, do not add a diary of changes; finished work goes to [docs/archive/history.md](docs/archive/history.md) in a line or two.

- **Live:** the owner uses a private deployment as a personal diary, behind one password over HTTPS. Never test, seed, reset or replace its database. `JOURNAL_SPACE=demo` there is a legacy value that selects the browser cache and outbox keys; do not change it.
- **Released:** three themes (Basic by default, Frosted Light, Cloud) on the Ursa stack in `platform/`, live since 2026-12-22. Legacy `journal.html` and `server/` remain for rollback until at least two weeks of normal use.
- **Postponed by the owner:** the public demo and access for other people.
- **Not yet confirmed in detail on real devices:** record the per-device checklist in [baseline §8](docs/baseline.md#8-on-the-owners-devices) (safe areas, iPad status bar blur, keyboard, touch selection).

### Open tasks

1. Record real-device check results in [baseline §8](docs/baseline.md#8-on-the-owners-devices) as the owner uses the diary on iPhone, iPad and computer.
2. Remove legacy `journal.html`, `journal*.js` and `server/` in a separate PR after at least two weeks of normal use (earliest 2027-01-05).

## Documentation

The rules follow Ursa App. They exist because specifications drifted from the code within a day.

- **One place per fact.** Values live in the code, columns in `schema.ts`, commands in `server/README.md`, task status in GitHub Issues. Link to them instead of copying.
- **Describe what works now.** Mark everything else *Planned*, beside the feature it extends.
- **Replace in place.** When a decision changes, rewrite the old text everywhere it appears. Do not add a newer paragraph next to it. Retired context goes to `docs/archive/history.md`, which nobody needs to read for a task.
- **Same PR.** A change in behaviour, look, data or deployment updates the matching specification in the same PR. An owner's decision is recorded at once.
- **Before a release** read the touched section beside the running diary. A test cannot tell whether a sentence is true.
- **No extra files in `docs/`.** `bun run check` verifies links, the list of allowed files, and that API paths, tables, environment variables and sky names match the code.

## Planning changes (OpenSpec)

An issue that changes what the diary does or how it looks gets exactly one [OpenSpec](https://github.com/Fission-AI/OpenSpec) change, in the same branch and PR as the code. Fixes and chores get none.

1. `/openspec-propose` writes `openspec/changes/<name>/`: why, what changes, design and tasks. Add `x-issue: <n>` to its `.openspec.yaml`. The owner reads the plan before any code, and code starts when it has no open question.
2. `/openspec-apply-change` carries out the tasks. If the plan changes on the way, correct it with `/openspec-update-change`.
3. `/openspec-archive-change` is the PR's last commit, after the owner has seen the result. It merges the scenarios into `openspec/specs/`. Never leave an unarchived change on `main` or defer archiving to a follow-up PR.

`/openspec-explore` helps to think an idea through first.

- **`docs/` stays the source of truth.** `openspec/specs/` adds checkable scenarios and grows change by change; existing specifications are not converted in bulk. If the two differ, `docs/` is right and the scenario is corrected in the same PR.
- **Rules for every plan** are in [openspec/config.yaml](openspec/config.yaml).
- **Checks**, run in `platform/`. `bun run check:specs` (part of `bun run check`) runs the strict validation, checks that archived changes have no open tasks, that every change names its issue in `x-issue`, and that `CLAUDE.md` and the skill links are intact. `bun run check:specs:ci` also fails while an unarchived change remains in `openspec/changes/`: run it before the merge. GitHub runs both, with `bun run check` of `platform/` and `server/`, on every pull request ([.github/workflows/check.yml](.github/workflows/check.yml)); merge only when it is green. The WebKit suites run only locally.
- **The CLI** is pinned in `platform/package.json`: run `bun install` there first. `.claude/settings.json` puts `tooling/bin` on `PATH` for Claude Code; elsewhere run `./tooling/bin/openspec`.
- **Skills** live in `.agents/skills/`; `.claude/skills/` and `.grok/skills/` link to them. `CLAUDE.md` links to `AGENTS.md`, so Claude Code loads these rules by itself. They are generated: after upgrading the CLI run `./tooling/bin/openspec update` and commit the result instead of editing them.

## What stays out of this repository

This repository is public, and so are its issues, pull requests, comments and check logs. A deleted comment may already have been read or sent by email.

| What | Where it belongs |
| --- | --- |
| Mood boards, third-party images, briefs, prompts, design probes, drafts | The owner's private archive (repo `ursa-journal-archive`) or a local folder |
| Address of the live diary, names and settings of its hosting | The private archive |
| Discussion, doubts and personal reasons behind a decision | Chat or the private archive. Here only the decision, in `docs/` |
| Real entries, photographs and screenshots of the live diary | Nowhere outside the diary and its backups; not in the archive either |
| Passwords, keys, tokens | Hosting settings and the owner's password manager |

- Pictures for a pull request show fictitious entries only.
- Every image in the repository is made for this project. `server/test/public.test.ts` (part of `bun run check`) lists the images allowed and refuses personal paths, email addresses and the live address.
- Say "the owner", never a name.

## Deployment

- **Every push to `main` redeploys the live diary.** Nobody pushes to `main` directly. Run `bun run check` (in `platform/` and `server/`) before a merge.
- Image: `platform/Dockerfile`, context `.` (it needs shared stylesheets, fonts and sky assets from the root). Details: [tech-spec §9.2](docs/tech-spec.md#92-deployment). Environment variables: [tech-spec §9.3](docs/tech-spec.md#93-runtime-environment-variables).
- Rollback: redeploy the previous build, or `git revert` and merge. Restore steps: [server/README.md](server/README.md#restore).

## Rules

- **One editor.** Do not build a second editor or separate product logic in `server/`. The port in `platform/` replaces the current one. The UI writes through the storage contract in [docs/tech-spec.md](docs/tech-spec.md). Contract changes are agreed explicitly and recorded there.
- **Secrets** never go into the repo, chat or logs. Local `.env` files are git-ignored; deployed values are set in the hosting settings. To get a secret from the owner, use a secure form, not chat.
- **Privacy:** no diary text, tokens or photos in logs or third-party telemetry; no public links to attachments; no open registration.
- **Real entries** never go into the repo. Demo and tests use fictitious examples only.
- **Ursa App production** is off limits: no access to its data, database or settings from this project.
- **Owner approval** is needed for: deleting databases, volumes, servers or repos; changing server security; paid plans; adding GitHub Actions jobs or triggers beyond the approved check ([server/README.md](server/README.md#github-checks)).
- **Workflow:** work from a GitHub issue on a feature branch. Show the owner the result before opening a PR. Merge after review. A merge to `main` deploys the personal diary.

## Where to look

- Running, tests, backups, restore, updates: [server/README.md](server/README.md).
- Legacy server code, carried over to `platform/src/server/`: `server/src/` (`app.ts` routes and security, `records.ts` sync and conflicts, `backup.ts`, `offsite.ts`, `auth.ts`, `db/schema.ts`). Migrations: `server/drizzle/`, generated with `bun run db:generate`.
- Legacy interface: `journal.html` (sheet, feed, topics, Marginalia), `journal.js` (header, tools, filters, collections, Connections), `journal-sync.js` (bridge to the server). The other `journal-*.js` files are named after what they draw.
- Browser adapter: `server/public/journal-store.js`, anchors: `server/public/anchors.js`.
- Application: [platform/README.md](platform/README.md). A fix in `server/` is carried over there in the same PR; `bun run check` in `platform/` names what is missing.
- Tests: `server/test/`. Run `bun run check`, `bun run test:e2e`, `bun run test:webkit` and `bun run test:baseline` in sequence; `bun run test:pictures` and `bun run test:motion` when the look or motion may have changed. They use disposable local servers and databases and refuse `JOURNAL_URL`.

## Licences

The project itself has no licence yet: the code can be read, but not reused. Choosing one is the owner's decision. Third-party work and its licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md); add to it in the same PR as the work.
