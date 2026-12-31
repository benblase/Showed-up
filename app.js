import { createSupabaseApi } from './api.js';
import { createDemoApi } from './demo-api.js';
import { SPORTS, WORKOUTS, MIN_STEPS, sportById, sportName } from './sports.js';

const VERSION = '1.2.0';
const ME_COLOR = '#7A66E6';
const OTHER_COLORS = ['#E0644A', '#2E9C8F', '#C98A2B'];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const cfg = window.SHOWED_UP_CONFIG || {};
const DEMO = cfg.demo === true || new URLSearchParams(location.search).has('demo');
const configured = Boolean(cfg.url && cfg.anonKey && !cfg.url.startsWith('DEINE'));
const api = DEMO ? createDemoApi() : configured ? createSupabaseApi(cfg) : null;

const state = {
  ready: false, user: null, profiles: [], sessions: [], photoUrls: {},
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
  if (/fetch|NetworkError|Load failed/i.test(m)) return 'Keine Verbindung. Bitte später erneut versuchen.';
  return m;
}

// ---------- Auswertungen ----------
const me = () => state.profiles.find((p) => p.id === state.user?.id);
function colorOf(id) {
  if (id === state.user?.id) return ME_COLOR;
  const others = state.profiles.filter((p) => p.id !== state.user?.id);
  return OTHER_COLORS[Math.max(0, others.findIndex((p) => p.id === id)) % OTHER_COLORS.length];
}
const nameOf = (id) => state.profiles.find((p) => p.id === id)?.display_name || 'Unbekannt';
const goalOf = (id) => state.profiles.find((p) => p.id === id)?.weekly_goal || 3;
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
    const t = new Date(s.started_at);
    if (t >= from && t < to) set.add(dayKey(t));
  }
  return set;
}
// Zählt jede Session, auch zwei am selben Tag (Doppel-Session).
function sessionsIn(userId, from, to) {
  let n = 0;
  for (const s of state.sessions) {
    if (s.user_id !== userId) continue;
    const t = new Date(s.started_at);
    if (t >= from && t < to) n++;
  }
  return n;
}
function sessionsPerDay(userId, from, to) {
  const m = {};
  for (const s of state.sessions) {
    if (s.user_id !== userId) continue;
    const t = new Date(s.started_at);
    if (t >= from && t < to) m[dayKey(t)] = (m[dayKey(t)] || 0) + 1;
  }
  return m;
}
function weekMet(ids, ws) {
  const we = addDays(ws, 7);
  return ids.every((id) => daysShowed(id, ws, we).size >= goalOf(id));
}
// Serie = aufeinanderfolgende Wochen mit erreichtem Wochenziel.
// Die laufende Woche zählt mit, sobald das Ziel erreicht ist, bricht die Serie aber nicht.
function streak(ids) {
  if (!ids.length) return 0;
  let ws = startOfWeek(new Date());
  let n = weekMet(ids, ws) ? 1 : 0;
  for (let i = 1; i < 520; i++) {
    ws = addDays(ws, -7);
    if (!weekMet(ids, ws)) break;
    n++;
  }
  return n;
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
  stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>',
};

