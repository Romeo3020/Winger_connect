/*
 * Winger Connect service worker.
 *
 * Keeps the app shell usable on a weak connection without ever storing
 * private data: API responses, uploads and signed-in pages are never cached.
 *  - Page loads: network first; if the phone is offline, or the network gives
 *    no answer within NAVIGATION_TIMEOUT_MS, show /offline.html.
 *  - Build assets (/_next/static, /icons): cache first.
 *
 * /offline.html is a plain page with its styles inline, so it shows correctly
 * even when nothing else was ever cached. Bump VERSION whenever you change
 * this file, public/offline.html or anything in public/icons: icons are not
 * fingerprinted, so a new VERSION is what replaces the cached copies.
 */
const VERSION = "wc-v2";
const SHELL = `${VERSION}-shell`;
const STATIC = `${VERSION}-static`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png"];
const NAVIGATION_TIMEOUT_MS = 10000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/** fetch(), but give up after `ms` so a very slow network falls back to the offline page. */
function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("navigation timed out")), ms);
    fetch(request).then(
      (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function offlineResponse() {
  return caches
    .open(SHELL)
    .then((cache) => cache.match(OFFLINE_URL))
    .then((cached) => cached || new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain" } }));
}

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never touch the API or private files: orders, payments and documents stay live.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetchWithTimeout(request, NAVIGATION_TIMEOUT_MS).catch(() => offlineResponse()));
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(STATIC).then((cache) =>
        // caches.match looks in every cache, so precached icons are found offline too.
        caches.match(request).then(
          (cached) =>
            cached ||
            fetch(request).then((response) => {
              if (response.ok) cache.put(request, response.clone());
              return response;
            }),
        ),
      ),
    );
  }
});
