// Jahresrückblick zum Durchtippen und die Rekorde, die aus aktiven Tagen entstehen.
// Gerechnet wird nur mit dem, was app.js übergibt: Tage als 'JJJJ-MM-TT',
// Trainings als { day, sport, mins, key, joint } (key = zusammengelegte Session, joint = mit der anderen Person).
import { ICON, sportIcon } from './icons.js?v=63';
import { sportName } from './sports.js?v=63';

const at = (key) => new Date(`${key}T12:00:00`); // mittags, damit die Zeitumstellung keinen Tag verschiebt
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const plusDays = (key, n) => { const d = at(key); d.setDate(d.getDate() + n); return keyOf(d); };
const weekday = (key) => (at(key).getDay() + 6) % 7;
const fmt = (key, opts) => at(key).toLocaleDateString('de-DE', opts);
const fmtDay = (key) => fmt(key, { day: 'numeric', month: 'long' });
const monthName = (m) => new Date(2026, m, 1).toLocaleDateString('de-DE', { month: 'long' });
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const range = (n) => Array.from({ length: n }, (_, i) => i);
const maxAt = (list) => list.indexOf(Math.max(...list));
// Lange Wörter kleiner setzen, damit sie auf eine Zeile passen
const word = (w) => `<b class="rc-word${w.length > 10 ? ' long' : ''}">${w}</b>`;

// ---------- Rekorde ----------
// Längste Folge aktiver Tage: { n, from, to }, to einschließlich
export function longestRun(days) {
  let best = null;
  let cur = null;
  for (const day of [...days].sort()) {
    cur = cur && plusDays(cur.to, 1) === day ? { n: cur.n + 1, from: cur.from, to: day } : { n: 1, from: day, to: day };
    if (!best || cur.n > best.n) best = cur;
  }
  return best;
}
// Montage aller Wochen mit sieben aktiven Tagen. Eine Woche gehört zum Jahr ihres Donnerstags.
export function perfectWeeks(days) {
  const count = {};
  for (const day of new Set(days)) { const mon = plusDays(day, -weekday(day)); count[mon] = (count[mon] || 0) + 1; }
  return Object.keys(count).filter((mon) => count[mon] === 7).sort();
}
export const weekYear = (mon) => Number(plusDays(mon, 3).slice(0, 4));
// Jeder 50. aktive Tag eines Jahres
export function milestones(days) {
  const seen = {};
  const out = [];
  for (const day of [...new Set(days)].sort()) {
    const year = day.slice(0, 4);
    seen[year] = (seen[year] || 0) + 1;
    if (seen[year] % 50 === 0) out.push({ n: seen[year], day });
  }
  return out;
}