// ---------- Ansichten ----------
function render() {
  if (!api) { $app.innerHTML = setupView(); return; }
  if (!state.ready) { $app.innerHTML = '<div class="center muted">Lädt …</div>'; return; }
  if (!state.user) { $app.innerHTML = loginView(); return; }
  const views = { home: homeView, feed: feedView, stats: statsView, profile: profileView };
  const active = activeOf(state.user.id);
  const tab = (id, label, icon) => `<button class="${state.tab === id ? 'on' : ''}" data-action="tab" data-tab="${id}">${icon}<span>${label}</span></button>`;
  $app.innerHTML = `
    ${api.demo ? '<div class="demo-banner">Demo mit Beispieldaten, gespeichert nur auf diesem Gerät</div>' : ''}
    <header class="top">
      <div class="wordmark">Showed Up</div>
      <button class="icon-btn" data-action="refresh" aria-label="Aktualisieren">${ICON.refresh}</button>
    </header>
    <main class="content">${state.loadError ? `<div class="card error-card">${esc(state.loadError)}</div>` : ''}${views[state.tab]()}</main>
    <nav class="tabbar">
      ${tab('home', 'Heute', ICON.home)}${tab('feed', 'Feed', ICON.feed)}
      <button class="tab-start ${active ? 'live' : ''}" data-action="${active ? 'finish' : 'start'}" aria-label="${active ? 'Session beenden' : 'Session starten'}">
        <span class="fab">${active ? ICON.stop : ICON.play}</span><span>${active ? 'Beenden' : 'Start'}</span></button>
      ${tab('stats', 'Statistik', ICON.chart)}${tab('profile', 'Profil', ICON.user)}
    </nav>`;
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
    ? `Im Training seit ${fmtTime(active.started_at)} Uhr`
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
  const done = state.sessions.filter((s) => s.user_id === uid && s.ended_at && new Date(s.started_at) >= y0 && new Date(s.started_at) < y1);
  const perDay = sessionsPerDay(uid, y0, y1);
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
  return `<section class="card year">
    <div class="year-top"><h2>${y}</h2><div class="year-total"><b>${Object.keys(perDay).length}</b> Tage aktiv</div></div>
    <div class="stats-line">${stat(total, 'Sessions')}${timeKnown(done) ? stat(hoursOf(mins), 'Std.') : ''}${km ? stat(Math.round(km), 'km') : ''}${stat(streak([uid]), 'Wo. Serie')}</div>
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
    const k = dayKey(s.started_at);
    if (k !== lastDay) { html += `<h3 class="day-head">${dayLabel(k)}</h3>`; lastDay = k; }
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
    const body = [
      metrics.length ? `<div class="stats-line">${metrics.join('')}</div>` : '',
      tags.length ? `<div class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : '',
      s.note ? `<p class="post-note">${esc(s.note)}</p>` : '',
      s.user_id === uid ? `<button class="link quiet" data-action="delete" data-id="${s.id}">Löschen</button>` : '',
    ].join('');
    html += `<article class="post" style="--c:${colorOf(s.user_id)}">
      <header><span class="avatar">${esc(nameOf(s.user_id).slice(0, 1))}</span>
        <div class="post-who"><b>${esc(nameOf(s.user_id))}</b><span>${esc(sportName(s.sport))}${s.details?.with?.length ? ` mit ${esc(joinNames(s.details.with))}` : ''}</span></div>
        ${d.no_clock ? '' : `<time>${fmtTime(s.started_at)}</time>`}</header>
      ${url ? `<img class="post-photo" src="${esc(url)}" alt="Foto zur Session" loading="lazy" data-action="photo" data-url="${esc(url)}">` : s.photo_path ? '<div class="post-photo"></div>' : ''}
      ${body ? `<div class="post-body">${body}</div>` : ''}
    </article>`;
  }
  if (ended.length > done.length) html += '<button class="btn ghost block" data-action="feed-more">Ältere anzeigen</button>';
  return html;
}

