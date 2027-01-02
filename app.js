import { createSupabaseApi } from './api.js?v=65';
import { SPORTS, SPORT_GROUPS, DEFAULT_FAVORITES, MAX_FAVORITES, WORKOUTS, MIN_STEPS, sportById, sportName } from './sports.js?v=65';
import { ICON, sportIcon } from './icons.js?v=65';
import { longestRun, milestones, perfectWeeks, plusDays, recapPages, recapView, weekYear, yearRecap } from './recap.js?v=65';
import { STATUS, goalChart, goalTrack, nextStop, outlook, suggest, yearSoFar } from './goal.js?v=65';
import { createPhotos } from './photos.js?v=65';
import { createPush } from './push.js?v=65';
import { createChallenges } from './challenges.js?v=65';
import { pointsFor } from './points.js?v=65';
import { glide, leave, pop, slide } from './motion.js?v=65';
import { createOnboarding, AGE_MAX } from './onboarding.js?v=65';
import { startTour, exampleData } from './tour.js?v=65';

const VERSION = '1.36.0';
const ME_COLOR = 'var(--accent)'; // Farben stehen in styles.css
const OTHER_COLORS = ['var(--other-1)', 'var(--other-2)'];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const cfg = window.SHOWED_UP_CONFIG || {};
const DEMO = cfg.demo === true || new URLSearchParams(location.search).has('demo');
const configured = Boolean(cfg.url && cfg.anonKey && !cfg.url.startsWith('DEINE'));
const api = DEMO ? (await import(`./demo-api.js${new URL(import.meta.url).search}`)).createDemoApi() : configured ? createSupabaseApi(cfg) : null;
// Zu den gesuchten Fotos gleich die Adressen der nächsten im Feed mitholen, das spart beim Scrollen Wartezeit
const photos = createPhotos((paths) => {
  const all = state.sessions.map((s) => s.photo_path).filter(Boolean);
  const at = all.indexOf(paths[paths.length - 1]);
  return api.photoUrls([...new Set([...paths, ...(at < 0 ? [] : all.slice(at + 1, at + 31))])]);
});
const FEED_FIRST = 10; // so viele Karten zeichnet der Feed zuerst
const FEED_MORE = 10; // so viele kommen beim Scrollen jeweils dazu, FEED_AHEAD Pixel bevor das Ende in Sicht ist
const FEED_AHEAD = 7000;

const state = {
  ready: false, user: null, profiles: [], people: [], histories: {}, crews: {}, signup: false, sessions: [], reactions: [], comments: [], avatars: {}, rev: 0,
  tab: 'home', pages: [], busy: false, loadError: null, feedCount: FEED_FIRST,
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
const minutesOf = (s) => whenOf(s).mins;
// Importierte Trainings haben keine Uhrzeit (details.no_clock) und meist keine Dauer.
// Zeitwerte zeigen wir nur, wenn sie für die Mehrheit der Sessions bekannt sind.
const timed = (list) => list.filter((s) => minutesOf(s) > 0);
const timeKnown = (list, h = { timeable: 0, timed: 0 }) => {
  const n = list.filter((s) => !sportById(s.sport).noTime).length + h.timeable; // Schritte haben nie eine Dauer
  return n > 0 && (timed(list).length + h.timed) * 2 >= n;
};
// Zeiten überall gleich: 45m, 2h, 2h 10m
const fmtDur = (min) => { const h = Math.floor(min / 60); const m = Math.round(min % 60); return [h ? `${h}h` : '', m || !h ? `${m}m` : ''].filter(Boolean).join(' '); };
const fmtClock = (sec) => `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
const fmtKm = (n) => `${String(Math.round(n * 10) / 10).replace('.', ',')} km`;
const fmtSteps = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');
const stepsOf = (s) => Number(s.details?.steps) || 0;
// Intl-Formate sind teuer im Aufbau, daher je Format nur einmal
const dateFormats = new Map();
function fmtDate(d, opts) {
  const k = JSON.stringify(opts);
  let f = dateFormats.get(k);
  if (!f) dateFormats.set(k, f = new Intl.DateTimeFormat('de-DE', opts));
  return f.format(d);
}
const fmtLongDate = (d) => fmtDate(new Date(d), { weekday: 'long', day: 'numeric', month: 'long' });
const isoWeek = (d) => {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7));
  return Math.ceil(((x - Date.UTC(x.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
};
function dayLabel(key) {
  if (key === dayKey(new Date())) return 'Heute';
  if (key === dayKey(addDays(new Date(), -1))) return 'Gestern';
  const [y, m, d] = key.split('-').map(Number);
  return fmtDate(new Date(y, m - 1, d), { weekday: 'long', day: 'numeric', month: 'long' });
}

// Mit Jahr, wenn es nicht das laufende ist
const dayLabelYear = (key) => (key.slice(0, 4) === String(new Date().getFullYear()) || dayLabel(key) === 'Gestern' ? dayLabel(key) : fmtDate(dayDate(key), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));

function toast(msg, isError = false) {
  $toast.textContent = msg;
  $toast.className = `show${isError ? ' error' : ''}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $toast.className = ''; }, 3200);
}
function errMsg(e) {
  const m = e?.message || String(e);
  if (/profiles_name_idx/i.test(m)) return 'Den Namen gibt es schon. Nimm zum Beispiel einen Buchstaben dazu.';
  if (/profiles_name_clean/i.test(m)) return 'Der Name geht so nicht. Nimm Buchstaben und Zahlen, höchstens 30 Zeichen.';
  if (/request gone/i.test(m)) return 'Die Anfrage gibt es nicht mehr.';
  if (/one_active_session|duplicate key/i.test(m)) return 'Es läuft bereits eine Session.';
  if (/column .*(sport|details)|schema cache/i.test(m)) return 'Datenbank veraltet: supabase/setup.sql bitte prüfen.';
  if (/permission denied|JWT/i.test(m)) return 'Die Anmeldung konnte nicht erneuert werden. Bitte später erneut versuchen.';
  if (/fetch|NetworkError|Load failed/i.test(m)) return 'Keine Verbindung. Bitte später erneut versuchen.';
  return m;
}

// ---------- Auswertungen ----------
// Zeitpunkt, Kalendertag und Dauer je Session nur einmal berechnen (die Statistik läuft oft über alle Sessions)
const timeCache = new WeakMap();
function whenOf(s) {
  let w = timeCache.get(s);
  if (!w || w.iso !== s.started_at || w.end !== s.ended_at) {
    w = { iso: s.started_at, end: s.ended_at, t: Date.parse(s.started_at), day: dayKey(s.started_at), mins: s.ended_at ? Math.max(0, minutesBetween(s.started_at, s.ended_at)) : 0 };
    timeCache.set(s, w);
  }
  return w;
}
const me = () => state.profiles.find((p) => p.id === state.user?.id);
function colorOf(id) {
  if (id === state.user?.id) return ME_COLOR;
  const others = state.profiles.filter((p) => p.id !== state.user?.id);
  return OTHER_COLORS[Math.max(0, others.findIndex((p) => p.id === id)) % OTHER_COLORS.length];
}
// Die Profilseite, auf der wir sind, auch wenn eine Liste darüber liegt. drawing: die Seiten, die screen() gerade zeichnet
let drawing = null;
const personPage = () => (drawing || state.pages).findLast((p) => p.kind === 'person');
// Wessen Zahlen gerade zu sehen sind: auf einer Profilseite die der Person, sonst die eigenen
const who = () => personPage()?.id || state.user.id;
// Gewählter Zeitraum der Statistik, jede Profilseite hat ihren eigenen
const period = () => personPage() || state;
const nameOf = (id) => state.profiles.find((p) => p.id === id)?.display_name || 'Unbekannt';
const activeOf = (id) => state.sessions.find((s) => s.user_id === id && !s.ended_at);

