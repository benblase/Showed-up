// Registrieren und Onboarding: im Browser am Handy erst das Icon (install.js), dann Name, Konto, Alter, Wochenziel, Sportarten, Crew. Danach folgt die Führung (tour.js).
// Nach „Konto“ ist die Person angemeldet. Alter, Ziel und Favoriten speichert save am Ende in einem Zug,
// nur Freundschaftsanfragen gehen sofort raus. Erledigt ist alles, sobald profiles.onboarded_at gesetzt ist.
import { ICON, sportIcon } from './icons.js?v=65';
import { createInstall } from './install.js?v=65';
import { pop } from './motion.js?v=65';
import { SPORTS, SPORT_GROUPS, DEFAULT_FAVORITES, MAX_FAVORITES, sportById } from './sports.js?v=65';

const KEY = 'showedup-onboarding'; // Zwischenstand, falls die Seite neu lädt
const STEPS = ['name', 'account', 'age', 'goal', 'sports', 'friends'];
const SIGNED_IN = STEPS.indexOf('age'); // ab hier gibt es das Konto schon
const NAME = /^[A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff]([A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff .'_-]{0,28}[A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff.])?$/; // wie private.name_ok
const SUGGESTED = 9;
const COMMON = [...DEFAULT_FAVORITES, 'yoga', 'hiit', 'hike', 'walk']; // solange es noch zu wenige Leute für echte Vorschläge gibt
const suggest = (ids) => [...new Set([...ids, ...COMMON])].filter((x) => sportById(x).id === x).slice(0, SUGGESTED);
export const AGE_MAX = 120;

// ctx: { esc, letter, me, people, popular, suggested (beide async), rerender, toast, signup({ name, email, password }), save({ age, goal, favorites }) }
export function createOnboarding({ esc, letter, me, people, popular, suggested, rerender, toast, signup, save }) {
  let ob = null;
  const install = createInstall({ esc, toast, rerender });
  const remember = () => { if (ob.id) try { sessionStorage.setItem(KEY, JSON.stringify(ob)); } catch { /* egal */ } };
  function forget() { ob = null; try { sessionStorage.removeItem(KEY); } catch { /* egal */ } }
  function begin() {
    const user = me();
    if (!user) { ob ||= { step: 0, name: '', email: '' }; return; }
    const { id } = user;
    if (ob?.id === id) return;
    let old = null;
    try { old = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* neu anfangen */ }
    ob = old?.id === id ? old : { id, step: SIGNED_IN, age: '', goal: user.weekly_goal || 3, sports: [], top: suggest([]), open: null, crew: null };
    const later = (load, step, take) => load().then((ids) => {
      if (ob?.id !== id) return;
      take(ids);
      if (STEPS[ob.step] !== step) rerender(); // nichts unter dem Finger verschieben
    }).catch(() => {});
    later(popular, 'sports', (ids) => { ob.top = suggest(ids); });
    later(suggested, 'friends', (ids) => { ob.crew = ids; });
  }

  const tiles = (list) => `<div class="sport-grid">${list.map((s) => `<button type="button" class="sport-tile ${ob.sports.includes(s.id) ? 'on' : ''}" data-action="onb-sport" data-id="${s.id}" aria-pressed="${ob.sports.includes(s.id)}"><i>${sportIcon(s.id)}</i><span>${esc(s.label)}</span></button>`).join('')}</div>`;
  const crewButton = (p) => ({
    friend: `<b class="onb-done" aria-label="In deiner Crew">${ICON.check}</b>`,
    received: `<button type="button" class="btn primary sm" data-action="friend-answer" data-accept="1" data-id="${p.id}" aria-label="${esc(p.display_name)} annehmen">Annehmen</button>`,
    sent: `<button type="button" class="btn ghost sm" data-action="friend-remove" data-id="${p.id}" aria-label="Anfrage an ${esc(p.display_name)} zurückziehen">Angefragt</button>`,
  }[p.relation] || `<button type="button" class="btn primary sm" data-action="friend-ask" data-id="${p.id}" aria-label="${esc(p.display_name)} zur Crew hinzufügen">Hinzufügen</button>`);
  const VIEWS = {
    name: () => `<h1>Hey, wie heißt du?</h1>
      <input class="onb-name" name="onb_name" maxlength="30" autocomplete="nickname" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="Dein Name" aria-label="Dein Name" value="${esc(ob.name)}">`,
    account: () => `<h1>Hi ${esc(ob.name)}, leg dein Konto an</h1>
      <label>E-Mail<input name="onb_email" type="email" autocomplete="username" autocapitalize="none" inputmode="email" value="${esc(ob.email)}"></label>
      <label>Passwort<input name="onb_password" type="password" maxlength="72" autocomplete="new-password" placeholder="Mindestens 8 Zeichen"></label>`,
    age: () => `<h1>Wie alt bist du?</h1>
      <input class="onb-age" name="onb_age" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" enterkeyhint="next" aria-label="Alter in Jahren" value="${esc(ob.age)}">
      <p class="onb-note">Dein Alter siehst nur du.</p>`,
    goal: () => `<h1>Wie oft willst du pro Woche trainieren?</h1>
      <div class="onb-goal">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="${n === ob.goal ? 'on' : ''}" data-action="onb-goal" data-n="${n}" aria-pressed="${n === ob.goal}">${n}</button>`).join('')}</div>
      <p class="onb-note">${ob.goal === 1 ? '1 Tag' : `${ob.goal} Tage`} pro Woche</p>`,
    sports: () => `<h1>Welchen Sport machst du?</h1>
      <h3 class="section">Vorschläge</h3>${tiles(ob.top.map(sportById))}
      <h3 class="section">Alle Sportarten</h3>
      <div class="sport-groups">${SPORT_GROUPS.map((g) => {
    const list = SPORTS.filter((s) => s.group === g.id);
    const n = list.filter((s) => ob.sports.includes(s.id)).length;
    const open = ob.open === g.id;
    return `<button type="button" class="sport-group ${open ? 'open' : ''}" data-action="onb-group" data-id="${g.id}" aria-expanded="${open}"><i>${sportIcon(list[0].id)}</i><b>${esc(g.label)}</b>${n ? `<em>${n}</em>` : ''}${ICON.down}</button>${open ? tiles(list) : ''}`;
  }).join('')}</div>`,
    friends() {
      const all = people();
      // Vorschläge stehen fest, solange der Schritt offen ist: wer angetippt wurde, bleibt an seinem Platz
      ob.show ||= [...all.filter((p) => p.relation === 'received').map((p) => p.id), ...(ob.crew || all.filter((p) => p.relation === 'none').slice(0, 5).map((p) => p.id))];
      const rank = (p) => { const i = ob.show.indexOf(p.id); return i < 0 ? 1e6 : i; };
      const rows = [...all].sort((a, b) => rank(a) - rank(b)).map((p) => {
        const top = ob.show.includes(p.id);
        return `<div class="row" data-name="${esc(p.display_name)}" ${top ? 'data-top' : 'hidden'}>${letter(p.display_name)}<span>${esc(p.display_name)}</span>${crewButton(p)}</div>`;
      });
      return `<h1>Bau deine Crew auf</h1>
        <p class="onb-lead">Deine Crew sieht deine Trainings und Fotos und du ihre.</p>
        <label class="search">${ICON.search}<input type="search" name="onb_people" placeholder="Name suchen" aria-label="Name suchen" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search"></label>
        <h3 class="section" data-suggest ${ob.show.length ? '' : 'hidden'}>Vorschläge</h3>
        <section class="card list friends" ${ob.show.length ? '' : 'hidden'}>${rows.join('')}</section>
        <section class="card no-hit" hidden>Niemand mit diesem Namen</section>
        <button type="button" class="btn outline block" data-action="invite">${ICON.plus}Freunde in die App einladen</button>`;
    },
  };

  function go(d) {
    ob.step = Math.min(STEPS.length - 1, Math.max(0, ob.step + d));
    ob.show = null;
    remember();
    rerender();
  }
  // Ohne Suche stehen nur die Vorschläge da, mit Suche alle passenden Namen
  function filter(box, q) {
    const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const want = plain(q.trim());
    const rows = [...box.querySelectorAll('[data-name]')];
    for (const x of rows) x.hidden = want ? !plain(x.dataset.name).includes(want) : !x.hasAttribute('data-top');
    const none = rows.every((x) => x.hidden);
    box.querySelector('.friends').hidden = none;
    box.querySelector('.no-hit').hidden = !(want && none);
    box.querySelector('[data-suggest]').hidden = Boolean(want) || none;
  }
  const CHECKS = {
    name() { ob.name = ob.name.trim().replace(/\s+/g, ' '); return !ob.name ? 'Wie heißt du?' : NAME.test(ob.name) ? '' : 'Der Name geht so nicht. Nimm Buchstaben und Zahlen, höchstens 30 Zeichen.'; },
    account: (f) => (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ob.email.trim()) ? 'Die E-Mail stimmt nicht.' : f.get('onb_password').length < 8 ? 'Das Passwort braucht mindestens 8 Zeichen.' : ''),
    age: () => (Number(ob.age) >= 1 && Number(ob.age) <= AGE_MAX ? '' : 'Bitte gib dein Alter ein.'),
  };

  return {
    forget,
    html() {
      if (!me() && !ob?.step && install.needed()) return install.html(); // noch kein Konto: erst das Icon
      begin();
      const back = ob.step !== SIGNED_IN; // zurück vor das Konto geht nicht, vom Namen geht es zum Anmelden
      return `<form class="onb" data-form="onboarding" data-step="${ob.step}" novalidate>
        <header>${back ? `<button type="button" class="round-btn" data-action="${ob.step ? 'onb-back' : 'auth-mode'}" aria-label="Zurück">${ICON.prev}</button>` : '<span></span>'}
          <div class="onb-bar" role="img" aria-label="Schritt ${ob.step + 1} von ${STEPS.length}">${STEPS.map((_, i) => `<i class="${i <= ob.step ? 'on' : ''}"></i>`).join('')}</div><span></span></header>
        <main>${VIEWS[STEPS[ob.step]]()}</main>
        <footer><button class="btn primary block big">${STEPS[ob.step] === 'account' ? 'Konto erstellen' : 'Weiter'}</button></footer></form>`;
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
      if (el.name === 'onb_name') ob.name = el.value;
      if (el.name === 'onb_email') ob.email = el.value;
      if (el.name === 'onb_age') { el.value = el.value.replace(/\D/g, ''); ob.age = el.value; remember(); }
      if (el.name === 'onb_people') filter(el.closest('.onb'), el.value);
    },
    act(a, { id, n }) {
      if (install.act(a)) return;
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
      if (a !== 'onb-group') document.querySelectorAll(`.onb [data-action=${a}][data-${n ? 'n' : 'id'}="${n || id}"]`).forEach((el) => pop(el, 0.9));
    },
    async submit(formEl) {
      const step = STEPS[ob.step];
      const f = new FormData(formEl);
      const wrong = CHECKS[step]?.(f);
      if (wrong) { toast(wrong, true); return; }
      document.activeElement?.blur();
      const button = formEl.querySelector('footer button');
      if (step === 'account') {
        button.disabled = true;
        // Ist der Name vergeben, geht es mit der Meldung zurück auf die erste Seite
        const failed = await signup({ name: ob.name, email: ob.email.trim().toLowerCase(), password: f.get('onb_password') });
        button.disabled = false;
        if (failed?.startsWith('name')) go(-1);
      } else if (ob.step < STEPS.length - 1) go(1);
      else {
        button.disabled = true;
        await save({ age: Number(ob.age), goal: ob.goal, favorites: ob.sports });
        button.disabled = false;
      }
    },
  };
}
