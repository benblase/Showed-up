-- Zugriffstest: bricht beim ersten Fehler ab. Aufruf: supabase/tests/run.sh
create schema t; grant usage on schema t to public;
create table t.ids (k text primary key, v uuid); grant all on t.ids to public;
create function t.id(k text) returns uuid language sql stable as $$ select v from t.ids where ids.k = $1 $$;
create function t.ok(b boolean, msg text) returns void language plpgsql as $$ begin if b is not true then raise exception 'FEHLER: %', msg; end if; raise notice 'ok  %', msg; end $$;
create function t.fails(q text, msg text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then raise notice 'ok  % (%)', msg, sqlerrm; return; end;
  raise exception 'FEHLER: % wurde nicht abgelehnt', msg; end $$;
create function t.as(k text) returns void language sql as $$ select set_config('test.uid', coalesce((select user_id::text from private.members m join public.profiles p on p.id = m.profile_id where p.display_name = k), ''), false) $$;
alter function t.as(text) security definer;
create function t.rel(k text) returns text language sql as $$ select relation from public.people() where display_name = k $$;

-- Registrierung
select t.ok((select status from public.open_signup('ozan@x.de', 'Ozan', '1')) = 'closed', 'Registrierung ist anfangs zu');
update private.settings set signup_open = true;
select t.fails($$insert into auth.users (email) values ('fremd@x.de')$$, 'Konto ohne Freigabe');
select t.ok((select status from public.open_signup('neu@x.de', ' lena ', '1')) = 'name_taken', 'Name Lena ist vergeben');
select t.ok((select status from public.open_signup('LENA@x.de', 'Neu', '1')) = 'taken', 'E-Mail ist vergeben');
select t.ok(not private.name_ok(n), 'Name abgelehnt: ' || to_json(n)) from unnest(array[E'Le\u200bna', E'Lena\u00a0', E'L\u0435na', E'Lena\u3164', E'Lena\u2800', E'Le\u00adna', E'Lena\ufe0f', E'Lena\n', ' Lena', '', repeat('a', 31)]) n;
select t.ok(private.name_ok(n), 'Name erlaubt: ' || n) from unnest(array['Ozan', 'Jörg-Uwe', 'Ş. Ğün', 'O''Neil', 'Ben K.', 'X', repeat('a', 30)]) n;
select t.ok((select status from public.open_signup('a@x.de', E'L\u0435na', '1')) = 'name', 'kyrillisches e bei der Registrierung');
do $$ declare k text; r record; begin
  foreach k in array array['Ozan', 'Henna'] loop
    select * into r from public.open_signup(k || '@x.de', k, '2');
    perform t.fails(format($q$insert into auth.users (email, raw_user_meta_data) values ('andere@x.de', '{"signup":"%s"}')$q$, r.token), 'Freigabe mit anderer E-Mail');
    insert into auth.users (email, raw_user_meta_data) values (lower(k) || '@x.de', jsonb_build_object('signup', r.token));
    perform t.fails(format($q$insert into auth.users (email, raw_user_meta_data) values ('%s@x.de', '{"signup":"%s"}')$q$, k, r.token), 'Freigabe zweimal');
  end loop;
end $$;
do $$ begin for i in 1..20 loop perform public.open_signup('x' || i || '@x.de', 'X' || i, '3'); end loop; end $$;
select t.ok((select status from public.open_signup('y@x.de', 'Y', '3')) = 'busy', 'Grenze je IP');
insert into t.ids select display_name, id from public.profiles;
insert into public.sessions (user_id, details) select id, '{}' from public.profiles;
insert into t.ids select 's' || p.display_name, s.id from public.sessions s join public.profiles p on p.id = s.user_id where s.ended_at is null;
insert into storage.objects (bucket_id, name) select 'checkins', id || '/a.jpg' from public.profiles;
insert into public.comments (session_id, user_id, body) values (t.id('sLena'), t.id('Ozan'), 'hi'), (t.id('sLena'), t.id('Ben'), 'yo');

-- Altes und Fotos: je ein Training vor und nach dem Stichtag, mit Foto
insert into public.sessions (user_id, started_at, ended_at, photo_path) select id, x.at, x.at, id || '/' || x.n || '.jpg'
  from public.profiles, (values ('alt', timestamptz '2026-12-30 23:59:59+01'), ('neu', timestamptz '2026-12-31 00:00+01')) x(n, at);
insert into storage.objects (bucket_id, name) select 'checkins', id || '/' || n || '.jpg' from public.profiles, unnest(array['alt', 'neu', 'avatar-1']) n;
insert into t.ids select n || p.display_name, s.id from public.sessions s join public.profiles p on p.id = s.user_id, unnest(array['alt', 'neu']) n where s.photo_path = p.id || '/' || n || '.jpg';
insert into public.comments (session_id, user_id, body) values (t.id('altBen'), t.id('Ben'), 'alter Kommentar');
insert into public.reactions (session_id, user_id, emoji) values (t.id('altBen'), t.id('Ben'), 'x');
create function t.sees(k text) returns boolean language sql as $$ select exists (select 1 from public.sessions where id = t.id(k)) $$;
create function t.photo(k text, n text) returns boolean language sql as $$ select exists (select 1 from storage.objects where name = t.id(k) || '/' || n || '.jpg') $$;
set role authenticated;
select t.as('Ben');
select t.ok((select count(*) from public.profiles) = 2 and t.rel('Lena') = 'friend', 'Ben und Lena sind verbunden');
select t.ok((select count(*) from public.private_notes) = 1, 'Ben sieht die Chat-Texte');
update public.private_notes set note = 'neu';
select t.ok((select note from public.private_notes) = 'neu', 'Ben ändert seinen Chat-Text');
select t.ok(t.sees('altBen') and t.sees('altLena') and t.photo('Lena', 'alt') and t.photo('Lena', 'avatar-1'), 'Ben und Lena sehen Altes samt Fotos');
select t.ok((select array_agg(body order by body) from public.comments) = '{alter Kommentar,yo}', 'Kommentar von Nicht-Freund ist unsichtbar');
select t.fails('select * from private.friendships', 'Tabelle friendships lesen');
select t.fails('select * from private.members', 'E-Mails lesen');
select t.fails('select * from private.signups', 'Registrierungen lesen');
select t.fails($$select * from public.open_signup('z@x.de','Z','9')$$, 'open_signup als Nutzer');
select t.as('Ozan');
select t.ok((select count(*) from public.profiles) = 1 and (select count(distinct user_id) from public.sessions) = 1 and (select count(distinct split_part(name, '/', 1)) from storage.objects) = 1, 'Fremder sieht nur sich');
select t.ok((select count(*) from public.comments) = 0, 'Fremder sieht keine Kommentare');
select t.ok((select count(*) from public.people()) = 3, 'Fremder sieht die Personenliste');
select t.fails($$insert into public.comments (session_id, user_id, body) values (t.id('sBen'), t.id('Ozan'), 'x')$$, 'Kommentar an fremder Session');
select t.fails($$insert into public.reactions (session_id, user_id, emoji) values (t.id('sBen'), t.id('Ozan'), 'x')$$, 'Reaktion an fremder Session');
select t.fails($$select public.answer_friend(t.id('Ben'), true)$$, 'Annehmen ohne Anfrage');
select t.fails($$select public.ask_friend(t.id('Ozan'))$$, 'sich selbst anfragen');
select t.ok(public.ask_friend(t.id('Ben')) = 'sent', 'Anfrage an Ben');
select t.fails($$select public.answer_friend(t.id('Ben'), true)$$, 'eigene Anfrage annehmen');
select t.ok((select count(distinct user_id) from public.sessions) = 1, 'offene Anfrage zeigt nichts');
select t.as('Ben');
select t.ok(t.rel('Ozan') = 'received' and (select count(distinct user_id) from public.sessions) = 2, 'Ben sieht die Anfrage, aber kein Training');
select public.answer_friend(t.id('Ozan'), false);
select t.ok(t.rel('Ozan') = 'none', 'Ben hat abgelehnt');
select t.as('Ozan');
select t.ok(t.rel('Ben') = 'sent' and public.ask_friend(t.id('Ben')) = 'sent', 'Ozan erfährt die Ablehnung nicht');
select public.remove_friend(t.id('Ben'));
select t.as('Ben');
select t.ok(t.rel('Ozan') = 'none', 'nach Ablehnung keine neue Anfrage möglich');
select t.ok(public.ask_friend(t.id('Ozan')) = 'sent', 'Ben fragt selbst an');
select t.as('Ozan');
select t.ok(public.ask_friend(t.id('Ben')) = 'friend', 'beide wollen: verbunden');
select t.ok((select count(distinct user_id) from public.sessions) = 2 and (select count(distinct split_part(name, '/', 1)) from storage.objects) = 2, 'Ozan sieht Ben, nicht Lena');
select t.ok(t.sees('neuBen') and t.photo('Ben', 'neu') and t.photo('Ben', 'avatar-1'), 'Freund sieht Neues samt Foto und Profilbild');
select t.ok(not t.sees('altBen') and not t.photo('Ben', 'alt') and not t.photo('Ben', 'a'), 'Freund sieht Altes und lose Fotos nicht');
select t.ok((select count(*) from public.comments where session_id = t.id('altBen')) + (select count(*) from public.reactions) = 0, 'Freund sieht alte Kommentare und Reaktionen nicht');
select t.ok(t.sees('altOzan') and t.photo('Ozan', 'alt'), 'Ozan sieht eigenes Altes');
select t.fails($$insert into public.comments (session_id, user_id, body) values (t.id('altBen'), t.id('Ozan'), 'x')$$, 'Freund kommentiert Altes');
select t.as('Ben');
select t.ok(t.sees('altOzan'), 'Ben sieht Altes von Ozan');
select t.ok(public.histories() = '{}', 'Ben braucht keine Jahreszahlen, er sieht alles');
select t.as('Ozan');
insert into public.comments (session_id, user_id, body) values (t.id('sBen'), t.id('Ozan'), 'stark');
select t.ok((select array_agg(k) from jsonb_object_keys(public.histories()) k) = array[t.id('Ben')::text], 'Jahreszahlen nur vom Freund, nicht von Lena');
select t.ok(public.histories() -> t.id('Ben')::text -> 'days' ? '2026-12-30' and not public.histories() -> t.id('Ben')::text -> 'days' ? '2026-12-31', 'aktive Tage nur vor der Grenze');
select t.ok(public.histories()::text !~ (t.id('Lena') || '|jpg|Gast|Chat|title|note|with_ids|' || t.id('altBen')), 'Jahreszahlen ohne Lena, Fotos, Texte, Gäste und Trainings');
select t.ok((select count(*) from public.private_notes) = 0 and (select count(*) from public.sessions where note is not null) = 0, 'Freund sieht die Chat-Texte nicht');
select public.remove_friend(t.id('Ben'));
select t.ok((select count(distinct user_id) from public.sessions) = 1, 'beendet: Ozan sieht Ben nicht mehr');
select t.ok(public.histories() = '{}', 'beendet: keine Jahreszahlen mehr');
select t.as('Ben');
select t.ok((select count(distinct user_id) from public.sessions) = 2, 'beendet: Ben sieht Ozan nicht mehr');
select t.fails($$update public.profiles set display_name = 'LENA' where id = t.id('Ben')$$, 'in Lena umbenennen');
select t.fails($$update public.profiles set display_name = E'Lena\u00a0' where id = t.id('Ben')$$, 'in Lena mit geschütztem Leerzeichen umbenennen');
update public.profiles set display_name = 'Ben K.' where id = t.id('Ben');
select t.ok((select count(*) from public.profiles where display_name = 'Ben K.') = 1, 'normales Umbenennen geht');
select t.ok((select details->'with_ids' from public.sessions where details ? 'with') = jsonb_build_array(t.id('Lena'), null), 'with_ids nachgetragen');
select set_config('test.uid', '', false);
select t.ok((select count(distinct user_id) from public.sessions) = 0 and (select count(*) from public.people()) = 0, 'ohne Konto nichts');
set role anon;
select t.fails('select * from public.people()', 'Personenliste ohne Anmeldung');
select t.fails('select public.histories()', 'Jahreszahlen ohne Anmeldung');
select t.fails('select * from public.profiles', 'Profile ohne Anmeldung');
select t.fails('select * from public.photo_moves_open(1)', 'Foto-Umzug ohne Anmeldung');
-- Favoriten: nur eigene, nur bekannte Form
reset role; select t.as('Ben K.'); set role authenticated;
update public.profiles set favorites = '["gym", "snowboard"]' where id = t.id('Ben');
select t.ok((select favorites from public.profiles where id = t.id('Ben')) = '["gym", "snowboard"]', 'eigene Favoriten speichern');
update public.profiles set favorites = '["run"]' where id = t.id('Lena');
select t.ok((select favorites from public.profiles where id = t.id('Lena')) is null, 'fremde Favoriten bleiben');
select t.fails(format('update public.profiles set favorites = %L where id = t.id(''Ben'')', f), 'Favoriten abgelehnt: ' || f)
  from unnest(array['[]', '{}', '"gym"', '["<b>"]', '[1]', '["a", "a", "a", "a", "a", "a", "a", "a", "a", "a", "a", "a", "a"]']) f;
reset role;
-- Foto-Umzug: gelöschte Fotos kommen nicht zurück
insert into private.photo_moves (old_path, new_path) select photo_path, user_id || '/umzug_' || id || '.jpg' from public.sessions where photo_path is not null;
update public.sessions set photo_path = null where id = t.id('neuBen');
select t.ok(public.photo_move_link(t.id('Ben') || '/alt.jpg'), 'Umzug meldet Erfolg');
select t.ok((select photo_path like '%/umzug_%' from public.sessions where id = t.id('altBen')), 'Foto hängt am neuen Pfad');
select t.ok(not public.photo_move_link(t.id('Ben') || '/neu.jpg') and (select photo_path is null from public.sessions where id = t.id('neuBen')), 'gelöschtes Foto bleibt gelöscht');

-- Strava-Verlauf: zweimal dieselbe id wird übersprungen, für andere geht nichts, Rückgängig trifft nur den eigenen Import
select t.as('Ozan'); set role authenticated;
create temp table imp as select gen_random_uuid() as id;
do $$ declare n int; i int; begin
  for i in 1..2 loop
    insert into public.sessions (id, user_id, started_at, ended_at, sport, details)
      select id, t.id('Ozan'), '2020-05-01 10:00+00', '2020-05-01 11:00+00', 'run', '{"import": "2027-01-01T20:00:00.000Z", "distance_km": 9.5}' from imp on conflict (id) do nothing;
    get diagnostics n = row_count;
    perform t.ok(n = 2 - i, 'Strava-Import, Durchgang ' || i);
  end loop;
end $$;
select t.fails(format($$insert into public.sessions (user_id, ended_at, details) values ('%s', now(), '{"import": "x"}')$$, t.id('Lena')), 'Strava-Import für eine andere Person');
with gone as (delete from public.sessions where user_id = t.id('Ozan') and details ->> 'import' = '2027-01-01T20:00:00.000Z' returning id)
select t.ok((select count(*) from gone) = 1, 'Strava-Import rückgängig');
reset role;