// ---------- Rückblick ----------
// old: fertige Zahlen (api.histories) für Zeiten, deren Trainings man nicht sieht: { mine, theirs, joint: [Tage] }
export function yearRecap(year, mine, theirs, partner, old = {}) {
  const inYear = (x) => x.day.startsWith(`${year}-`);
  const list = mine.filter(inYear).sort((a, b) => a.day.localeCompare(b.day));
  const oldDays = (h) => (h?.days || []).filter((d) => d.startsWith(`${year}-`));
  const ofYear = (rows) => (rows || []).filter((m) => m.month.startsWith(`${year}-`));
  const sum = (k) => ofYear(old.mine?.months).reduce((n, m) => n + Number(m[k]), 0);
  const active = new Set([...oldDays(old.mine), ...list.map((x) => x.day)]);
  if (!active.size) return null;
  const all = [];
  for (let d = `${year}-01-01`; d.startsWith(`${year}-`); d = plusDays(d, 1)) all.push(d);

  const months = range(12).map(() => 0);
  const weekdays = range(7).map(() => 0);
  for (const d of active) { months[Number(d.slice(5, 7)) - 1]++; weekdays[weekday(d)]++; }

  // Trainings ohne erkannte Sportart zählen als Tag, aber nicht in der Rangliste
  const sports = {};
  for (const x of list) {
    if (x.sport === 'open' || x.sport === 'other') continue;
    const s = (sports[x.sport] ||= { id: x.sport, keys: new Set(), months: range(12).map(() => new Set()) });
    s.keys.add(x.key);
    s.months[Number(x.day.slice(5, 7)) - 1].add(x.key);
  }
  const ranked = Object.fromEntries(Object.values(sports).map((s) => [s.id, { id: s.id, n: s.keys.size, months: s.months.map((m) => m.size) }]));
  for (const x of ofYear(old.mine?.sports)) {
    if (x.sport === 'open' || x.sport === 'other') continue;
    const s = (ranked[x.sport] ||= { id: x.sport, n: 0, months: range(12).map(() => 0) });
    s.n += x.n;
    s.months[Number(x.month.slice(5, 7)) - 1] += x.n;
  }
  const top = Object.values(ranked)
    .sort((a, b) => b.n - a.n).slice(0, 5);

  let together = null;
  const other = new Set([...oldDays(old.theirs), ...theirs.filter(inYear).map((x) => x.day)]);
  if (partner && other.size) {
    const joint = new Set([...list, ...theirs.filter(inYear)].filter((x) => x.joint).map((x) => x.day).concat(oldDays({ days: old.joint })));
    const perMonth = range(12).map((m) => [...joint].filter((d) => Number(d.slice(5, 7)) === m + 1).length);
    together = {
      name: partner, joint: joint.size, perMonth,
      both: [...active].filter((d) => other.has(d)).length,
      none: all.filter((d) => !active.has(d) && !other.has(d)).length,
    };
  }
  // Randwochen reichen ins Nachbarjahr, deshalb hier alle Tage
  const perfect = perfectWeeks([...(old.mine?.days || []), ...mine.map((x) => x.day)]).filter((m) => weekYear(m) === year);
  const first = plusDays(`${year}-01-04`, -weekday(`${year}-01-04`));
  const weeks = [];
  for (let w = first; weekYear(w) === year; w = plusDays(w, 7)) weeks.push(w);

  const mins = list.reduce((n, x) => n + x.mins, sum('mins'));
  const timed = list.filter((x) => x.mins > 0);
  const longest = [...timed, old.mine?.longest].filter((x) => x && inYear(x)).reduce((a, x) => (x.mins > (a?.mins || 0) ? x : a), null);
  const day1 = [...active].sort()[0];
  return {
    year, all, active, months, weekdays, top, together, perfect, weeks,
    weekdayTotal: weekdays.map((_, i) => all.filter((d) => weekday(d) === i).length),
    first: list[0]?.day === day1 ? list[0] : { day: day1, sport: old.mine.first }, sessions: new Set(list.map((x) => x.key)).size + sum('n'), run: longestRun(active), miles: milestones(active).filter((m) => m.n % 100 === 0),
    // Zeit nur, wenn sie für die meisten Trainings bekannt ist
    time: longest && (timed.length + sum('timed')) * 2 >= list.length + sum('total') ? { mins, longest } : null,
  };
}

const bars = (values, labels, best) => `<div class="rc-bars">${values.map((v, i) => `<div class="${i === best ? 'best' : ''}"><em>${v || ''}</em><i style="--v:${v / Math.max(1, ...values)}"></i><span>${labels[i]}</span></div>`).join('')}</div>`;
const M = [...'JFMAMJJASOND'];

