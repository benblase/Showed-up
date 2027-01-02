// Strava-Verlauf übernehmen: liest den eigenen Datenexport (ZIP oder activities.csv) nur auf dem Gerät.
// Gespeichert werden Sportart, Zeit und Distanz. Titel, Texte, Fotos und GPS-Strecken bleiben in der Datei.
// Übernommene Trainings tragen details.import (Zeitpunkt des Imports): daran hängen Rückgängig und „nicht im Feed“.
import { ICON, sportIcon } from './icons.js?v=57';
import { SPORT_GROUPS, sportById } from './sports.js?v=57';

const MAX_CSV = 200e6;
const fail = (msg) => { throw new Error(msg); };
const NOT_STRAVA = 'In dieser Datei sind keine Strava-Aktivitäten. Nimm die ZIP-Datei aus der Mail von Strava.';

// ---------- ZIP ----------
// Nur das Inhaltsverzeichnis und die Tabelle lesen: der Export kann mehrere Gigabyte groß sein
const view = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());
async function zipEntries(file) {
  const tailAt = Math.max(0, file.size - 65557);
  const tail = await view(file, tailAt, file.size);
  let at = tail.byteLength - 22;
  while (at >= 0 && tail.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) fail('Die ZIP-Datei ist unvollständig. Lade sie noch einmal herunter.');
  let size = tail.getUint32(at + 12, true);
  let start = tail.getUint32(at + 16, true);
  if ((start === 0xffffffff || size === 0xffffffff || tail.getUint16(at + 10, true) === 0xffff) && at >= 20 && tail.getUint32(at - 20, true) === 0x07064b50) { // ZIP64
    const pos = Number(tail.getBigUint64(at - 12, true));
    const big = await view(file, pos, pos + 56);
    size = Number(big.getBigUint64(40, true));
    start = Number(big.getBigUint64(48, true));
  }
  const dir = await view(file, start, start + size);
  const text = new TextDecoder();
  const out = [];
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const [n, x, c] = [28, 30, 32].map((o) => dir.getUint16(p + o, true));
    const e = { name: text.decode(new Uint8Array(dir.buffer, p + 46, n)), method: dir.getUint16(p + 10, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), at: dir.getUint32(p + 42, true) };
    for (let q = p + 46 + n; q + 4 <= p + 46 + n + x;) { // ZIP64-Angaben stehen nur für die Felder da, die überlaufen
      const len = dir.getUint16(q + 2, true);
      if (dir.getUint16(q, true) === 1) {
        let o = q + 4;
        for (const k of ['size', 'packed', 'at']) if (e[k] === 0xffffffff) { e[k] = Number(dir.getBigUint64(o, true)); o += 8; }
      }
      q += 4 + len;
    }
    out.push(e);
    p += 46 + n + x + c;
  }
  return out;
}
async function unzip(file, e) {
  const head = await view(file, e.at, e.at + 30);
  const from = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = file.slice(from, from + e.packed);
  if (e.method === 0) return data.text();
  if (e.method !== 8 || typeof DecompressionStream === 'undefined') fail('Dein Gerät kann die ZIP-Datei nicht öffnen. Entpacke sie und wähle die Datei activities.csv.');
  return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

// ---------- Tabelle ----------
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const first = text.slice(i, (text.indexOf('\n', i) + 1 || text.length + 1) - 1);
  const sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const n = text.length;
  while (i < n) {
    let cell = '';
    if (text[i] === '"') {
      for (i++; i < n;) {
        const q = text.indexOf('"', i);
        if (q < 0) { cell += text.slice(i); i = n; break; }
        cell += text.slice(i, q);
        i = q + 1;
        if (text[i] !== '"') break;
        cell += '"';
        i++;
      }
    }
    let e = i;
    while (e < n && text[e] !== sep && text[e] !== '\n' && text[e] !== '\r') e++;
    row.push(cell + text.slice(i, e));
    i = e;
    if (text[i] === sep) { i++; if (i < n && text[i] !== '\n' && text[i] !== '\r') continue; row.push(''); }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    rows.push(row);
    row = [];
  }
  return rows;
}
const plain = (t) => t.normalize('NFD').replace(/ß/g, 'ss').toLowerCase().replace(/[^a-z]/g, '');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
const MONTH = { may: 4, oct: 9, dec: 11, mrz: 2, ...Object.fromEntries(MONTHS.map((m, i) => [m, i])) };
// Die Zeiten im Export sind UTC. Englisch: „Aug 24, 2024, 10:47:26 AM“, Deutsch: „04.09.2019, 15:39:30“
export function parseDate(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  const clock = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))? ?([AP]M)?/i);
  if (!clock) return null;
  let h = Number(clock[1]);
  if (clock[4]) h = (h % 12) + (/p/i.test(clock[4]) ? 12 : 0);
  const day = t.slice(0, clock.index);
  let m;
  let ymd;
  if ((m = day.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) ymd = [m[1], m[2] - 1, m[3]];
  else if ((m = day.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/))) ymd = [m[3], m[2] - 1, m[1]];
  else if ((m = day.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/))) ymd = clock[4] ? [m[3], m[1] - 1, m[2]] : [m[3], m[2] - 1, m[1]];
  else if ((m = day.match(/(\p{L}{3,})\.? (\d{1,2}),? (\d{4})/u))) ymd = [m[3], MONTH[plain(m[1]).slice(0, 3)], m[2]];
  else if ((m = day.match(/(\d{1,2})\.? (\p{L}{3,})\.? (\d{4})/u))) ymd = [m[3], MONTH[plain(m[2]).slice(0, 3)], m[1]];
  if (!ymd || !(ymd[1] >= 0 && ymd[1] < 12)) return null;
  const at = Date.UTC(ymd[0], ymd[1], ymd[2], h, clock[2], clock[3] || 0);
  return at >= Date.UTC(2000, 0, 2) && at < Date.now() + 864e5 ? at : null;
}
// „1,450“, „5.01“, „5,01“, „10234.5“, „1.234,5“
export function parseNum(s = '') {
  let t = s.trim();
  const [c, d] = [t.lastIndexOf(','), t.lastIndexOf('.')];
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  return t && Number.isFinite(Number(t)) ? Math.max(0, Number(t)) : 0;
}
// Spalten über ihre Lage finden, denn die Überschriften sind übersetzt: Nummer, Datum, Titel, Art, Text, Dauer, Distanz.
// Dauer und Distanz stehen weiter hinten noch einmal, dort in Sekunden und Metern, die Zeit in Bewegung dazwischen.
const [ID, DATE, TYPE, TIME, DIST] = [0, 1, 3, 5, 6];
function readRows(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head || head.length < 7) return null;
  const named = (i) => head.findIndex((h, j) => j > i && h.trim() === head[i].trim());
  const [time, meters] = [named(TIME), named(DIST)];
  const own = rows.filter((r) => r.length >= 7 && /^\d+$/.test(r[ID].trim()) && r[TYPE].trim());
  if (!own.length) return null;
  const items = [];
  const seen = new Set();
  for (const r of own) {
    const at = parseDate(r[DATE]);
    const id = r[ID].trim();
    if (at === null || seen.has(id)) continue;
    seen.add(id);
    const total = parseNum(r[time > 0 ? time : TIME]) || parseNum(r[TIME]);
    const moving = time > 0 && meters === time + 2 ? parseNum(r[time + 1]) : 0;
    const shown = parseNum(r[DIST]);
    const km = meters > 0 ? parseNum(r[meters]) / 1000 : /schwimm|swim/i.test(r[TYPE]) && shown >= 50 ? shown / 1000 : shown;
    items.push({ ref: id, at, type: r[TYPE].trim(), total: total / 60, moving: moving <= total ? moving / 60 : 0, km });
  }
  return { items, unread: own.length - seen.size };
}
export async function readExport(file) {
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  let found = null;
  if (magic[0] === 0x50 && magic[1] === 0x4b) {
    // Auch der Dateiname kann übersetzt sein: erst die passende, sonst jede Tabelle im Hauptordner versuchen
    const rank = (e) => (/(^|\/)a[ck]ti[^/]*\.csv$/i.test(e.name) ? 0 : 1);
    const tables = (await zipEntries(file)).filter((e) => /^([^/]+\/)?[^/]+\.csv$/i.test(e.name) && !e.name.startsWith('__MACOSX') && e.size < MAX_CSV).sort((a, b) => rank(a) - rank(b));
    for (const e of tables) if ((found = readRows(await unzip(file, e)))) break;
  } else if (file.size < MAX_CSV) found = readRows(await file.text());
  if (!found) fail(NOT_STRAVA);
  if (!found.items.length) fail('Das Datumsformat ist unbekannt. Stell Strava auf Deutsch oder Englisch und fordere die Datei neu an.');
  return found;
}

