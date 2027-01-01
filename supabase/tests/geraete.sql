-- Geräte: läuft nach freunde.sql in derselben Datenbank
reset role;
delete from public.sessions where user_id in (t.id('Lena'), t.id('Ozan'));
create table t.codes (k text primary key, c text); grant all on t.codes to public;
select t.as('Lena'); set role authenticated;
insert into t.codes values ('health', public.new_device_code('health')), ('garmin', public.new_device_code('garmin'));
select t.fails($$select public.new_device_code('x')$$, 'unbekanntes Gerät');
select t.fails($$select public.device_event('x', 'live')$$, 'Eingang mit normalem Login');
select t.fails('select * from private.device_codes', 'Codes lesen');
select t.ok((select count(*) from public.devices()) = 2, 'eigene Geräte');
reset role; select t.as('Ozan'); set role authenticated;
select t.ok((select count(*) from public.devices()) = 0, 'fremde Geräte unsichtbar');
reset role; select set_config('test.uid', '', false); set role authenticated;
select t.fails($$select public.new_device_code('health')$$, 'Code ohne Konto');
reset role;
create function t.ev(k text, e text, sport text default null, day date default null, steps int default null, ago int default 0) returns text language sql as
  $$ select public.device_event((select c from t.codes where codes.k = $1), e, sport, day, steps, ago) $$;
create function t.day(n int) returns date language sql as $$ select (now() at time zone 'Europe/Berlin')::date - n $$;
create function t.at(n int, h int) returns timestamptz language sql as $$ select (t.day(n) + make_interval(hours => h)) at time zone 'Europe/Berlin' $$;
create function t.n(n int) returns int language sql as $$ select count(*)::int from public.sessions where user_id = t.id('Lena') and (started_at at time zone 'Europe/Berlin')::date = t.day(n) $$;
create function t.add(n int, h int) returns uuid language sql as $$ insert into public.sessions (user_id, started_at, ended_at) values (t.id('Lena'), t.at(n, h), t.at(n, h) + interval '1 hour') returning id $$;

-- Schritte
select t.ok(t.ev('falsch', 'steps') = 'code', 'falscher Code');
select t.ok(t.ev('health', 'live', 'run') = 'input' and t.ev('garmin', 'steps', null, t.day(1), 30000) = 'input', 'jeder Code nur für seinen Zweck');
select t.ok(t.ev('health', 'steps', null, t.day(9), 30000) = 'input' and t.ev('health', 'steps', null, t.day(-1), 30000) = 'input', 'nur die letzten Tage');
select t.ok(t.ev('health', 'steps', null, t.day(1), 19999) = 'ok' and t.n(1) = 0, 'unter 20.000 passiert nichts');
select t.ev('health', 'steps', null, t.day(1), 20500); select t.ev('health', 'steps', null, t.day(1), 23456); select t.ev('health', 'steps', null, t.day(1), 100);
select t.ok(t.n(1) = 1 and (select (details->>'steps')::int = 23456 and sport = 'steps' from public.sessions where user_id = t.id('Lena')), 'ein Eintrag, höchster Wert zählt');
select t.add(1, 18);
select t.ok(t.n(1) = 1 and not exists (select 1 from public.sessions where user_id = t.id('Lena') and sport = 'steps'), 'Training kommt dazu: kein Schritte-Eintrag');
delete from public.sessions where user_id = t.id('Lena');
select t.ok(t.n(1) = 1, 'Training gelöscht: Schritte zählen wieder');
delete from public.sessions where user_id = t.id('Lena'); select t.ev('health', 'steps', null, t.day(1), 25000);
select t.ok(t.n(1) = 0, 'selbst gelöschter Eintrag kommt nicht wieder');
select t.add(2, 0); select t.ev('health', 'steps', null, t.day(2), 30000);
select t.ok(t.n(2) = 1, 'erst Training, dann Schritte: kein eigener Eintrag');
select t.add(3, 23); select t.ev('health', 'steps', null, t.day(2), 31000); select t.ev('health', 'steps', null, t.day(4), 31000);
select t.ok(t.n(4) = 1 and t.n(3) = 1, 'Nachbartage zählen getrennt');
update public.sessions set note = 'schön' where sport = 'steps' and user_id = t.id('Lena'); select t.add(4, 9);
select t.ok(t.n(4) = 2 and (select count(distinct coalesce(details->>'group', id::text)) from public.sessions where user_id = t.id('Lena') and (started_at at time zone 'Europe/Berlin')::date = t.day(4)) = 1, 'Eintrag mit Notiz bleibt, zählt mit dem Training als eine Session');

-- Live
delete from private.daily_steps; delete from public.sessions where user_id = t.id('Lena');
create function t.live() returns public.sessions language sql as $$ select * from public.sessions where user_id = t.id('Lena') order by created_at desc, started_at desc limit 1 $$;
select t.ok(t.ev('garmin', 'live', 'run', null, null, 600) = 'ok' and (t.live()).ended_at is null and (t.live()).started_at = now() - interval '10 min', 'Start auf der Uhr, zehn Minuten später gemeldet');
select t.ev('garmin', 'live', 'run', null, null, 900);
select t.ok((select count(*) from public.sessions where user_id = t.id('Lena')) = 1, 'weitere Meldung startet nichts Neues');
select t.ev('garmin', 'stop', null, null, null, 60);
select t.ok(now() - (t.live()).ended_at between interval '59 s' and interval '65 s', 'Ende von der Uhr');
select t.ok(t.ev('garmin', 'live', 'run', null, null, 700) = 'ok' and (select count(*) from public.sessions where user_id = t.id('Lena')) = 1, 'verspätete Meldung startet nicht neu');
delete from public.sessions where user_id = t.id('Lena');
select t.ev('garmin', 'live', 'run'); select t.ev('garmin', 'stop');
select t.ok((select count(*) from public.sessions where user_id = t.id('Lena')) = 0, 'Fehlstart verschwindet');
select t.ev('garmin', 'live', 'run', null, null, 3600); update private.live_sessions set seen_at = now() - interval '20 min';
select private.end_stale_live();
select t.ok(now() - (t.live()).ended_at between interval '20 min' and interval '20 min 5 s', 'ohne Lebenszeichen endet es von selbst');
delete from public.sessions where user_id = t.id('Lena');
insert into public.sessions (user_id, sport) values (t.id('Lena'), 'gym'); select t.ev('garmin', 'live', 'run'); select t.ev('garmin', 'stop');
select t.ok((t.live()).ended_at is null and (t.live()).sport = 'gym', 'Check-in aus der App bleibt unberührt');
select t.as('Lena'); set role authenticated; select public.remove_device('garmin'); reset role;
select t.ok(t.ev('garmin', 'live', 'run') = 'code', 'getrenntes Gerät kommt nicht mehr rein');
