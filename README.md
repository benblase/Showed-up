# Showed Up

Trainings-Tracker als Web-App (PWA). Kein Build-Schritt.

- `docs/`: die App. Nur dieser Ordner wird veröffentlicht, über Cloudflare Workers (`wrangler.jsonc`) bei jedem Push auf `main`.
- `supabase/setup.sql`: Datenbank, Zugriffsregeln und Fotospeicher.
- `supabase/functions/first-login/`: legt beim ersten Login das Passwort fest, einmal pro freigegebener E-Mail.

## Zugriff

Nur E-Mails in `private.members` haben Zugriff. Alle Mitglieder sehen alle Sessions und Fotos, ändern kann jede Person nur ihre eigenen.
Neue Person im Supabase SQL Editor freischalten:

```sql
with p as (insert into public.profiles (display_name) values ('NAME') returning id)
insert into private.members (email, profile_id) select 'E-MAIL-IN-KLEINBUCHSTABEN', id from p;
```

Passwort vergessen: in Supabase unter Authentication den Nutzer löschen. Beim nächsten Login legt die Person ein neues Passwort fest, Sessions bleiben erhalten.

## Entwickeln

`python3 -m http.server -d docs` starten und `http://localhost:8000/?demo` öffnen (Beispieldaten, ohne Datenbank).
Bei jeder Änderung an der App `CACHE` in `docs/sw.js` hochzählen. Sportarten stehen in `docs/sports.js`.
Der Schlüssel in `docs/config.js` ist der öffentliche Publishable Key. Den Secret-Key niemals eintragen.
