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
select t.ok((select status from public.open_signup('a@x.de', E'Le\u200bna', '1')) = 'name', 'unsichtbare Zeichen im Namen');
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

set role authenticated;
select t.as('Ben');
select t.ok((select count(*) from public.profiles) = 2 and t.rel('Lena') = 'friend', 'Ben und Lena sind verbunden');
select t.ok((select array_agg(body) from public.comments) = '{yo}', 'Kommentar von Nicht-Freund ist unsichtbar');
select t.fails('select * from private.friendships', 'Tabelle friendships lesen');
select t.fails('select * from private.members', 'E-Mails lesen');
select t.fails('select * from private.signups', 'Registrierungen lesen');
select t.fails($$select * from public.open_signup('z@x.de','Z','9')$$, 'open_signup als Nutzer');
select t.as('Ozan');
select t.ok((select count(*) from public.profiles) = 1 and (select count(distinct user_id) from public.sessions) = 1 and (select count(*) from storage.objects) = 1, 'Fremder sieht nur sich');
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
select t.ok((select count(distinct user_id) from public.sessions) = 2 and (select count(*) from storage.objects) = 2, 'Ozan sieht Ben, nicht Lena');
insert into public.comments (session_id, user_id, body) values (t.id('sBen'), t.id('Ozan'), 'stark');
select public.remove_friend(t.id('Ben'));
select t.ok((select count(distinct user_id) from public.sessions) = 1, 'beendet: Ozan sieht Ben nicht mehr');
select t.as('Ben');
select t.ok((select count(distinct user_id) from public.sessions) = 2, 'beendet: Ben sieht Ozan nicht mehr');
select t.fails($$update public.profiles set display_name = 'LENA' where id = t.id('Ben')$$, 'in Lena umbenennen');
select t.ok((select details->'with_ids' from public.sessions where details ? 'with') = jsonb_build_array(t.id('Lena'), null), 'with_ids nachgetragen');
select set_config('test.uid', '', false);
select t.ok((select count(distinct user_id) from public.sessions) = 0 and (select count(*) from public.people()) = 0, 'ohne Konto nichts');
set role anon;
select t.fails('select * from public.people()', 'Personenliste ohne Anmeldung');
select t.fails('select * from public.profiles', 'Profile ohne Anmeldung');
