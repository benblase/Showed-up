// Service Worker: hält die App-Dateien offline vor. Daten kommen immer live von Supabase.
// Jede Version hat eigene Adressen (?v=…), damit sich alte und neue Dateien nie mischen.
// Hochzählen mit: node set-version.mjs <Version>
const V = 63;
const CACHE = `showedup-v${V}`;
const CODE = ['styles.css', 'app.js', 'api.js', 'demo-api.js', 'sports.js', 'icons.js', 'goal.js', 'recap.js', 'photos.js', 'challenges.js', 'points.js', 'motion.js', 'onboarding.js', 'install.js', 'tour.js', 'config.js', 'fonts/archivo.woff2', 'vendor/supabase.js'];
const FIXED = ['manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png'];

async function install() {
  const page = await fetch(`index.html?v=${V}`, { cache: 'reload' });
  // Liefert der Server noch die vorige Seite, bricht das Update ab und läuft beim nächsten Öffnen neu
  if (!page.ok || !(await page.clone().text()).includes(`app.js?v=${V}"`)) throw new Error('Neue Version noch nicht vollständig');
  const c = await caches.open(CACHE);
  await c.addAll([...CODE.map((u) => `${u}?v=${V}`), ...FIXED].map((u) => new Request(u, { cache: 'reload' })));
  await c.put('index.html', page);
  await self.skipWaiting();
}
self.addEventListener('install', (e) => { e.waitUntil(install()); });

// Die vorige Version bleibt liegen, bis die nächste kommt: eine noch ladende Seite bekommt ihre Dateien weiter
async function activate() {
  const num = (k) => Number(k.slice('showedup-v'.length));
  const old = (await caches.keys()).filter((k) => /^showedup-v\d+$/.test(k) && k !== CACHE).sort((a, b) => num(b) - num(a));
  await Promise.all(old.slice(1).map((k) => caches.delete(k)));
  await self.clients.claim();
}
self.addEventListener('activate', (e) => { e.waitUntil(activate()); });

// Eigene Dateien kommen sofort vom Gerät. Eine neue Version holt der Browser über diese Datei (V),
// app.js zeigt dann „Neu starten“.
async function answer(req) {
  const c = await caches.open(CACHE);
  return (await c.match(req.mode === 'navigate' ? 'index.html' : req)) || (req.mode !== 'navigate' && await caches.match(req)) || fetch(req);
}
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(answer(e.request));
});
