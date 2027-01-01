import { createSupabaseApi } from './api.js';
import { createDemoApi } from './demo-api.js';
import { SPORTS, WORKOUTS, MIN_STEPS, sportById, sportName } from './sports.js';

const VERSION = '1.5.1';
const ME_COLOR = '#7A66E6';
const OTHER_COLORS = ['#E0644A', '#2E9C8F', '#C98A2B'];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const cfg = window.SHOWED_UP_CONFIG || {};
const DEMO = cfg.demo === true || new URLSearchParams(location.search).has('demo');
const configured = Boolean(cfg.url && cfg.anonKey && !cfg.url.startsWith('DEINE'));
const api = DEMO ? createDemoApi() : configured ? createSupabaseApi(cfg) : null;

const state = {
  ready: false, user: null, profiles: [], sessions: [], photoUrls: {}, photoUrlsAt: 0, rev: 0,
  tab: 'home', busy: false, loadError: null, feedCount: 40,
};
const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');
let form = null; // Zustand des offenen Abschluss-Overlays

// ---------- Hilfsfunktionen ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const startOfWeek = (d) => { const x = startOfDay(d); return addDays(x, -((x.getDay() + 6) % 7)); };
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const fmtTime = (d) => { const x = new Date(d); return `${pad(x.getHours())}:${pad(x.getMinutes())}`; };
const minutesBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 60000);
const minutesOf = (s) => (s.ended_at ? Math.max(0, minutesBetween(s.started_at, s.ended_at)) : 0);
// Importierte Trainings haben keine Uhrzeit (details.no_clock) und meist keine Dauer.
// Zeitwerte zeigen wir nur, wenn sie für die Mehrheit der Sessions bekannt sind.
const timed = (list) => list.filter((s) => minutesOf(s) > 0);
const timeKnown = (list) => {
  const n = list.filter((s) => !sportById(s.sport).noTime).length; // Schritte haben nie eine Dauer
  return n > 0 && timed(list).length * 2 >= n;
};
const fmtDur = (min) => (min < 60 ? `${min} min` : min >= 600 ? `${Math.round(min / 60)} h` : `${Math.floor(min / 60)} h ${pad(min % 60)} min`);
const fmtClock = (sec) => `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
const fmtKm = (n) => `${String(Math.round(n * 10) / 10).replace('.', ',')} km`;
const fmtSteps = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');
const stepsOf = (s) => Number(s.details?.steps) || 0;
const fmtLongDate = (d) => new Date(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const isoWeek = (d) => {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7));
  return Math.ceil(((x - Date.UTC(x.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
};
function dayLabel(key) {
  if (key === dayKey(new Date())) return 'Heute';
  if (key === dayKey(addDays(new Date(), -1))) return 'Gestern';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

function toast(msg, isError = false) {
  $toast.textContent = msg;
  $toast.className = `show${isError ? ' error' : ''}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $toast.className = ''; }, 3200);
}
function errMsg(e) {
  const m = e?.message || String(e);
  if (/one_active_session|duplicate key/i.test(m)) return 'Es läuft bereits eine Session.';
  if (/column .*(sport|details)|schema cache/i.test(m)) return 'Datenbank veraltet: supabase/setup.sql bitte prüfen.';
  if (/permission denied|JWT/i.test(m)) return 'Die Anmeldung konnte nicht erneuert werden. Bitte später erneut versuchen.';
  if (/fetch|NetworkError|Load failed/i.test(m)) return 'Keine Verbindung. Bitte später erneut versuchen.';
  return m;
}

// ---------- Auswertungen ----------
// Zeitpunkt und Kalendertag je Session nur einmal berechnen (die Statistik läuft oft über alle Sessions)
const timeCache = new WeakMap();
function whenOf(s) {
  let w = timeCache.get(s);
  if (!w || w.iso !== s.started_at) { w = { iso: s.started_at, t: Date.parse(s.started_at), day: dayKey(s.started_at) }; timeCache.set(s, w); }
  return w;
}
const me = () => state.profiles.find((p) => p.id === state.user?.id);
function colorOf(id) {
  if (id === state.user?.id) return ME_COLOR;
  const others = state.profiles.filter((p) => p.id !== state.user?.id);
  return OTHER_COLORS[Math.max(0, others.findIndex((p) => p.id === id)) % OTHER_COLORS.length];
}
const nameOf = (id) => state.profiles.find((p) => p.id === id)?.display_name || 'Unbekannt';
const activeOf = (id) => state.sessions.find((s) => s.user_id === id && !s.ended_at);

function recentSports(userId) {
  const out = [];
  for (const s of state.sessions) {
    if (s.user_id !== userId || !s.ended_at || !SPORTS.some((x) => x.id === s.sport) || out.includes(s.sport)) continue;
    out.push(s.sport);
    if (out.length === 5) break;
  }
  return out;
}
function daysShowed(userId, from, to) {
  const set = new Set();
  for (const s of state.sessions) {
    if (s.user_id !== userId) continue;
    const { t, day } = whenOf(s);
    if (t >= from && t < to) set.add(day);
  }
  return set;
}
// Trainings am selben Tag können als eine Session zählen: dann tragen sie denselben Schlüssel
// (details.group). Jedes Training bleibt ein eigener Eintrag, damit die Zeit pro Sportart stimmt.
const groupKey = (s) => s.details?.group || s.id;
const countSessions = (list) => new Set(list.map(groupKey)).size;
const groupOf = (s) => state.sessions.filter((x) => x.id !== s.id && x.user_id === s.user_id && groupKey(x) === groupKey(s));
// Andere Sessions desselben Tages, je Gruppe eine Liste ihrer Trainings, früheste zuerst
function groupsOn(userId, day, exceptKey) {
  const m = new Map();
  for (const s of state.sessions) {
    const key = groupKey(s);
    if (s.user_id !== userId || !s.ended_at || key === exceptKey || whenOf(s).day !== day) continue;
    m.set(key, [s, ...(m.get(key) || [])]);
  }
  return [...m.values()].sort((a, b) => whenOf(a[0]).t - whenOf(b[0]).t);
}
async function setGroup(list, group) {
  for (const s of list) {
    putSession(await api.updateSession(s, { startedAt: s.started_at, endedAt: s.ended_at, sport: s.sport, details: { ...s.details, group }, note: s.note }));
  }
}
function sessionsIn(userId, from, to) {
  return countSessions(state.sessions.filter((s) => s.user_id === userId && whenOf(s).t >= from && whenOf(s).t < to));
}
function sessionsPerDay(userId, from, to) {
  const m = {};
  for (const s of state.sessions) {
    if (s.user_id !== userId) continue;
    const { t, day } = whenOf(s);
    if (t >= from && t < to) (m[day] ||= new Set()).add(groupKey(s));
  }
  return Object.fromEntries(Object.entries(m).map(([day, set]) => [day, set.size]));
}
// Der wievielte aktive Tag des Jahres es war, und die wievielte Session an diesem Tag
const roundCache = new WeakMap();
function roundOf(s) {
  let rounds = roundCache.get(state.sessions);
  if (!rounds) {
    rounds = new Map();
    const seen = {};
    for (const x of [...state.sessions].sort((a, b) => whenOf(a).t - whenOf(b).t)) {
      const { day } = whenOf(x);
      const u = (seen[x.user_id + day.slice(0, 4)] ||= { days: 0, day: null, keys: [] });
      if (u.day !== day) { u.days++; u.day = day; u.keys = []; }
      if (!u.keys.includes(groupKey(x))) u.keys.push(groupKey(x));
      rounds.set(x.id, { day: u.days, nth: u.keys.indexOf(groupKey(x)) + 1 });
    }
    roundCache.set(state.sessions, rounds);
  }
  return rounds.get(s.id);
}
function detailLine(s) {
  const d = s.details || {};
  const sp = sportById(s.sport);
  const parts = [];
  if (d.variant) parts.push(d.variant);
  if (d.workout?.length) parts.push(d.workout.join(', '));
  const km = Number(d.distance_km);
  if (km > 0) {
    parts.push(fmtKm(km));
    const mins = minutesOf(s);
    if (sp.pace && mins) { const p = mins / km; parts.push(`${Math.floor(p)}:${pad(Math.round((p % 1) * 60))} min/km`); }
    if (sp.speed && mins) parts.push(`${String(Math.round((km / (mins / 60)) * 10) / 10).replace('.', ',')} km/h`);
  }
  return parts.join(', ');
}

// ---------- Icons ----------
const ICON = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  feed: '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="9" cy="9.5" r="1.8"/><path d="m20.5 15-4.5-4.5-9 9"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>',
};