// Nachschlagewerke zu einer Liste, einmal gebaut. Neue Liste (jede Änderung erzeugt eine), neues Nachschlagewerk
function indexed(build) {
  const cache = new WeakMap();
  return (list) => {
    if (!cache.has(list)) cache.set(list, build(list));
    return cache.get(list);
  };
}
function groupedBy(list, keyOf) {
  const m = new Map();
  for (const x of list) { const k = keyOf(x); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); }
  return m;
}
// Aktive Tage je Person, sortiert, mit erster und letzter Session des Tages
// Freunde, deren ältere Trainings man nicht sieht: davon gibt es nur fertige Zahlen (api.histories)
const histOf = (uid) => state.histories[uid];
const hidden = (uid, day) => day < (histOf(uid)?.until || '');
function histIn(uid, from, to) {
  const [a, b] = [dayKey(from).slice(0, 7), dayKey(addDays(to, -1)).slice(0, 7)];
  const inside = (m) => m.month >= a && m.month <= b;
  const months = (histOf(uid)?.months || []).filter(inside);
  const sum = (k) => months.reduce((n, m) => n + Number(m[k]), 0);
  const sports = (histOf(uid)?.sports || []).filter(inside).map((x) => ({ id: x.sport, n: x.n, mins: x.mins }));
  return { n: sum('n'), mins: sum('mins'), timeable: sum('timeable'), timed: sum('timed'), timedN: sum('timed_n'), km: sum('km'), steps: sum('steps'), sports };
}
const daySpans = indexed((sessions) => {
  const byUser = new Map(Object.entries(state.histories).map(([id, h]) => [id, new Map(h.days.map((day) => { const t = Number(dayDate(day)); return [day, { first: t, last: t }]; }))]));
  for (const s of sessions) {
    const { t, day } = whenOf(s);
    if (!byUser.has(s.user_id)) byUser.set(s.user_id, new Map());
    const days = byUser.get(s.user_id);
    const d = days.get(day);
    if (!d) days.set(day, { first: t, last: t });
    else { d.first = Math.min(d.first, t); d.last = Math.max(d.last, t); }
  }
  for (const [id, days] of byUser) byUser.set(id, [...days.values()].sort((a, b) => a.first - b.first));
  return byUser;
});
// Anzahl aktiver Tage von from bis vor to
function daysShowed(userId, from, to) {
  const spans = daySpans(state.sessions).get(userId) || [];
  let [lo, hi] = [0, spans.length];
  while (lo < hi) { const mid = (lo + hi) >> 1; if (spans[mid].last < from) lo = mid + 1; else hi = mid; }
  let n = 0;
  while (lo + n < spans.length && spans[lo + n].first < to) n++;
  return { size: n };
}
// Trainings am selben Tag können als eine Session zählen: dann tragen sie denselben Schlüssel
// (details.group). Jedes Training bleibt ein eigener Eintrag, damit die Zeit pro Sportart stimmt.
const groupKey = (s) => s.details?.group || s.id;
const countSessions = (list) => new Set(list.map(groupKey)).size;
const byGroup = indexed((sessions) => groupedBy(sessions, (s) => `${s.user_id} ${groupKey(s)}`));
const groupOf = (s) => (byGroup(state.sessions).get(`${s.user_id} ${groupKey(s)}`) || []).filter((x) => x.id !== s.id);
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
// Der wievielte aktive Tag des Jahres es war, und die wievielte Session an diesem Tag
const roundCache = new WeakMap();
function roundOf(s) {
  let rounds = roundCache.get(state.sessions);
  if (!rounds) {
    rounds = new Map();
    const seen = {};
    for (const [id, h] of Object.entries(state.histories)) for (const day of h.days) (seen[id + day.slice(0, 4)] ||= { days: 0, day: null, keys: [] }).days++;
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
// ---------- Ansichten ----------
// Jeder Tab und jede Unterseite hat einen eigenen Scrollbereich (Bühne), der stehen bleibt. Neu gezeichnet wird nur,
// was sich geändert hat, ein Wechsel blendet nur um. Die sichtbare Bühne trägt die ids scroll und view.
const drawn = new WeakMap();
const readyPhotos = (el) => groupedBy([...el.querySelectorAll('[data-photo]')].filter((x) => x.firstElementChild), (x) => x.dataset.photo);
// Schon geladene Bilder ziehen in den neuen Inhalt um, sonst würden sie kurz aufblitzen
function movePhotos(ready, el) {
  if (ready.size) el.querySelectorAll('[data-photo]').forEach((x) => { const from = ready.get(x.dataset.photo)?.pop(); if (from) x.replaceChildren(...from.children); });
}
function draw(el, html) {
  if (drawn.get(el)?.html === html) return;
  const ready = readyPhotos(el);
  el.innerHTML = html;
  drawn.set(el, { html });
  movePhotos(ready, el);
  photos.fill(el);
}
// Eine Bühne abschnittsweise: gleiche Abschnitte bleiben stehen, nur geänderte werden ausgetauscht
function drawStage(view, html) {
  const old = drawn.get(view);
  if (old?.html === html) return;
  const fresh = document.createElement('template');
  fresh.innerHTML = html;
  const main = fresh.content.querySelector('main');
  const parts = [...main.children];
  const now = { html, parts: parts.map((x) => x.outerHTML) };
  main.replaceChildren();
  now.frame = fresh.innerHTML; // alles außer den Abschnitten
  drawn.set(view, now);
  const ready = readyPhotos(view);
  if (old?.frame !== now.frame) {
    main.append(...parts);
    view.replaceChildren(fresh.content);
  } else {
    const box = view.querySelector('main');
    const cur = [...box.children];
    const [n, m] = [cur.length, parts.length];
    let a = 0;
    while (a < n && a < m && old.parts[a] === now.parts[a]) a++;
    let z = 0;
    while (z < n - a && z < m - a && old.parts[n - 1 - z] === now.parts[m - 1 - z]) z++;
    const end = cur[n - z] || null;
    const inPlace = n === m;
    for (let i = a; i < m - z; i++) {
      if (!inPlace) box.insertBefore(parts[i], end);
      else if (old.parts[i] !== now.parts[i]) cur[i].replaceWith(parts[i]);
    }
    if (!inPlace) for (let i = a; i < n - z; i++) cur[i].remove();
  }
  movePhotos(ready, view);
  photos.fill(view);
}
function drawPlain(html) {
  if (!stages.size && drawn.get($app)?.html === html) return;
  stages.clear();
  drawn.set($app, { html });
  $app.innerHTML = html;
}
const stages = new Map(); // 'feed' (Tab), 'feed/1' (Unterseite darüber) -> Scrollbereich
const stageKey = (tab, pages) => (pages.length ? `${tab}/${pages.length}` : tab);
const stage = () => stages.get(stageKey(state.tab, state.pages));
function paint(tab, pages) {
  const key = stageKey(tab, pages);
  let el = stages.get(key);
  if (!el) {
    el = document.createElement('div');
    el.className = 'scroll off';
    el.innerHTML = '<div></div>';
    document.getElementById('tabbar').before(el);
    stages.set(key, el);
  }
  drawStage(el.firstElementChild, screen(pages, tab));
  const feed = el.querySelector('.feed');
  if (feed) drawFeed(feed, pages[pages.length - 1] || state);
  return el;
}
function showStage(el) {
  if (!el.classList.contains('off')) return;
  for (const x of stages.values()) {
    x.classList.toggle('off', x !== el);
    x.id = x === el ? 'scroll' : '';
    x.firstElementChild.id = x === el ? 'view' : '';
  }
  photos.wake(el);
}
// Inhalt über der unteren Leiste: der gewählte Tab oder die oberste Unterseite.
// Eine Unterseite ist ein Eintrag { kind, … } in state.pages. PAGES[kind](page) liefert { title, count, html }.
// Kopf mit Zurück, Wischen zurück und die alte Scrollposition kommen für alle von hier.
const PAGES = { list: listView, person: personView, friends: friendsView, goal: goalView, profile: profileView, post: postView, challenge: (page) => challenges.page(page), points: () => challenges.rules() };
const topPage = () => state.pages[state.pages.length - 1];
function openPage(page) {
  if ($sheet.classList.contains('open')) closeSheet();
  state.pages.push({ ...page, y: document.getElementById('scroll').scrollTop });
  render();
  scrollTop();
}
function closePage() {
  const page = state.pages.pop();
  if (!page) return;
  render();
  document.getElementById('scroll').scrollTop = page.y;
}
// Oben links: auf Home das eigene Profil, im Feed und in der Statistik das Nachtragen
function topLeft(tab) {
  if (tab === 'home') return `<button class="me-btn" data-action="profile" aria-label="Dein Profil">${avatar(state.user.id)}</button>`;
  if (tab === 'challenges') return '<span></span>';
  return `<button class="round-btn" data-action="manual" aria-label="Training nachtragen">${ICON.plus}</button>`;
}
function screen(pages, tab) {
  const page = pages[pages.length - 1];
  const views = { home: homeView, feed: feedView, stats: statsView, challenges: () => challenges.tab() };
  const titles = { home: 'Showed Up', feed: 'Feed', stats: 'Statistik', challenges: 'Challenges' };
  drawing = pages;
  const sub = page && PAGES[page.kind](page);
  const error = state.loadError ? `<div class="card error-card">${esc(state.loadError)}</div>` : '';
  const body = sub ? sub.html : views[tab]();
  drawing = null;
  return `
    ${api.demo ? '<div class="demo-banner">Demo mit Beispieldaten, gespeichert nur auf diesem Gerät</div>' : ''}
    ${sub ? `<header class="top sub">
      <button class="round-btn" data-action="back" aria-label="Zurück">${ICON.prev}</button>
      <h1 class="top-title">${esc(sub.title)}</h1>
      <b class="top-count">${sub.count ?? ''}</b>
    </header>` : `<header class="top">
      ${topLeft(tab)}
      <div class="top-title">${titles[tab]}</div>
      ${tab === 'home' ? friendsButton() : `<button class="round-btn" data-action="refresh" aria-label="Aktualisieren">${ICON.refresh}</button>`}
    </header>`}
    <main class="content ${sub ? 'sub' : `tab-${tab}`}">${error}${body}</main>`;
}
const scrollTop = () => { const el = document.getElementById('scroll'); if (el) el.scrollTop = 0; };
function render() {
  if (!api) { drawPlain(setupView()); return; }
  if (!state.ready) { drawPlain('<div class="center"><div class="logo-big">Showed Up</div></div>'); return; }
  if (state.closed) { drawPlain(closedView()); return; }
  if (!state.user && !state.signup) { drawPlain(loginView()); return; }
  if (!state.user || isNew()) {
    const restore = onboarding.keep($app);
    drawPlain(onboarding.html());
    restore();
    return;
  }
  if (!stages.size) {
    drawn.delete($app);
    $app.innerHTML = '<nav class="tabbar" id="tabbar"></nav>';
  }
  const uid = state.user.id;
  const active = activeOf(uid);
  const tab = (id, label, icon) => `<button class="${state.tab === id ? 'on' : ''}" data-action="tab" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${icon}<span>${label}</span></button>`;
  showStage(paint(state.tab, state.pages));
  // Geschlossene Unterseiten wegräumen
  for (const [key, el] of stages) {
    const [of, depth] = key.split('/');
    if (depth && (of !== state.tab || Number(depth) > state.pages.length)) { el.remove(); stages.delete(key); }
  }
  draw(document.getElementById('tabbar'), `
      ${tab('home', 'Home', ICON.home)}${tab('feed', 'Feed', ICON.feed)}
      <button class="tab-start ${active ? 'live' : ''}" data-action="${active ? 'live' : 'start'}" aria-label="${active ? 'Laufende Session ansehen' : 'Check-in'}">
        <span class="rec"></span>${active ? timer(active) : '<span>Check-in</span>'}</button>
      ${tab('stats', 'Statistik', ICON.chart)}${tab('challenges', 'Challenges', ICON.trophy)}`);
  tick();
}
// Frisch registriert: erst das Onboarding, dann die App. undefined (alter Zwischenspeicher) zählt nicht als neu
const isNew = () => me()?.onboarded_at === null;
const onboarding = createOnboarding({
  esc, letter: (name) => letter(name), me, toast, rerender: () => render(),
  people: () => state.people,
  popular: () => api.popularSports(),
  suggested: () => api.suggestedPeople(),
  // Liefert bei einem Fehler dessen Kürzel, damit der Name noch einmal drankommt
  async signup({ name, email, password }) {
    let failed;
    await run(async () => {
      const id = await api.signup(email, password, name).catch((e) => { failed = e.status; throw e; });
      state.user = { id };
      state.signup = false;
      goTab('home');
      await refresh();
    });
    return failed;
  },
  save: ({ age, goal, favorites }) => run(async () => {
    await api.saveAge(state.user.id, age);
    const patch = { weekly_goal: goal, onboarded_at: new Date().toISOString(), ...(favorites.length ? { favorites } : {}) };
    await api.updateProfile(state.user.id, patch);
    state.age = age;
    state.profiles = state.profiles.map((p) => (p.id === state.user.id ? { ...p, ...patch } : p));
    onboarding.forget();
    try { localStorage.setItem(TOUR, state.user.id); } catch { /* egal */ }
    goTab('home');
    changed();
    openTour();
  }),
});

// Führung durch die App, einmal nach dem Onboarding. Solange sie läuft, zeigt state Beispieldaten:
// load() und writeCache() lassen dann die Finger davon, am Ende kommt alles Echte zurück.
const TOUR = 'showedup-tour'; // steht im Speicher, bis die Führung zu Ende ist, auch über ein Neuladen hinweg
let tour = null; // { real, close }
function openTour() {
  if (tour || !state.user || isNew() || !me()) return;
  const { profiles, sessions, reactions, comments, statsRange, statsAnchor } = state;
  const real = { profiles, sessions, reactions, comments, statsRange, statsAnchor };
  const own = me();
  const { data, post } = exampleData(own, favoritesOf(own.id).filter((id) => !sportById(id).noTime).concat('gym').slice(0, 4));
  tour = { real };
  // Kurz nach Monatsbeginn wäre der Kalender auch mit Beispielen leer
  const anchor = new Date().getDate() < 10 ? addDays(new Date(new Date().getFullYear(), new Date().getMonth(), 1), -1) : null;
  Object.assign(state, data, { statsRange: 'month', statsAnchor: anchor });
  state.rev++;
  const on = (tab) => () => { closeSheet(); goTab(tab); render(); scrollTop(); };
  const at = (sel) => () => stage().querySelector(sel);
  const goal = goalOf(own.id);
  const stops = [
    { show: on('home'), title: `Hey ${own.display_name}, schön, dass du dabei bist!`, text: 'Gleich nimmst du deinen ersten Sport auf. Vorher zeige ich dir kurz die App.', button: 'Los geht’s' },
    { show: on('home'), target: at('.band'), example: true, title: 'Deine Woche', text: `Jeder Tag mit Training zählt. Schaffst du ${goal === 1 ? 'deinen Tag' : `deine ${goal} Tage`}, wächst die Flamme.` },
    { show: on('home'), target: at('[data-action=friends]'), title: 'Deine Crew', text: 'Hier oben rechts findest du Freunde und siehst, wer dich anfragt.' },
    { show: on('feed'), target: at(`#post-${post}`), example: true, title: 'Der Feed', text: 'Hier landen die Trainings deiner Crew. Reagiere mit einem Emoji oder schreib etwas dazu.' },
    { show: on('stats'), target: at('.page .card'), example: true, title: 'Deine Statistik', text: 'Jede Zahl und jeden Tag kannst du antippen. Wischen wechselt den Monat.' },
    { show: on('challenges'), target: () => document.querySelector('#tabbar [data-tab=challenges]'), example: true, title: 'Challenges', text: 'Hier tretet ihr bald gegeneinander an. Schau schon mal rein.' },
    { show: on('home'), target: at('.me-btn'), title: 'Dein Profil', text: 'Oben links kommt dein Bild rein. Auch dein Wochenziel änderst du hier.' },
    { show: on('home'), target: at('.band .btn[data-action=manual]'), title: 'Etwas vergessen?', text: 'Hier trägst du ein Training nach.' },
    { show: on('home'), target: () => document.querySelector('.tab-start'), title: 'Jetzt du: Nimm deinen ersten Sport auf', text: 'Tippe auf Check-in, such dir die Sportart aus und die Zeit läuft.', button: 'Check-in' },
  ];
  tour.close = startTour(stops, { esc, done: (finished) => { endTour(); if (finished) startSheet(); } }).close;
}
function endTour() {
  const { real } = tour;
  tour = null;
  try { localStorage.removeItem(TOUR); } catch { /* egal */ }
  if (!state.user) return; // gerade abgemeldet
  Object.assign(state, real);
  goTab('home');
  changed();
  refreshNow();
}
// Nach dem Start die anderen Tabs unsichtbar vorbereiten, damit schon das erste Antippen sofort wirkt
function warmUp() {
  const next = ['feed', 'stats', 'home', 'challenges'].find((t) => !stages.has(t));
  if (!next || !state.user || isNew() || !stages.size) return;
  if (document.visibilityState === 'visible' && !swipe && !back) paint(next, []);
  setTimeout(warmUp, 150);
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

// Anmelden, danach bleibt das iPhone angemeldet. Neue Konten entstehen in onboarding.js
function loginView() {
  return `<div class="auth">
    <div class="logo-big">Showed Up</div>
    ${state.loadError ? `<div class="card error-card">${esc(state.loadError)}</div>` : ''}
    <form class="card" data-form="login">
      <label>E-Mail<input name="email" type="email" required autocomplete="username" autocapitalize="none" inputmode="email"></label>
      <label>Passwort<input name="password" type="password" required minlength="8" maxlength="72" autocomplete="current-password"></label>
      <button class="btn primary block">Anmelden</button>
    </form>
    <button class="btn outline block first" data-action="auth-mode">Neu hier? Konto erstellen</button></div>`;
}

// Konto löschen: sofort aus, 30 Tage später ist alles endgültig weg. Bis dahin holt man es hier zurück.
const fullDate = (d) => fmtDate(new Date(d), { day: 'numeric', month: 'long', year: 'numeric' });
function closedView() {
  const over = new Date(state.closed) <= new Date();
  return `<div class="auth">
    <div class="logo-big">Showed Up</div>
    <section class="card closed"><h2>Dein Konto ist ausgeschaltet</h2>
      <p>${over ? 'Deine Daten werden gerade endgültig gelöscht.' : `Am ${fullDate(state.closed)} werden alle deine Daten endgültig gelöscht.`}</p>
      ${over ? '' : '<button class="btn primary block" data-action="account-restore">Konto zurückholen</button>'}
      ${api.demo ? '' : '<button class="btn ghost block" data-action="logout">Abmelden</button>'}
    </section></div>`;
}
function closeAccountSheet() {
  openSheet(`<div class="request">
      <h2>Konto löschen?</h2>
      <p>Dein Konto ist sofort aus und niemand sieht dich mehr. Am ${fullDate(addDays(new Date(), 30))} werden alle Trainings, Fotos, Kommentare und Freundschaften endgültig gelöscht.</p>
      <p>Bis dahin kannst du dich anmelden und es zurückholen.</p>
      <button class="btn ghost danger block" data-action="account-close">Konto löschen</button>
      <button class="btn primary block" data-action="close-sheet">Behalten</button></div>`);
}
function showClosed(until) {
  signedOut();
  state.closed = until;
  state.ready = true;
  render();
}

// Profilbild oder Anfangsbuchstabe
function avatar(id, cls = '') {
  const path = state.avatars[id];
  return `<span class="avatar ${cls}" style="--c:${colorOf(id)}"${path ? ` data-photo="${esc(path)}"></span>` : `>${esc(nameOf(id).slice(0, 1))}</span>`}`;
}
// Tippen auf Bild oder Name öffnet die Profilseite
const personLink = (id, html) => `<button type="button" class="person-link" data-action="person" data-id="${id}" aria-label="Profil von ${esc(nameOf(id))}">${html}</button>`;
// Laufende Uhr einer Session, tick() zählt sie weiter
const timer = (s) => `<span class="timer" data-start="${s.started_at}">0:00:00</span>`;
// Alle, die dabei waren: wer eingetragen hat zuerst
// Zugeordnet wird über die ID (details.with_ids), nie über den Namen. Ohne Freundschaft bleibt es beim Namen.
const isVisible = (id) => state.profiles.some((p) => p.id === id);
// Verknüpft, aber nicht mehr in der Personenliste: das Konto ist gelöscht, der Name wird nicht mehr gezeigt
const isGone = (id) => Boolean(id) && state.people.length > 0 && !isVisible(id) && !state.people.some((p) => p.id === id);
const goneIn = (s) => (s.details?.with || []).filter((_, i) => isGone(s.details.with_ids?.[i]));
function peopleIn(s) {
  const ids = s.details?.with_ids || [];
  const list = [{ id: s.user_id, name: nameOf(s.user_id) }, ...(s.details?.with || []).map((name, i) => (isVisible(ids[i]) ? { id: ids[i], name: nameOf(ids[i]) } : { id: isGone(ids[i]) ? 'gone' : null, name }))].filter((p) => p.id !== 'gone');
  return list.filter((p, i) => list.findIndex((x) => x.id === p.id && x.name === p.name) === i);
}
const peopleOf = (s) => peopleIn(s).map((p) => p.name);
const wasWith = (s, id) => Boolean(s.details?.with_ids?.includes(id));
function avatars(s, cls = '', link = false) {
  const people = peopleIn(s);
  const one = (id) => (link ? personLink(id, avatar(id, cls)) : avatar(id, cls));
  if (people.length < 2) return one(s.user_id);
  return `<span class="avatars">${people.slice(0, 3).map(({ id, name }) => (id ? one(id) : `<span class="avatar guest ${cls}">${esc(name.slice(0, 1))}</span>`)).join('')}</span>`;
}
// „Ben und Lena“, jeder Name mit Konto führt zur Profilseite
const peopleLinks = (s) => joinNames(peopleIn(s).map(({ id, name }) => (id ? personLink(id, esc(name)) : esc(name))));
// Kennzahl: Beschriftung oben, Zahl darunter
const metric = (label, value) => `<div class="metric"><span>${label}</span><b>${value}</b></div>`;
const dec1 = (n) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
const trains = (s) => `<small class="trains"><span>${sportIcon(s.sport)}${esc(sportName(s.sport))}</span>${timer(s)}</small>`;
// Grünes Banner: wer gerade trainiert, was und wie lange schon
function liveBanner(p) {
  const s = activeOf(p.id);
  return `<button class="live-banner" data-action="person" data-id="${p.id}">${avatar(p.id)}<span class="lb-who"><b>${esc(p.display_name)}</b><span>${sportIcon(s.sport)}<span>${esc(sportName(s.sport))}</span></span></span><span class="lb-time"><em>Live</em>${timer(s)}</span></button>`;
}
const livePills = () => state.profiles.filter((p) => p.id !== state.user.id && activeOf(p.id)).map(liveBanner).join('');

// Alles, was an einem Tag war: { 'JJJJ-MM-TT': { n, mins, sport } }
const dayCache = new WeakMap();
function daysOf(uid) {
  let byUser = dayCache.get(state.sessions);
  if (!byUser) dayCache.set(state.sessions, byUser = {});
  if (byUser[uid]) return byUser[uid];
  const out = {};
  for (const s of state.sessions) {
    if (s.user_id !== uid) continue;
    const d = (out[whenOf(s).day] ||= { keys: new Set(), mins: 0, sport: null, top: -1 });
    const mins = minutesOf(s);
    d.keys.add(groupKey(s));
    d.mins += mins;
    if (mins >= d.top) { d.top = mins; d.sport = s.sport; } // Icon: die längste Session des Tages
  }
  for (const d of Object.values(out)) { d.n = d.keys.size; }
  for (const day of histOf(uid)?.days || []) out[day] ||= { n: 1, mins: 0, sport: null, hidden: true };
  return (byUser[uid] = out);
}
const dayClass = (d, date) => (d ? 'active' : date > new Date() ? 'future' : 'free');
// Tippen auf einen Tag: Sessions ansehen, leeren Tag nachtragen
function dayAttrs(date, d) {
  const k = dayKey(date);
  const name = fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  if (d?.hidden) return `disabled aria-label="${name}, aktiv"`;
  if (d) return `data-action="list" data-from="${k}" data-to="${dayKey(addDays(date, 1))}" aria-label="${name}, aktiv"`;
  return date > new Date() || who() !== state.user.id ? `disabled aria-label="${name}"` : `data-action="manual" data-day="${k}" aria-label="${name}, nachtragen"`;
}
// Eine Woche: Kreis mit Sportart-Icon, freie und kommende Tage als leerer Kreis mit Datum
function weekStrip(ws) {
  const days = daysOf(who());
  const today = dayKey(new Date());
  return `<div class="strip">${WD.map((w, i) => {
    const date = addDays(ws, i);
    const d = days[dayKey(date)];
    return `<button class="sd ${dayClass(d, date)} ${dayKey(date) === today ? 'today' : ''}" ${dayAttrs(date, d)}><span>${w.slice(0, 1)}</span><i>${d?.sport ? sportIcon(d.sport) : date.getDate()}</i>${d?.n > 1 ? '<em></em>' : ''}</button>`;
  }).join('')}</div>`;
}

// Serie: Wochen in Folge mit erreichtem Wochenziel (aktive Tage), auch über den Jahreswechsel.
// Die laufende Woche zählt mit, sobald das Ziel erreicht ist. Vorher bleibt die Serie der Vorwochen stehen.
const goalOf = (uid) => Math.min(7, state.profiles.find((p) => p.id === uid)?.weekly_goal || 3);
function weekStreak(uid) {
  const goal = goalOf(uid);
  const ws = startOfWeek(new Date());
  const met = (w) => daysShowed(uid, w, addDays(w, 7)).size >= goal;
  let n = met(ws) ? 1 : 0;
  for (let w = addDays(ws, -7); met(w); w = addDays(w, -7)) n++;
  return n;
}

function homeView() {
  const uid = state.user.id;
  const active = activeOf(uid);
  const ws = startOfWeek(new Date());
  const n = daysShowed(uid, ws, addDays(ws, 7)).size;
  const goal = goalOf(uid);
  const streak = weekStreak(uid);

  const checkin = active
    ? `<section class="live-card"><button data-action="live" aria-label="Laufende Session ansehen"><span>${esc(sportName(active.sport))}</span><b>${timer(active)}</b></button>
        <button class="btn primary" data-action="finish">${ICON.stop}Beenden</button></section>`
    : `<button class="btn primary block big checkin" data-action="start">Check-in</button>`;

  return `<section class="band streak">
      <div class="band-head"><h2>Deine Woche</h2>
        <button class="pill ${n >= goal ? 'done' : ''}" data-action="profile" data-v="settings">${n >= goal ? ICON.check : ''}Wochenziel ${n}/${goal}</button></div>
      <div class="streak-row">
        <button class="flame ${streak ? '' : 'out'}" data-action="stats-at" data-range="week" aria-label="Serie: ${streak} ${streak === 1 ? 'Woche' : 'Wochen'} mit erreichtem Wochenziel">${ICON.flame}<b class="d${String(streak).length}">${streak}</b><span>${streak === 1 ? 'Woche' : 'Wochen'}</span></button>
        ${weekStrip(ws)}
      </div>
      ${checkin}
      <button class="btn outline block" data-action="manual">Training nachtragen</button>
    </section>
    ${monthsCard(uid)}
    ${crewCard(ws)}
    ${photosCard()}
    ${recentCard(uid)}
    ${weeksCard(uid)}
    ${sportsCard(uid)}`;
}

// Aktive Tage im laufenden Jahr, darunter der aktuelle Monat mit einem Punkt pro Tag. Die drei Monate davor klappen auf.
function monthsCard(uid) {
  const now = new Date();
  const y = now.getFullYear();
  const days = daysOf(uid);
  const count = (from, to) => daysShowed(uid, from, to).size;
  const [current, ...earlier] = [0, 1, 2, 3].map((back) => {
    const from = new Date(y, now.getMonth() - back, 1);
    const end = new Date(from.getFullYear(), from.getMonth() + 1, 1);
    const dots = nums(addDays(end, -1).getDate()).map((_, i) => {
      const date = new Date(from.getFullYear(), from.getMonth(), i + 1);
      return `<i class="${dayClass(days[dayKey(date)], date)}"></i>`;
    }).join('');
    const name = fmtDate(from, { month: 'long' });
    const n = count(from, end);
    return `<button class="mrow" data-action="stats-at" data-range="month" data-at="${dayKey(from)}" aria-label="${name}, ${n} aktive Tage"><span>${name}</span><b>${n}${ICON.next}</b><div>${dots}</div></button>`;
  });
  const open = Boolean(state.monthsOpen);
  const year = 'data-action="stats-at" data-range="year"';
  return `${sectionHead(y, year, 'Statistik')}<section class="card months">
    <button class="metric huge" ${year}><span>Aktive Tage</span><b>${count(new Date(y, 0, 1), new Date(y + 1, 0, 1))}</b></button>
    ${goalBlock()}
    ${current}
    <button class="months-more" data-action="months-more" aria-expanded="${open}">Frühere Monate${ICON.down}</button>
    <div class="months-old"${open ? '' : ' inert'}><div>${earlier.join('')}</div></div>
  </section>`;
}

// Jahresziel: nur für die eigene Person. Die Rechnung steht in goal.js
const yearGoal = () => Number(me()?.year_goals?.[new Date().getFullYear()]) || 0;
const myYear = () => yearSoFar(Object.keys(daysOf(state.user.id)).sort().map(dayDate), goalOf(state.user.id), new Date());
const statusPill = (o) => `<span class="pill ${o.status === 'on' || o.status === 'reached' ? 'done' : ''}">${o.status === 'on' || o.status === 'reached' ? ICON.check : ''}${STATUS[o.status]}</span>`;
function goalBlock() {
  const goal = yearGoal();
  if (!goal) return '<button class="btn outline block goal-new" data-action="goal-edit">Jahresziel festlegen</button>';
  const o = outlook(goal, myYear());
  return `<button class="goal-block" data-action="goal-page" aria-label="Jahresziel ${goal} aktive Tage, ${STATUS[o.status]}, voraussichtlich ${o.forecast}${nextStop(o) ? `, nächster Meilenstein ${nextStop(o)}` : ''}">
    <div class="goal-line">${statusPill(o)}<b>Ziel ${goal}</b></div>${goalTrack(o)}
    <div class="goal-line"><span>Voraussichtlich</span><b>${o.forecast}</b></div></button>`;
}
function goalView() {
  const y = new Date().getFullYear();
  const goal = yearGoal();
  const title = `Jahresziel ${y}`;
  if (!goal) return { title, html: `<section class="card">${goalBlock()}</section>` };
  const o = outlook(goal, myYear());
  const days = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
  return { title, html: `<section class="card goal-page">
      <div class="kpi-main"><button class="metric huge" data-action="list" data-from="${y}-01-01" data-to="${y + 1}-01-01"><span>Voraussichtlich</span><b>${o.forecast}</b></button>${statusPill(o)}</div>
      ${goalTrack(o)}
      <div class="goal-line"><span>Aktive Tage</span><b>${o.done}/${goal}</b></div>
      ${goalChart(o)}
      <div class="metrics tiles">
        ${metric(o.ahead < 0 ? 'Rückstand' : 'Vorsprung', days(Math.abs(o.ahead)))}
        ${metric('Fehlen noch', days(o.missing))}
        ${o.status === 'lost' || o.status === 'reached' ? '' : metric('Nötig pro Woche', dec1(o.perWeek))}
      </div>
    </section>
    <button class="btn outline block" data-action="goal-edit">Ziel ändern</button>` };
}
// Ziel festlegen: Tage pro Woche wählen, daraus kommt der Vorschlag fürs Jahr. Die Zahl bleibt frei änderbar.
function goalSheet(weekly, value) {
  const old = yearGoal();
  const so = myYear();
  const tips = weekly && suggest(weekly, so);
  const ws = startOfWeek(new Date());
  const from = addDays(ws, -84);
  const first = Object.keys(daysOf(state.user.id)).sort()[0];
  const avg = first && dayDate(first) <= from ? daysShowed(state.user.id, from, ws).size / 12 : 0;
  const html = `<div class="sheet-bar"><button type="button" class="link" data-action="close-sheet">Abbrechen</button><h2>Jahresziel ${new Date().getFullYear()}</h2></div>
    <form data-form="year-goal">
      <section class="card">
        <div class="goal-line"><span>Tage pro Woche</span>${avg ? `<span>Dein Schnitt ${dec1(avg)}</span>` : ''}</div>
        <div class="goal-week">${nums(7).map((_, i) => `<button type="button" class="${i + 1 === weekly ? 'on' : ''}" data-action="goal-week" data-n="${i + 1}" aria-pressed="${i + 1 === weekly}">${i + 1}</button>`).join('')}</div>
      </section>
      <section class="card">
        <div class="goal-line"><span>Aktive Tage im Jahr</span></div>
        <div class="stepper goal-step"><button type="button" data-action="goal-step" data-d="-5" aria-label="Fünf weniger">−</button>
          <input name="year_goal" type="number" inputmode="numeric" min="1" max="${so.total}" value="${value || tips.buffered}" required aria-label="Aktive Tage im Jahr">
          <button type="button" data-action="goal-step" data-d="5" aria-label="Fünf mehr">+</button></div>
        ${tips ? `<div class="chips goal-tips">${[...new Set([tips.buffered, tips.full])].map((n) => `<button type="button" class="chip" data-action="goal-tip" data-n="${n}">${n} Tage</button>`).join('')}</div>` : ''}
      </section>
      <button class="btn primary block big">Speichern</button>
      ${old ? '<button type="button" class="btn ghost danger block" data-action="goal-remove">Ziel entfernen</button>' : ''}
    </form>`;
  // Ist das Blatt schon offen, nur den Inhalt tauschen, sonst fährt es bei jedem Antippen neu hoch
  if (goalInput()) $sheet.querySelector('.sheet-body').innerHTML = html; else openSheet(html);
  markTip();
}
const goalInput = () => $sheet.querySelector('[name=year_goal]');
function markTip(value) {
  const input = goalInput();
  if (value) { input.value = Math.min(Number(input.max), Math.max(1, value)); pop(input, 0.92); }
  for (const b of $sheet.querySelectorAll('[data-action=goal-tip]')) b.classList.toggle('on', b.dataset.n === input.value);
}
async function saveGoal(value) {
  await run(async () => {
    const { [new Date().getFullYear()]: _, ...year_goals } = me().year_goals || {};
    if (value) year_goals[new Date().getFullYear()] = value;
    await api.updateProfile(state.user.id, { year_goals });
    Object.assign(me(), { year_goals });
    closeSheet();
    if (!value && topPage()?.kind === 'goal') state.pages.pop();
    changed();
    if (value && topPage()?.kind !== 'goal') openPage({ kind: 'goal' });
  }, value ? 'Jahresziel gespeichert.' : 'Jahresziel entfernt.');
}
const sectionHead = (title, attrs, link = 'Alle ansehen') => `<div class="section-head"><h3 class="section">${title}</h3><button class="link" ${attrs}>${link}</button></div>`;

// Neueste Bilder von allen auf Home, Tippen springt zum Beitrag im Feed
const withPhoto = indexed((sessions) => sessions.filter((s) => s.ended_at && s.photo_path));
const photoSessions = () => withPhoto(state.sessions).slice(0, 6);
function photosCard() {
  const list = photoSessions();
  if (!list.length) return '';
  return `${sectionHead('Neu im Feed', 'data-action="tab" data-tab="feed"')}<div class="photos">${list.map((s) => `<button class="photo-card" data-action="feed-at" data-id="${s.id}" aria-label="${esc(joinNames(peopleOf(s)))}, ${esc(sportName(s.sport))}"><i data-photo="${esc(s.photo_path)}"></i><span>${avatars(s, 'sm')}${esc(sportName(s.sport))}</span></button>`).join('')}</div>`;
}
// Alle Fotos einer Person als Kacheln, neueste zuerst. Tippen öffnet den Beitrag als Unterseite
function photoGrid(uid) {
  const list = withPhoto(state.sessions).filter((s) => s.user_id === uid);
  if (!list.length) return '<div class="empty">Noch keine Fotos.</div>';
  return `<div class="tiles-grid">${list.map((s) => `<button data-action="post" data-id="${s.id}" data-photo="${esc(s.photo_path)}" data-lazy data-thumb aria-label="${esc(sportName(s.sport))}, ${dayLabel(whenOf(s).day)}"></button>`).join('')}</div>`;
}
function postView({ id }) {
  const s = state.sessions.find((x) => x.id === id);
  return { title: s ? fmtDate(dayDate(whenOf(s).day), { day: 'numeric', month: 'long', year: 'numeric' }) : 'Session', html: s ? postCard(s) : '<div class="empty">Diese Session gibt es nicht mehr.</div>' };
}
// Umschalter auf den Profilseiten: erst die Fotos, daneben der Rest
const profileTabs = (view, other) => `<div class="seg seg2 profile-tabs" role="tablist">${[['photos', 'Fotos'], other].map(([k, l]) => `<button role="tab" aria-selected="${view === k}" class="${view === k ? 'on' : ''}" data-action="profile-view" data-v="${k}">${l}</button>`).join('')}</div>`;
function recentCard(uid) {
  const mine = state.sessions.filter((s) => s.user_id === uid && s.ended_at);
  if (!mine.length) return '';
  const y = new Date().getFullYear();
  return `${sectionHead('Letzte Trainings', `data-action="list" data-all="1" data-from="${y}-01-01" data-to="${y + 1}-01-01"`)}<section class="card list">${mine.slice(0, 5).map((s) => {
    const mins = minutesOf(s);
    const km = Number(s.details?.distance_km) || 0;
    const value = mins ? fmtDur(mins) : km ? fmtKm(km) : stepsOf(s) ? fmtSteps(stepsOf(s)) : '';
    return `<button class="row" data-action="feed-at" data-id="${s.id}"><span class="tname"><i class="sicon">${sportIcon(s.sport)}</i><span>${esc(sportName(s.sport))}<small>${dayLabel(whenOf(s).day)}</small></span></span><b>${value}${ICON.next}</b></button>`;
  }).join('')}</section>`;
}
// Womit du die letzten 30 Tage verbracht hast
function sportsCard(uid) {
  const to = addDays(startOfDay(new Date()), 1);
  const from = addDays(to, -30);
  const rows = sportRows(state.sessions.filter((s) => s.user_id === uid && s.ended_at && whenOf(s).t >= from && whenOf(s).t < to), `data-from="${dayKey(from)}" data-to="${dayKey(to)}"`);
  return rows ? `<h3 class="section">Letzte 30 Tage</h3><section class="card list">${rows}</section>` : '';
}
// Alle Freigegebenen mit ihrer Woche: wer gerade trainiert steht oben, dann du, dann der Rest
function crewCard(ws) {
  if (state.profiles.length < 2) return `<h3 class="section">Deine Crew</h3><section class="card"><button class="btn outline block first" data-action="friends">${ICON.friends}Freunde hinzufügen</button></section>`;
  const rank = (p) => (activeOf(p.id) ? 2 : 0) + (p.id === state.user.id ? 1 : 0);
  const sorted = [...state.profiles].sort((a, b) => rank(b) - rank(a));
  const resting = sorted.filter((p) => !activeOf(p.id)).map((p) => {
    const days = daysOf(p.id);
    const dots = nums(7).map((_, i) => { const date = addDays(ws, i); return `<i class="${dayClass(days[dayKey(date)], date)}"></i>`; }).join('');
    return `<button class="row" data-action="person" data-id="${p.id}" style="--c:${colorOf(p.id)}">${avatar(p.id)}<span class="crew-name">${esc(p.display_name)}</span><span class="wdots">${dots}</span><b>${daysShowed(p.id, ws, addDays(ws, 7)).size}/${goalOf(p.id)}</b></button>`;
  }).join('');
  return `<h3 class="section">Deine Crew</h3>${sorted.filter((p) => activeOf(p.id)).map(liveBanner).join('')}${resting ? `<section class="card list crew">${resting}</section>` : ''}`;
}

// Feed: Fotos von allen, neueste zuerst. Die Karten setzt drawFeed einzeln ein.
// Denselben Feed gibt es hinter jeder Zahl der Statistik, dort nur mit den passenden Trainings einer Person.
// at: wo steht, was er zeigt und wie weit er schon reicht (feedCount): state für den Tab, sonst die Unterseite 'list'
const feedView = () => '<div class="feed"></div>';
const endedSessions = indexed((sessions) => sessions.filter((s) => s.ended_at));
const feedSessions = (at) => (at === state ? endedSessions(state.sessions) : listItems(at).filter((s) => s.ended_at));
function feedItems(at, ended, from = 0) {
  const items = [];
  const live = from ? '' : at === state ? livePills() : listItems(at).some((s) => !s.ended_at) ? liveBanner(state.profiles.find((p) => p.id === at.uid)) : '';
  if (live) items.push(['live', `<div>${live}</div>`]);
  if (!ended.length && !(live && at !== state)) items.push(['empty', `<div class="empty">${at === state ? 'Noch keine Sessions.' : 'Keine Sessions in diesem Zeitraum.'}</div>`]);
  let lastDay = from ? whenOf(ended[from - 1]).day : '';
  for (const s of ended.slice(from, at.feedCount)) {
    const k = whenOf(s).day;
    // Nach Dauer, Distanz oder Schritten sortiert kann ein Tag mehrmals vorkommen: dann trägt jede Karte ihr Datum
    if (k !== lastDay || at.by) { items.push([at.by ? `${k} ${s.id}` : k, `<h3 class="day-head">${at === state ? dayLabel(k) : dayLabelYear(k)}</h3>`]); lastDay = k; }
    items.push([s.id, postCard(s)]);
  }
  if (ended.length > at.feedCount) items.push(['more', '<div class="feed-end"></div>']);
  return items;
}
// Nur neue und geänderte Karten anfassen, alle anderen bleiben samt Foto stehen
const feedCards = new WeakMap(); // Feed -> Map(Schlüssel -> { html, el })
const feedAt = new WeakMap(); // Feed -> state oder Unterseite, siehe feedItems
function drawFeed(box, page) {
  feedAt.set(box, page);
  const old = feedCards.get(box) || new Map();
  const cards = new Map();
  let at = box.firstElementChild;
  const fresh = document.createElement('template');
  for (const [key, html] of feedItems(page, feedSessions(page))) {
    let card = old.get(key);
    if (!card) {
      fresh.innerHTML = html;
      card = { html, el: fresh.content.firstElementChild };
    } else if (card.html !== html) {
      fresh.innerHTML = html;
      const el = fresh.content.firstElementChild;
      const [from, to] = [card.el, el].map((x) => x.querySelector('.post-photo'));
      if (from && to && from.dataset.photo === to.dataset.photo) to.replaceChildren(...from.children);
      if (at === card.el) at = el;
      card.el.replaceWith(el);
      card = { html, el };
    }
    if (card.el === at) at = at.nextElementSibling;
    else box.insertBefore(card.el, at);
    cards.set(key, card);
  }
  for (const [key, { el }] of old) if (!cards.has(key)) el.remove();
  feedCards.set(box, cards);
  photos.fill(box);
  const more = cards.get('more');
  if (more) watchMore(more.el);
}
// Ältere Karten kommen von selbst dazu, bevor das Ende in Sicht ist
const moreWatchers = new WeakMap(); // Scrollbereich -> Beobachter
function watchMore(end) {
  const root = end.closest('.scroll');
  if (!moreWatchers.has(root)) {
    moreWatchers.set(root, new IntersectionObserver((entries) => {
      const near = entries.findLast((e) => e.isIntersecting && e.target.isConnected);
      if (near && !root.classList.contains('off')) feedMore(near.target.closest('.feed'));
    }, { root, rootMargin: `${FEED_AHEAD}px 0px` }));
  }
  const watcher = moreWatchers.get(root);
  watcher.unobserve(end); // neu ansetzen, damit es sich auch meldet, wenn das Ende noch in der Nähe ist
  watcher.observe(end);
}
function feedMore(box) {
  const cards = feedCards.get(box);
  const more = cards?.get('more');
  if (!more) return;
  const at = feedAt.get(box);
  const from = at.feedCount;
  at.feedCount += FEED_MORE;
  const ended = feedSessions(at);
  const fresh = document.createElement('template');
  const items = feedItems(at, ended, from).filter(([key]) => key !== 'more');
  fresh.innerHTML = items.map(([, html]) => html).join('');
  photos.fill(fresh.content, box);
  const els = [...fresh.content.children];
  more.el.before(fresh.content);
  cards.delete('more');
  items.forEach(([key, html], i) => cards.set(key, { html, el: els[i] }));
  if (ended.length > at.feedCount) { cards.set('more', more); watchMore(more.el); } else more.el.remove();
}
// Zu einem Beitrag springen. Der erste steht schon oben
function scrollToPost(id) {
  const post = stage().querySelector(`#post-${CSS.escape(id)}`);
  if (post && post !== stage().querySelector('.post')) stage().scrollTop = post.offsetTop - stage().querySelector('.top').offsetHeight - 8;
}
// Karte einer Session, im Feed und hinter den Zahlen der Statistik
function postCard(s) {
  const uid = state.user.id;
  const d = s.details || {};
  const sp = sportById(s.sport);
  const mins = minutesOf(s);
  const km = Number(d.distance_km) || 0;
  const facts = mins || !d.no_clock ? [fmtDur(mins)] : [];
  if (km) facts.push(`${dec1(km)} km`);
  if (km && mins && sp.pace) { const p = Math.round((mins / km) * 60); facts.push(`Ø ${Math.floor(p / 60)}:${pad(p % 60)} /km`); }
  if (km && mins && sp.speed) facts.push(`Ø ${dec1(km / (mins / 60))} km/h`);
  if (stepsOf(s)) facts.push(`${fmtSteps(stepsOf(s))} Schritte`);
  const tags = catTags(s);
  const joined = [...new Set(groupOf(s).map((x) => x.sport))];
  const round = roundOf(s);
  // Ohne Kategorie steht die Sportart an ihrer Stelle, bei Schritten sagt es schon die Zahl
  const what = tags.length ? tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('') : stepsOf(s) ? '' : `<span class="post-name">${esc(sportName(s.sport))}</span>`;
  return `<article class="post" id="post-${s.id}" style="--c:${colorOf(s.user_id)}">
    <header>${avatars(s, '', true)}
      <div class="post-who"><b>${peopleLinks(s)}</b>${d.no_clock ? '' : `<time>${fmtTime(s.started_at)} Uhr</time>`}</div>
      <div class="post-round"><b>Tag ${round.day}</b>${round.nth > 1 ? `<span>${round.nth}. Session</span>` : ''}</div>
      ${s.user_id === uid ? `<button class="more-btn" data-action="post-menu" data-id="${s.id}" aria-label="Bearbeiten oder löschen">${ICON.more}</button>` : ''}</header>
    ${s.photo_path ? `<div class="post-photo" data-photo="${esc(s.photo_path)}" data-lazy data-alt="Foto zur Session" data-action="photo"></div>` : ''}
    <div class="post-body">
      ${d.title ? `<h4 class="post-title">${esc(d.title)}</h4>` : ''}
      <div class="post-line"><i class="sicon" role="img" aria-label="${esc(sportName(s.sport))}">${sportIcon(s.sport)}</i>${facts.map((f) => `<b>${f}</b>`).join('')}${what}${joined.map((id) => `<span class="tag joined" aria-label="Eine Session mit ${esc(sportName(id))}">+ ${sportIcon(id)}${esc(sportName(id))}</span>`).join('')}</div>
      ${s.note ? `<p class="post-note">${esc(s.note)}</p>` : ''}
    </div>
    ${socialBar(s)}
  </article>`;
}

// ---------- Reaktionen und Kommentare ----------
const EMOJIS = ['💪', '🔥', '👏', '❤️', '😂', '😍', '🥵', '🤯', '🏆', '🎉', '👀'];
const bySession = indexed((rows) => groupedBy(rows, (x) => x.session_id));
const commentsOf = (id) => bySession(state.comments).get(id) || [];
const isReaction = (r, x) => r.session_id === x.session_id && r.user_id === x.user_id && r.emoji === x.emoji;
function socialBar(s) {
  const byEmoji = new Map();
  for (const r of bySession(state.reactions).get(s.id) || []) byEmoji.set(r.emoji, [...(byEmoji.get(r.emoji) || []), r.user_id]);
  const chips = [...byEmoji].map(([emoji, ids]) => {
    const mine = ids.includes(state.user.id);
    return `<button class="react ${mine ? 'on' : ''}" data-action="react" data-id="${s.id}" data-emoji="${esc(emoji)}" aria-pressed="${mine}" aria-label="${esc(emoji)} von ${esc(joinNames(ids.map(nameOf)))}">${esc(emoji)}${ids.length > 1 ? `<b>${ids.length}</b>` : ''}</button>`;
  }).join('');
  const comments = commentsOf(s.id);
  return `<div class="social" data-social="${s.id}">
    <div class="social-row">${chips}
      <button class="react add" data-action="react-menu" data-id="${s.id}" aria-label="Reagieren">${ICON.smiley}</button>
      <button class="react add" data-action="comments" data-id="${s.id}" aria-label="Kommentieren">${ICON.comment}</button>
    </div>
    ${comments.length ? `<button class="social-comments" data-action="comments" data-id="${s.id}">${comments.length > 2 ? `<span class="more">Alle ${comments.length} Kommentare ansehen</span>` : ''}${comments.slice(-2).map((c) => `<span><b>${esc(nameOf(c.user_id))}</b> ${esc(c.body)}</span>`).join('')}</button>` : ''}
  </div>`;
}
// Nur die Leiste der Karte austauschen, damit die Fotos beim Reagieren nicht neu laden
function socialChanged(id) {
  state.rev++;
  saveCache();
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  document.querySelectorAll(`[data-social="${id}"]`).forEach((el) => {
    const feed = el.closest('.feed');
    if (feed) feedCards.get(feed).get(id).html = postCard(s);
    else drawn.delete(el.closest('.scroll').firstElementChild); // der gemerkte Stand passt nicht mehr
    el.outerHTML = socialBar(s);
  });
}
// Sofort anzeigen und der Reihe nach speichern, auch bei schnellem Tippen
let reactQueue = Promise.resolve();
function toggleReaction(id, emoji) {
  const row = { session_id: id, user_id: state.user.id, emoji };
  const on = !state.reactions.some((r) => isReaction(r, row));
  const show = (v) => {
    state.reactions = [...state.reactions.filter((r) => !isReaction(r, row)), ...(v ? [row] : [])];
    socialChanged(id);
  };
  show(on);
  if (on) pop([...stage().querySelectorAll(`[data-social="${id}"] .react`)].find((x) => x.dataset.emoji === emoji), 0.5);
  reactQueue = reactQueue.then(() => api.setReaction(row, on)).then(
    () => { state.rev++; }, // ein Laden von davor ist jetzt veraltet
    (e) => { if (state.user?.id === row.user_id) { show(!on); toast(errMsg(e), true); } },
  );
}
// Erstes Emoji aus einer Eingabe, auch zusammengesetzte wie 🏋️‍♀️ oder Flaggen
function firstEmoji(text) {
  const parts = window.Intl?.Segmenter ? [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(text)].map((x) => x.segment) : [text.trim()];
  return parts.find((p) => /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20e3/u.test(p) && p.length <= 16);
}
function reactMenu(btn) {
  const b = btn.getBoundingClientRect();
  const { id } = btn.dataset;
  const mine = new Set(state.reactions.filter((r) => r.session_id === id && r.user_id === state.user.id).map((r) => r.emoji));
  const width = Math.min(312, window.innerWidth - 24);
  const left = Math.max(12, Math.min(b.left, window.innerWidth - width - 12));
  $sheet.innerHTML = `<div class="backdrop clear" data-action="close-sheet"></div>
    <div class="menu emoji-menu" style="left:${Math.round(left)}px;width:${width}px;${b.top > 190 ? `bottom:${Math.round(window.innerHeight - b.top + 8)}px` : `top:${Math.round(b.bottom + 8)}px`}">
      ${EMOJIS.map((e) => `<button class="${mine.has(e) ? 'on' : ''}" data-action="react" data-id="${id}" data-emoji="${e}" aria-label="${e}">${e}</button>`).join('')}
      <input data-react-input="${id}" placeholder="+" aria-label="Anderes Emoji" autocomplete="off" autocorrect="off">
    </div>`;
  $sheet.classList.add('open');
}
function commentList(id) {
  const list = commentsOf(id);
  const today = dayKey(new Date());
  return list.map((c) => {
    const day = dayKey(c.created_at);
    const when = day === today ? `${fmtTime(c.created_at)} Uhr` : fmtDate(new Date(c.created_at), { day: 'numeric', month: 'short' });
    return `<div class="comment" style="--c:${colorOf(c.user_id)}">${personLink(c.user_id, avatar(c.user_id))}<div><header><b>${personLink(c.user_id, esc(nameOf(c.user_id)))}</b><time>${when}</time>${c.user_id === state.user.id ? `<button type="button" data-action="comment-delete" data-id="${c.id}">Löschen</button>` : ''}</header><p>${esc(c.body)}</p></div></div>`;
  }).join('') || '<div class="empty">Noch keine Kommentare.</div>';
}
function commentsSheet(id) {
  openSheet(`<div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Fertig</button>
      <h2>Kommentare</h2><span></span>
    </div>
    <div class="comment-list" id="comment-list" data-id="${id}">${commentList(id)}</div>
    <form class="comment-form" data-form="comment" data-id="${id}">
      <input name="body" maxlength="500" placeholder="Kommentar" aria-label="Kommentar" autocomplete="off" enterkeyhint="send">
      <button class="send" aria-label="Senden">${ICON.send}</button>
    </form>`, 'comments');
  fitKeyboard();
  const el = document.getElementById('comment-list');
  el.scrollTop = el.scrollHeight;
  if (!commentsOf(id).length) $sheet.querySelector('.comment-form input').focus();
}
function drawComments(toEnd) {
  const el = document.getElementById('comment-list');
  if (!el) return;
  el.innerHTML = commentList(el.dataset.id);
  photos.fill(el);
  if (toEnd) el.scrollTop = el.scrollHeight;
}
// Das Kommentarfeld bleibt über der iPhone-Tastatur
function fitKeyboard() {
  const body = $sheet.querySelector('.sheet-body.comments');
  const vv = window.visualViewport;
  if (!body || !vv) return;
  const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  body.style.bottom = `${kb}px`;
  body.style.maxHeight = kb > 80 ? `${vv.height - 12}px` : '';
  body.classList.toggle('typing', kb > 80);
}

// Statistik einer Person (who). Zeitraum oben = Einheit der Balken, gewechselt wird per Wischen.
function periodOf(range, anchor) {
  const y = anchor.getFullYear();
  if (range === 'week') {
    const from = startOfWeek(anchor);
    const isoYear = addDays(from, 3).getFullYear();
    return { from, to: addDays(from, 7), prevFrom: addDays(from, -7), title: `KW ${isoWeek(from)}${isoYear !== new Date().getFullYear() ? ` ${isoYear}` : ''}`, prevName: 'Vorwoche' };
  }
  if (range === 'month') {
    const m = anchor.getMonth();
    return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1), prevFrom: new Date(y, m - 1, 1), title: fmtDate(anchor, { month: 'long', year: 'numeric' }), prevName: 'Vormonat' };
  }
  return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1), prevFrom: new Date(y - 1, 0, 1), title: String(y), prevName: 'Vorjahr' };
}
// Nachbarzeitraum (-1 davor, 1 danach) oder null, wenn es dort nichts gibt
function neighbour(dir) {
  const range = period().statsRange || 'month';
  const p = periodOf(range, period().statsAnchor || new Date());
  if (dir > 0) return p.to <= new Date() ? p.to : null;
  const uid = who();
  return state.sessions.some((s) => s.user_id === uid && whenOf(s).t < p.from) ? p.prevFrom : null;
}
function statsPage(range, anchor) {
  const uid = who();
  const now = new Date();
  const y = anchor.getFullYear();
  const { from, to, prevFrom, title, prevName } = periodOf(range, anchor);
  const inRange = (s, a, b) => s.user_id === uid && s.ended_at && whenOf(s).t >= a && whenOf(s).t < b;
  const mine = state.sessions.filter((s) => inRange(s, from, to));
  const days = daysShowed(uid, from, to).size;
  const early = hidden(uid, dayKey(from)); // nur fertige Zahlen: nichts zum Antippen, pro Woche nur die Tage
  const old = histIn(uid, from, to);
  const count = sessionsIn(uid, from, to) + old.n;
  const mins = mine.reduce((a, s) => a + minutesOf(s), 0) + old.mins;
  const km = mine.reduce((a, s) => a + (Number(s.details?.distance_km) || 0), 0) + old.km;
  const steps = mine.reduce((a, s) => a + stepsOf(s), 0) + old.steps;

  // Vergleich mit dem vorherigen Zeitraum (bis zum gleichen Zeitpunkt)
  let delta = '';
  const hasEarlier = state.sessions.some((s) => s.user_id === uid && whenOf(s).t < from) || histOf(uid)?.days[0] < dayKey(from);
  if (prevFrom && hasEarlier) {
    const elapsed = Math.min(now, to) - from; // laufender Zeitraum: bis heute vergleichen
    const prevDays = daysShowed(uid, prevFrom, new Date(prevFrom.getTime() + elapsed)).size;
    const d = days - prevDays;
    const art = prevName === 'Vorwoche' ? 'zur' : 'zum';
    // Kein Unterschied oder Zeitraum gerade erst angefangen: der Vergleich sagt nichts
    const fresh = to > now && elapsed < { week: 1, month: 7, year: 28 }[range] * 864e5;
    if (d && !fresh) delta = `<button class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}" data-action="shift" data-d="-1">${d > 0 ? '+' : ''}${d} ${art} ${prevName}</button>`;
  }

  // Woche: Kreise und Trainingszeit pro Tag, Monat: Kalender, Jahr: aktive Tage pro Monat und ein Punkt pro Tag
  const dayMap = daysOf(uid);
  let chart;
  if (range === 'week') {
    const perDay = nums(7).map((_, i) => ({ date: addDays(from, i), d: dayMap[dayKey(addDays(from, i))] }));
    chart = weekStrip(from) + (perDay.some((x) => x.d?.mins) ? barChart(perDay.map((x) => ({
      v: x.d?.mins || 0, text: x.d?.mins ? fmtDur(x.d.mins).replace(' ', '<br>') : '', label: '', attrs: x.d ? dayAttrs(x.date, x.d) : 'disabled',
    })), 90) : '');
  } else if (range === 'month') {
    const blanks = nums((from.getDay() + 6) % 7).map(() => '<span></span>').join('');
    const cells = nums(new Date(y, from.getMonth() + 1, 0).getDate()).map((_, i) => {
      const date = new Date(y, from.getMonth(), i + 1);
      const d = dayMap[dayKey(date)];
      return `<button class="cd ${dayClass(d, date)} ${dayKey(date) === dayKey(now) ? 'today' : ''}" ${dayAttrs(date, d)}><i>${d?.sport ? sportIcon(d.sport) : ''}</i><span>${i + 1}</span>${d?.n > 1 ? '<em></em>' : ''}</button>`;
    }).join('');
    chart = `<div class="cal"><div class="cal-head">${WD.map((w) => `<span>${w}</span>`).join('')}</div><div class="cal-grid">${blanks}${cells}</div></div>`;
  } else {
    chart = barChart(nums(12).map((_, m) => {
      const at = new Date(y, m, 1);
      const v = daysShowed(uid, at, new Date(y, m + 1, 1)).size;
      return { v, text: v || '', label: 'JFMAMJJASOND'[m], attrs: v ? `data-action="stats-at" data-range="month" data-at="${dayKey(at)}" aria-label="${fmtDate(at, { month: 'long' })}, ${v} aktive Tage"` : 'disabled' };
    }), 31) + `<div class="yr-grid">${nums(12).map((_, m) => `<div class="yr-row"><span>${'JFMAMJJASOND'[m]}</span><div class="dots">${nums(new Date(y, m + 1, 0).getDate()).map((__, d) => {
      const date = new Date(y, m, d + 1);
      return `<i class="${dayClass(dayMap[dayKey(date)], date)}"></i>`;
    }).join('')}</div></div>`).join('')}</div>`;
  }

  const span = early ? 'disabled' : `data-from="${dayKey(from)}" data-to="${dayKey(to)}"`;
  const tile = (label, value, by = '') => `<button class="metric" data-action="list" data-by="${by}" ${span}><span>${label}</span><b>${value}</b></button>`;
  const showTime = timeKnown(mine, old);
  const summary = early && range === 'week' ? '' : [
    showTime ? tile('Zeit', fmtDur(mins), 'time') : '',
    tile('Sessions', count),
    showTime ? tile('Ø Session', fmtDur(Math.round(mins / (countSessions(timed(mine)) + old.timedN))), 'time') : '',
    km ? tile('Distanz', `${km < 100 ? dec1(km) : Math.round(km)} km`, 'km') : '',
    steps ? tile('Schritte', fmtSteps(steps), 'steps') : '',
  ].join('');

  const sports = early && range === 'week' ? '' : sportRows(mine, span, old, showTime);

  return `<section class="card">
      <div class="period">
        <button data-action="shift" data-d="-1" aria-label="Zeitraum davor">${ICON.prev}</button>
        <h2>${esc(title)}</h2>
        <button data-action="shift" data-d="1" aria-label="Zeitraum danach" ${to > now ? 'disabled' : ''}>${ICON.next}</button>
      </div>
      <div class="kpi-main"><button class="metric huge" data-action="list" data-by="" ${span}><span>Aktive Tage</span><b>${days}</b></button>${delta}</div>
      ${chart}
      <div class="metrics tiles">${summary}</div>
    </section>
    ${sports ? `<h3 class="section">Sportarten</h3><section class="card list">${sports}</section>` : ''}`;
}
// Sportarten: Icon, Balken nach Anzahl, rechts Anzahl und Zeit
function sportRows(list, span, old = { sports: [] }, showTime = timeKnown(list)) {
  const bySport = {};
  for (const s of list) { const x = (bySport[s.sport] ||= { keys: new Set(), mins: 0 }); x.keys.add(groupKey(s)); x.mins += minutesOf(s); }
  for (const x of Object.values(bySport)) x.n = x.keys.size;
  for (const o of old.sports) { const x = (bySport[o.id] ||= { n: 0, mins: 0 }); x.n += o.n; x.mins += o.mins; }
  const ranked = Object.entries(bySport).sort((a, b) => b[1].n - a[1].n || b[1].mins - a[1].mins);
  return ranked.map(([id, x]) => `<button class="sport-row" data-action="list" data-sport="${esc(id)}" ${span}>
      <i class="sicon">${sportIcon(id)}</i>
      <div class="sport-main"><div class="sport-line"><span>${esc(sportById(id).label)}</span><b>${x.n}×</b></div>
        <div class="sport-bar"><div style="width:${(x.n / ranked[0][1].n) * 100}%"></div></div></div>
      ${showTime ? `<span class="sport-time">${x.mins ? fmtDur(x.mins) : ''}</span>` : ''}</button>`).join('');
}
// Schlanke Balken mit dem Wert direkt darüber. items: { v, text, label, attrs }
function barChart(items, min = 1) {
  const top = Math.max(min, ...items.map((b) => b.v));
  return `<div class="bars" style="--n:${items.length}">${items.map((b) => `<button class="bar" ${b.attrs}>
      <div><i style="height:${(b.v / top) * 100}%"><em>${b.text}</em></i></div>${b.label ? `<span>${b.label}</span>` : ''}</button>`).join('')}</div>`;
}
// Die letzten zwölf Wochen: aktive Tage pro Woche
function weeksCard(uid) {
  const ws = startOfWeek(new Date());
  const items = nums(12).map((_, i) => {
    const w = addDays(ws, (i - 11) * 7);
    const v = daysShowed(uid, w, addDays(w, 7)).size;
    return { v, text: v || '', label: isoWeek(w), attrs: `data-action="stats-at" data-range="week" data-at="${dayKey(w)}" aria-label="KW ${isoWeek(w)}, ${v} aktive Tage"` };
  });
  return `<h3 class="section">Letzte 12 Wochen</h3><section class="card weeks"><div class="chart-label">Aktive Tage pro Kalenderwoche</div>${barChart(items, 7)}</section>`;
}

