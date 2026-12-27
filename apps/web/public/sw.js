// AfterHours service worker: keeps the app shell and the film library working offline.
// Never caches signalling, media or API responses.
const CACHE = "ah-shell-v2";
const SHELL = ["/", "/library", "/icon.svg", "/manifest.webmanifest", "/ah-config.js"];
self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      // The first visit loads scripts before this worker exists, so fetch what those pages need now.
      const wanted = new Set();
      for (const page of ["/", "/library"]) {
        const html = await (await cache.match(page)).text();
        for (const m of html.matchAll(/\/_next\/static\/[^"'\\\s)]+/g)) wanted.add(m[0]);
      }
      await Promise.all([...wanted].map((u) => cache.add(u).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("message", (e) => {
  // Parts loaded on demand (the player, the 3D cinema) that the page wants available offline.
  if (e.data?.type !== "keep" || !Array.isArray(e.data.urls)) return;
  const urls = e.data.urls.filter((u) => typeof u === "string" && new URL(u, location.origin).origin === location.origin && new URL(u, location.origin).pathname.startsWith("/_next/static/"));
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.match(u).then((hit) => hit || c.add(u).catch(() => {}))))));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; })));
    return;
  }
  if (url.pathname === "/ah-config.js") {
    e.respondWith(fetch(e.request).catch(() => caches.match("/ah-config.js")));
    return;
  }
  if (e.request.mode === "navigate") {
    const path = url.pathname.replace(/\/$/, "") || "/";
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(path)) || caches.match("/")));
  }
});
