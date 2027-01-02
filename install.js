// Erklärung am Anfang der Registrierung: So kommt die App als Web-App auf den Home-Bildschirm.
// Steht vor dem Konto, weil Safari und das Icon auf dem iPhone getrennt speichern: Wer sich erst im Browser anmeldet, muss es im Icon noch einmal tun.
// Vom Icon geöffnet oder am Computer erscheint sie nicht.
import { ICON } from './icons.js?v=63';

const OTHER = /CriOS|FxiOS|EdgiOS|OPT\/|OPiOS|GSA\/|DuckDuckGo|YaBrowser/; // andere Browser auf dem iPhone
const IN_APP = /FBAN|FBAV|Instagram|WhatsApp|Snapchat|musical_ly|BytedanceWebview|LinkedInApp|Telegram/; // Browser mitten in einer anderen App

// Wo steckt der Weg zum Icon? Ab iOS 26 stimmt nur noch die Safari-Version im User-Agent, die des Systems ist eingefroren
export function installKind({ userAgent: ua, maxTouchPoints = 0 }, standalone) {
  if (standalone) return null;
  const pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (pad || /iPhone|iPod/.test(ua)) {
    const version = Number(ua.match(/Version\/(\d+)/)?.[1]);
    if (!version || !/Safari\//.test(ua) || OTHER.test(ua) || IN_APP.test(ua)) return 'to-safari';
    return pad ? 'ipad' : version >= 27 ? 'ios27' : version === 26 ? 'ios26' : 'ios';
  }
  if (/Android/.test(ua)) return /; wv\)/.test(ua) || IN_APP.test(ua) ? 'to-chrome' : 'android';
  return null;
}

// Android meldet sich, sobald die App installierbar ist. Kommt oft vor dem ersten Zeichnen, deshalb gleich beim Laden
let offer = null;
let changed = () => {};
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; changed(); });

// Nachgezeichnete Leiste des Browsers, der richtige Knopf ist hervorgehoben
const hit = (icon) => `<i class="hit">${icon}</i>`;
const BARS = {
  ios27: (host) => `<span class="pill">${hit(ICON.menu)}<em>${host}</em><i>${ICON.refresh}</i></span>`,
  ios26: (host) => `<i class="round">${ICON.prev}</i><span class="pill"><em>${host}</em></span><i class="round">${hit(ICON.more)}</i>`,
  ios: () => `<i>${ICON.prev}</i><i>${ICON.next}</i>${hit(ICON.share)}<i>${ICON.feed}</i><i>${ICON.more}</i>`,
  ipad: (host) => `<span class="pill"><em>${host}</em></span>${hit(ICON.share)}`,
  android: (host) => `<span class="pill"><em>${host}</em></span>${hit(ICON.kebab)}`,
};
const HOME = ['Wähle <b>Zum Home-Bildschirm</b>. Fehlt es, tippe erst auf <b>Mehr anzeigen</b>.', ICON.addbox];
const ADD = ['Tippe auf <b>Hinzufügen</b>.', ICON.check];
const OPEN = ['Öffne Showed Up über das neue Icon und tippe auf <b>Konto erstellen</b>.', '<img src="icons/apple-touch-icon.png" alt="">'];
const STEPS = {
  ios27: [['Tippe links in der Adressleiste auf das Menü und dann auf <b>Teilen</b>.', ICON.share], HOME, ADD, OPEN],
  ios26: [['Tippe rechts neben der Adresse auf die drei Punkte und dann auf <b>Teilen</b>.', ICON.share], HOME, ADD, OPEN],
  ios: [['Tippe unten in der Mitte auf <b>Teilen</b>.', ICON.share], ['Wähle weiter unten <b>Zum Home-Bildschirm</b>.', ICON.addbox], ADD, OPEN],
  ipad: [['Tippe neben der Adresse auf <b>Teilen</b>.', ICON.share], HOME, ADD, OPEN],
  android: [['Öffne das Menü deines Browsers.', ICON.kebab], ['Wähle <b>Zum Startbildschirm hinzufügen</b> oder <b>App installieren</b>.', ICON.addbox], ['Öffne Showed Up über das neue Icon.', OPEN[1]]],
};

export function createInstall({ esc, toast, rerender }) {
  let skipped = false;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const kind = () => (skipped ? null : installKind(navigator, standalone()));
  changed = () => { if (kind() === 'android') rerender(); };
  const list = (steps) => `<ol class="card inst-steps">${steps.map(([text, icon]) => `<li><span>${text}</span><i>${icon}</i></li>`).join('')}</ol>`;
  const copy = '<button type="button" class="btn primary block big" data-action="onb-copy">Link kopieren</button>';
  const view = (k) => {
    if (k === 'to-safari' || k === 'to-chrome') {
      const name = k === 'to-safari' ? 'Safari' : 'Chrome';
      return { title: `Öffne Showed Up in ${name}`, lead: `Nur von dort kommt die App auf deinen ${k === 'to-safari' ? 'Home-Bildschirm' : 'Startbildschirm'}.`, button: copy,
        main: list([['Tippe unten auf <b>Link kopieren</b>.', ICON.share], [`Öffne ${name}, füg den Link in die Adresszeile ein und öffne ihn.`, ICON.search], ['Tippe dort auf <b>Konto erstellen</b>.', ICON.plus]]) };
    }
    const title = `Hol dir die App auf den ${k === 'android' ? 'Startbildschirm' : 'Home-Bildschirm'}`;
    const lead = 'Dann öffnest du sie mit einem Tipp, wie jede andere App.';
    if (k === 'android' && offer) return { title, lead, main: `<div class="inst-app">${OPEN[1]}<b>Showed Up</b></div>`, button: '<button type="button" class="btn primary block big" data-action="onb-install">App installieren</button>' };
    return { title, lead, main: `<div class="inst-bar ${k}" aria-hidden="true">${BARS[k](esc(location.host))}</div>${list(STEPS[k])}`, button: '' };
  };
  return {
    needed: () => Boolean(kind()),
    html() {
      const v = view(kind());
      return `<div class="onb"><header><button type="button" class="round-btn" data-action="auth-mode" aria-label="Zurück">${ICON.prev}</button><span></span><span></span></header>
        <main><h1>${v.title}</h1><p class="onb-lead">${v.lead}</p>${v.main}</main>
        <footer>${v.button}<button type="button" class="btn ${v.button ? 'link-btn' : 'outline'} block big" data-action="onb-skip">Ohne Icon weitermachen</button></footer></div>`;
    },
    // true, wenn der Knopf hierher gehört
    act(a) {
      if (a === 'onb-skip') { skipped = true; rerender(); return true; }
      if (a === 'onb-copy') {
        const url = location.origin + location.pathname + location.search;
        Promise.resolve(navigator.clipboard?.writeText(url) ?? Promise.reject()).then(() => toast('Link kopiert.'), () => toast(`Kopieren geht hier nicht. Der Link: ${url}`, true));
        return true;
      }
      if (a === 'onb-install') {
        const e = offer;
        offer = null; // lässt sich nur einmal zeigen
        // Das Icon nutzt auf Android denselben Speicher wie der Browser, die Registrierung kann also hier weitergehen
        e?.prompt().then(() => e.userChoice).then(({ outcome }) => {
          if (outcome === 'accepted') { skipped = true; toast('Showed Up liegt jetzt auf deinem Startbildschirm.'); }
          rerender();
        }).catch(() => rerender());
        return true;
      }
      return false;
    },
  };
}
