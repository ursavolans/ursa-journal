# Baseline — Ursa Journal

> **About this document**
> The polished details of the live diary that must survive the move to the Ursa stack ([tech-spec §10](tech-spec.md#10-migration-plan-live-diary--platform), stage M0). It says what to look for and how each detail is checked. How the diary looks and why is in [design-spec.md](design-spec.md).
> A fix to the live diary that changes a detail updates this list and its check.

**How it is checked**

| Mark | Meaning |
| --- | --- |
| `name` | a behaviour check in [behaviour.ts](../server/test/baseline/behaviour.ts), run with `bun run test:baseline` |
| e2e, webkit | the existing suites [journal-e2e.ts](../server/test/journal-e2e.ts) and [webkit-acceptance.ts](../server/test/webkit-acceptance.ts) |
| picture | the screen is drawn by both versions and compared, with `bun run test:pictures` |
| motion | what moves, for how long, how softly and between which values, recorded and compared with `bun run test:motion` |
| eye | feel; compared side by side by a person |
| device | only a real iPhone or iPad can show it |

Where no theme or device is named, the detail holds everywhere. "iPad" includes the computer.

## What matters most

Named by the owner on 2026-12-22. If a stage of the move has to choose, these come first.

1. **Notes in the margin:** later thoughts beside the passage, in another pen (sections 2 and 7).
2. **Marginalia:** everything marked, in one place (section 5).
3. **Ties between texts and comments:** one discussion everywhere, a way there and a way back (sections 2 and 5).
4. **Clean design:** nothing extra on the sheet, and quiet while writing (sections 1 and 7).
5. **A light living breath and light:** the landscape and the skies move slowly and come to rest (section 7).
6. **Soft animations:** things arrive, travel and give way; nothing jumps (section 7).

Points 5 and 6 are the easiest to lose, because a picture does not show them. So the motion is recorded as a score and compared like the pictures. Whether it still feels alive is for the owner to judge beside the current diary.

## 1. Writing

| Detail | Where | Checked by |
| --- | --- | --- |
| The diary opens on a blank sheet, also after a reload. A new sheet becomes an entry with its first words | | `blank-sheet` |
| The frame, tools and handles fade while typing and stay away during a pause; a small movement of the pointer does not bring them back | | e2e, motion |
| Focus holds through pointer movement and ends with Escape or a tap outside | | e2e |
| Undo returns the text and keeps the marks | | `undo` |
| Bold, italic and a web link belong to a passage. Lists are typed into the text and do not move the marks | | `formatting` |
| Dream and a title are optional | | `dream-title` |
| Dream, Photo and More on the sheet; everything else is under More, with names | | e2e, picture |
| Bookmarked entries wait in a row above the months of Overview | | `keep-open`, e2e |
| Switching the theme keeps the text and the cursor and sends nothing to the server | | e2e |
| Every field is at least 16 px, so the page does not zoom | iPhone | `no-zoom` |

## 2. Marks, comments and links

| Detail | Where | Checked by |
| --- | --- | --- |
| Marks stay on their words after text is added above and the entry is reopened | | `marks-hold`, webkit |
| Marks stand level with their line after the fonts load | | e2e |
| Up to three marks on a line; with more, two and a way to the rest | | `three-marks` |
| Signs are drawn by hand for each theme and arrive once: written, catching the light, or settling | | e2e, picture, motion |
| Margin dots fade between lines. With a mouse they wait for the pointer; on touch they stay | | e2e, motion |
| Removing a sign keeps its comment | | `sign-off` |
| One discussion, shown in the entry, Marginalia and collections | | `one-discussion` |
| Continue writing starts a linked entry. It leads back and selects the passage | | `continue`, webkit |
| Editing away a discussed passage asks first. Refusing restores it; agreeing keeps the discussion | | `detach` |
| The latest comment and the linked entries speak beside their passage, in the margin pen; on a narrower sheet they follow the text. They arrive just after it | iPad | e2e, picture, motion |
| The palette appears beside the selection, above or below depending on the room, and does not take the focus | | motion, eye, device |

## 3. Topics

| Detail | Where | Checked by |
| --- | --- | --- |
| Other capitals and spaces give the same topic | | `topic-once` |
| Topics stand at the line where they were added | iPad | picture |
| Topics are labels right after the last line, also in a short entry, and stay clear of the dock | iPhone | e2e, picture |
| Renaming to an existing topic asks, then merges | | `topic-merge` |

## 4. Photograph

| Detail | Where | Checked by |
| --- | --- | --- |
| Placement, paragraph, size and crop reach other devices and never move the marks | | `photo` |
| Inside the text, the lines continue below the photograph | | `photo` |
| The same layout in the feed | | picture |

## 5. Reading

| Detail | Where | Checked by |
| --- | --- | --- |
| The feed is one list, newest first, with date, time, Dream, topics and marks | | picture |
| Search finds text, titles, topics and comments, in any capitals | | `search` |
| Back returns to the filtered feed | | e2e |
| A default exclusion reaches every device; a temporary one ends on reload | | `exclusions` |
| Overview shows one phrase and one photograph a month. Shuffle changes the thoughts and keeps the months still | | e2e, picture |
| A chosen phrase travels to its line, a light passes over it, and Back returns to the same memory | | e2e, motion |
| Calendar opens a day, its week or today; Cloud adds a month where each written day shows its sky | | `calendar`, e2e, picture |
| Marginalia filters by mark and year and shows signs, comments and links (no bare underlines or highlights) | | `marginalia` |
| Collections keep a manual order; removing an item leaves the original | | `collection` |
| Connections show an entry with its direct links as stars joined by visible lines, reveal more on request without moving the others, and Back returns to the same sky | | `connections`, picture |
| Earlier and Later follow the feed and leave out what is excluded. The page turns in that direction | | e2e, motion |

## 6. Keeping the text safe

| Detail | Where | Checked by |
| --- | --- | --- |
| Text written without a network is kept and arrives once | | e2e, webkit |
| Two versions of one entry: typing is not replaced, both are shown, and the chosen one reaches every device | | `conflict` |
| When the browser cannot keep edits, a warning offers the text to copy | | `no-storage`, webkit |
| Deleting an entry says what goes with it; Cancel leaves everything | | `delete` |
| Nothing is requested from another address | | `stay-home` |

## 7. Look and motion

| Detail | Where | Checked by |
| --- | --- | --- |
| Basic is the default. Appearance belongs to the device | | e2e |
| Appearance stays open while choices are compared | | e2e |
| 20 px text and an 1120 px sheet, unless chosen otherwise under Aa | iPad | e2e, picture |
| Date, tools, text and dock share one centre. Header choice: Date, Week or Days | iPad; Frosted Light, Cloud | e2e, picture |
| The sections are the heading of the feed; filters open on request | Basic | e2e, picture |
| The sheet stays still and has no grip | Frosted Light | e2e |
| A narrow lit rim, the shore blurred behind the sheet, the nearest plant sharper | Frosted Light | picture, eye |
| The dock has no blur behind it and fades towards the home indicator | Cloud | `dock-clear`, picture, device |
| The status bar takes the colour at the top of each of the ten skies | Cloud | `status-bar`, device |
| Window light is off until chosen, and its shadow stays still | Cloud | `dock-clear`, eye |
| Memory Sky gives an entry its own sky and leaves the others | Cloud | `memory-sky`, e2e |
| The light over the lake breathes: it swells and fades once in 19 seconds | Frosted Light | motion, eye |
| Points of light pulse slowly in every sky. Sky, Grove, Rain, Water, Aurora and Snow also move in their own way | Cloud | motion, eye |
| One sky gives way to another without a jump | Cloud | motion, eye |
| Overview rises into place, photographs open once, filters unfold | | motion |
| Motion comes to rest 24 seconds after a sky appears | Cloud | `settles` |
| Reduced motion shows everything at rest | | `rest` |

## 8. On the owner's devices

WebKit tests only emulate a device. Check these by hand before the switch and note the device and date.

| What to look at | Device | Result |
| --- | --- | --- |
| The status bar joins the sky, and scrolling text does not show a hard edge under it | iPhone, installed app | |
| The date stays clear of the system's blur at the top | iPad, installed app | |
| The dock stays above the home indicator, in both orientations | iPhone, iPad | |
| With a hardware keyboard the dock stands above the system's B / I / U bar, stays there while scrolling, and no strip opens under it | iPad | e2e, device |
| The keyboard does not cover the line being written or the topic field | iPhone, iPad | |
| Selecting with a finger opens the palette, and it does not collide with the system menu | iPhone, iPad | |
| No zoom on tapping any field | iPhone | |
| Drawing and scrolling stay smooth in every theme | iPad | |

## 9. Known defects

None. A defect found but not fixed yet is described here and named in its check, which then reports it without failing.