const dayRecords = indexed((byDay) => {
  const days = Object.keys(byDay);
  return { run: longestRun(days), weeks: perfectWeeks(days), top: milestones(days).reduce((a, m) => (m.n >= (a?.n || 0) ? m : a), null) };
});
function statsView() {
  const uid = who();
  const now = new Date();
  const range = period().statsRange || 'month';
  // Rekorde über alle geladenen Sessions
  const all = state.sessions.filter((s) => s.user_id === uid && s.ended_at);
  const kmOf = (s) => Number(s.details?.distance_km) || 0;
  const long = all.reduce((a, s) => (minutesOf(s) > (a ? minutesOf(a) : 0) ? s : a), null);
  const far = all.reduce((a, s) => ((Number(s.details?.distance_km) || 0) > (Number(a?.details?.distance_km) || 0) ? s : a), null);
  const one = (x) => `data-from="${whenOf(x).day}" data-to="${dayKey(addDays(x.started_at, 1))}" data-id="${x.id}"`;
  // { sport, day, mins, km, attrs }, aus den Trainings oder den fertigen Zahlen
  const pick = (s, o, v) => {
    const own = s && { sport: s.sport, day: whenOf(s).day, mins: minutesOf(s), km: kmOf(s), attrs: one(s) };
    return o && o[v] > (own?.[v] || 0) ? { ...o, attrs: 'disabled' } : own;
  };
  const longest = pick(long, histOf(uid)?.longest, 'mins');
  const farthest = pick(far, histOf(uid)?.farthest, 'km');
  let best = { v: 0, w: null };
  const firstDay = Object.keys(daysOf(uid)).sort()[0];
  for (let w = startOfWeek(firstDay ? dayDate(firstDay) : now); w <= now; w = addDays(w, 7)) {
    const v = daysShowed(uid, w, addDays(w, 7)).size;
    if (v > best.v) best = { v, w };
  }
  const when = (d) => fmtDate(new Date(d), { day: 'numeric', month: 'long', year: 'numeric' });
  const rec = (label, sub, value, attrs) => `<button class="row" data-action="list" ${attrs}><span>${label}<small>${sub}</small></span><b>${value}${ICON.next}</b></button>`;
  const span = (from, to) => (hidden(uid, from) ? 'disabled' : `data-from="${from}" data-to="${to}"`);
  const { run, weeks, top } = dayRecords(daysOf(uid));
  const open = (label, sub, value, kind) => `<button class="row" data-action="records" data-kind="${kind}"><span>${label}<small>${sub}</small></span><b>${value}${ICON.next}</b></button>`;
  const records = [
    longest && rec('Längste Session', `${sportById(longest.sport).label}, ${when(dayDate(longest.day))}`, fmtDur(longest.mins), longest.attrs),
    farthest?.km > 0 && rec('Weiteste Strecke', `${sportById(farthest.sport).label}, ${when(dayDate(farthest.day))}`, fmtKm(farthest.km), farthest.attrs),
    run?.n > 1 && rec('Tage am Stück', `${when(dayDate(run.from))} bis ${when(dayDate(run.to))}`, run.n, span(run.from, plusDays(run.to, 1))),
    best.w && rec('Beste Woche', `KW ${isoWeek(best.w)} ${addDays(best.w, 3).getFullYear()}`, `${best.v} ${best.v === 1 ? 'Tag' : 'Tage'}`, span(dayKey(best.w), dayKey(addDays(best.w, 7)))),
    weeks.length && open('Perfekte Wochen', 'Sieben von sieben Tagen', weeks.length, 'weeks'),
    top && open('Meilensteine', `${top.n}. aktiver Tag am ${when(dayDate(top.day))}`, top.n, 'miles'),
  ].filter(Boolean).join('');

  return `<div class="seg seg3" role="tablist">
      ${[['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([k, l]) => `<button class="${range === k ? 'on' : ''}" data-action="range" data-range="${k}">${l}</button>`).join('')}
    </div>
    ${recapCard(range === 'year' && state.statsAnchor ? state.statsAnchor.getFullYear() : now.getFullYear())}
    <div class="pager" id="pager">
      <div class="page">${statsPage(range, period().statsAnchor || now)}</div>
    </div>
    ${uid === state.user.id ? `<h3 class="section">Jahresziel ${now.getFullYear()}</h3><section class="card">${goalBlock()}</section>` : ''}
    ${weeksCard(uid)}
    ${records ? `<h3 class="section">Rekorde</h3>
    <section class="card list">${records}</section>` : ''}`;
}