// ---------- Ansichten ----------
// Das Gerüst (Scrollbereich und untere Leiste) bleibt stehen, neu gezeichnet wird nur, was sich geändert hat.
const drawn = new WeakMap();
function draw(el, html) {
  if (drawn.get(el) === html) return;
  drawn.set(el, html);
  el.innerHTML = html;
}
function drawPlain(html) {
  if (document.getElementById('view') || drawn.get($app) !== html) { drawn.set($app, html); $app.innerHTML = html; }
}
const scrollTop = () => { const el = document.getElementById('scroll'); if (el) el.scrollTop = 0; };
function render() {
  if (!api) { drawPlain(setupView()); return; }
  if (!state.ready) { drawPlain('<div class="center"><div class="logo-big">Showed Up</div></div>'); return; }
  if (!state.user) { drawPlain(loginView()); return; }
  if (!document.getElementById('view')) {
    drawn.delete($app);
    $app.innerHTML = '<div class="scroll" id="scroll"><div id="view"></div></div><nav class="tabbar" id="tabbar"></nav>';
  }
  const views = { home: homeView, feed: feedView, stats: statsView, profile: profileView };
  const active = activeOf(state.user.id);
  const tab = (id, label, icon) => `<button class="${state.tab === id ? 'on' : ''}" data-action="tab" data-tab="${id}">${icon}<span>${label}</span></button>`;
  draw(document.getElementById('view'), `
    ${api.demo ? '<div class="demo-banner">Demo mit Beispieldaten, gespeichert nur auf diesem Gerät</div>' : ''}
    <header class="top">
      <div class="wordmark">Showed Up</div>
      <button class="icon-btn" data-action="refresh" aria-label="Aktualisieren">${ICON.refresh}</button>
    </header>
    <main class="content">${state.loadError ? `<div class="card error-card">${esc(state.loadError)}</div>` : ''}${views[state.tab]()}</main>`);
  draw(document.getElementById('tabbar'), `
      ${tab('home', 'Heute', ICON.home)}${tab('feed', 'Feed', ICON.feed)}
      <button class="tab-start ${active ? 'live' : ''}" data-action="${active ? 'finish' : 'start'}" aria-label="${active ? 'Session beenden' : 'Session starten'}">
        <span class="fab">${active ? ICON.stop : ICON.play}</span><span>${active ? 'Beenden' : 'Start'}</span></button>
      ${tab('stats', 'Statistik', ICON.chart)}${tab('profile', 'Profil', ICON.user)}`);
  tick();
}

function setupView() {
  return `<div class="auth">
    <div class="logo-big">Showed Up</div>
    <div class="card">
      <h2>Noch nicht verbunden</h2>
      <p class="muted">In <code>config.js</code> fehlen die Supabase-Zugangsdaten. Die Schritte stehen in der <code>README.md</code>.</p>
      <a class="btn primary block" href="?demo">Demo ausprobieren</a>
    </div></div>`;
}

// Login: beim ersten Mal legt man sein Passwort fest, danach bleibt das iPhone angemeldet.
function loginView() {
  return `<div class="auth">
    <div class="logo-big">Showed Up</div>
    ${state.loadError ? `<div class="card error-card">${esc(state.loadError)}</div>` : ''}
    <form class="card" data-form="login">
      <label>E-Mail<input name="email" type="email" required autocomplete="username" autocapitalize="none" inputmode="email"></label>
      <label>Passwort<input name="password" type="password" required minlength="8" maxlength="72" autocomplete="current-password" placeholder="Beim ersten Mal selbst festlegen"></label>
      <button class="btn primary block">Anmelden</button>
    </form></div>`;
}

// Zahl mit Einheit: Zahl kräftig, Einheit leise
const stat = (value, unit) => `<span class="stat"><b>${value}</b><small>${unit}</small></span>`;
const dec1 = (n) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
const hoursOf = (mins) => (mins >= 600 ? String(Math.round(mins / 60)) : dec1(mins / 60));

function homeView() {
  const my = me();
  const uid = state.user.id;
  const active = activeOf(uid);
  const now = new Date();
  const today = dayKey(now);
  const ws = startOfWeek(now);
  const perDay = sessionsPerDay(uid, ws, addDays(ws, 7));
  const n = Object.keys(perDay).length; // aktive Tage
  const goal = Math.min(7, my?.weekly_goal || 3);

  // Wochenring um den Check-in-Knopf
  const R = 108;
  const C = 2 * Math.PI * R;
  const prog = Math.min(1, n / goal);
  const ring = `<svg class="ring" viewBox="0 0 240 240" aria-hidden="true">
    <circle class="ring-track" cx="120" cy="120" r="${R}"/>
    <circle class="ring-prog ${n >= goal ? 'full' : ''}" cx="120" cy="120" r="${R}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - prog)).toFixed(1)}"/>
  </svg>`;
  const core = active
    ? `<button class="core live" data-action="finish" aria-label="Session beenden"><span class="core-timer" id="timer" data-start="${active.started_at}">0:00:00</span><span class="core-sub">Beenden</span></button>`
    : `<button class="core" data-action="start" aria-label="Check-in"><span class="core-label">Check-in</span></button>`;
  const caption = active
    ? `${esc(sportName(active.sport))} seit ${fmtTime(active.started_at)} Uhr`
    : `<b>${n}</b> von ${goal} Tagen aktiv`;

  const week = WD.map((w, i) => {
    const k = dayKey(addDays(ws, i));
    const c = perDay[k] || 0;
    return `<div class="wd ${c ? 'hit' : ''} ${k === today ? 'today' : ''}"><span>${w.slice(0, 1)}</span><i>${c > 1 ? c : ''}</i></div>`;
  }).join('');

  const live = state.profiles.filter((p) => p.id !== uid && activeOf(p.id)).map((p) =>
    `<div class="live-pill" style="--c:${colorOf(p.id)}"><span class="avatar sm">${esc(p.display_name.slice(0, 1))}</span>${esc(p.display_name)} trainiert gerade<span class="pulse"></span></div>`).join('');

  return `<div class="greet"><h1>Hallo, ${esc(my?.display_name || '')}</h1><div class="date">${fmtLongDate(now)}</div></div>
    <section class="hero">
      <div class="ring-wrap">${ring}${core}</div>
      <div class="caption">${caption}</div>
      <div class="week">${week}</div>
      <button class="btn ghost cta" data-action="manual">Training nachtragen</button>
    </section>
    ${live}
    ${yearCard(uid)}`;
}

// Jahr: eine Zeile pro Monat, ein Punkt pro Tag
function yearCard(uid) {
  const now = new Date();
  const y = now.getFullYear();
  const y0 = new Date(y, 0, 1);
  const y1 = new Date(y + 1, 0, 1);
  const done = state.sessions.filter((s) => s.user_id === uid && s.ended_at && whenOf(s).t >= y0 && whenOf(s).t < y1);
  const perDay = sessionsPerDay(uid, y0, y1);
  const activeDays = Object.keys(perDay).length;
  const total = Object.values(perDay).reduce((a, b) => a + b, 0);
  const mins = done.reduce((a, s) => a + minutesOf(s), 0);
  const km = done.reduce((a, s) => a + (Number(s.details?.distance_km) || 0), 0);
  const rows = nums(12).map((_, m) => {
    const len = new Date(y, m + 1, 0).getDate();
    const dots = nums(len).map((__, d) => {
      const date = new Date(y, m, d + 1);
      const k = dayKey(date);
      const c = perDay[k] || 0;
      return `<i class="${date > now ? 'f' : c ? 'a' : ''}"></i>`;
    }).join('');
    return `<div class="yr-row"><span>${'JFMAMJJASOND'[m]}</span><div class="dots">${dots}</div></div>`;
  }).join('');
  const line = [
    total > activeDays ? stat(total, 'Sessions') : '', // gleich viele wie Tage: sagt nichts Neues
    mins && timeKnown(done) ? stat(hoursOf(mins), 'Std.') : '',
    km ? stat(km < 10 ? dec1(km) : Math.round(km), 'km') : '',
  ].join('');
  return `<section class="card year">
    <div class="year-top"><h2>${y}</h2><div class="year-total"><b>${activeDays}</b> ${activeDays === 1 ? 'Tag' : 'Tage'} aktiv</div></div>
    ${line ? `<div class="stats-line">${line}</div>` : ''}
    <div class="yr-grid">${rows}</div>
  </section>`;
}

