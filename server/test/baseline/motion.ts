// The score of the diary's motion: what moves at each moment, for how long, how softly and between
// which values. A picture cannot show this. The next version must play the same score.
//
//   bun test/baseline/motion.ts                 print the score of this checkout
//   bun test/baseline/motion.ts --against main  compare it with a revision
//   bun test/baseline/motion.ts --next          compare the next version with the live diary
//   … cloud                                     only moments whose name contains every word
import type { Page } from "playwright";
import { LAKE, type Diary } from "./diary";
import { at, entry, feed, filters, open, pause, reopen, select, type Device } from "./device";
import { eachSide, options } from "./sides";

const { words, against, next } = options();
const themes: Record<string, object> = { basic: {}, frosted: { frost: true }, cloud: { cloud: true, sky: "mesh" } };
// Each theme signs its own words: signing the same ones again would take the sign away.
const unsigned: Record<string, string> = { basic: "другой стороне", frosted: "Мне хочется", cloud: "обратном пути" };
const quiet = (p: Page) => p.waitForTimeout(1800);

type Moment = { name: string; device: Device; display: object; before?: (p: Page) => Promise<unknown>; act?: (p: Page) => Promise<unknown>; listen?: number };
const moments: Moment[] = [];
for (const [theme, display] of Object.entries(themes)) {
  const add = (name: string, before: Moment["before"], act: Moment["act"], listen = 2600, device: Device = "ipad-landscape") =>
    moments.push({ name: `${theme} · ${name}`, device, display, before, act, listen });
  add("the voices in the margin arrive after the text", (p) => feed(p), (p) => at.entries(p).filter({ hasText: "Я вышла к озеру" }).first().click());
  add("the page grows quiet while typing", (p) => reopen(p, "Я вышла к озеру"), async (p) => { await at.text(p).focus(); await p.keyboard.type("а"); });
  add("the controls come back", async (p) => { await reopen(p, "Я вышла к озеру"); await at.text(p).focus(); await p.keyboard.type("а"); }, pause);
  add("the palette appears", (p) => reopen(p, "Я вышла к озеру"), (p) => select(p, "серый цвет"));
  add("a new sign arrives", async (p) => { await reopen(p, "Я вышла к озеру"); await select(p, unsigned[theme]!); }, (p) => at.palette(p).getByRole("button", { name: "Insight" }).click());
  add("the margin dots move to another line", (p) => reopen(p, "Я вышла к озеру"), async (p) => {
    const box = (await at.text(p).boundingBox())!;
    await p.mouse.move(box.x + 60, box.y + 20);
    await p.waitForTimeout(900);
    await p.mouse.move(box.x + 60, box.y + 240);
  }, 2600, "desktop");
  add("Later turns to the next entry", (p) => reopen(p, "Я вышла к озеру"), (p) => p.getByRole("navigation", { name: "Neighbouring entries" }).getByRole("button", { name: /^Later/ }).click());
  add("Overview rises into place", feed, (p) => p.getByRole("button", { name: "Overview", exact: true }).click());
  add("Shuffle changes the thoughts", async (p) => { await feed(p); await p.getByRole("button", { name: "Overview", exact: true }).click(); }, (p) => p.getByRole("button", { name: "Shuffle" }).click());
  add("a memory travels to its line and a light passes", async (p) => { await feed(p); await p.getByRole("button", { name: "Overview", exact: true }).click(); }, (p) => p.locator(".phrase").first().click(), 4500);
  add("the filters unfold", feed, filters);
}
moments.push({ name: "frosted · the light breathes", device: "ipad-landscape", display: { frost: true } });
moments.push({ name: "frosted · the light breathes at twilight", device: "ipad-landscape", display: { frost: true, frostNight: true } });
for (const sky of ["mesh", "sky", "grove", "rain", "dawn", "dusk", "night", "water", "aurora", "snow"])
  moments.push({ name: `cloud · the air of ${sky}`, device: "ipad-landscape", display: { cloud: true, sky } });
