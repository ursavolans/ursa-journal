// Owner-only access, same model as Ursa App: one password from env, random session token in an
// HttpOnly cookie, only its HMAC-SHA256 (keyed by JOURNAL_PASSWORD) in the database, 5 failures
// per IP lock sign-in for 15 minutes. Changing JOURNAL_PASSWORD invalidates all existing sessions.
// No registration, no public links. Passwords and tokens are never logged.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/client";
import { sessions } from "../db/schema";

export const SESSION_COOKIE = "journal_session";
export const SESSION_DAYS = 180;
export const MIN_PASSWORD = 12;

const sha256 = (s: string) => createHash("sha256").update(s).digest();
export const hashToken = (token: string, password = configuredPassword() ?? "") =>
  createHmac("sha256", password).update(token).digest("hex");

export function configuredPassword(): string | null {
  const p = process.env.JOURNAL_PASSWORD ?? "";
  return p.length >= MIN_PASSWORD ? p : null;
}

export const passwordMatches = (input: string, expected: string) =>
  timingSafeEqual(sha256(input), sha256(expected));

export function readCookie(header: string | null, name: string) {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export const isHttps = (r: Request) =>
  new URL(r.url).protocol === "https:" || r.headers.get("x-forwarded-proto") === "https";

export function sessionCookie(token: string, secure: boolean, maxAge = SESSION_DAYS * 86400) {
  const flags = ["Path=/", `Max-Age=${maxAge}`, "HttpOnly", "SameSite=Lax"];
  if (secure) flags.push("Secure");
  return `${SESSION_COOKIE}=${token}; ${flags.join("; ")}`;
}

export async function createSession(db: Db, device: string | null, now = new Date()) {
  const password = configuredPassword();
  if (!password) throw new Error("password not configured");
  const token = randomBytes(32).toString("base64url");
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.insert(sessions).values({
    tokenHash: hashToken(token, password),
    createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_DAYS * 864e5),
    device: device?.slice(0, 200) ?? null,
  });
  return token;
}

export async function sessionValid(db: Db, token: string | undefined) {
  const password = configuredPassword();
  if (!password || !token || token.length > 200) return false;
  const rows = await db
    .select({ h: sessions.tokenHash })
    .from(sessions)
    .where(
      and(eq(sessions.tokenHash, hashToken(token, password)), gt(sessions.expiresAt, new Date())),
    )
    .limit(1);
  return rows.length > 0;
}

export async function deleteSession(db: Db, token: string | undefined) {
  const password = configuredPassword();
  if (password && token && token.length <= 200) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token, password)));
  }
}

export async function deleteAllSessions(db: Db) {
  await db.delete(sessions);
}

export class LoginGuard {
  private fails = new Map<string, { n: number; until: number }>();
  blocked(ip: string, now = Date.now()) {
    const f = this.fails.get(ip);
    return !!f && f.n >= 5 && f.until > now;
  }
  fail(ip: string, now = Date.now()) {
    const f = this.fails.get(ip);
    this.fails.set(ip, { n: (f && f.until > now ? f.n : 0) + 1, until: now + 15 * 60_000 });
  }
  success(ip: string) {
    this.fails.delete(ip);
  }
}

/** Behind a proxy the last X-Forwarded-For entry is the one the proxy appended. */
export function clientIp(r: Request, direct?: string) {
  const last = r.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return last || direct || "local";
}
