// Jahresziel in aktiven Tagen: Vorschlag aus dem Wochenziel, Prognose und Verlauf. Reine Rechnung, ohne Zugriff auf die App.
const DAY = 864e5;
const WINDOW = 84; // so viele Tage vor dem Jahreswechsel zählen als bisheriges Tempo
const WEIGHT = 28; // das bisherige Tempo wiegt so viel wie so viele Tage im neuen Jahr
const between = (a, b) => Math.round((b - a) / DAY); // ganze Kalendertage, auch über die Zeitumstellung
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// dates: aktive Tage als Datum (Mitternacht), älteste zuerst. weekly: Wochenziel. now: jetzt.
export function yearSoFar(dates, weekly, now) {
  const jan1 = new Date(now.getFullYear(), 0, 1);
  const today = midnight(now);
  const total = between(jan1, new Date(now.getFullYear() + 1, 0, 1));
  const active = dates.filter((d) => d >= jan1 && d <= today).map((d) => between(jan1, d));
  const done = active.length;
  // Heute zählt erst als vorbei, wenn trainiert wurde. Sonst fällt die Prognose jeden Morgen.
  const passed = between(jan1, today) + (active[done - 1] === between(jan1, today) ? 1 : 0);
  // Wer erst im Lauf des Jahres anfängt, wird ab dem ersten Tag gemessen
  const start = !dates.length ? passed : Math.min(passed, Math.max(0, between(jan1, dates[0])));
  const before = dates.length ? Math.min(WINDOW, between(dates[0], jan1)) : 0;
  const prior = before >= 14 ? dates.filter((d) => d < jan1 && between(d, jan1) <= before).length / before : weekly / 7;
  const rate = (done + prior * WEIGHT) / (passed - start + WEIGHT);
  const left = total - passed;
  return { active, done, passed, start, left, total, forecast: Math.min(total, Math.round(done + rate * left)) };
}

// 5 Tage pro Woche: 260 im Jahr, mit Puffer 250. Mitten im Jahr zählt nur, was noch kommt.
export function suggest(weekly, { done, left }) {
  const rest = (weekly * left) / 7;
  const full = Math.floor(done + rest);
  return { full, buffered: Math.max(1, Math.min(full, Math.round((done + rest * 0.96) / 5) * 5)) };
}

export function outlook(goal, y) {
  const missing = Math.max(0, goal - y.done);
  const ahead = y.done - Math.round((goal * (y.passed - y.start)) / Math.max(1, y.total - y.start));
  const status = !missing ? 'reached' : missing > y.left ? 'lost' : y.forecast >= goal ? 'on' : y.forecast >= goal * 0.95 ? 'close' : 'behind';
  return { ...y, goal, missing, ahead, status, perWeek: y.left ? (missing / y.left) * 7 : 0 };
}
export const STATUS = { reached: 'Ziel erreicht', on: 'On track', close: 'Knapp dran', behind: 'Im Rückstand', lost: 'Nicht mehr erreichbar' };

// Meilensteine bis zum Ziel. Das Ziel selbst ist das Ende des Balkens.
const stops = (goal) => [10, 50, 100, 200, 300].filter((n) => n < goal);
export const nextStop = (o) => stops(o.goal).find((n) => n > o.done) || 0;
// Balken mit einer gestrichelten Linie und Zahl je Meilenstein
export function goalTrack(o) {
  const at = (n) => (n / o.goal) * 100;
  const marks = stops(o.goal).map((n) => `<span class="${n <= o.done ? 'hit' : n === nextStop(o) ? 'next' : ''}${at(n) > 95 ? ' edge' : ''}" style="left:${at(n).toFixed(2)}%"><b>${n}</b></span>`).join('');
  return `<div class="goal-bar"><div class="goal-track"><i style="width:${Math.min(100, at(o.done))}%"></i></div><div class="goal-marks" aria-hidden="true">${marks}</div></div>`;
}

// Verlauf: bisher (Linie), voraussichtlich (gestrichelt), Ziel (grau)
export function goalChart(o) {
  const [W, H, L, R, T, B] = [330, 190, 2, 38, 10, 22];
  const top = Math.max(o.goal, o.forecast, 1);
  const x = (d) => (L + (d / o.total) * (W - L - R)).toFixed(1);
  const y = (n) => T + (1 - n / top) * (H - T - B);
  const at = (n) => y(n).toFixed(1);
  const steps = o.active.map((d, i) => `H${x(d)}V${at(i + 1)}`).join('');
  // Die beiden Zahlen rechts dürfen sich nicht überdecken
  let [a, b] = [y(o.goal), y(o.forecast)];
  if (Math.abs(a - b) < 16) { const mid = Math.min((a + b) / 2, H - B - 8); const s = o.forecast >= o.goal ? 8 : -8; a = mid + s; b = mid - s; }
  const months = [...'JFMAMJJASOND'].map((m, i) => `<text x="${x((i + 0.5) * (o.total / 12))}" y="${H - 4}" text-anchor="middle">${m}</text>`).join('');
  return `<div class="goal-legend"><span class="so-far">Bisher</span><span class="coming">Voraussichtlich</span><span class="plan">Ziel</span></div>
    <svg class="goal-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bisher ${o.done}, voraussichtlich ${o.forecast}, Ziel ${o.goal} aktive Tage">
      <path class="base" d="M${L} ${H - B}H${W - R}"/>
      <path class="plan" d="M${x(o.start)} ${at(0)}L${x(o.total)} ${at(o.goal)}"/>
      <path class="coming" d="M${x(o.passed)} ${at(o.done)}L${x(o.total)} ${at(o.forecast)}"/>
      <path class="so-far" d="M${x(o.start)} ${at(0)}${steps}H${x(o.passed)}"/>
      <circle cx="${x(o.passed)}" cy="${at(o.done)}" r="4.5"/>
      <text class="end" x="${W - R + 6}" y="${(a + 4).toFixed(1)}">${o.goal}</text>
      <text class="end now" x="${W - R + 6}" y="${(b + 4).toFixed(1)}">${o.forecast}</text>${months}</svg>`;
}
