// The repository is public. Keeps private material out of it: AGENTS.md, "What stays out of this repository".
import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const files = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root })
  .stdout.toString().split("\n").filter((f) => f && existsSync(join(root, f)) && statSync(join(root, f)).isFile()); // skill links point to folders

/** Every image is made for this project. Add a new one here together with its origin in the pull request. */
const IMAGES = [
  "forest.jpg", "frost-sky.webp", "hills.jpg", "lake.jpg",
  "platform/public/apple-touch-icon.png", "platform/public/icon-192.png", "platform/public/icon-512.png", "platform/public/icon.svg",
  "studies/cloud/aurora.svg", "studies/cloud/canopy.svg", "studies/cloud/grain.svg", "studies/cloud/morning.webp", "studies/cloud/water.svg",
];

// Built from parts, so that this file does not contain what it looks for.
const PRIVATE: [string, RegExp][] = [
  ["home folder path", new RegExp("/(?:Users|home)/(?!Shared/|bun/)[a-z][\\w.-]+", "i")],
  ["personal email", new RegExp("[\\w.+-]+@(?:gmail|icloud|me|yandex|outlook|hotmail|proton|mail)\\.(?:com|ru|me)\\b", "i")],
  ["address on the local network", /\b192\.168\.\d{1,3}\.\d{1,3}\b/],
  ["live address", new RegExp(["sans", "art\\.me"].join(""), "i")],
  ["private key", new RegExp(["BEGIN [A-Z ]*PRIVATE", " KEY"].join(""))],
  ["GitHub token", /\b(?:gh[pousr]_|github_pat_)\w{20,}/],
];

test("only known images are in the repository", () => {
  expect(files.filter((f) => /\.(?:avif|gif|heic|jpe?g|mov|mp4|pdf|png|svg|webp)$/i.test(f)).sort()).toEqual([...IMAGES].sort());
});

test("no personal details or secrets in the files", () => {
  const found: string[] = [];
  for (const file of files) {
    if (/\.(?:woff2|jpg|png|webp)$/.test(file)) continue;
    readFileSync(join(root, file), "utf8").split("\n").forEach((line, i) => {
      // The value itself is not printed: check logs are public too.
      for (const [name, pattern] of PRIVATE) if (pattern.test(line)) found.push(`${file}:${i + 1} ${name}`);
    });
  }
  expect(found).toEqual([]);
});
