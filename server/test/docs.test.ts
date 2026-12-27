// Keeps the documentation in step with the code. The approach follows Ursa App's docs-check workflow.
import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const listed = (...args: string[]) =>
  Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard", ...args], { cwd: root })
    .stdout.toString().split("\n").filter((f) => f && existsSync(join(root, f)));

/** The text between two headings, so a check reads only the table it is about. */
function section(text: string, from: string, to: string) {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`section not found: ${from}`);
  return text.slice(start, end);
}
const missing = (want: Iterable<string>, have: Set<string>) => [...new Set(want)].filter((x) => !have.has(x)).sort();
const all = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1]!);

const ALLOWED_DOCS = ["docs/archive/history.md", "docs/baseline.md", "docs/design-spec.md", "docs/product-spec.md", "docs/tech-spec.md"];

const withoutCode = (text: string) => text.replace(/```[\s\S]*?```/g, "");
function headings(path: string) {
  const seen = new Map<string, number>();
  return new Set(all(withoutCode(readFileSync(path, "utf8")), /^#{1,6}\s+(.*)$/gm).map((title) => {
    const slug = title.replace(/\[([^\]]*)\]\([^)]+\)/g, "$1").trim().toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, "").replace(/\s/g, "-");
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  }));
}

test("links and headings in Markdown files exist", () => {
  const errors: string[] = [];
  const files = listed("*.md");
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const text = withoutCode(read(file)).replace(/`[^`\n]*`/g, "");
    for (const link of all(text, /\[[^\]]*\]\(([^)\s]+)\)/g)) {
      if (/^(https?|mailto):/.test(link)) continue;
      const [path, anchor] = link.split("#");
      const target = path ? resolve(root, dirname(file), decodeURIComponent(path)) : join(root, file);
      if (relative(root, target).startsWith("..") || !existsSync(target)) errors.push(`${file}: ${link}`);
      else if (anchor && statSync(target).isFile() && target.endsWith(".md") && !headings(target).has(anchor.toLowerCase()))
        errors.push(`${file}: ${link} (no such heading)`);
    }
  }
  expect(errors).toEqual([]);
});

test("docs/ holds only the agreed documents", () => {
  expect(listed("docs/").sort()).toEqual(ALLOWED_DOCS);
});

test("the baseline names exactly the behaviour checks that exist", () => {
  const checks = [...read("server/test/baseline/behaviour.ts").matchAll(/^check\("([a-z-]+)"/gm)].map((m) => m[1]!);
  const rows = read("docs/baseline.md").split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| `name`"));
  const named = rows.flatMap((l) => [...l.split("|").at(-2)!.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]!));
  expect([...new Set(named)].sort()).toEqual(checks.sort());
});

test("the technical specification lists the API paths the server answers", () => {
  const app = read("platform/src/server/http.ts");
  const code = new Set([
    ...[...app.matchAll(/p === "([^"]+)" && m === "([A-Z]+)"/g)].map((m) => `${m[2]} ${m[1]}`),
    ...all(app, /if \(att && m === "([A-Z]+)"\)/g).map((m) => `${m} /api/attachments/:id/content`),
    ...all(app, /if \(mcpTok && m === "([A-Z]+)"\)/g).map((m) => `${m} /api/mcp/tokens/:id`),
  ]);
  if (app.includes('p === "/healthz"')) code.add("GET /healthz");
  if (app.includes('p === "/mcp"')) code.add("POST /mcp");
  const table = section(read("docs/tech-spec.md"), "### 5.4 ", "## 6. ");
  const docs = new Set(all(table, /`((?:GET|POST|PUT|PATCH|DELETE) \/[^`?]*)/g));
  expect(code.size).toBeGreaterThan(10);
  expect({ undocumented: missing(code, docs), gone: missing(docs, code) }).toEqual({ undocumented: [], gone: [] });
});

test("the technical specification lists the tables in the schema", () => {
  const code = new Set(all(read("server/src/db/schema.ts"), /journal\.table\(\s*"(\w+)"/g));
  const docs = new Set(all(section(read("docs/tech-spec.md"), "### 3.2 ", "### 3.3 "), /^\| `(\w+)` \|/gm));
  expect(code.size).toBeGreaterThan(10);
  expect({ undocumented: missing(code, docs), gone: missing(docs, code) }).toEqual({ undocumented: [], gone: [] });
});

test("the technical specification lists the environment variables the server reads", () => {
  const sources = [...listed("server/src/").filter((f) => f.endsWith(".ts")), "platform/src/server/runtime.ts"].map(read).join("\n");
  const code = new Set([...all(sources, /process\.env\.([A-Z][A-Z0-9_]+)/g), ...all(sources, /\benv\("([A-Z][A-Z0-9_]+)"/g), ...all(sources, /\benv\.([A-Z][A-Z0-9_]+)/g),
    ...all(sources, /const \{([^}]*)\} = (?:process\.)?env;/g).flatMap((names) => names.match(/[A-Z][A-Z0-9_]+/g) ?? [])]);
  code.delete("NODE_ENV");
  code.delete("CLIENT_DIR");
  const table = section(read("docs/tech-spec.md"), "### 9.3 ", "### 9.4 ").split("\n").filter((l) => l.startsWith("| `")).map((l) => l.split("|")[1]!).join(" ");
  const docs = new Set(all(table, /`([A-Z][A-Z0-9_]+)`/g));
  expect(code.size).toBeGreaterThan(10);
  expect({ undocumented: missing(code, docs), gone: missing(docs, code) }).toEqual({ undocumented: [], gone: [] });
});

test("the design specification names every Cloud sky", () => {
  const names = all(read("journal-cloud.js").match(/const cloudNames=\{([^}]*)\}/)![1]!, /'([^']+)'/g);
  expect(names.length).toBeGreaterThan(5);
  const line = read("docs/design-spec.md").split("\n").find((l) => l.includes("Aa offers")) ?? "";
  expect(names.filter((n) => !line.includes(n))).toEqual([]);
});
