// Datenzugriff auf Supabase. Die App spricht nur über dieses Objekt mit der Datenbank.
// Login mit E-Mail und Passwort. Jede Person sieht nur sich und bestätigte Freunde, das regelt die Datenbank.
const BUCKET = 'checkins';
const SIGNUP_ERRORS = {
  closed: 'Neue Konten sind gerade nicht möglich.',
  busy: 'Gerade melden sich zu viele an. Bitte später erneut versuchen.',
  taken: 'Zu dieser E-Mail gibt es schon ein Konto.',
  name_taken: 'Den Namen gibt es schon. Nimm zum Beispiel einen Buchstaben dazu.',
  name: 'Der Name geht so nicht. Nimm Buchstaben und Zahlen, höchstens 30 Zeichen.',
  email: 'Die E-Mail stimmt nicht.',
  password: 'Das Passwort geht nicht. Nimm ein anderes mit mindestens 8 Zeichen.',
};

export function createSupabaseApi(cfg) {
  // Die Supabase-Bibliothek lädt erst beim ersten Zugriff, damit die App vorher schon steht
  let sb;
  let connecting = null;
  let signedOut = null;
  const loadLibrary = () => new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = `vendor/supabase.js${new URL(import.meta.url).search}`;
    el.onload = res;
    el.onerror = () => { el.remove(); rej(new Error('Load failed')); };
    document.head.append(el);
  });
  async function connect() {
    if (!window.supabase) await loadLibrary();
    sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    sb.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT') return;
      localStorage.removeItem(ME);
      setTimeout(() => signedOut?.(), 0);
    });
  }
  const connected = () => (connecting ||= connect().catch((e) => { connecting = null; throw e; }));

  const check = ({ data, error }) => {
    if (error) throw error;
    return data;
  };

  async function uploadPhoto(userId, blob) {
    if (!blob) return null;
    const path = `${userId}/${crypto.randomUUID()}.jpg`;
    check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false }));
    return path;
  }

  // Foto einer Session aus dem Speicher löschen. Der Pfad kann auf dem Gerät veraltet sein, darum den aktuellen mitnehmen.
  async function removePhotoOf(session) {
    const now = check(await sb.from('sessions').select('photo_path').eq('id', session.id).single()).photo_path;
    const paths = [...new Set([session.photo_path, now].filter(Boolean))];
    if (paths.length) check(await sb.storage.from(BUCKET).remove(paths));
  }

  async function avatarFiles(id) {
    const files = check(await sb.storage.from(BUCKET).list(id, { search: 'avatar-', sortBy: { column: 'name', order: 'desc' } }));
    return files.map((f) => `${id}/${f.name}`);
  }

  // Profil-ID der angemeldeten Person; auf dem Gerät gemerkt, damit die App auch im Funkloch startet
  const ME = 'showedup-me';
  async function myProfile() {
    const id = check(await sb.rpc('my_profile_id'));
    if (id) localStorage.setItem(ME, id);
    return id;
  }

  // Alle Zeilen einer Tabelle; Supabase liefert höchstens 1000 pro Abfrage
  async function allRows(table, cols, ...order) {
    const all = [];
    for (;;) {
      let q = sb.from(table).select(cols);
      for (const o of order) q = q.order(o);
      const page = check(await q.range(all.length, all.length + 999));
      all.push(...page);
      if (page.length < 1000) return all;
    }
  }

  const COMMENT_COLS = 'id, session_id, user_id, body, created_at';
  const COLS = 'id, user_id, started_at, ended_at, note, photo_path, sport, details, private_notes(note)';
  // Texte aus dem Chat 2026 liegen getrennt, weil Freunde sie nicht sehen. Für die App ist es dieselbe Notiz.
  const withNote = ({ private_notes: own, ...row }) => (own ? { ...row, note: own.note, private_note: true } : row);
  const mapped = (res) => (res.data ? { ...res, data: withNote(res.data) } : res);
  const local = {
    // Ohne Netz und ohne Warten: war dieses Gerät zuletzt angemeldet?
    // Ist die Anmeldung wirklich ungültig, meldet onSignedOut das kurz danach.
    rememberedUser() {
      const key = `sb-${new URL(cfg.url).hostname.split('.')[0]}-auth-token`;
      return localStorage.getItem(key) ? localStorage.getItem(ME) : null;
    },
    onSignedOut(fn) { signedOut = fn; },
  };
  const remote = {
    async currentUser() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      return localStorage.getItem(ME) || myProfile();
    },
    async login(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error?.code === 'invalid_credentials') throw new Error('E-Mail oder Passwort stimmt nicht.');
      if (error) throw error;
      const id = await myProfile();
      if (!id && await this.closedUntil()) return null; // Konto abgeschaltet, die App bietet das Zurückholen an
      if (!id) { await this.logout(); throw new Error('Zu dieser E-Mail gibt es kein Profil.'); }
      return id;
    },
    async signup(email, password, name) {
      const { status } = check(await sb.functions.invoke('signup', { body: { email, password, name } }));
      if (status !== 'ok') throw Object.assign(new Error(SIGNUP_ERRORS[status] || 'Das hat nicht geklappt. Bitte später erneut versuchen.'), { status });
      return this.login(email, password);
    },
    async logout() {
      localStorage.removeItem(ME);
      await sb.auth.signOut({ scope: 'local' });
    },
    // Eigenes Konto: abschalten (endgültig gelöscht wird es 30 Tage später) und bis dahin zurückholen
    // closedUntil: Tag der endgültigen Löschung, null bei einem normalen Konto
    async closedUntil() {
      const { data } = await sb.auth.getSession();
      return data.session ? check(await sb.rpc('closed_until')) : null;
    },
    async closeAccount() {
      const until = check(await sb.rpc('close_account'));
      localStorage.removeItem(ME);
      return until;
    },
    async restoreAccount() {
      check(await sb.rpc('restore_account'));
      return myProfile();
    },
    async getProfiles() {
      return check(await sb.from('profiles').select('id, display_name, weekly_goal, year_goals, categories, favorites, onboarded_at, created_at').order('created_at').order('id'));
    },
    // Alle in der App: { id, display_name, relation: friend | sent | received | none, since }
    async listPeople() { return check(await sb.rpc('people')); },
    // Fertige Zahlen von Freunden aus der Zeit, deren Trainings man nicht sieht: { Profil-ID: { until, days, months, … } }
    async histories() { return check(await sb.rpc('histories')); },
    // Mit wem die eigenen Freunde befreundet sind: { Profil-ID: [Profil-IDs] }
    async crews() { return check(await sb.rpc('crews')); },
    async askFriend(id) { return check(await sb.rpc('ask_friend', { p_id: id })); },
    async answerFriend(id, accept) { return check(await sb.rpc('answer_friend', { p_id: id, p_accept: accept })); },
    async removeFriend(id) { check(await sb.rpc('remove_friend', { p_id: id })); },
    async updateProfile(id, patch) {
      check(await sb.from('profiles').update(patch).eq('id', id));
    },

    // Alter: nur für die Person selbst lesbar. age_at = Tag der Angabe, damit es mitwächst
    async getAge() {
      const row = check(await sb.from('personal').select('age, age_at').maybeSingle());
      if (!row?.age) return null;
      const [now, then] = [new Date(), new Date(row.age_at)];
      const years = now.getFullYear() - then.getFullYear() - (now < new Date(then).setFullYear(now.getFullYear()) ? 1 : 0);
      return row.age + Math.max(0, years);
    },
    async saveAge(id, age) {
      check(await sb.from('personal').upsert({ profile_id: id, age, age_at: new Date().toISOString().slice(0, 10) }));
    },
    // Sportarten, die viele machen, beliebteste zuerst
    async popularSports() { return check(await sb.rpc('popular_sports')); },
    // Ids für „Bau deine Crew auf“, höchstens fünf
    async suggestedPeople() { return check(await sb.rpc('suggested_people')); },

    // Profilbilder: Dateien avatar-<Zeit>.jpg im eigenen Fotoordner, die neueste gilt
    async avatars(ids) {
      const out = {};
      await Promise.all(ids.map(async (id) => {
        const [newest] = await avatarFiles(id);
        if (newest) out[id] = newest;
      }));
      return out;
    },
    async setAvatar(id, blob) {
      const old = await avatarFiles(id);
      const path = blob && `${id}/avatar-${Date.now()}.jpg`;
      if (path) check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }));
      if (old.length) {
        const res = await sb.storage.from(BUCKET).remove(old);
        if (!path) check(res); // beim Ersetzen stören alte Dateien nicht
      }
      return path;
    },

    async listSessions(sinceISO) {
      // Supabase liefert höchstens 1000 Zeilen pro Abfrage, daher seitenweise laden
      const all = [];
      for (;;) {
        const page = check(await sb.from('sessions')
          .select(COLS)
          .or(`started_at.gte."${sinceISO}",ended_at.is.null`)
          .order('started_at', { ascending: false }).order('id')
          .range(all.length, all.length + 999));
        all.push(...page.map(withNote));
        if (page.length < 1000) return all;
      }
    },
    // Wer trainiert gerade?
    async listActive() {
      return check(await sb.from('sessions').select('id').is('ended_at', null));
    },
    async startSession(userId, sport) {
      return check(await sb.from('sessions').insert({ user_id: userId, sport }).select(COLS).single().then(mapped));
    },
    async updateSession(session, { startedAt, endedAt, sport, details, note, photo, removePhoto }) {
      const photo_path = await uploadPhoto(session.user_id, photo);
      const patch = { started_at: startedAt, ended_at: endedAt, sport, details, note: session.private_note ? null : note || null };
      if (session.private_note) check(await sb.from('private_notes').update({ note: note || null }).eq('session_id', session.id));
      if (photo_path) patch.photo_path = photo_path;
      else if (removePhoto) { // erst die Datei, dann der Eintrag: schlägt das Löschen fehl, kommt eine Meldung und nichts bleibt unbemerkt liegen
        await removePhotoOf(session);
        patch.photo_path = null;
      }
      const row = check(await sb.from('sessions').update(patch).eq('id', session.id).select(COLS).single().then(mapped));
      if (photo_path && session.photo_path) await sb.storage.from(BUCKET).remove([session.photo_path]).catch(() => {}); // ersetztes Foto
      return row;
    },
    async addSession(userId, { startedAt, endedAt, sport, details, note, photo }) {
      const photo_path = await uploadPhoto(userId, photo);
      return check(await sb.from('sessions').insert({
        user_id: userId, started_at: startedAt, ended_at: endedAt, sport, details, note: note || null, photo_path,
      }).select(COLS).single().then(mapped));
    },
    async deleteSession(session) {
      if (session.photo_path) await sb.storage.from(BUCKET).remove([session.photo_path]);
      check(await sb.from('sessions').delete().eq('id', session.id));
    },
    // Reaktionen und Kommentare zu allen Sessions, älteste zuerst
    async listSocial() {
      const [reactions, comments] = await Promise.all([
        allRows('reactions', 'session_id, user_id, emoji', 'created_at', 'session_id', 'user_id', 'emoji'),
        allRows('comments', COMMENT_COLS, 'created_at', 'id'),
      ]);
      return { reactions, comments };
    },
    async setReaction(row, on) {
      if (on) check(await sb.from('reactions').upsert(row, { onConflict: 'session_id,user_id,emoji', ignoreDuplicates: true }));
      else check(await sb.from('reactions').delete().match(row));
    },
    async addComment(row) {
      return check(await sb.from('comments').insert(row).select(COMMENT_COLS).single());
    },
    async deleteComment(id) {
      check(await sb.from('comments').delete().eq('id', id));
    },
    // Push-Benachrichtigungen: Schlüssel des Absenders, dieses Gerät an- und abmelden, eigene Auswahl
    async pushKey() { return check(await sb.rpc('push_key')); },
    async pushRegister(endpoint, p256dh, auth) { check(await sb.rpc('push_register', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth })); },
    async pushForget(endpoint) { check(await sb.rpc('push_forget', { p_endpoint: endpoint })); },
    async pushPrefs() {
      const row = check(await sb.from('push_prefs').select('training, finished, comments, reactions, friends').maybeSingle());
      return row || { training: true, finished: true, comments: true, reactions: true, friends: true };
    },
    async savePushPrefs(id, prefs) { check(await sb.from('push_prefs').upsert({ user_id: id, ...prefs })); },
    async photoUrls(paths) {
      if (!paths.length) return {};
      const data = check(await sb.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 24));
      const out = {};
      for (const row of data) if (row.signedUrl) out[row.path] = row.signedUrl;
      return out;
    },
  };
  for (const [name, fn] of Object.entries(remote)) local[name] = async (...args) => { await connected(); return fn.apply(remote, args); };
  return local;
}
