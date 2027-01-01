// Stillgelegt: Passwörter für freigegebene E-Mails vergibt diese Funktion nicht mehr.
// Sie antwortet nur noch, damit ältere App-Versionen „E-Mail oder Passwort stimmt nicht“ zeigen.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
Deno.serve((req) => new Response(req.method === 'OPTIONS' ? 'ok' : JSON.stringify({ claimed: false }), { headers }));
