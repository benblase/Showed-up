// Löscht Konten endgültig, deren 30 Tage um sind: erst die Fotos, dann alles andere in der Datenbank.
// Aufgerufen wird sie nachts von der Datenbank (private.wake_purge), ohne Login und ohne Angaben.
// Ein fremder Aufruf schadet nicht: welche Konten fällig sind, entscheidet allein accounts_to_purge().
import { createClient } from 'jsr:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    for (let round = 0; round < 50; round++) { // je Runde und Konto bis zu 500 Fotos
      const { data: due, error } = await admin.rpc('accounts_to_purge');
      if (error) throw error;
      if (!due.length) break;
      let moved = false;
      for (const { profile_id, files } of due) {
        if (files.length) {
          const res = await admin.storage.from('checkins').remove(files);
          if (res.error) console.error(res.error);
          else if (res.data.length) moved = true;
          continue;
        }
        const res = await admin.rpc('purge_account', { p_id: profile_id });
        if (res.error) console.error(res.error);
        else if (res.data) moved = true;
      }
      if (!moved) break; // nichts ging voran: nächste Nacht wieder
    }
    return new Response(null, { status: 204 });
  } catch (e) {
    console.error(e);
    return new Response(null, { status: 500 });
  }
});
