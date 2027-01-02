# Showed Up

Trainings-Tracker als Web-App (PWA). Kein Build-Schritt.

- Die App liegt im Hauptordner (`index.html`, `app.js` und so weiter). GitHub Pages veröffentlicht ihn bei jedem Push auf `main`.
- `supabase/setup.sql`, danach `supabase/migrations/`: Datenbank, Zugriffsregeln und Fotospeicher.
- `supabase/functions/signup/`: Registrierung. `first-login` ist stillgelegt.

## Push-Benachrichtigungen

Datenbank-Trigger legen Nachrichten in `private.pushes` ab und wecken die Edge Function `push`, die sie verschickt. Texte: `supabase/functions/push/texts.js`. Das Schlüsselpaar erzeugt die Function beim ersten Aufruf selbst, der geheime Teil bleibt in der Datenbank.
Einrichten: Migration `2027-01-02_push.sql`, Function `push` ohne JWT-Prüfung veröffentlichen, einmal per POST aufrufen. Vor jedem Veröffentlichen der Function `node supabase/functions/push/sports.mjs`, nach neuen Sportarten erneut veröffentlichen (sonst fehlt nur der Name der Sportart).
Ansehen ohne Konto: `?demo=push`. Prüfen: `supabase/tests/push.test.mjs`. Auf dem iPhone nur in der App auf dem Home-Bildschirm, ab iOS 16.4.

## Zugriff

Jede Person sieht nur sich selbst und bestätigte Freunde. Das regelt die Datenbank, nicht die App. Ändern kann jede Person nur Eigenes.
Alle Angemeldeten sehen in der Personenliste die Namen der anderen, nie die E-Mail.
Mit wem jemand befreundet ist, sehen nur bestätigte Freunde dieser Person (`crews()`).
Registrierung auf oder zu: `update private.settings set signup_open = true;` (oder `false`).
Zugriffsregeln prüfen: `supabase/tests/run.sh` mit einem lokalen PostgreSQL.

Konto löschen (Profil, Einstellungen): schaltet das Konto sofort ab (`private.members.closed_at`), 30 Tage lang holt die Person es durch Anmelden zurück. Danach löscht `supabase/functions/purge-accounts/` nachts die Fotos und `purge_account()` alles andere. Neue Tabellen mit Daten einer Person brauchen deshalb `on delete cascade` auf `profiles`, neue Zugriffe ohne Login müssen `closed_at` beachten.

Passwort vergessen: Es gibt noch keinen Mailversand. Neues Passwort im Supabase SQL Editor setzen:

```sql
update auth.users set encrypted_password = extensions.crypt('NEUES-PASSWORT', extensions.gen_salt('bf')) where email = 'E-MAIL';
```

## Entwickeln

`python3 -m http.server` starten und `http://localhost:8000/?demo` öffnen (Beispieldaten, ohne Datenbank). Mit `?demo=neu` startet die Registrierung mit Onboarding und Führung, im Browser am Handy davor die Anleitung für den Home-Bildschirm.
Vor jedem Livegang `node set-version.mjs <Version>` ausführen. Das zählt die Dateiversion (`?v=…`) überall hoch, ohne sie bekommen die iPhones nichts Neues. Offene Apps suchen beim Zurückkehren und alle 10 Minuten nach der neuen Version und zeigen dann „Neu starten“. Neue Code-Dateien auch in `sw.js` (`CODE`) und `set-version.mjs` (`FILES`) eintragen. Die Rechnung zum Jahresziel (Vorschlag, Prognose, Verlauf) steht in `goal.js`. Sportarten und ihre Gruppen stehen in `sports.js`, Icons ([Phosphor](https://phosphoricons.com), MIT, und [Material Design Icons](https://pictogrammers.com), Apache 2.0) in `icons.js`. Schrift: Archivo (OFL, `fonts/OFL.txt`).
Der Schlüssel in `config.js` ist der öffentliche Publishable Key. Den Secret-Key niemals eintragen.
Die Content-Security-Policy in `index.html` erlaubt nur eigene Dateien und Supabase: keine Inline-Skripte, keine fremden Server. Alles, was Nutzer eingeben (auch `sport`), im HTML mit `esc()` ausgeben.
