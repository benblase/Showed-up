// Führung durch die echte App: alles wird abgedunkelt, ein helles Feld wandert von Stelle zu Stelle.
// Tippen irgendwo oder „Weiter“ geht weiter, das X beendet die Führung.
import { ICON } from './icons.js?v=56';

const PAD = 8; // Luft um die gezeigte Stelle
const GAP = 14; // Abstand zwischen heller Stelle und Karte
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// stops: { show() bereitet die Ansicht vor, target() liefert die Stelle (oder nichts), title, text, button, example }
// done(finished): finished = bis zum letzten Knopf durchgeklickt
export function startTour(stops, { esc, done }) {
  let at = -1;
  const el = document.createElement('div');
  el.id = 'tour';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Führung durch die App');
  el.innerHTML = `<div class="tour-hole"></div><section class="tour-card"></section>`;
  const [hole, card] = el.children;
  const app = document.getElementById('app');
  app.inert = true;
  document.body.append(el);

  function place() {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const target = stops[at].target?.();
    let box = { top: h / 2, left: w / 2, width: 0, height: 0, radius: 0 };
    if (target) {
      const scroller = target.closest('.scroll');
      let min = 4; // oberer Rand der hellen Stelle, unter der Kopfzeile
      if (scroller && !target.closest('.top')) {
        const head = scroller.querySelector('.top');
        const under = () => head?.getBoundingClientRect().bottom || 0;
        const { top, bottom } = target.getBoundingClientRect();
        // Nur scrollen, wenn die Stelle sonst nicht gut zu sehen ist
        if (top < under() || bottom > h * 0.6) scroller.scrollTop += top - scroller.getBoundingClientRect().top - (head?.offsetHeight || 0) - PAD - 6;
        min = under();
      }
      const r = target.getBoundingClientRect();
      const top = Math.max(min, r.top - PAD);
      const left = Math.max(4, r.left - PAD);
      const height = Math.min(r.bottom + PAD, h - 4, top + h * 0.52) - top;
      const css = getComputedStyle(target).borderRadius;
      box = { top, left, height, width: Math.min(r.right + PAD, w - 4) - left, radius: css.endsWith('%') ? 999 : Math.min(parseFloat(css) + PAD, height / 2) };
    }
    for (const k of ['top', 'left', 'width', 'height']) hole.style[k] = `${box[k]}px`;
    hole.style.borderRadius = `${box.radius}px`;
    hole.classList.toggle('none', !target);
    const need = card.offsetHeight;
    const below = box.top + box.height + GAP;
    const above = box.top - GAP - need;
    card.style.top = `${!target ? (h - need) / 2 : below + need <= h - 12 ? below : above >= 12 ? above : h - 12 - need}px`;
  }
  function go(i) {
    if (i >= stops.length) { close(true); return; }
    at = i;
    const s = stops[i];
    s.show?.();
    const inner = `<header><button type="button" class="tour-x" data-tour="close" aria-label="Führung beenden">${ICON.plus}</button>
        <div class="tour-dots" role="img" aria-label="${i + 1} von ${stops.length}">${stops.map((_, n) => `<i class="${n === i ? 'on' : ''}"></i>`).join('')}</div>
        ${s.example ? '<em>Beispiel</em>' : '<span></span>'}</header>
      <div class="tour-text"><h2>${esc(s.title)}</h2><p>${esc(s.text)}</p></div>
      <button type="button" class="btn primary block" data-tour="next">${esc(s.button || 'Weiter')}</button>`;
    card.innerHTML = inner;
    place();
    if (!still()) card.querySelector('.tour-text').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
    card.querySelector('[data-tour=next]').focus({ preventScroll: true });
  }
  function close(finished = false) {
    if (!el.isConnected || el.classList.contains('out')) return;
    window.removeEventListener('resize', place);
    document.removeEventListener('keydown', key);
    app.inert = false;
    el.classList.add('out');
    setTimeout(() => el.remove(), still() ? 0 : 250);
    done(finished);
  }
  function key(e) { if (e.key === 'Escape') close(); }
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-tour]')?.dataset.tour;
    if (a === 'close') close();
    else if (a === 'next' || e.target === hole) go(at + 1);
    else if (e.target === el && at < stops.length - 1) go(at + 1); // am Ende zählen nur Knopf und helle Stelle
  });
  window.addEventListener('resize', place);
  document.addEventListener('keydown', key);
  go(0);
  el.classList.add('first');
  requestAnimationFrame(() => requestAnimationFrame(() => { el.classList.remove('first'); el.classList.add('on'); }));
  return { close };
}

// Beispieldaten für die Führung: ein neues Konto hätte sonst nur leere Seiten.
// Sie stehen nur im Arbeitsspeicher und werden nie gespeichert.
export function exampleData(me, sports, now = new Date()) {
  const mate = { id: 'beispiel', display_name: me.display_name === 'Alex' ? 'Kim' : 'Alex', weekly_goal: 4, created_at: me.created_at };
  const sessions = [];
  const add = (who, back, hour, mins, sport, details = {}) => {
    const start = new Date(now);
    start.setDate(start.getDate() - back);
    start.setHours(hour, 10 + (back * 7) % 45, 0, 0);
    sessions.push({ id: `beispiel-${who.id}-${back}`, user_id: who.id, started_at: start.toISOString(), ended_at: new Date(+start + mins * 6e4).toISOString(), sport, details, note: null, photo_path: null });
  };
  const goal = Math.min(7, me.weekly_goal || 3);
  for (let back = 1; back <= 62; back++) {
    const day = new Date(now);
    day.setDate(day.getDate() - back);
    const wd = (day.getDay() + 6) % 7;
    if ((wd * goal) % 7 < goal) add(me, back, 17, 45 + (back * 13) % 40, sports[back % sports.length]); // genau „goal“ Tage pro Woche
    if (wd % 2 === 0 || back === 1) add(mate, back, 18, back === 1 ? 52 : 40 + (back * 11) % 35, back === 1 || back % 3 ? 'run' : 'gym', back === 1 || back % 3 ? { distance_km: back === 1 ? 8.4 : 5 + (back % 4) } : {});
  }
  sessions.sort((a, b) => b.started_at.localeCompare(a.started_at));
  const post = `beispiel-${mate.id}-1`;
  return {
    post,
    data: {
      profiles: [me, mate], sessions,
      reactions: [{ session_id: post, user_id: me.id, emoji: '🔥' }],
      comments: [{ id: 'beispiel', session_id: post, user_id: me.id, body: 'Stark! Morgen zusammen?', created_at: now.toISOString() }],
    },
  };
}