// Alle perfekten Wochen oder Meilensteine, nach Jahren, neueste zuerst
function recordsSheet(kind) {
  recap = null;
  const days = Object.keys(daysOf(who()));
  const date = (key) => fmtDate(dayDate(key), { day: 'numeric', month: 'long' });
  const items = kind === 'weeks'
    ? perfectWeeks(days).map((w) => ({ year: weekYear(w), label: `KW ${isoWeek(dayDate(w))}`, value: `${date(w)} bis ${date(plusDays(w, 6))}`, attrs: `data-action="stats-at" data-range="week" data-at="${w}"` }))
    : milestones(days).map((m) => ({ year: Number(m.day.slice(0, 4)), label: `${m.n}. aktiver Tag`, value: date(m.day), attrs: hidden(who(), m.day) ? 'disabled' : `data-action="list" data-from="${m.day}" data-to="${plusDays(m.day, 1)}"` }));
  const years = [...new Set(items.map((x) => x.year))].sort((a, b) => b - a);
  openSheet(`<div class="sheet-bar"><button type="button" class="link" data-action="close-sheet">Schließen</button><h2>${kind === 'weeks' ? 'Perfekte Wochen' : 'Meilensteine'}</h2></div>
    ${years.map((y) => `<h3 class="day-head">${y}</h3><section class="card list">${items.filter((x) => x.year === y).reverse().map((x) =>
      `<button class="row" ${x.attrs}><span>${x.label}</span><small>${x.value}</small></button>`).join('')}</section>`).join('')}`);
}

