// The live diary still uses the original "demo" browser storage key.
// Only dedicated local databases may receive fixtures or schema resets.
export function localDatabase(value: string | undefined, name: "ursa_journal_demo" | "ursa_journal_test") {
  const url = value && URL.parse(value);
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/" + name || url.search || url.hash) {
    throw new Error(`Expected the local ${name} database. Refusing to modify data.`);
  }
  return url.href;
}
