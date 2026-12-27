// The built app from outside: sign-in in WebKit, then sync, live updates, photos, export and
// backups over real HTTP. Run with `bun run test:e2e`.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, devices, webkit } from "playwright";
import { openJournal } from "~/data/journal-store";
import { signInTo, startBuilt } from "../test/built";
import { PASSWORD } from "../test/helpers";

let app: Awaited<ReturnType<typeof startBuilt>>;
let browser: Browser;
beforeAll(async () => {
  app = await startBuilt();
  browser = await webkit.launch();
});
afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

const until = async (what: string, cond: () => unknown, ms = 5000) => {
  for (const end = Date.now() + ms; !(await cond()); await Bun.sleep(20))
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
};
const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

test("sign in, write, find the words again", async () => {
  const page = await browser.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  await page.goto(app.baseUrl);
  expect(new URL(page.url()).pathname).toBe("/login");
  // The sign-in stylesheet is the one file that loads without a session.
  expect(await page.locator("main").evaluate((e) => getComputedStyle(e).width)).toBe("360px");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const sheet = page.getByRole("textbox", { name: "Freewriting" });
  await sheet.waitFor();
  expect((await sheet.textContent())?.trim()).toBe("");
  await sheet.click();
  await page.keyboard.type("Утро у окна.");
  await page.locator("#sync", { hasText: "Saved" }).waitFor();
  await page.keyboard.press("Escape"); // the controls step back while a person writes
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  await page.locator(".entry", { hasText: "Утро у окна." }).click();
  expect((await sheet.textContent())?.trim()).toBe("Утро у окна.");
  expect(problems).toEqual([]);
  await page.close();
});

