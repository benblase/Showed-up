// Onboarding nach dem Registrieren: Alter, Wochenziel, Favoriten, Freunde, kurze Erklärung.
// Gespeichert wird am Ende in einem Zug (save), nur Freundschaftsanfragen gehen sofort raus.
// Erledigt ist es, sobald profiles.onboarded_at gesetzt ist.
import { ICON, sportIcon } from './icons.js?v=40';
import { SPORTS, SPORT_GROUPS, DEFAULT_FAVORITES, MAX_FAVORITES, sportById } from './sports.js?v=40';

const KEY = 'showedup-onboarding'; // Zwischenstand, falls die Seite neu lädt
const STEPS = ['age', 'goal', 'sports', 'friends', 'guide'];
const SUGGESTED = 9;
const COMMON = [...DEFAULT_FAVORITES, 'yoga', 'hiit', 'hike', 'walk']; // solange es noch zu wenige Leute für echte Vorschläge gibt
const suggest = (ids) => [...new Set([...ids, ...COMMON])].filter((x) => sportById(x).id === x).slice(0, SUGGESTED);
export const AGE_MIN = 10;
export const AGE_MAX = 99;

// ctx: { esc, letter, me, people, popular (async), rerender, toast, save({ age, goal, favorites }) }
export function createOnboarding({ esc, letter, me, people, popular, rerender, toast, save }) {
  let ob = null;
  const remember = () => { try { sessionStorage.setItem(KEY, JSON.stringify(ob)); } catch { /* egal */ } };
  function forget() { ob = null; try { sessionStorage.removeItem(KEY); } catch { /* egal */ } }
  function begin() {
    const { id } = me();
    if (ob?.id === id) return;
    let old = null;
    try { old = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* neu anfangen */ }
    ob = old?.id === id ? old : { id, step: 0, age: '', goal: me().weekly_goal || 3, sports: [], top: suggest([]), open: null };
    popular().then((ids) => {
      if (ob?.id !== id) return;
      const top = suggest(ids);
      if (top.join() === ob.top.join()) return;
      ob.top = top;
      if (STEPS[ob.step] !== 'sports') rerender(); // nichts unter dem Finger verschieben
    }).catch(() => {});
  }

  const tiles = (list) => `<div class="sport-grid">${list.map((s) => `<button type="button" class="sport-tile ${ob.sports.includes(s.id) ? 'on' : ''}" data-action="onb-sport" data-id="${s.id}" aria-pressed="${ob.sports.includes(s.id)}"><i>${sportIcon(s.id)}</i><span>${esc(s.label)}</span></button>`).join('')}</div>`;
  const point = (icon, title, text) => `<li><i>${icon}</i><div><b>${title}</b><p>${text}</p></div></li>`;
  const VIEWS = {
    age: () => `<h1>Hi ${esc(me().display_name)}, wie alt bist du?</h1>
      <input class="onb-age" name="onb_age" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" enterkeyhint="next" aria-label="Alter in Jahren" value="${esc(ob.age)}">
      <p class="onb-note">Dein Alter siehst nur du.</p>`,
    goal: () => `<h1>Wie oft willst du pro Woche trainieren?</h1>
      <div class="onb-goal">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="${n === ob.goal ? 'on' : ''}" data-action="onb-goal" data-n="${n}" aria-pressed="${n === ob.goal}">${n}</button>`).join('')}</div>
      <p class="onb-note">${ob.goal === 1 ? '1 Tag' : `${ob.goal} Tage`} pro Woche</p>`,
    sports: () => `<h1>Was trainierst du?</h1>
      <h3 class="section">Beliebt</h3>${tiles(ob.top.map(sportById))}
      <h3 class="section">Alle Sportarten</h3>
      <div class="sport-groups">${SPORT_GROUPS.map((g) => {
    const list = SPORTS.filter((s) => s.group === g.id);
    const n = list.filter((s) => ob.sports.includes(s.id)).length;
    const open = ob.open === g.id;
    return list.length ? `<button type="button" class="sport-group ${open ? 'open' : ''}" data-action="onb-group" data-id="${g.id}" aria-expanded="${open}"><i>${sportIcon(list[0].id)}</i><b>${esc(g.label)}</b>${n ? `<em>${n}</em>` : ''}${ICON.down}</button>${open ? tiles(list) : ''}` : '';
  }).join('')}</div>`,
    friends() {
      const all = people();
      const row = (p, btn) => `<div class="row" data-name="${esc(p.display_name)}">${letter(p.display_name)}<span>${esc(p.display_name)}</span>${btn}</div>`;
      const btn = (p) => ({
        friend: `<b class="onb-done" aria-label="In deiner Crew">${ICON.check}</b>`,
        received: `<button class="btn primary sm" data-action="friend-answer" data-accept="1" data-id="${p.id}" aria-label="${esc(p.display_name)} annehmen">Annehmen</button>`,
        sent: `<button class="btn ghost sm" data-action="friend-remove" data-id="${p.id}" aria-label="Anfrage an ${esc(p.display_name)} zurückziehen">Angefragt</button>`,
      }[p.relation] || `<button class="btn primary sm" data-action="friend-ask" data-id="${p.id}" aria-label="${esc(p.display_name)} anfragen">Anfragen</button>`);
      const order = ['received', 'none', 'sent', 'friend'];
      // Wer gerade angetippt wurde, bleibt an seinem Platz: sortiert wird nur beim Öffnen des Schritts
      ob.order ||= [...all].sort((a, b) => order.indexOf(a.relation) - order.indexOf(b.relation)).map((p) => p.id);
      const rank = (p) => { const i = ob.order.indexOf(p.id); return i < 0 ? 1e6 : i; };
      const list = [...all].sort((a, b) => rank(a) - rank(b));
      return `<h1>Wen kennst du schon?</h1>
        ${list.length > 6 ? `<label class="search">${ICON.search}<input type="search" name="onb_people" placeholder="Name suchen" aria-label="Name suchen" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search"></label>` : ''}
        ${list.length ? `<section class="card list friends">${list.map((p) => row(p, btn(p))).join('')}</section>` : ''}
        <button class="btn outline block" data-action="invite">${ICON.plus}Freunde in die App einladen</button>`;
    },
    guide: () => `<h1>So läuft’s</h1>
      <ul class="onb-points">
        ${point(ICON.play, 'Check-in', 'Tippe unten in der Mitte, wenn du loslegst, und auf Beenden, wenn du fertig bist.')}
        ${point(ICON.plus, 'Nachtragen', 'Vergessen? Das Plus oben links trägt ein Training nach.')}
        ${point(ICON.flame, 'Aktive Tage zählen', 'Ein Training macht den Tag aktiv. Schaffst du dein Wochenziel, wächst deine Serie.')}
        ${point(ICON.friends, 'Deine Crew', 'Ihr seht gegenseitig eure Trainings und Fotos und wer gerade trainiert.')}
      </ul>`,
  };

  function go(d) {
    ob.step = Math.min(STEPS.length - 1, Math.max(0, ob.step + d));
    ob.order = null;
    remember();
    rerender();
  }
  const filter = (box, q) => {
    const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    box.querySelectorAll('[data-name]').forEach((x) => { x.hidden = !plain(x.dataset.name).includes(plain(q.trim())); });
  };

  return {
    forget,
    html() {
      begin();
      const last = ob.step === STEPS.length - 1;
      return `<form class="onb" data-form="onboarding" data-step="${ob.step}" novalidate>
        <header>${ob.step ? `<button type="button" class="round-btn" data-action="onb-back" aria-label="Zurück">${ICON.prev}</button>` : '<span></span>'}
          <div class="onb-bar" role="img" aria-label="Schritt ${ob.step + 1} von ${STEPS.length}">${STEPS.map((_, i) => `<i class="${i <= ob.step ? 'on' : ''}"></i>`).join('')}</div><span></span></header>
        <main>${VIEWS[STEPS[ob.step]]()}</main>
        <footer><button class="btn primary block big">${last ? 'Los geht’s' : 'Weiter'}</button></footer></form>`;
    },
    // Nach dem Neuzeichnen desselben Schritts: Scrollposition und Suche wie vorher
    keep(root) {
      const old = root.querySelector('.onb');
      const was = old && { step: old.dataset.step, top: old.querySelector('main').scrollTop, q: old.querySelector('[name=onb_people]')?.value };
      return () => {
        const now = root.querySelector('.onb');
        if (!was || !now || now === old || now.dataset.step !== was.step) return;
        const search = now.querySelector('[name=onb_people]');
        if (search && was.q) { search.value = was.q; filter(now, was.q); }
        now.querySelector('main').scrollTop = was.top;
      };
    },
    input(el) {
      if (el.name === 'onb_age') { el.value = el.value.replace(/\D/g, ''); ob.age = el.value; remember(); }
      if (el.name === 'onb_people') filter(el.closest('.onb'), el.value);
    },
    act(a, { id, n }) {
      if (a === 'onb-back') { go(-1); return; }
      if (a === 'onb-goal') ob.goal = Number(n);
      if (a === 'onb-group') ob.open = ob.open === id ? null : id;
      if (a === 'onb-sport') {
        if (ob.sports.includes(id)) ob.sports = ob.sports.filter((x) => x !== id);
        else if (ob.sports.length >= MAX_FAVORITES) { toast(`Höchstens ${MAX_FAVORITES} Favoriten.`, true); return; }
        else ob.sports = [...ob.sports, id];
      }
      remember();
      rerender();
    },
    async submit() {
      const age = Number(ob.age);
      if (STEPS[ob.step] === 'age' && !(age >= AGE_MIN && age <= AGE_MAX)) { toast(`Bitte ein Alter von ${AGE_MIN} bis ${AGE_MAX} eintragen.`, true); return; }
      if (STEPS[ob.step] === 'friends') document.activeElement?.blur();
      if (ob.step < STEPS.length - 1) { go(1); return; }
      await save({ age, goal: ob.goal, favorites: ob.sports });
    },
  };
}
