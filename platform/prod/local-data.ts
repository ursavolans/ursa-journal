import postgres from "postgres";

// The live diary still uses the original "demo" browser storage key.
// Only dedicated local databases may receive fixtures or schema resets.
export function localDatabase(
  value: string | undefined,
  name: "ursa_journal_platform_demo" | "ursa_journal_platform_test",
) {
  const url = value && URL.parse(value);
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/" + name ||
    url.search ||
    url.hash
  ) {
    throw new Error(`Expected the local ${name} database. Refusing to modify data.`);
  }
  return url.href;
}

/** Creates a database next to the given local one when it does not exist yet. */
export async function ensureLocalDatabase(url: string) {
  const admin = new URL(url);
  const name = admin.pathname.slice(1);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(admin.hostname) || !/^[a-z_]+$/.test(name))
    throw new Error("Expected a local database. Refusing to create one.");
  admin.pathname = "/postgres";
  const sql = postgres(admin.href, { max: 1, onnotice: () => {} });
  try {
    const found = await sql`select 1 from pg_database where datname = ${name}`;
    if (!found.length) await sql.unsafe(`create database ${name}`);
  } finally {
    await sql.end();
  }
}
