-- Crew von Freunden: läuft in einer eigenen Transaktion und lässt nichts zurück
reset role;
begin;
delete from private.friendships;
insert into private.friendships (from_id, to_id, status) values
  (t.id('Ben'), t.id('Lena'), 'accepted'), (t.id('Ozan'), t.id('Lena'), 'accepted'), (t.id('Henna'), t.id('Ben'), 'pending');
set local role authenticated;
select t.as('Ben K.');
select t.ok((select array_agg(k) from jsonb_object_keys(public.crews()) k) = array[t.id('Lena')::text], 'Ben sieht nur Lenas Crew, nicht die von Ozan');
select t.ok(public.crews() -> t.id('Lena')::text @> jsonb_build_array(t.id('Ben'), t.id('Ozan')) and jsonb_array_length(public.crews() -> t.id('Lena')::text) = 2, 'Lenas Crew sind Ben und Ozan');
select t.as('Ozan');
select t.ok(public.crews() ? t.id('Lena')::text and not public.crews() ? t.id('Ben')::text, 'Ozan sieht Bens Crew nicht');
select t.as('Henna');
select t.ok(public.crews() = '{}', 'offene Anfrage zeigt keine Crew');
select t.as('niemand');
select t.ok(public.crews() = '{}', 'ohne Profil keine Crew');
reset role;
update private.friendships set status = 'ended' where from_id = t.id('Ozan');
set local role authenticated;
select t.as('Ben K.');
select t.ok(public.crews() -> t.id('Lena')::text = jsonb_build_array(t.id('Ben')), 'beendete Freundschaft verschwindet');
select t.as('Ozan');
select t.ok(public.crews() = '{}', 'nach dem Ende sieht Ozan Lenas Crew nicht mehr');
reset role;
set local role anon;
select t.fails('select public.crews()', 'Crew ohne Anmeldung');
reset role;
rollback;
