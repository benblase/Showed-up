-- Push: wer bekommt was? Läuft nach freunde.sql (Hilfsfunktionen t.*). Ben und Lena sind Gründer, Ozan ist Freund von Lena, Henna von niemandem.
reset role;
update public.profiles set display_name = 'Ben' where id = t.id('Ben');
truncate private.friendships, private.pushes, net.calls;
delete from public.sessions where ended_at is null;
insert into private.friendships (from_id, to_id, status) values (t.id('Ben'), t.id('Lena'), 'accepted'), (t.id('Ozan'), t.id('Lena'), 'accepted');
create function t.ep(k text) returns text language sql as $$ select 'https://web.push.apple.com/' || k $$;
create function t.got() returns text language sql as $$ -- offene Nachrichten als "Empfänger:Anlass", danach geleert
  with x as (delete from private.pushes returning to_id, kind) select coalesce(string_agg(p.display_name || ':' || x.kind, ' ' order by p.display_name, x.kind), '') from x join public.profiles p on p.id = x.to_id $$;

-- Geräte anmelden
set role authenticated;
do $$ declare k text; begin foreach k in array array['Ben', 'Lena', 'Ozan', 'Henna'] loop perform t.as(k); perform public.push_register(t.ep(k), repeat('A', 87), repeat('B', 22)); end loop; end $$;
select t.as('Ben');
select t.fails($$select public.push_register('https://boese.de/x', repeat('A', 87), repeat('B', 22))$$, 'fremde Adresse als Push-Dienst');
select t.fails($$select public.push_register('https://web.push.apple.com.boese.de/x', repeat('A', 87), repeat('B', 22))$$, 'nachgemachte Adresse');
select t.fails($$select * from public.push_take()$$, 'App holt Nachrichten ab');
select t.fails($$select * from public.push_keys()$$, 'App liest den geheimen Schlüssel');
select t.fails($$select * from private.push_devices$$, 'App liest Geräte');
select t.fails($$insert into public.push_prefs (user_id, training) values (t.id('Lena'), false)$$, 'fremde Einstellungen ändern');
select public.push_forget(t.ep('Lena'));
reset role; select t.ok(exists (select 1 from private.push_devices where endpoint = t.ep('Lena')), 'fremdes Gerät lässt sich nicht abmelden');

-- Check-in
set role authenticated; select t.as('Lena');
insert into public.sessions (user_id, sport) values (t.id('Lena'), 'padel');
reset role;
select t.ok((select count(*) from net.calls) = 1, 'Function wird einmal geweckt');
select t.ok((select string_agg(actor || ' ' || endpoint, ' ' order by endpoint) from public.push_take()) = 'Lena ' || t.ep('Ben') || ' Lena ' || t.ep('Ozan'), 'Check-in geht an beide Freunde, nicht an Henna oder Lena selbst');
select t.ok((select count(*) from public.push_take()) = 0, 'jede Nachricht geht nur einmal raus');
select t.ok((select bool_and(data = '{}') from private.pushes), 'Inhalt ist danach gelöscht');
set role authenticated; delete from public.sessions where user_id = t.id('Lena') and ended_at is null;
insert into public.sessions (user_id) values (t.id('Lena')); reset role;
select t.ok((select count(*) from private.pushes) = 2, 'zweiter Check-in innerhalb von 30 Minuten bleibt still');
select t.got();

-- Nachtragen
set role authenticated;
insert into public.sessions (user_id, started_at, ended_at) values (t.id('Lena'), now() - interval '3 days', now() - interval '3 days'); reset role;
select t.ok(t.got() = '', 'ältere Trainings melden nichts');
insert into public.sessions (user_id, started_at, ended_at, details) values (t.id('Lena'), now(), now(), '{"import": "2027-01-01"}');
select t.ok(t.got() = '', 'importierte Trainings melden nichts');
insert into public.sessions (user_id, started_at, ended_at) values (t.id('Lena'), now(), now());
select t.ok((select string_agg(distinct kind, ' ') from private.pushes) = 'done', 'heute nachgetragen: nur fertig, kein Check-in');
select t.ok(t.got() = 'Ben:done Ozan:done', 'nachgetragen meldet sich einmal');

-- Check-in und gleich danach fertig: beide kommen an, auch kurz nach einem nachgetragenen Training
insert into public.sessions (user_id, started_at, ended_at) values (t.id('Lena'), now(), now());
delete from public.sessions where user_id = t.id('Lena') and ended_at is null;
insert into public.sessions (user_id, sport) values (t.id('Lena'), 'padel');
set role authenticated; select t.as('Lena');
update public.sessions set ended_at = now(), sport = 'padel' where user_id = t.id('Lena') and ended_at is null; reset role;
select t.ok((select count(*) from private.pushes where kind = 'start') = 2 and (select count(*) from private.pushes where kind = 'done') = 4, 'Beenden wird von der 30-Minuten-Grenze nicht verschluckt');
update public.sessions set ended_at = now(), note = 'x' where user_id = t.id('Lena') and sport = 'padel';
select t.ok((select count(*) from private.pushes) = 6, 'späteres Bearbeiten meldet nichts');
select t.got();
insert into public.sessions (user_id, started_at) values (t.id('Lena'), now() - interval '3 days');
update public.sessions set ended_at = now() - interval '70 hours' where user_id = t.id('Lena') and ended_at is null;
select t.ok(t.got() = '', 'vergessenes altes Training meldet nichts');

