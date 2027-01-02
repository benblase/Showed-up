// Push-Benachrichtigungen: Schalter im Profil, einmalige Frage, Anmeldung dieses Geräts.
// Auf dem iPhone gibt es sie nur in der App auf dem Home-Bildschirm (ab iOS 16.4), nicht im Safari-Tab.
const KINDS = [['training', 'Check-ins der Crew'], ['finished', 'Beendete Trainings'], ['comments', 'Kommentare'], ['reactions', 'Reaktionen'], ['friends', 'Freundesanfragen']];
const ASKED = 'showedup-push-gefragt';
const MINE = 'showedup-push'; // Profil, für das dieses Gerät eingeschaltet ist
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* egal */ } };
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function createPush({ api, rerender }) {
  const demo = Boolean(api?.demo);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const able = demo || ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
  const permission = () => (demo ? 'default' : Notification.permission);
  let key = null;
  let prefs = null;
  let on = false;
  let user = null;

  async function register(sub) {
    const { endpoint, keys } = sub.toJSON();
    await api.pushRegister(endpoint, keys.p256dh, keys.auth);
  }
  const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  async function subscribe() {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    await register(sub);
  }

  // Nach jedem Laden: Einstellungen holen und dieses Gerät frisch halten (Adressen können sich ändern)
  async function load(id) {
    if (!able || (user === id && prefs)) return;
    const [k, p] = await Promise.all([api.pushKey(), api.pushPrefs()]);
    key = k;
    prefs = p;
    user = id;
    on = false;
    if (demo) on = get(MINE) === id;
    else if (key && permission() === 'granted' && get(MINE) === id) {
      const sub = await current();
      if (sub) await register(sub); else await subscribe();
      on = true;
    }
    rerender();
  }
  // Direkt aus dem Antippen heraus aufrufen: nur dann zeigt das iPhone seine Abfrage
  async function turnOn() {
    if (!key && !demo) throw new Error('Das klappt gerade nicht. Bitte später erneut versuchen.');
    if (!demo) {
      if (await Notification.requestPermission() !== 'granted') { rerender(); return false; }
      await subscribe();
    }
    put(MINE, user);
    on = true;
    rerender();
    return true;
  }
  async function turnOff() {
    if (!demo) {
      const sub = await current();
      if (sub) { await api.pushForget(sub.endpoint); await sub.unsubscribe(); }
    }
    put(MINE, null);
    on = false;
    rerender();
  }
  // Abgemeldet: dieses Gerät bekommt nichts mehr, auch wenn der Server gerade nicht erreichbar ist
  async function signedOut() {
    put(MINE, null);
    user = null; prefs = null; on = false;
    if (!demo && able) await (await current())?.unsubscribe();
  }
  async function toggle(kind) {
    if (kind === 'all') return on ? turnOff() : turnOn();
    const next = { ...prefs, [kind]: !prefs[kind] };
    await api.savePushPrefs(user, next);
    prefs = next;
    return rerender();
  }

  const row = (kind, label, active) => `<div class="row"><span>${label}</span><button type="button" class="switch" role="switch" aria-checked="${active}" aria-label="${label}" data-action="push" data-kind="${kind}"></button></div>`;
  const card = (html) => `<section class="card list push-card">${html}</section>`;
  function html() {
    if (!able) return iphone && !installed ? card('<div class="row"><span>Benachrichtigungen<small>Gehen nur in der App auf dem Home-Bildschirm</small></span></div>') : '';
    if (!prefs || (!key && !demo)) return '';
    if (permission() === 'denied') return card('<div class="row"><span>Benachrichtigungen<small>In den Einstellungen deines Geräts für Showed Up erlauben</small></span></div>');
    return card(row('all', 'Benachrichtigungen', on) + (on ? KINDS.map(([k, label]) => row(k, label, prefs[k])).join('') : ''));
  }
  // Einmal fragen, sobald es etwas zu melden gibt. Die Abfrage des iPhones kommt erst nach „Einschalten“, denn sie erscheint nur ein einziges Mal.
  const shouldAsk = () => able && !on && Boolean(prefs && (key || demo)) && permission() === 'default' && !get(ASKED)
    && (demo ? new URLSearchParams(location.search).get('demo') === 'push' : installed);
  const asked = () => put(ASKED, '1');
  return { load, html, toggle, turnOn, turnOff, signedOut, shouldAsk, asked };
}
