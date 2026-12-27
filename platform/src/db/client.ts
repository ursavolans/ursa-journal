// One postgres.js pool per process, created lazily from DATABASE_URL.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = ReturnType<typeof makeDb>;

function makeDb(url: string) {
  const sql = postgres(url, { max: 5, onnotice: () => {} });
  return Object.assign(drizzle(sql, { schema, casing: "snake_case" }), { $sql: sql });
}

let current: Db | null = null;
export function db(): Db {
  if (!current) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    current = makeDb(url);
  }
  return current;
}
export function openDb(url: string): Db {
  return makeDb(url);
}
export async function closeDb() {
  await current?.$sql.end();
  current = null;
}
