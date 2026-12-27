// End-to-end check of the editor on a disposable local server.
import { devices, webkit, type BrowserContext, type Page } from "playwright";
import { resolve } from "node:path";
import { PASSWORD, startBrowserTest } from "./helpers";

const RUN = Date.now().toString(36);
const results: string[] = [];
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

const { baseUrl, stop } = await startBrowserTest();
const browser = await webkit.launch();
const ipadCtx = await browser.newContext({ ...devices["iPad (gen 7)"] });
const macCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });

async function signIn(ctx: BrowserContext) {
  const p = await ctx.newPage();
  const pageErrors: string[] = [];
  p.on("pageerror", (e) => pageErrors.push(e.message));
  (p as any).__errors = pageErrors;
  await p.goto(`${baseUrl}/`);
  await p.waitForURL(/\/login/);
  await p.fill("input[type=password]", PASSWORD);
  await p.click("button");
  await p.waitForSelector("article:not([hidden])", { timeout: 10000 });
  await p.waitForFunction(() => document.querySelector("#sync")?.textContent === "Saved", null, { timeout: 10000 });
  return p;
}

const waitSync = (p: Page, label: string, timeout = 10000) =>
  p.waitForFunction((l) => document.querySelector("#sync")?.textContent === l, label, { timeout });

