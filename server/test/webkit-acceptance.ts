// WebKit acceptance on a disposable local server with fictitious data.
import { devices, webkit, type BrowserContext, type Page } from "playwright";
import { resolve } from "node:path";
import { PASSWORD, startBrowserTest } from "./helpers";

const { baseUrl, stop } = await startBrowserTest();
const results: string[] = [];
const RUN = Date.now().toString(36);
const ok = (s: string) => {
  results.push(`✓ ${s}`);
  console.log(`✓ ${s}`);
};
const fail = (s: string) => {
  results.push(`✗ ${s}`);
  console.log(`✗ ${s}`);
  process.exitCode = 1;
};
const check = (cond: unknown, s: string) => (cond ? ok(s) : fail(s));

const browser = await webkit.launch();
const ipadCtx = await browser.newContext({ ...devices["iPad (gen 7)"] });
const macCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const phoneCtx = await browser.newContext({ ...devices["iPhone 13"] });

async function signIn(ctx: BrowserContext) {
  const p = await ctx.newPage();
  await p.goto(`${baseUrl}/_journal/check.html`);
  await p.fill("input[type=password]", PASSWORD);
  await p.click("button");
  await p.waitForURL(/check\.html/);
  await p.waitForSelector("#status b");
  return p;
}
const status = (p: Page) => p.locator("#status b").first().textContent();
const waitStatus = (p: Page, s: string, timeout = 10000) => p.waitForFunction((s) => document.querySelector("#status b")?.textContent === s, s, { timeout });

