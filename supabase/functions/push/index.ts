// Verschickt offene Push-Benachrichtigungen. Geweckt von der Datenbank (private.push_wake).
// Der Aufruf braucht keinen Ausweis: er kann nur anstoßen, was ohnehin gleich rausgeht, und die Antwort verrät nichts.
// sports.js entsteht vor dem Veröffentlichen aus der Sportliste der App: node sports.mjs (README).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { textFor } from './texts.js';
import { newKeys, send } from './webpush.js';

const APP = 'https://benblase.github.io/Showed-up/';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
async function rpc(name: string, args = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}
let keys: { public_key: string; private_key: string } | undefined;
async function loadKeys() {
  let [row] = await rpc('push_keys');
  if (!row) {
    const fresh = await newKeys();
    [row] = await rpc('push_keys', { p_public: fresh.public_key, p_private: fresh.private_key });
  }
  return row;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  try {
    keys ||= await loadKeys();
    const jobs = await rpc('push_take');
    await Promise.all(jobs.map(async (job: any) => {
      try {
        const t = textFor(job);
        if (!t) return;
        // Format „Declarative Web Push“: ab iOS 18.4 zeigt das iPhone es selbst an, sonst übernimmt sw.js
        const message = JSON.stringify({
          web_push: 8030,
          notification: { title: t.title, body: t.body, lang: 'de', tag: `${job.kind}-${job.id}`, navigate: `${APP}?open=${t.open}` },
        });
        const res = await send(job, message, { keys: keys!, subject: APP, ttl: t.keep });
        if (res.status === 404 || res.status === 410) await rpc('push_gone', { p_endpoint: job.endpoint });
        else if (!res.ok) console.error('push', new URL(job.endpoint).hostname, res.status, (await res.text()).slice(0, 200));
      } catch (e) { console.error('push', e); }
    }));
    return new Response(null, { status: 204 });
  } catch (e) {
    console.error(e);
    return new Response(null, { status: 500 });
  }
});
