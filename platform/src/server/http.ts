// HTTP layer: sign-in, security headers, the sync API, change events and photos. Carried over from
// server/src/app.ts. It stands in front of the pages: everything except /login, /healthz and the
// sign-in page's own stylesheet requires a session, built scripts and styles included.
import { extname, join, normalize, sep } from "node:path";
import type { Db } from "../db/client";
import {
  clientIp,
  configuredPassword,
  createSession,
  deleteAllSessions,
  deleteSession,
  hashToken,
  isHttps,
  LoginGuard,
  passwordMatches,
  readCookie,
  SESSION_COOKIE,
  sessionCookie,
  sessionValid,
} from "./auth";
import { ATTACHMENT_MIME, type Diary } from "./diary";
import { createMcpToken, handleMcp, listMcpAccess, revokeMcpToken } from "./mcp";

export type Config = {
  db: Db;
  diary: Diary;
  /** Folder with built and public files. Unset in development, where Vite serves them. */
  clientDir?: string;
  space: string;
  trustProxy: boolean;
  /** State of the encrypted off-site copy, shown at /api/info (no secrets). */
  offsite?: () => unknown;
  /** "Back up now": a local backup plus the off-site upload; set by runtime.ts. */
  backupNow?: () => Promise<unknown>;
  log?: (line: string) => void;
};

type Page = () => Promise<Response>;

const LOGIN_CSS = "/_journal/login.css";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

// No third-party origins at all: no CDN, no analytics, no telemetry can load or send anything.
const CSP =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; " +
  "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'";

/** SSE subscribers, closed on sign-out. Events carry only the change number, never content. */
class Hub {
  private subs = new Set<{ token: string; send: (s: string) => void; close: () => void }>();
  add(sub: { token: string; send: (s: string) => void; close: () => void }) {
    this.subs.add(sub);
    return () => this.subs.delete(sub);
  }
  broadcast(head: number) {
    for (const s of this.subs) s.send(`event: head\ndata: {"head":${head}}\n\n`);
  }
  closeToken(token: string) {
    for (const s of this.subs) if (s.token === token) s.close();
  }
  closeAll() {
    for (const s of this.subs) s.close();
  }
  get size() {
    return this.subs.size;
  }
}

