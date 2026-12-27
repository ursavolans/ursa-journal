import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const read = (f: string) => readFileSync(join(import.meta.dir, "..", f), "utf8");

test("the image uses the Bun version of the project", () => {
  const inImage = [...read("Dockerfile").matchAll(/^ARG BUN_VERSION=(.+)$/gm)].map((m) => m[1]);
  expect(new Set(inImage)).toEqual(new Set([read(".bun-version").trim()]));
});

test("the image keeps the live server's settings, so the switch needs no new ones", () => {
  const settings = (f: string) => {
    const [line] = read(f).match(/^ENV NODE_ENV=.*$/m)!;
    return line!.split(" ").filter((s) => s !== "ENV" && !s.startsWith("UI_DIR="));
  };
  expect(settings("Dockerfile")).toEqual(settings("../server/Dockerfile"));
  for (const line of [/^VOLUME .*$/m, /^EXPOSE .*$/m, /^HEALTHCHECK .*$/m])
    expect(read("Dockerfile").match(line)![0]).toBe(read("../server/Dockerfile").match(line)![0]);
});

test("the image build receives every file taken from outside this folder", () => {
  const root = join(import.meta.dir, "../..");
  const [build] = read("Dockerfile")
    .split(/^FROM .*$/m)
    .slice(1);
  const copied = [...build!.matchAll(/^COPY (.+) \S+$/gm)].flatMap((m) => m[1]!.split(" "));
  const wanted = new Set<string>();
  const follow = (file: string) => {
    const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const links = file.endsWith(".css")
      ? [...text.matchAll(/url\(([^)'"]+)\)|@import "([^"]+)"/g)].map((m) => m[1] || m[2]!)
      : [...text.matchAll(/from "((?:\.\.\/){3}[^"?]+)/g)].map((m) => m[1]!);
    for (const link of links) {
      if (/^(data|https?):/.test(link)) continue;
      const target = resolve(file, "..", link);
      const path = relative(root, target);
      if (wanted.has(path)) continue;
      if (!path.startsWith("platform/")) wanted.add(path);
      if (target.endsWith(".css")) follow(target);
    }
  };
  const src = join(root, "platform/src");
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" }))
    if (/\.(tsx?|css)$/.test(f)) follow(join(src, f));
  expect(wanted.size).toBeGreaterThan(20);
  const has = (path: string) =>
    copied.some((c) => new Bun.Glob(c).match(path) || path.startsWith(c + "/"));
  expect([...wanted].filter((path) => !has(path))).toEqual([]);
});
