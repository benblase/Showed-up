-- Jahreszahlen und Rückblick für Freunde: aus der Zeit vor private.history_start() gibt es nur fertige Zahlen und
-- die aktiven Tage (Datum), nie Fotos, Texte, Titel, Kategorien, Uhrzeiten oder einzelne Trainings.
-- { Profil-ID: { until, days, first, months, sports, longest, farthest, joint } }, nur wo die sessions-Regel etwas ausblendet.
create function private.histories() returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as (
    select v.id from private.visible_profiles() v(id)
    where not (select private.is_founder()) and v.id in (select private.founder_profiles())
  ), s as (
    select x.user_id, (x.started_at at time zone 'Europe/Berlin')::date as day, x.started_at, x.sport, x.details,
      coalesce(x.details ->> 'group', x.id::text) as grp,
      greatest(0, round(extract(epoch from x.ended_at - x.started_at) / 60))::int as mins,
      coalesce((x.details ->> 'distance_km')::numeric, 0) as km,
      coalesce((x.details ->> 'steps')::numeric, 0) as steps
    from public.sessions x
    where x.user_id in (select id from people) and x.ended_at is not null and x.started_at < private.history_start()
  )
  select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
    'until', (private.history_start() at time zone 'Europe/Berlin')::date,
    'days', (select jsonb_agg(distinct s.day) from s where s.user_id = p.id),
    'first', (select s.sport from s where s.user_id = p.id order by s.started_at limit 1),
    'months', (select jsonb_agg(to_jsonb(m)) from (
      select to_char(s.day, 'YYYY-MM') as month, count(distinct s.grp) as n, count(*) as total, sum(s.mins) as mins,
        count(*) filter (where s.sport <> 'steps') as timeable, count(*) filter (where s.mins > 0) as timed,
        count(distinct s.grp) filter (where s.mins > 0) as timed_n, sum(s.km) as km, sum(s.steps) as steps
      from s where s.user_id = p.id group by 1 order by 1) m),
    'sports', (select jsonb_agg(to_jsonb(m)) from (
      select to_char(s.day, 'YYYY-MM') as month, s.sport, count(distinct s.grp) as n, sum(s.mins) as mins
      from s where s.user_id = p.id group by 1, 2 order by 1, 2) m),
    'longest', (select jsonb_build_object('day', s.day, 'sport', s.sport, 'mins', s.mins) from s
      where s.user_id = p.id and s.mins > 0 order by s.mins desc, s.started_at desc limit 1),
    'farthest', (select jsonb_build_object('day', s.day, 'sport', s.sport, 'km', s.km) from s
      where s.user_id = p.id and s.km > 0 order by s.km desc, s.started_at desc limit 1),
    -- gemeinsame Tage nur mit Personen, die man selbst auch sieht
    'joint', (select coalesce(jsonb_object_agg(j.id, j.days), '{}') from (
      select v.id, jsonb_agg(distinct s.day) as days from private.visible_profiles() v(id) join s on
        s.user_id = p.id and jsonb_typeof(s.details -> 'with_ids') = 'array' and s.details -> 'with_ids' ? v.id::text
      where v.id <> p.id group by v.id) j)
  )), '{}')
  from people p where exists (select 1 from s where s.user_id = p.id);
$$;
create function public.histories() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.histories() $$;
revoke all on function private.histories(), public.histories() from public, anon;
grant execute on function private.histories(), public.histories() to authenticated;
