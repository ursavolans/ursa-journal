// How the baseline reaches the diary: by what a person sees where possible.
// Everything tied to the current page structure is gathered here, so the next version
// can supply its own `at` and run the same checks.
import { webkit, type Browser, type Locator, type Page } from "playwright";
import { NOW, type Diary } from "./diary";

export const DEVICES = {
  iphone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  "ipad-portrait": { viewport: { width: 834, height: 1194 }, isMobile: true, hasTouch: true },
  "ipad-landscape": { viewport: { width: 1194, height: 834 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
} as const;
export type Device = keyof typeof DEVICES;

/** Appearance as the diary itself keeps it on a device. The next version reads the same key. */
export const LOOKS = {
  "basic-day": {},
  "basic-night": { dark: true },
  "frosted-day": { frost: true, frostNight: false },
  "frosted-twilight": { frost: true, frostNight: true },
  "cloud-mist": { cloud: true, sky: "mesh" },
  "cloud-night": { cloud: true, sky: "night" },
} as const;
export type Look = keyof typeof LOOKS;

export const at = {
  text: (p: Page) => p.getByRole("textbox", { name: "Freewriting" }),
  state: (p: Page) => p.locator("#sync"),
  panel: (p: Page) => p.getByRole("dialog"),
  palette: (p: Page) => p.getByRole("toolbar", { name: "Mark selection" }),
  marks: (p: Page) => p.locator("#rail .symbol"),
  topics: (p: Page) => p.locator("#left .tag"),
  entries: (p: Page) => p.locator("#browse .entry"),
  heading: (p: Page) => p.locator("#browse h1"),
  back: (p: Page) => p.locator("#back:visible, #browse button:text-is('← Back'):visible").first(),
  dock: (p: Page) => p.getByLabel("Journal navigation"),
  sources: (p: Page) => p.locator("#sources button"),
  photo: (p: Page) => p.getByRole("button", { name: "Photo layout" }),
  stars: (p: Page) => p.locator(".sky button:has-text('✧'), .stars .star > button:first-child"),
  warning: (p: Page) => p.getByRole("button", { name: /Unsaved/ }),
};

let browser: Browser | undefined;
export const engine = async () => (browser ??= await webkit.launch());
export const closeEngine = async () => { await browser?.close(); browser = undefined; };

type Options = { look?: Look; display?: object; still?: boolean; clock?: "fixed" | "real"; init?: () => void };
export async function open(diary: Diary, device: Device, { look = "basic-day", display, still = true, clock = "fixed", init }: Options = {}) {
  const context = await (await engine()).newContext({
    ...DEVICES[device], deviceScaleFactor: 1, locale: "en-GB", timezoneId: "Europe/Helsinki", reducedMotion: still ? "reduce" : "no-preference",
  });
  const [name, value] = diary.cookie.split("=") as [string, string];
  await context.addCookies([{ name, value, url: diary.baseUrl }]);
  await context.addInitScript((shown) => {
    try { if (!localStorage.getItem("ursa.display")) localStorage.setItem("ursa.display", shown); } catch {}
  }, JSON.stringify(display ?? LOOKS[look]));
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  if (clock === "fixed") await page.clock.setFixedTime(new Date(NOW));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${diary.baseUrl}/`);
  await at.text(page).waitFor();
  return Object.assign(page, { errors });
}
export const saved = (p: Page, label = "Saved") =>
  p.waitForFunction((want) => document.querySelector("#sync")?.textContent === want, label, { timeout: 15000 });
export async function reload(p: Page) {
  await p.reload();
  await at.text(p).waitFor();
  await saved(p);
}
/** The controls fade while writing; a tap beside the text brings them back. */
export async function pause(p: Page) {
  await at.text(p).evaluate((n) => (n as HTMLElement).blur());
  await p.mouse.click(3, 500);
  await p.getByRole("button", { name: "More", exact: true }).waitFor();
  await p.waitForTimeout(400);
}
export const close = (p: Page) => at.panel(p).getByRole("button", { name: "Close" }).click();

/** Answers the next browser dialogs in order; an unexpected dialog fails the check. */
export function answer(p: Page, ...replies: (string | boolean)[]) {
  const asked: string[] = [];
  const listen = async (d: import("playwright").Dialog) => {
    asked.push(d.message());
    const reply = replies.shift();
    if (reply === undefined || reply === false) await d.dismiss();
    else await d.accept(reply === true ? undefined : reply);
    if (!replies.length) p.off("dialog", listen);
  };
  p.on("dialog", listen);
  return asked;
}

const basic = (p: Page) => p.locator("#basic").isVisible();
export async function feed(p: Page) {
  await p.getByRole("button", { name: "Journal", exact: true }).first().click();
  await at.heading(p).waitFor();
}
export async function section(p: Page, name: "Topics" | "Marginalia" | "Collections" | "Calendar") {
  await feed(p);
  if (await basic(p)) {
    if (name === "Calendar") await filters(p);
    await p.locator("#browse").getByRole("button", { name, exact: true }).click();
  } else {
    await p.getByRole("button", { name: "Menu", exact: true }).click();
    await at.panel(p).getByRole("button", { name, exact: true }).click();
  }
}
export async function filters(p: Page) {
  const button = p.getByRole("button", { name: "Filters", exact: true });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
}
export async function entry(p: Page, words: string) {
  await feed(p);
  await at.entries(p).filter({ hasText: words }).first().click();
  await at.text(p).waitFor();
}
/** Selects a passage the way a person would leave it: focused, with the palette open. */
export async function select(p: Page, words: string) {
  await at.text(p).evaluate((node, words) => {
    const field = node as HTMLTextAreaElement, start = field.value.indexOf(words);
    if (start < 0) throw new Error("not in the entry: " + words);
    field.focus();
    field.setSelectionRange(start, start);
    // The same passage selected twice in a row is not a new selection.
    setTimeout(() => field.setSelectionRange(start, start + words.length), 100);
  }, words);
  await p.waitForFunction((words) => document.getSelection()!.toString() === words || [...document.querySelectorAll("textarea")]
    .some((f) => f.value.slice(f.selectionStart, f.selectionEnd) === words), words);
  await at.palette(p).waitFor();
  await p.waitForTimeout(400);
}
export async function caret(p: Page, position: number) {
  await at.text(p).evaluate((node, position) => {
    const field = node as HTMLTextAreaElement;
    field.focus();
    field.setSelectionRange(position, position);
  }, position);
}
export const mark = (p: Page, name: string, words: string): Locator => p.getByRole("button", { name: `${name} · ${words}`, exact: true });
export async function reopen(p: Page, words: string) {
  await entry(p, words);
  await at.marks(p).first().waitFor();
}