// Feed: Fotos von euch beiden, neueste zuerst
function feedView() {
  const uid = state.user.id;
  const live = state.sessions.filter((s) => !s.ended_at);
  const ended = state.sessions.filter((s) => s.ended_at);
  const done = ended.slice(0, state.feedCount);
  let html = '<div class="feed-top"><h1 class="page-title">Feed</h1><button class="btn ghost sm" data-action="manual">Nachtragen</button></div>';
  html += live.map((s) => `<div class="live-pill" style="--c:${colorOf(s.user_id)}"><span class="avatar sm">${esc(nameOf(s.user_id).slice(0, 1))}</span>${esc(nameOf(s.user_id))} trainiert seit ${fmtTime(s.started_at)} Uhr<span class="pulse"></span></div>`).join('');
  if (!done.length) return `${html}<div class="empty">Noch keine Sessions.</div>`;
  let lastDay = '';
  for (const s of done) {
    const k = whenOf(s).day;
    if (k !== lastDay) { html += `<h3 class="day-head">${dayLabel(k)}</h3>`; lastDay = k; }
    html += postCard(s);
  }
  if (ended.length > done.length) html += '<button class="btn ghost block" data-action="feed-more">Ältere anzeigen</button>';
  return html;
}
// Karte einer Session, im Feed und in den Listen der Statistik
function postCard(s) {
  const uid = state.user.id;
  const url = s.photo_path && state.photoUrls[s.photo_path];
  const d = s.details || {};
  const sp = sportById(s.sport);
  const mins = minutesOf(s);
  const km = Number(d.distance_km) || 0;
  const metrics = mins || !d.no_clock ? [stat(mins >= 60 ? `${Math.floor(mins / 60)}:${pad(mins % 60)}` : mins, mins >= 60 ? 'h' : 'min')] : [];
  if (km) metrics.push(stat(dec1(km), 'km'));
  if (km && mins && sp.pace) { const p = mins / km; metrics.push(stat(`${Math.floor(p)}:${pad(Math.round((p % 1) * 60))}`, '/km')); }
  if (km && mins && sp.speed) metrics.push(stat(dec1(km / (mins / 60)), 'km/h'));
  if (stepsOf(s)) metrics.push(stat(fmtSteps(stepsOf(s)), 'Schritte'));
  const tags = [d.variant, ...(d.workout || [])].filter(Boolean);
  const joined = groupOf(s);
  if (joined.length) tags.push(`Eine Session mit ${joinNames([...new Set(joined.map((x) => sportName(x.sport)))])}`);
  const round = roundOf(s);
  const body = [
    metrics.length ? `<div class="stats-line">${metrics.join('')}</div>` : '',
    tags.length ? `<div class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : '',
    s.note ? `<p class="post-note">${esc(s.note)}</p>` : '',
  ].join('');
  return `<article class="post" style="--c:${colorOf(s.user_id)}">
    <div class="post-round"><b>Tag ${round.day}</b>${round.nth > 1 ? `<span>${round.nth}. Session</span>` : ''}</div>
    <header><span class="avatar">${esc(nameOf(s.user_id).slice(0, 1))}</span>
      <div class="post-who"><b>${esc(nameOf(s.user_id))}</b><span>${esc(sportName(s.sport))}${s.details?.with?.length ? ` mit ${esc(joinNames(s.details.with))}` : ''}</span></div>
      ${d.no_clock ? '' : `<time>${fmtTime(s.started_at)}</time>`}
      ${s.user_id === uid ? `<button class="more-btn" data-action="post-menu" data-id="${s.id}" aria-label="Bearbeiten oder löschen">${ICON.more}</button>` : ''}</header>
    ${url ? `<img class="post-photo" src="${esc(url)}" alt="Foto zur Session" loading="lazy" data-action="photo" data-url="${esc(url)}">` : s.photo_path ? '<div class="post-photo"></div>' : ''}
    ${body ? `<div class="post-body">${body}</div>` : ''}
  </article>`;
}

// Statistik: nur die eigene Leistung. Zeitraum oben = Einheit der Balken, gewechselt wird per Wischen.
function periodOf(range, anchor) {
  const y = anchor.getFullYear();
  if (range === 'week') {
    const from = startOfWeek(anchor);
    const isoYear = addDays(from, 3).getFullYear();
    return { from, to: addDays(from, 7), prevFrom: addDays(from, -7), title: `KW ${isoWeek(from)}${isoYear !== new Date().getFullYear() ? ` ${isoYear}` : ''}`, prevName: 'Vorwoche' };
  }
  if (range === 'month') {
    const m = anchor.getMonth();
    return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1), prevFrom: new Date(y, m - 1, 1), title: anchor.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), prevName: 'Vormonat' };
  }
  return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1), prevFrom: new Date(y - 1, 0, 1), title: String(y), prevName: 'Vorjahr' };
}
// Nachbarzeitraum (-1 davor, 1 danach) oder null, wenn es dort nichts gibt
function neighbour(dir) {
  const range = state.statsRange || 'month';
  const p = periodOf(range, state.statsAnchor || new Date());
  if (dir > 0) return p.to <= new Date() ? p.to : null;
  const uid = state.user.id;
  return state.sessions.some((s) => s.user_id === uid && whenOf(s).t < p.from) ? p.prevFrom : null;
}
function statsPage(range, anchor) {
  const uid = state.user.id;
  const now = new Date();
  const y = anchor.getFullYear();
  const { from, to, prevFrom, title, prevName } = periodOf(range, anchor);
  const inRange = (s, a, b) => s.user_id === uid && s.ended_at && whenOf(s).t >= a && whenOf(s).t < b;
  const mine = state.sessions.filter((s) => inRange(s, from, to));
  const days = daysShowed(uid, from, to).size;
  const count = sessionsIn(uid, from, to);
  const mins = mine.reduce((a, s) => a + minutesOf(s), 0);
  const km = mine.reduce((a, s) => a + (Number(s.details?.distance_km) || 0), 0);
  const steps = mine.reduce((a, s) => a + stepsOf(s), 0);

  // Vergleich mit dem vorherigen Zeitraum (bis zum gleichen Zeitpunkt)
  let delta = '';
  const hasEarlier = state.sessions.some((s) => s.user_id === uid && whenOf(s).t < from);
  if (prevFrom && hasEarlier) {
    const elapsed = Math.min(now, to) - from; // laufender Zeitraum: bis heute vergleichen
    const prevDays = daysShowed(uid, prevFrom, new Date(prevFrom.getTime() + elapsed)).size;
    const d = days - prevDays;
    const art = prevName === 'Vorwoche' ? 'zur' : 'zum';
    delta = `<button class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}" data-action="shift" data-d="-1">${d > 0 ? '+' : ''}${d} ${art} ${prevName}</button>`;
  }

  // Balken: Woche und Monat = Trainingszeit pro Tag, Jahr = aktive Tage pro Monat
  let bars = [];
  let unit;
  if (range === 'year') {
    unit = 'Tage';
    bars = nums(12).map((_, m) => ({
      v: daysShowed(uid, new Date(y, m, 1), new Date(y, m + 1, 1)).size,
      at: new Date(y, m, 1), label: 'JFMAMJJASOND'[m], cur: y === now.getFullYear() && m === now.getMonth(), future: new Date(y, m, 1) > now,
    }));
  } else {
    const byTime = !mine.length || timeKnown(mine);
    unit = byTime ? 'min' : 'Mal';
    const perDay = {};
    for (const s of mine) perDay[whenOf(s).day] = (perDay[whenOf(s).day] || 0) + (byTime ? minutesOf(s) : 1);
    for (let d = new Date(from); d < to; d = addDays(d, 1)) {
      const dn = d.getDate();
      bars.push({
        v: perDay[dayKey(d)] || 0, at: d, hit: dayKey(d) in perDay,
        label: range === 'week' ? WD[(d.getDay() + 6) % 7] : [1, 8, 15, 22, 29].includes(dn) ? String(dn) : '',
        cur: dayKey(d) === dayKey(now), future: d > now,
      });
    }
  }
  const raw = Math.max(1, ...bars.map((b) => b.v));
  const step = unit === 'min' ? (raw > 120 ? 60 : 30) : unit === 'Mal' ? 2 : (raw > 10 ? 10 : 5);
  const top = Math.ceil(raw / step) * step;
  const chart = `<div class="chart chart-${range}">
    <div class="plot" style="--n:${bars.length}" data-action="bar">
      <div class="grid"><span data-v="${top} ${unit}"></span><span data-v="${top / 2}"></span><span data-v="0"></span></div>
      ${bars.map((b) => `<div class="bar ${b.cur ? 'cur' : ''} ${b.future ? 'future' : ''}" ${b.v || b.hit ? `data-at="${dayKey(b.at)}"` : ''}><span style="height:${(b.v / top) * 100}%"></span></div>`).join('')}
    </div>
    <div class="xaxis" style="--n:${bars.length}">${bars.map((b) => `<span class="${b.cur ? 'cur' : ''}">${b.label}</span>`).join('')}</div>
  </div>`;

  const span = `data-from="${dayKey(from)}" data-to="${dayKey(to)}"`;
  const row = (label, value, by = '') => `<button class="row" data-action="list" data-by="${by}" ${span}><span>${label}</span><b>${value}${ICON.next}</b></button>`;
  const summary = [
    row('Sessions', count),
    timeKnown(mine) ? row('Trainingszeit', fmtDur(mins), 'time') : '',
    km ? row('Distanz', fmtKm(km), 'km') : '',
    steps ? row('Schritte', fmtSteps(steps), 'steps') : '',
    timeKnown(mine) ? row('Ø pro Session', fmtDur(Math.round(mins / countSessions(timed(mine)))), 'time') : '',
  ].join('');

  // Sportarten als Tabelle
  const showTime = timeKnown(mine);
  const bySport = {};
  for (const s of mine) { const x = (bySport[s.sport] ||= { keys: new Set(), mins: 0 }); x.keys.add(groupKey(s)); x.mins += minutesOf(s); }
  const sportRows = Object.entries(bySport).sort((a, b) => (showTime ? b[1].mins - a[1].mins : 0) || b[1].keys.size - a[1].keys.size).map(([id, x]) => `<button class="trow" data-action="list" data-sport="${id}" ${span}>
      <span class="tname"><i>${sportById(id).emoji}</i>${esc(sportById(id).label)}</span><span>${x.keys.size}</span>${showTime ? `<span>${sportById(id).noTime ? '' : `${hoursOf(x.mins)} h`}</span>` : ''}${ICON.next}</button>`).join('');

  return `<section class="card">
      <div class="period">
        <button data-action="shift" data-d="-1" aria-label="Zeitraum davor">${ICON.prev}</button>
        <h2>${esc(title)}</h2>
        <button data-action="shift" data-d="1" aria-label="Zeitraum danach" ${to > now ? 'disabled' : ''}>${ICON.next}</button>
      </div>
      <div class="kpi-label">Aktive Tage</div>
      <div class="kpi-main"><button class="kpi" data-action="list" data-by="" ${span} aria-label="${days} aktive Tage, Sessions anzeigen">${days}</button>${delta}</div>
      ${chart}
    </section>
    <section class="card list">${summary}</section>
    ${sportRows ? `<h3 class="section">Sportarten</h3><section class="card list ${showTime ? '' : 'no-time'}">
      <div class="trow thead"><span></span><span>Sessions</span>${showTime ? '<span>Zeit</span>' : ''}<span></span></div>${sportRows}</section>` : ''}`;
}

