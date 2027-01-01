// Service Worker: hält die App-Dateien offline vor. Daten kommen immer live von Supabase.
// Bei jeder Code-Änderung CACHE hochzählen, damit die iPhones die neue Version laden.
const CACHE = 'showedup-v28';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'api.js', 'demo-api.js', 'sports.js', 'icons.js', 'recap.js', 'config.js', 'fonts/archivo.woff2',
  'vendor/supabase.js', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Eigene Dateien kommen sofort vom Gerät. Eine neue Version holt der Browser über diese Datei (CACHE),
// app.js lädt dann einmal neu.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const wanted = e.request.mode === 'navigate' ? 'index.html' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(wanted)).then((hit) => hit || fetch(e.request)));
});
