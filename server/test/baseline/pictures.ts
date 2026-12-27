// Baseline pictures: the same screens drawn by two versions in the same WebKit, side by side.
// Nothing is committed: a picture depends on the engine and fonts of the machine that drew it,
// so the reference is a git revision, drawn again each time.
//
//   bun test/baseline/pictures.ts                 this checkout only
//   bun test/baseline/pictures.ts --against main  this checkout beside a revision
//   bun test/baseline/pictures.ts --next          the live diary beside the next version
//   … iphone cloud                                only pictures whose name contains every word
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright";
import type { Diary } from "./diary";
import { at, close, closeEngine, DEVICES, engine, entry, feed, filters, LOOKS, open, reopen, section, type Device, type Look } from "./device";
import { eachSide, options } from "./sides";

const out = join(import.meta.dir, "../.baseline");
const { words, against, next } = options();

type Shot = { name: string; device: Device; display: object; screens: [string, (p: Page) => Promise<void>][] };
/** The margin dots stay at the line the pointer passed last: let it always be the first one. */
async function park(p: Page) {
  const line = (await at.text(p).isVisible()) ? await at.text(p).boundingBox() : null;
  if (line) for (const step of [8, 12]) await p.mouse.move(line.x + step, line.y + step);
  await p.mouse.move(0, 0);
}
const key: Shot["screens"] = [
  ["blank", async () => {}],
  ["entry", (p) => reopen(p, "Я вышла к озеру")],
  ["photo", async (p) => { await entry(p, "Поднялась на холм"); await at.photo(p).locator("img").waitFor(); }],
  ["feed", feed],
  ["overview", async (p) => { await feed(p); await p.getByRole("button", { name: "Overview", exact: true }).click(); }],
];
const more: Shot["screens"] = [
  ["filters", async (p) => { await feed(p); await filters(p); }],
  ["calendar", (p) => section(p, "Calendar")],
  ["marginalia", async (p) => { if (await at.panel(p).isVisible()) await close(p); await section(p, "Marginalia"); }],
  ["topics", (p) => section(p, "Topics")],
  ["collections", (p) => section(p, "Collections")],
  ["collection", async (p) => { await section(p, "Collections"); await p.locator("#browse").getByRole("button", { name: "О доме" }).click(); }],
  ["thread", async (p) => { await reopen(p, "Я вышла к озеру"); await park(p); await at.marks(p).first().click(); }],
  ["appearance", async (p) => { await close(p); await p.getByRole("button", { name: "Appearance" }).click(); }],
  ["menu", async (p) => { await close(p); await feed(p); const menu = p.getByRole("button", { name: "Menu", exact: true }); if (await menu.isVisible()) await menu.click(); }],
  ["connections", async (p) => { if (await at.panel(p).isVisible()) await close(p); await entry(p, "Нашла свою берёзу"); 
    const button = p.getByRole("button", { name: "Connections" }).first();
    if (!(await button.isVisible())) await p.getByRole("button", { name: "More", exact: true }).click(); // the phone keeps it in More
    await button.click(); }],
];
const shots: Shot[] = [];
for (const device of Object.keys(DEVICES) as Device[])
  for (const look of Object.keys(LOOKS) as Look[]) {
    const wide = ["basic-day", "frosted-day", "cloud-mist"].includes(look) && ["iphone", "ipad-landscape"].includes(device);
    shots.push({ name: `${device} ${look}`, device, display: LOOKS[look], screens: wide ? [...key, ...more] : key });
  }
for (const device of ["iphone", "ipad-landscape"] as const)
  for (const sky of ["sky", "grove", "rain", "dawn", "dusk", "water", "aurora", "snow"])
    shots.push({ name: `${device} sky-${sky}`, device, display: { cloud: true, sky }, screens: [key[1]!] });
const chosen = shots.filter((s) => words.every((w) => s.name.includes(w)));