// Jede Seite: [Farbton, Inhalt]. Seiten ohne passende Daten fallen weg.
export function recapPages(r, name, { esc, fmtDur, own = true, links = true }) {
  const your = (one, text) => (own ? `${one} ${text}` : text[0].toUpperCase() + text.slice(1)); // im Profil von Freunden ohne „dein“
  const big = (label, n, text = '') => `<p class="rc-label">${label}</p><b class="rc-num">${n}</b>${text ? `<p class="rc-text">${text}</p>` : ''}`;
  const pages = [];
  pages.push(['dark', `<p class="rc-label">${esc(name)}</p><b class="rc-year">${own ? 'Dein' : 'Das war'}<br>${r.year}</b>
    <p class="rc-text">Los ging es am ${fmtDay(r.first.day)}${['open', 'other'].includes(r.first.sport) ? '' : ` mit ${esc(sportName(r.first.sport))}`}.</p>`]);

  pages.push(['light', `${big('Aktive Tage', r.active.size, `An ${Math.round((r.active.size / r.all.length) * 100)} % aller Tage ${own ? 'warst du ' : ''}aktiv.`)}
    <div class="rc-year-dots">${r.all.map((d) => `<i class="${r.active.has(d) ? 'on' : ''}"></i>`).join('')}</div>`]);

  const bm = maxAt(r.months);
  const ties = range(12).filter((m) => m !== bm && r.months[m] === r.months[bm]).map(monthName);
  pages.push(['lime', `<p class="rc-label">${your('Dein', 'stärkster Monat')}</p>${word(monthName(bm))}
    <p class="rc-text">${r.months[bm]} von ${new Date(r.year, bm + 1, 0).getDate()} Tagen aktiv.${ties.length ? ` Auch im ${ties.join(' und ')} waren es ${r.months[bm]} Tage.` : ''}</p>${bars(r.months, M, bm)}`]);

  const bw = maxAt(r.weekdays);
  pages.push(['dark', `<p class="rc-label">${your('Dein', 'stärkster Wochentag')}</p>${word(WEEKDAYS[bw])}
    <p class="rc-text">An ${r.weekdays[bw]} von ${r.weekdayTotal[bw]} ${WEEKDAYS[bw]}en ${own ? 'warst du ' : ''}aktiv.</p>${bars(r.weekdays, WEEKDAYS.map((w) => w.slice(0, 2)), bw)}`]);

  if (r.run.n > 1) {
    pages.push(['light', `${big('Tage am Stück', r.run.n, `${fmtDay(r.run.from)} bis ${fmtDay(r.run.to)}`)}
      <div class="rc-run">${range(r.run.n).map(() => '<i></i>').join('')}</div>`]);
  }
  if (r.perfect.length) {
    const set = new Set(r.perfect);
    pages.push(['lime', `${big(r.perfect.length === 1 ? 'Perfekte Woche' : 'Perfekte Wochen', r.perfect.length, 'Sieben von sieben Tagen aktiv.')}
      <div class="rc-weeks">${r.weeks.map((w) => `<i class="${set.has(w) ? 'on' : ''}"></i>`).join('')}</div>`]);
  }
  if (r.miles.length) {
    pages.push(['dark', `<p class="rc-label">${your('Deine', 'Meilensteine')}</p><div class="rc-miles">${r.miles.map((m) => `<div><b>${m.n}</b><span>${fmtDay(m.day)}</span></div>`).join('')}</div>`]);
  }
  if (r.top.length) {
    pages.push(['light', `<p class="rc-label">${your('Deine', 'Top-Sportarten')}</p>${word(esc(sportName(r.top[0].id)))}
      <ol class="rc-top">${r.top.map((s) => `<li><i>${sportIcon(s.id)}</i><span>${esc(sportName(s.id))}</span><b>${s.n}×</b></li>`).join('')}</ol>`]);
  }
  if (r.top.length > 1) {
    const most = Math.max(...r.top.flatMap((s) => s.months));
    pages.push(['dark', `<p class="rc-label">${your('Deine', 'Sportphasen')}</p><div class="rc-phases">${r.top.map((s) => {
      const peak = maxAt(s.months);
      return `<section><h3>${esc(sportName(s.id))}<span>${monthName(peak)}</span></h3><div>${s.months.map((v, m) => `<i class="${m === peak ? 'best' : ''}" style="--s:${v ? Math.max(0.24, Math.sqrt(v / most)) : 0}"></i>`).join('')}</div></section>`;
    }).join('')}<div class="rc-axis">${M.map((m) => `<span>${m}</span>`).join('')}</div></div>`]);
  }
  if (r.time) pages.push(['lime', big('Trainingszeit', fmtDur(r.time.mins), `Längste Session: ${fmtDur(r.time.longest.mins)} am ${fmtDay(r.time.longest.day)}.`)]);
  if (r.together) {
    const t = r.together;
    const pm = maxAt(t.perMonth);
    const none = t.none ? `<div><b>${t.none}</b><span>${t.none === 1 ? 'Tag' : 'Tage'} ohne Training von ${own ? 'euch ' : ''}beiden</span></div>` : '';
    pages.push(['light', `${t.joint ? big(`Mit ${esc(t.name)} trainiert`, t.joint, `${t.joint === 1 ? 'Ein Tag' : 'Tage'} zusammen, die meisten im ${monthName(pm)}.`) : `<p class="rc-label">${own ? 'Du' : esc(name)} und ${esc(t.name)}</p>`}
      <div class="rc-miles"><div><b>${t.both}</b><span>Tage ${own ? 'wart ihr' : 'waren'} beide aktiv</span></div>${none}</div>`]);
  }
  // Jede Zahl führt zu ihren Sessions
  const row = (label, value, attrs) => (links ? `<button class="rc-row" ${attrs}><span>${label}</span><b>${value}${ICON.next}</b></button>` : `<div class="rc-row"><span>${label}</span><b>${value}</b></div>`);
  const first = (m) => (m > 11 ? `${r.year + 1}-01-01` : `${r.year}-${pad(m + 1)}-01`);
  const span = (from, to, more = '') => `data-action="list" data-from="${from}" data-to="${to}" ${more}`;
  const whole = (more) => span(first(0), first(12), more);
  pages.push(['dark', `<p class="rc-label">${esc(name)}</p><b class="rc-word">${r.year}</b><div class="rc-sum">${[
    row('Aktive Tage', r.active.size, whole()),
    row('Sessions', r.sessions, whole()),
    row('Stärkster Monat', monthName(bm), span(first(bm), first(bm + 1))),
    row('Stärkster Wochentag', WEEKDAYS[bw], whole(`data-weekday="${bw}"`)),
    row('Tage am Stück', r.run.n, span(r.run.from, plusDays(r.run.to, 1))),
    r.perfect.length ? row('Perfekte Wochen', r.perfect.length, 'data-action="records" data-kind="weeks"') : '',
    r.top.length ? row('Top-Sportart', esc(sportName(r.top[0].id)), whole(`data-sport="${esc(r.top[0].id)}"`)) : '',
    r.together?.joint ? row(`Mit ${esc(r.together.name)}`, `${r.together.joint} ${r.together.joint === 1 ? 'Tag' : 'Tage'}`, whole(`data-mate="${esc(r.together.name)}"`)) : '',
  ].join('')}</div>`]);
  return pages;
}

export function recapView(pages, i) {
  const [tone, html] = pages[i];
  return `<div class="recap ${tone}" role="dialog" aria-modal="true" aria-label="Jahresrückblick, Seite ${i + 1} von ${pages.length}">
    <div class="rc-progress">${pages.map((_, n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>
    <button class="rc-nav prev" data-action="recap-go" data-d="-1" aria-label="Zurück" ${i ? '' : 'disabled'}></button>
    <button class="rc-nav next" data-action="recap-go" data-d="1" aria-label="${i === pages.length - 1 ? 'Schließen' : 'Weiter'}"></button>
    <button class="rc-close" data-action="close-sheet" aria-label="Schließen">${ICON.plus}</button>
    <div class="rc-page">${html}</div></div>`;
}
