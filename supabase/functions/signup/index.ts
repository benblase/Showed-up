// Registrierung: legt ein Konto mit selbst gewähltem Passwort an, ohne Bestätigungsmail.
// Ob das gerade erlaubt ist, entscheidet die Datenbank (open_signup, Trigger auf auth.users).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: string, code = 200) =>
  new Response(JSON.stringify({ status }), { status: code, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply('error', 405);
  try {
    const { email, password, name } = await req.json();
    if (typeof email !== 'string' || typeof password !== 'string' || typeof name !== 'string') return reply('error', 400);
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) return reply('password');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '';
    const { data, error } = await admin.rpc('open_signup', { p_email: email, p_name: name, p_ip: ip });
    if (error) throw error;
    const pass = data?.[0];
    if (pass?.status !== 'ok') return reply(pass?.status || 'error');
    const created = await admin.auth.admin.createUser({
      email: email.trim().toLowerCase(), password, email_confirm: true, user_metadata: { signup: pass.token },
    });
    if (created.error) {
      if (created.error.code === 'weak_password') return reply('password');
      throw created.error;
    }
    return reply('ok');
  } catch (e) {
    console.error(e);
    return reply('error', 500);
  }
});
