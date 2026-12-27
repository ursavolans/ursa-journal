// Baseline behaviour: the polished details of the live diary, checked from the outside.
// docs/baseline.md lists them. Every check starts its own fictitious diary.
import { resolve } from "node:path";
import { LAKE, startDiary, type Diary } from "./diary";
import { answer, at, caret, close, closeEngine, entry, feed, filters, LOOKS, mark, open, pause, reload, reopen, saved, section, select, type Look } from "./device";

type Check = (d: Diary) => Promise<void>;
const checks: [string, string, Check, string?][] = [];
/** `known` names a defect of the live diary that is reported but not fixed yet. */
const check = (id: string, what: string, run: Check, known?: string) => checks.push([id, what, run, known]);
function is(actual: unknown, expected: unknown, what: string) {
  const flat = (v: unknown) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
  const [a, b] = [flat(actual), flat(expected)];
  if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`);
}
const only = process.argv.slice(2);
/** `--next` checks the version in `platform/`. */
const next = only.includes("--next");
if (next) only.splice(only.indexOf("--next"), 1);
const themes: Look[] = ["basic-day", "frosted-day", "cloud-mist"];
const quotes = async (d: Diary, entryId: string) =>
  (await d.records("fragment")).filter((f) => f.entryId === entryId && !f.deletedAt && !f.detached).sort((a, b) => a.start - b.start).map((f) => f.quote);
const lake = ["запомнить этот звук", "эти десять минут до начала дня", "Надо спросить у соседки, кто её посадил.", "тот серый цвет"];

// ---- Writing
check("blank-sheet", "opens on a blank sheet, saves from the first words and opens blank again", async (d) => {
  for (const look of themes) {
    const p = await open(d, "iphone", { look });
    is(await at.text(p).inputValue(), "", `${look}: first sheet`);
    await at.text(p).fill(`Мысль на ходу, ${look}`);
    await saved(p);
    await reload(p);
    is(await at.text(p).inputValue(), "", `${look}: after reload`);
    await feed(p);
    is(await at.entries(p).filter({ hasText: `Мысль на ходу, ${look}` }).count(), 1, `${look}: one entry in the feed`);
    is(p.errors, [], "page errors");
    await p.context().close();
  }
});
check("marks-hold", "a paragraph written above leaves every mark on its words", async (d) => {
  const p = await open(d, "ipad-landscape");
  await reopen(p, "Я вышла к озеру");
  await caret(p, 0);
  await p.keyboard.type("Новый абзац с ёлкой 🌲.\n\n");
  await saved(p);
  is(await quotes(d, "lake"), lake, "marked words on the server");
  await reload(p);
  await reopen(p, "Я вышла к озеру");
  for (const [name, words] of [["Revisit", lake[0]!], ["Question", lake[2]!]] as const) is(await mark(p, name, words).count(), 1, `${name} after reopening`);
});
check("undo", "undo returns the text and keeps the marks", async (d) => {
  const p = await open(d, "desktop");
  await reopen(p, "Я вышла к озеру");
  await caret(p, 5);
  await p.keyboard.type("лишнее");
  await p.keyboard.press("Meta+z");
  for (let i = 0; i < 6 && (await at.text(p).inputValue()) !== LAKE; i++) await p.keyboard.press("Meta+z");
  is(await at.text(p).inputValue(), LAKE, "text after undo");
  await saved(p);
  is(await quotes(d, "lake"), lake, "marked words");
});
check("formatting", "bold and a web link belong to the passage; a numbered list keeps the marks", async (d) => {
  const p = await open(d, "desktop");
  await reopen(p, "Я вышла к озеру");
  await select(p, "серый цвет");
  await at.palette(p).getByRole("button", { name: "Format" }).click();
  await at.panel(p).getByRole("button", { name: "bold" }).click();
  await select(p, "серый цвет");
  await at.palette(p).getByRole("button", { name: "Format" }).click();
  const asked = answer(p, "https://example.org/grey");
  await at.panel(p).getByRole("button", { name: "Web link" }).click();
  is(asked.length, 1, "asks for the address");
  is(await p.getByRole("link", { name: "https://example.org/grey" }).getAttribute("rel"), "noopener noreferrer", "link on the sheet");
  await select(p, "На обратном пути");
  await at.palette(p).getByRole("button", { name: "Format" }).click();
  await at.panel(p).getByRole("button", { name: "1. List" }).click();
  await saved(p);
  is((await at.text(p).inputValue()).includes("\n1. На обратном пути"), true, "number in the text");
  const formats = Object.values((await d.records("entry")).find((e) => e.id === "lake")!.doc.ursa);
  is(formats, [{ bold: true, italic: false, url: "https://example.org/grey" }], "stored format");
  is((await quotes(d, "lake")).filter((q) => lake.includes(q)), lake, "earlier marks");
});
check("dream-title", "Dream and a title are optional and show in the feed", async (d) => {
  const p = await open(d, "iphone", { look: "cloud-mist" });
  await at.text(p).fill("Снилась лестница в небо.");
  await pause(p);
  await p.getByRole("button", { name: "Dream" }).click();
  await p.getByRole("button", { name: "More" }).click();
  answer(p, "Лестница");
  await at.panel(p).getByRole("button", { name: "Add title" }).click();
  await saved(p);
  await feed(p);
  const row = await at.entries(p).first().innerText();
  is([row.includes("Лестница"), row.includes("Dream")], [true, true], "feed row");
});
check("keep-open", "bookmarked entries wait in Overview (the legacy diary lists them under Open)", async (d) => {
  const p = await open(d, "iphone", { look: "frosted-day" });
  if (next) {
    await feed(p);
    await p.getByRole("button", { name: "Overview", exact: true }).click();
    const cards = p.getByRole("region", { name: "Bookmarks" }).locator(".bookmark");
    is([await cards.count(), (await cards.first().innerText()).includes("Вечером разложила снимки")], [1, true], "Bookmarks");
    return;
  }
  await p.getByRole("button", { name: "Open", exact: true }).click();
  const names = await at.panel(p).locator(".link").allInnerTexts();
  is([names.length, names[1]!.includes("Вечером разложила снимки")], [2, true], names.join(" | "));
});

// ---- Topics
check("topic-once", "a topic typed with other capitals and spaces is the same topic", async (d) => {
  const p = await open(d, "ipad-landscape");
  await entry(p, "Утром рисовала тени");
  await p.getByRole("button", { name: "Add topic" }).click();
  await p.getByRole("textbox", { name: "Topic" }).fill("  ДОМ ");
  await p.keyboard.press("Enter");
  await saved(p);
  is((await at.topics(p).allInnerTexts()).sort(), ["Дом", "Творчество"], "topics on the entry");
  is((await d.records("topic")).filter((t) => !t.deletedAt).length, 4, "topics in the diary");
});
check("topic-merge", "renaming to an existing topic asks, then merges every entry", async (d) => {
  const p = await open(d, "desktop");
  await section(p, "Topics");
  const row = p.locator("#browse .item", { hasText: "Утро" });
  await row.getByRole("button", { name: "Rename / Merge" }).click();
  await at.panel(p).getByRole("textbox").fill("дом");
  const asked = answer(p, true);
  await at.panel(p).getByRole("button", { name: "Save" }).click();
  await saved(p);
  is([asked.length, asked[0]!.startsWith("Merge")], [1, true], "asks before merging");
  is(await p.locator("#browse .item button:first-child").allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, " "))), ["Дом · 7", "Творчество · 5", "Фотокнига · 1"], "catalogue");
});

// ---- Signs, comments, links
check("sign-off", "removing a sign keeps its comment", async (d) => {
  const p = await open(d, "ipad-landscape", { look: "cloud-mist" });
  await reopen(p, "Я вышла к озеру");
  await mark(p, "Revisit", lake[0]!).click();
  await at.panel(p).getByRole("button", { name: "Edit marks" }).click();
  await at.palette(p).getByRole("button", { name: "Revisit" }).click();
  await saved(p);
  is([await mark(p, "Revisit", lake[0]!).count(), await mark(p, "Comment", lake[0]!).count()], [0, 1], "marks left");
});
check("three-marks", "a line shows two marks and a way to the rest when there are more than three", async (d) => {
  for (const look of themes) {
    const p = await open(d, "iphone", { look });
    await reopen(p, "Нашла свою берёзу");
    is(await at.marks(p).count(), 3, `${look}: marks on the line`);
    await at.marks(p).nth(2).click();
    is(await at.panel(p).getByRole("button", { name: /·/ }).allInnerTexts(), ["Question · берёзу", "Task · Растёт"], `${look}: the rest`);
    await p.context().close();
  }
});
check("one-discussion", "a comment added in Marginalia appears in the collection and the entry", async (d) => {
  const p = await open(d, "ipad-portrait");
  await section(p, "Marginalia");
  await p.locator("#browse .fragment", { hasText: lake[0]! }).getByRole("button", { name: "Comment" }).click();
  await at.panel(p).getByPlaceholder("Add a comment…").fill("Слышу его до сих пор.");
  await at.panel(p).getByRole("button", { name: "Add comment" }).click();
  await saved(p);
  await section(p, "Collections");
  await p.locator("#browse").getByRole("button", { name: "О доме" }).click();
  await p.getByRole("button", { name: "Comments · 2" }).click();
  is(await at.panel(p).locator("p").allInnerTexts(), ["Гравий хрустел точно так же у бабушкиного дома.", "Слышу его до сих пор."], "collection");
  await close(p);
  await reopen(p, "Я вышла к озеру");
  await mark(p, "Comment", lake[0]!).click();
  is(await at.panel(p).locator("p").count(), 2, "entry");
});
check("continue", "Continue writing starts a linked entry that leads back to the passage", async (d) => {
  const p = await open(d, "ipad-landscape", { look: "frosted-day" });
  await reopen(p, "Я вышла к озеру");
  await mark(p, "Explore further", lake[3]!).click();
  await at.panel(p).getByRole("button", { name: /Continue writing/ }).click();
  is(await at.text(p).evaluate((n) => n === document.activeElement), true, "ready to write");
  await p.keyboard.type("Серый оказался почти голубым.");
  await saved(p);
  await p.keyboard.press("Escape");
  is(await at.sources(p).allInnerTexts(), ["↖ 2025-09-19 · тот серый цвет"], "way back");
  await at.sources(p).first().click();
  is(await at.text(p).evaluate((n: HTMLTextAreaElement) => n.value.slice(n.selectionStart, n.selectionEnd)), lake[3], "the passage is selected");
  is((await d.records("link")).filter((l) => l.fragmentId === "m_grey").length, 1, "one link");
});
check("detach", "editing away a discussed passage asks; refusing restores it, agreeing keeps the discussion", async (d) => {
  const p = await open(d, "desktop");
  await reopen(p, "Я вышла к озеру");
  const remove = async () => {
    await select(p, lake[0]!);
    await p.keyboard.press("Backspace");
  };
  let asked = answer(p, false);
  await remove();
  is([asked.length, await at.text(p).inputValue() === LAKE], [1, true], "refused");
  asked = answer(p, true);
  await remove();
  await saved(p);
  const f = (await d.records("fragment")).find((x) => x.id === "m_sound")!;
  is([asked.length, f.detached, f.deletedAt, (await d.records("comment")).find((c) => c.id === "c_1")!.deletedAt], [1, true, null, null], "agreed");
});
check("delete", "deleting an entry says what goes with it, and Cancel leaves everything", async (d) => {
  const p = await open(d, "iphone", { look: "cloud-mist" });
  await reopen(p, "Я вышла к озеру");
  const ask = async () => {
    await p.getByRole("button", { name: "More", exact: true }).click();
    await at.panel(p).getByRole("button", { name: "Delete", exact: true }).click();
  };
  await ask();
  is(await at.panel(p).locator("small").innerText(), "Also removes: 4 marks, 1 comment, 1 link.", "warning");
  await at.panel(p).getByRole("button", { name: "Cancel" }).click();
  is(await at.text(p).inputValue(), LAKE, "after Cancel");
  await ask();
  await at.panel(p).getByRole("button", { name: "Delete entry" }).click();
  await saved(p);
  is(await at.entries(p).count(), 11, "feed");
  await section(p, "Collections");
  await p.locator("#browse").getByRole("button", { name: "О доме" }).click();
  is(await at.entries(p).count(), 1, "collection keeps the other item");
});

// ---- Photograph
check("photo", "layout and size reach another device and never move the marks", async (d) => {
  const p = await open(d, "ipad-landscape");
  const other = await open(d, "desktop");
  await reopen(p, "Я вышла к озеру");
  await p.locator(".photoPicker input").setInputFiles(new URL("../../../lake.jpg", import.meta.url).pathname);
  await at.photo(p).locator("img").waitFor();
  await at.photo(p).click();
  await at.panel(p).getByRole("button", { name: "In text" }).click();
  await at.panel(p).getByLabel("After paragraph").selectOption({ index: 1 });
  await at.panel(p).getByRole("button", { name: "Medium" }).click();
  await at.panel(p).getByRole("button", { name: "Crop" }).click();
  await at.panel(p).getByRole("button", { name: "Done" }).click();
  await saved(p);
  is(await quotes(d, "lake"), lake, "marked words");
  const stored = (await d.records("entry")).find((e) => e.id === "lake")!;
  is([stored.text === LAKE, stored.meta.photoLayout], [true, { placement: "inline", size: "medium", crop: true, anchor: LAKE.indexOf("Мне хочется") }], "stored layout");
  await other.waitForTimeout(500);
  await entry(other, "Я вышла к озеру");
  const img = at.photo(other).locator("img");
  await img.waitFor();
  const [photo, after] = await Promise.all([img.boundingBox(), mark(other, "Question", lake[2]!).boundingBox()]);
  is(photo!.y + photo!.height <= after!.y + 20, true, "the text continues below the photograph");
});

// ---- Reading
check("search", "search finds text, titles, topics and comments", async (d) => {
  const p = await open(d, "iphone", { look: "frosted-day" });
  await feed(p);
  for (const [words, count] of [["ГЕРАНЬ", 1], ["До завтрака", 1], ["фотокнига", 1], ["бабушкиного", 1], ["нет такого", 0]] as const) {
    const box = p.getByRole("searchbox");
    await box.fill(words);
    await box.press("Enter");
    is(await at.entries(p).count(), count, words);
  }
});
check("exclusions", "a default exclusion reaches every device; a temporary one ends on reload", async (d) => {
  const p = await open(d, "desktop");
  const other = await open(d, "iphone");
  const except = async (page: typeof p, name: string) => {
    await feed(page);
    await filters(page);
    await page.locator("#browse").getByRole("button", { name: /^All except/ }).click();
    await at.panel(page).getByRole("button", { name, exact: true }).click();
  };
  const dreams = async (page: typeof p) => { await feed(page); return at.entries(page).filter({ hasText: "Снилось" }).count(); };
  is(await dreams(p), 1, "before");
  await except(p, "Dream · type");
  await close(p);
  is(await dreams(p), 0, "hidden for now");
  await reload(p);
  is(await dreams(p), 1, "temporary choice ended");
  await except(p, "Dream · type");
  await at.panel(p).getByRole("button", { name: "Set as default" }).click();
  await saved(p);
  await reload(other);
  is(await dreams(other), 0, "default on the other device");
  await except(other, "Show all");
  is(await dreams(other), 1, "Show all");
  await except(other, "Restore default");
  is(await dreams(other), 0, "Restore default");
});
check("calendar", "a day and its week open from the calendar in every theme", async (d) => {
  for (const look of themes) {
    const p = await open(d, "ipad-portrait", { look });
    for (const [name, count] of [["Day", 2], ["Week", 2], ["Today", 0]] as const) {
      await section(p, "Calendar");
      await at.panel(p).getByLabel("Date", { exact: true }).fill("2026-12-17");
      await at.panel(p).getByRole("button", { name, exact: true }).click();
      is(await at.entries(p).count(), count, `${look}: ${name}`);
    }
    await p.context().close();
  }
});
check("marginalia", "filters by mark and year, and leaves out bare underlines and highlights", async (d) => {
  const p = await open(d, "ipad-landscape", { look: "cloud-mist" });
  await section(p, "Marginalia");
  const rows = p.locator("#browse .fragment");
  is(await rows.count(), 10, "all");
  await p.locator("#browse .sign-bar").getByRole("button", { name: /^Comment/ }).click();
  is(await rows.count(), 2, "Comment");
  await p.getByLabel("All years").selectOption("2025");
  is([await rows.count(), (await rows.innerText()).includes("запомнить этот звук")], [1, true], "Comment in 2025");
});
check("connections", "a star reveals its neighbours and leads to the entry and back", async (d) => {
  const p = await open(d, "ipad-landscape");
  await entry(p, "Нашла свою берёзу");
  await p.getByRole("button", { name: "Connections" }).click();
  is(await at.stars(p).count(), 2, "the entry and its direct link");
  await p.getByRole("button", { name: "＋ 1" }).click();
  is(await at.stars(p).count(), 3, "with the neighbour");
  if (next) {
    const drawn = await p.locator(".stars .links line").evaluateAll((lines) => lines.map((l) => {
      const line = l.getBoundingClientRect(), sky = l.closest("svg")!.getBoundingClientRect();
      return line.right <= sky.right && line.bottom <= sky.bottom && line.width + line.height > 60;
    }));
    is(drawn, [true, true], "the links are drawn between the stars");
  }
  await at.stars(p).filter({ hasText: next ? "Сегодня на снимке" : "2026-02-18" }).click();
  is(((await at.text(p).textContent()) ?? "").trim().startsWith("Сегодня на снимке"), true, "opens the entry");
  await at.back(p).click();
  is(await at.stars(p).count(), 3, "back to the same sky");
});
check("collection", "order is manual and removing an item leaves the original", async (d) => {
  const p = await open(d, "desktop");
  await section(p, "Collections");
  await p.locator("#browse").getByRole("button", { name: "О доме" }).click();
  await p.getByRole("button", { name: "↓" }).click();
  is((await at.entries(p).first().innerText()).startsWith("Весь вечер"), true, "new order");
  await p.getByRole("button", { name: "Remove", exact: true }).first().click();
  await saved(p);
  is(await at.entries(p).count(), 1, "one item left");
  await feed(p);
  is(await at.entries(p).filter({ hasText: "Весь вечер пересаживала" }).count(), 1, "the entry stays in the feed");
});

// ---- Keeping the text safe
check("conflict", "two versions of one entry are both shown and the chosen one reaches every device", async (d) => {
  const a = await open(d, "desktop"), b = await open(d, "ipad-landscape");
  await entry(a, "Утром рисовала тени");
  await entry(b, "Утром рисовала тени");
  await a.context().setOffline(true);
  await at.text(a).fill("Утром рисовала тени от чашки. С компьютера.");
  await saved(a, "Offline");
  await at.text(b).fill("Утром рисовала тени от чашки. С планшета.");
  await saved(b);
  await a.context().setOffline(false);
  await a.waitForFunction(() => /Conflict/.test(document.querySelector("#sync")!.textContent!), null, { timeout: 20000 });
  is((await at.text(a).inputValue()).endsWith("С компьютера."), true, "typed text is not replaced");
  await a.keyboard.press("Escape");
  await at.state(a).click();
  is((await at.panel(a).locator("p").allInnerTexts()).map((t) => t.split(". ")[1]), ["С компьютера.", "С планшета."], "both versions");
  await at.panel(a).getByRole("button", { name: "Keep this device" }).click();
  await saved(a);
  await b.waitForFunction(() => (document.querySelector("textarea") as HTMLTextAreaElement).value.endsWith("С компьютера."), null, { timeout: 15000 });
});
check("no-storage", "blocked storage warns and offers the text to copy", async (d) => {
  const p = await open(d, "iphone", { init: () => { Storage.prototype.setItem = () => { throw new DOMException("blocked", "SecurityError"); }; } });
  await p.context().setOffline(true);
  await at.text(p).fill("Это нельзя потерять.");
  await at.warning(p).click();
  is((await at.panel(p).getByRole("textbox").inputValue()).includes("Это нельзя потерять."), true, "text to copy");
});

// ---- Look and rest
check("stay-home", "nothing is requested from another address in any theme", async (d) => {
  for (const look of Object.keys(LOOKS) as Look[]) {
    const p = await open(d, "ipad-landscape", { look });
    const away: string[] = [];
    p.on("request", (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(d.baseUrl)) away.push(r.url()); });
    await p.reload();
    await at.text(p).waitFor();
    await entry(p, "Поднялась на холм");
    await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
    is(away, [], look);
    await p.context().close();
  }
});
check("no-zoom", "every field on the phone is at least 16 px", async (d) => {
  for (const look of themes) {
    const p = await open(d, "iphone", { look });
    const small = () => p.evaluate(() => [...document.querySelectorAll<HTMLElement>("input:not([type=file],[type=checkbox],[type=range]),textarea,select")]
      .filter((f) => f.offsetWidth && parseFloat(getComputedStyle(f).fontSize) < 16).map((f) => `${f.tagName} ${f.getAttribute("aria-label") || (f as HTMLInputElement).placeholder} ${getComputedStyle(f).fontSize}`));
    const found = [...await small()];
    await reopen(p, "Я вышла к озеру");
    await p.getByRole("button", { name: "Add topic" }).click();
    found.push(...await small());
    await p.keyboard.press("Escape");
    await mark(p, "Comment", lake[0]!).click();
    found.push(...await small());
    await close(p);
    await feed(p);
    await filters(p);
    found.push(...await small());
    for (const name of ["Topics", "Marginalia", "Calendar"] as const) {
      await section(p, name);
      found.push(...await small());
    }
    is([...new Set(found)], [], look);
    await p.context().close();
  }
});
check("status-bar", "the status bar takes the colour at the top of each sky", async (d) => {
  const colours: Record<string, string> = { mesh: "#cddbf0", sky: "#d5dce8", grove: "#becba8", rain: "#a6bac6", dawn: "#8cbed6", dusk: "#1f2e51", night: "#546382", water: "#87c7cf", aurora: "#4b729a", snow: "#c5ccd9" };
  for (const [sky, colour] of Object.entries(colours)) {
    const p = await open(d, "iphone", { display: { cloud: true, sky } });
    const [theme, edge] = await p.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = document.querySelector<HTMLMetaElement>("meta[name=theme-color]")!.content;
      document.body.append(probe);
      return [getComputedStyle(probe).color, getComputedStyle(document.documentElement).backgroundColor];
    });
    const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)).join(", ")})`;
    is([theme, edge], [rgb, rgb], sky);
    await p.context().close();
  }
});
check("dock-clear", "the Cloud dock has no blur behind it, and window light is off until chosen", async (d) => {
  for (const sky of ["mesh", "night"]) {
    const p = await open(d, "iphone", { display: { cloud: true, sky } });
    is(await at.dock(p).evaluate((n) => getComputedStyle(n).getPropertyValue("-webkit-backdrop-filter") || getComputedStyle(n).backdropFilter), "none", `${sky}: dock`);
    await p.getByRole("button", { name: "Appearance" }).click();
    is([await at.panel(p).getByLabel("Window light").isChecked(), await at.panel(p).getByLabel(/Memory Sky/).isChecked()], [false, false], sky);
    await p.context().close();
  }
});
check("memory-sky", "Memory Sky gives an entry its own sky and leaves the others", async (d) => {
  const p = await open(d, "ipad-landscape", { look: "cloud-mist" });
  const colour = () => p.evaluate(() => document.querySelector<HTMLMetaElement>("meta[name=theme-color]")!.content);
  await entry(p, "Первый снег");
  const mist = await colour();
  await p.getByRole("button", { name: "Appearance" }).click();
  await at.panel(p).getByLabel(/Memory Sky/).check();
  await at.panel(p).getByRole("button", { name: "Snow" }).click();
  await close(p);
  const snow = await colour();
  await entry(p, "Поднялась на холм");
  is([await colour(), snow !== mist], [mist, true], "another entry");
  await reload(p);
  await entry(p, "Первый снег");
  is(await colour(), snow, "the same entry after reload");
});
const moving = () => document.getAnimations().filter((a) => a.playState === "running").length;
check("rest", "reduced motion shows everything at rest", async (d) => {
  for (const look of Object.keys(LOOKS) as Look[]) {
    const p = await open(d, "ipad-landscape", { look });
    await reopen(p, "Я вышла к озеру");
    await p.waitForTimeout(900);
    is(await p.evaluate(moving), 0, `${look}: sheet`);
    await feed(p);
    await p.getByRole("button", { name: "Overview", exact: true }).click();
    await p.waitForTimeout(900);
    is(await p.evaluate(moving), 0, `${look}: Overview`);
    await p.context().close();
  }
});
check("settles", "Cloud comes to rest 24 seconds after a sky appears", async (d) => {
  const p = await open(d, "ipad-landscape", { display: { cloud: true, sky: "water" }, still: false, clock: "real" });
  await p.waitForTimeout(3000);
  const before = await p.evaluate(moving);
  await p.waitForTimeout(23000);
  is([before > 0, await p.evaluate(moving)], [true, 0], "moving, then still");
});

// Usage: bun test/baseline/behaviour.ts [--root <copy of the repository> | --next] [check …]
const flag = only.indexOf("--root");
const root = next ? "next" : flag < 0 ? undefined : resolve(only.splice(flag, 2)[1]!);
let failed = 0, known = 0;
const started = performance.now();
const chosen = checks.filter(([id]) => !only.length || only.includes(id));
for (const [id, what, run, defect] of chosen) {
  const diary = await startDiary(root);
  let error: Error | undefined;
  try {
    await run(diary);
  } catch (e) {
    error = e as Error;
  } finally {
    await closeEngine();
    await diary.stop();
  }
  const detail = error && "\n    " + error.message.split("\n").slice(0, 12).join("\n    ");
  if (error && defect) known++, console.log(`! ${id}: known defect: ${defect}${detail}`);
  else if (error) failed++, console.log(`✗ ${id}: ${what}${detail}`);
  else if (defect) failed++, console.log(`✗ ${id}: passes now; remove the note about the known defect`);
  else console.log(`✓ ${id}: ${what}`);
}
console.log(`\n${chosen.length} checks, ${failed} failed, ${known} known defects, ${Math.round((performance.now() - started) / 1000)} s`);
process.exit(failed || !chosen.length ? 1 : 0);