export function createHttp(cfg: Config) {
  const guard = new LoginGuard();
  const hub = new Hub();
  const { db, diary } = cfg;
  const log = cfg.log ?? ((l: string) => console.log(l));

  const headers = (req: Request, extra: Record<string, string> = {}) => {
    const h: Record<string, string> = {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": CSP,
      "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
      ...extra,
    };
    if (isHttps(req)) h["Strict-Transport-Security"] = "max-age=31536000";
    return h;
  };
  const json = (req: Request, body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: headers(req, { "Content-Type": "application/json", "Cache-Control": "no-store" }),
    });

  async function file(req: Request, dir: string, rel: string, cache = "no-cache") {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      return null;
    }
    const segments = decoded.split("/").filter(Boolean);
    // Never serve dotfiles.
    if (segments.some((s) => s.startsWith("."))) return null;
    const type = MIME[extname(decoded).toLowerCase()];
    if (!type) return null;
    const path = normalize(join(dir, decoded));
    if (!path.startsWith(normalize(dir) + sep)) return null;
    const f = Bun.file(path);
    if (!(await f.exists())) return null;
    return new Response(f, {
      headers: headers(req, { "Content-Type": type, "Cache-Control": cache }),
    });
  }

  const ipOf = (req: Request, direct?: string) =>
    cfg.trustProxy ? clientIp(req, direct) : (direct ?? "local");

  async function login(req: Request, direct?: string) {
    const ip = ipOf(req, direct);
    const form = await req.formData().catch(() => null);
    const next = safeNext(String(form?.get("next") ?? "/"));
    const password = configuredPassword();
    if (!password) return loginPage(req, next, "Sign-in is not configured on the server.", 503);
    if (guard.blocked(ip))
      return loginPage(req, next, "Too many attempts. Try again in 15 minutes.", 429);
    const given = String(form?.get("password") ?? "");
    if (!passwordMatches(given, password)) {
      guard.fail(ip);
      return loginPage(req, next, "Wrong password.", 401);
    }
    guard.success(ip);
    const token = await createSession(db, req.headers.get("user-agent"));
    return new Response(null, {
      status: 303,
      headers: headers(req, {
        Location: next,
        "Set-Cookie": sessionCookie(token, isHttps(req)),
        "Cache-Control": "no-store",
      }),
    });
  }

  function loginPage(req: Request, next: string, error = "", status = 200) {
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ursa Journal</title><link rel="stylesheet" href="${LOGIN_CSS}"></head><body><main><span class="star" aria-hidden="true">✧</span><h1>Ursa Journal</h1>${cfg.space !== "personal" ? `<p class="space">${esc(cfg.space)} space</p>` : ""}<form method="post" action="/login"><input type="hidden" name="next" value="${esc(next)}"><label>Password<input type="password" name="password" autocomplete="current-password" autofocus required></label><button>Sign in</button>${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}</form></main></body></html>`;
    return new Response(html, {
      status,
      headers: headers(req, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      }),
    });
  }

  const safeNext = (n: string) =>
    n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : "/";

  function events(req: Request, token: string) {
    let unsub = () => {};
    let timer: ReturnType<typeof setInterval>;
    const stream = new ReadableStream({
      async start(ctrl) {
        const enc = new TextEncoder();
        let open = true;
        const close = () => {
          if (!open) return;
          open = false;
          clearInterval(timer);
          unsub();
          try {
            ctrl.close();
          } catch {}
        };
        const send = (s: string) => {
          if (!open) return;
          try {
            ctrl.enqueue(enc.encode(s));
          } catch {
            close();
          }
        };
        unsub = hub.add({ token, send, close });
        const head = await diary.head();
        send(`retry: 3000\nevent: head\ndata: {"head":${head}}\n\n`);
        timer = setInterval(() => send(`: ping\n\n`), 15_000);
        req.signal.addEventListener("abort", close);
      },
      cancel() {
        clearInterval(timer);
        unsub();
      },
    });
    return new Response(stream, {
      headers: headers(req, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      }),
    });
  }

  /** Photo upload: bytes first, the server computes size and checksum and creates the record. */
  async function uploadAttachment(req: Request, id: string) {
    const mime = (req.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!ATTACHMENT_MIME.includes(mime)) return json(req, { error: "unsupported image type" }, 415);
    const entryId = req.headers.get("x-entry-id");
    if (entryId && !/^[A-Za-z0-9_-]{1,64}$/.test(entryId))
      return json(req, { error: "bad entry id" }, 400);
    const dim = (h: string) => {
      const n = Number(req.headers.get(h));
      return Number.isInteger(n) && n > 0 && n < 100000 ? n : null;
    };
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length || buf.length > 25 * 1024 * 1024)
      return json(req, { error: "empty or over 25 MB" }, 413);
    const saved = await diary.saveAttachment({
      id,
      mime,
      entryId,
      width: dim("x-width"),
      height: dim("x-height"),
      bytes: buf,
    });
    if (saved.status === "different-bytes")
      return json(req, { error: "id already used for different bytes" }, 409);
    if (saved.status === "no-entry") return json(req, { error: "entry does not exist" }, 404);
    if (saved.created) await notify();
    return json(req, { status: "ok", record: saved.record });
  }

  async function downloadAttachment(req: Request, id: string) {
    const photo = await diary.readAttachment(id);
    if (!photo) return json(req, { error: "not found" }, 404);
    const etag = `"${photo.sha256}"`;
    const h = headers(req, {
      "Content-Type": photo.mime,
      "Cache-Control": "private, no-cache",
      ETag: etag,
      "Content-Disposition": "inline",
    });
    if (req.headers.get("if-none-match") === etag)
      return new Response(null, { status: 304, headers: h });
    return new Response(photo.file, { headers: h });
  }

  async function exportAll(req: Request) {
    const day = new Date().toISOString().slice(0, 10);
    return new Response(await diary.exportArchive(), {
      headers: headers(req, {
        "Content-Type": "application/x-tar",
        "Content-Disposition": `attachment; filename="ursa-journal-${day}.tar"`,
        "Cache-Control": "no-store",
      }),
    });
  }

  async function notify() {
    hub.broadcast(await diary.head());
  }

  async function route(req: Request, page: Page, direct?: string): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    const m = req.method;

    if (p === "/healthz") return new Response("ok", { headers: { "Cache-Control": "no-store" } });
    if (p === "/mcp") {
      return handleMcp(
        req,
        db,
        diary,
        (body, status = 200, extra = {}) =>
          new Response(JSON.stringify(body), {
            status,
            headers: headers(req, {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
              ...extra,
            }),
          }),
      );
    }
    if (p === LOGIN_CSS && cfg.clientDir)
      return (await file(req, cfg.clientDir, p)) ?? notFound(req);
    if (p === "/login" && m === "GET")
      return loginPage(req, safeNext(url.searchParams.get("next") ?? "/"));
    if (p === "/login" && m === "POST") {
      if (!sameOrigin(req)) return json(req, { error: "bad origin" }, 403);
      return login(req, direct);
    }

    const token = readCookie(req.headers.get("cookie"), SESSION_COOKIE);
    const authed = await sessionValid(db, token);
    if (!authed) {
      if (p.startsWith("/api/")) return json(req, { error: "sign in" }, 401);
      return new Response(null, {
        status: 303,
        headers: headers(req, {
          Location: `/login?next=${encodeURIComponent(p)}`,
          "Cache-Control": "no-store",
        }),
      });
    }

    // Writes require same origin and a custom header that cross-site pages cannot send.
    if (m !== "GET" && m !== "HEAD") {
      if (!sameOrigin(req)) return json(req, { error: "bad origin" }, 403);
      if (p.startsWith("/api/") && req.headers.get("x-journal-client") !== "1")
        return json(req, { error: "missing client header" }, 403);
    }

    if (p === "/logout" && m === "POST") {
      await deleteSession(db, token);
      hub.closeToken(hashToken(token!));
      return new Response(null, {
        status: 303,
        headers: headers(req, {
          Location: "/login",
          "Set-Cookie": sessionCookie("", isHttps(req), 0),
          "Cache-Control": "no-store",
        }),
      });
    }
    if (p === "/logout-all" && m === "POST") {
      await deleteAllSessions(db);
      hub.closeAll();
      return new Response(null, {
        status: 303,
        headers: headers(req, {
          Location: "/login",
          "Set-Cookie": sessionCookie("", isHttps(req), 0),
          "Cache-Control": "no-store",
        }),
      });
    }

    if (p === "/api/backup" && m === "POST") {
      if (!cfg.backupNow) return json(req, { error: "backups are not configured" }, 404);
      return json(req, await cfg.backupNow());
    }
    if (p === "/api/info" && m === "GET") {
      const last = await diary.latestBackup();
      return json(req, {
        space: cfg.space,
        build: diary.build,
        lastBackup: last?.at.toISOString() ?? null,
        offsite: cfg.offsite?.() ?? null,
      });
    }
    if (p === "/api/changes" && m === "GET") {
      const since = Math.max(0, Number(url.searchParams.get("since") ?? 0) || 0);
      return json(req, await diary.changes(since));
    }
    if (p === "/api/sync" && m === "POST") {
      const body = await req.json().catch(() => null);
      const out = await diary.sync(body);
      if ("error" in out) return json(req, out, 400);
      if (out.results.some((r) => r.record || r.conflict)) await notify();
      return json(req, out);
    }
    if (p === "/api/events" && m === "GET") return events(req, hashToken(token!));
    if (p === "/api/export" && m === "GET") return exportAll(req);
    if (p === "/api/mcp/tokens" && m === "GET") return json(req, await listMcpAccess(db));
    if (p === "/api/mcp/tokens" && m === "POST") {
      const body = (await req.json().catch(() => null)) as { label?: unknown } | null;
      const label = typeof body?.label === "string" ? body.label : "";
      return json(req, await createMcpToken(db, label), 201);
    }
    const mcpTok = p.match(/^\/api\/mcp\/tokens\/([A-Za-z0-9_-]{1,64})$/);
    if (mcpTok && m === "DELETE") {
      const ok = await revokeMcpToken(db, mcpTok[1]!);
      return ok ? json(req, { status: "revoked" }) : json(req, { error: "not found" }, 404);
    }
    const att = p.match(/^\/api\/attachments\/([A-Za-z0-9_-]{1,64})\/content$/);
    if (att && m === "PUT") return uploadAttachment(req, att[1]!);
    if (att && m === "GET") return downloadAttachment(req, att[1]!);
    if (p.startsWith("/api/")) return json(req, { error: "not found" }, 404);

    if (m !== "GET" && m !== "HEAD") return json(req, { error: "method" }, 405);
    // The live diary also answers at this address; bookmarks and Home Screen icons may use it.
    if (p === "/journal.html")
      return new Response(null, { status: 303, headers: headers(req, { Location: "/" }) });
    if (cfg.clientDir) {
      // Names under /assets/ carry a content hash, so the browser may keep them.
      const cache = p.startsWith("/assets/") ? "private, max-age=31536000, immutable" : "no-cache";
      const built = await file(req, cfg.clientDir, p, cache);
      if (built) return built;
    }
    const res = await page();
    // Rendered responses can have immutable headers: copy before adding ours.
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(headers(req, { "Cache-Control": "private, no-cache" })))
      out.headers.set(k, v);
    return out;
  }

  const notFound = (req: Request) =>
    new Response("Not found", { status: 404, headers: headers(req) });

  function sameOrigin(req: Request) {
    const origin = req.headers.get("origin");
    if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
    const host =
      (cfg.trustProxy && req.headers.get("x-forwarded-host")) ||
      req.headers.get("host") ||
      new URL(req.url).host;
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }

  return {
    hub,
    /** Answers a request; `page` renders what is not HTTP-only, for signed-in readers. */
    async fetch(req: Request, direct?: string, page: Page = async () => notFound(req)) {
      const started = performance.now();
      let res: Response;
      try {
        res = await route(req, page, direct);
      } catch (e) {
        // Log the error class and message only: never the request body, journal text or tokens.
        const err = e as Error & { cause?: { code?: string } };
        log(
          `error ${req.method} ${new URL(req.url).pathname}: ${err.name} ${err.cause?.code ?? ""}`,
        );
        res = json(req, { error: "server error" }, 500);
      }
      log(
        `${req.method} ${new URL(req.url).pathname} ${res.status} ${Math.round(performance.now() - started)}ms`,
      );
      return res;
    },
  };
}

/**
 * Local-only HTTP server: serves the app shell and static assets with zero database, zero auth,
 * and zero server-side data endpoints. Every diary entry and photograph lives strictly on the user's device.
 */
export function createLocalHttp(cfg: {
  clientDir?: string;
  space?: string;
  log?: (line: string) => void;
}) {
  const log = cfg.log ?? ((l: string) => console.log(l));
  const headers = (req: Request, extra: Record<string, string> = {}) => {
    const h: Record<string, string> = {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": CSP,
      "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
      ...extra,
    };
    if (isHttps(req)) h["Strict-Transport-Security"] = "max-age=31536000";
    return h;
  };
  const notFound = (req: Request) =>
    new Response("Not found", { status: 404, headers: headers(req) });

  async function serveStatic(req: Request, dir: string, rel: string) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      return null;
    }
    const clean = normalize(decoded.replace(/^\/+/, ""));
    if (!clean || clean.startsWith("..") || clean.includes("\0")) return null;
    const full = join(dir, clean);
    if (!full.startsWith(dir + sep) && full !== dir) return null;
    const f = Bun.file(full);
    if (!(await f.exists())) return null;
    const cache = rel.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(f, {
      headers: headers(req, {
        "Content-Type": MIME[extname(full).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": cache,
      }),
    });
  }

  return {
    hub: new Hub(),
    async fetch(req: Request, _direct?: string, page: Page = async () => notFound(req)) {
      const started = performance.now();
      const p = new URL(req.url).pathname;
      let res: Response;
      if (p === "/healthz") {
        res = new Response("ok", { headers: { "Cache-Control": "no-store" } });
      } else if (
        p.startsWith("/api/") ||
        p === "/mcp" ||
        p === "/login" ||
        p.startsWith("/logout")
      ) {
        res = notFound(req);
      } else if (req.method === "GET" && cfg.clientDir && p !== "/" && p !== "/journal.html") {
        res = (await serveStatic(req, cfg.clientDir, p)) ?? notFound(req);
      } else if (p === "/journal.html") {
        res = new Response(null, { status: 302, headers: headers(req, { Location: "/" }) });
      } else {
        const rendered = await page();
        const ct = rendered.headers.get("content-type") ?? "";
        if (ct.includes("text/html")) {
          const html = (await rendered.text()).replace(
            "<head>",
            '<head><meta name="ursa-local" content="1">',
          );
          res = new Response(html, { status: rendered.status, headers: rendered.headers });
        } else {
          res = new Response(rendered.body, rendered);
        }
        for (const [k, v] of Object.entries(headers(req, { "Cache-Control": "no-cache" })))
          res.headers.set(k, v);
      }
      log(`${req.method} ${p} ${res.status} ${Math.round(performance.now() - started)}ms`);
      return res;
    },
  };
}