// Jahresrückblick: nur für abgeschlossene Jahre, sonst für das letzte
function recapCard(year) {
  const now = new Date().getFullYear();
  const y = Math.min(year, now - 1);
  return daysShowed(who(), new Date(y, 0, 1), new Date(y + 1, 0, 1)).size
    ? `<button class="recap-card" data-action="recap" data-year="${y}"><b>${who() === state.user.id ? 'Dein ' : ''}Rückblick ${y}</b>${ICON.next}</button>` : '';
}
let recap = null; // { pages, i }
function openRecap(year) {
  const uid = who();
  const own = uid === state.user.id;
  const old = histOf(uid);
  // Mit wem am häufigsten trainiert wurde
  const together = (p) => state.sessions.filter((s) => s.user_id === uid && whenOf(s).day.startsWith(String(year)) && wasWith(s, p.id)).length
    + (old?.joint[p.id] || []).filter((d) => d.startsWith(String(year))).length;
  const partner = state.profiles.filter((p) => p.id !== uid && (own || together(p))).sort((a, b) => together(b) - together(a))[0];
  const of = (id, mate) => state.sessions.filter((s) => s.user_id === id && s.ended_at).map((s) => ({
    day: whenOf(s).day, sport: s.sport, mins: minutesOf(s), key: groupKey(s), joint: Boolean(mate) && wasWith(s, mate),
  }));
  const data = yearRecap(year, of(uid, partner?.id), partner ? of(partner.id, uid) : [], partner?.display_name,
    { mine: old, theirs: histOf(partner?.id), joint: [...(old?.joint[partner?.id] || []), ...(histOf(partner?.id)?.joint[uid] || [])] });
  if (!data) return;
  recap = { pages: recapPages(data, nameOf(uid), { esc, fmtDur, own, links: !old }), i: 0 };
  $sheet.classList.add('open');
  $sheet.innerHTML = recapView(recap.pages, 0);
}
function recapGo(d) {
  const i = recap.i + d;
  if (i >= recap.pages.length) { closeSheet(); return; }
  if (i < 0) return;
  recap.i = i;
  $sheet.innerHTML = recapView(recap.pages, i);
}
document.addEventListener('keydown', (e) => {
  if (!recap) return;
  if (e.key === 'ArrowRight') recapGo(1);
  if (e.key === 'ArrowLeft') recapGo(-1);
  if (e.key === 'Escape') closeSheet();
});

// Feed hinter einer Zahl der Statistik: { uid, from, to, sport, by, all, feedCount }, Tage als 'JJJJ-MM-TT', to ausschließlich.
// uid = wessen Trainings, all = über alle Zeiträume
const dayDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
function spanTitle(from, to) {
  const a = dayDate(from);
  const last = addDays(dayDate(to), -1);
  if (dayKey(last) === from) return fmtDate(a, { day: 'numeric', month: 'long' });
  for (const range of ['week', 'month', 'year']) {
    const p = periodOf(range, a);
    if (dayKey(p.from) === from && dayKey(p.to) === to) return p.title;
  }
  const f = (d) => fmtDate(d, { day: 'numeric', month: 'short' });
  return `${f(a)} bis ${f(last)}`;
}
function listItems(l) {
  const kmOf = (s) => Number(s.details?.distance_km) || 0;
  const out = state.sessions.filter((s) => s.user_id === l.uid
    && (s.ended_at || !l.sport) && (!l.sport || s.sport === l.sport)
    && (l.all || (whenOf(s).day >= l.from && whenOf(s).day < l.to))
    && (!l.mate || peopleOf(s).includes(l.mate)) && (!l.weekday || (new Date(s.started_at).getDay() + 6) % 7 === Number(l.weekday))
    && (l.by !== 'time' || minutesOf(s)) && (l.by !== 'km' || kmOf(s)) && (l.by !== 'steps' || stepsOf(s)));
  if (l.by === 'time') out.sort((a, b) => minutesOf(b) - minutesOf(a));
  if (l.by === 'km') out.sort((a, b) => kmOf(b) - kmOf(a));
  if (l.by === 'steps') out.sort((a, b) => stepsOf(b) - stepsOf(a));
  return out;
}
function listView(l) {
  const items = listItems(l);
  const title = l.mate ? `Mit ${l.mate}` : l.weekday ? fmtDate(dayDate(`2026-01-0${5 + Number(l.weekday)}`), { weekday: 'long' }) : l.sport ? sportById(l.sport).label : l.by === 'time' ? 'Trainingszeit' : l.by === 'km' ? 'Distanz' : l.by === 'steps' ? 'Schritte' : 'Sessions';
  const html = `<div class="seg seg2" role="tablist">
      <button class="${l.all ? '' : 'on'}" data-action="list-all" data-all="">${esc(spanTitle(l.from, l.to))}</button>
      <button class="${l.all ? 'on' : ''}" data-action="list-all" data-all="1">Alle</button>
    </div>
    ${feedView()}`;
  return { title, count: l.by ? items.length : countSessions(items), html };
}

// Wischen: die Nachbarseiten entstehen erst beim Ziehen und folgen dem Finger
let swipe = null;
function swipeStart(e) {
  const pager = e.target.closest('#pager');
  if (!pager || swipe || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  swipe = { pager, id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, on: false };
}
function swipeBegin() {
  const range = period().statsRange || 'month';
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
    if (dir && pager.isConnected) { period().statsAnchor = anchor; render(); }
  }, 250);
}
$app.addEventListener('pointerdown', swipeStart);
$app.addEventListener('pointermove', swipeMove);
$app.addEventListener('pointerup', swipeEnd);
$app.addEventListener('pointercancel', swipeEnd);

// Unterseite nach rechts wischen: zurück. Die vorige Seite liegt darunter und wird beim Ziehen sichtbar.
let back = null;
function backStart(e) {
  if (!topPage() || back || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (!e.target.closest('#scroll')) return;
  // Waagerecht scrollbare Bereiche behalten ihr Wischen, außer der Finger startet am linken Rand
  if (e.clientX > 28 && e.target.closest('.photos, .pager, input, textarea')) return;
  back = { el: document.getElementById('scroll'), id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, on: false };
}
function backMove(e) {
  if (!back || back.settling || e.pointerId !== back.id) return;
  const dx = e.clientX - back.x;
  const dy = Math.abs(e.clientY - back.y);
  if (!back.on) {
    if (dx < -8 || (dy > 10 && dy > Math.abs(dx))) { back = null; return; }
    if (dx < 8) return;
    back.on = true;
    back.under = paint(state.tab, state.pages.slice(0, -1));
    back.under.classList.add('under');
    back.under.inert = true;
    back.under.classList.remove('off');
    photos.wake(back.under);
    tick();
    back.under.scrollTop = topPage().y;
    back.el.classList.add('dragging');
    try { back.el.setPointerCapture(e.pointerId); } catch { /* Finger schon weg */ }
  }
  back.dx = Math.max(0, dx);
  back.el.style.transform = `translateX(${back.dx}px)`;
}
function backEnd(e) {
  if (!back || back.settling || e.pointerId !== back.id) return;
  if (!back.on) { back = null; return; }
  const { el, under, dx } = back;
  const fast = dx > 30 && dx / Math.max(1, e.timeStamp - back.at) > 0.35;
  const go = e.type === 'pointerup' && (fast || dx > el.clientWidth * 0.35);
  back.settling = true;
  el.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.8, 0.3, 1)';
  el.style.transform = `translateX(${go ? 100 : 0}%)`;
  setTimeout(() => {
    back = null;
    under.classList.replace('under', 'off');
    under.inert = false;
    if (go && el.isConnected) closePage();
    el.classList.remove('dragging');
    el.style.transition = el.style.transform = '';
  }, 230);
}
$app.addEventListener('pointerdown', backStart);
$app.addEventListener('pointermove', backMove);
$app.addEventListener('pointerup', backEnd);
$app.addEventListener('pointercancel', backEnd);
$app.addEventListener('click', (e) => { if (back?.on) { e.preventDefault(); e.stopPropagation(); } }, true);
// Profilseite einer Person: wer gerade trainiert, das Jahr in Zahlen, Bilder und die ganze Statistik
function personView({ id, view = 'photos' }) {
  const now = new Date();
  const y = now.getFullYear();
  const ws = startOfWeek(now);
  const active = activeOf(id);
  const streak = weekStreak(id);
  const html = `<section class="me" style="--c:${colorOf(id)}">${avatar(id, 'xl')}
      ${active ? `<div class="live-now">${trains(active)}<span class="pulse"></span></div>` : ''}</section>
    <section class="card metrics trio">
      ${metric(`Aktive Tage ${y}`, daysShowed(id, new Date(y, 0, 1), new Date(y + 1, 0, 1)).size)}
      ${metric('Diese Woche', `${daysShowed(id, ws, addDays(ws, 7)).size}/${goalOf(id)}`)}
      ${metric('Serie', `${streak} ${streak === 1 ? 'Woche' : 'Wochen'}`)}
    </section>
    ${friendCrew(id)}
    ${profileTabs(view, ['stats', 'Statistik'])}
    ${view === 'photos' ? photoGrid(id) : `${statsView()}
    ${recentCard(id)}`}`;
  return { title: nameOf(id), html };
}

// Freunde: Anfragen, bestätigte Freunde und alle anderen in der App
const requests = () => state.people.filter((p) => p.relation === 'received');
function friendsButton() {
  const n = requests().length;
  return `<button class="round-btn" data-action="friends" aria-label="Freunde${n ? `, ${n} ${n === 1 ? 'Anfrage' : 'Anfragen'}` : ''}">${ICON.friends}${n ? `<em class="count">${n}</em>` : ''}</button>`;
}
const letter = (name) => `<span class="avatar guest">${esc(name.slice(0, 1))}</span>`;
// Zeile mit „Entfernen“: auf der Freunde-Seite beim Bearbeiten und in den Einstellungen
const removeRow = (p) => `<div class="row">${avatar(p.id)}<span>${esc(p.display_name)}</span><button class="btn ghost sm danger" data-action="friend-remove" data-id="${p.id}" aria-label="Freundschaft mit ${esc(p.display_name)} beenden">Entfernen</button></div>`;
const friendRow = (p) => `<button class="row" data-action="person" data-id="${p.id}">${avatar(p.id)}<span>${esc(p.display_name)}</span><b>${ICON.next}</b></button>`;
const askedRow = (p) => `<div class="row">${letter(p.display_name)}<span>${esc(p.display_name)}</span>
      <button class="btn ghost sm" data-action="friend-answer" data-id="${p.id}" aria-label="${esc(p.display_name)} ablehnen">Ablehnen</button>
      <button class="btn primary sm" data-action="friend-answer" data-accept="1" data-id="${p.id}" aria-label="${esc(p.display_name)} annehmen">Annehmen</button></div>`;
const otherRow = (p) => `<div class="row">${letter(p.display_name)}<span>${esc(p.display_name)}</span>${p.relation === 'sent'
    ? `<button class="btn ghost sm" data-action="friend-remove" data-id="${p.id}" aria-label="Anfrage an ${esc(p.display_name)} zurückziehen">Angefragt</button>`
    : `<button class="btn primary sm" data-action="friend-ask" data-id="${p.id}" aria-label="${esc(p.display_name)} zur Crew hinzufügen">Zur Crew hinzufügen</button>`}</div>`;
// Crew einer befreundeten Person: erst gemeinsame Freunde, dann die übrigen, zuletzt man selbst
const CREW_FIRST = 3;
function crewRows(id) {
  const ids = new Set(state.crews[id] || []);
  const shared = state.profiles.filter((p) => p.id !== state.user.id && ids.has(p.id));
  const others = state.people.filter((p) => ids.has(p.id) && !isVisible(p.id));
  const own = me();
  return [...shared.map(friendRow), ...others.map((p) => (p.relation === 'received' ? askedRow(p) : otherRow(p))),
    ...(own && ids.has(own.id) ? [`<button class="row" data-action="profile">${avatar(own.id)}<span>${esc(own.display_name)}</span><b>${ICON.next}</b></button>`] : [])];
}
const crewTitle = (id) => `${esc(nameOf(id))}${/[sßxz]$/i.test(nameOf(id)) ? '’' : 's'} Crew`;
function friendCrew(id) {
  const rows = crewRows(id);
  if (!rows.length) return '';
  return `<h3 class="section">${crewTitle(id)}</h3><section class="card list friends">${rows.slice(0, CREW_FIRST).join('')}
    ${rows.length > CREW_FIRST ? `<button class="row crew-all" data-action="crew" data-id="${id}">Alle ${rows.length} anzeigen</button>` : ''}</section>`;
}
function crewSheet(id) {
  openSheet(`<div class="sheet-bar"><button type="button" class="link" data-action="close-sheet">Schließen</button><h2>${crewTitle(id)}</h2><span></span></div>
    <section class="card list friends" id="crew-list" data-id="${id}">${crewRows(id).join('')}</section>`);
}
// Nach einer Anfrage aus dem Overlay den neuen Stand zeigen
function drawCrew() {
  const el = document.getElementById('crew-list');
  if (!el) return;
  const rows = crewRows(el.dataset.id);
  if (!rows.length) { closeSheet(); return; }
  el.innerHTML = rows.join('');
  photos.fill(el);
}
// Die Suche steht als eigener Abschnitt davor und bleibt beim Neuzeichnen stehen, sonst ginge die Tastatur zu
function friendsView({ q = '', edit = false }) {
  const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hit = (p) => plain(p.display_name).includes(plain(q.trim()));
  const friends = state.profiles.filter((p) => p.id !== state.user.id).filter(hit);
  const asked = requests().filter(hit);
  const others = state.people.filter((p) => p.relation === 'sent' || p.relation === 'none').filter(hit);
  const block = (title, rows, link = '') => (rows.length ? `${link ? `<div class="section-head"><h3 class="section">${title}</h3>${link}</div>` : `<h3 class="section">${title}</h3>`}<section class="card list friends">${rows.join('')}</section>` : '');
  const html = `<label class="search">${ICON.search}<input type="search" name="people" placeholder="Name suchen" aria-label="Name suchen" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search"></label>
    ${block('Anfragen', asked.map(askedRow))}
    ${block('Deine Crew', friends.map(edit ? removeRow : friendRow),
    `<button class="link" data-action="friends-edit">${edit ? 'Fertig' : 'Bearbeiten'}</button>`)}
    ${block('Alle Accounts', others.map(otherRow))}
    ${q.trim() && !asked.length && !friends.length && !others.length ? '<section class="card no-hit">Niemand mit diesem Namen</section>' : ''}
    ${q.trim() ? '' : `${others.length ? '' : '<h3 class="section">Alle Accounts</h3>'}<button class="btn outline block" data-action="invite">${ICON.plus}Freunde in die App einladen</button>`}`;
  return { title: 'Freunde', html };
}
async function invite() {
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: 'Showed Up', url });
    else { await navigator.clipboard.writeText(url); toast('Link kopiert.'); }
  } catch (e) { if (e.name !== 'AbortError') toast('Das Teilen hat nicht geklappt.', true); }
}
// Benachrichtigungen: einmal fragen, sobald jemand in der Crew ist und das erste eigene Training gespeichert ist
const push = createPush({ api, rerender: () => { if (!typing()) render(); } });
function askPush() {
  if (!push.shouldAsk() || state.profiles.length < 2 || !state.sessions.some((s) => s.user_id === state.user.id && s.ended_at) || isNew() || tour || $sheet.classList.contains('open') || state.pages.length || state.busy || typing() || swipe || back) return;
  push.asked();
  openSheet(`<div class="request">${avatar(state.profiles.find((p) => p.id !== state.user.id).id)}
      <h2>Mitbekommen, wenn deine Crew trainiert?</h2>
      <p>Du bekommst auch Bescheid bei Kommentaren, Reaktionen und Anfragen.</p>
      <button class="btn primary block" data-action="push-on">Einschalten</button>
      <button class="link" data-action="close-sheet">Später</button></div>`);
}
// Angetippte Benachrichtigung: ?open=person/<id>, session/<id>, comments/<id>, feed oder friends
let link = new URLSearchParams(location.search).get('open');
function openLink() {
  const [kind, id] = (link || '').split('/');
  if (!kind || !state.user) return;
  link = null;
  const url = new URL(location.href);
  url.searchParams.delete('open');
  history.replaceState(null, '', url);
  const known = state.sessions.find((s) => s.id === id);
  if ($sheet.classList.contains('open')) { if (form) return; closeSheet(); }
  goTab(kind === 'feed' || kind === 'comments' ? 'feed' : 'home');
  if (kind === 'friends') openPage({ kind: 'friends' });
  else if (kind === 'person' && isVisible(id)) openPage({ kind: 'person', id });
  else if (kind === 'session' && known) openPage({ kind: 'list', uid: known.user_id, feedCount: FEED_FIRST, from: whenOf(known).day, to: dayKey(addDays(known.started_at, 1)) });
  else render();
  if (kind === 'comments' && known) commentsSheet(id);
}

