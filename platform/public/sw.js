// Ursa Journal offline app-shell Service Worker.
// Caches only static shell assets (HTML, JS, CSS, fonts, skies). Never caches /api/*, /mcp or /login.
// A new name drops everything the previous version kept.
const CACHE = "ursa-shell-v2";
const PATIENCE = 4000;

// Without a session the server answers a request for a script with the sign-in page. Kept under the
// name of the script, that page would leave the diary blank at every start.
const keepable = (res) =>
  res.ok &&
  res.type === "basic" &&
  !res.redirected &&
  !(res.headers.get("content-type") || "").includes("text/html");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache
          .addAll(["/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/apple-touch-icon.png"])
          .catch(() => {}),
      ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/login") ||
    url.pathname.startsWith("/logout") ||
    url.pathname.startsWith("/mcp") ||
    url.pathname === "/health"
  ) {
    return;
  }

  if (request.mode === "navigate") {
    const kept = () => caches.match("/");
    const fresh = fetch(request).then((res) => {
      if (url.pathname === "/" && res.ok && res.type === "basic" && !res.redirected) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put("/", copy)).catch(() => {});
      }
      return res;
    });
    // A connection that hangs is worse than none: after a while the kept page opens instead.
    const late = new Promise((done) => setTimeout(done, PATIENCE)).then(
      async () => (await kept()) || fresh,
    );
    event.respondWith(
      Promise.race([fresh, late]).catch(
        async () => (await kept()) || new Response("Offline", { status: 503 }),
      ),
    );
    return;
  }

  const isStatic =
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/_journal/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname.startsWith("/studies/") ||
    /\.(css|js|woff2|webp|svg|png|webmanifest)$/i.test(url.pathname);
  if (!isStatic) return;

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((res) => {
          if (keepable(res)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        }),
    ),
  );
});
