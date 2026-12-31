// Datenzugriff auf Supabase. Die App spricht nur über dieses Objekt mit der Datenbank.
// Login mit E-Mail und Passwort. Nur vorab freigegebene E-Mails haben Zugriff (Tabelle private.members).
const BUCKET = 'checkins';

export function createSupabaseApi(cfg) {
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const check = ({ data, error }) => {
    if (error) throw error;
    return data;
  };

  async function uploadPhoto(userId, blob) {
    if (!blob) return null;
    const path = `${userId}/${crypto.randomUUID()}.jpg`;
    check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false }));
    return path;
  }

  // Profil-ID der angemeldeten Person; auf dem Gerät gemerkt, damit die App auch im Funkloch startet
  const ME = 'showedup-me';
  async function myProfile() {
    const id = check(await sb.rpc('my_profile_id'));
    if (id) localStorage.setItem(ME, id);
    return id;
  }

  return {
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
      if (!id) { await this.logout(); throw new Error('Diese E-Mail ist nicht freigeschaltet.'); }
      return id;
    },
    async logout() {
      localStorage.removeItem(ME);
      await sb.auth.signOut({ scope: 'local' });
    },
    async getProfiles() {
      return check(await sb.from('profiles').select('id, display_name, weekly_goal, created_at').order('created_at').order('id'));
    },
    async updateProfile(id, patch) {
      check(await sb.from('profiles').update(patch).eq('id', id));
    },

    async listSessions(sinceISO) {
      // Supabase liefert höchstens 1000 Zeilen pro Abfrage, daher seitenweise laden
      const all = [];
      for (;;) {
        const page = check(await sb.from('sessions')
          .select('id, user_id, started_at, ended_at, note, photo_path, sport, details')
          .or(`started_at.gte."${sinceISO}",ended_at.is.null`)
          .order('started_at', { ascending: false }).order('id')
          .range(all.length, all.length + 999));
        all.push(...page);
        if (page.length < 1000) return all;
      }
    },
    async startSession(userId) {
      return check(await sb.from('sessions').insert({ user_id: userId }).select().single());
    },
    async finishSession(session, { startedAt, endedAt, sport, details, note, photo }) {
      const photo_path = await uploadPhoto(session.user_id, photo);
      const patch = { started_at: startedAt, ended_at: endedAt, sport, details, note: note || null };
      if (photo_path) patch.photo_path = photo_path;
      check(await sb.from('sessions').update(patch).eq('id', session.id));
    },
    async addSession(userId, { startedAt, endedAt, sport, details, note, photo }) {
      const photo_path = await uploadPhoto(userId, photo);
      check(await sb.from('sessions').insert({
        user_id: userId, started_at: startedAt, ended_at: endedAt, sport, details, note: note || null, photo_path,
      }));
    },
    async deleteSession(session) {
      if (session.photo_path) await sb.storage.from(BUCKET).remove([session.photo_path]);
      check(await sb.from('sessions').delete().eq('id', session.id));
    },
    async photoUrls(paths) {
      if (!paths.length) return {};
      const data = check(await sb.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 6));
      const out = {};
      for (const row of data) if (row.signedUrl) out[row.path] = row.signedUrl;
      return out;
    },
  };
}
