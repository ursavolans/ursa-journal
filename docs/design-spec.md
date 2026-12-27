# Design Specification — Ursa Journal

> **About this document**
> Authoritative specification of how Ursa Journal looks and behaves. It describes the live diary. Anything not built yet is marked *Planned*.
> - What the diary does and why: [product-spec.md](product-spec.md).
> - Technical architecture and the move to the Ursa stack: [tech-spec.md](tech-spec.md).
> - Exact values live in the code (Section 3) and are not repeated here. Earlier designs: [archive/history.md](archive/history.md).

> You feel more than you see.

## 1. Character

Ursa Journal should feel **calm, grown-up, contemporary, and quietly recognizable**:

- **Opening the sheet:** you want to be alone with your thought. Controls retreat so the writing surface dominates.
- **Returning to the past:** curiosity wakes gently when noticing an old phrase, a photograph or a linked entry.
- **Kinship with Ursa App:** Frosted Light follows Ursa Today, with the same interface font and quiet northern mood, adapted for long writing and wide margins. Cloud and Basic belong to Journal alone.
- **Identity stays at the edges:** in the frame, navigation, margins and transitions into the past. While typing, the theme stays restrained.
- **Three themes** (owner, 2026-12-21 and 22): keep to them and their style; make them current and comfortable.

## 2. Guardrails

- **Inputs are at least 16 px,** so iOS Safari never zooms on focus.
- **Touch first:** every action works by direct tap, without hover. Aim for targets of 40 px, 44 px on the phone; a few older margin controls are still smaller. Hover colours apply only where the device has a pointer, so a control never looks on after a tap that switched it off.
- **Typing is immediate.** Visual transitions never block input or move the text being written.
- **Blur** belongs to large static or floating surfaces, never to individual rows of a list.
- **Fallbacks:** `prefers-reduced-transparency` gives text a solid background; `prefers-reduced-motion` shows everything at rest.
- **Appearance never changes entries.** It is stored on the device and sends nothing to the server.
- **Ad-blocker-safe names:** no `id`, class or `data-*` attribute starts with `ad` or contains `banner`, `sponsor` or `promo`. In Ursa App a content blocker once hid a control named this way.
- **Images** are made for this project. References never ship.
- The next version reads these same stylesheets until the switch. *Planned after it:* sizes, radii, shadows and colours in one token file, enforced by tests as in Ursa App. Until then new values go into the token files below where one exists.

## 3. Visual System

### 3.1 Where the Values Live

| Theme | Values | Rules |
| --- | --- | --- |
| Basic | custom properties on `article` in [journal.html](../journal.html) | [journal.html](../journal.html) |
| Frosted Light | [journal-tokens.css](../journal-tokens.css) | [journal.css](../journal.css), [journal-light.js](../journal-light.js) for the landscape |
| Cloud | [studies/cloud/tokens.css](../studies/cloud/tokens.css) | [journal-cloud.css](../journal-cloud.css), [atmosphere.css](../studies/cloud/atmosphere.css) |
| All | | [journal-devices.css](../journal-devices.css) for arrangement, [journal-signs.css](../journal-signs.css) for marks, [journal-memories.css](../journal-memories.css) for Overview |

### 3.2 Typography

All fonts are local files with Latin and Cyrillic. Nothing is requested from outside.

| Use | Basic | Frosted Light | Cloud |
| --- | --- | --- | --- |
| Prose | PT Serif | PT Serif | Literata |
| Interface | system font | Manrope | Golos Text |
| Notes in the margin | Caveat 500 | Caveat 500 | Caveat 500 |

