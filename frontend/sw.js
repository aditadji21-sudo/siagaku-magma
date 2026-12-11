/* Service worker: simpan aset papan supaya halaman tetap terbuka saat internet putus.
   Data API selalu network-first; jika gagal, papan memakai data terakhir dari localStorage
   dan menampilkan badge merah. */
const CACHE = "siagaku-papan-v5";
const ASET = ["/css/papan.css", "/js/papan.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASET)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/papan/") || ASET.includes(url.pathname)) {
    e.respondWith(
      fetch(e.request)
        .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
        .catch(() => caches.match(e.request))
    );
  }
});
