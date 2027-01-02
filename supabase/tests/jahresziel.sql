-- Jahresziel: nur das eigene, nur in der richtigen Form. Läuft nach freunde.sql (Funktionen in Schema t).
set role authenticated;
select t.as('Ben K.'); -- in freunde.sql umbenannt
update public.profiles set year_goals = '{"2027": 250}';
select t.ok((select year_goals->>'2027' from public.profiles where id = t.id('Ben')) = '250', 'Eigenes Jahresziel speichern');
select t.ok((select year_goals from public.profiles where id = t.id('Lena')) = '{}', 'Fremdes Jahresziel bleibt unberührt');
update public.profiles set year_goals = '{"2027": 250, "2028": 300}' where id = t.id('Ben');
select t.ok((select year_goals->>'2028' from public.profiles where id = t.id('Ben')) = '300', 'Zwei Jahre nebeneinander');
select t.fails(format('update public.profiles set year_goals = %L where id = t.id(''Ben'')', v), 'Jahresziel abgelehnt: ' || v)
  from unnest(array['{"2027": 0}', '{"2027": "<b>"}', '{"2027": 1000}', '{"x": 5}', '[]', '{"2027": 2.5}']) v;
update public.profiles set year_goals = '{}' where id = t.id('Ben');
reset role;