function statsView() {
  if (state.list) return listView();
  const uid = state.user.id;
  const now = new Date();
  const range = state.statsRange || 'month';
  // Rekorde über alle geladenen Sessions
  const all = state.sessions.filter((s) => s.user_id === uid && s.ended_at);
  const longest = all.reduce((a, s) => (minutesOf(s) > (a ? minutesOf(a) : 0) ? s : a), null);
  const farthest = all.reduce((a, s) => ((Number(s.details?.distance_km) || 0) > (Number(a?.details?.distance_km) || 0) ? s : a), null);
  let best = { v: 0, w: null };
  for (let w = startOfWeek(addDays(now, -7 * 52)); w <= now; w = addDays(w, 7)) {
    const v = daysShowed(uid, w, addDays(w, 7)).size;
    if (v > best.v) best = { v, w };
  }
  const when = (d) => new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  const rec = (label, sub, value, attrs) => `<button class="row" data-action="list" ${attrs}><span>${label}<small>${sub}</small></span><b>${value}${ICON.next}</b></button>`;
  const one = (x) => `data-from="${whenOf(x).day}" data-to="${dayKey(addDays(x.started_at, 1))}" data-id="${x.id}"`;
  const records = [
    longest && rec('Längste Session', `${sportById(longest.sport).label}, ${when(longest.started_at)}`, fmtDur(minutesOf(longest)), one(longest)),
    farthest && Number(farthest.details?.distance_km) > 0 && rec('Weiteste Strecke', `${sportById(farthest.sport).label}, ${when(farthest.started_at)}`, fmtKm(Number(farthest.details.distance_km)), one(farthest)),
    best.w && rec('Beste Woche', `KW ${isoWeek(best.w)}`, `${best.v} ${best.v === 1 ? 'Tag' : 'Tage'}`, `data-from="${dayKey(best.w)}" data-to="${dayKey(addDays(best.w, 7))}"`),
  ].filter(Boolean).join('');

  return `<div class="stats-head"><h1 class="page-title">Statistik</h1></div>
    <div class="seg seg3" role="tablist">
      ${[['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([k, l]) => `<button class="${range === k ? 'on' : ''}" data-action="range" data-range="${k}">${l}</button>`).join('')}
    </div>
    <div class="pager" id="pager">
      <div class="page">${statsPage(range, state.statsAnchor || now)}</div>
    </div>
    ${records ? `<h3 class="section">Rekorde</h3>
    <section class="card list">${records}</section>` : ''}`;
}

// Liste hinter einer Zahl der Statistik: { from, to, sport, by, id, all }, Tage als 'JJJJ-MM-TT', to ausschließlich.
// all = über alle Zeiträume, id = aufgeklappte Session
const dayDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
function spanTitle(from, to) {
  const a = dayDate(from);
  const last = addDays(dayDate(to), -1);
  if (dayKey(last) === from) return a.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  for (const range of ['week', 'month', 'year']) {
    const p = periodOf(range, a);
    if (dayKey(p.from) === from && dayKey(p.to) === to) return p.title;
  }
  const f = (d) => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  return `${f(a)} bis ${f(last)}`;
}
function listItems() {
  const l = state.list;
  const kmOf = (s) => Number(s.details?.distance_km) || 0;
  const out = state.sessions.filter((s) => s.user_id === state.user.id
    && (s.ended_at || !l.sport) && (!l.sport || s.sport === l.sport)
    && (l.all || (whenOf(s).day >= l.from && whenOf(s).day < l.to))
    && (l.by !== 'time' || minutesOf(s)) && (l.by !== 'km' || kmOf(s)) && (l.by !== 'steps' || stepsOf(s)));
  if (l.by === 'time') out.sort((a, b) => minutesOf(b) - minutesOf(a));
  if (l.by === 'km') out.sort((a, b) => kmOf(b) - kmOf(a));
  if (l.by === 'steps') out.sort((a, b) => stepsOf(b) - stepsOf(a));
  return out;
}
function listView() {
  const l = state.list;
  const items = listItems();
  const title = l.sport ? sportById(l.sport).label : l.by === 'time' ? 'Trainingszeit' : l.by === 'km' ? 'Distanz' : l.by === 'steps' ? 'Schritte' : 'Sessions';
  let html = '';
  let month = '';
  for (const s of items) {
    const at = new Date(s.started_at);
    const m = at.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    if (!l.by && m !== month) { html += `${month ? '</section>' : ''}<h3 class="day-head">${m}</h3><section class="card list">`; month = m; }
    const mins = minutesOf(s);
    const km = Number(s.details?.distance_km) || 0;
    const steps = stepsOf(s);
    const value = !s.ended_at ? 'läuft' : l.by === 'steps' ? fmtSteps(steps) : l.by === 'km' || (km && !mins) ? fmtKm(km) : mins ? fmtDur(mins) : steps ? fmtSteps(steps) : '';
    const day = at.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', ...(l.by && l.all ? { year: 'numeric' } : {}) });
    const tags = [s.details?.variant, ...(s.details?.workout || [])].filter(Boolean).join(' · ');
    const open = l.id === s.id;
    html += `<div class="srow"><button class="row" data-action="list-open" data-id="${s.id}" aria-expanded="${open}">
        <span class="tname"><i>${sportById(s.sport).emoji}</i><span>${l.sport ? day : esc(sportById(s.sport).label)}<small>${l.sport ? esc(tags) : day}</small></span></span>
        <b>${value}${ICON.down}</b></button>${open ? postCard(s) : ''}</div>`;
  }
  if (items.length) html = l.by ? `<section class="card list">${html}</section>` : `${html}</section>`;
  return `<div class="list-head"><button class="icon-btn" data-action="list-back" aria-label="Zurück zur Statistik">${ICON.prev}</button>
      <h1 class="page-title">${esc(title)}</h1><b>${l.by ? items.length : countSessions(items)}</b></div>
    <div class="seg seg2" role="tablist">
      <button class="${l.all ? '' : 'on'}" data-action="list-all" data-all="">${esc(spanTitle(l.from, l.to))}</button>
      <button class="${l.all ? 'on' : ''}" data-action="list-all" data-all="1">Alle</button>
    </div>
    ${html || '<div class="empty">Keine Sessions in diesem Zeitraum.</div>'}`;
}

