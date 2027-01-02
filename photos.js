// Fotos: jedes Bild wird einmal geladen und bleibt danach auf dem Gerät (Cache Storage, wird beim Abmelden gelöscht).
// Im HTML steht nur ein Platzhalter mit data-photo="<Pfad>". fill() setzt das Bild hinein,
// bei data-lazy erst kurz bevor es ins Blickfeld kommt.
const STORE = 'showedup-fotos'; // kein „showedup-v…“, diese Speicher räumt sw.js auf
const KEEP = 60; // so viele Bilder bleiben griffbereit im Arbeitsspeicher
const AT_ONCE = 4; // wenige gleichzeitig, damit das nächste Foto die Leitung nicht mit fernen teilt
// So viele Pixel um das Blickfeld herum liegen die Fotos bereit: nach unten gut sechs Beiträge, nach oben zwei bis drei
const BELOW = 4500;
const ABOVE = 1800;
// Kacheln (data-thumb): kleine Kopien, damit Hunderte Fotos auf einer Seite den Arbeitsspeicher nicht füllen
const TILE_AHEAD = 900;
const TILE_SIZE = 360;
const TILES = 400; // so viele Kacheln bleiben griffbereit, je rund 20 KB

// sign(pfade) liefert { Pfad: Adresse }, die Adressen gelten 24 Stunden
export function createPhotos(sign) {
  const urls = new Map(); // Pfad -> Adresse im Arbeitsspeicher, zuletzt benutzte hinten
  const thumbs = new Map(); // Pfad -> Adresse der kleinen Kopie
  const loading = new Map();
  const links = new Map();
  const near = new Set(); // Bilder in der Nähe des Blickfelds
  const soon = new Set(); // Pfade im Feed, die bald an der Reihe sind: ihre Adressen kommen gleich mit
  const gone = new Set(); // gelöschte Fotos: auch ein noch laufender Download legt sie nicht wieder ab
  let round = 0; // zählt beim Abmelden hoch, damit laufende Downloads nichts mehr ablegen

  const key = (path) => new URL(`foto/${path}`, document.baseURI).href;
  const store = async () => { try { return await window.caches?.open(STORE); } catch { return null; } };

  // Adressen gesammelt holen: ein Aufruf für alle Bilder, die gleichzeitig gebraucht werden
  let batch = null;
  async function link(path) {
    const known = links.get(path);
    if (known && Date.now() - known.at < 20 * 3600e3) return known.url;
    if (!batch) {
      const b = batch = { paths: new Set() };
      b.done = new Promise((res) => { setTimeout(res, 10); }).then(() => {
        batch = null;
        for (const p of soon) if (!links.has(p)) b.paths.add(p);
        soon.clear();
        return sign([...b.paths]);
      })
        .then((out) => { for (const p in out) links.set(p, { url: out[p], at: Date.now() }); });
    }
    batch.paths.add(path);
    await batch.done;
    return links.get(path)?.url;
  }

  // Wird ein Platz frei, kommt das Foto dran, das dem Blickfeld gerade am nächsten ist
  let active = 0;
  const waiting = [];
  async function slot(fn, el) {
    if (active >= AT_ONCE) await new Promise((go) => { waiting.push({ go, el }); });
    active++;
    try { return await fn(); } finally {
      active--;
      const far = waiting.map((x) => distance(x.el));
      waiting.splice(far.indexOf(Math.min(...far)), 1)[0]?.go();
    }
  }
  function distance(el) {
    if (!el) return 1e6; // Vorrat ohne Platz auf dem Bildschirm
    const { top, bottom } = el.getBoundingClientRect();
    return bottom < 0 ? 1e4 - bottom : Math.max(0, top - window.innerHeight); // schon vorbei: nach allem, was noch kommt
  }

  function keep(path, url) {
    urls.set(path, url);
    if (urls.size <= KEEP) return url;
    const used = new Set([...document.querySelectorAll('img[src^="blob:"]')].map((i) => i.src));
    for (const [p, u] of urls) {
      if (urls.size <= KEEP) break;
      if (p === path || used.has(u)) continue;
      urls.delete(p);
      URL.revokeObjectURL(u);
    }
    return url;
  }

  // needed(): false, wenn das Bild inzwischen weit weg gescrollt ist. el: der Platzhalter, falls es einen gibt
  async function load(path, needed, el) {
    if (gone.has(path)) return null;
    const mine = round;
    soon.delete(path);
    const c = await store();
    const hit = await c?.match(key(path));
    if (hit) { const blob = await hit.blob(); return mine === round && !gone.has(path) ? keep(path, URL.createObjectURL(blob)) : null; }
    return slot(async () => {
      if (mine !== round || !needed()) return null;
      const url = await link(path);
      if (!url) return null;
      if (!url.startsWith('http')) return keep(path, url); // Demo
      const res = await fetch(url);
      if (!res.ok) { links.delete(path); return null; }
      const blob = await res.blob();
      if (mine !== round || gone.has(path)) return null;
      save(c, path, blob);
      return keep(path, URL.createObjectURL(blob));
    }, el);
  }
  const save = (c, path, blob) => c?.put(key(path), new Response(blob, { headers: { 'content-type': blob.type || 'image/jpeg' } })).catch(() => {}); // Speicher voll: dann ohne
  function get(path, needed = () => true, el = null) {
    const known = urls.get(path);
    if (known) { urls.delete(path); urls.set(path, known); return known; }
    if (!loading.has(path)) loading.set(path, load(path, needed, el).catch(() => null).finally(() => loading.delete(path)));
    return loading.get(path);
  }

  // Kleine Kopien entstehen nacheinander, damit das Scrollen flüssig bleibt
  let making = Promise.resolve();
  async function thumb(path, needed, el) {
    const full = await get(path, needed, el);
    if (!full) return null;
    const mine = round;
    const made = making.then(async () => {
      if (thumbs.has(path)) return thumbs.get(path);
      if (needed && !needed()) return null;
      const img = new Image();
      img.src = urls.get(path) || full;
      await img.decode();
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = c.height = Math.min(TILE_SIZE, side);
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => { c.toBlob(res, 'image/jpeg', 0.8); });
      if (!blob || mine !== round || gone.has(path)) return null;
      const url = URL.createObjectURL(blob);
      thumbs.set(path, url);
      if (thumbs.size > TILES) {
        const used = new Set([...document.querySelectorAll('[data-thumb] > img')].map((i) => i.src));
        for (const [p, u] of thumbs) {
          if (thumbs.size <= TILES) break;
          if (p !== path && !used.has(u)) dropThumb(p);
        }
      }
      return url;
    }).catch(() => null);
    making = made;
    return made;
  }
  function dropThumb(path) {
    if (thumbs.has(path)) URL.revokeObjectURL(thumbs.get(path));
    thumbs.delete(path);
  }

  const isTile = (el) => 'thumb' in el.dataset;
  const filled = (el) => Boolean(el.firstElementChild);
  function set(el, url) {
    const img = new Image();
    img.alt = el.dataset.alt || '';
    img.decoding = 'async';
    img.src = url;
    el.replaceChildren(img);
  }
  function show(el, needed) {
    const path = el.dataset.photo;
    const url = isTile(el) ? thumbs.get(path) || thumb(path, needed, el) : get(path, needed, el);
    if (typeof url === 'string') { set(el, url); return; }
    url.then((u) => { if (u && !filled(el) && (!needed || needed())) set(el, u); });
  }

  const watchers = [new WeakMap(), new WeakMap()]; // Scrollbereich -> Beobachter, einer für große Fotos, einer für Kacheln
  function watcher(scroll, tile) {
    const all = watchers[Number(tile)];
    if (!all.has(scroll)) all.set(scroll, new IntersectionObserver((entries, io) => {
      if (scroll.classList.contains('off')) return; // ausgeblendeter Tab: nichts anfassen, wake() setzt neu an
      for (const { target: el, isIntersecting } of entries) {
        if (isIntersecting) {
          near.add(el);
          if (!filled(el)) show(el, () => near.has(el));
          if (tile && !filled(el)) soon.add(el.dataset.photo); // Adressen aller nahen Kacheln in einem Aufruf
          continue;
        }
        near.delete(el);
        if (el.isConnected) el.replaceChildren(); // weit weg: Arbeitsspeicher freigeben
        else io.unobserve(el);
      }
    }, { root: scroll, rootMargin: tile ? `${TILE_AHEAD}px 0px` : `${ABOVE}px 0px ${BELOW}px` }));
    return all.get(scroll);
  }
  function watch(el, box) {
    const scroll = (box || el).closest('.scroll');
    if (!scroll || near.has(el)) { show(el); return; }
    const tile = isTile(el);
    if ((tile ? thumbs : urls).has(el.dataset.photo)) show(el); else if (!tile) soon.add(el.dataset.photo);
    watcher(scroll, tile).observe(el);
  }

  // Räumt iOS die Bilder im Hintergrund aus dem Arbeitsspeicher, noch einmal vom Gerät holen
  document.addEventListener('error', (e) => {
    const el = e.target.closest?.('[data-photo]');
    if (!el || el.dataset.retried) return;
    el.dataset.retried = '1';
    if (urls.get(el.dataset.photo) === e.target.src) urls.delete(el.dataset.photo);
    if (thumbs.get(el.dataset.photo) === e.target.src) dropThumb(el.dataset.photo);
    el.replaceChildren();
    show(el);
  }, true);

  return {
    // Alle Bilder unterhalb von el einsetzen, auch solche, die vorher nicht geladen werden konnten
    // box: wo el gleich eingehängt wird, wenn es noch nicht im Dokument steht
    fill(el, box) {
      for (const x of el.querySelectorAll('[data-photo]')) {
        if (filled(x)) continue;
        if ('lazy' in x.dataset) watch(x, box); else show(x);
      }
    },
    // Ein Tab wird wieder sichtbar: neu prüfen, welche Bilder gebraucht werden
    wake(scroll) {
      for (const x of scroll.querySelectorAll('[data-lazy]')) { const io = watcher(scroll, isTile(x)); io.unobserve(x); io.observe(x); }
    },
    get, // Adresse, wenn das Bild bereitliegt, sonst ein Versprechen darauf
    async prefetch(paths) { for (const p of paths) await get(p); },
    // Gerade aufgenommenes Foto: liegt schon vor, kein Download nötig
    async put(path, blob) {
      if (!path || !blob) return;
      keep(path, URL.createObjectURL(blob));
      save(await store(), path, blob);
    },
    // Gelöschtes Foto sofort vom Gerät nehmen
    async drop(path) {
      gone.add(path);
      const url = urls.get(path);
      urls.delete(path);
      dropThumb(path);
      links.delete(path);
      soon.delete(path);
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
      try { await (await store())?.delete(key(path)); } catch { /* prune() räumt beim nächsten Abgleich auf */ }
    },
    // Nur diese Fotos behalten, alle anderen vom Gerät löschen
    async prune(paths) {
      const valid = new Set(paths.map(key));
      for (const [p, u] of urls) if (!valid.has(key(p))) { urls.delete(p); URL.revokeObjectURL(u); }
      for (const p of [...thumbs.keys()]) if (!valid.has(key(p))) dropThumb(p);
      const c = await store();
      for (const req of (await c?.keys()) || []) if (!valid.has(req.url)) await c.delete(req);
    },
    async clear() {
      round++;
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
      for (const p of [...thumbs.keys()]) dropThumb(p);
      links.clear();
      soon.clear();
      try { await window.caches?.delete(STORE); } catch { /* egal */ }
    },
  };
}
