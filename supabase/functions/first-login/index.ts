// Erster Login: legt das Passwort für eine vorab freigegebene E-Mail fest. Geht pro E-Mail genau einmal.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ claimed: false }, 405);
  try {
    const { email: rawEmail, password } = await req.json();
    if (typeof rawEmail !== 'string' || typeof password !== 'string') return reply({ claimed: false }, 400);
    const email = rawEmail.trim().toLowerCase();
    if (password.length < 8 || password.length > 72) return reply({ claimed: false });
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await admin.rpc('claim_lookup', { p_email: email });
    if (error) throw error;
    const member = data?.[0];
    if (!member || member.claimed) return reply({ claimed: false });
    let uid = member.existing_user as string | null;
    if (uid) {
      const r = await admin.auth.admin.updateUserById(uid, { password, email_confirm: true });
      if (r.error) throw r.error;
    } else {
      const r = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (r.error) throw r.error;
      uid = r.data.user.id;
    }
    const fin = await admin.rpc('claim_finish', { p_email: email, p_user: uid });
    if (fin.error) throw fin.error;
    return reply({ claimed: fin.data === true });
  } catch (e) {
    console.error(e);
    return reply({ claimed: false, error: 'server' }, 500);
  }
});
