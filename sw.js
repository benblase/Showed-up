// Service Worker: hält die App-Dateien offline vor. Daten kommen immer live von Supabase.
// Bei jeder Code-Änderung CACHE hochzählen, damit die iPhones die neue Version laden.
const CACHE = 'showedup-v13';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'api.js', 'demo-api.js', 'sports.js', 'config.js',
  'vendor/supabase.js', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Eigene Dateien: erst Netz (damit Updates sofort ankommen), bei Funkloch aus dem Cache.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))),
  );
});
