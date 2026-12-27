# Product Specification — Ursa Journal

> **About this document**
> Authoritative specification of **what** Ursa Journal is and **why**. It describes the live diary. Anything not built yet is marked *Planned*.
> - Look, layout and interaction: [design-spec.md](design-spec.md).
> - Architecture, data, sync, backups and the move to the Ursa stack: [tech-spec.md](tech-spec.md).
> - Task status: GitHub Issues. Earlier decisions: [archive/history.md](archive/history.md).

> In the moment it is an imprint of my sensations and thoughts; afterwards it becomes continuity and a constellation of connections.

## 1. Purpose, Audience, and Principles

### 1.1 Purpose

Ursa Journal is a personal diary companion to Ursa App. It lives in its own repository, application, database schema, and deployment so long-form reflection stays quiet and focused while remaining ready to connect with Ursa App later.

- **In the moment:** open straight to a blank sheet and capture a thought, dream, morning page, or snapshot without friction.
- **Afterwards:** revisit marked fragments, follow how a thought evolved across years, trace topics, gather manual collections, and see linked entries as a small star map.
- **Language:** the application interface, documentation, and code are in English; diary entries are written primarily in Russian (with English and mixed text), so Cyrillic typography, selection, anchoring, search, and topic deduplication are first-class requirements.

### 1.2 Core Invariants

- **Blank sheet on opening.** Opening the diary always lands on a blank writing sheet ready from the first keystroke. Date, time, and device time zone appear automatically.
- **Local calendar date.** Entry dates and times use the device's local calendar date, clock time, and IANA time zone at the moment of writing — with **no** 04:00 day rollover.
- **Autosave from the first words.** Entries save automatically into the shared feed from the first words typed. There is no separate "finish" step or mandatory publishing flow.
- **Pause-friendly return.** Returning after days or weeks requires zero catching up, triage, or backlog clearing. A pause mid-thought preserves the quiet screen state.
- **One database, single copy.** Every entry is stored once and read by every view (Feed, Overview, Calendar, Marginalia, Topics, Collections, Connections, Search). Views reference originals rather than copying them.
- **Private single-owner access.** No open registration, no public links to entries or photos, and no third-party telemetry or content logging.

### 1.3 What the Diary Must Not Do

- **No ordinary or smart notebooks.** Notebooks are retired; each entry exists in one copy. Exclusion filters replace "closing a notebook".
- **No mandatory metadata.** Title, type, and topics are always optional.
- **No productivity pressure.** No draft queues, timers, writing streaks, guilt indicators, or word-count goals.
- **No premature taxonomy.** No topic hierarchy, no link kinds or link statuses, and no mark statuses or extra mark categories.
- **No noise over the writing sheet.** No feed scrolling above the blank sheet, no library drawer covering the text while writing, and no non-working placeholder buttons.

## 2. What the Diary Does

### 2.1 Navigation

