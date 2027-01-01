// Eingang für verbundene Geräte. Ausweis ist der Code aus der App (Profil > Uhr und Health), kein Login.
// Garmin-Uhr:     { event: 'live' | 'stop', sport, sub, ago }   ago = Sekunden seit Start bzw. Ende
// Apple Health:   { event: 'steps', steps: 21340, day: '2027-01-02' }   ohne day zählt heute
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { sportOf } from './garmin.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const CODES: Record<string, number> = { ok: 200, code: 401, input: 400, busy: 429, error: 500 };
const reply = (status: string) => new Response(JSON.stringify({ status }), { status: CODES[status], headers: { 'Content-Type': 'application/json' } });
// Kurzbefehle schicken Zahlen je nach Sprache als Text, auch mit Nachkommastellen
const int = (v: unknown) => { const n = Math.round(typeof v === 'string' ? Number(v.replace(',', '.')) : v as number); return Number.isSafeInteger(n) ? n : null; };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  const code = (req.headers.get('x-device-code') || '').trim();
  if (!/^su[0-9a-f]{64}$/.test(code)) return reply('code');
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply('input'); }
  if (!b || typeof b !== 'object') return reply('input');
  const day = /^\d{4}-\d\d-\d\d/.exec(String(b.day ?? ''))?.[0] ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  if (Number.isNaN(Date.parse(day))) return reply('input');
  const live = b.event === 'live' || b.event === 'stop';
  const { data, error } = await db.rpc('device_event', {
    p_code: code, p_event: String(b.event ?? ''), p_sport: live ? sportOf(Number(b.sport), Number(b.sub)) : null,
    p_day: day, p_steps: live ? null : int(b.steps), p_ago: int(b.ago ?? 0) ?? 0,
  });
  if (error) { console.error(error); return reply('error'); }
  return reply(data);
});