// Neue Anfrage: einmal als Hinweis zeigen, danach steht sie unter „Freunde“
const ASKED = 'showedup-asked';
function announceRequest() {
  if ($sheet.classList.contains('open') || topPage()?.kind === 'friends' || isNew() || state.busy || typing() || swipe || back) return;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(ASKED)) || []; } catch { /* leer */ }
  const key = (p) => `${p.id} ${p.since}`;
  const p = requests().find((x) => !seen.includes(key(x)));
  if (!p) return;
  try { localStorage.setItem(ASKED, JSON.stringify([...seen, key(p)].slice(-50))); } catch { /* egal */ }
  openSheet(`<div class="request">${letter(p.display_name)}
      <h2>${esc(p.display_name)} möchte mit dir befreundet sein</h2>
      <p>Ihr seht dann gegenseitig eure Trainings, Bilder und wer gerade aktiv ist.</p>
      <button class="btn primary block" data-action="friend-answer" data-accept="1" data-id="${p.id}">Annehmen</button>
      <button class="btn ghost block" data-action="friend-answer" data-id="${p.id}">Ablehnen</button>
      <button class="link" data-action="close-sheet">Später</button></div>`);
}
async function friendChange(fn, okMsg) {
  await run(async () => { await fn(); state.rev++; await refreshNow(); }, okMsg);
}

// Sweatpoints gibt es nur in den Challenges, nicht am Training selbst
const sweatOf = (s) => pointsFor({ sport: s.sport, mins: minutesOf(s), km: Number(s.details?.distance_km) || 0, steps: stepsOf(s) });
const challenges = createChallenges({
  esc, avatar, openSheet: (html) => openSheet(html),
  people: () => state.profiles,
  month: (d) => fmtDate(d, { month: 'long' }),
  score(by, uid, from, to) {
    if (by === 'days') return daysShowed(uid, from, to).size;
    const list = state.sessions.filter((s) => s.user_id === uid && s.ended_at && (by === 'sweat' || s.sport === by) && whenOf(s).t >= from && whenOf(s).t < to);
    if (by === 'sweat') return list.reduce((sum, s) => sum + sweatOf(s), 0);
    return list.reduce((sum, s) => sum + (by === 'run' ? Number(s.details?.distance_km) || 0 : minutesOf(s) / 60), 0);
  },
});

// Unter „Einstellungen“: eigene Angaben, Favoriten und Freunde. draft = Getipptes, das noch nicht gespeichert ist
function settingsView(p, draft) {
  const { display_name: name, weekly_goal: goal, age } = { display_name: p.display_name, weekly_goal: Math.min(7, p.weekly_goal || 3), age: state.age ?? '', ...draft };
  const friends = state.profiles.filter((x) => x.id !== p.id);
  return `<form class="card" data-form="profile">
      <label>Anzeigename<input name="display_name" value="${esc(name)}" required maxlength="30"></label>
      ${state.age === undefined ? '' : `<label>Alter, nur für dich sichtbar<input name="age" type="number" inputmode="numeric" min="1" max="${AGE_MAX}" value="${esc(age)}"></label>`}
      <label>Wochenziel in aktiven Tagen
        <div class="stepper"><button type="button" data-action="goal" data-d="-1" aria-label="Weniger">−</button>
        <input name="weekly_goal" type="number" min="1" max="7" value="${esc(goal)}" readonly>
        <button type="button" data-action="goal" data-d="1" aria-label="Mehr">+</button></div></label>
      <button class="btn primary block">Speichern</button>
    </form>
    <section class="card list"><button class="row fav-row" data-action="favorites"><span>Sport-Favoriten</span><i>${favoritesOf(p.id).slice(0, 5).map(sportIcon).join('')}</i><b>${ICON.next}</b></button></section>
    ${push.html()}
    <div class="section-head"><h3 class="section">Deine Crew</h3><button class="link" data-action="friends">Freunde finden</button></div>
    ${friends.length ? `<section class="card list friends">${friends.map(removeRow).join('')}</section>` : ''}
    ${api.demo ? '' : '<button class="btn ghost block" data-action="logout">Abmelden</button>'}
    <button class="link account-close" data-action="account-close-ask">Konto löschen</button>
    <div class="version">Showed Up ${VERSION}</div>`;
}
function profileView({ view = 'photos', draft }) {
  const p = me() || {};
  const has = Boolean(state.avatars[p.id]);
  const html = `<section class="me">
      <label class="me-photo">${avatar(p.id, 'xl')}<i>${ICON.camera}</i><input type="file" accept="image/*" data-action="pick-avatar" aria-label="Profilbild wählen" hidden></label>
      <h1>${esc(p.display_name)}</h1>
      ${has && view === 'settings' ? '<button class="link" data-action="avatar-remove">Profilbild entfernen</button>' : ''}
    </section>
    ${profileTabs(view, ['settings', 'Einstellungen'])}
    ${view === 'photos' ? photoGrid(p.id) : settingsView(p, draft)}`;
  return { title: 'Profil', html };
}

// ---------- Abschluss-Overlay (Beenden und Nachtragen) ----------
function openSheet(html, cls = '') {
  $sheet.innerHTML = `<div class="backdrop" data-action="close-sheet"></div><div class="sheet-body ${cls}">${html}</div>`;
  $sheet.classList.add('open');
  photos.fill($sheet);
}
function closeSheet() {
  leave($sheet);
  $sheet.classList.remove('open');
  $sheet.innerHTML = '';
  if (form?.previewUrl) URL.revokeObjectURL(form.previewUrl);
  form = null;
  recap = null;
}