- **Sheet** returns to the entry being written. **Write** (＋) starts a blank sheet. **Bookmark** (under More on the sheet) lays an entry aside to come back to; it waits in [Overview](#25-reading-journal) and does not move in the feed.
- **Journal** opens the feed. Its sections are Journal, Topics, Marginalia and Collections. Calendar and Connections are reached from Menu in Frosted Light and Cloud, and from Filters in every theme.
- **Back** returns to the same place, filters and scroll position.

### 2.2 Writing (Sheet)

- **One writing mode** for quick notes, morning pages, dreams and long reflections. Several entries on one day are normal.
- **Optional title and type.** The only type is **Dream**. It does not change the editor.
- **Formatting of a selected passage:** rich text (Tiptap) with bold, italic, straight underline, quotes, headings, bullet/numbered lists and web links; palette marks add two highlight colours (Honey and Sky) and a wavy accent underline. The B, I and U of the iPadOS keyboard bar do the same, also before the first letter. The palette stays after formatting, so one passage can take several formats. The feed and Topics show the same formatting. Undo stays within the open entry.
- **Quiet typing:** the surroundings fade while typing and stay quiet during a pause. A deliberate pointer movement, a tap outside or Escape brings them back. **Focus** holds the quiet until Escape or a tap outside the page.
- **Photographs:** an entry may hold one or several photographs (in the text after a chosen paragraph for the lead photo, above the text, or attached below it; three sizes; whole or cropped). Tapping a photograph opens layout options and a full-frame lightbox that preserves the reading position. Photographs added offline are queued locally in IndexedDB and upload automatically when the connection returns.
- **Appearance (Aa):** theme, brightness, background, text size, page width, Agent access (MCP), Import archive, Export / Print (Markdown & PDF) and Sign out everywhere. Look choices belong to the device.
- **Sound:** optional procedural ambient sound (Rain, Wind, Warmth) with its volume, opened from the header beside day and night. It plays on this device until it is switched off or the page closes.

### 2.3 Left Margin: Topics

- A quiet dot opens an inline field with suggestions. A topic can be added, created or removed there.
- **Flat vocabulary:** no hierarchy or limits. Names that differ only in case or spaces are the same topic, including in Cyrillic.
- **A topic belongs to the whole entry** and remembers the paragraph where it was added. An entry may have several.
- **Manual only:** starting an entry while viewing a topic does not assign it.
- **Topics catalogue:** search, entry counts, rename, and merge after confirmation.
- **Related topics** in the feed narrow it to entries that share several topics.

### 2.4 Right Margin: Signs, Comments and Links

- **Five signs**, always with names:
  - `☆` **Revisit**: return to this passage later.
  - `✧` **Insight**: a realisation worth keeping visible.
  - `□` **Task**: a mark only. Sending tasks to Ursa App is *planned*.
  - `↗` **Explore further**: intent to develop the thought, distinct from an existing link.
  - `?` **Question**: an open question to live with.
- **A passage** is any selection, or a paragraph chosen from the margin. It carries one sign, and any of a highlight, underline, comments and links.
- **Up to three marks** stand on one line. When there are more, the third place opens the rest.
- **Dated comments** form one history per passage, shared by the entry, Marginalia and Collections.
- **Links:** a passage can link to an existing entry or continue in a new one, and may have several of both. The target shows the way back to the exact passage. Links have no kinds or statuses, and repeated saves never duplicate them.
- **Safe removal:** removing a sign keeps comments and links. Deleting an entry lists what goes with it and asks first. Editing away a passage with comments, links or a place in a collection asks first, then keeps its discussion on the server as **detached**. Detached passages can be viewed on the entry sheet and in Marginalia.
- *Planned:* several signs on one passage and overlapping selections merged into one passage.

### 2.5 Reading (Journal)

- **Feed:** every entry grouped by month and day, newest first, with its time, signs, photographs, topics and gentle fade clamping on long entries.
- **Search** covers text, titles, topics and comments.
- **Filters:** period (year or month), calendar day or week, Dream, sign, and topics. Marginalia filters by sign chip (with counts) and year, plus detached passages when present.
- **Overview:** each month shows one phrase, chosen from a marked passage or an opening line, one photograph and the entry count. Empty months are skipped. A month opens all its entries by day. **Shuffle** changes the phrases and photographs, including unmarked ones, while dates and order stay. Topic and period carry over between Feed and Overview. **Bookmarks** among the entries shown stand in a row above the months; the bookmark on a card removes it from the row.
- **Calendar:** choose a day, its week or today, with a month grid showing written days (and their Memory Sky in Cloud) plus a year view across every theme.
- **Marginalia:** every signed, commented or linked passage grouped by month (leaving out bare underlines and highlights), shown as a quote beside its margin-pen comments, with a quiet `···` menu to comment, link, collect or edit marks.
- **Practices:** named practices with hideable prompts/questions on the sheet, starter templates, a history of entries per practice, and inclusion in **All except** exclusions.
- **Archive import:** Obsidian Markdown notes (YAML frontmatter) and paper-diary transcripts (`.md` / `.txt` files or folders), preserving original dates and provenance and skipping duplicates on repeated imports.
- **Offline PWA:** installable web app manifest, app-shell service worker caching static assets without caching private API responses, local IndexedDB reading/editing and an offline photo upload queue. When the connection hangs at the start, a device that has opened the diary before stops waiting after a few seconds and opens its own copy; the rest arrives later.
- **All except:** hides Dream, chosen practices or chosen topics without changing entries. **Set as default** saves the choice for every device, **Show all** lifts it for now and **Restore default** returns to it. Temporary changes end when the page reloads. The hidden entries also stay out of the week, calendar, Overview, Marginalia and neighbours.
- **Earlier and Later** after an entry lead to its neighbours in the feed it was opened from.

### 2.6 Connections

A calm field of stars, one per linked entry, joined by the links between their passages. It opens from an entry (the entry and its direct links), from Filters or from Menu (linked entries in the current filters). Linked entries stand near each other, and stars keep their places when more are revealed. On phones it renders as a list of connected chains. A star with hidden neighbours shows how many and reveals them on request. Opening an entry keeps the way back.

Not intended: a separate topic map, a time axis, a depth switch or branch collapsing.

### 2.7 Collections

A collection is a manual selection gathered while rereading, such as wishes or recurring questions.

- It holds whole entries and passages as **references to the original**, never copies.
- It opens as a feed with source dates, manual order and a way back to the original.
- Removing an item removes only the reference.

## 3. Devices and Continuity

- **iPad** is for thoughtful immersion, with or without a keyboard. **iPhone** is for quick notes, dreams and snapshots (owner, 2026-12-22). The desktop follows the iPad.
- Nothing depends on hover.
- Writing on one device updates the others after the server confirms it. Unsent edits survive a reload. When the same text was changed on two devices, both versions are kept and the owner chooses one or joins both versions into one text. When the browser cannot store edits, the page warns and offers to copy the text.

## 4. Later (Planned)

Everything here waits until the diary has moved to the Ursa stack ([tech-spec §10](tech-spec.md#10-migration-plan-live-diary--platform)). Smaller planned items stand beside the feature they extend in Section 2.

- **Ursa App integration:** sending `□ Task` items to Ursa App with a link back to the source entry; optional coexistence on a shared PostgreSQL server.
- **MCP agent access:** read-only JSON-RPC endpoint (`/mcp`) with revocable bearer tokens and an in-app read log in Appearance; *planned:* OAuth and on-demand AI reflection with supporting dates and source links.
- **Access for other people:** local-only mode (`JOURNAL_LOCAL_ONLY=1`) lets anyone open a shared instance where all entries and photographs stay strictly in their own browser (with JSON backup/restore) and nothing is stored on the server; *planned:* separate synced diaries by invitation if decided later.
- **Writing rhythm:** an on-demand, non-gamified reflection dialog showing yearly counts, a 12-month bar rhythm and most visited topics.
- **Collections:** open as a feed or as a free-form card board, with source dates, manual order and a way back to the original.
- **Creative and interaction experiments (*Planned*):** Apple Pencil support and new link kinds if real use warrants them.

## 5. Test Data and Acceptance

Automated tests and local demos use fictitious entries in separate local databases. Real entries never enter the repository, and tests never run against the live diary. The fictitious set covers several years, a day with several entries, long gaps, a dream, photographs, an unmarked entry, several marks on one line, several continuations, cyclic links, dated comments and a collection.

A release keeps this path working on desktop, iPad and iPhone:

1. Open on a blank sheet, type in Cyrillic, add a photograph, a topic, a sign and a comment.
2. Insert a paragraph before the marked passage, reopen, and find every mark in its place.
3. Find the passage in Marginalia, comment again, continue it in a new entry and add it to a collection. The comments match everywhere.
4. Remove the item from the collection. The original is intact.
5. Open Connections, go to the continuation and return to the passage.
6. Merge topics; change, save and restore exclusions; delete an entry with its warning; write offline and reconnect; resolve a conflict; see the warning when storage is blocked.

## 6. Open Product Decisions

1. **Calendar:** a grid with quiet dots, or with photographs in the days, once every theme has one.
2. **Entry types** beyond Dream, if real use asks for them.
3. **Other people:** whether, for whom and with what privacy promise (Section 4).
