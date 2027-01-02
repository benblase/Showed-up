-- Alter. Läuft nach freunde.sql, nutzt dessen Hilfsfunktionen. Ben (jetzt „Ben K.“) und Lena sind befreundet.
reset role;
select t.as('Lena');
set role authenticated;
insert into public.personal (profile_id, age) values (t.id('Lena'), 29);
update public.personal set age = 30 where profile_id = t.id('Lena');
select t.ok((select age from public.personal) = 30, 'eigenes Alter lesen und ändern');
select t.fails($$insert into public.personal (profile_id, age) values (t.id('Ben'), 40)$$, 'Alter für andere eintragen');
select t.fails($$update public.personal set age = 0$$, 'unmögliches Alter');
select t.as('Ben K.');
select t.ok((select count(*) from public.profiles where id = t.id('Lena')) = 1, 'Ben ist mit Lena befreundet');
select t.ok((select count(*) from public.personal) = 0, 'Freund sieht das Alter nicht');
update public.personal set age = 99;
select t.as('Lena');
select t.ok((select age from public.personal) = 30, 'Freund kann das Alter nicht ändern');
select set_config('test.uid', '', false);
select t.ok((select count(*) from public.personal) = 0, 'ohne Konto nichts');
set role anon;
select t.fails('select * from public.personal', 'Alter ohne Anmeldung');
