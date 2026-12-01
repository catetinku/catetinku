/* Service worker CATETIN: biar bisa di-install & tampilan tetap kebuka walau sinyal jelek.
   Data keuangan TIDAK disimpan di sini — selalu diambil langsung dari Google Sheets. */
const CACHE = 'catetin-v1';
const SHELL = ['./', './index.html', './css/style.css', './js/app.js', './js/config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API Google & CDN lewat langsung
  // network-first: selalu coba versi terbaru, fallback ke cache kalau offline
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
