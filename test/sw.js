// Keeps the test page and Firebase's files on the phone, so the app opens with
// no signal. It never touches doses: the page keeps those itself.
//
// With a signal the newest page is always fetched first, so an update shows the
// next time the app is opened. The kept page is used only if the network fails or
// takes more than 4 seconds.
const CACHE = "medtracker-test-page"; // the live app and this page share one web address
const PAGE = "./";
const SDK = /^https:\/\/www\.gstatic\.com\/firebasejs\//;

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(fetch(PAGE, { cache: "no-cache" }).then(keep));
});
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate") event.respondWith(openPage(event));
  else if (SDK.test(event.request.url)) event.respondWith(kept(event.request.url).then(hit => hit || fetch(event.request)));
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