// Wischen: die Nachbarseiten entstehen erst beim Ziehen und folgen dem Finger
let swipe = null;
function swipeStart(e) {
  const pager = e.target.closest('#pager');
  if (!pager || swipe || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  swipe = { pager, id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, on: false };
}
function swipeBegin() {
  const range = state.statsRange || 'month';
  for (const dir of [-1, 1]) {
    const anchor = neighbour(dir);
    swipe[dir] = anchor;
    if (anchor) swipe.pager.insertAdjacentHTML('beforeend', `<div class="page side" style="left:${dir * 100}%">${statsPage(range, anchor)}</div>`);
  }
  swipe.on = true;
}
function swipeMove(e) {
  if (!swipe || swipe.settling || e.pointerId !== swipe.id) return;
  if (!swipe.pager.isConnected) { swipe = null; return; }
  const dx = e.clientX - swipe.x;
  if (!swipe.on) {
    if (Math.abs(e.clientY - swipe.y) > 10 && Math.abs(e.clientY - swipe.y) > Math.abs(dx)) { swipe = null; return; }
    if (Math.abs(dx) < 8) return;
    swipeBegin();
    try { swipe.pager.setPointerCapture(e.pointerId); } catch { /* Finger schon weg */ }
  }
  swipe.dx = swipe[dx < 0 ? 1 : -1] ? dx : dx / 4; // am Ende gibt es nur leicht nach
  swipe.pager.style.transform = `translateX(${swipe.dx}px)`;
}
function swipeEnd(e) {
  if (!swipe || swipe.settling || e.pointerId !== swipe.id) return;
  if (!swipe.on) { swipe = null; return; }
  const w = swipe.pager.clientWidth;
  const fast = Math.abs(swipe.dx) > 30 && Math.abs(swipe.dx) / Math.max(1, e.timeStamp - swipe.at) > 0.35;
  const dir = swipe.dx < 0 ? 1 : -1;
  settle(e.type === 'pointerup' && swipe[dir] && (fast || Math.abs(swipe.dx) > w * 0.3) ? dir : 0);
}
function settle(dir) {
  const { pager, [dir]: anchor } = swipe;
  swipe.settling = true;
  pager.style.transition = 'transform 0.24s cubic-bezier(0.2, 0.8, 0.3, 1)';
  pager.style.transform = `translateX(${-dir * 100}%)`;
  setTimeout(() => {
    swipe = null;
    pager.style.transition = pager.style.transform = '';
    pager.querySelectorAll('.side').forEach((p) => p.remove());
    if (dir && pager.isConnected) { state.statsAnchor = anchor; render(); }
  }, 250);
}
$app.addEventListener('pointerdown', swipeStart);
$app.addEventListener('pointermove', swipeMove);
$app.addEventListener('pointerup', swipeEnd);
$app.addEventListener('pointercancel', swipeEnd);

function profileView() {
  const p = me() || {};
  return `<h1 class="page-title">Profil</h1>
    <form class="card" data-form="profile">
      <label>Anzeigename<input name="display_name" value="${esc(p.display_name)}" required maxlength="30"></label>
      <label>Wochenziel in aktiven Tagen
        <div class="stepper"><button type="button" data-action="goal" data-d="-1" aria-label="Weniger">−</button>
        <input name="weekly_goal" type="number" min="1" max="7" value="${Math.min(7, p.weekly_goal || 3)}" readonly>
        <button type="button" data-action="goal" data-d="1" aria-label="Mehr">+</button></div></label>
      <button class="btn primary block">Speichern</button>
    </form>
    ${api.demo ? '' : '<button class="btn ghost block" data-action="logout">Abmelden</button>'}
    <div class="version">Showed Up ${VERSION}</div>`;
}

// ---------- Abschluss-Overlay (Beenden und Nachtragen) ----------
function openSheet(html, cls = '') {
  $sheet.innerHTML = `<div class="backdrop" data-action="close-sheet"></div><div class="sheet-body ${cls}">${html}</div>`;
  $sheet.classList.add('open');
}
function closeSheet() {
  $sheet.classList.remove('open');
  $sheet.innerHTML = '';
  if (form?.previewUrl) URL.revokeObjectURL(form.previewUrl);
  form = null;
}

// Kacheln für die Sportart, zuletzt genutzte zuerst
function sportGrid(selected, timer = false) {
  const recents = recentSports(state.user.id);
  const list = [...recents.map(sportById), ...SPORTS.filter((s) => !recents.includes(s.id))].filter((s) => !(timer && s.noTime));
  return `<div class="sport-grid">${list.map((s) => `<button type="button" class="sport-tile ${s.id === selected ? 'on' : ''}" data-action="sport" data-sport="${s.id}"><i>${s.emoji}</i><span>${esc(s.label)}</span></button>`).join('')}</div>`;
}
// Check-in: erst die Sportart, dann läuft der Timer
function startSheet() {
  openSheet(`<div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Abbrechen</button>
      <h2>Was trainierst du?</h2>
      <span></span>
    </div>${sportGrid(null, true)}`);
}
// Kleines Menü an den drei Punkten einer Karte
function postMenu(btn) {
  const b = btn.getBoundingClientRect();
  const below = b.bottom + 170 < window.innerHeight;
  const s = state.sessions.find((x) => x.id === btn.dataset.id);
  const joinable = groupsOn(s.user_id, whenOf(s).day, groupKey(s));
  $sheet.innerHTML = `<div class="backdrop clear" data-action="close-sheet"></div>
    <div class="menu" role="menu" style="right:${Math.round(window.innerWidth - b.right)}px;${below ? `top:${Math.round(b.bottom)}px` : `bottom:${Math.round(window.innerHeight - b.top)}px`}">
      <button role="menuitem" data-action="edit" data-id="${btn.dataset.id}">Bearbeiten</button>
      ${joinable.length ? `<button role="menuitem" data-action="join" data-id="${s.id}">Als eine Session zählen</button>` : ''}
      ${groupOf(s).length ? `<button role="menuitem" data-action="split" data-id="${s.id}">Getrennt zählen</button>` : ''}
      <button role="menuitem" class="danger" data-action="delete" data-id="${btn.dataset.id}">Löschen</button>
    </div>`;
  $sheet.classList.add('open');
}

// Mehrere Trainings an einem Tag: eine Session oder getrennt?
// Antwort: Schlüssel der Session, zu der es gehört, 'own' (eigene Session) oder '' (abgebrochen)
function askJoin(item, groups) {
  const names = (g) => joinNames([...new Set(g.map((x) => sportName(x.sport)))]);
  const clock = (g) => (g[0].details?.no_clock ? '' : `, ${fmtTime(g[0].started_at)} Uhr`);
  const row = (name, mins) => `<div class="ask-row"><span>${esc(name)}</span><b>${mins ? fmtDur(mins) : ''}</b></div>`;
  const sum = (g) => g.reduce((a, x) => a + minutesOf(x), 0);
  const one = groups.length === 1;
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'ask';
    box.innerHTML = `<div class="backdrop" data-action="ask" data-v=""></div>
      <div class="ask-card" role="dialog" aria-modal="true" aria-labelledby="ask-title">
        <h2 id="ask-title">Als eine Session zählen?</h2>
        ${one ? row(names(groups[0]), sum(groups[0])) : ''}${row(item.name, item.mins)}
        ${groups.map((g) => `<button type="button" class="btn primary block" data-action="ask" data-v="${esc(groupKey(g[0]))}">${one ? 'Eine Session' : `Mit ${esc(names(g) + clock(g))}`}</button>`).join('')}
        <button type="button" class="btn ghost block" data-action="ask" data-v="own">${one ? 'Getrennte Sessions' : 'Eigene Session'}</button>
      </div>`;
    box.answer = (v) => { box.remove(); resolve(v); };
    $sheet.append(box);
  });
}

// mode: 'finish' (Timer beenden), 'manual' (nachtragen), 'edit' (Eintrag aus dem Feed ändern)
function sessionSheet(mode, id) {
  const uid = state.user.id;
  const src = mode === 'finish' ? activeOf(uid) : mode === 'edit' ? state.sessions.find((s) => s.id === id && s.user_id === uid) : null;
  if (mode !== 'manual' && !src) return;
  const now = new Date();
  now.setSeconds(0, 0);
  const start = src ? new Date(src.started_at) : new Date(now);
  start.setSeconds(0, 0);
  const dur = mode === 'edit' ? minutesOf(src) : mode === 'finish' ? Math.max(1, minutesBetween(start, now)) : 90;
  const today0 = startOfDay(now);
  const first = new Date(Math.min(startOfDay(start), addDays(today0, -30)));
  const days = [];
  for (let d = first; d <= today0; d = addDays(d, 1)) days.push(d);
  const d = mode === 'edit' ? src.details || {} : {};
  const sport = src ? src.sport : null; // beim Nachtragen zuerst wählen
  form = {
    mode, session: src, photo: null, previewUrl: null, sport, workout: [...(d.workout || [])], variant: d.variant || null,
    start, dur: Math.min(24 * 60 - 1, dur), noClock: Boolean(d.no_clock), days, with: [...(d.with || [])], companions: companionsOf(uid),
    km: mode === 'edit' ? Number(d.distance_km) || 0 : lastKm(sport),
    steps: Math.max(MIN_STEPS, stepsOf({ details: d })),
  };
  for (const n of form.with) if (!form.companions.includes(n)) form.companions.push(n);
  const oldPhoto = mode === 'edit' && src.photo_path && state.photoUrls[src.photo_path];

  openSheet(`<form data-form="session" novalidate>
    <div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Abbrechen</button>
      <h2>${{ finish: 'Session beenden', manual: 'Training nachtragen', edit: 'Training bearbeiten' }[mode]}</h2>
      <span></span>
    </div>

    <div id="sport-pick"></div>

    <div id="form-rest">
    <div class="photo-block" id="photo-block">
      <div class="photo-empty" ${oldPhoto ? 'hidden' : ''}>
        <div class="photo-title">Foto</div>
        <div class="photo-btns">
          <label class="btn primary">${ICON.camera}<span>Kamera</span><input type="file" accept="image/*" capture="environment" data-action="pick-photo" hidden></label>
          <label class="btn ghost">${ICON.image}<span>Mediathek</span><input type="file" accept="image/*" data-action="pick-photo" hidden></label>
        </div>
      </div>
      <div class="photo-filled" ${oldPhoto ? '' : 'hidden'}>
        <img class="photo-preview" alt="Ausgewähltes Foto" ${oldPhoto ? `src="${esc(oldPhoto)}"` : ''}>
        <label class="photo-change">Anderes Foto<input type="file" accept="image/*" data-action="pick-photo" hidden></label>
      </div>
    </div>

    <div class="times card" id="times"></div>

    <div id="sport-fields"></div>

    <div class="field-label">Dabei</div>
    <div class="chips" id="with-chips"></div>

    <label>Notiz<textarea name="note" rows="2" maxlength="280">${mode === 'edit' ? esc(src.note) : ''}</textarea></label>

    <div class="form-error" id="form-error" hidden></div>
    <button class="btn primary block big" id="save-btn">Speichern</button>
    ${mode === 'finish' ? '<button type="button" class="btn ghost block danger" data-action="discard">Session verwerfen</button>' : ''}
    </div>
  </form>`, 'tall');

  renderSportPick(!sport);
  if (sport) renderSportFields();
  renderWithChips();
  updateWheelLabels();
  updateSaveState();
}
// Oben im Formular: gewählte Sportart, antippen öffnet die Kacheln
function renderSportPick(open) {
  const sp = form.sport && sportById(form.sport);
  document.getElementById('sport-pick').innerHTML = (sp
    ? `<button type="button" class="sport-head ${open ? 'open' : ''}" data-action="toggle-sports"><i>${sp.emoji}</i><b>${esc(sp.label)}</b>${ICON.down}</button>`
    : '<h3 class="pick-title">Was hast du gemacht?</h3>') + (open ? sportGrid(form.sport) : '');
  document.getElementById('form-rest').hidden = !sp;
}
function pickSport(id) {
  if (form.sport !== id) { form.sport = id; form.variant = null; form.workout = []; form.km = lastKm(id); }
  closeWheels();
  renderSportPick(false);
  renderSportFields();
  if (sportById(id).fields.includes('steps')) toggleWheel('steps');
}