test("the built stylesheet leads only to files of the build", async () => {
  const assets = join(import.meta.dir, "../dist/client/assets");
  const files = await readdir(assets);
  const css = await Bun.file(
    join(
      assets,
      files.find((f) => f.endsWith(".css"))!,
    ),
  ).text();
  const links = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!.replace(/^["']|["']$/g, ""));
  expect(links.length).toBeGreaterThan(15);
  const lost = links.filter((l) => !l.startsWith("data:") && !files.includes(l.slice(8)));
  expect(lost).toEqual([]);
});

test("nothing but the sign-in page is served without a session", async () => {
  const [asset] = await readdir(join(import.meta.dir, "../dist/client/assets"));
  const get = (path: string, f = fetch) => f(`${app.baseUrl}${path}`, { redirect: "manual" });
  expect((await get("/")).status).toBe(303);
  expect((await get(`/assets/${asset}`)).status).toBe(303);
  expect((await get("/api/changes?since=0")).status).toBe(401);

  const mine = await signInTo(app.baseUrl);
  const file = await get(`/assets/${asset}`, mine);
  expect(file.status).toBe(200);
  expect(file.headers.get("cache-control")).toContain("immutable");
  expect((await get("/no-such-page", mine)).status).toBe(404);
  expect((await get("/..%2f..%2fpackage.json", mine)).status).toBe(404);
  const page = await get("/", mine);
  expect(page.headers.get("content-security-policy")).toContain("connect-src 'self'");
  expect(page.headers.get("x-frame-options")).toBe("DENY");
  expect(page.headers.get("cache-control")).toBe("private, no-cache");
});

test("two devices: writing, live delivery, photos and export", async () => {
  const memory = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };
  const open = async () =>
    openJournal({ fetch: await signInTo(app.baseUrl), storage: memory(), base: app.baseUrl });
  const [ipad, mac] = [await open(), await open()];
  const { id, saved } = ipad.createEntry("Утро. Иней на берёзе.");
  expect((await saved).status).toBe("ok");
  await until("live delivery", () => mac.get("entry", id));

  // The stream outlives the server's 60 s idle limit only through its pings; here: a second event.
  mac.put("entry", id, { text: "Утро. Иней на старой берёзе." });
  await until("delivery back", () => ipad.get("entry", id)?.text.includes("старой"));

  const photo = await ipad.uploadPhoto(new Blob([png], { type: "image/png" }), { entryId: id });
  await until("the photo record", () => mac.get("attachment", photo.id));
  const mine = await signInTo(app.baseUrl);
  const got = await mine(mac.photoUrl(photo.id));
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(png);

  const tar = new TextDecoder().decode(await (await mine("/api/export")).arrayBuffer());
  expect(tar).toContain("старой берёзе");
  expect(tar).toContain(`attachments/${photo.id}.png`);
  await Promise.all([ipad.signOut(), mac.signOut()]);
});

test("a backup is written at start and on request", async () => {
  const mine = await signInTo(app.baseUrl);
  const info = async () => (await mine("/api/info")).json();
  await until("the first backup", async () => (await info()).lastBackup);
  await Bun.sleep(1100); // backup names have one-second resolution
  const res = await mine("/api/backup", { method: "POST", headers: { "X-Journal-Client": "1" } });
  expect((await res.json()).counts.entry).toBe(2);
  expect((await readdir(join(app.dir, "backups"))).length).toBeGreaterThanOrEqual(2);
});

test("on a phone Dream lets go and Topic stays right after the words", async () => {
  for (const look of [{}, { frost: true }, { cloud: true }]) {
    const context = await browser.newContext({ ...devices["iPhone 15"] });
    await context.addInitScript(
      (d) => localStorage.setItem("ursa.display", d),
      JSON.stringify(look),
    );
    const page = await context.newPage();
    await page.goto(app.baseUrl);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).tap();
    const sheet = page.getByRole("textbox", { name: "Freewriting" });
    await sheet.waitFor();
    const dream = page.locator("#tools button", { hasText: "Dream" });
    const fill = () => dream.evaluate((b) => getComputedStyle(b).backgroundColor);
    const off = await fill();
    await dream.tap();
    await dream.tap();
    await until("Dream looks off again", async () => (await fill()) === off);

    await sheet.tap();
    await page.keyboard.type("Снег у крыльца.");
    await page.keyboard.press("Escape");
    const words = (await sheet.locator("p").last().boundingBox())!;
    const topic = page.getByRole("button", { name: "Add topic" });
    const place = (await topic.boundingBox())!;
    expect(place.y - words.y - words.height).toBeLessThan(30);
    await page.touchscreen.tap(place.x + place.width / 2, place.y + place.height / 2);
    await page.getByRole("textbox", { name: "Topic" }).fill("Зима");
    await page.locator("#choices button, #apply").filter({ visible: true }).first().tap();
    await page.locator("#left .tag", { hasText: "Зима" }).waitFor();
    await page.locator("#sync", { hasText: "Saved" }).waitFor();
    await context.close();
  }
});

test("a stalled connection or a lost session never leaves a blank page", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const url = app.baseUrl.replace("127.0.0.1", "localhost"); // service workers need a trusted name
  await page.goto(url);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const sheet = page.getByRole("textbox", { name: "Freewriting" });
  await sheet.waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);

  await page.route("**/api/changes*", () => {}); // never answered
  await page.reload();
  await sheet.waitFor({ timeout: 10_000 });
  await page.unroute("**/api/changes*");

  // The scripts are asked for while the session is gone: the answer is the sign-in page.
  const cookies = await context.cookies();
  await context.clearCookies();
  const kept = await page.evaluate(async () => {
    const [name] = await caches.keys();
    const cache = await caches.open(name!);
    const scripts = [...document.querySelectorAll<HTMLLinkElement>("link[rel=modulepreload]")];
    for (const { href } of scripts) {
      await cache.delete(href);
      await fetch(href, { cache: "reload" });
    }
    await new Promise((done) => setTimeout(done, 300));
    const wrong = [];
    for (const key of await cache.keys())
      if (key.url.includes("/assets/") && (await cache.match(key))!.redirected) wrong.push(key.url);
    return { asked: scripts.length, wrong };
  });
  expect(kept.asked).toBeGreaterThan(0);
  expect(kept.wrong).toEqual([]);
  await context.addCookies(cookies);
  await page.reload();
  await sheet.waitFor({ timeout: 10_000 });
  await context.close();
});