// ---------- Sportarten ----------
// Englische und deutsche Namen aus dem Export, nur Buchstaben. Unbekanntes landet bei „Sonstiges“, ändern kann man alles in der Vorschau.
const TYPES = Object.entries({
  gym: 'weighttraining gewichtstraining krafttraining',
  run: 'run lauf laufen', treadmill: 'virtualrun virtuellerlauf', trail: 'trailrun traillauf',
  walk: 'walk spaziergang gehen', hike: 'hike wandern wanderung snowshoe schneeschuhwanderung schneeschuhwandern',
  bike: 'ride radfahrt gravelride gravelfahrt velomobile velomobil handcycle handbikefahrt',
  mtb: 'mountainbikeride mountainbikefahrt', indoorbike: 'virtualride virtuelleradfahrt virtuellefahrt',
  ebike: 'ebikeride ebikeradfahrt ebikefahrt emountainbikeride emountainbikefahrt',
  swim: 'swim schwimmen', rowing: 'rowing rudern', ergometer: 'virtualrow virtualrowing virtuellesrudern',
  kayak: 'kayaking kajakfahren kajak canoeing canoe kanu kanufahren', sup: 'standuppaddling stehpaddeln',
  surf: 'surfing surfen', kitesurf: 'kitesurf kitesurfing kitesurfen', windsurf: 'windsurf windsurfing windsurfen', sailing: 'sail sailing segeln',
  snow: 'alpineski skialpin', snowboard: 'snowboard snowboarden', crosscountry: 'nordicski skinordisch skinordischskating klassischesskinordisch langlauf rollerski rollski',
  skitour: 'backcountryski tourenskilauf skitour', iceskate: 'iceskate eislaufen eislauf',
  elliptical: 'elliptical elliptisch crosstrainer ellipsentrainer', stairmaster: 'stairstepper stufenstepper',
  hiit: 'hiit highintensityintervaltraining', crossfit: 'crossfit', functional: 'hybridracing', mobility: 'physicaltherapy physiotherapie physiotherapy',
  yoga: 'yoga', pilates: 'pilates', golf: 'golf', dance: 'dance tanzen', climb: 'rockclimbing rockclimb klettern',
  tennis: 'tennis', tabletennis: 'tabletennis tischtennis', padel: 'padel', badminton: 'badminton', squash: 'squash',
  soccer: 'soccer footballsoccer fussball', basketball: 'basketball', volleyball: 'volleyball',
  inline: 'inlineskate inlineskaten', skateboard: 'skateboard skateboarden',
}).reduce((m, [id, names]) => { for (const n of names.split(' ')) m.set(n, id); return m; }, new Map());
export const sportOf = (type) => TYPES.get(plain(type)) || 'other';
const isKnown = (type) => TYPES.has(plain(type));

