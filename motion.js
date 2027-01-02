// Bewegung beim Antippen: Kästchen gleiten an ihren neuen Platz, Haken federn, Blätter fahren wieder hinunter.
// Alles hier ist nur Schmuck. Der neue Stand steht immer sofort in der Seite, und wer auf dem iPhone
// „Bewegung reduzieren“ eingestellt hat, sieht keine Animation.
const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const EASE = 'cubic-bezier(0.2, 0.8, 0.3, 1)';
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const visible = (r) => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight;

// iOS zeigt :active nur, wenn die Seite auf Berührungen hört
document.addEventListener('touchstart', () => {}, { passive: true });

// Kurz zusammendrücken und zurückfedern
export function pop(el, from = 0.86) {
  if (!el || reduced.matches) return;
  el.animate({ transform: [`scale(${from})`, 'none'] }, { duration: 380, easing: SPRING });
}

// Liste neu zeichnen (change) und die Einträge dabei bewegen: Gleiche (key) gleiten, neue kommen dazu, alte verschwinden.
// box braucht position: relative und isolation: isolate.
export function glide(box, items, key, change) {
  const old = new Map();
  if (!reduced.matches) for (const el of box.querySelectorAll(items)) {
    const r = el.getBoundingClientRect();
    const on = isOn(el);
    old.set(key(el), { el, r, on, bg: visible(r) && getComputedStyle(el).backgroundColor });
  }
  change();
  if (!old.size) return;
  // Erst messen, wenn der Aufrufer fertig ist (er kann noch die Scrollposition anpassen). Das ist noch vor dem nächsten Bild.
  queueMicrotask(() => {
    if (!box.isConnected) return;
    const now = [...box.querySelectorAll(items)].map((el) => ({ el, r: el.getBoundingClientRect(), was: old.get(key(el)) }));
    const base = box.getBoundingClientRect();
    let fresh = 0;
    for (const { el, r, was } of now) {
      old.delete(key(el));
      if (!was) {
        if (visible(r)) el.animate({ opacity: [0, 1], transform: ['scale(0.7)', 'none'] }, { duration: 320, delay: Math.min(fresh++ * 14, 140), easing: SPRING, fill: 'backwards' });
        continue;
      }
      if (!visible(r) && !visible(was.r)) continue;
      const [dx, dy] = [was.r.left - r.left, was.r.top - r.top];
      if (isOn(el) !== was.on) {
        el.animate({ transform: [`translate(${dx}px, ${dy}px) scale(0.9)`, 'none'] }, { duration: 380, easing: SPRING });
        if (was.bg) el.animate({ backgroundColor: [was.bg, getComputedStyle(el).backgroundColor] }, { duration: 200 });
        const mark = el.querySelector('em');
        mark?.animate({ transform: ['scale(0.2) rotate(-90deg)', 'none'] }, { duration: 420, easing: SPRING });
      } else if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        el.animate({ transform: [`translate(${dx}px, ${dy}px)`, 'none'] }, { duration: 320, easing: EASE });
      }
    }
    for (const { el, r } of old.values()) if (visible(r)) ghost(box, base, el, r);
  });
}
const isOn = (el) => el.classList.contains('on') || Boolean(el.querySelector('em.on'));
function ghost(box, base, el, r) {
  for (const name of Object.keys(el.dataset)) delete el.dataset[name];
  el.inert = true;
  Object.assign(el.style, { position: 'absolute', zIndex: -1, margin: 0, left: `${r.left - base.left}px`, top: `${r.top - base.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  box.append(el);
  el.animate({ opacity: [1, 0], transform: ['none', 'scale(0.7)'] }, { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
}

// Auswahl, die als Fläche (::before) zum neuen Platz gleitet. find liefert den gewählten Knopf.
export function slide(find, change) {
  const old = !reduced.matches && find();
  const from = old && old.getBoundingClientRect().left;
  const color = old && getComputedStyle(old.parentElement.querySelector('button:not(.on)') || old).color;
  change();
  const el = old && find();
  if (!el) return;
  const dx = from - el.getBoundingClientRect().left;
  if (Math.abs(dx) < 1) return;
  el.animate({ transform: [`translateX(${dx}px)`, 'none'] }, { duration: 340, easing: 'cubic-bezier(0.3, 1.25, 0.5, 1)', pseudoElement: '::before' });
  el.animate({ color: [color, getComputedStyle(el).color] }, { duration: 200 });
  pop(el.querySelector('svg'), 0.8);
}

// Blatt schließen: der Inhalt zieht in eine Hülle um und fährt dort hinaus, root ist sofort leer und wieder frei
export function leave(root) {
  const body = root.querySelector(':scope > .sheet-body');
  if (!body || reduced.matches) return;
  document.querySelector('.sheet-out')?.remove();
  const tops = [body, ...body.querySelectorAll('.comment-list, .wheel-col')].map((el) => [el, el.scrollTop]);
  const out = document.createElement('div');
  out.className = 'sheet-out';
  out.inert = true;
  out.append(...root.children);
  root.after(out);
  // Die App sucht Felder über ihre id und darf hier keine mehr finden. Diese drei bleiben, an ihnen hängt das Aussehen.
  for (const el of out.querySelectorAll('[id]:not(#form-rest, #sport-pick, #sport-picker)')) el.removeAttribute('id');
  for (const [el, top] of tops) el.scrollTop = top; // geht beim Umziehen verloren
  const done = { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)', fill: 'forwards' };
  for (const el of out.children) el.animate(el === body && !body.classList.contains('full') ? { transform: ['none', 'translateY(100%)'] } : { opacity: [1, 0] }, done);
  setTimeout(() => out.remove(), 240);
}
