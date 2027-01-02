// Demo-Modus (?demo): gleiche Schnittstelle wie api.js, Daten nur lokal im Browser.
// Zum Ausprobieren ohne Supabase. Fotos bleiben nur bis zum Neuladen erhalten.
import { SPORT_PATHS } from './icons.js?v=65';

const NEW = new URLSearchParams(location.search).get('demo') === 'neu'; // ?demo=neu: Registrierung, Onboarding und Führung
const KEY = `showedup-demo-v8${NEW ? '-neu' : ''}`;
const ME = 'demo-ben';
const PARTNER = 'demo-lena';

function seed() {
  const profiles = [
    { id: ME, display_name: 'Ben', weekly_goal: 4, created_at: '2026-01-01T00:00:00Z' },
    { id: PARTNER, display_name: 'Lena', weekly_goal: 3, created_at: '2026-01-02T00:00:00Z' },
  ];
  const sessions = [];
  const now = new Date();
  let rnd = 7;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  for (let d = 1; d < 364; d++) {
    for (const [uid, p] of [[ME, 0.88], [PARTNER, 0.84]]) {
      if (rand() > p) continue;
      const start = new Date(now);
      start.setDate(now.getDate() - d);
      start.setHours(uid === ME ? 7 + Math.floor(rand() * 2) : 18, Math.floor(rand() * 59), 0, 0);
      const mins = 45 + Math.floor(rand() * 50);
      const end = new Date(start.getTime() + mins * 60000);
      const pool = uid === ME ? ['gym', 'gym', 'gym', 'run', 'padel', 'mobility'] : ['pilates', 'gym', 'yoga', 'run', 'hiit'];
      const sport = pool[Math.floor(rand() * pool.length)];
      const details = {};
      if (sport === 'gym') details.workout = [['Push'], ['Pull'], ['Beine'], ['Oberkörper', 'Core']][Math.floor(rand() * 4)];
      if (sport === 'run') details.distance_km = Math.round((mins / 6.2) * 10) / 10;
      if (sport === 'padel') details.variant = rand() > 0.5 ? 'Match' : 'Training';
      sessions.push({
        id: crypto.randomUUID(), user_id: uid, started_at: start.toISOString(), ended_at: end.toISOString(),
        sport, details, note: rand() > 0.8 ? (uid === ME ? 'Bank 4×6, neue Bestleistung' : 'Reformer-Kurs') : null, photo_path: `demo:${sport}`,
      });
      if (rand() > 0.88) { // Doppel-Session am Abend
        const s2 = new Date(start); s2.setHours(19, 30, 0, 0);
        const e2 = new Date(s2.getTime() + 40 * 60000);
        sessions.push({ id: crypto.randomUUID(), user_id: uid, started_at: s2.toISOString(), ended_at: e2.toISOString(), sport: uid === ME ? 'mobility' : 'yoga', details: {}, note: null, photo_path: `demo:${uid === ME ? 'mobility' : 'yoga'}` });
      }
    }
  }
  if (NEW) { // neues Konto: nichts Eigenes, noch keine Crew
    profiles[0].onboarded_at = null;
    const people = [['demo-ben-2', 'Ben'], [PARTNER, 'Lena'], ['demo-ozan', 'Ozan'], ['demo-henna', 'Henna'], ['demo-bani', 'Bani'], ['demo-arista', 'Arista']];
    return { profiles: [profiles[0]], sessions: [], people: people.map(([id, display_name]) => ({ id, display_name, relation: 'none' })), reactions: [], comments: [] };
  }
  const pStart = new Date(now.getTime() - 38 * 60000);
  sessions.push({ id: crypto.randomUUID(), user_id: PARTNER, started_at: pStart.toISOString(), ended_at: null, sport: 'gym', details: {}, note: null, photo_path: null });
  return { profiles, sessions };
}

