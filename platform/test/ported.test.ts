// The live diary keeps receiving fixes until the switch. These are its files that were carried
// over; when one changes, this test names it. Carry the change over (or decide that it does not
// apply here), then replace the hash: `shasum -a 256 <file>`, first 16 characters.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const SERVER = join(ROOT, "server");
const PLATFORM = join(import.meta.dir, "..");
const changed = (root: string, list: Record<string, string>) =>
  Object.entries(list)
    .filter(([file, hash]) => {
      const now = createHash("sha256")
        .update(readFileSync(join(root, file)))
        .digest("hex");
      return now.slice(0, 16) !== hash;
    })
    .map(([file]) => file);
const CARRIED: Record<string, string> = {
  "public/anchors.js": "ff31c466f1bf9bdd",
  "public/journal-store.js": "28783ead15f18347",
  "public/login.css": "66c4a26de2b15413",
  "scripts/backup.ts": "8dce253eeaec34c1",
  "scripts/local-data.ts": "8188d980055a0f4c",
  "scripts/migrate.ts": "b0241a9fd4c4e6d9",
  "scripts/offsite.ts": "8b4e0d006365343f",
  "scripts/restore.ts": "31025853ce29363a",
  "scripts/seed-demo.ts": "6b13000acde8f99f",
  "scripts/verify-backup.ts": "68b3b3620408adce",
  "src/app.ts": "fbd13226256fe40d",
  "src/auth.ts": "081bdc12be18d463",
  "src/backup.ts": "be6c34f37c009321",
  "src/db/client.ts": "0b6f30f4c5225fda",
  "src/db/schema.ts": "8a09747d8aaceec3",
  "src/main.ts": "e08367f5301d8e31",
  "src/offsite.ts": "f92512ecde2d9a44",
  "src/records.ts": "0d186e6c412e99ad",
};

/** The interface, all carried over to platform/. */
const INTERFACE: Record<string, string> = {
  "journal.html": "1041303892467c31",
  "journal-cloud.js": "e8a171c93c3ab0be",
  "journal-light.js": "776e083ce95030f9",
  "journal-margin.js": "8a0bb33aa0cd6340",
  "journal-memories.js": "bf827f7497595eb6",
  "journal-photo.js": "f2387bab3d51242d",
  "journal-signs.js": "0d6f12cf98f82e99",
  "journal-sync.js": "a59cb8e7f71d5a36",
  "journal.js": "0d15e9260674d87d",
};

test("no fix in the live server is missing here", () => {
  expect(changed(SERVER, CARRIED)).toEqual([]);
});

test("no fix in the live interface is missing here", () => {
  expect(changed(ROOT, INTERFACE)).toEqual([]);
  const scripts = readdirSync(ROOT).filter((f) => /^journal.*\.js$/.test(f));
  expect(scripts.filter((f) => !(f in INTERFACE))).toEqual([]);
});

test("the look comes from the live stylesheets, in their order, and nothing is added", () => {
  const live = readFileSync(join(ROOT, "journal.html"), "utf8");
  const styles = join(PLATFORM, "src/styles");
  const own = live.slice(live.indexOf("<style>") + 7, live.indexOf("</style>")).trim();
  expect(readFileSync(join(styles, "page.css"), "utf8").trim()).toBe(
    own.replace(/url\((?!data:)/g, "url(../../../"),
  );
  const linked = [...live.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  const css = readFileSync(join(styles, "live.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(css.trim().split("\n")).toEqual(
    ["./page.css", ...linked.map((f) => `../../../${f}`)].map((f) => `@import "${f}";`),
  );
  expect(readdirSync(styles).sort()).toEqual(["live.css", "page.css"]);
});

test("every module of the live server is on the list", () => {
  const modules = ["src", "src/db", "scripts"].flatMap((dir) =>
    readdirSync(join(SERVER, dir))
      .filter((f) => f.endsWith(".ts"))
      .map((f) => `${dir}/${f}`),
  );
  expect(modules.filter((f) => !(f in CARRIED))).toEqual([]);
});

test("migrations are the same files in both", () => {
  const list = (root: string) =>
    readdirSync(join(root, "drizzle"), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(sql|json)$/.test(f))
      .sort()
      .map((f) => [f, readFileSync(join(root, "drizzle", f), "utf8")]);
  expect(list(PLATFORM)).toEqual(list(SERVER));
});
