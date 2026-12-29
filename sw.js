// Keeps the live page and Firebase's files on the phone, so the app opens with
// no signal. It never touches doses: the page keeps those itself.
//
// With a signal the newest page is always fetched first, so an update shows the
// next time the app is opened. The kept page is used only if the network fails or
// takes more than 4 seconds.
//
// Because of where this file sits, the phone also offers it /test/, /docs/ and
// everything else here. It must leave those alone: showing one page in place of
// another could put a real dose in the test database. So it answers for the live
// page's own address and nothing else. tests/offline.spec.js checks this.
const CACHE = "medtracker-live-page"; // the test page has its own, in test/sw.js
const PAGE = "./";
const LIVE = [PAGE, "./index.html"].map(where => new URL(where, self.location).pathname);
const SDK = /^https:\/\/www\.gstatic\.com\/firebasejs\//;

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(fetch(PAGE, { cache: "no-cache" }).then(keep));
});
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  const { method, mode, url } = event.request;
  if (method !== "GET") return;
  if (mode === "navigate") { if (LIVE.includes(new URL(url).pathname)) event.respondWith(openPage(event)); }
  // Firebase's files are the same for every page, and are only read here, never stored.
  else if (SDK.test(url)) event.respondWith(kept(url).then(hit => hit || fetch(event.request)));
});

const kept = url => caches.match(url, { cacheName: CACHE });

async function openPage(event) {
  const network = fetch(event.request.url, { cache: "no-cache" });
  // Finish storing a newer page even if the kept one was shown in the meantime.
  event.waitUntil(network.then(response => keep(response.clone())).catch(() => {}));
  const slow = new Promise(done => setTimeout(done, 4000));
  const response = await Promise.race([network.catch(() => null), slow]);
  if (response && response.status < 500) return response;
  return (await kept(PAGE)) || network;
}

// Stores the page only once every script it needs is stored too, so the kept
// page always works on its own.
async function keep(response) {
  if (!response.ok) throw new Error("Page not available");
  const html = await response.text();
  const cache = await caches.open(CACHE);
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => new URL(m[1], self.location).href);
  for (const src of scripts) if (!(await cache.match(src))) await cache.add(new Request(src, { mode: "cors" }));
  await cache.put(PAGE, new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
  for (const old of await cache.keys()) if (SDK.test(old.url) && !scripts.includes(old.url)) await cache.delete(old);
}