// Platzhalterbilder für die Beispiel-Sessions
const placeholders = {};
function placeholder(sport) {
  if (placeholders[sport]) return placeholders[sport];
  const c = document.createElement('canvas');
  c.width = c.height = 240;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 240, 240);
  grd.addColorStop(0, '#3A3A3C'); grd.addColorStop(1, '#1C1C1E');
  g.fillStyle = grd; g.fillRect(0, 0, 240, 240);
  g.translate(72, 72); g.scale(0.375, 0.375);
  g.fillStyle = '#FFFFFF'; g.fill(new Path2D(SPORT_PATHS[sport] || SPORT_PATHS.open));
  return (placeholders[sport] = c.toDataURL('image/jpeg', 0.82));
}

export function createDemoApi() {
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { db = seed(); }
  if (NEW && (!db.signed || db.profiles[0].onboarded_at)) db = seed(); // beim nächsten Öffnen wieder von vorn
  if (!db.reactions) { // ein paar Beispiele an den neuesten Sessions
    const at = (uid) => db.sessions.filter((s) => s.user_id === uid && s.ended_at).sort((a, b) => b.started_at.localeCompare(a.started_at))[0]?.id;
    const now = new Date().toISOString();
    db.reactions = [[ME, PARTNER, '🔥'], [ME, PARTNER, '💪'], [PARTNER, ME, '👏']].map(([of, by, emoji]) => ({ session_id: at(of), user_id: by, emoji }));
    db.comments = [{ id: crypto.randomUUID(), session_id: at(ME), user_id: PARTNER, body: 'Stark! Morgen zusammen?', created_at: now }];
  }
  const photos = {};
  const avatars = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* egal */ } };
  const wait = () => new Promise((r) => setTimeout(r, 120));
  const storePhoto = (blob) => {
    if (!blob) return null;
    const path = `${ME}/${crypto.randomUUID()}.jpg`;
    photos[path] = URL.createObjectURL(blob);
    return path;
  };
  db.people ||= [
    { id: PARTNER, display_name: 'Lena', relation: 'friend' }, { id: 'demo-ozan', display_name: 'Ozan', relation: 'received', since: '2027-01-01' },
    { id: 'demo-henna', display_name: 'Henna', relation: 'sent' }, { id: 'demo-bani', display_name: 'Bani', relation: 'none' }, { id: 'demo-arista', display_name: 'Arista', relation: 'none' },
  ];
  const relate = (id, relation) => {
    const p = db.people.find((x) => x.id === id);
    p.relation = relation;
    if (relation === 'friend' && !db.profiles.some((x) => x.id === id)) db.profiles.push({ id, display_name: p.display_name, weekly_goal: 3, created_at: new Date().toISOString() });
    save();
  };
  const friends = () => [ME, ...db.people.filter((p) => p.relation === 'friend').map((p) => p.id)];
  save();

  return {
    demo: true,
    async currentUser() { return (NEW && !db.signed) || db.closed ? null : ME; }, // Demo startet direkt als Ben
    async closedUntil() { return db.closed || null; },
    async closeAccount() { await wait(); db.closed = new Date(Date.now() + 30 * 864e5).toISOString(); save(); return db.closed; },
    async restoreAccount() { await wait(); delete db.closed; save(); return ME; },
    async getAge() { return db.age ?? null; },
    async saveAge(id, age) { await wait(); db.age = age; save(); },
    startWithSignup: NEW && !db.signed,
    async signup(email, password, name) {
      await wait();
      if (db.people.some((p) => p.display_name.toLowerCase() === name.toLowerCase())) throw Object.assign(new Error('Den Namen gibt es schon. Nimm zum Beispiel einen Buchstaben dazu.'), { status: 'name_taken' });
      db.profiles[0].display_name = name; db.signed = true; save();
      return ME;
    },
    async suggestedPeople() { return db.people.filter((p) => p.relation === 'none').map((p) => p.id).slice(0, 5); },
    async popularSports() { return ['gym', 'run', 'padel', 'yoga', 'bike', 'swim']; },
    async getProfiles() { await wait(); return structuredClone(db.profiles.filter((p) => friends().includes(p.id))); },
    async listPeople() { return structuredClone(db.people); },
    async histories() { return {}; },
    async crews() {
      const all = { [PARTNER]: [ME, 'demo-ozan', 'demo-henna', 'demo-bani', 'demo-arista'], 'demo-ozan': [ME, PARTNER] };
      return Object.fromEntries(Object.entries(all).filter(([id]) => friends().includes(id)));
    },
    async askFriend(id) { await wait(); relate(id, 'sent'); },
    async answerFriend(id, accept) { await wait(); relate(id, accept ? 'friend' : 'none'); },
    async removeFriend(id) { await wait(); relate(id, 'none'); },
    async updateProfile(id, patch) { Object.assign(db.profiles.find((p) => p.id === id), patch); save(); },
    async avatars() { return { ...avatars }; },
    async setAvatar(id, blob) { if (blob) avatars[id] = storePhoto(blob); else delete avatars[id]; return avatars[id]; },
    async listSessions(sinceISO) {
      await wait();
      return structuredClone(db.sessions
        .filter((s) => friends().includes(s.user_id) && (s.started_at >= sinceISO || !s.ended_at))
        .sort((a, b) => b.started_at.localeCompare(a.started_at)));
    },
    async listActive() { return db.sessions.filter((s) => !s.ended_at && friends().includes(s.user_id)).map(({ id }) => ({ id })); },
    async startSession(userId, sport) {
      if (db.sessions.some((s) => s.user_id === userId && !s.ended_at)) throw new Error('Es läuft bereits eine Session.');
      const s = { id: crypto.randomUUID(), user_id: userId, started_at: new Date().toISOString(), ended_at: null, sport, details: {}, note: null, photo_path: null };
      db.sessions.push(s); save(); return structuredClone(s);
    },
    async updateSession(session, { startedAt, endedAt, sport, details, note, photo, removePhoto }) {
      const s = db.sessions.find((x) => x.id === session.id);
      Object.assign(s, { started_at: startedAt, ended_at: endedAt, sport, details, note: note || null });
      const p = storePhoto(photo); if (p) s.photo_path = p; else if (removePhoto) s.photo_path = null;
      save(); return structuredClone(s);
    },
    async addSession(userId, { startedAt, endedAt, sport, details, note, photo }) {
      const s = { id: crypto.randomUUID(), user_id: userId, started_at: startedAt, ended_at: endedAt, sport, details, note: note || null, photo_path: storePhoto(photo) };
      db.sessions.push(s); save(); return structuredClone(s);
    },
    async deleteSession(session) { db.sessions = db.sessions.filter((s) => s.id !== session.id); save(); },
    async listSocial() { return structuredClone({ reactions: db.reactions, comments: db.comments }); },
    async setReaction(row, on) {
      await wait();
      db.reactions = db.reactions.filter((r) => !(r.session_id === row.session_id && r.user_id === row.user_id && r.emoji === row.emoji));
      if (on) db.reactions.push({ ...row });
      save();
    },
    async addComment(row) {
      await wait();
      const c = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
      db.comments.push(c); save(); return { ...c };
    },
    async deleteComment(id) { db.comments = db.comments.filter((c) => c.id !== id); save(); },
    async pushKey() { return null; },
    async pushPrefs() { return { training: true, finished: true, comments: true, reactions: true, friends: true, ...db.push }; },
    async savePushPrefs(id, prefs) { db.push = prefs; save(); },
    async photoUrls(paths) {
      const out = {};
      for (const p of paths) {
        if (photos[p]) out[p] = photos[p];
        else if (p.startsWith('demo:')) out[p] = placeholder(p.slice(5));
      }
      return out;
    },
  };
}
