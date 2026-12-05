// Bump this whenever the app changes so old caches are dropped.
const CACHE_NAME = "kuv-os-v16";

const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./nav.js",
  "./home.js",
  "./spotifyme/index.html",
  "./manifest.webmanifest",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

// How long to wait for the network before showing the saved copy.
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache =>
        // cache: "reload" skips the browser's HTTP cache, which on
        // GitHub Pages can hold a 10-minute-old copy of these files.
        Promise.all(
          APP_SHELL.map(path =>
            fetch(new Request(path, { cache: "reload" }))
              .then(response => {
                if (!response.ok) {
                  throw new Error(`${path}: ${response.status}`);
                }

                return cache.put(path, response);
              })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key !== CACHE_NAME)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Network first: whenever the phone is online it gets the newest
// version of the app. The saved copy is only used offline (or when
// the connection is too slow), so updates show up on the next open.
function networkFirst(request) {
  const fresh = fetch(request.url, { cache: "no-cache" })
    .then(response => {
      if (response && response.ok) {
        const copy = response.clone();

        caches.open(CACHE_NAME).then(cache => {
          cache.put(request, copy);
        });
      }

      return response;
    });

  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error("timeout")), NETWORK_TIMEOUT_MS);
  });

  return Promise.race([fresh, timeout]).catch(() =>
    caches.match(request).then(cached => {
      if (cached) {
        return cached;
      }

      // Offline: fall back to the app shell for page loads only.
      if (request.mode === "navigate") {
        return caches.match("./index.html");
      }

      return Response.error();
    })
  );
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  // Only handle same-origin GET requests. Map tiles, the
  // OpenStreetMap iframe, and other third-party content must
  // go straight to the network and are never cached here.
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(networkFirst(request));
});