-- Kommentare, Reaktionen, alte Inhalte
insert into public.sessions (id, user_id, started_at, ended_at) values
  ('00000000-0000-0000-0000-0000000000a1', t.id('Lena'), now() - interval '4 days', now() - interval '4 days'),
  ('00000000-0000-0000-0000-0000000000a2', t.id('Lena'), '2026-06-01', '2026-06-01');
update public.sessions set started_at = greatest(started_at, private.history_start()), ended_at = now() where id = '00000000-0000-0000-0000-0000000000a1';
set role authenticated; select t.as('Ozan');
insert into public.comments (session_id, user_id, body) values ('00000000-0000-0000-0000-0000000000a1', t.id('Ozan'), 'stark');
reset role; select t.ok(t.got() = 'Lena:comment', 'Kommentar geht an Lena');
set role authenticated; select t.as('Ben');
insert into public.comments (session_id, user_id, body) values ('00000000-0000-0000-0000-0000000000a1', t.id('Ben'), 'ja');
reset role; select t.ok(t.got() = 'Lena:comment', 'Ozan erfährt nichts von Ben, sie sind nicht befreundet');
set role authenticated; select t.as('Lena');
insert into public.comments (session_id, user_id, body) values ('00000000-0000-0000-0000-0000000000a1', t.id('Lena'), 'danke');
reset role; select t.ok(t.got() = 'Ben:comment Ozan:comment', 'Antwort geht an alle, die kommentiert haben');
insert into public.comments (session_id, user_id, body) values ('00000000-0000-0000-0000-0000000000a2', t.id('Ozan'), 'alt'), ('00000000-0000-0000-0000-0000000000a2', t.id('Ben'), 'alt');
select t.got();
insert into public.comments (session_id, user_id, body) values ('00000000-0000-0000-0000-0000000000a2', t.id('Lena'), 'weißt du noch');
select t.ok(t.got() = 'Ben:comment', 'altes Training: nur Ben, nicht Ozan');
set role authenticated; select t.as('Ben');
insert into public.reactions (session_id, user_id, emoji) values ('00000000-0000-0000-0000-0000000000a1', t.id('Ben'), '🔥'), ('00000000-0000-0000-0000-0000000000a1', t.id('Ben'), '💪');
reset role; select t.ok(t.got() = 'Lena:reaction', 'zwei Emojis, eine Nachricht');

-- Anfragen
set role authenticated; select t.as('Henna'); select public.ask_friend(t.id('Ben'));
reset role; select t.ok(t.got() = 'Ben:request', 'Anfrage');
set role authenticated; select t.as('Ben'); select public.answer_friend(t.id('Henna'), false);
reset role; select t.ok(t.got() = '', 'Ablehnung bleibt still');
set role authenticated; select public.ask_friend(t.id('Ozan')); reset role; select t.got();
set role authenticated; select t.as('Ozan'); select public.answer_friend(t.id('Ben'), true);
reset role; select t.ok(t.got() = 'Ben:accepted', 'Annahme');
set role authenticated; select public.remove_friend(t.id('Ben')); reset role; select t.ok(t.got() = '', 'Beenden bleibt still');

-- Ausschalten und abmelden
set role authenticated; select t.as('Ben');
insert into public.push_prefs (user_id, finished) values (t.id('Ben'), false); reset role;
insert into public.sessions (user_id, started_at, ended_at) values (t.id('Lena'), now(), now());
select t.ok(t.got() = 'Ozan:done', 'Ben hat beendete Trainings ausgeschaltet');
insert into public.sessions (user_id) values (t.id('Lena'));
select t.ok(t.got() = 'Ben:start Ozan:start', 'Check-ins bekommt Ben weiter');
delete from public.sessions where ended_at is null;
set role authenticated; select t.as('Henna'); select public.push_register(t.ep('Ozan'), repeat('A', 87), repeat('B', 22)); reset role;
insert into public.sessions (user_id, started_at, ended_at) values (t.id('Lena'), now(), now());
select t.ok(t.got() = '', 'Gerät gehört nach neuem Login nur noch Henna');

-- Ein Fehler im Versand hält nichts auf, und das Schlüsselpaar bleibt fest
alter table private.pushes rename to pushes_weg;
set role authenticated; select t.as('Lena');
insert into public.comments (session_id, user_id, body) values ('00000000-0000-0000-0000-0000000000a1', t.id('Lena'), 'geht trotzdem'); reset role;
alter table private.pushes_weg rename to pushes;
select t.ok(exists (select 1 from public.comments where body = 'geht trotzdem'), 'Kommentar trotz Push-Fehler gespeichert');
set role service_role;
select t.ok((select count(*) from public.push_keys()) = 0, 'anfangs kein Schlüssel');
select * from public.push_keys('a', 'b');
select t.ok((select public_key from public.push_keys('c', 'd')) = 'a', 'Schlüssel lässt sich nicht ersetzen');
reset role;
