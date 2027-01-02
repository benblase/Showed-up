#!/bin/sh
# Spielt setup.sql und die Migrationen in eine leere lokale Datenbank ein und prüft die Zugriffsregeln.
# Braucht ein lokales PostgreSQL und eine Verbindung als Superuser (PGHOST, PGUSER).
set -e
cd "$(dirname "$0")/.."
dropdb --if-exists showedup_test; createdb showedup_test
p() { psql -X -q -v ON_ERROR_STOP=1 -d showedup_test "$@"; }
p -c "do \$\$ begin if exists (select 1 from pg_roles where rolname = 'anon') then drop role anon; drop role authenticated; drop role service_role; end if; end \$\$"
p -f tests/stub.sql -f setup.sql
p <<'S'
with p as (insert into public.profiles (display_name) values ('Ben'), ('Lena') returning id, display_name),
u as (insert into private.members (email, profile_id) select lower(display_name) || '@x.de', id from p returning email)
select 1;
insert into auth.users (email) values ('ben@x.de'), ('lena@x.de');
update private.members m set user_id = u.id from auth.users u where u.email = m.email;
insert into public.sessions (user_id, ended_at, note, details) select id, now(), 'aus dem Chat', '{"no_clock": true, "with": ["Lena", "Gast"]}' from public.profiles where display_name = 'Ben';
S
for f in migrations/*.sql; do sed '/^create extension/d' "$f" | p -1 -f -; done
p -o /dev/null -f tests/freunde.sql -f tests/onboarding.sql
p -o /dev/null -f tests/jahresziel.sql
p -o /dev/null -f tests/crews.sql
p -o /dev/null -f tests/push.sql
p -o /dev/null -f tests/konto.sql
echo "Alle Zugriffstests bestanden"