try {
  // 1. Without sign-in
  const anon = await browser.newContext();
  const ap = await anon.newPage();
  await ap.goto(`${baseUrl}/`);
  check(ap.url().includes("/login"), "without sign-in the journal redirects to /login");
  for (const path of ["/api/changes?since=0", "/api/events", "/api/attachments/ph-birch-1/content", "/api/export", "/marginalia.html"]) {
    const r = await anon.request.get(`${baseUrl}${path}`, { maxRedirects: 0 });
    check(r.status() === 401 || r.status() === 303, `without sign-in ${path} → ${r.status()}`);
  }
  await ap.fill("input[type=password]", "wrong-password-1");
  await ap.click("button");
  check((await ap.textContent(".error")) === "Wrong password.", "wrong password is refused");

  const ipad = await signIn(ipadCtx);
  const mac = await signIn(macCtx);
  check((await status(ipad)) === "Saved", "iPad signed in, status Saved");

  // 2. Create on iPad, see on the Mac, measure delay
  await ipad.click("#new");
  await ipad.click("#text");
  await ipad.keyboard.press("End");
  const marker = `Проверка ${Date.now().toString(36)}: снег, ёлки, тишина.`;
  await ipad.evaluate(() => { (window as any).__states = []; new MutationObserver(() => (window as any).__states.push(document.querySelector("#status b")?.textContent)).observe(document.querySelector("#status")!, { childList: true, subtree: true }); });
  await ipad.keyboard.type(` ${marker}`);
  const t0 = Date.now();
  await waitStatus(ipad, "Saved");
  const savedMs = Date.now() - t0;
  const states: string[] = await ipad.evaluate(() => (window as any).__states);
  check(states.includes("Saving") && states.at(-1) === "Saved", `status went Saving → Saved (${[...new Set(states)].join(" → ")})`);
  await mac.waitForFunction((m) => [...document.querySelectorAll("#list li")].some((li) => li.textContent!.includes("Тестовая запись")) && (window as any).__lastMarker !== m, marker);
  const entryLi = mac.locator("#list li", { hasText: "Тестовая запись" }).first();
  await entryLi.click();
  await mac.waitForFunction((m) => (document.querySelector("#text") as HTMLTextAreaElement).value.includes(m), marker, { timeout: 10000 });
  const seenMs = Date.now() - t0;
  ok(`Cyrillic entry from iPad visible on the Mac: Saved after ${savedMs} ms (after the last keystroke, incl. 300 ms batching), on the Mac after ${seenMs} ms`);

  // Photo on iPad
  await ipad.setInputFiles("#photo", resolve(import.meta.dir, "../../lake.jpg"));
  await mac.waitForSelector("#details img", { timeout: 10000 });
  const imgOk = await mac.evaluate(() => { const i = document.querySelector("#details img") as HTMLImageElement; return i.complete && i.naturalWidth > 0; });
  check(imgOk, "photo uploaded on iPad shows on the Mac");

  // Comment + two continuations
  await ipad.click("#comment");
  await ipad.click("#continue");
  await waitStatus(ipad, "Saved");
  const ipadSource = ipad.locator("#list li", { hasText: "Тестовая запись" }).first();
  await ipadSource.click();
  await ipad.click("#continue");
  await waitStatus(ipad, "Saved");
  await ipadSource.click();
  await mac.locator("#list li", { hasText: "Тестовая запись" }).first().click();
  await mac.waitForFunction(() => /2 continuation\(s\)/.test(document.querySelector("#details")!.textContent!) && /1 comment/.test(document.querySelector("#details")!.textContent!), null, { timeout: 10000 });
  ok("comment and two continuations visible on the Mac");

  // Phone: open a continuation and go back to the source passage
  const phone = await signIn(phoneCtx);
  await phone.locator("#list li", { hasText: "Продолжение" }).first().tap();
  await phone.locator("[data-back]").first().tap();
  check((await phone.inputValue("#text")).includes(marker), "phone: from a continuation back to the source passage (touch)");

  // 3. Edit text before the passage, reopen, check the anchor
  await ipad.click("#text");
  await ipad.keyboard.press("Home");
  await ipad.keyboard.press("Meta+ArrowUp");
  await ipad.evaluate(() => { const t = document.querySelector("#text") as HTMLTextAreaElement; t.setSelectionRange(0, 0); });
  await ipad.keyboard.type(`Новый абзац ${RUN}.\n`);
  await waitStatus(ipad, "Saved");
  await ipad.reload();
  await ipad.waitForSelector("#status b");
  await ipad.locator("#list li", { hasText: `Новый абзац ${RUN}` }).first().click();
  const anchorOk = await ipad.evaluate(() => /«Тестовая запись\.» \[☆\] at \d+–\d+/.test(document.querySelector("#details")!.textContent!) && (() => { const t = (document.querySelector("#text") as HTMLTextAreaElement).value; const m = document.querySelector("#details")!.textContent!.match(/at (\d+)–(\d+)/)!; return t.slice(+m[1], +m[2]) === "Тестовая запись."; })());
  check(anchorOk, "after inserting a paragraph before the mark and reopening, the mark still covers «Тестовая запись.»");

  // 4. Offline while typing
  await ipadCtx.setOffline(true);
  await ipad.click("#text");
  await ipad.keyboard.press("End");
  await ipad.evaluate(() => { const t = document.querySelector("#text") as HTMLTextAreaElement; t.setSelectionRange(t.value.length, t.value.length); });
  await ipad.keyboard.type(" Пишу без сети.");
  await waitStatus(ipad, "Offline");
  ok("typing without network: status Offline");
  const local = await ipad.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith(":outbox") && localStorage.getItem(k)!.includes("Пишу без сети")));
  check(local, "unsent text is kept in local storage");
  await ipadCtx.setOffline(false);
  await ipad.evaluate(() => window.dispatchEvent(new Event("online")));
  await waitStatus(ipad, "Saved", 20000);
  await mac.locator("#list li", { hasText: `Новый абзац ${RUN}` }).first().click();
  await mac.waitForFunction(() => (document.querySelector("#text") as HTMLTextAreaElement).value.includes("Пишу без сети."), null, { timeout: 10000 });
  const copies = await mac.locator("#list li", { hasText: `Новый абзац ${RUN}` }).count();
  check(copies === 1, "after reconnecting the text arrives once, no duplicate entry");

  // Conflict: both edit the same entry, the Mac offline
  await macCtx.setOffline(true);
  await mac.click("#text");
  await mac.evaluate(() => { const t = document.querySelector("#text") as HTMLTextAreaElement; t.setSelectionRange(t.value.length, t.value.length); });
  await mac.keyboard.type(" Правка с компьютера.");
  await waitStatus(mac, "Offline");
  await ipad.click("#text");
  await ipad.evaluate(() => { const t = document.querySelector("#text") as HTMLTextAreaElement; t.setSelectionRange(t.value.length, t.value.length); });
  await ipad.keyboard.type(" Правка с iPad.");
  await waitStatus(ipad, "Saved");
  await macCtx.setOffline(false);
  await mac.evaluate(() => window.dispatchEvent(new Event("online")));
  await waitStatus(mac, "Conflict", 20000);
  const both = await mac.locator(".conflict pre").allTextContents();
  check(both[0]!.includes("Правка с компьютера.") && both[1]!.includes("Правка с iPad."), "conflict: the Mac shows both versions");
  check((await mac.inputValue("#text")).includes("Правка с компьютера."), "conflict: text typed on the Mac is not overwritten");
  await mac.click("text=Keep both, joined");
  await waitStatus(mac, "Saved");
  await ipad.locator("#list li", { hasText: `Новый абзац ${RUN}` }).first().click();
  const merged = await ipad.waitForFunction(() => { const v = (document.querySelector("#text") as HTMLTextAreaElement).value; return v.includes("Правка с компьютера.") && v.includes("Правка с iPad."); }, null, { timeout: 10000 }).then(() => true, () => false);
  check(merged, "conflict resolved as both versions joined; the iPad receives the joined text");

  // Local storage refused
  const broken = await browser.newContext();
  await broken.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException("blocked", "SecurityError"); }; });
  const bp = await signIn(broken);
  check((await bp.textContent("#status"))!.includes("Local storage unavailable"), "local storage refused: the page warns and offers Copy");

  // Sign-out
  await phone.click("text=Sign out");
  await phone.waitForURL(/\/login/);
  const after = await phoneCtx.request.get(`${baseUrl}/api/changes?since=0`);
  check(after.status() === 401, "after sign-out the API answers 401");
} catch (e) {
  fail(`stopped: ${(e as Error).message.split("\n").slice(0, 12).join(" | ")}`);
} finally {
  await browser.close();
  await stop();
  console.log(`\n${results.filter((r) => r.startsWith("✓")).length} passed, ${results.filter((r) => r.startsWith("✗")).length} failed`);
}