try {
  // 1. Unauthenticated redirect & sign-in into real journal.html
  const ipad = await signIn(ipadCtx);
  const mac = await signIn(macCtx);
  ok("unauthenticated / redirects to /login and sign-in opens journal.html (Saved)");

  // 2. Write a Cyrillic entry on iPad and verify it syncs to Desktop
  const marker = `Конспект ${RUN}: тихий вечер, заметки и размышления.`;
  const editor = ipad.locator('textarea[aria-label="Freewriting"]');
  await editor.click();
  await editor.fill(marker);
  await waitSync(ipad, "Saved");
  ok("Cyrillic entry typed in journal.html on iPad saved to server");

  await mac.click("#journal");
  const entryBtn = mac.locator("#browse .entry", { hasText: marker }).first();
  await entryBtn.waitFor({ state: "visible", timeout: 10000 });
  await entryBtn.click();
  await mac.waitForFunction(
    (m) => (document.querySelector('textarea[aria-label="Freewriting"]') as HTMLTextAreaElement)?.value.includes(m),
    marker,
    { timeout: 10000 },
  );
  ok("entry synced to Desktop journal.html and opens with full Cyrillic text");

  // Appearance is per device. The very same editor continues through the rest of the test.
  const switchTheme = async (p: Page, name: string) => {
    await p.click("#settings");
    await p.getByRole("button", { name, exact: true }).click();
    await p.click('#thread [aria-label="Close"]');
  };
  await ipad.keyboard.press("Escape");
  await editor.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(4, 4));
  let mutations = 0;
  const track = (request: import("playwright").Request) => {
    if (request.url().endsWith("/api/sync")) mutations++;
  };
  ipad.on("request", track);
  check(await ipad.isVisible("#basic"), "Basic remains the default");
  await switchTheme(ipad, "Cloud");
  await ipad.click("#settings");
  await ipad.check(".sky-option input >> nth=0");
  await ipad.click(".sky-options [data-sky=water]");
  await ipad.click(".sky-options [data-sky=aurora]");
  check(await ipad.isVisible("#thread.appearance"), "Appearance stays open while skies are compared");
  await ipad.click('#thread [aria-label="Close"]');
  await ipad.click("#date");
  check(await ipad.isVisible(".month [data-sky=aurora]"), "Cloud calendar recalls a local entry sky");
  await ipad.keyboard.press("Escape");
  await switchTheme(ipad, "Basic");
  await switchTheme(ipad, "Cloud");
  check(await ipad.isVisible("article.cloud.dark[data-light=aurora]") && await mac.isVisible("#basic"),
    "Cloud restores Memory Sky on the same device only");
  await switchTheme(ipad, "Frosted Light");
  await ipad.waitForSelector("#lake");
  await ipad.click("#theme");
  await switchTheme(ipad, "Basic");
  await switchTheme(ipad, "Frosted Light");
  check(await ipad.isVisible("article.frosted:not(.dark)") && await mac.isVisible("#basic"),
    "Frosted Light remembers Day independently and stays local to the device");
  check(mutations === 0 && await editor.inputValue() === marker &&
    await editor.evaluate((node: HTMLTextAreaElement) => node.selectionStart === 4),
    "switching themes preserves text and cursor without a sync mutation");
  ipad.off("request", track);
  await ipad.click("#theme");
  check(await ipad.locator("#grip").count() === 0, "the Frosted Light sheet is static, without a grip");

  // 3. Add a topic on iPad and verify it appears on Desktop
  const topicName = `Проект-${RUN}`;
  await ipad.click("#dot");
  await ipad.fill("#topicBox input", topicName);
  await ipad.click("#apply");
  await waitSync(ipad, "Saved");
  await mac.waitForFunction(
    (t) => [...document.querySelectorAll("#left button")].some((b) => b.textContent?.includes(t)),
    topicName,
    { timeout: 10000 },
  );
  ok("margin topic added on iPad synced to Desktop");

  // 4. Upload a photo on iPad and verify it loads on Desktop
  await ipad.setInputFiles('.photoPicker input[type="file"]', resolve(import.meta.dir, "../../lake.jpg"));
  await ipad.waitForSelector("#entryPhoto:not([hidden]) img", { timeout: 15000 });
  const ipadImgOk = await ipad.evaluate(() => {
    const i = document.querySelector("#entryPhoto img") as HTMLImageElement | null;
    return !!i && i.complete && i.naturalWidth > 0;
  });
  check(ipadImgOk, "photo uploaded in journal.html displays on iPad");

  await mac.waitForSelector("#entryPhoto:not([hidden]) img", { timeout: 15000 });
  await mac.waitForFunction(
    () => {
      const i = document.querySelector("#entryPhoto img") as HTMLImageElement | null;
      return !!i && i.complete && i.naturalWidth > 0;
    },
    null,
    { timeout: 15000 },
  );
  ok("photo synced and loaded on Desktop journal.html");

  // 5. Reload persistence on iPad
  await ipad.reload();
  await ipad.waitForSelector("article:not([hidden])", { timeout: 10000 });
  await waitSync(ipad, "Saved");
  check(await ipad.isVisible("article.frosted.dark"), "twilight appearance survives reload");
  check(!(await ipad.isVisible("#week")), "the header keeps to the date by default");
  await ipad.click("#settings");
  await ipad.click('#thread button:text-is("Days")');
  await ipad.click('#thread [aria-label="Close"]');
  const days = (await ipad.evaluate("[...document.querySelectorAll('#week button')].map(b=>b.firstChild.textContent).join()")) as string;
  await ipad.click("#settings");
  await ipad.click('#thread button:text-is("Week")');
  await ipad.click('#thread [aria-label="Close"]');
  await ipad.reload();
  await ipad.waitForSelector("article:not([hidden])", { timeout: 10000 });
  await waitSync(ipad, "Saved");
  check(days.split(",").length === 6 && await ipad.locator("#week button").count() === 7 && await ipad.isVisible("#week"),
    `the header offers the days around the date or the week, and remembers the choice (${days})`);
  await ipad.click("#week .recorded");
  check(await ipad.locator("#browse .entry", { hasText: marker }).count() === 1,
    "the marked day opens its entries");
  await ipad.click("#journal");
  const menuItem = async (name: string) => {
    await ipad.click("#menu");
    await ipad.locator("#thread").getByRole("button", { name, exact: true }).click();
  };
  await menuItem("Topics");
  check(await ipad.isVisible('#browse[data-view="Topics"]') && await ipad.isHidden("#thread"),
    "the reading menu opens Topics and dismisses itself");
  await ipad.locator("#browse .item button", { hasText: topicName }).click();
  await ipad.getByRole("button", { name: "Overview" }).click();
  await ipad.click('[aria-controls="filters"]');
  check(await ipad.isVisible("#filters select") && await ipad.isVisible(".shuffle") &&
    (await ipad.locator("#browse h1").textContent()) === topicName,
    "Overview keeps the topic and exposes period filters and shuffle");
  await ipad.getByRole("button", { name: "Feed", exact: true }).click();
  const search = ipad.locator('#browse input[type="search"]');
  await search.fill("Конспект");
  await search.press("Enter");
  await menuItem("Appearance");
  await ipad.getByRole("button", { name: "Basic", exact: true }).click();
  await ipad.click('#thread [aria-label="Close"]');
  check(await ipad.isHidden("#menu") && await ipad.isVisible(".library button") &&
    await search.inputValue() === "Конспект", "Basic keeps the search and inline library");
  await switchTheme(ipad, "Frosted Light");
  await ipad.locator("#browse .entry", { hasText: marker }).first().click();
  await ipad.click("#back");
  check(await search.inputValue() === "Конспект" && await ipad.isVisible("#menu") &&
    await ipad.locator("#browse .entry").count() === 1, "Back restores the filtered feed");
  await ipad.click(".library .reset");
  await ipad.locator("#browse .entry", { hasText: marker }).first().click();
  const afterReload = await ipad.evaluate(
    ([m, t]) => {
      const val = (document.querySelector('textarea[aria-label="Freewriting"]') as HTMLTextAreaElement)?.value ?? "";
      const hasTopic = [...document.querySelectorAll("#left button")].some((b) => b.textContent?.includes(t!));
      const img = document.querySelector("#entryPhoto img") as HTMLImageElement | null;
      return val.includes(m!) && hasTopic && !!img && img.src.includes("/api/attachments/");
    },
    [marker, topicName],
  );
  check(afterReload, "entry text, topic and photo persist after reload");

  // 6. Offline edit on iPad, then reconnect and sync to Desktop
  await ipadCtx.setOffline(true);
  const offlineTail = ` Дописано оффлайн ${RUN}.`;
  await ipad.locator('textarea[aria-label="Freewriting"]').click();
  await ipad.evaluate((tail) => {
    const ta = document.querySelector('textarea[aria-label="Freewriting"]') as HTMLTextAreaElement;
    ta.value += tail;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }, offlineTail);
  await waitSync(ipad, "Offline");
  ok("offline edit in journal.html shows Offline status");

  await ipadCtx.setOffline(false);
  await waitSync(ipad, "Saved", 15000);
  await mac.waitForFunction(
    (tail) => (document.querySelector('textarea[aria-label="Freewriting"]') as HTMLTextAreaElement)?.value.includes(tail),
    offlineTail,
    { timeout: 15000 },
  );
  ok("after reconnect, offline edit synced to Desktop");

  // 7. Delete the entry on iPad (with confirmation) and verify it disappears on Desktop and after reload
  // A tap outside the text restores the controls hidden while typing.
  await ipad.tap("article", { position: { x: 8, y: 8 } });
  await ipad.click("#tools .more");
  await ipad.locator("#thread button.delete").click();
  await ipad.locator("#thread button", { hasText: "Delete entry" }).click();
  await waitSync(ipad, "Saved", 15000);
  await mac.waitForFunction(
    (m) => !(document.querySelector('textarea[aria-label="Freewriting"]') as HTMLTextAreaElement)?.value.includes(m),
    marker,
    { timeout: 15000 },
  );
  await ipad.reload();
  await ipad.waitForSelector("article:not([hidden])", { timeout: 10000 });
  await waitSync(ipad, "Saved");
  await ipad.click("#journal");
  const stillThere = await ipad.locator("#browse .entry", { hasText: marker }).count();
  check(stillThere === 0, "deleted entry is removed on both devices and stays gone after reload");

  // Focus holds through pointer movement and ends on Escape.
  await mac.click("#sheet");
  await mac.click("#focus");
  await mac.mouse.move(300, 300);
  await mac.mouse.move(600, 420, { steps: 5 });
  const isQuiet = () => mac.evaluate(() => document.querySelector("article")!.classList.contains("quiet"));
  const heldQuiet = await isQuiet();
  await mac.keyboard.press("Escape");
  check(heldQuiet && !(await isQuiet()), "Focus survives pointer movement and ends on Escape");

  // Marks drawn on the first opening line up once the Cyrillic font arrives.
  const demo = await (await browser.newContext({ viewport: { width: 1360, height: 860 } })).newPage();
  await demo.route("**/api/info", (r) => r.fulfill({ status: 404, body: "" }));
  await demo.route((u) => u.origin === baseUrl && !u.pathname.startsWith("/api/"), async (r) => {
    const path = new URL(r.request().url()).pathname;
    await r.fulfill({ path: resolve(import.meta.dir, "../..", `.${path}`) });
  });
  await demo.goto(`${baseUrl}/journal.html?demo`);
  await demo.waitForSelector("article:not([hidden])");
  await demo.waitForTimeout(500);
  await demo.evaluate("editor(entries.find(e=>e.text===sample))");
  await demo.waitForTimeout(1500);
  const drift = await demo.evaluate(`Math.max(...[...document.querySelectorAll('#paint i')].map(b=>Math.min(...rects(b.note.start,b.note.end).map(r=>Math.abs(r.left-b.getBoundingClientRect().left)))))`);
  check((drift as number) < 1, `marks line up after the font loads (${drift} px)`);

  // Overview: dates hold still through Shuffle, a phrase opens in its place and Back returns to it.
  await demo.click("#journal");
  await demo.getByRole("button", { name: "Overview", exact: true }).click();
  const months = () => demo.locator(".memories .moment strong").allTextContents();
  const words = () => demo.locator(".memories .words").allTextContents();
  const [monthsBefore, wordsBefore] = [await months(), await words()];
  await demo.click(".shuffle");
  await demo.waitForTimeout(1800);
  check(JSON.stringify(await months()) === JSON.stringify(monthsBefore) && JSON.stringify(await words()) !== JSON.stringify(wordsBefore),
    "Shuffle changes the thoughts and keeps the months in order");
  const third = demo.locator(".memories .phrase").nth(2);
  await third.scrollIntoViewIfNeeded();
  const phrase = (await third.locator(".words").textContent())!.replace(/…$/, "");
  // Playwright may scroll on its own before the click, so record the position the click sees.
  await demo.evaluate(() => addEventListener("click", () => ((window as any).__place ??= scrollY), true));
  await third.click();
  const place = await demo.evaluate(() => (window as any).__place as number);
  await demo.waitForTimeout(1300);
  const spot = (await demo.evaluate(`(()=>{const i=data.text.indexOf(${JSON.stringify(phrase)});return i<0?-1:rects(i,i+1)[0].top/innerHeight})()`)) as number;
  check(spot > 0 && spot < 0.8 && (await demo.locator(".traveller").count()) === 0, "a memory opens its entry with the phrase in view");
  await demo.click("#back");
  check(Math.abs((await demo.evaluate(() => scrollY)) - place) < 2 && (await third.locator(".words").textContent())!.startsWith(phrase),
    "Back returns to the same memory");
  await demo.locator(".memories .moment").first().click();
  const wholeMonth = await demo.locator(".memories .phrase").count();
  await demo.locator(".closer button").click();
  check(wholeMonth === 2 && (await months()).length === monthsBefore.length, "a month opens every entry and returns to all years");

  // The phone sheet leads with capture: named Dream and Photo, topics as labels after the text.
  await demo.setViewportSize({ width: 390, height: 664 });
  for (const theme of ["db.cloud=true;db.frost=false", "db.cloud=false;db.frost=true", "db.frost=false"]) {
    await demo.evaluate(`(()=>{${theme};appearance();editor(entries.find(e=>e.tags.length>1))})()`);
    await demo.waitForTimeout(300);
    const sheet = (await demo.evaluate(`(()=>{
      const box=s=>document.querySelector(s).getBoundingClientRect(),tags=[...document.querySelectorAll('#left .tag')].map(t=>t.getBoundingClientRect())
      return {names:[...document.querySelectorAll('#tools :is(button,label)')].filter(b=>b.offsetWidth).map(b=>b.innerText.trim()),
       row:tags.length>1&&tags.every(t=>t.top>=box('#copy').bottom&&t.top<box('#copy').bottom+60),
       wide:box('#page textarea').width,fits:document.documentElement.scrollWidth<=innerWidth}
    })()`)) as { names: string[]; row: boolean; wide: number; fits: boolean };
    check(sheet.names.join() === "Dream,Photo,More" && sheet.row && sheet.wide > 260 && sheet.fits,
      `the phone sheet keeps capture close and lines wide (${theme.slice(0, 22)}, ${JSON.stringify(sheet)})`);
  }
  await demo.click("#tools .more");
  await demo.locator("#thread").getByRole("button", { name: "Keep open", exact: true }).click();
  await demo.click("#tools .more");
  check(await demo.locator('#thread [aria-pressed="true"]', { hasText: "Keep open" }).count() === 1 &&
    await demo.locator("#thread button.delete").isVisible(), "More keeps the remaining actions with their names and state");
  await demo.click('#thread [aria-label="Close"]');

  // iPad: later thoughts stand beside their line in landscape and below the text in portrait.
  const openSample = () => demo.evaluate("editor(entries.find(e=>e.text===sample))");
  for (const theme of ["db.cloud=true;db.frost=false", "db.cloud=false;db.frost=true", "db.frost=false"]) {
    await demo.setViewportSize({ width: 1194, height: 834 });
    await demo.evaluate(`(()=>{${theme};appearance()})()`);
    await openSample();
    await demo.waitForTimeout(900);
    const beside = (await demo.evaluate(`(()=>{
      const v=[...document.querySelectorAll('.voice')],n=[...data.notes].sort((a,b)=>a.start-b.start).filter(n=>n.comments?.length||n.links?.length)
      const boxes=v.map(b=>b.getBoundingClientRect()),text=document.querySelector('#page textarea').getBoundingClientRect(),marks=[...document.querySelectorAll('#rail .symbol')].map(b=>b.getBoundingClientRect())
      return {count:v.length===2&&n.length===2,aligned:boxes.every((b,i)=>Math.abs(b.top-rects(n[i].start,n[i].end)[0].top)<3),
       clear:boxes.every(b=>b.left>=Math.max(text.right,...marks.map(m=>m.right))-1&&b.right<innerWidth),size:getComputedStyle(field).fontSize,fits:document.documentElement.scrollWidth<=innerWidth}
    })()`)) as Record<string, unknown>;
    await demo.setViewportSize({ width: 834, height: 1194 });
    await demo.waitForTimeout(300);
    const below = (await demo.evaluate(`(()=>{const end=document.querySelector('#copy').getBoundingClientRect().bottom,v=[...document.querySelectorAll('.voice')].map(b=>b.getBoundingClientRect()),t=document.querySelector('#turns').getBoundingClientRect()
      return v.length===2&&v[0].top>end&&v[1].top>=v[0].bottom&&t.top>v[1].bottom&&document.documentElement.scrollWidth<=innerWidth})()`)) as boolean;
    check(!!beside.count && !!beside.aligned && !!beside.clear && !!beside.fits && beside.size === "20px" && below,
      `later thoughts speak beside or below the text (${theme.slice(0, 22)} ${JSON.stringify(beside)} ${below})`);
  }
  // Every theme draws the signs in its own hand; the stored sign stays the same character.
  const drawn: string[] = [];
  await demo.setViewportSize({ width: 1194, height: 834 });
  for (const [theme, hand] of [["db.cloud=true;db.frost=false", "air"], ["db.cloud=false;db.frost=true", "glass"], ["db.frost=false", "ink"]] as const) {
    await demo.evaluate(`(()=>{${theme};appearance()})()`);
    await openSample();
    await demo.evaluate("(()=>{const i=data.text.indexOf('старой яблони');inspect({start:i,end:i+13})})()");
    await demo.waitForTimeout(400);
    const hands = (await demo.evaluate(`[...new Set([...document.querySelectorAll('#rail .sign>g,#palette .sign>g')].filter(g=>getComputedStyle(g).display!=='none').map(g=>g.getAttribute('class')))].join()`)) as string;
    await demo.click('#palette button[aria-label="Insight"]');
    const kept = (await demo.evaluate(`(()=>{const i=data.text.indexOf('старой яблони'),n=data.notes.find(n=>n.start===i),r=n?.sign+document.querySelectorAll('.arriving').length;commit(data,Object.assign(n,{sign:null}));return r+data.notes.some(n=>n.start===i)})()`)) as string;
    if (hands !== hand || kept !== "✧1false") drawn.push(`${hand}: ${hands} ${kept}`);
  }
  check(drawn.length === 0, `each theme draws its own margin signs ${drawn.join(" | ")}`);
  // Margin notes are written with another pen; windows keep their type. The dots fade from line to line.
  await demo.evaluate("db.cloud=true;db.frost=false;appearance()");
  await openSample();
  await demo.waitForTimeout(300);
  const pen = (await demo.evaluate(`(()=>{const s=getComputedStyle(document.querySelector('.voice span')),sign=getComputedStyle(document.querySelector('#rail .symbol'));return [s.fontFamily.startsWith('Pen'),s.color===sign.color,document.fonts.check('22px Pen','Я')].join()})()`)) as string;
  await demo.click(".voice:not(.onward)");
  const windowed = (await demo.evaluate("[...document.querySelectorAll('#thread *')].some(e=>getComputedStyle(e).fontFamily.startsWith('Pen'))")) as boolean;
  await demo.evaluate("thread.close()");
  const row = (n: number) => demo.evaluate(`(()=>{const r=mirror.getBoundingClientRect();return r.top+parseFloat(getComputedStyle(field).lineHeight)*${n}})()`) as Promise<number>;
  const dot = () => demo.evaluate("[+getComputedStyle(document.querySelector('#dot')).opacity,+getComputedStyle(document.querySelector('#add')).opacity,document.querySelectorAll('.leaving').length].join()");
  await demo.mouse.move(5, 5);
  await demo.waitForTimeout(700);
  const resting = await dot();
  await demo.mouse.move(520, await row(0.5));
  await demo.waitForTimeout(700);
  await demo.mouse.move(520, await row(6.5));
  const leaving = Number((await dot() as string).split(",")[2]);
  await demo.waitForTimeout(800);
  const settled = await dot();
  check(pen === "true,true,true" && !windowed && resting === "0,0,0" && leaving > 0 && settled === "1,1,0",
    `margin notes use the pen and the dots come and go softly (${pen} ${windowed} ${resting} ${leaving} ${settled})`);
  // Basic opens the feed with its sections as the heading; everything else is one step away.
  const quietFeed: string[] = [];
  for (const [width, height, limit] of [[1194, 834, 310], [834, 1194, 330], [390, 844, 330], [320, 640, 380]] as const) {
    await demo.setViewportSize({ width, height });
    await demo.evaluate("db.cloud=false;db.frost=false;appearance();selection=[];overview=false;period=query='';excluded=[];feed()");
    await demo.waitForTimeout(200);
    const top = (await demo.evaluate("document.querySelector('#browse .entry').getBoundingClientRect().top")) as number;
    const shut = await demo.locator("#filters").isHidden() && await demo.locator("#browse .library button").count() === 4 &&
      (await demo.locator("#browse .library [aria-current]").textContent()) === "Journal";
    await demo.click("[aria-controls=filters]");
    const reach = await demo.locator("#filters select").isVisible() && await demo.locator("#filters .topics summary").isVisible() &&
      await demo.locator("#filters .connections").isVisible() && await demo.locator("#filters button", { hasText: "Calendar" }).isVisible();
    await demo.click("#filters .topics summary");
    await demo.locator("#filters .topics button").first().click();
    const named = await demo.locator("#browse h1:not(.section)").isVisible();
    await demo.click("#browse .reset");
    const cleared = await demo.locator("#browse h1.section").count() === 1;
    const fits = (await demo.evaluate("document.documentElement.scrollWidth<=innerWidth")) as boolean;
    if (!(top <= limit && shut && reach && named && cleared && fits)) quietFeed.push([width, top, shut, reach, named, cleared, fits].join());
  }
  check(quietFeed.length === 0, `the Basic feed opens quietly and keeps every filter ${quietFeed.join(" | ")}`);
  // One centre: the date, the tools and the text in Frosted Light and Cloud. Basic keeps its edges.
  const lines: string[] = [];
  for (const theme of ["db.cloud=true;db.frost=false", "db.cloud=false;db.frost=true", "db.cloud=false;db.frost=false"])
    for (const header of theme.includes("true") ? ["date", "week", "days"] : ["date"])
      for (const [width, height] of [[1194, 834], [834, 1194], [744, 1133], [700, 1000]] as const) {
        await demo.setViewportSize({ width, height });
        await demo.evaluate(`(()=>{${theme};db.header='${header}';appearance()})()`);
        await openSample();
        await demo.waitForTimeout(250);
        const wrong = (await demo.evaluate(`(()=>{
          const box=s=>document.querySelector(s).getBoundingClientRect(),near=(a,b)=>Math.abs(a-b)<2,bad=[]
          const middle=s=>{const q=box(s);return (q.left+q.right)/2}
          const shown=[...document.querySelectorAll('#week button')].filter(b=>b.offsetParent).map(b=>b.getBoundingClientRect())
          if(styled()){
            const page=middle('#page'),tools=[...document.querySelectorAll('#tools>*')].filter(b=>b.offsetParent).map(b=>b.getBoundingClientRect())
            if(!near(page,middle('#pane')))bad.push('text')
            if(!near(middle('#date'),page))bad.push('date')
            if(!near((tools[0].left+tools.at(-1).right)/2,page))bad.push('tools')
            if(!near(box('.dock div').left+box('.dock div').right,page*2))bad.push('dock')
            const date=box('#date')
            if('${header}'==='date'&&shown.length)bad.push('quiet')
            if('${header}'==='week'&&(shown.length!==7||shown[0].top<date.bottom-8||!near(middle('#week'),page)))bad.push('week')
            if('${header}'==='days'&&(shown.length<2||shown.some(q=>q.right>date.left&&q.left<date.right)||shown[0].left<box('#page').left-2))bad.push('days')
            if(Math.max(date.bottom,...shown.map(q=>q.bottom))>box('#pane').top+1)bad.push('room')
          }else{
            if(!near(box('#entryHeading').left,box('#page').left))bad.push('date')
            if(!near(box('#basic').left,box('main').left)||!near(box('#basic').right,box('main').right))bad.push('edges')
          }
          if(box('#page').top>250)bad.push('height '+box('#page').top)
          if(document.documentElement.scrollWidth>innerWidth)bad.push('overflow')
          return bad.join()
        })()`)) as string;
        if (wrong) lines.push(`${theme} ${header} ${width}: ${wrong}`);
      }
  await demo.evaluate("delete db.header");
  check(lines.length === 0, `the header, tools, text and dock share one centre ${lines.join(" | ")}`);
  await demo.setViewportSize({ width: 1194, height: 834 });
  await demo.evaluate("entries.find(e=>e.date==='2025-04-04').dream=true;excluded=[dreamKey]");
  await openSample();
  check((await demo.locator("#turns .earlier time").textContent())!.includes("3 June 2024"), "neighbours leave out excluded dreams");
  await demo.evaluate("excluded=[]");
  await demo.click(".voice.onward");
  const answered = await demo.evaluate("data.date");
  await demo.click("#back");
  check(answered === "2026-07-21" && (await demo.evaluate("data.text===sample")) === true, "a linked thought opens its entry and Back returns");
  await demo.click("#turns .later");
  const afterwards = await demo.evaluate("data.date");
  await demo.click("#turns .earlier");
  check(afterwards === "2025-10-12" && (await demo.evaluate("data.text===sample")) === true, "Later and Earlier walk through the entries");
  await demo.click("#page textarea");
  await demo.keyboard.type("!");
  await demo.waitForTimeout(600);
  const receded = await demo.evaluate("getComputedStyle(document.querySelector('#voices')).opacity+getComputedStyle(document.querySelector('#beyond')).opacity");
  await demo.keyboard.press("Backspace");
  await demo.keyboard.press("Escape");
  await demo.evaluate("db.size=16;appearance()");
  const chosen = await demo.evaluate("getComputedStyle(field).fontSize");
  await demo.setViewportSize({ width: 390, height: 664 });
  await demo.waitForTimeout(300);
  check(receded === "00" && chosen === "16px" && await demo.locator(".voice").count() === 0 && await demo.locator("#turns").isHidden(),
    "the margin recedes while typing, a chosen size wins and the phone stays short");

  // 8. Sign out every device on this test server.
  await ipad.evaluate(() => fetch("/logout-all", { method: "POST" }));
  const macInfoStatus = await mac.evaluate(async () => (await fetch("/api/info")).status);
  check(macInfoStatus === 401, "POST /logout-all invalidates Desktop session too");

  const errs = [...(ipad as any).__errors, ...(mac as any).__errors];
  check(errs.length === 0, `no uncaught page errors (${errs.length})`);
} finally {
  await browser.close();
  await stop();
}

console.log(`\nSummary: ${results.filter((r) => r.startsWith("✓")).length}/${results.length} passed`);