test("the dock stands above the bar iPadOS shows with a hardware keyboard", async () => {
  for (const look of [{ frost: true }, { cloud: true }]) {
    const context = await browser.newContext({ ...devices["iPad Pro 11 landscape"] });
    await context.addInitScript((d) => {
      localStorage.setItem("ursa.display", d);
      // The bar itself exists only on a device: here the page is told that 70 px are covered.
      const view = window.visualViewport!;
      const state = window as unknown as { covered: number; slid: number };
      state.covered = state.slid = 0;
      Object.defineProperty(view, "offsetTop", { get: () => state.slid });
      Object.defineProperty(view, "height", {
        get: () => document.documentElement.clientHeight - state.covered,
      });
    }, JSON.stringify(look));
    const page = await context.newPage();
    await page.goto(app.baseUrl);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).tap();
    await page.getByRole("textbox", { name: "Freewriting" }).waitFor();
    const gap = (covered: number) =>
      page.evaluate((px) => {
        (window as unknown as { covered: number }).covered = px;
        window.visualViewport!.dispatchEvent(new Event("resize"));
        const { bottom } = document.querySelector(".dock #new")!.getBoundingClientRect();
        return document.documentElement.clientHeight - bottom;
      }, covered);
    const usual = await gap(0);
    // Scrolling slides fixed things up by the height of the bar: the lift gives way to it, and the
    // surface of the dock goes on below the edge.
    const lifted = await gap(70);
    const slide = (px: number) =>
      page.evaluate((px) => {
        (window as unknown as { slid: number }).slid = px;
        document.querySelector<HTMLElement>(".dock")!.style.translate = `0 ${-px}px`;
        dispatchEvent(new Event("scroll"));
      }, px);
    const button = () =>
      page.evaluate(
        () =>
          document.documentElement.clientHeight -
          document.querySelector(".dock #new")!.getBoundingClientRect().bottom,
      );
    for (const px of [30, 70]) {
      await slide(px);
      await page.waitForTimeout(100);
      expect(Math.abs((await button()) - lifted)).toBeLessThanOrEqual(1);
    }
    const below = await page.evaluate(() => {
      const dock = document.querySelector(".dock")!;
      const after = parseFloat(getComputedStyle(dock, "::after").height) || 0;
      return dock.getBoundingClientRect().bottom + after - document.documentElement.clientHeight;
    });
    expect(below).toBeGreaterThanOrEqual(50);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/slid-${Object.keys(look)[0]}.png` });
    await slide(0);
    expect(await gap(70)).toBeGreaterThanOrEqual(70);
    expect(await gap(400)).toBe(usual); // an on-screen keyboard covers the dock, as before
    expect(await gap(0)).toBe(usual);
    await gap(70);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/bar-${Object.keys(look)[0]}.png` });
    await context.close();
  }
});