// Auswahl der Sportart: oben die Favoriten, darunter alle Sportarten in aufklappbaren Gruppen
let pick = null; // { timer, edit, only: nur Favoriten wählen, open: Set mit offenen Gruppen }
// Wie oft die Person welche Sportart gemacht hat
const sportCounts = indexed((sessions) => {
  const m = new Map();
  for (const s of sessions) if (s.ended_at) { const k = `${s.user_id} ${s.sport}`; m.set(k, (m.get(k) || 0) + 1); }
  return m;
});
// Selbst gewählt (profiles.favorites), sonst die meistgenutzten, aufgefüllt auf sechs
function favoritesOf(uid) {
  const known = (id) => SPORTS.some((s) => s.id === id);
  const own = state.profiles.find((p) => p.id === uid)?.favorites?.filter(known);
  if (own?.length) return own;
  const n = sportCounts(state.sessions);
  const count = (s) => n.get(`${uid} ${s.id}`) || 0;
  const used = SPORTS.filter((s) => s.id !== 'other' && count(s)).sort((a, b) => count(b) - count(a)).map((s) => s.id);
  return [...new Set([...used.slice(0, 6), ...DEFAULT_FAVORITES])].slice(0, 6);
}
function sportTile(s, selected, favs) {
  const fav = favs.includes(s.id);
  const mark = pick.edit ? `<em class="${fav ? 'on' : ''}">${fav ? ICON.check : ICON.plus}</em>` : '';
  return `<button type="button" class="sport-tile ${!pick.edit && s.id === selected ? 'on' : ''}" data-action="${pick.edit ? 'favorite' : 'sport'}" data-sport="${s.id}" ${pick.edit ? `aria-pressed="${fav}"` : ''}>${mark}<i>${sportIcon(s.id)}</i><span>${esc(s.label)}</span></button>`;
}
function sportPicker(selected) {
  const favs = favoritesOf(state.user.id);
  const shown = (s) => pick.edit || !(pick.timer && s.noTime); // Schritte haben keinen Timer
  const grid = (list) => `<div class="sport-grid">${list.filter(shown).map((s) => sportTile(s, selected, favs)).join('')}</div>`;
  return `<div class="field-head"><h3 class="field-label">Favoriten</h3>${pick.only ? '' : `<button type="button" class="link" data-action="favorites-edit">${pick.edit ? 'Fertig' : 'Bearbeiten'}</button>`}</div>
    ${grid(favs.map(sportById))}
    <h3 class="field-label">Alle Sportarten</h3>
    <div class="sport-groups">${SPORT_GROUPS.map((g) => {
    const open = pick.open.has(g.id);
    return `<section><button type="button" class="sport-group ${open ? 'open' : ''}" data-action="sport-group" data-group="${g.id}" aria-expanded="${open}"><i>${sportIcon(g.sports[0].id)}</i><b>${esc(g.label)}</b>${ICON.down}</button>${open ? grid(g.sports) : ''}</section>`;
  }).join('')}</div>`;
}
const newPick = (timer) => { pick = { timer, edit: false, open: new Set() }; };
function renderPicker() {
  const box = document.getElementById('sport-picker');
  // Dieselbe Sportart steht oben und in ihrer Gruppe: beide bewegen sich für sich
  const key = (el) => el.dataset.group || `${el.closest('.sport-groups') ? 'all' : 'top'} ${el.dataset.sport || el.textContent}`;
  if (box) glide(box, '.sport-tile, .sport-group, .field-label', key, () => { box.innerHTML = sportPicker(form?.sport); });
}
function toggleFavorite(id) {
  const favs = favoritesOf(state.user.id);
  if (favs.includes(id) && favs.length === 1) { toast('Ein Favorit muss bleiben.', true); return; }
  if (!favs.includes(id) && favs.length >= MAX_FAVORITES) { toast(`Höchstens ${MAX_FAVORITES} Favoriten.`, true); return; }
  saveFavorites(favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]);
  renderPicker();
}
// Sofort anzeigen, im Hintergrund speichern. Tippt man schnell, geht immer nur der letzte Stand raus
let favSave = null; // { id, next, old }
async function saveFavorites(list) {
  const { id, favorites: old } = me();
  const set = (v) => { const p = state.profiles.find((x) => x.id === id); if (p) p.favorites = v; changed(); };
  set(list);
  if (favSave?.id === id) { favSave.next = list; return; }
  const job = { id, next: list, old };
  favSave = job;
  try {
    while (job.next) {
      const favorites = job.next;
      job.next = null;
      await api.updateProfile(id, { favorites });
      job.old = favorites;
      if (!job.next && state.user?.id === id) set(favorites); // falls inzwischen ein älterer Stand geladen wurde
    }
  } catch (e) {
    if (state.user?.id === id) { set(job.old); renderPicker(); }
    toast(errMsg(e), true);
  } finally { if (favSave === job) favSave = null; }
}
// Check-in: erst die Sportart, dann läuft der Timer
function startSheet() {
  newPick(true);
  openSheet(`<div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Abbrechen</button>
      <h2>Was trainierst du?</h2>
      <span></span>
    </div><div id="sport-picker">${sportPicker(null)}</div>`, 'tall');
}
// Aus den Einstellungen: nur die Favoriten wählen, jede Änderung ist sofort gespeichert
function favoritesSheet() {
  newPick(false);
  Object.assign(pick, { edit: true, only: true });
  openSheet(`<div class="sheet-bar"><span></span><h2>Deine Sportarten</h2>
      <button type="button" class="link" data-action="close-sheet">Fertig</button>
    </div><div id="sport-picker">${sportPicker(null)}</div>`, 'tall');
}
// Check-in bei laufendem Timer: die eigene Session ansehen, beenden erst mit dem Knopf
function liveSheet() {
  const s = activeOf(state.user.id);
  if (!s) return;
  openSheet(`<div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Schließen</button>
      <h2>Deine Session</h2><span></span>
    </div>
    <div class="live-sheet"><i class="sicon">${sportIcon(s.sport)}</i><h3>${esc(sportName(s.sport))}</h3><b>${timer(s)}</b><span>Start ${fmtTime(s.started_at)} Uhr</span></div>
    <button class="btn primary block big" data-action="finish">${ICON.stop}Beenden</button>`);
  tick();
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
function sessionSheet(mode, id, day) {
  const uid = state.user.id;
  const src = mode === 'finish' ? activeOf(uid) : mode === 'edit' ? state.sessions.find((s) => s.id === id && s.user_id === uid) : null;
  if (mode !== 'manual' && !src) return;
  const now = new Date();
  now.setSeconds(0, 0);
  const start = src ? new Date(src.started_at) : day ? dayDate(day) : new Date(now);
  if (day) start.setHours(now.getHours(), now.getMinutes());
  start.setSeconds(0, 0);
  const dur = mode === 'edit' ? minutesOf(src) : mode === 'finish' ? Math.max(1, minutesBetween(start, now)) : 90;
  const today0 = startOfDay(now);
  const first = new Date(Math.min(startOfDay(start), addDays(today0, -30)));
  const days = [];
  for (let d = first; d <= today0; d = addDays(d, 1)) days.push(d);
  const d = mode === 'edit' ? src.details || {} : {};
  const sport = src ? src.sport : null; // beim Nachtragen zuerst wählen
  form = {
    mode, session: src, photo: null, noPhoto: false, previewUrl: null, sport, workout: [...(d.workout || [])], variant: d.variant || null, added: { workout: [], variant: [] }, catEdit: false,
    start, dur: Math.min(24 * 60 - 1, dur), noClock: Boolean(d.no_clock), days, with: mode === 'edit' ? [...peopleOf(src).slice(1), ...goneIn(src)] : [], companions: companionsOf(uid),
    km: mode === 'edit' ? Number(d.distance_km) || 0 : lastKm(sport),
    steps: Math.max(MIN_STEPS, stepsOf({ details: d })),
  };
  const gone = mode === 'edit' ? goneIn(src) : []; // bleiben im Training stehen, falls das Konto zurückkommt
  for (const n of form.with) if (!gone.includes(n) && !form.companions.includes(n)) form.companions.push(n);
  const oldPhoto = mode === 'edit' && src.photo_path;

  openSheet(`<form data-form="session" novalidate>
    <div class="sheet-bar">
      <button type="button" class="link" data-action="close-sheet">Abbrechen</button>
      <h2>${{ finish: 'Session beenden', manual: 'Training nachtragen', edit: 'Training bearbeiten' }[mode]}</h2>
      <span></span>
    </div>

    <div id="sport-pick"></div>

    <div id="form-rest">
    <label>Titel<input name="title" maxlength="60" value="${mode === 'edit' ? esc(d.title) : ''}" autocomplete="off" enterkeyhint="done"></label>
    <div class="photo-block" id="photo-block">
      <div class="photo-empty" ${oldPhoto ? 'hidden' : ''}>
        <div class="photo-title">Foto</div>
        <div class="photo-btns">
          <label class="btn primary">${ICON.camera}<span>Kamera</span><input type="file" accept="image/*" capture="environment" data-action="pick-photo" hidden></label>
          <label class="btn ghost">${ICON.image}<span>Mediathek</span><input type="file" accept="image/*" data-action="pick-photo" hidden></label>
        </div>
      </div>
      <div class="photo-filled" ${oldPhoto ? '' : 'hidden'}>
        <img class="photo-preview" alt="Ausgewähltes Foto">
        <div class="photo-tools">
          <button type="button" class="danger" data-action="remove-photo">Foto löschen</button>
          <label>Anderes Foto<input type="file" accept="image/*" data-action="pick-photo" hidden></label>
        </div>
      </div>
    </div>

    <div class="times card" id="times"></div>

    <div id="sport-fields"></div>

    <div class="field-label">Sportpartner</div>
    <div class="chips" id="with-chips"></div>

    <label>Notiz<textarea name="note" rows="2" maxlength="280">${mode === 'edit' ? esc(src.note) : ''}</textarea></label>

    <div class="form-error" id="form-error" hidden></div>
    <button class="btn primary block big" id="save-btn">Speichern</button>
    ${mode === 'finish' ? '<button type="button" class="btn ghost block danger" data-action="discard">Session verwerfen</button>' : ''}
    </div>
  </form>`, 'tall');

  if (oldPhoto) {
    const preview = $sheet.querySelector('.photo-preview');
    Promise.resolve(photos.get(oldPhoto)).then((url) => { if (url && !preview.src) preview.src = url; });
  }
  renderSportPick(!sport);
  if (sport) renderSportFields();
  renderWithChips();
  updateWheelLabels();
  updateSaveState();
}
// Oben im Formular: gewählte Sportart, antippen öffnet die Kacheln
function renderSportPick(open) {
  const sp = form.sport && sportById(form.sport);
  newPick(false);
  if (sp?.group && !favoritesOf(state.user.id).includes(sp.id)) pick.open.add(sp.group); // gewählte Kachel bleibt sichtbar
  document.getElementById('sport-pick').innerHTML = (sp
    ? `<button type="button" class="sport-head ${open ? 'open' : ''}" data-action="toggle-sports"><i>${sportIcon(sp.id)}</i><b>${esc(sp.label)}</b>${ICON.down}</button>`
    : '<h3 class="pick-title">Was hast du gemacht?</h3>') + (open ? `<div id="sport-picker">${sportPicker(form.sport)}</div>` : '');
  document.getElementById('form-rest').hidden = !sp;
}
function pickSport(id) {
  if (form.sport !== id) { form.sport = id; form.variant = null; form.workout = []; form.added = { workout: [], variant: [] }; form.catEdit = false; form.km = lastKm(id); }
  closeWheels();
  renderSportPick(false);
  renderSportFields();
  if (sportById(id).fields.includes('steps')) toggleWheel('steps');
}

// Zur Auswahl stehen nur die eigenen Freunde, häufige Sportpartner zuerst.
// Frei eingetippte Namen gelten für die eine Session und werden später nicht vorgeschlagen.
function companionsOf(uid) {
  const n = new Map();
  for (const s of state.sessions) if (s.user_id === uid) for (const id of s.details?.with_ids || []) n.set(id, (n.get(id) || 0) + 1);
  const count = (p) => n.get(p.id) || 0;
  return state.profiles.filter((p) => p.id !== uid).sort((a, b) => count(b) - count(a)).map((p) => p.display_name);
}
const chipKey = (el) => el.dataset.value || '+';
const joinNames = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} und ${a[a.length - 1]}`);
// Crew mit Bild (wird mit dem Konto verknüpft), eingetippte Namen ohne
function renderWithChips() {
  const box = document.getElementById('with-chips');
  if (!box) return;
  glide(box, '.chip', chipKey, () => { box.innerHTML = form.companions.map((n) => {
    const p = state.profiles.find((x) => x.id !== state.user.id && x.display_name === n);
    return `<button type="button" class="chip ${p ? 'crew-chip' : ''} ${form.with.includes(n) ? 'on' : ''}" data-action="chip" data-group="with" data-value="${esc(n)}">${p ? avatar(p.id, 'sm') : ''}${esc(n)}</button>`;
  }).join('') + addChip('with', '+ Name eintippen', 'Person ohne Konto eintippen'); });
  photos.fill(box);
}
// Eingabefeld in Chip-Form am Ende einer Auswahl
const addChip = (group, text, label) => `<span class="chip chip-add" data-v="${text}"><input name="${group}_new" size="1" maxlength="30" placeholder="${text}" aria-label="${label}" autocomplete="off" enterkeyhint="done"></span>`;
const ADD = { with_new: addWith, workout_new: () => addOwn('workout'), variant_new: () => addOwn('variant') };
function addWith() {
  const input = $sheet.querySelector('input[name=with_new]');
  const typed = input?.value.trim();
  if (!typed) return;
  const n = form.companions.find((c) => sameText(c, typed)) || typed; // „lena“ wählt Lena aus der Crew
  if (!form.companions.includes(n)) form.companions.push(n);
  if (!form.with.includes(n)) form.with.push(n);
  renderWithChips();
}

// Kategorien einer Sportart (workout: mehrere, variant: eine). In den Sessions steht ein fester Schlüssel.
// Umbenannt oder gelöscht wird nur im Profil (profiles.categories, je Sportart names und hidden),
// alte Sessions bleiben dabei unverändert und behalten auch gelöschte Kategorien.
const catsOf = (uid, sport) => state.profiles.find((p) => p.id === uid)?.categories?.[sport] || {};
const catName = (uid, sport, v) => catsOf(uid, sport).names?.[v] || v;
const catTags = (s) => [s.details?.variant, ...(s.details?.workout || [])].filter((v) => v && v !== sportName(s.sport)).map((v) => catName(s.user_id, s.sport, v)); // alte Ski-Sessions: Kategorie „Ski“ nicht doppelt
const myCat = (v) => catName(state.user.id, form.sport, v);
const sameText = (a, b) => a.toLowerCase() === b.toLowerCase();
// Alle Schlüssel: feste, dazu eigene aus früheren Sessions dieser Sportart
function allCats(group) {
  const out = [...(group === 'workout' ? WORKOUTS : sportById(form.sport).variants)];
  const own = state.sessions.filter((s) => s.user_id === state.user.id && s.sport === form.sport).flatMap((s) => s.details?.[group] || []);
  const { names = {}, hidden = [] } = catsOf(state.user.id, form.sport);
  for (const v of [...own.reverse(), ...form.added[group], ...[form[group] || []].flat(), ...Object.keys(names), ...hidden]) if (!out.includes(v)) out.push(v); // neue hinten
  return out;
}
function optionsOf(group) {
  const { hidden = [] } = catsOf(state.user.id, form.sport);
  return allCats(group).filter((v) => !hidden.includes(v) || [form[group]].flat().includes(v));
}
function renderOptions(group) {
  const on = [form[group] || []].flat();
  document.getElementById(`${group}-edit`).textContent = form.catEdit ? 'Fertig' : 'Bearbeiten';
  const box = document.getElementById(`${group}-chips`);
  glide(box, '.chip', chipKey, () => { box.innerHTML = optionsOf(group).map((v) => (form.catEdit
    ? `<button type="button" class="chip chip-edit" data-action="cat" data-group="${group}" data-value="${esc(v)}">${esc(myCat(v))}${ICON.pencil}</button>`
    : `<button type="button" class="chip ${on.includes(v) ? 'on' : ''}" data-action="chip" data-group="${group}" data-value="${esc(v)}">${esc(myCat(v))}</button>`)).join('')
    + (form.catEdit ? '' : addChip(group, '+ Neu', 'Kategorie hinzufügen')); });
}
const catText = (t) => { const x = (t || '').trim().replace(/\s+/g, ' '); return x && x[0].toUpperCase() + x.slice(1); };
function addOwn(group) {
  const text = catText($sheet.querySelector(`input[name=${group}_new]`)?.value);
  if (!text) return;
  const keys = allCats(group);
  const named = (x) => sameText(myCat(x), text); // „push“ ist Push
  let v = optionsOf(group).find(named) || keys.find(named);
  if (!v) {
    v = text;
    for (let i = 2; keys.includes(v); i++) v = `${text} ${i}`; // Schlüssel gehört einer umbenannten Kategorie
    form.added[group].push(v);
    if (v !== text) saveCats(({ names, hidden }) => ({ names: { ...names, [v]: text }, hidden }));
  } else if (!optionsOf(group).includes(v)) { // gelöschte kommt zurück
    saveCats(({ names, hidden }) => ({ names, hidden: hidden.filter((x) => x !== v) }));
  }
  if (group === 'variant') form.variant = v;
  else if (!form.workout.includes(v)) form.workout.push(v);
  renderOptions(group);
}
// Sofort anzeigen, im Hintergrund speichern
async function saveCats(change) {
  const { id, categories: old } = me();
  const categories = { ...old, [form.sport]: change({ names: {}, hidden: [], ...old?.[form.sport] }) };
  const set = (c) => { const p = state.profiles.find((x) => x.id === id); if (p) p.categories = c; changed(); };
  set(categories);
  try {
    await api.updateProfile(id, { categories });
    if (state.user?.id === id) set(categories); // falls inzwischen ein älterer Stand geladen wurde
  } catch (e) {
    if (state.user?.id === id) set(old);
    toast(errMsg(e), true);
  }
}
// Kategorie umbenennen oder löschen
function editCat(group, v) {
  const box = document.createElement('div');
  box.className = 'ask';
  box.innerHTML = `<div class="backdrop" data-action="ask" data-v=""></div>
    <div class="ask-card" role="dialog" aria-modal="true" aria-labelledby="ask-title">
      <h2 id="ask-title">Kategorie bearbeiten</h2>
      <input name="cat_name" maxlength="30" value="${esc(myCat(v))}" aria-label="Name" autocomplete="off" enterkeyhint="done">
      <button type="button" class="btn primary block" data-action="ask" data-v="save">Speichern</button>
      <button type="button" class="btn ghost block danger" data-action="ask" data-v="delete">Löschen</button>
    </div>`;
  box.answer = (a) => {
    if (a === 'save') {
      const text = catText(box.querySelector('input').value);
      if (!text) return;
      if (optionsOf(group).some((x) => x !== v && sameText(myCat(x), text))) { toast(`„${text}“ gibt es schon.`, true); return; }
      if (text !== myCat(v)) saveCats(({ names, hidden }) => { const { [v]: _, ...rest } = names; return { names: text === v ? rest : { ...rest, [v]: text }, hidden }; });
    }
    if (a === 'delete') {
      if (group === 'variant') { if (form.variant === v) form.variant = null; } else form.workout = form.workout.filter((x) => x !== v);
      form.added[group] = form.added[group].filter((x) => x !== v);
      saveCats(({ names, hidden }) => ({ names, hidden: [...hidden.filter((x) => x !== v), v] }));
    }
    box.remove();
    renderOptions(group);
  };
  $sheet.append(box);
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
  return fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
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
  const groups = ['variant', 'workout'].filter((g) => sp.fields.includes(g));
  box.innerHTML = groups.map((g) => `<div class="field-head"><div class="field-label">Kategorie</div><button type="button" class="link" id="${g}-edit" data-action="cat-edit" data-group="${g}"></button></div><div class="chips" id="${g}-chips"></div>`).join('');
  groups.forEach(renderOptions);
  updateWheelLabels();
}

function updateSaveState() {
  const btn = document.getElementById('save-btn');
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = form.photo || form.mode === 'edit' ? 'Speichern' : 'Ohne Foto speichern';
}
// Foto aus dem Formular nehmen. Ein schon gespeichertes wird erst mit „Speichern“ gelöscht, Abbrechen behält es.
function removePhoto() {
  if (form.previewUrl) URL.revokeObjectURL(form.previewUrl);
  Object.assign(form, { photo: null, packed: null, previewUrl: null, noPhoto: true });
  const block = document.getElementById('photo-block');
  block.querySelector('.photo-preview').removeAttribute('src');
  block.querySelector('.photo-empty').hidden = false;
  block.querySelector('.photo-filled').hidden = true;
  updateSaveState();
}
function showFormError(msg) {
  const el = document.getElementById('form-error');
  el.textContent = msg;
  el.hidden = false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveSession(f) {
  Object.values(ADD).forEach((add) => add()); // Getipptes, das noch nicht bestätigt ist
  const sp = sportById(form.sport);
  let start = form.start;
  if (sp.noTime) { // nur der Tag zählt: 12 Uhr als Platzhalter, heute höchstens jetzt
    const noon = startOfDay(start); noon.setHours(12);
    start = new Date(Math.min(noon, new Date()));
  }
  const end = sp.noTime ? start : new Date(start.getTime() + form.dur * 60000);
  if (form.dur < 1 && !form.noClock && !sp.noTime) return showFormError('Die Dauer muss mindestens eine Minute sein.');
  if (start - new Date() > 60000) return showFormError('Der Start darf nicht in der Zukunft liegen.');

  const { workout, variant, distance_km, with: _with, with_ids: _ids, no_clock, title: _title, ...details } = form.mode === 'edit' ? form.session.details || {} : {}; // unbekannte Angaben behalten
  if (form.noClock || sp.noTime) details.no_clock = true;
  if (sp.fields.includes('steps')) details.steps = form.steps;
  else if (form.session?.sport === 'steps' && form.sport !== 'walk') delete details.steps;
  const title = f.get('title').trim();
  if (title) details.title = title;
  if (sp.fields.includes('workout') && form.workout.length) details.workout = form.workout;
  if (sp.fields.includes('variant') && form.variant) details.variant = form.variant;
  if (form.with.length) {
    const before = form.session ? peopleIn(form.session) : [];
    const idOf = (n) => state.profiles.find((p) => p.id !== state.user.id && p.display_name === n)?.id;
    const old = form.session?.details || {};
    details.with = form.with;
    details.with_ids = form.with.map((n) => before.find((p) => p.id && p.name === n)?.id || idOf(n) || old.with_ids?.[old.with?.indexOf(n)] || null);
  }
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
    const photo = form.photo ? await form.packed : null; // Foto ist freiwillig, verkleinert wird es schon beim Auswählen
    if (form.photo && !photo) throw new Error('Das Foto konnte nicht verarbeitet werden. Bitte ein anderes wählen.');
    const payload = { startedAt: start.toISOString(), endedAt: end.toISOString(), sport: form.sport, details, note: f.get('note').trim(), photo, removePhoto: !photo && form.noPhoto };
    const row = form.mode === 'manual' ? await api.addSession(state.user.id, payload) : await api.updateSession(form.session, payload);
    const msg = { finish: 'Session gespeichert.', manual: 'Training nachgetragen.', edit: 'Änderungen gespeichert.' }[form.mode];
    if (old?.photo_path && old.photo_path !== row.photo_path) await photos.drop(old.photo_path);
    if (photo) photos.put(row.photo_path, photo);
    closeSheet();
    putSession(row);
    toast(msg);
  });
  if (btn.isConnected) updateSaveState();
}

// Fotos vor dem Hochladen verkleinern (spart Speicher im kostenlosen Kontingent).
async function compressPhoto(file, max = 1280, quality = 0.78, square = false) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Das Foto konnte nicht gelesen werden.')); i.src = url; });
    let [w, h] = [img.naturalWidth, img.naturalHeight];
    let [x, y] = [0, 0];
    if (square) { const side = Math.min(w, h); x = (w - side) / 2; y = (h - side) / 2; w = h = side; } // Mitte ausschneiden
    const scale = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Daten ----------
// Letzter Stand auf dem Gerät: die App zeigt ihn sofort und holt Neues im Hintergrund
const CACHE = 'showedup-cache-v1';
let cacheTimer = null;
function writeCache() {
  clearTimeout(cacheTimer);
  cacheTimer = null;
  if (api.demo || !state.user || tour) return;
  const { profiles, people, histories, crews, sessions, reactions, comments, avatars } = state;
  try { localStorage.setItem(CACHE, JSON.stringify({ user: state.user.id, profiles, people, histories, crews, sessions, reactions, comments, avatars })); } catch { /* Speicher voll: dann ohne */ }
}
// Gesammelt schreiben, damit es kein Antippen ausbremst
function saveCache() { clearTimeout(cacheTimer); cacheTimer = setTimeout(writeCache, 500); }
window.addEventListener('pagehide', () => { if (cacheTimer) writeCache(); });
function loadCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE));
    if (!c || c.user !== state.user.id || !c.profiles.length) return false;
    Object.assign(state, { profiles: c.profiles, people: c.people || [], histories: c.histories || {}, crews: c.crews || {}, sessions: c.sessions, reactions: c.reactions || [], comments: c.comments || [], avatars: c.avatars || {} });
    return true;
  } catch { return false; }
}
function signedOut() {
  clearTimeout(cacheTimer);
  try { localStorage.removeItem(CACHE); } catch { /* egal */ }
  photos.clear();
  push.signedOut().catch(() => {});
  onboarding.forget();
  Object.assign(state, { user: null, closed: null, age: undefined, profiles: [], people: [], histories: {}, crews: {}, signup: false, sessions: [], reactions: [], comments: [], avatars: {}, tab: 'home', feedCount: FEED_FIRST, loadError: null, statsAnchor: null, monthsOpen: false, pages: [] });
  state.rev++;
  if ($sheet.classList.contains('open')) closeSheet();
  render();
}
// Eigene Änderung sofort übernehmen, ohne alles neu zu laden
function changed() { state.rev++; saveCache(); render(); }
function putSession(row) {
  state.sessions = [row, ...state.sessions.filter((s) => s.id !== row.id)].sort((a, b) => whenOf(b).t - whenOf(a).t);
  changed();
}
function dropSession(id) {
  state.sessions = state.sessions.filter((s) => s.id !== id);
  if (topPage()?.kind === 'post' && topPage().id === id) closePage();
  changed();
}

// Reaktionen und Kommentare sind Beiwerk: klappt das Laden nicht, bleibt der letzte Stand stehen
async function loadHistories() {
  try { return (await api.histories()) || {}; } catch (e) { console.warn('Frühere Zahlen nicht geladen', e); return state.histories; }
}
async function loadCrews() {
  try { return (await api.crews()) || {}; } catch (e) { console.warn('Crews nicht geladen', e); return state.crews; }
}
async function loadSocial() {
  try { return await api.listSocial(); } catch (e) { console.warn('Reaktionen und Kommentare nicht geladen', e); return {}; }
}
// Gleiche Zeilen behalten: ohne Änderung bleiben Liste, Nachschlagewerke und Ansichten, wie sie sind
function keepSame(old, rows, idOf) {
  const known = new Map(old.map((x) => [idOf(x), x]));
  const out = rows.map((x) => { const o = known.get(idOf(x)); return o && JSON.stringify(o) === JSON.stringify(x) ? o : x; });
  return out.length === old.length && out.every((x, i) => x === old[i]) ? old : out;
}
async function loadPeople() {
  try { return await api.listPeople(); } catch (e) { console.warn('Personenliste nicht geladen', e); return state.people; }
}
let refreshing = null;
function refresh() {
  refreshing ||= load().finally(() => { refreshing = null; });
  return refreshing;
}
// Nach einer Änderung: ein schon laufendes Laden abwarten, dann frisch holen
async function refreshNow() { await refreshing; await refresh(); }
async function load() {
  const user = state.user;
  try {
    const since = '2000-01-01T00:00:00Z'; // alle Sessions (für Statistik früherer Monate und Jahre)
    let rev, profiles, sessions, social, people, histories, crews;
    do { // währenddessen etwas gespeichert? Dann ist die Antwort veraltet
      rev = state.rev;
      [profiles, sessions, social, people, histories, crews] = await Promise.all([api.getProfiles(), api.listSessions(since), loadSocial(), loadPeople(), loadHistories(), loadCrews()]);
      if (state.user !== user || tour) return;
      if (!profiles.some((p) => p.id === user.id)) { // auf einem anderen Gerät gelöscht
        const until = await api.closedUntil();
        if (state.user !== user) return;
        if (until) showClosed(until);
        else { await api.logout(); signedOut(); }
        return;
      }
    } while (rev !== state.rev);
    const fresh = {
      profiles: keepSame(state.profiles, profiles, (x) => x.id),
      sessions: keepSame(state.sessions, sessions, (x) => x.id),
      reactions: keepSame(state.reactions, social.reactions || state.reactions, (x) => `${x.session_id} ${x.user_id} ${x.emoji}`),
      people: keepSame(state.people, people, (x) => x.id),
      comments: keepSame(state.comments, social.comments || state.comments, (x) => x.id),
    };
    if (JSON.stringify(crews) !== JSON.stringify(state.crews)) fresh.crews = crews;
    if (JSON.stringify(histories) !== JSON.stringify(state.histories)) {
      fresh.histories = histories;
      if (fresh.sessions === state.sessions) fresh.sessions = [...fresh.sessions]; // Zwischenergebnisse hängen an dieser Liste
    }
    if (Object.keys(fresh).some((k) => fresh[k] !== state[k])) saveCache();
    Object.assign(state, fresh, { loadError: null });
  } catch (e) {
    if (state.user !== user) return;
    state.loadError = errMsg(e);
  }
  state.ready = true;
  // Beim Tippen im Profil nicht dazwischenfunken
  if (!typing()) render();
  drawComments();
  drawCrew();
  let unseen = false;
  try { unseen = localStorage.getItem(TOUR) === user.id; } catch { /* egal */ }
  if (unseen && !state.loadError) { openTour(); return; }
  if (!state.loadError) openLink();
  announceRequest();
  push.load(user.id).then(() => { if (state.user === user) askPush(); }).catch((e) => console.warn('Benachrichtigungen nicht geladen', e));
  loadAge().catch(() => {}); // das Feld fehlt dann bis zum nächsten Laden
  loadAvatars().catch(() => {}).then(() => { if (state.user === user) settleIn(); });
}
// Wenn alles steht: fehlende Bilder noch einmal versuchen, andere Tabs und die nächsten Fotos vorbereiten
let tidied = null; // Liste, zu der schon aufgeräumt ist
function settleIn() {
  photos.fill($app);
  warmUp();
  photos.prefetch([...photoSessions(), ...endedSessions(state.sessions).slice(0, FEED_FIRST)].map((s) => s.photo_path).filter(Boolean));
  if (tidied === state.sessions || state.loadError) return;
  tidied = state.sessions;
  // Fotos, die zu keiner geladenen Session oder Person mehr gehören, vom Gerät löschen
  setTimeout(() => { if (state.user) photos.prune([...state.sessions.map((s) => s.photo_path), ...Object.values(state.avatars)].filter(Boolean)); }, 2000);
}

// Das eigene Alter liegt getrennt vom Profil, weil Freunde das Profil sehen
async function loadAge() {
  const user = state.user;
  if (state.age !== undefined || isNew()) return;
  const age = await api.getAge();
  if (state.user !== user || state.age !== undefined) return;
  state.age = age;
  if (!typing()) render();
}
const typing = () => document.activeElement?.matches('[data-form=profile] input');
async function loadAvatars() {
  const user = state.user;
  const rev = state.rev;
  const avatars = await api.avatars(state.profiles.map((p) => p.id));
  if (state.user !== user || state.rev !== rev) return;
  if (JSON.stringify(avatars) === JSON.stringify(state.avatars)) return;
  state.avatars = avatars;
  saveCache();
  if (!typing()) render();
}
async function saveAvatar(file) {
  await run(async () => {
    const photo = await compressPhoto(file, 512, 0.82, true);
    if (!photo) throw new Error('Das Bild konnte nicht verarbeitet werden. Bitte ein anderes wählen.');
    const path = await api.setAvatar(state.user.id, photo);
    photos.put(path, photo);
    state.avatars[state.user.id] = path;
    changed();
  }, 'Profilbild gespeichert.');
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
function goTab(tab) {
  if (tab !== state.tab) {
    if (tab === 'feed') state.feedCount = FEED_FIRST; // beginnt wieder oben
  }
  // Das Profil liegt als Unterseite über Home
  state.pages = tab === 'profile' ? [{ kind: 'profile', y: 0 }] : [];
  state.tab = tab === 'profile' ? 'home' : tab;
}
const segOn = () => stage().querySelector('.seg:not(.profile-tabs) .on');
async function onAction(el, x) {
  const a = el.dataset.action;
  if (a.startsWith('onb-')) { if (!state.busy) onboarding.act(a, el.dataset); return; }
  if (a === 'list') {
    if (swipe) return;
    const { from, to, sport, by, id, all, mate, weekday } = el.dataset;
    openPage({ kind: 'list', uid: who(), from, to, sport, by, mate, weekday, all: Boolean(all), feedCount: FEED_FIRST });
    if (id) scrollToPost(id);
    return;
  }
  if (a === 'person') {
    const { id } = el.dataset;
    if (topPage()?.kind === 'person' && topPage().id === id) { closeSheet(); scrollTop(); } else openPage({ kind: 'person', id });
    return;
  }
  if (a === 'live') { liveSheet(); return; }
  if (a === 'crew') { crewSheet(el.dataset.id); return; }
  if (a === 'profile') { openPage({ kind: 'profile', view: el.dataset.v }); return; }
  if (a === 'profile-view') { topPage().view = el.dataset.v; slide(() => stage().querySelector('.profile-tabs .on'), render); return; }
  if (a === 'post') { openPage({ kind: 'post', id: el.dataset.id }); return; }
  if (a === 'challenge') { openPage({ kind: 'challenge', id: el.dataset.id }); return; }
  if (a === 'points') { openPage({ kind: 'points' }); return; }
  if (a === 'challenge-new') { challenges.create(); return; }
  if (a === 'challenge-soon') { closeSheet(); toast('Challenges kommen bald. Das hier ist eine Vorschau.'); return; }
  if (a === 'friends') { openPage({ kind: 'friends' }); return; }
  if (a === 'friends-edit') { topPage().edit = !topPage().edit; render(); return; }
  if (a === 'invite') { await invite(); return; }
  if (a === 'friend-ask') { await friendChange(() => api.askFriend(el.dataset.id)); return; }
  if (a === 'friend-answer') {
    const accept = Boolean(el.dataset.accept);
    const name = state.people.find((p) => p.id === el.dataset.id)?.display_name;
    if ($sheet.classList.contains('open')) closeSheet();
    await friendChange(() => api.answerFriend(el.dataset.id, accept), accept ? `${name} ist jetzt in deiner Crew.` : 'Anfrage abgelehnt.');
    return;
  }
  if (a === 'friend-remove') {
    const { id } = el.dataset;
    const friend = isVisible(id);
    if (friend && !confirm(`Freundschaft mit ${nameOf(id)} beenden? Ihr seht euch dann gegenseitig nicht mehr.`)) return;
    await friendChange(async () => {
      await api.removeFriend(id);
      if (friend) state.pages = state.pages.filter((p) => p.kind === 'friends' || p.kind === 'profile');
    }, friend ? 'Freundschaft beendet.' : 'Anfrage zurückgezogen.');
    return;
  }
  if (a === 'auth-mode') { state.signup = !state.signup; render(); return; }
  if (a === 'list-all') { Object.assign(topPage(), { all: Boolean(el.dataset.all), feedCount: FEED_FIRST }); slide(segOn, render); scrollTop(); return; }
  if (a === 'back') { if (!back) closePage(); return; }
  if (a === 'records') { recordsSheet(el.dataset.kind); return; }
  if (a === 'recap') { openRecap(Number(el.dataset.year)); return; }
  if (a === 'recap-go') { recapGo(Number(el.dataset.d)); return; }
  if (a === 'range') { Object.assign(period(), { statsRange: el.dataset.range, statsAnchor: null }); slide(segOn, render); return; }
  if (a === 'shift') {
    const pager = stage().querySelector('#pager');
    const dir = Number(el.dataset.d);
    if (swipe || !pager || !neighbour(dir)) return;
    swipe = { pager };
    swipeBegin();
    pager.getBoundingClientRect(); // Startposition festhalten, damit die Bewegung läuft
    settle(dir);
    return;
  }
  if (a === 'tab') { slide(() => document.querySelector('#tabbar .on'), () => { goTab(el.dataset.tab); render(); }); scrollTop(); return; }
  if (a === 'refresh') { el.classList.add('spin'); await refresh(); el.classList.remove('spin'); return; }
  if (a === 'push') { await run(() => push.toggle(el.dataset.kind)); return; }
  if (a === 'push-on') {
    await run(async () => { const ok = await push.turnOn(); closeSheet(); if (ok) toast('Benachrichtigungen sind an.'); });
    return;
  }
  if (a === 'logout') {
    await push.turnOff().catch(() => {}); // solange die Anmeldung noch gilt
    await api.logout();
    signedOut();
    return;
  }
  if (a === 'account-close-ask') { closeAccountSheet(); return; }
  if (a === 'account-close') {
    await run(async () => {
      await refreshing; // ein laufendes Laden soll die Anmeldung nicht durcheinanderbringen
      showClosed(await api.closeAccount());
    });
    return;
  }
  if (a === 'account-restore') {
    await run(async () => {
      const id = await api.restoreAccount();
      signedOut();
      state.user = { id };
      goTab('home');
      await refreshNow();
    }, 'Dein Konto ist wieder da.');
    return;
  }
  if (a === 'start') { startSheet(); return; }
  if (a === 'sport') {
    if (form) { pickSport(el.dataset.sport); pop($sheet.querySelector('.sport-head'), 0.94); return; }
    await run(async () => {
      el.classList.add('on');
      const row = await api.startSession(state.user.id, el.dataset.sport);
      closeSheet(); goTab('home'); putSession(row); scrollTop();
    }, 'Timer läuft. Gutes Training!');
    return;
  }
  if (a === 'months-more') { // nur umschalten statt neu zeichnen, damit es gleitet
    state.monthsOpen = !state.monthsOpen;
    el.setAttribute('aria-expanded', state.monthsOpen);
    el.nextElementSibling.inert = !state.monthsOpen;
    return;
  }
  if (a === 'sport-group') {
    const g = el.dataset.group;
    if (!pick.open.delete(g)) pick.open.add(g);
    renderPicker();
    return;
  }
  if (a === 'favorites') { favoritesSheet(); return; }
  if (a === 'favorites-edit') { pick.edit = !pick.edit; renderPicker(); return; }
  if (a === 'favorite') { toggleFavorite(el.dataset.sport); return; }
  if (a === 'toggle-sports') { renderSportPick(!el.classList.contains('open')); return; }
  if (a === 'react') { closeSheet(); toggleReaction(el.dataset.id, el.dataset.emoji); return; }
  if (a === 'react-menu') { reactMenu(el); return; }
  if (a === 'comments') { commentsSheet(el.dataset.id); return; }
  if (a === 'comment-delete') {
    const c = state.comments.find((x) => x.id === el.dataset.id);
    if (c && confirm('Diesen Kommentar löschen?')) {
      await run(async () => {
        await api.deleteComment(c.id);
        state.comments = state.comments.filter((x) => x.id !== c.id);
        socialChanged(c.session_id);
        drawComments();
      });
    }
    return;
  }
  if (a === 'post-menu') { postMenu(el); return; }
  if (a === 'edit') { sessionSheet('edit', el.dataset.id); return; }
  if (a === 'remove-photo') { removePhoto(); return; }
  if (a === 'cat-edit') { addOwn(el.dataset.group); form.catEdit = !form.catEdit; renderOptions(el.dataset.group); return; }
  if (a === 'cat') { editCat(el.dataset.group, el.dataset.value); return; }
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
  if (a === 'feed-at') { // zum Beitrag im Feed springen
    const { id } = el.dataset;
    const at = state.sessions.filter((s) => s.ended_at).findIndex((s) => s.id === id);
    goTab('feed');
    state.feedCount = Math.max(state.feedCount, at + FEED_FIRST);
    render();
    scrollTop();
    scrollToPost(id);
    return;
  }
  if (a === 'finish') { sessionSheet('finish'); return; }
  if (a === 'manual') { if (!swipe) sessionSheet('manual', null, el.dataset.day); return; }
  if (a === 'stats-at') { // Woche, Monat oder Jahr in der Statistik öffnen
    if (swipe) return;
    if ($sheet.classList.contains('open')) closeSheet();
    const person = personPage(); // auf einer Profilseite bleibt man bei dieser Person
    if (person) while (topPage() !== person) state.pages.pop();
    else goTab('stats');
    Object.assign(period(), { statsRange: el.dataset.range, statsAnchor: el.dataset.at ? dayDate(el.dataset.at) : null });
    render();
    if (person) document.querySelector('#view .seg').scrollIntoView({ block: 'center' });
    else scrollTop();
    return;
  }
  if (a === 'avatar-remove') {
    await run(async () => { await api.setAvatar(state.user.id, null); delete state.avatars[state.user.id]; changed(); }, 'Profilbild entfernt.');
    return;
  }
  if (a === 'close-sheet') { closeSheet(); return; }
  if (a === 'toggle-wheel') { toggleWheel(el.dataset.which); return; }
  if (a === 'wheel-pick') { el.parentElement.scrollTo({ top: Number(el.dataset.i) * WHEEL_ITEM, behavior: 'smooth' }); return; }
  if (a === 'chip') {
    const { group, value } = el.dataset;
    if (group === 'with') {
      form.with = form.with.includes(value) ? form.with.filter((w) => w !== value) : [...form.with, value];
      el.classList.toggle('on');
      pop(el);
      return;
    }
    if (group === 'workout') {
      form.workout = form.workout.includes(value) ? form.workout.filter((w) => w !== value) : [...form.workout, value];
      el.classList.toggle('on');
      pop(el);
    } else {
      form[group] = form[group] === value ? null : value;
      renderOptions(group);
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
  if (a === 'photo') { const url = await photos.get(el.dataset.photo); if (url) openSheet(`<img class="photo-full" src="${esc(url)}" alt="Foto zur Session" data-action="close-sheet">`, 'full'); return; }
  if (a === 'goal-page') { openPage({ kind: 'goal' }); return; }
  if (a === 'goal-edit') { goalSheet(yearGoal() ? 0 : goalOf(state.user.id), yearGoal()); return; }
  if (a === 'goal-week') { goalSheet(Number(el.dataset.n)); pop($sheet.querySelector('.goal-week .on')); return; }
  if (a === 'goal-tip') { markTip(Number(el.dataset.n)); return; }
  if (a === 'goal-step') { markTip(Math.max(1, Number(goalInput().value) + Number(el.dataset.d))); return; }
  if (a === 'goal-remove') { await saveGoal(0); return; }
  if (a === 'goal') {
    const input = el.closest('form').weekly_goal;
    input.value = Math.min(7, Math.max(1, Number(input.value) + Number(el.dataset.d)));
    keepDraft(input);
    pop(input, 0.92);
    return;
  }
}
// Ungespeichertes im Profil übersteht das Neuzeichnen, etwa nach dem Entfernen einer Person
function keepDraft(input) {
  const page = topPage();
  if (page?.kind === 'profile') page.draft = { ...page.draft, [input.name]: input.value };
}

async function onSubmit(formEl) {
  const kind = formEl.dataset.form;
  const f = new FormData(formEl);
  if (kind === 'login') {
    await run(async () => {
      const id = await api.login(f.get('email').trim().toLowerCase(), f.get('password'));
      if (!id) { showClosed(await api.closedUntil()); return; }
      state.user = { id };
      goTab('home');
      await refresh();
    });
    return;
  }
  if (kind === 'onboarding') { if (!state.busy) await onboarding.submit(formEl); return; }
  if (kind === 'profile') {
    await run(async () => {
      const patch = { display_name: f.get('display_name').trim(), weekly_goal: Number(f.get('weekly_goal')) };
      await api.updateProfile(state.user.id, patch);
      Object.assign(me(), patch);
      const age = Number(f.get('age')) || null;
      if (f.has('age') && age !== state.age) { await api.saveAge(state.user.id, age); state.age = age; }
      if (topPage()?.kind === 'profile') delete topPage().draft;
      changed();
    }, 'Profil gespeichert.');
    return;
  }
  if (kind === 'comment') {
    const body = f.get('body').trim();
    const { id } = formEl.dataset;
    if (!body) return;
    await run(async () => {
      const row = await api.addComment({ session_id: id, user_id: state.user.id, body });
      state.comments = [...state.comments.filter((c) => c.id !== row.id), row];
      formEl.reset();
      socialChanged(id);
      drawComments(true);
    });
    return;
  }
  if (kind === 'year-goal') { await saveGoal(Math.round(Number(f.get('year_goal')))); return; }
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
    const add = ADD[document.activeElement?.name];
    if (add) { add(); return; }
    onSubmit(e.target);
  });
}
$sheet.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && ADD[e.target.name]) { e.preventDefault(); ADD[e.target.name](); }
  if (e.key === 'Enter' && e.target.name === 'cat_name') { e.preventDefault(); e.target.closest('.ask').answer('save'); }
  if (e.key === 'Enter' && e.target.name === 'title') { e.preventDefault(); e.target.blur(); } // Tastatur zu, nicht speichern
});
$app.addEventListener('input', (e) => {
  if (e.target.closest('.onb')) { onboarding.input(e.target); return; }
  if (e.target.closest('[data-form=profile]')) { keepDraft(e.target); return; }
  if (e.target.name !== 'people' || topPage()?.kind !== 'friends') return;
  topPage().q = e.target.value;
  render();
});
$app.addEventListener('change', (e) => {
  const file = e.target.dataset.action === 'pick-avatar' && e.target.files?.[0];
  if (file) { saveAvatar(file); e.target.value = ''; }
});
window.visualViewport?.addEventListener('resize', fitKeyboard);
window.visualViewport?.addEventListener('scroll', fitKeyboard);
// Eingabe wächst mit dem Namen
$sheet.addEventListener('input', (e) => {
  if (e.target.name === 'year_goal') { markTip(); return; }
  const reactTo = e.target.dataset.reactInput;
  if (reactTo) {
    const emoji = firstEmoji(e.target.value);
    if (!emoji) { e.target.value = ''; return; }
    closeSheet();
    if (!state.reactions.some((r) => isReaction(r, { session_id: reactTo, user_id: state.user.id, emoji }))) toggleReaction(reactTo, emoji);
    return;
  }
  if (ADD[e.target.name]) e.target.parentElement.dataset.v = e.target.value || e.target.placeholder;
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
  form.packed = compressPhoto(file);
  form.packed.catch(() => {}); // die Meldung kommt beim Speichern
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
  for (const el of document.querySelectorAll('.timer')) el.textContent = fmtClock(Math.max(0, Math.floor((Date.now() - new Date(el.dataset.start)) / 1000)));
}
setInterval(tick, 1000);

// Beim Zurückkehren in die App neu laden (z. B. wenn Lena eingecheckt hat)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.ready || tour || $sheet.classList.contains('open')) return;
  if (updateReady && !state.busy && !document.activeElement?.closest('form')) location.reload();
  else if (state.user) refresh();
});

// Solange die App offen ist: hat jemand eingecheckt, aufgehört oder angefragt? Nur dann alles neu laden
setInterval(async () => {
  const user = state.user;
  const idle = () => document.visibilityState === 'visible' && state.ready && state.user && state.user === user && !state.busy && !tour && !swipe && !back && !$sheet.classList.contains('open');
  if (!idle()) return;
  try {
    const ids = (list) => list.map((s) => s.id).sort().join();
    const rel = (list) => list.map((p) => p.id + p.relation).sort().join();
    const [active, people] = await Promise.all([api.listActive(), loadPeople()]);
    if (idle() && (ids(active) !== ids(state.sessions.filter((s) => !s.ended_at)) || rel(people) !== rel(state.people))) await refresh();
  } catch { /* beim nächsten Mal */ }
}, 30e3);

// ---------- Start ----------
async function init() {
  if (!api) { render(); return; }
  api.onSignedOut?.(() => { if (state.user || state.closed) signedOut(); });
  state.signup = Boolean(api.startWithSignup);
  try {
    const id = api.rememberedUser?.() || await api.currentUser();
    if (id) state.user = { id };
    else if (!state.signup) state.closed = await api.closedUntil();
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

// Neue Version: lädt von selbst im Hintergrund. Ist sie da, kommt der Hinweis mit „Neu starten“.
// Wer ihn übergeht, hat sie beim nächsten Zurückkehren in die App.
const $update = document.getElementById('update');
function showUpdate() {
  updateReady = true;
  if ($update.firstChild) return;
  $update.innerHTML = '<b>Neue Version ist da</b><button class="btn sm">Neu starten</button>';
  $update.classList.add('show');
  $update.querySelector('button').addEventListener('click', (e) => {
    e.currentTarget.disabled = true;
    // Läuft noch ein Speichern, erst das zu Ende bringen
    const restart = () => { if (state.busy) setTimeout(restart, 200); else location.reload(); };
    restart();
  });
}
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  let hasVersion = Boolean(navigator.serviceWorker.controller); // beim allerersten Besuch ist nichts neu
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hasVersion) showUpdate();
    hasVersion = true;
  });
  // Das iPhone hält die App tagelang offen und sucht dabei nicht selbst nach Neuem
  let checked = Date.now();
  const check = async () => {
    if (document.visibilityState !== 'visible' || Date.now() - checked < 60e3) return;
    checked = Date.now();
    try { await (await navigator.serviceWorker.getRegistration())?.update(); } catch { /* ohne Netz beim nächsten Mal */ }
  };
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { // Benachrichtigung angetippt, App war schon offen
    if (typeof e.data?.open !== 'string') return;
    link = e.data.open;
    if (state.user) refresh();
  });
  document.addEventListener('visibilitychange', check);
  setInterval(check, 10 * 60e3);
}
