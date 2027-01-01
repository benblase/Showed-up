# Showed Up

Trainings-Tracker als Web-App (PWA). Kein Build-Schritt.

- Die App liegt im Hauptordner (`index.html`, `app.js` und so weiter). GitHub Pages veröffentlicht ihn bei jedem Push auf `main`.
- `supabase/setup.sql`: Datenbank, Zugriffsregeln und Fotospeicher. Danach die Dateien in `supabase/migrations/` einspielen.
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

`python3 -m http.server` starten und `http://localhost:8000/?demo` öffnen (Beispieldaten, ohne Datenbank).
Vor jedem Livegang `node set-version.mjs <Version>` ausführen. Das zählt die Dateiversion (`?v=…`) überall hoch, ohne sie bekommen die iPhones nichts Neues. Neue Code-Dateien auch in `sw.js` (`CODE`) und `set-version.mjs` (`FILES`) eintragen. Sportarten stehen in `sports.js`, Icons ([Phosphor](https://phosphoricons.com), MIT) in `icons.js`. Schrift: Archivo (OFL, `fonts/OFL.txt`).
Der Schlüssel in `config.js` ist der öffentliche Publishable Key. Den Secret-Key niemals eintragen.
Die Content-Security-Policy in `index.html` erlaubt nur eigene Dateien und Supabase: keine Inline-Skripte, keine fremden Server. Alles, was Nutzer eingeben (auch `sport`), im HTML mit `esc()` ausgeben.