Text sizes under Aa are 16, 18, 20 and 22 px. Page widths are 760, 950 and 1120 px. Without a choice the device decides, see [§4.4](#44-responsive-behavior).

### 3.3 Themes and Brightness

- **Basic** (default): warm paper with an optional plain background, day and night.
- **Frosted Light:** a pane of satin glass over a lake, day and twilight, with an optional plain background.
- **Cloud:** ten skies. Night, Dusk and Aurora are dark; the others are light.

Basic and Frosted Light remember brightness and background separately. Section 5 describes each theme.

### 3.4 Marks, Highlights, Links, and Sign Differentiation

Signals on the text stay distinguishable from decoration and from one another:

- **Highlights:** translucent Honey and Sky, legible in light and dark.
- **Underline** is thin and in the text colour. A **web link** is underlined in the accent colour, and its address stands under the entry tools.
- **Signs (`☆ ✧ □ ↗ ?`)** have the same silhouettes everywhere and always come with a name in the palette and legend.
  Each theme has its own hand ([journal-signs.js](../journal-signs.js), [journal-signs.css](../journal-signs.css)): a pen on paper in Basic, fine glass with a trace of light in Frosted Light, soft rounded forms in Cloud. Silhouettes stay the same and the stored characters do not change. A new sign arrives once: written, catching the light, or settling. Honey and Sky are drawn swatches, never emoji.
- **Notes in the margin** are set in Caveat 500 in the colour of the signs, as if written over the page with another pen (owner, 2026-12-22). This applies beside the text, below it on a narrower sheet, and in Marginalia's right-hand margin column. Dates, windows and the feed keep their own type.
- **Margin dots** fade on the line they leave and appear on the next. With a mouse they wait until the pointer or the cursor is on the page. On touch they stay visible.
- **Comments and links** have their own drawn icons, distinct from the sign `↗` and from decorative stars.

### 3.5 Shared Elements

- **Panels** (thread, menus, Appearance, calendar) are one dialog element: a floating panel on larger screens. In Frosted Light and Cloud it is a bottom sheet on the phone. Appearance stays open while choices are compared.
- **Selection palette** appears beside the selection, above or below depending on the room, with the signs first.
- **Sync state** reads Saving, Saved, Offline or Conflict. Conflict opens the choice between the two versions.
- **Unsaved warning** appears when the browser cannot keep edits, and offers to copy the text.
- **In-app dialogs** handle names, titles, web links and confirmations inside the page's dialog rather than browser prompts. *Planned:* shared UI primitives in `platform/src/components/ui/`.

## 4. Screens

### 4.1 Frame and Quiet Typing

- **Frosted Light and Cloud:** the header holds the date (or section title while browsing), sync state, sound, brightness and Aa. The dock holds Sheet, Journal and ＋. Its third place is Focus while writing and Menu while reading.
- **Sound** opens a small panel under its button: four round choices (Off, Rain, Wind, Warmth) and the volume. The button shows sound waves in the accent colour while something plays.
- **Basic:** the same actions stand in the header, with Focus at the foot of the sheet.
- **While typing** the frame, tools and margin handles fade and stay away during a pause. A small movement of the pointer does not end the quiet.

### 4.2 Sheet

- **Three columns** on iPad and larger: topics at the lines where they were added, the text, and up to three marks per line. The phone keeps the text and marks and gathers topics after the last line.
- **Tools:** Dream, Photo and More; see [§4.4](#44-responsive-behavior).
- **Topic field** opens in the margin without a frame, with suggestions as you type.
- **Palette:** Revisit, Insight, Task, Explore further, Question, Comment, Links, Underline, Honey, Sky and Format. Format holds bold, italic, web link, lists and Collect.
- **Thread panel:** the quoted passage, continue writing, edit marks, links and dated comments.
- **Photograph:** tapping it opens placement, paragraph, size, frame, full-size lightbox and removal. A photograph takes visual space only; it never shifts the positions of marks.
- **Conflict panel:** both versions one after the other, with *Keep this device*, *Use server version* and *Join both versions*.

### 4.3 Reading

- **Feed:** entries grouped by month and day, newest first, with time, Dream, signs, topic pills and gentle fade clamping on long entries. Photographs keep their chosen layout.
- **Overview:** [journal-memories.js](../journal-memories.js) and [journal-memories.css](../journal-memories.css) draw the same screen inside Basic, Frosted Light and Cloud with each theme's own fonts and light. Each month shows one large phrase, chosen from a marked passage or an opening line, and one photograph with a clean edge and the theme's radius. From 1000 px a month opens like a spread, picture beside words. A month opens every entry by day.
  - Bookmarked entries stand above the months as a row of small cards that slides sideways.
  - Motion explains the action. Words rise into place and photographs open once as they enter the window, without blur. Shuffle sits beside Feed and Overview and replaces the thoughts while dates and order hold still. A chosen phrase travels to its line in the entry, followed by a passing light that is never saved. Back returns to the same memory.
  - Reduced motion shows everything at rest. Content never waits for an animation to become readable.
- **Calendar:** a date with Day, Week, Today, a month grid with written days (showing Memory Sky in Cloud) and a year view across every theme.
- **Marginalia:** inline sign filter chips with counts, year selector, month dividers, and two-column quote ↔ margin-pen spreads with a quiet `···` actions menu.
- **Topics:** a searchable list with counts, rename and merge.
- **Collections:** a list of collections; inside, a feed in manual order.
- **Connections:** freely placed four-pointed stars joined by fine lines, straight on the sheet in the colours of the theme, without a panel, grid or time axis. Each star carries its words and date; lines fade behind words and brighten around the star in focus. The entry it was opened from has a ring. On phones, a list of connected chains. Placement: [constellation.ts](../platform/src/lib/constellation.ts).

### 4.4 Responsive Behavior

Devices have different jobs (owner, 2026-12-22): the **iPad is for thoughtful immersion**, the **iPhone is for quick notes**. Keep the current themes and make them current and comfortable. The arrangement lives in [journal-devices.css](../journal-devices.css).

- **Entry tools:** Dream and Photo are named on the sheet. `More` holds Title, Bookmark, Collect, Connections and Delete. Connections is also on the sheet from 651 px.
- **iPhone sheet:** short date header, prose at the full width beside the marks, and topics gathered after the last line as labels. Topics matter less while catching a thought (owner, 2026-12-22). Topics keep their paragraph position in the data; the phone does not show it.
- **iPad and larger, inside an entry** ([journal-margin.js](../journal-margin.js)): the latest comment and each linked entry speak beside their passage. When the sheet is under 960 px wide they follow the text instead, each with its passage. Tapping a comment opens its thread; tapping a link opens the entry, and Back returns.
- **Earlier and Later** stand after the text. They follow the feed the entry was opened from and leave out excluded topics and dreams.
- **Page:** 20 px text from 768 px and a 1120 px sheet from 1000 px, unless the owner has chosen a size or width under Aa. The margin and neighbours recede while typing and in Focus.
- **Header, iPad and larger:** in Frosted Light and Cloud everything shares one centre: the date as the headline, the tools, the column of text and the dock. The sync state stands at the left end and the controls at the right, as two light weights. The app's name is left out, since the system shows it above; it takes the middle only where Cloud has no date. Tapping the date opens the calendar. The header keeps clear of the system's blur under the status bar in the installed app.
- **Header choice under Aa:** Date (default), Week (the week from Monday under the date) or Days (three days before and three after, one of each below 820 px). The choice belongs to the device and does not change the phone or Basic.
- **Header in Basic:** the header, sheet and feed share their edges. In every theme the first line of text starts within 250 px of the top.
- **Feed in Basic:** the sections (Journal, Topics, Marginalia, Collections) are the heading, like a contents page. Search and Filters follow, then Feed and Overview with the count. Period, calendar, exclusions, connections and topics open under Filters.
- **Reading in Cloud:** today's date is left out. The feed of a single day keeps its date.

## 5. Art Direction

### 5.1 Frosted Light · Quiet Air

The Ursa Today screen is the reference for recognisable details. The twilight mode follows Today. The daytime mode is a Journal adaptation.

- **Appearance** offers Basic (default), Frosted Light and Cloud on the same editor. Basic and Frosted Light have independent brightness and plain backing preferences. Text size and column width carry across. Switching preserves the open passage and has no effect on server records.
- **Header** has Manrope controls; its arrangement is in [§4.4](#44-responsive-behavior). In the week a glowing pale-gold ring marks the selected date and a dot marks a day with visible entries. A date opens its feed without creating an entry.
- **Sheet** has a narrow illuminated rim and stays still, with no grip. The shore diffuses behind the pane while the nearest umbel stays more distinct. One slow change in light pauses while writing. Keep the PT Serif text plane still. The plain backing removes the scene entirely.
- **Daylight** carries the warm reflection and cool water through the upper third of the sheet. Use a fine highlight over an inset shadow at the lip, then gradually increase the frost under the prose. Cache the shore, middle stems and nearest umbel at different levels of diffusion so they remain aligned with the clear scene. Reduced transparency gives the writing area a solid backing.
- **Navigation** keeps Sheet, Journal and the round write action within thumb reach. The third dock slot holds Focus while writing and Menu while browsing. Twilight shares the date accent with the active underline and write action. Daylight uses an ice-glass write action and cool luminous underline as in Ursa App.
- **Reading** uses a continuous feed. A fine vertical line joins date markers, with time and Dream status opposite the date. PT Serif prose and inline photos stay on a single sheet. Search, Filters and the Feed / Overview switch sit above the entries. Filters groups period, calendar, exclusions and available topics. Switching themes keeps the current search and filters.
- **Menu** opens as a bottom sheet on phones and a floating panel on larger screens. It marks the current section and links to Journal, Topics, Marginalia, Collections, Calendar, Connections and Appearance. The denser gradient under menu labels and appearance choices obscures the prose beneath. Basic keeps its sections inline, as the heading of the page.
- **Implementation** uses [journal-tokens.css](../journal-tokens.css), [journal.css](../journal.css) and the procedural landscape in [journal-light.js](../journal-light.js). The artwork is generated locally for the journal. Both modes use the original editor, margins, photo anchors and sync adapter.

### 5.2 Cloud and Basic

Cloud belongs to Journal alone. It shares the live editor and reading controls with Frosted Light. It uses its own [sky tokens](../studies/cloud/tokens.css), [atmospheric layers](../studies/cloud/atmosphere.css), artwork and local Literata and Golos Text fonts.

- Aa offers Mist, Sky, Grove, Rain, Dawn, Dusk, Night, Water, Aurora and Snow. The moon and sun shortcuts select Night and Mist. Ambient motion settles after 24 seconds. Reduced motion skips the reveal and drift. Focus quiets the atmosphere.
- Memory Sky is optional. When enabled, choosing a sky on the sheet sets an entry-specific override. A new text entry remembers the current sky on first save. In the feed the picker changes the shared sky. Unassigned entries use the shared sky. Turning memory off retains the overrides. These choices live in browser preferences on this device. Clearing site data removes them.
- The date opens a Monday-first calendar. A day uses the first visible entry's sky and opens the day's feed, including other visible entries on that date. Excluded topics and dreams stay excluded.
- Basic retains PT Serif, text controls and inline browsing. The paper backing adds a warm writing surface, fine edge and soft shadow. Plain keeps the flat background. The writing action has a stronger accent in both brightness modes.

### 5.3 Further Directions (*Planned*, not decided)

| Direction | Material Hypothesis | What to Verify | Where to Stop |
| --- | --- | --- | --- |
| **Paper Theatre** | Matte dyed cotton-paper planes, directional light, and layered shadows revealing physical gap between planes. | Quiet edge shadow and single light source; faint depth glow. | Literal diorama scenes, aged/faux parchment, or identical shadows on every control. |
| **Pearl** | Restrained mother-of-pearl sheen where a quiet shift of light briefly lets a second shape show through a familiar surface. | How much color can be stripped while preserving shimmer. | Rainbow fills, neon glow, or brightness competing with diary text. |

### 5.4 How to Explore

Change **one thing per study**. Record what the owner keeps and what stays open. Judge with two questions: *could I forget the interface while writing?* and *while rereading, did I want to linger?*

## 6. Open Design Decisions

1. **Calendar** treatment in every theme: quiet dots or photographs.
2. **Further themes:** whether Paper Theatre or Pearl should follow.
3. **Default theme** for a device without a saved choice. Basic today; Cloud was suggested.
