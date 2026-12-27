// Applies versioned migrations from drizzle/ into schema `journal`. Runs before every start.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { join } from "node:path";
import postgres from "postgres";

export async function runMigrations(url: string) {
  const sql = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), {
      migrationsFolder: join(import.meta.dir, "..", "drizzle"),
      migrationsSchema: "journal",
      migrationsTable: "__drizzle_migrations",
    });
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  if (process.env.JOURNAL_LOCAL_ONLY === "1") {
    console.log("Local-only mode: skipping database migrations");
    process.exit(0);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  await runMigrations(url);
  console.log("Migrations applied");
}