// Statistik: nur die eigene Leistung. Zeitraum oben = Einheit der Balken.
function statsView() {
  const uid = state.user.id;
  const now = new Date();
  const range = state.statsRange || 'month';
  const anchor = state.statsAnchor || now; // gewählter Zeitraum
  const y = anchor.getFullYear();
  let from, to, prevFrom, prevTo, title, prevName;
  if (range === 'week') {
    from = startOfWeek(anchor); to = addDays(from, 7); prevFrom = addDays(from, -7); prevTo = from;
    const isoYear = addDays(from, 3).getFullYear();
    title = `KW ${isoWeek(from)}${isoYear !== now.getFullYear() ? ` ${isoYear}` : ''}`; prevName = 'Vorwoche';
  } else if (range === 'month') {
    from = new Date(y, anchor.getMonth(), 1); to = new Date(y, anchor.getMonth() + 1, 1);
    prevFrom = new Date(y, anchor.getMonth() - 1, 1); prevTo = from;
    title = anchor.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); prevName = 'Vormonat';
  } else {
    from = new Date(y, 0, 1); to = new Date(y + 1, 0, 1);
    prevFrom = new Date(y - 1, 0, 1); prevTo = from;
    title = String(y); prevName = 'Vorjahr';
  }
  const inRange = (s, a, b) => s.user_id === uid && s.ended_at && new Date(s.started_at) >= a && new Date(s.started_at) < b;
  const mine = state.sessions.filter((s) => inRange(s, from, to));
  const days = daysShowed(uid, from, to).size;
  const count = sessionsIn(uid, from, to);
  const mins = mine.reduce((a, s) => a + minutesOf(s), 0);
  const km = mine.reduce((a, s) => a + (Number(s.details?.distance_km) || 0), 0);
  const steps = mine.reduce((a, s) => a + stepsOf(s), 0);

  // Vergleich mit dem vorherigen Zeitraum (bis zum gleichen Zeitpunkt)
  let delta = '';
  const hasEarlier = state.sessions.some((s) => s.user_id === uid && new Date(s.started_at) < from);
  if (prevFrom && hasEarlier) {
    const elapsed = Math.min(now, to) - from; // laufender Zeitraum: bis heute vergleichen
    const prevDays = daysShowed(uid, prevFrom, new Date(prevFrom.getTime() + elapsed)).size;
    const d = days - prevDays;
    const art = prevName === 'Vorwoche' ? 'zur' : 'zum';
    delta = `<span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d > 0 ? '+' : ''}${d} ${art} ${prevName}</span>`;
  }

  // Balken: Woche und Monat = Trainingszeit pro Tag, Jahr = aktive Tage pro Monat
  let bars = [];
  let unit;
  if (range === 'year') {
    unit = 'Tage';
    bars = nums(12).map((_, m) => ({
      v: daysShowed(uid, new Date(y, m, 1), new Date(y, m + 1, 1)).size,
      label: 'JFMAMJJASOND'[m], cur: y === now.getFullYear() && m === now.getMonth(), future: new Date(y, m, 1) > now,
    }));
  } else {
    const byTime = !mine.length || timeKnown(mine);
    unit = byTime ? 'min' : 'Mal';
    const perDay = {};
    for (const s of mine) perDay[dayKey(s.started_at)] = (perDay[dayKey(s.started_at)] || 0) + (byTime ? minutesOf(s) : 1);
    for (let d = new Date(from); d < to; d = addDays(d, 1)) {
      const dn = d.getDate();
      bars.push({
        v: perDay[dayKey(d)] || 0,
        label: range === 'week' ? WD[(d.getDay() + 6) % 7] : [1, 8, 15, 22, 29].includes(dn) ? String(dn) : '',
        cur: dayKey(d) === dayKey(now), future: d > now,
      });
    }
  }
  const raw = Math.max(1, ...bars.map((b) => b.v));
  const step = unit === 'min' ? (raw > 120 ? 60 : 30) : unit === 'Mal' ? 2 : (raw > 10 ? 10 : 5);
  const top = Math.ceil(raw / step) * step;
  const chart = `<div class="chart chart-${range}">
    <div class="plot" style="--n:${bars.length}">
      <div class="grid"><span data-v="${top} ${unit}"></span><span data-v="${top / 2}"></span><span data-v="0"></span></div>
      ${bars.map((b) => `<div class="bar ${b.cur ? 'cur' : ''} ${b.future ? 'future' : ''}"><span style="height:${(b.v / top) * 100}%"></span></div>`).join('')}
    </div>
    <div class="xaxis" style="--n:${bars.length}">${bars.map((b) => `<span class="${b.cur ? 'cur' : ''}">${b.label}</span>`).join('')}</div>
  </div>`;

  const row = (label, value) => `<div class="row"><span>${label}</span><b>${value}</b></div>`;
  const summary = [
    row('Sessions', count),
    timeKnown(mine) ? row('Trainingszeit', fmtDur(mins)) : '',
    km ? row('Distanz', fmtKm(km)) : '',
    steps ? row('Schritte', fmtSteps(steps)) : '',
    timeKnown(mine) ? row('Ø pro Session', fmtDur(Math.round(mins / timed(mine).length))) : '',
  ].join('');

  // Sportarten als Tabelle
  const showTime = timeKnown(mine);
  const bySport = {};
  for (const s of mine) { const x = (bySport[s.sport] ||= { n: 0, mins: 0 }); x.n++; x.mins += minutesOf(s); }
  const sportRows = Object.entries(bySport).sort((a, b) => (showTime ? b[1].mins - a[1].mins : 0) || b[1].n - a[1].n).map(([id, x]) => `<div class="trow">
      <span class="tname"><i>${sportById(id).emoji}</i>${esc(sportById(id).label)}</span><span>${x.n}</span>${showTime ? `<span>${sportById(id).noTime ? '' : `${hoursOf(x.mins)} h`}</span>` : ''}</div>`).join('');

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
  const rec = (label, sub, value) => `<div class="row"><span>${label}<small>${sub}</small></span><b>${value}</b></div>`;
  const s = streak([uid]);
  const records = [
    longest && rec('Längste Session', `${sportById(longest.sport).label}, ${when(longest.started_at)}`, fmtDur(minutesOf(longest))),
    farthest && Number(farthest.details?.distance_km) > 0 && rec('Weiteste Strecke', `${sportById(farthest.sport).label}, ${when(farthest.started_at)}`, fmtKm(Number(farthest.details.distance_km))),
    best.w && rec('Beste Woche', `KW ${isoWeek(best.w)}`, `${best.v} Tage`),
    rec('Aktuelle Serie', `Ziel: ${Math.min(7, goalOf(uid))} Tage pro Woche`, `${s} ${s === 1 ? 'Woche' : 'Wochen'}`),
  ].filter(Boolean).join('');

  return `<div class="stats-head"><h1 class="page-title">Statistik</h1></div>
    <div class="seg seg3" role="tablist">
      ${[['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([k, l]) => `<button class="${range === k ? 'on' : ''}" data-action="range" data-range="${k}">${l}</button>`).join('')}
    </div>
    <section class="card">
      <div class="kpi-label">Aktive Tage</div>
      <div class="kpi-main"><b>${days}</b>${delta}</div>
      <button class="period-chip" data-action="period">${esc(title)}<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>
      ${chart}
    </section>
    <section class="card list">${summary}</section>
    ${sportRows ? `<h3 class="section">Sportarten</h3><section class="card list ${showTime ? '' : 'no-time'}">
      <div class="trow thead"><span></span><span>Sessions</span>${showTime ? '<span>Zeit</span>' : ''}</div>${sportRows}</section>` : ''}
    <h3 class="section">Rekorde</h3>
    <section class="card list">${records}</section>`;
}