// ---------- Abgleich ----------
// Gleiche Familie, zum Beispiel Joggen und Trailrunning: so wird dasselbe Training oft verschieden eingetragen
const FAMILY = ['studio', 'foot', 'bikes', 'mind', 'winter'];
const alike = (a, b) => a === b || (sportById(a).group === sportById(b).group && FAMILY.includes(sportById(a).group));
const day = (t) => { const x = new Date(t); return x.getFullYear() * 400 + x.getMonth() * 32 + x.getDate(); };
function overlaps(a, b) { // mindestens die Hälfte des kürzeren Trainings
  const both = Math.min(a.end, b.end) - Math.max(a.at, b.at);
  return both > 0 && both * 2 >= Math.min(a.end - a.at, b.end - b.at);
}
// Mit Distanz zählt die Zeit in Bewegung wie bei Strava, sonst die ganze Dauer. Vergessene Aufzeichnungen enden nach 24 Stunden.
function minutes(x, sport) {
  const m = sportById(sport).fields.includes('distance') && x.moving ? x.moving : x.total > 1439 && x.moving ? x.moving : x.total;
  return Math.min(1439, Math.round(m));
}
// choice: { Strava-Art: Sport-id, '' = nicht übernehmen }. mine: eigene Trainings, die schon in der App sind
export function planImport(items, choice, mine) {
  const ids = new Set(mine.map((s) => s.id));
  const byDay = new Map();
  for (const s of mine) {
    if (!s.ended_at || s.sport === 'steps') continue; // Schritte zählen den ganzen Tag, kein einzelnes Training
    const x = { id: s.id, at: Date.parse(s.started_at), end: Date.parse(s.ended_at), sport: s.sport, clock: !s.details?.no_clock };
    const k = day(x.at);
    if (byDay.has(k)) byDay.get(k).push(x); else byDay.set(k, [x]);
  }
  const old = (x) => byDay.get(day(x.at)) || [];
  const near = (x) => [...new Set([x.at - 864e5, x.at, x.at + 864e5].map(day))].flatMap((k) => byDay.get(k) || []);
  let known = 0;
  const used = new Set();
  let rest = [];
  for (const i of items) {
    const sport = choice[i.type];
    if (!sport) continue;
    if (ids.has(i.id)) { known++; used.add(i.id); continue; }
    const mins = minutes(i, sport);
    rest.push({ ...i, sport, mins, end: i.at + mins * 60000 });
  }
  // 1) Überschneidung mit einem Training in der App
  rest = rest.filter((x) => {
    const hits = near(x).filter((o) => o.clock && overlaps(x, o));
    hits.forEach((o) => used.add(o.id));
    if (hits.length) known++;
    return !hits.length;
  });
  // 2) Gleicher Tag und gleicher Sport, aber andere oder keine Uhrzeit: je Eintrag in der App höchstens eins
  rest = rest.filter((x) => {
    const hit = old(x).find((o) => !used.has(o.id) && (alike(o.sport, x.sport) || o.sport === 'open'));
    if (hit) { used.add(hit.id); known++; }
    return !hit;
  });
  // 3) Zweimal aufgezeichnet, etwa mit Uhr und Handy: die Aufzeichnung mit mehr Kilometern bleibt
  const fresh = [];
  for (const x of rest.sort((a, b) => a.at - b.at)) {
    const i = fresh.findLastIndex((o, j) => j >= fresh.length - 5 && alike(o.sport, x.sport) && overlaps(x, o));
    if (i < 0) { fresh.push(x); continue; }
    known++;
    if (x.km > fresh[i].km) fresh[i] = x;
  }
  const active = new Set(mine.map((s) => day(Date.parse(s.started_at))));
  const days = new Set(fresh.map((x) => day(x.at)).filter((d) => !active.has(d)));
  return { fresh, known, days: days.size };
}
// Feste id aus Person und Strava-Nummer: dieselbe Aktivität kann nie zweimal gespeichert werden
export async function withIds(items, userId) {
  const text = new TextEncoder();
  return Promise.all(items.map(async (x) => {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(`strava ${userId} ${x.ref}`))).slice(0, 16);
    h[6] = (h[6] & 15) | 128;
    h[8] = (h[8] & 63) | 128;
    const s = [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
    return { ...x, id: [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-') };
  }));
}
export const toRows = (fresh, userId, tag) => fresh.map((x) => ({
  id: x.id, user_id: userId, started_at: new Date(x.at).toISOString(), ended_at: new Date(x.end).toISOString(), sport: x.sport,
  details: { import: tag, ...(x.km >= 0.05 && sportById(x.sport).fields.includes('distance') ? { distance_km: Math.round(x.km * 10) / 10 } : {}) },
}));
// Frühere Importe, neueste zuerst: [{ tag, n }]
export function importsIn(mine) {
  const m = new Map();
  for (const s of mine) if (s.details?.import) m.set(s.details.import, (m.get(s.details.import) || 0) + 1);
  return [...m].map(([tag, n]) => ({ tag, n })).sort((a, b) => (a.tag < b.tag ? 1 : -1));
}
export const startChoice = (items) => Object.fromEntries(items.map((x) => [x.type, sportOf(x.type)]));

// ---------- Ansicht ----------
const count = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const trainings = (n) => `${count(n)} ${n === 1 ? 'Training' : 'Trainings'}`;
const options = (sport) => `<option value="">Nicht übernehmen</option>${SPORT_GROUPS.map((g) => `<optgroup label="${g.label}">${g.sports.filter((s) => !s.noTime).map((s) => `<option value="${s.id}" ${s.id === sport ? 'selected' : ''}>${s.label}</option>`).join('')}</optgroup>`).join('')}`;
// page: { reading, data: { items, unread }, choice }
export function stravaView(page, mine, { esc, metric, fmtDate }) {
  if (page.data) return preview(page, mine, { esc, metric });
  const done = importsIn(mine);
  const history = done.length ? `<h3 class="section">Übernommen</h3><section class="card list">${done.map(({ tag, n }) => {
    const at = new Date(tag);
    return `<div class="row"><span>${trainings(n)}<small>${Number.isNaN(Number(at)) ? '' : fmtDate(at, { day: 'numeric', month: 'long', year: 'numeric' })}</small></span><button class="btn ghost danger sm" data-action="strava-undo" data-tag="${esc(tag)}">Rückgängig</button></div>`;
  }).join('')}</section>` : '';
  return `<section class="card strava-how"><h2>So geht’s</h2><ol>
      <li><span>Öffne dein <a href="https://www.strava.com/account" target="_blank" rel="noopener">Strava-Konto im Browser</a>, in der Strava-App geht es nicht.</span></li>
      <li><span>Lass dir dort deine Kontodaten herunterladen („Download your account“). Nicht löschen, nur herunterladen.</span></li>
      <li><span>Nach ein paar Stunden kommt eine Mail. Lade die Datei und wähle sie hier aus.</span></li></ol>
      <label class="btn primary block ${page.reading ? 'busy' : ''}">${page.reading ? 'Liest …' : 'Datei auswählen'}<input type="file" accept=".zip,.csv,application/zip,text/csv" data-action="pick-strava" ${page.reading ? 'disabled' : ''} hidden></label>
    </section>${history}`;
}
function preview({ data, choice }, mine, { esc, metric }) {
  const { fresh, known, days } = planImport(data.items, choice, mine);
  const years = fresh.map((x) => new Date(x.at).getFullYear());
  const [a, b] = [Math.min(...years), Math.max(...years)];
  const n = new Map();
  for (const x of data.items) n.set(x.type, (n.get(x.type) || 0) + 1);
  const rows = [...n].sort((x, y) => y[1] - x[1]).map(([type, c]) => `<label class="row ${choice[type] ? '' : 'off'}"><i class="sicon">${sportIcon(choice[type] || sportOf(type))}</i>
      <span>${choice[type] ? sportById(choice[type]).label : 'Nicht übernehmen'}<small>${esc(type)}${isKnown(type) ? '' : ', bitte prüfen'}</small></span><b>${count(c)}${ICON.down}</b>
      <select data-strava="${esc(type)}" aria-label="Sportart für ${esc(type)}">${options(choice[type])}</select></label>`);
  const notes = [known ? `${trainings(known)} schon in der App oder doppelt` : '', data.unread ? `${trainings(data.unread)} nicht lesbar` : ''].filter(Boolean);
  return `<section class="card metrics trio">${metric('Neue Trainings', count(fresh.length))}${metric('Neue Tage', count(days))}${metric('Zeitraum', fresh.length ? (a === b ? a : `${a}–${b}`) : '–')}</section>
    ${notes.length ? `<section class="card strava-notes">${notes.map((t) => `<p>${t}</p>`).join('')}</section>` : ''}
    <h3 class="section">Sportarten in der Datei</h3><section class="card list strava-types">${rows.join('')}</section>
    <section class="strava-go"><p>Nichts davon erscheint im Feed. Deine Crew sieht die Trainings nur in deinem Profil und deiner Statistik.</p>
      <button class="btn primary block big" data-action="strava-save" ${fresh.length ? '' : 'disabled'}>${fresh.length ? `${trainings(fresh.length)} übernehmen` : 'Nichts Neues dabei'}</button>
      <button class="btn ghost block" data-action="strava-reset">Andere Datei</button></section>`;
}