test("a bookmark waits in Overview and sound stands beside day and night", async () => {
  const page = await browser.newPage({ viewport: { width: 1194, height: 834 } });
  await page.goto(app.baseUrl);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const sheet = page.getByRole("textbox", { name: "Freewriting" });
  await sheet.click();
  await page.keyboard.type("Вернуться к этой мысли.");
  await page.locator("#sync", { hasText: "Saved" }).waitFor();
  await page.keyboard.press("Escape");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await dialog.getByRole("button", { name: "Bookmark" }).click();

  await page.getByRole("button", { name: "Journal", exact: true }).first().click();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  const shelf = page.getByRole("region", { name: "Bookmarks" });
  await shelf.locator(".bookmark").click();
  expect((await sheet.textContent())?.trim()).toBe("Вернуться к этой мысли.");
  await page.getByRole("button", { name: "← Back" }).first().click();
  await shelf.getByRole("button", { name: "Remove bookmark" }).click();
  expect(await shelf.count()).toBe(0);

  const sound = page.getByRole("button", { name: "Sound", exact: true });
  await sound.click();
  await dialog.getByRole("button", { name: "Rain" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  expect(await sound.getAttribute("data-playing")).toBe("true");
  await page.getByRole("button", { name: "Appearance" }).click();
  expect(await dialog.getByText("Sound").count()).toBe(0);
  await page.close();
});

test("the editor: system formatting, undo within one entry, another device, the feed", async () => {
  const problems: string[] = [];
  const device = async () => {
    const context = await browser.newContext({ viewport: { width: 1194, height: 834 } });
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => m.text().includes("tiptap") && problems.push(m.text()));
    await page.goto(app.baseUrl);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    const sheet = page.getByRole("textbox", { name: "Freewriting" });
    await sheet.waitFor();
    const palette = page.getByRole("toolbar", { name: "Mark selection" });
    const dialog = page.getByRole("dialog");
    return {
      page,
      sheet,
      palette,
      saved: () => page.locator("#sync", { hasText: "Saved" }).waitFor(),
      feed: async () => {
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: "Journal", exact: true }).first().click();
      },
      format: async (name: string) => {
        await palette.getByRole("button", { name: "Format" }).click();
        await dialog.getByRole("button", { name }).click();
      },
    };
  };
  const ipad = await device();
  const { page, sheet, palette, saved, feed, format } = ipad;
  const card = (p: typeof page, words: string) => p.locator(".entry", { hasText: words });

  // What the B, I and U of the iPadOS bar do: an editing command, with only a caret on the sheet.
  await sheet.click();
  await page.keyboard.type("Дождь ");
  for (const [command, tag] of [
    ["bold", "strong"],
    ["italic", "em"],
    ["underline", "u"],
  ] as const) {
    await page.evaluate((c) => document.execCommand(c), command);
    await page.keyboard.type(command);
    await page.evaluate((c) => document.execCommand(c), command);
    await page.keyboard.type(" ");
    expect(await sheet.locator(tag).textContent()).toBe(command);
  }
  await saved();

  // Opening another entry and undoing there must not bring the first one's words along.
  await feed();
  await page.getByRole("button", { name: "Write", exact: true }).first().click();
  await sheet.click();
  await page.keyboard.type("Черника у болота.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- кружка");
  await saved();
  await feed();
  await card(page, "Дождь").click();
  await sheet.click();
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+z");
  expect(await sheet.textContent()).toStartWith("Дождь bold");

  // Two formats one after another without selecting again.
  const mac = await device();
  await mac.feed();
  await card(mac.page, "Черника").click();
  await feed();
  await card(page, "Черника").click();
  await sheet
    .locator("p")
    .first()
    .dblclick({ position: { x: 20, y: 12 } });
  await palette.waitFor();
  await format("bold");
  await format("italic");
  expect(await sheet.locator("strong em, em strong").textContent()).toBe("Черника");
  await palette.getByRole("button", { name: "Honey" }).click();
  await page.locator("#paint i.gold").waitFor();
  await saved();

  // Formatting alone, with the same words, reaches the other device.
  await until("formatting on the other device", () => mac.sheet.locator("strong").count());

  await feed();
  const body = card(page, "Черника").locator(".entry-body");
  expect(await body.textContent()).toContain("• кружка");
  const look = await body
    .locator("span", { hasText: /^Черника$/ })
    .last()
    .evaluate((n) => [getComputedStyle(n).fontWeight, getComputedStyle(n).fontStyle]);
  expect(look).toEqual(["700", "italic"]);
  expect(problems).toEqual([]);
  await Promise.all([page.context().close(), mac.page.context().close()]);
});

test("the sign-in lock counts by connection, not by a header the client invents", async () => {
  const attempt = (ip: string) =>
    fetch(`${app.baseUrl}/login`, {
      method: "POST",
      headers: { Origin: app.baseUrl, "x-journal-client-ip": ip, "x-forwarded-for": ip },
      body: new URLSearchParams({ password: "wrong" }),
    });
  for (let i = 0; i < 5; i++) expect((await attempt(`10.0.0.${i}`)).status).toBe(401);
  expect((await attempt("10.0.0.9")).status).toBe(429);
});

test("the log holds no diary text", async () => {
  const log = await app.stop();
  expect(log).toContain("POST /api/sync 200");
  expect(log).not.toMatch(/берёз|Утро/);
});
