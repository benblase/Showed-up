// Datenzugriff auf Supabase. Die App spricht nur über dieses Objekt mit der Datenbank.
// Login mit E-Mail und Passwort. Nur vorab freigegebene E-Mails haben Zugriff (Tabelle private.members).
const BUCKET = 'checkins';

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
  const COLS = 'id, user_id, started_at, ended_at, note, photo_path, sport, details';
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
      let { error } = await sb.auth.signInWithPassword({ email, password });
      if (error && error.status >= 400 && error.status < 500 && error.status !== 429) {
        // Erster Login dieser E-Mail: Passwort festlegen, dann anmelden
        const res = await sb.functions.invoke('first-login', { body: { email, password } });
        if (res.error) throw res.error;
        if (!res.data?.claimed) throw new Error('E-Mail oder Passwort stimmt nicht.');
        ({ error } = await sb.auth.signInWithPassword({ email, password }));
      }
      if (error) throw error;
      const id = await myProfile();
      if (!id) { await remote.logout(); throw new Error('Diese E-Mail ist nicht freigeschaltet.'); }
      return id;
    },
    async logout() {
      localStorage.removeItem(ME);
      await sb.auth.signOut({ scope: 'local' });
    },
    async getProfiles() {
      return check(await sb.from('profiles').select('id, display_name, weekly_goal, categories, created_at').order('created_at').order('id'));
    },
    async updateProfile(id, patch) {
      check(await sb.from('profiles').update(patch).eq('id', id));
    },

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
        all.push(...page);
        if (page.length < 1000) return all;
      }
    },
    // Wer trainiert gerade?
    async listActive() {
      return check(await sb.from('sessions').select('id').is('ended_at', null));
    },
    async startSession(userId, sport) {
      return check(await sb.from('sessions').insert({ user_id: userId, sport }).select(COLS).single());
    },
    async updateSession(session, { startedAt, endedAt, sport, details, note, photo }) {
      const photo_path = await uploadPhoto(session.user_id, photo);
      const patch = { started_at: startedAt, ended_at: endedAt, sport, details, note: note || null };
      if (photo_path) patch.photo_path = photo_path;
      const row = check(await sb.from('sessions').update(patch).eq('id', session.id).select(COLS).single());
      if (photo_path && session.photo_path) await sb.storage.from(BUCKET).remove([session.photo_path]).catch(() => {}); // ersetztes Foto
      return row;
    },
    async addSession(userId, { startedAt, endedAt, sport, details, note, photo }) {
      const photo_path = await uploadPhoto(userId, photo);
      return check(await sb.from('sessions').insert({
        user_id: userId, started_at: startedAt, ended_at: endedAt, sport, details, note: note || null, photo_path,
      }).select(COLS).single());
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
    async photoUrls(paths) {
      if (!paths.length) return {};
      const data = check(await sb.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 24));
      const out = {};
      for (const row of data) if (row.signedUrl) out[row.path] = row.signedUrl;
      return out;
    },
  };
  for (const [name, fn] of Object.entries(remote)) local[name] = async (...args) => { await connected(); return fn(...args); };
  return local;
}