// Zeitraum wählen: Monat + Jahr, nur Jahr oder Kalenderwoche
let periodPick = null;
function periodSheet() {
  const uid = state.user.id;
  const now = new Date();
  const range = state.statsRange || 'month';
  const a = state.statsAnchor || now;
  const mineDates = state.sessions.filter((s) => s.user_id === uid).map((s) => new Date(s.started_at));
  const firstYear = Math.min(now.getFullYear(), ...mineDates.map((d) => d.getFullYear()));
  const years = nums(now.getFullYear() - firstYear + 1, (i) => firstYear + i);
  let cols, pick;
  if (range === 'month') {
    const names = nums(12, (m) => new Date(2026, m, 1).toLocaleDateString('de-DE', { month: 'long' }));
    cols = [['day', names, a.getMonth()], ['unit', years.map(String), years.indexOf(a.getFullYear())]];
    pick = ([m, yi]) => new Date(years[yi], m, 1);
  } else if (range === 'year') {
    cols = [['mid', years.map(String), years.indexOf(a.getFullYear())]];
    pick = ([yi]) => new Date(years[yi], 0, 1);
  } else {
    const weeks = [];
    for (let w = startOfWeek(new Date(firstYear, 0, 1)); w <= now; w = addDays(w, 7)) weeks.push(w);
    const label = (w) => `KW ${isoWeek(w)}, ${w.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    cols = [['mid', weeks.map(label), Math.max(0, weeks.findIndex((w) => dayKey(w) === dayKey(startOfWeek(a))))]];
    pick = ([wi]) => weeks[wi];
  }
  periodPick = pick(cols.map((c) => c[2]));
  openSheet(`<div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Abbrechen</button>
      <h2>Zeitraum</h2>
      <button type="button" class="link done" data-action="period-done">Fertig</button>
    </div>
    <div class="wheel-panel" id="period-wheel"></div>`);
  mountWheel(document.getElementById('period-wheel'), cols, (idx) => { periodPick = pick(idx); });
}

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
  document.body.classList.add('locked');
}
function closeSheet() {
  $sheet.classList.remove('open');
  $sheet.innerHTML = '';
  document.body.classList.remove('locked');
  if (form?.previewUrl) URL.revokeObjectURL(form.previewUrl);
  form = null;
}

function sessionSheet(mode) {
  const uid = state.user.id;
  const active = activeOf(uid);
  if (mode === 'finish' && !active) return;
  const recents = recentSports(uid);
  const now = new Date();
  now.setSeconds(0, 0);
  let start, dur;
  if (mode === 'finish') {
    start = new Date(active.started_at); start.setSeconds(0, 0);
    dur = Math.min(24 * 60 - 1, Math.max(1, minutesBetween(start, now)));
  } else {
    start = new Date(now);
    dur = 60;
  }
  const today0 = startOfDay(now);
  const first = new Date(Math.min(startOfDay(start).getTime(), addDays(today0, -30).getTime()));
  const days = [];
  for (let d = first; d <= today0; d = addDays(d, 1)) days.push(d);
  const sport = recents[0] || 'gym';
  form = { mode, sessionId: active?.id, photo: null, previewUrl: null, sport, workout: [], variant: null, start, dur, km: lastKm(sport), steps: MIN_STEPS, days, with: [], companions: companionsOf(uid) };

  const opt = (s) => `<option value="${s.id}">${esc(sportName(s.id))}</option>`;
  const options = (recents.length ? `<optgroup label="Zuletzt">${recents.map((id) => opt(sportById(id))).join('')}</optgroup>` : '')
    + `<optgroup label="Alle Sportarten">${SPORTS.map(opt).join('')}</optgroup>`;

  openSheet(`<form data-form="session" novalidate>
    <div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Abbrechen</button>
      <h2>${mode === 'finish' ? 'Session beenden' : 'Training nachtragen'}</h2>
      <span></span>
    </div>

    <div class="photo-block" id="photo-block">
      <div class="photo-empty">
        <div class="photo-title">Foto</div>
        <div class="photo-btns">
          <label class="btn primary">${ICON.camera}<span>Kamera</span><input type="file" accept="image/*" capture="environment" data-action="pick-photo" hidden></label>
          <label class="btn ghost">${ICON.image}<span>Mediathek</span><input type="file" accept="image/*" data-action="pick-photo" hidden></label>
        </div>
      </div>
      <div class="photo-filled" hidden>
        <img class="photo-preview" alt="Ausgewähltes Foto">
        <label class="photo-change">Anderes Foto<input type="file" accept="image/*" data-action="pick-photo" hidden></label>
      </div>
    </div>

    <label>Sportart<select name="sport" data-action="sport">${options}</select></label>

    <div class="times card" id="times"></div>

    <div id="sport-fields"></div>

    <div class="field-label">Dabei</div>
    <div class="chips" id="with-chips"></div>

    <label>Notiz<textarea name="note" rows="2" maxlength="280"></textarea></label>

    <div class="form-error" id="form-error" hidden></div>
    <button class="btn primary block big" id="save-btn">Speichern</button>
    ${mode === 'finish' ? '<button type="button" class="btn ghost block danger" data-action="discard">Session verwerfen</button>' : ''}
  </form>`, 'tall');

  $sheet.querySelector('select[name=sport]').value = form.sport;
  renderSportFields();
  renderWithChips();
  updateWheelLabels();
  updateSaveState();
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
    + `<span class="chip-add"><input name="with_new" maxlength="30" placeholder="Person hinzufügen" autocomplete="off" enterkeyhint="done"><button type="button" data-action="add-with" aria-label="Hinzufügen">+</button></span>`;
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
    label: () => `${dayShort(form.start)}, ${fmtTime(form.start)} Uhr`,
    cols: () => [
      ['day', form.days.map(dayShort), Math.max(0, form.days.findIndex((x) => dayKey(x) === dayKey(form.start)))],
      ['num', nums(24, pad), form.start.getHours()],
      ['unit', nums(60, pad), form.start.getMinutes()],
    ],
    apply: ([d, h, m]) => { const day = form.days[d]; form.start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m); },
  },
  day: {
    label: () => dayShort(form.start),
    cols: () => [['mid', form.days.map(dayShort), Math.max(0, form.days.findIndex((x) => dayKey(x) === dayKey(form.start)))]],
    apply: ([d]) => { const day = form.days[d]; form.start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), form.start.getHours(), form.start.getMinutes()); },
  },
  dur: {
    label: () => fmtDur(form.dur),
    cols: () => [['num', nums(24, (i) => `${i} Std.`), Math.floor(form.dur / 60)], ['unit', nums(60, (i) => `${i} Min.`), form.dur % 60]],
    apply: ([h, m]) => { form.dur = h * 60 + m; },
  },
  km: {
    label: () => (form.km > 0 ? fmtKm(form.km) : 'keine'),
    cols: () => [['num', nums(301), Math.floor(form.km)], ['unit', nums(10, (i) => `,${i} km`), Math.round(form.km * 10) % 10]],
    apply: ([a, b]) => { form.km = Math.round((a + b / 10) * 10) / 10; },
  },
  steps: { // links Tausender, rechts Hunderter
    label: () => fmtSteps(form.steps),
    cols: () => [['num', nums(100 - MIN_STEPS / 1000, (i) => `${MIN_STEPS / 1000 + i}.`), Math.floor((form.steps - MIN_STEPS) / 1000)], ['unit', nums(10, (i) => `${i}00`), Math.floor(form.steps / 100) % 10]],
    apply: ([a, b]) => { form.steps = MIN_STEPS + a * 1000 + b * 100; },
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
function mountWheel(panel, cols, onSettle) {
  panel.innerHTML = `<div class="wheel w${cols.length}"><div class="wheel-band"></div>${cols.map(([cls, items]) =>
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
  mountWheel(panel, WHEELS[key].cols(), (idx) => { if (!form) return; WHEELS[key].apply(idx); updateWheelLabels(); });
}
function markWheel(col) {
  const i = Math.round(col.scrollTop / WHEEL_ITEM);
  if (col.cur === i) return;
  col.cur = i;
  col.querySelectorAll('.wi').forEach((el, j) => el.classList.toggle('on', j === i));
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
  btn.textContent = form.photo ? 'Speichern' : 'Ohne Foto speichern';
}
function showFormError(msg) {
  const el = document.getElementById('form-error');
  el.textContent = msg;
  el.hidden = false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveSession(f) {
  const sp = sportById(form.sport);
  let start = form.start;
  if (sp.noTime) { // nur der Tag zählt: 12 Uhr als Platzhalter, heute höchstens jetzt
    const noon = startOfDay(start); noon.setHours(12);
    start = new Date(Math.min(noon, new Date()));
  }
  const end = sp.noTime ? start : new Date(start.getTime() + form.dur * 60000);
  if (!sp.noTime && form.dur < 1) return showFormError('Die Dauer muss mindestens eine Minute sein.');
  if (start - new Date() > 60000) return showFormError('Der Start darf nicht in der Zukunft liegen.');

  const details = {};
  if (sp.noTime) details.no_clock = true;
  if (sp.fields.includes('steps')) details.steps = form.steps;
  if (sp.fields.includes('workout') && form.workout.length) details.workout = form.workout;
  if (sp.fields.includes('variant') && form.variant) details.variant = form.variant;
  if (form.with.length) details.with = form.with;
  if (sp.fields.includes('distance') && form.km > 0) details.distance_km = form.km;

  const btn = document.getElementById('save-btn');
  btn.disabled = true; btn.textContent = 'Speichert …';
  await run(async () => {
    const photo = form.photo ? await compressPhoto(form.photo) : null; // Foto ist freiwillig
    if (form.photo && !photo) throw new Error('Das Foto konnte nicht verarbeitet werden. Bitte ein anderes wählen.');
    const payload = { startedAt: start.toISOString(), endedAt: end.toISOString(), sport: form.sport, details, note: f.get('note').trim(), photo };
    if (form.mode === 'finish') {
      const s = state.sessions.find((x) => x.id === form.sessionId);
      await api.finishSession(s, payload);
    } else {
      await api.addSession(state.user.id, payload);
    }
    const msg = form.mode === 'finish' ? 'Session gespeichert.' : 'Training nachgetragen.';
    closeSheet();
    await refresh();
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
async function refresh() {
  try {
    const since = '2000-01-01T00:00:00Z'; // alle Sessions (für Statistik früherer Monate und Jahre)
    const [profiles, sessions] = await Promise.all([api.getProfiles(), api.listSessions(since)]);
    state.profiles = profiles;
    state.sessions = sessions;
    state.loadError = null;
    render();
    await loadPhotos();
  } catch (e) {
    state.loadError = errMsg(e);
    render();
  }
}

// Foto-Links nur für die Sessions holen, die der Feed gerade zeigt
async function loadPhotos() {
  const shown = state.sessions.filter((s) => s.ended_at).slice(0, state.feedCount);
  const missing = [...new Set(shown.map((s) => s.photo_path).filter((p) => p && !state.photoUrls[p]))];
  if (!missing.length) return;
  Object.assign(state.photoUrls, await api.photoUrls(missing));
  if (state.tab === 'feed') render();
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
async function onAction(el) {
  const a = el.dataset.action;
  if (a === 'range') { state.statsRange = el.dataset.range; state.statsAnchor = null; render(); return; }
  if (a === 'period') { periodSheet(); return; }
  if (a === 'period-done') {
    const pick = periodPick && periodPick > new Date() ? new Date() : periodPick;
    if (pick) state.statsAnchor = pick;
    closeSheet(); render(); return;
  }
  if (a === 'tab') { state.tab = el.dataset.tab; render(); window.scrollTo(0, 0); return; }
  if (a === 'refresh') { el.classList.add('spin'); await refresh(); return; }
  if (a === 'logout') {
    await api.logout();
    Object.assign(state, { user: null, profiles: [], sessions: [], photoUrls: {}, tab: 'home', loadError: null });
    render();
    return;
  }
  if (a === 'start') {
    await run(async () => { await api.startSession(state.user.id); state.tab = 'home'; await refresh(); window.scrollTo(0, 0); }, 'Timer läuft. Gutes Training!');
    return;
  }
  if (a === 'feed-more') { state.feedCount += 40; render(); await run(loadPhotos); return; }
  if (a === 'finish') { sessionSheet('finish'); return; }
  if (a === 'manual') { sessionSheet('manual'); return; }
  if (a === 'close-sheet') { closeSheet(); return; }
  if (a === 'add-with') { addWith(); return; }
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
      await run(async () => { await api.deleteSession(s); closeSheet(); await refresh(); }, 'Session verworfen.');
    }
    return;
  }
  if (a === 'delete') {
    const s = state.sessions.find((x) => x.id === el.dataset.id);
    if (s && confirm('Diese Session löschen?')) {
      await run(async () => { await api.deleteSession(s); await refresh(); }, 'Session gelöscht.');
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
      window.scrollTo(0, 0);
    });
    return;
  }
  if (kind === 'profile') {
    await run(async () => {
      await api.updateProfile(state.user.id, { display_name: f.get('display_name').trim(), weekly_goal: Number(f.get('weekly_goal')) });
      await refresh();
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
    onAction(el);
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
$sheet.addEventListener('change', (e) => {
  if (!form) return;
  const t = e.target;
  if (t.dataset.action === 'sport') {
    form.sport = t.value; form.variant = null; form.workout = []; form.km = lastKm(t.value);
    renderSportFields();
    if (sportById(t.value).fields.includes('steps')) toggleWheel('steps');
    return;
  }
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
  if (document.visibilityState === 'visible' && state.ready && state.user && !$sheet.classList.contains('open')) refresh();
});

// ---------- Start ----------
async function init() {
  render();
  if (!api) return;
  try {
    const id = await api.currentUser();
    if (id) state.user = { id };
  } catch (e) {
    state.loadError = errMsg(e);
  }
  if (state.user) await refresh();
  state.ready = true;
  render();
}
init();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