// Wer dabei sein kann: die anderen Profile und Personen aus früheren Sessions
function companionsOf(uid) {
  const names = state.profiles.filter((p) => p.id !== uid).map((p) => p.display_name);
  for (const s of state.sessions) {
    if (s.user_id !== uid) continue;
    for (const n of s.details?.with || []) if (!names.includes(n)) names.push(n);
    if (names.length >= 8) break;
  }
  return names;
}
const joinNames = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} und ${a[a.length - 1]}`);
function renderWithChips() {
  const box = document.getElementById('with-chips');
  if (!box) return;
  box.innerHTML = form.companions.map((n) => `<button type="button" class="chip ${form.with.includes(n) ? 'on' : ''}" data-action="chip" data-group="with" data-value="${esc(n)}">${esc(n)}</button>`).join('')
    + `<span class="chip chip-add" data-v="+ Person"><input name="with_new" size="1" maxlength="30" placeholder="+ Person" aria-label="Person hinzufügen" autocomplete="off" enterkeyhint="done"></span>`;
}
function addWith() {
  const input = $sheet.querySelector('input[name=with_new]');
  const n = input?.value.trim();
  if (!n) return;
  if (!form.companions.includes(n)) form.companions.push(n);
  if (!form.with.includes(n)) form.with.push(n);
  renderWithChips();
}

// Letzte Distanz dieser Sportart als Vorschlag
function lastKm(sport) {
  const s = state.sessions.find((x) => x.user_id === state.user.id && x.sport === sport && Number(x.details?.distance_km) > 0);
  return s ? Math.round(Number(s.details.distance_km) * 10) / 10 : 0;
}

// ---------- Scroll-Räder (wie in iOS) für Start, Dauer, Distanz und Schritte ----------
const WHEEL_ITEM = 40;
function dayShort(d) {
  const k = dayKey(d);
  if (k === dayKey(new Date())) return 'Heute';
  if (k === dayKey(addDays(new Date(), -1))) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
}
const nums = (n, f = (i) => String(i)) => Array.from({ length: n }, (_, i) => f(i));
const WHEELS = {
  start: {
    heads: ['Tag', 'Stunde', 'Minute'],
    label: () => (form.noClock ? dayShort(form.start) : `${dayShort(form.start)}, ${fmtTime(form.start)} Uhr`),
    cols: () => [
      ['mid', form.days.map(dayShort), Math.max(0, form.days.findIndex((x) => dayKey(x) === dayKey(form.start)))],
      ['mid', nums(24, pad), form.start.getHours()],
      ['mid', nums(60, pad), form.start.getMinutes()],
    ],
    apply: ([d, h, m]) => {
      if (h !== form.start.getHours() || m !== form.start.getMinutes()) form.noClock = false; // importiertes Training bekommt eine Uhrzeit
      const day = form.days[d]; form.start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
    },
  },
  day: {
    heads: ['Tag'],
    label: () => dayShort(form.start),
    cols: () => [['mid', form.days.map(dayShort), Math.max(0, form.days.findIndex((x) => dayKey(x) === dayKey(form.start)))]],
    apply: ([d]) => { const day = form.days[d]; form.start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), form.start.getHours(), form.start.getMinutes()); },
  },
  dur: {
    heads: ['Stunden', 'Minuten'],
    label: () => (form.dur ? fmtDur(form.dur) : 'keine'),
    cols: () => [['mid', nums(24), Math.floor(form.dur / 60)], ['mid', nums(60), form.dur % 60]],
    apply: ([h, m]) => { form.dur = h * 60 + m; },
  },
  km: {
    heads: ['Kilometer'],
    label: () => (form.km > 0 ? fmtKm(form.km) : 'keine'),
    cols: () => [['num', nums(301), Math.floor(form.km)], ['unit', nums(10, (i) => `,${i}`), Math.round(form.km * 10) % 10]],
    apply: ([a, b]) => { form.km = Math.round((a + b / 10) * 10) / 10; },
  },
  steps: { // links Tausender, rechts Hunderter
    heads: ['Schritte'],
    label: () => fmtSteps(form.steps),
    cols: () => [['num', nums(100 - MIN_STEPS / 1000, (i) => `${MIN_STEPS / 1000 + i}.`), Math.floor((form.steps - MIN_STEPS) / 1000)], ['unit', nums(10, (i) => `${i}00`), Math.floor(form.steps / 100) % 10]],
    apply: ([a, b]) => {
      const n = MIN_STEPS + a * 1000 + b * 100;
      if (n !== Math.floor(form.steps / 100) * 100) form.steps = n; // genaue Zahl behalten, solange niemand dreht
    },
  },
};
const wheelRow = (key, label) => `<div class="time-row">
  <button type="button" class="time-btn" data-action="toggle-wheel" data-which="${key}"><span>${label}</span><b id="tv-${key}"></b></button>
  <div class="wheel-panel" id="wp-${key}" hidden></div></div>`;
function updateWheelLabels() {
  for (const k of Object.keys(WHEELS)) {
    const el = document.getElementById(`tv-${k}`);
    if (el) el.textContent = WHEELS[k].label();
  }
}
function closeWheels() {
  $sheet.querySelectorAll('.wheel-panel').forEach((p) => { p.hidden = true; p.innerHTML = ''; p.previousElementSibling.classList.remove('open'); });
}
// Baut Scroll-Räder in ein Panel; onSettle bekommt die Indizes aller Spalten
function mountWheel(panel, cols, heads, onSettle) {
  panel.innerHTML = `<div class="wheel-heads w${heads.length}">${heads.map((h) => `<span>${h}</span>`).join('')}</div><div class="wheel w${cols.length}"><div class="wheel-band"></div>${cols.map(([cls, items]) =>
    `<div class="wheel-col ${cls}">${items.map((t, i) => `<div class="wi" data-action="wheel-pick" data-i="${i}">${esc(t)}</div>`).join('')}</div>`).join('')}</div>`;
  panel.hidden = false;
  const colsEl = [...panel.querySelectorAll('.wheel-col')];
  const read = () => colsEl.map((c) => Math.min(c.children.length - 1, Math.max(0, Math.round(c.scrollTop / WHEEL_ITEM))));
  colsEl.forEach((col, i) => {
    col.scrollTop = cols[i][2] * WHEEL_ITEM;
    markWheel(col);
    col.addEventListener('scroll', () => {
      markWheel(col);
      clearTimeout(col.t);
      col.t = setTimeout(() => { if (panel.isConnected && !panel.hidden) onSettle(read()); }, 90);
    }, { passive: true });
  });
}
function toggleWheel(key) {
  const panel = document.getElementById(`wp-${key}`);
  const opening = panel.hidden;
  closeWheels();
  if (!opening) return;
  panel.previousElementSibling.classList.add('open');
  mountWheel(panel, WHEELS[key].cols(), WHEELS[key].heads, (idx) => { if (!form) return; WHEELS[key].apply(idx); updateWheelLabels(); });
}
function markWheel(col) {
  const i = Math.round(col.scrollTop / WHEEL_ITEM);
  if (col.cur === i) return;
  col.children[col.cur]?.classList.remove('on');
  col.children[i]?.classList.add('on');
  col.cur = i;
}
function renderSportFields() {
  const sp = sportById(form.sport);
  const box = document.getElementById('sport-fields');
  if (!box) return;
  document.getElementById('times').innerHTML = [
    sp.noTime ? wheelRow('day', 'Tag') : wheelRow('start', 'Start') + wheelRow('dur', 'Dauer'),
    sp.fields.includes('distance') ? wheelRow('km', 'Distanz') : '',
    sp.fields.includes('steps') ? wheelRow('steps', 'Schritte') : '',
  ].join('');
  let html = '';
  if (sp.fields.includes('variant')) {
    html += `<div class="field-label">Art</div><div class="chips">${sp.variants.map((v) =>
      `<button type="button" class="chip ${form.variant === v ? 'on' : ''}" data-action="chip" data-group="variant" data-value="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
  }
  if (sp.fields.includes('workout')) {
    html += `<div class="field-label">Training</div><div class="chips">${WORKOUTS.map((w) =>
      `<button type="button" class="chip ${form.workout.includes(w) ? 'on' : ''}" data-action="chip" data-group="workout" data-value="${esc(w)}">${esc(w)}</button>`).join('')}</div>`;
  }
  box.innerHTML = html;
  updateWheelLabels();
}

function updateSaveState() {
  const btn = document.getElementById('save-btn');
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = form.photo || form.mode === 'edit' ? 'Speichern' : 'Ohne Foto speichern';
}
function showFormError(msg) {
  const el = document.getElementById('form-error');
  el.textContent = msg;
  el.hidden = false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveSession(f) {
  addWith(); // getippter, noch nicht bestätigter Name
  const sp = sportById(form.sport);
  let start = form.start;
  if (sp.noTime) { // nur der Tag zählt: 12 Uhr als Platzhalter, heute höchstens jetzt
    const noon = startOfDay(start); noon.setHours(12);
    start = new Date(Math.min(noon, new Date()));
  }
  const end = sp.noTime ? start : new Date(start.getTime() + form.dur * 60000);
  if (form.dur < 1 && !form.noClock && !sp.noTime) return showFormError('Die Dauer muss mindestens eine Minute sein.');
  if (start - new Date() > 60000) return showFormError('Der Start darf nicht in der Zukunft liegen.');

  const { workout, variant, distance_km, with: _with, no_clock, ...details } = form.mode === 'edit' ? form.session.details || {} : {}; // unbekannte Angaben behalten
  if (form.noClock || sp.noTime) details.no_clock = true;
  if (sp.fields.includes('steps')) details.steps = form.steps;
  else if (form.session?.sport === 'steps' && form.sport !== 'walk') delete details.steps;
  if (sp.fields.includes('workout') && form.workout.length) details.workout = form.workout;
  if (sp.fields.includes('variant') && form.variant) details.variant = form.variant;
  if (form.with.length) details.with = form.with;
  if (sp.fields.includes('distance') && form.km > 0) details.distance_km = form.km;

  const old = form.mode === 'edit' ? form.session : null;
  if (old?.details?.group || (old && groupOf(old).length)) { // an einen anderen Tag verschoben: zählt wieder für sich
    if (sp.noTime || dayKey(start) !== whenOf(old).day) details.group = crypto.randomUUID();
  }
  const btn = document.getElementById('save-btn');
  btn.disabled = true;
  // Weiteres Training an diesem Tag: immer anbieten, es mit einer Session zusammenzulegen
  if (!old || dayKey(start) !== whenOf(old).day) {
    const groups = groupsOn(state.user.id, dayKey(start), form.session ? groupKey(form.session) : null);
    if (groups.length) {
      const answer = await askJoin({ name: sportName(form.sport), mins: sp.noTime ? 0 : form.dur }, groups);
      if (!answer) { updateSaveState(); return; }
      if (answer !== 'own') details.group = answer;
    }
  }
  btn.textContent = 'Speichert …';
  await run(async () => {
    const photo = form.photo ? await compressPhoto(form.photo) : null; // Foto ist freiwillig
    if (form.photo && !photo) throw new Error('Das Foto konnte nicht verarbeitet werden. Bitte ein anderes wählen.');
    const payload = { startedAt: start.toISOString(), endedAt: end.toISOString(), sport: form.sport, details, note: f.get('note').trim(), photo };
    const row = form.mode === 'manual' ? await api.addSession(state.user.id, payload) : await api.updateSession(form.session, payload);
    const msg = { finish: 'Session gespeichert.', manual: 'Training nachgetragen.', edit: 'Änderungen gespeichert.' }[form.mode];
    closeSheet();
    putSession(row);
    toast(msg);
  });
  if (btn.isConnected) updateSaveState();
}

// Fotos vor dem Hochladen verkleinern (spart Speicher im kostenlosen Kontingent).
async function compressPhoto(file, max = 1280, quality = 0.78) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Das Foto konnte nicht gelesen werden.')); i.src = url; });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Daten ----------
// Letzter Stand auf dem Gerät: die App zeigt ihn sofort und holt Neues im Hintergrund
const CACHE = 'showedup-cache-v1';
const URL_TTL = 23 * 3600e3; // Foto-Links gelten 24 Stunden
function saveCache() {
  if (api.demo || !state.user) return;
  const { profiles, sessions, photoUrls, photoUrlsAt } = state;
  try { localStorage.setItem(CACHE, JSON.stringify({ user: state.user.id, profiles, sessions, photoUrls, photoUrlsAt })); } catch { /* Speicher voll: dann ohne */ }
}
function loadCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE));
    if (!c || c.user !== state.user.id || !c.profiles.length) return false;
    Object.assign(state, { profiles: c.profiles, sessions: c.sessions, photoUrls: c.photoUrls || {}, photoUrlsAt: c.photoUrlsAt || 0 });
    return true;
  } catch { return false; }
}
function signedOut() {
  try { localStorage.removeItem(CACHE); } catch { /* egal */ }
  Object.assign(state, { user: null, profiles: [], sessions: [], photoUrls: {}, photoUrlsAt: 0, tab: 'home', loadError: null, statsAnchor: null, list: null });
  state.rev++;
  if ($sheet.classList.contains('open')) closeSheet();
  render();
}
// Eigene Änderung sofort übernehmen, ohne alles neu zu laden
function changed() { state.rev++; saveCache(); render(); loadPhotos().catch(() => {}); }
function putSession(row) {
  state.sessions = [row, ...state.sessions.filter((s) => s.id !== row.id)].sort((a, b) => whenOf(b).t - whenOf(a).t);
  changed();
}
function dropSession(id) {
  state.sessions = state.sessions.filter((s) => s.id !== id);
  changed();
}

let refreshing = null;
function refresh() {
  refreshing ||= load().finally(() => { refreshing = null; });
  return refreshing;
}
async function load() {
  const user = state.user;
  try {
    const since = '2000-01-01T00:00:00Z'; // alle Sessions (für Statistik früherer Monate und Jahre)
    let rev, profiles, sessions;
    do { // währenddessen etwas gespeichert? Dann ist die Antwort veraltet
      rev = state.rev;
      [profiles, sessions] = await Promise.all([api.getProfiles(), api.listSessions(since)]);
      if (state.user !== user) return;
    } while (rev !== state.rev);
    Object.assign(state, { profiles, sessions, loadError: null });
    saveCache();
  } catch (e) {
    if (state.user !== user) return;
    state.loadError = errMsg(e);
  }
  state.ready = true;
  // Beim Tippen im Profil nicht dazwischenfunken
  if (!document.activeElement?.closest('[data-form=profile]')) render();
  loadPhotos().catch(() => {}); // Fotos halten den Start nicht auf
}

// Foto-Links nur für die Sessions holen, die der Feed gerade zeigt
async function loadPhotos() {
  if (Date.now() - state.photoUrlsAt > URL_TTL) { state.photoUrls = {}; state.photoUrlsAt = Date.now(); }
  const open = state.list?.id;
  const shown = state.sessions.filter((s) => s.ended_at).filter((s, i) => i < state.feedCount || s.id === open);
  const missing = [...new Set(shown.map((s) => s.photo_path).filter((p) => p && !state.photoUrls[p]))];
  if (!missing.length) return;
  const user = state.user;
  const urls = await api.photoUrls(missing);
  if (state.user !== user) return;
  Object.assign(state.photoUrls, urls);
  saveCache();
  if (state.tab === 'feed' || state.list) render();
}

async function run(fn, okMsg) {
  if (state.busy) return;
  state.busy = true;
  try {
    await fn();
    if (okMsg) toast(okMsg);
  } catch (e) {
    toast(errMsg(e), true);
  } finally {
    state.busy = false;
  }
}

// ---------- Ereignisse ----------
function openList(list) {
  state.list = { ...list, y: document.getElementById('scroll').scrollTop };
  render();
  scrollTop();
  loadPhotos().catch(() => {});
}
async function onAction(el, x) {
  const a = el.dataset.action;
  if (a === 'bar') { // die Balken sind schmal, deshalb zählt der nächste in der Nähe des Fingers
    let hit = null;
    for (const b of el.querySelectorAll('.bar[data-at]')) {
      const box = b.getBoundingClientRect();
      const dist = Math.max(box.left - x, x - box.right, 0);
      if (dist <= 14 && (!hit || dist < hit.dist)) hit = { dist, at: b.dataset.at };
    }
    if (!hit || swipe) return;
    if (state.statsRange === 'year') { Object.assign(state, { statsRange: 'month', statsAnchor: dayDate(hit.at) }); render(); return; }
    openList({ from: hit.at, to: dayKey(addDays(dayDate(hit.at), 1)) });
    return;
  }
  if (a === 'list') {
    if (swipe) return;
    const { from, to, sport, by, id } = el.dataset;
    openList({ from, to, sport, by, id });
    return;
  }
  if (a === 'list-open') { state.list.id = state.list.id === el.dataset.id ? null : el.dataset.id; render(); await run(loadPhotos); return; }
  if (a === 'list-all') { state.list.all = Boolean(el.dataset.all); state.list.id = null; render(); scrollTop(); return; }
  if (a === 'list-back') { const { y } = state.list; state.list = null; render(); document.getElementById('scroll').scrollTop = y; return; }
  if (a === 'range') { state.statsRange = el.dataset.range; state.statsAnchor = null; render(); return; }
  if (a === 'shift') {
    const pager = document.getElementById('pager');
    const dir = Number(el.dataset.d);
    if (swipe || !pager || !neighbour(dir)) return;
    swipe = { pager };
    swipeBegin();
    pager.getBoundingClientRect(); // Startposition festhalten, damit die Bewegung läuft
    settle(dir);
    return;
  }
  if (a === 'tab') { state.list = null; state.tab = el.dataset.tab; render(); scrollTop(); return; }
  if (a === 'refresh') { el.classList.add('spin'); await refresh(); el.classList.remove('spin'); return; }
  if (a === 'logout') {
    await api.logout();
    signedOut();
    return;
  }
  if (a === 'start') { startSheet(); return; }
  if (a === 'sport') {
    if (form) { pickSport(el.dataset.sport); return; }
    await run(async () => {
      el.classList.add('on');
      const row = await api.startSession(state.user.id, el.dataset.sport);
      closeSheet(); state.tab = 'home'; putSession(row); scrollTop();
    }, 'Timer läuft. Gutes Training!');
    return;
  }
  if (a === 'toggle-sports') { renderSportPick(!el.classList.contains('open')); return; }
  if (a === 'post-menu') { postMenu(el); return; }
  if (a === 'edit') { sessionSheet('edit', el.dataset.id); return; }
  if (a === 'ask') { $sheet.querySelector('.ask')?.answer(el.dataset.v); return; }
  if (a === 'join' || a === 'split') {
    const s = state.sessions.find((x) => x.id === el.dataset.id);
    closeSheet();
    if (!s) return;
    if (a === 'split') { await run(() => setGroup([s], crypto.randomUUID()), 'Zählt jetzt getrennt.'); return; }
    const groups = groupsOn(s.user_id, whenOf(s).day, groupKey(s));
    const mine = [s, ...groupOf(s)];
    let key = groups.length === 1 ? groupKey(groups[0][0]) : '';
    if (groups.length > 1) {
      $sheet.classList.add('open');
      key = await askJoin({ name: joinNames([...new Set(mine.map((x) => sportName(x.sport)))]), mins: mine.reduce((n, x) => n + minutesOf(x), 0) }, groups);
      closeSheet();
    }
    if (key && key !== 'own') await run(() => setGroup(mine, key), 'Zählt jetzt als eine Session.');
    return;
  }
  if (a === 'feed-more') { state.feedCount += 40; render(); await run(loadPhotos); return; }
  if (a === 'finish') { sessionSheet('finish'); return; }
  if (a === 'manual') { sessionSheet('manual'); return; }
  if (a === 'close-sheet') { closeSheet(); return; }
  if (a === 'toggle-wheel') { toggleWheel(el.dataset.which); return; }
  if (a === 'wheel-pick') { el.parentElement.scrollTo({ top: Number(el.dataset.i) * WHEEL_ITEM, behavior: 'smooth' }); return; }
  if (a === 'chip') {
    const { group, value } = el.dataset;
    if (group === 'with') {
      form.with = form.with.includes(value) ? form.with.filter((w) => w !== value) : [...form.with, value];
      el.classList.toggle('on');
      return;
    }
    if (group === 'workout') {
      form.workout = form.workout.includes(value) ? form.workout.filter((w) => w !== value) : [...form.workout, value];
      el.classList.toggle('on');
    } else {
      form[group] = form[group] === value ? null : value;
      el.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.value === form[group]));
    }
    return;
  }
  if (a === 'discard') {
    const s = activeOf(state.user.id);
    if (s && confirm('Diese laufende Session wirklich verwerfen?')) {
      await run(async () => { await api.deleteSession(s); closeSheet(); dropSession(s.id); }, 'Session verworfen.');
    }
    return;
  }
  if (a === 'delete') {
    const s = state.sessions.find((x) => x.id === el.dataset.id);
    closeSheet();
    if (s && confirm('Diese Session löschen?')) {
      await run(async () => { await api.deleteSession(s); dropSession(s.id); }, 'Session gelöscht.');
    }
    return;
  }
  if (a === 'photo') { openSheet(`<img class="photo-full" src="${esc(el.dataset.url)}" alt="Foto zur Session" data-action="close-sheet">`, 'full'); return; }
  if (a === 'goal') {
    const input = el.closest('form').weekly_goal;
    input.value = Math.min(7, Math.max(1, Number(input.value) + Number(el.dataset.d)));
    return;
  }
}

async function onSubmit(formEl) {
  const kind = formEl.dataset.form;
  const f = new FormData(formEl);
  if (kind === 'login') {
    await run(async () => {
      const id = await api.login(f.get('email').trim().toLowerCase(), f.get('password'));
      state.user = { id };
      state.tab = 'home';
      await refresh();
    });
    return;
  }
  if (kind === 'profile') {
    await run(async () => {
      const patch = { display_name: f.get('display_name').trim(), weekly_goal: Number(f.get('weekly_goal')) };
      await api.updateProfile(state.user.id, patch);
      Object.assign(me(), patch);
      changed();
    }, 'Profil gespeichert.');
    return;
  }
  if (kind === 'session') await saveSession(f);
}

for (const root of [$app, $sheet]) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || ['INPUT', 'SELECT'].includes(el.tagName)) return;
    e.preventDefault();
    onAction(el, e.clientX);
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (document.activeElement?.name === 'with_new') { addWith(); return; }
    onSubmit(e.target);
  });
}
$sheet.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.name === 'with_new') { e.preventDefault(); addWith(); }
});
// Eingabe wächst mit dem Namen
$sheet.addEventListener('input', (e) => {
  if (e.target.name === 'with_new') e.target.parentElement.dataset.v = e.target.value || e.target.placeholder;
});
// iOS lässt die Seite nach dem Schließen der Tastatur manchmal verschoben stehen
document.addEventListener('focusout', () => setTimeout(() => {
  if (!document.activeElement?.matches('input, textarea')) window.scrollTo(0, 0);
}, 50));
$sheet.addEventListener('change', (e) => {
  if (!form) return;
  const t = e.target;
  if (t.dataset.action !== 'pick-photo') return;
  const file = t.files?.[0];
  if (!file) return;
  form.photo = file;
  if (form.previewUrl) URL.revokeObjectURL(form.previewUrl);
  form.previewUrl = URL.createObjectURL(file);
  const block = document.getElementById('photo-block');
  block.querySelector('.photo-preview').src = form.previewUrl;
  block.querySelector('.photo-empty').hidden = true;
  block.querySelector('.photo-filled').hidden = false;
  document.getElementById('form-error').hidden = true;
  updateSaveState();
  t.value = '';
});

// Timer der laufenden Session
function tick() {
  const el = document.getElementById('timer');
  if (el) el.textContent = fmtClock(Math.max(0, Math.floor((Date.now() - new Date(el.dataset.start)) / 1000)));
}
setInterval(tick, 1000);

// Beim Zurückkehren in die App neu laden (z. B. wenn Lena eingecheckt hat)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.ready || $sheet.classList.contains('open')) return;
  if (updateReady) location.reload();
  else if (state.user) refresh();
});

// ---------- Start ----------
async function init() {
  if (!api) { render(); return; }
  api.onSignedOut?.(() => { if (state.user) signedOut(); });
  try {
    const id = api.rememberedUser?.() || await api.currentUser();
    if (id) state.user = { id };
  } catch (e) {
    state.loadError = errMsg(e);
  }
  state.ready = !state.user || loadCache();
  render();
  if (state.user) await refresh();
}
let updateReady = false;
init();
navigator.storage?.persist?.().catch(() => {}); // Anmeldung und letzten Stand nicht wegräumen lassen

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Neue Version geladen: sofort übernehmen, aber nie mitten in einer Eingabe
  const hadVersion = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadVersion || updateReady) return;
    updateReady = true;
    if (state.user && !state.busy && !$sheet.classList.contains('open') && !document.activeElement?.closest('form')) location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