async function draw(diary: Diary, side: string) {
  for (const shot of chosen) {
    const p = await open(diary, shot.device, { display: shot.display });
    for (const [screen, go] of shot.screens) {
      try {
        await go(p);
      } catch (e) {
        throw new Error(`${side}: ${shot.name} ${screen}: ${(e as Error).message}`);
      }
      if (!(await at.panel(p).isVisible())) await park(p);
      await p.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
      });
      await p.waitForTimeout(700);
      await p.screenshot({ path: join(out, side, `${shot.name} ${screen}.png`.replaceAll(" ", "_")), caret: "hide" });
    }
    if (p.errors.length) throw new Error(`${side}: ${shot.name}: ${p.errors[0]}`);
    await closeEngine();
  }
}
type Difference = { any: number; strong: number };
/** A shift, a missing control or a new tint counts; noise in how a photograph was scaled does not. */
const noticeable = ({ any, strong }: Difference) => strong > 0.0001 || any > 0.003;
/** Shares of pixels that differ at half size, measured in the browser itself. */
async function compare(files: string[]) {
  const p = await (await engine()).newPage();
  const result: Record<string, Difference> = {};
  for (const file of files) {
    const pair = await Promise.all(["reference", "current"].map(async (side) => "data:image/png;base64," + Buffer.from(await Bun.file(join(out, side, file)).arrayBuffer()).toString("base64")));
    result[file] = await p.evaluate(async (pair) => {
      const [x, y] = await Promise.all(pair.map(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const [width, height] = [Math.round(img.width / 2), Math.round(img.height / 2)];
        const c = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!;
        c.imageSmoothingQuality = "high";
        c.drawImage(img, 0, 0, width, height);
        return c.getImageData(0, 0, width, height).data;
      }));
      if (x!.length !== y!.length) return { any: 1, strong: 1 };
      let any = 0, strong = 0;
      for (let i = 0; i < x!.length; i += 4) {
        const d = Math.max(Math.abs(x![i]! - y![i]!), Math.abs(x![i + 1]! - y![i + 1]!), Math.abs(x![i + 2]! - y![i + 2]!));
        if (d > 8) any++;
        if (d > 32) strong++;
      }
      return { any: any / (x!.length / 4), strong: strong / (x!.length / 4) };
    }, pair);
  }
  return result;
}
function report(files: string[], differs?: Record<string, Difference>) {
  const order = differs ? [...files].sort((a, b) => differs[b]!.any - differs[a]!.any) : files;
  const figure = (side: string, file: string) => `<a href="${side}/${file}"><img loading="lazy" src="${side}/${file}" alt="${side}"></a>`;
  return `<!doctype html><meta charset="utf-8"><title>Baseline pictures</title>
<style>body{font:15px/1.4 system-ui;margin:24px;background:#eee;color:#222}main{display:flex;flex-wrap:wrap;gap:24px}figure{margin:0}img{height:420px;margin-right:4px;border:1px solid #bbb}figcaption{padding:4px 0}</style>
<h1>Baseline pictures</h1><p>${differs ? `Left: ${against}. Right: ${next ? "the next version" : "this checkout"}. Largest difference first, as a share of the picture.` : "This checkout."} Emulated WebKit, fictitious entries.</p><main>
${order.map((f) => `<figure>${differs ? figure("reference", f) : ""}${figure("current", f)}<figcaption>${f.slice(0, -4).replaceAll("_", " ")}${differs ? ` · ${(differs[f]!.any * 100).toFixed(2)}%` : ""}</figcaption></figure>`).join("\n")}
</main>`;
}

if (!chosen.length) throw new Error("No picture matches: " + words.join(" "));
const started = performance.now();
await rm(out, { recursive: true, force: true });
await eachSide({ against, next }, async (diary, side) => {
  await mkdir(join(out, side), { recursive: true });
  await draw(diary, side);
});
const files = chosen.flatMap((s) => s.screens.map(([screen]) => `${s.name} ${screen}.png`.replaceAll(" ", "_")));
const differs = against ? await compare(files) : undefined;
await writeFile(join(out, "index.html"), report(files, differs));
const changed = differs ? files.filter((f) => noticeable(differs[f]!)) : [];
for (const f of changed) console.log(`≠ ${f} ${(differs![f]!.any * 100).toFixed(2)}%`);
console.log(`${files.length} pictures${differs ? `, ${changed.length} differ from ${against}` : ""}, ${Math.round((performance.now() - started) / 1000)} s\n${join(out, "index.html")}`);
await closeEngine();
process.exit(changed.length ? 1 : 0);
