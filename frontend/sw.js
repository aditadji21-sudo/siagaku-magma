/* Service worker SiagaKu: aplikasi tetap bisa dibuka saat tidak ada sinyal.
   - Tampilan (HTML/CSS/JS/Leaflet): network-first, cadangan dari cache.
   - Data /api: network-first. Saat gagal, pakai salinan terakhir dan tandai header X-Offline-Sejak
     supaya aplikasi menampilkan label "data tersimpan per ..." (Ket. Teknis 8.4).
   - Tile peta: hanya tile yang pernah dilihat pengguna (tidak ada unduh massal; sesuai kebijakan
     tile OpenStreetMap dan arahan panitia soal WMS). */
const V = "v21";
const SHELL = `siagaku-shell-${V}`, DATA = `siagaku-data-${V}`, TILE = `siagaku-tile-${V}`;
const ASET = ["/", "/css/app.css", "/css/brand.css", "/js/m-enter.js", "/js/app.js", "/js/gerak.js", "/fonts/onest-latin.woff2",
  "/kit/system.css", "/kit/system.js", "/kit/motion/motion.css", "/kit/motion/motion.js", "/kit/moments/moments.js", "/kit/moments/lib.js",
  "/kit/moments/counter-rolls/moment.css", "/kit/moments/counter-rolls/moment.js", "/vendor/leaflet/leaflet.css", "/vendor/leaflet/leaflet.js",
  "/vendor/leaflet/images/marker-icon.png", "/vendor/leaflet/images/marker-icon-2x.png", "/vendor/leaflet/images/marker-shadow.png",
  "/manifest.webmanifest", "/ikon/ikon-192.png", "/ikon/ikon-512.png", "/ikon/ikon-maskable-512.png", "/ikon/apple-touch-icon.png", "/ikon/ikon.svg", "/ikon/logo-mark.svg", "/ilustrasi/awan-panas.svg", "/ilustrasi/aliran-lava.svg", "/ilustrasi/lahar.svg", "/ilustrasi/lontaran-batu-pijar.svg", "/ilustrasi/hujan-abu.svg", "/papan.html", "/css/papan.css", "/js/papan.js"];
const BATAS_TILE = 600;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASET)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const keep = [SHELL, DATA, TILE];
  for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

async function rapikan(cacheName, batas) {
  const c = await caches.open(cacheName), keys = await c.keys();
  for (let i = 0; i < keys.length - batas; i++) await c.delete(keys[i]);
}

async function dataNetworkFirst(req) {
  const c = await caches.open(DATA);
  try {
    const r = await fetch(req);
    if (r.ok) {
      const body = await r.clone().arrayBuffer();
      const hd = new Headers(r.headers); hd.set("X-Disimpan", new Date().toISOString());
      await c.put(req, new Response(body, { status: 200, headers: hd }));
    }
    return r;
  } catch (err) {
    const lama = await c.match(req);
    if (!lama) throw err;
    const hd = new Headers(lama.headers); hd.set("X-Offline-Sejak", lama.headers.get("X-Disimpan") || "");
    return new Response(await lama.arrayBuffer(), { status: 200, headers: hd });
  }
}

async function shellNetworkFirst(req, cadangan) {
  const c = await caches.open(SHELL);
  try {
    const r = await fetch(req);
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch (err) {
    return (await c.match(req, { ignoreSearch: true })) || (cadangan && (await c.match(cadangan))) || Promise.reject(err);
  }
}

async function tileCacheFirst(req) {
  const c = await caches.open(TILE);
  const ada = await c.match(req);
  if (ada) return ada;
  const r = await fetch(req);
  if (r.ok || r.type === "opaque") { c.put(req, r.clone()); rapikan(TILE, BATAS_TILE); }
  return r;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const lokal = url.origin === location.origin;
  if (lokal && url.pathname.startsWith("/api/wms/")) return e.respondWith(tileCacheFirst(req));
  if (lokal && url.pathname.startsWith("/api/")) return e.respondWith(dataNetworkFirst(req));
  if (/\.tile\.openstreetmap\.org$/.test(url.hostname) || url.hostname === "magma.esdm.go.id" && url.pathname.startsWith("/storage/") || url.hostname === "vsi.esdm.go.id" && url.pathname.startsWith("/data/api/files/"))
    return e.respondWith(tileCacheFirst(req));
  if (!lokal) return;
  if (req.mode === "navigate") return e.respondWith(shellNetworkFirst(req, url.pathname.startsWith("/papan/") ? "/papan.html" : "/"));
  e.respondWith(shellNetworkFirst(req));
});
