// Challenges: bisher nur ein Mock-up (Aufbau wie bei GymRats). Die vier Challenges sind fest eingetragen und
// laufen immer im aktuellen Monat, die Zahlen darin sind die echten der Crew. Gespeichert wird nichts.
import { ICON, sportIcon } from './icons.js?v=59';
import { SPORT_GROUPS } from './sports.js?v=59';
import { ruleText } from './points.js?v=59';

const LIST = [
  { id: 'days', title: (month) => `${month}-Challenge`, by: 'Aktive Tage', icon: 'flame' },
  { id: 'sweat', title: () => 'Sweatpoints', by: 'Punkte', icon: 'drop' },
  { id: 'run', title: () => 'Kilometer laufen', by: 'Kilometer', sport: 'run' },
  { id: 'gym', title: () => 'Stunden im Gym', by: 'Stunden', sport: 'gym' },
];
const num = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

// h: Helfer aus app.js. score(art, id, von, bis) liefert den Wert einer Person
export function createChallenges({ esc, avatar, people, month, score, openSheet }) {
  const iconOf = (c) => (c.sport ? sportIcon(c.sport) : ICON[c.icon]);
  function span() {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    const to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const total = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const left = total - now.getDate() + 1; // heute zählt noch mit
    return { from, to, left: left === 1 ? 'Letzter Tag' : `Noch ${left} Tage`, done: Math.round(((now.getDate() - 1) / total) * 100) };
  }
  // Gleicher Wert, gleicher Platz. Ohne Wert kein Platz
  function ranking(c) {
    const { from, to } = span();
    const rows = people().map((p) => ({ id: p.id, name: p.display_name, value: score(c.id, p.id, from, to) })).sort((a, b) => b.value - a.value);
    return rows.map((r) => ({ ...r, place: r.value ? 1 + rows.filter((x) => x.value > r.value).length : null }));
  }
  const cover = (c, tag, attrs = '') => {
    const s = span();
    return `<${tag} class="ch-cover" ${attrs}><span class="ch-top"><i>${iconOf(c)}</i><em>Vorschau</em></span>
      <b>${esc(c.title(month(s.from)))}</b><span class="ch-meta"><span>${c.by}</span><span>${s.left}</span></span>
      <span class="ch-bar"><i style="width:${s.done}%"></i></span></${tag}>`;
  };
  function podium(rows) {
    const top = rows.slice(0, 3);
    const order = top.length > 1 ? [top[1], top[0], top[2]].filter(Boolean) : top;
    return `<section class="card podium">${order.map((r) => `<button class="p${r.place || 0}" data-action="person" data-id="${r.id}">
      ${avatar(r.id)}<span>${esc(r.name)}</span><b>${num(r.value)}</b><i>${r.place || ''}</i></button>`).join('')}</section>`;
  }
  function tab() {
    const [main, ...more] = LIST;
    return `${cover(main, 'button', `data-action="challenge" data-id="${main.id}"`)}
      ${podium(ranking(main))}
      <h3 class="section">Weitere Challenges</h3>
      <section class="card list ch-more">${more.map((c) => {
    const first = ranking(c)[0];
    return `<button class="row" data-action="challenge" data-id="${c.id}"><span class="tname"><i class="sicon">${iconOf(c)}</i><span>${esc(c.title())}<small>${span().left}</small></span></span>
        <b>${first?.value ? avatar(first.id, 'sm') : ''}${ICON.next}</b></button>`;
  }).join('')}</section>
      <button class="btn primary block" data-action="challenge-new">${ICON.plus}Challenge erstellen</button>`;
  }
  function page({ id }) {
    const c = LIST.find((x) => x.id === id) || LIST[0];
    const rows = ranking(c);
    const max = rows[0]?.value || 1;
    return {
      title: 'Challenge',
      html: `${cover(c, 'section')}
        <h3 class="section">Rangliste</h3>
        <section class="card list ch-rank">${rows.map((r) => `<button class="row" data-action="person" data-id="${r.id}"><em>${r.place || '–'}</em>${avatar(r.id)}
          <span class="ch-name">${esc(r.name)}<i><i style="width:${Math.round((r.value / max) * 100)}%"></i></i></span><b>${num(r.value)}</b></button>`).join('')}</section>
        ${c.id === 'sweat' ? `<button class="btn outline block" data-action="points">So gibt es Punkte</button>` : ''}`,
    };
  }
  // Voreinstellung: wofür es in welcher Sportart einen Punkt gibt
  function rules() {
    return {
      title: '1 Punkt gibt es für',
      html: SPORT_GROUPS.map((g) => `<h3 class="section">${esc(g.label)}</h3><section class="card list">${g.sports.map((s) => `<div class="row"><span class="tname"><i class="sicon">${sportIcon(s.id)}</i><span>${esc(s.id === 'steps' ? 'Schritte' : s.label)}</span></span><b>${ruleText(s.id)}</b></div>`).join('')}</section>`).join(''),
    };
  }
  function create() {
    const choice = (name, type, list) => `<div class="chips">${list.map(([label, on]) => `<label class="chip ch-chip"><input type="${type}" name="${name}" ${on ? 'checked' : ''}>${label}</label>`).join('')}</div>`;
    openSheet(`<div class="sheet-bar"><button type="button" class="link" data-action="close-sheet">Abbrechen</button><h2>Neue Challenge</h2><span></span></div>
      <h3 class="field-label">Name</h3><input class="ch-input" maxlength="40" placeholder="Sommer-Challenge" aria-label="Name der Challenge">
      <h3 class="field-label">Was zählt</h3>${choice('ch-by', 'radio', [['Aktive Tage', 1], ['Sweatpoints'], ['Sessions'], ['Stunden'], ['Kilometer'], ['Schritte']])}
      <h3 class="field-label">Dauer</h3>${choice('ch-len', 'radio', [['1 Woche'], ['1 Monat', 1], ['3 Monate'], ['Ganzes Jahr']])}
      <h3 class="field-label">Wer macht mit</h3>${choice('ch-who', 'checkbox', people().map((p) => [esc(p.display_name), 1]))}
      <button type="button" class="btn primary block big" data-action="challenge-soon">Challenge starten</button>`);
  }
  return { tab, page, rules, create };
}
