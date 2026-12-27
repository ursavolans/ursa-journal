// Production server: bun prod/server.ts (after `bun run build` and migrations). Hands every
// request to the built app, static files included, because those also require a session.
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
process.chdir(root); // DATA_DIR and BACKUP_DIR are relative to platform/
process.env.CLIENT_DIR = join(root, "dist", "client");

// A computed path, so that the typecheck does not need a finished build.
const { default: app } = (await import(join(root, "dist", "server", "server.js"))) as {
  default: { fetch(request: Request): Response | Promise<Response> };
};
const CLIENT_IP_HEADER = "x-journal-client-ip"; // read in src/start.ts

// The first request starts the scheduled backups. Fail loudly when the diary cannot start.
const ready = await app.fetch(new Request("http://localhost/healthz"));
if (!ready.ok) throw new Error(`the app did not start: ${ready.status}`);

const server = Bun.serve({
  port: Number(process.env.PORT || 4400),
  hostname: process.env.HOST || "0.0.0.0",
  idleTimeout: 60, // SSE sends a ping every 15 s
  maxRequestBodySize: 30 * 1024 * 1024,
  fetch(request, srv) {
    request.headers.delete(CLIENT_IP_HEADER);
    const ip = srv.requestIP(request)?.address;
    if (ip) request.headers.set(CLIENT_IP_HEADER, ip);
    return app.fetch(request);
  },
});
console.log(`listening on http://localhost:${server.port}`);
