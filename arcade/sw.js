/* Aminal's Arcade offline helper. It only ever touches pages and files under /arcade/ and the two Google Fonts hosts.
   Online: always asks the site for the newest arcade first, and keeps a copy.
   Offline, or if the site does not answer within 4 seconds: uses the copy.
   To switch offline mode off for everyone: publish this file with OFF = true. Each device then deletes the copy and removes this helper. */
const OFF = false;
const CACHE = "arcade-offline-v1";
const HOME = new URL("./", self.location).href;
const EXTRAS = ["manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"].map((f) => new URL(f, HOME).href);
const MARK = "AMINAL'S ARCADE"; // a real copy of the arcade has this; a Wi-Fi sign-in page does not
const WAIT = 4000;

async function newest() {
  const res = await fetch(HOME, { cache: "no-cache", credentials: "same-origin" });
  if (!res.ok || res.redirected) return { res, good: false };
  const good = (await res.clone().text()).includes(MARK);
  if (good) await (await caches.open(CACHE)).put(HOME, res.clone());
  return { res, good };
}

// The page's own fonts, plain Latin letters only, so the first offline open already looks right. If this fails, system fonts show.
async function fonts(c, html) {
  const m = html.match(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/);
  if (!m) return;
  const url = m[0].replace(/&amp;/g, "&"), res = await fetch(url, { credentials: "omit" });
  if (!res.ok) return;
  const css = await res.clone().text();
  await c.put(url, res);
  const files = new Set([...css.matchAll(/\/\* latin \*\/[^}]*?url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((x) => x[1]));
  await Promise.all([...files].map((u) => c.add(new Request(u, { credentials: "omit" })).catch(() => {})));
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  if (OFF) return;
  e.waitUntil((async () => {
    const { res, good } = await newest();
    if (!good) throw new Error("no good copy of the arcade yet");
    const c = await caches.open(CACHE);
    await Promise.all(EXTRAS.map((u) => c.add(u).catch(() => {})));
    await fonts(c, await res.text()).catch(() => {});
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("arcade-offline-") && (OFF || k !== CACHE)) await caches.delete(k);
    if (OFF) { await self.registration.unregister(); return; }
    await self.clients.claim();
  })());
});

async function page(e) {
  const c = await caches.open(CACHE), copy = await c.match(HOME);
  const net = newest();
  e.waitUntil(net.catch(() => {}));
  if (!copy) return (await net).res;
  const late = new Promise((r) => setTimeout(() => r(null), WAIT));
  try {
    const got = await Promise.race([net, late]);
    return got && got.good ? got.res : copy;
  } catch (_) {
    return copy;
  }
}

async function keep(e, req) {
  const c = await caches.open(CACHE), copy = await c.match(req.url);
  const net = fetch(req).then(async (res) => {
    if (res.ok || res.type === "opaque") await c.put(req.url, res.clone());
    return res;
  });
  if (!copy) return net;
  e.waitUntil(net.catch(() => {}));
  return copy;
}

self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (OFF || r.method !== "GET") return;
  const u = new URL(r.url), bare = u.origin + u.pathname;
  if (r.mode === "navigate") {
    if (bare === HOME || bare === HOME + "index.html") e.respondWith(page(e));
    return;
  }
  if (EXTRAS.includes(bare) || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") e.respondWith(keep(e, r));
});