moments.push({ name: "cloud · one sky gives way to another", device: "ipad-landscape", display: { cloud: true, sky: "mesh" },
  before: (p) => p.getByRole("button", { name: "Appearance" }).click(), act: (p) => at.panel(p).getByRole("button", { name: "Water" }).click() });

/** Runs in the page: remembers every animation and transition that plays, once per kind. */
function listen() {
  const heard = new Set<string>();
  const seen = new WeakSet<Animation>();
  Object.assign(globalThis, { heard });
  // An interrupted fade starts wherever the last one stopped, so opacity is kept to the nearest 0.05.
  const round = (v: unknown) => String(v).replace(/-?\d+\.\d+/g, (n) => String(+(+n).toFixed(2)));
  const note = () => {
    for (const a of document.getAnimations()) {
      if (seen.has(a)) continue;
      seen.add(a);
      const effect = a.effect as KeyframeEffect;
      const t = effect.getTiming();
      const kind = "transitionProperty" in a ? "transition" : "animation";
      const frames = effect.getKeyframes().map(({ offset, computedOffset, composite, easing, ...values }) =>
        `${Math.round((computedOffset as number) * 100)}% ${Object.entries(values).map(([k, v]) => `${k} ${k === "opacity" ? +(Math.round(+v! * 20) / 20).toFixed(2) : round(v)}`).join(", ")}${easing !== "linear" && easing !== t.easing ? ` ${easing}` : ""}`);
      heard.add(`${kind} ${Math.round(Number(t.duration))} ms${t.delay! > 0 ? ` after ${Math.round(t.delay!)} ms` : ""}, ${t.easing}${t.iterations === Infinity ? ", endless" : ""}${t.direction !== "normal" ? `, ${t.direction}` : ""}: ${frames.join(" → ")}`);
    }
    requestAnimationFrame(note);
  };
  requestAnimationFrame(note);
}

async function play(diary: Diary) {
  const score: Record<string, string[]> = {};
  for (const m of chosen) {
    const p = await open(diary, m.device, { display: m.display, still: false, clock: "real" });
    try {
      if (m.before) await m.before(p);
      if (m.act) await quiet(p);
      await p.evaluate(listen);
      if (m.act) await m.act(p);
      await p.waitForTimeout(m.listen ?? 1500);
      score[m.name] = (await p.evaluate(() => [...(globalThis as any).heard] as string[])).sort();
    } catch (e) {
      throw new Error(`${m.name}: ${(e as Error).message}`);
    }
    // Moments that write must not change the entry for the next one.
    if (await at.text(p).isVisible()) await restore(p);
    await p.context().close();
  }
  return score;
}
async function restore(p: Page) {
  const now = await at.text(p).inputValue();
  if (now !== LAKE && now.includes("Я вышла к озеру")) {
    await at.text(p).fill(LAKE);
    await p.waitForFunction(() => document.querySelector("#sync")?.textContent === "Saved");
    await p.waitForTimeout(600);
  }
}

const chosen = moments.filter((m) => words.every((w) => m.name.includes(w)));
if (!chosen.length) throw new Error("No moment matches: " + words.join(" "));
const sides: Record<string, Record<string, string[]>> = {};
await eachSide({ against, next }, async (diary, side) => { sides[side] = await play(diary); });
let differ = 0;
for (const { name } of chosen) {
  const now = sides.current![name]!, was = sides.reference?.[name];
  if (!was) { console.log(`\n${name}\n${now.map((l) => "  " + l).join("\n") || "  still"}`); continue; }
  const lost = was.filter((l) => !now.includes(l)), added = now.filter((l) => !was.includes(l));
  if (!lost.length && !added.length) continue;
  differ++;
  console.log(`\n≠ ${name}\n${[...lost.map((l) => "  - " + l), ...added.map((l) => "  + " + l)].join("\n")}`);
}
console.log(`\n${chosen.length} moments${against ? `, ${differ} differ from ${against}` : ""}`);
process.exit(differ ? 1 : 0);
