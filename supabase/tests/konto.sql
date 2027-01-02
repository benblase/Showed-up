-- Konto löschen. Läuft zuletzt, nutzt die Hilfsfunktionen aus freunde.sql. Ozan löscht sein Konto, Lena ist mit Ozan befreundet.
reset role;
update private.friendships set status = 'ended' where t.id('Ozan') in (from_id, to_id);
delete from private.friendships where t.id('Ozan') in (from_id, to_id) and t.id('Lena') in (from_id, to_id);
insert into private.friendships (from_id, to_id, status) values (t.id('Ozan'), t.id('Lena'), 'accepted');
delete from public.sessions where user_id = t.id('Ozan') and ended_at is null;
insert into public.sessions (user_id, started_at) values (t.id('Ozan'), now() - interval '1 hour');
insert into public.comments (session_id, user_id, body) values (t.id('neuLena'), t.id('Ozan'), 'von Ozan');
update public.sessions set details = jsonb_build_object('title', 'T', 'with', '["Ozan", "Gast", "Ben"]'::jsonb, 'with_ids', jsonb_build_array(t.id('Ozan'), null, t.id('Ben'))) where id = t.id('neuLena');
update public.sessions set details = jsonb_build_object('with', '["Ozan"]'::jsonb, 'with_ids', jsonb_build_array(t.id('Ozan'))) where id = t.id('neuBen');
create table t.before as select (select count(*) from public.sessions where user_id <> t.id('Ozan')) as sessions, (select count(*) from auth.users) as users, (select count(*) from storage.objects where name not like t.id('Ozan') || '/%') as files;
insert into t.ids select 'uOzan', user_id from private.members where profile_id = t.id('Ozan');

select t.as('Lena'); set role authenticated;
select t.ok(t.rel('Ozan') = 'friend' and (select count(*) from public.comments where user_id = t.id('Ozan')) > 0, 'vorher: Lena sieht Ozan');
select t.ok(public.closed_until() is null, 'normales Konto ist nicht abgeschaltet');
select t.fails('select public.restore_account()', 'zurückholen ohne Löschung');
select t.fails('select * from public.accounts_to_purge()', 'Löschliste als normale Person');
select t.fails($$select public.purge_account(t.id('Ozan'))$$, 'endgültig löschen als normale Person');
select t.fails($$select private.is_closed(t.id('Ozan'))$$, 'abfragen, wer abgeschaltet ist');

select set_config('test.uid', t.id('uOzan')::text, false);
select t.ok(abs(extract(epoch from public.close_account() - now()) - 30 * 86400) < 60, 'Konto löschen nennt den Tag in 30 Tagen');
select t.ok(public.my_profile_id() is null and (select count(*) from public.profiles) + (select count(*) from public.sessions) + (select count(*) from public.people()) + (select count(*) from storage.objects) = 0, 'abgeschaltet: kein Zugriff, auch nicht auf Eigenes');
select t.fails($$insert into public.sessions (user_id) values (t.id('Ozan'))$$, 'abgeschaltet einchecken');
select t.fails('select public.close_account()', 'zweimal löschen verschiebt den Tag nicht');
select t.ok(public.closed_until() > now(), 'abgeschaltet: Tag abrufbar');

select t.as('Lena');
select t.ok(t.rel('Ozan') is null and (select count(*) from public.profiles where id = t.id('Ozan')) = 0 and (select count(*) from public.sessions where user_id = t.id('Ozan')) = 0
  and (select count(*) from public.comments where user_id = t.id('Ozan')) = 0 and (select count(*) from storage.objects where name like t.id('Ozan') || '/%') = 0, 'Freundin sieht nichts mehr');
select t.fails($$select public.ask_friend(t.id('Ozan'))$$, 'Anfrage an ein abgeschaltetes Konto');
select t.as('Henna');
select t.ok(t.id('Ozan') not in (select * from public.suggested_people()), 'kein Vorschlag mehr');

set role service_role;
select t.ok((select count(*) from public.accounts_to_purge()) = 0 and not public.purge_account(t.id('Ozan')) and not public.purge_account(t.id('Lena')), 'vor Ablauf wird nichts gelöscht');
set role authenticated;
select set_config('test.uid', t.id('uOzan')::text, false);
select public.restore_account();
select t.ok(public.my_profile_id() = t.id('Ozan') and public.closed_until() is null and t.rel('Lena') = 'friend', 'zurückgeholt samt Freundschaft');
select t.ok((select count(*) from public.sessions where user_id = t.id('Ozan') and ended_at is null) = 0, 'laufendes Training ist beendet');
select public.close_account();

reset role;
update private.members set closed_at = now() - interval '31 days' where profile_id = t.id('Ozan');
set role authenticated;
select t.fails('select public.restore_account()', 'nach 30 Tagen nicht mehr zurückholen');
set role service_role;
select t.ok((select array_agg(profile_id) from public.accounts_to_purge()) = array[t.id('Ozan')] and (select cardinality(files) from public.accounts_to_purge()) = 4, 'fällig ist nur Ozan, mit allen Fotos');
select t.ok(not public.purge_account(t.id('Ozan')), 'solange Fotos da sind, bleibt der Rest');
reset role;
delete from storage.objects where name like t.id('Ozan') || '/%';
set role service_role;
select t.ok(public.purge_account(t.id('Ozan')) and not public.purge_account(t.id('Ozan')), 'endgültig gelöscht, zweiter Aufruf tut nichts');
reset role;
do $$ declare r record; n int; begin -- keine Zeile irgendwo enthält noch ID, Name oder E-Mail
  for r in select schemaname s, tablename n from pg_tables where schemaname in ('public', 'private', 'auth', 'storage') loop
    execute format('select count(*) from %I.%I x where x::text ~* $1', r.s, r.n) into n using t.id('Ozan') || '|ozan@|"ozan"|' || t.id('uOzan');
    perform t.ok(n = 0, 'keine Spur in ' || r.s || '.' || r.n);
  end loop; end $$;
select t.ok(b.sessions = (select count(*) from public.sessions) and b.users - 1 = (select count(*) from auth.users) and b.files = (select count(*) from storage.objects), 'alle anderen unverändert') from t.before b;
select t.ok((select details from public.sessions where id = t.id('neuLena')) = jsonb_build_object('title', 'T', 'with', '["Gast", "Ben"]'::jsonb, 'with_ids', jsonb_build_array(null, t.id('Ben'))), 'Sportpartner: nur Ozan ist raus');
select t.ok((select details from public.sessions where id = t.id('neuBen')) = '{}', 'Sportpartner: allein mit Ozan bleibt leer');
