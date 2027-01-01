-- Geräte verbinden: tägliche Schritte (Apple Health über einen Kurzbefehl) und laufende Trainings (Garmin-Uhr).
-- Ein Gerät meldet sich nur bei der Edge Function „device“, mit einem eigenen Code statt mit dem Login.
-- Der Code kann nichts lesen, nur Schritte und laufende Trainings der eigenen Person melden. Gespeichert ist nur sein Fingerabdruck.

create table private.device_codes (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('health', 'garmin')),
  code_hash  text not null unique,
  created_at timestamptz not null default now(),
  used_at    timestamptz,
  primary key (user_id, kind)
);
-- entry_id: daraus entstandener Eintrag. Bleibt stehen, wenn die Person ihn löscht, damit er nicht wiederkommt.
create table private.daily_steps (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  day      date not null,
  steps    int  not null check (steps between 0 and 200000),
  entry_id uuid,
  primary key (user_id, day)
);
create table private.live_sessions (
  session_id uuid primary key references public.sessions (id) on delete cascade,
  seen_at    timestamptz not null default now() -- letztes Lebenszeichen der Uhr
);
revoke all on private.device_codes, private.daily_steps, private.live_sessions from public, anon, authenticated;

-- 1) Codes verwalten (aus der App, angemeldet)
create function private.new_device_code(p_kind text) returns text
language plpgsql security definer set search_path = '' as
$$ declare
  me uuid := private.my_profile_id();
  code text := 'su' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if me is null then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into private.device_codes (user_id, kind, code_hash) values (me, p_kind, encode(sha256(convert_to(code, 'UTF8')), 'hex'))
    on conflict (user_id, kind) do update set code_hash = excluded.code_hash, created_at = now(), used_at = null;
  return code;
end $$;
create function private.devices() returns table (kind text, created_at timestamptz, used_at timestamptz)
language sql stable security definer set search_path = '' as
$$ select d.kind, d.created_at, d.used_at from private.device_codes d where d.user_id = private.my_profile_id() $$;
create function private.remove_device(p_kind text) returns void
language sql security definer set search_path = '' as
$$ delete from private.device_codes d where d.user_id = private.my_profile_id() and d.kind = p_kind $$;
create function public.new_device_code(p_kind text) returns text
language sql security invoker set search_path = '' as $$ select private.new_device_code(p_kind) $$;
create function public.devices() returns table (kind text, created_at timestamptz, used_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.devices() $$;
create function public.remove_device(p_kind text) returns void
language sql security invoker set search_path = '' as $$ select private.remove_device(p_kind) $$;
revoke all on function private.new_device_code(text), private.devices(), private.remove_device(text),
  public.new_device_code(text), public.devices(), public.remove_device(text) from public, anon;
grant execute on function private.new_device_code(text), private.devices(), private.remove_device(text),
  public.new_device_code(text), public.devices(), public.remove_device(text) to authenticated;

-- 2) Schritte: ab 20.000 entsteht ein Eintrag „20.000 Schritte“, aber nur an Tagen ohne anderes Training.
create function private.berlin_day(t timestamptz) returns date
language sql immutable set search_path = '' as $$ select (t at time zone 'Europe/Berlin')::date $$;

create function private.settle_steps(p_user uuid, p_day date) returns void
language plpgsql security definer set search_path = '' as
$$ declare
  d private.daily_steps;
  e public.sessions;
  other public.sessions;
  noon timestamptz := (p_day + time '12:00') at time zone 'Europe/Berlin';
begin
  select * into d from private.daily_steps where user_id = p_user and day = p_day for update;
  if d.user_id is null then return; end if;
  select * into e from public.sessions where id = d.entry_id and user_id = p_user;
  select * into other from public.sessions s where s.user_id = p_user and s.id is distinct from d.entry_id
    and s.started_at >= noon - interval '14 hours' and s.started_at < noon + interval '14 hours'
    and private.berlin_day(s.started_at) = p_day order by s.started_at limit 1;
  if other.id is not null then
    if e.id is null then return; end if;
    -- Kam das Training erst später dazu, zählt der Tag trotzdem nur einmal: unberührte Einträge verschwinden,
    -- solche mit Foto, Text, Kommentar oder Reaktion zählen mit dem Training zusammen.
    if e.photo_path is null and e.note is null and not (e.details ? 'title') and not (e.details ? 'with')
      and not exists (select 1 from public.comments c where c.session_id = e.id)
      and not exists (select 1 from public.reactions r where r.session_id = e.id) then
      update private.daily_steps set entry_id = null where user_id = p_user and day = p_day;
      delete from public.sessions where id = e.id;
    elsif coalesce(e.details ->> 'group', '') <> coalesce(other.details ->> 'group', other.id::text) then
      update public.sessions set details = details || jsonb_build_object('group', coalesce(other.details ->> 'group', other.id::text)) where id = e.id;
    end if;
  elsif e.id is not null then
    if e.sport = 'steps' and coalesce((e.details ->> 'steps')::int, 0) < d.steps then
      update public.sessions set details = details || jsonb_build_object('steps', d.steps) where id = e.id;
    end if;
  elsif d.entry_id is null and d.steps >= 20000 then
    insert into public.sessions (user_id, started_at, ended_at, sport, details)
      values (p_user, least(noon, now()), least(noon, now()), 'steps', jsonb_build_object('steps', d.steps, 'no_clock', true, 'auto', true))
      returning * into e;
    update private.daily_steps set entry_id = e.id where user_id = p_user and day = p_day;
  end if;
end $$;

-- Jedes neue, verschobene oder gelöschte Training prüft den Tag neu. Ein Fehler hier darf nie einen Check-in verhindern.
create function private.steps_on_session() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin
  if tg_op <> 'INSERT' and (tg_op = 'DELETE' or old.started_at <> new.started_at) then
    perform private.settle_steps(old.user_id, private.berlin_day(old.started_at));
  end if;
  if tg_op <> 'DELETE' then perform private.settle_steps(new.user_id, private.berlin_day(new.started_at)); end if;
  return null;
exception when others then raise warning 'steps: %', sqlerrm; return null;
end $$;
-- pg_trigger_depth: die Änderungen aus settle_steps selbst lösen nichts aus
create trigger steps_on_session after insert or delete or update of started_at on public.sessions
  for each row when (pg_trigger_depth() = 0) execute function private.steps_on_session();

-- 3) Laufende Trainings: ohne Lebenszeichen der Uhr endet das Training nach 15 Minuten, mit dem letzten Lebenszeichen als Ende
create function private.end_live(p_session uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as
$$ declare s public.sessions; begin
  select * into s from public.sessions where id = p_session and ended_at is null for update;
  delete from private.live_sessions where session_id = p_session;
  if s.id is null then return; end if;
  p_at := greatest(s.started_at, least(p_at, now()));
  if p_at - s.started_at < interval '5 minutes' and s.photo_path is null and s.note is null
    and not exists (select 1 from public.comments c where c.session_id = s.id) then
    delete from public.sessions where id = s.id; -- aus Versehen gestartet
  else
    update public.sessions set ended_at = p_at where id = s.id;
  end if;
end $$;
create function private.end_stale_live() returns void
language plpgsql security definer set search_path = '' as
$$ declare l private.live_sessions; begin
  for l in select * from private.live_sessions where seen_at < now() - interval '15 minutes' loop
    perform private.end_live(l.session_id, l.seen_at);
  end loop;
end $$;
-- Alle fünf Minuten aufräumen, wo es pg_cron gibt (Supabase)
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('end-stale-live', '*/5 * * * *', 'select private.end_stale_live()');
  end if;
end $$;

-- 4) Eingang für die Edge Function. Antwort: ok, code (unbekannt), input (Angaben falsch), busy
create function public.device_event(p_code text, p_event text, p_sport text default null, p_day date default null, p_steps int default null, p_ago int default 0)
returns text
language plpgsql security definer set search_path = '' as
$$ declare
  c private.device_codes;
  s public.sessions;
  today date := private.berlin_day(now());
  at timestamptz := now() - make_interval(secs => least(greatest(coalesce(p_ago, 0), 0), 86400));
begin
  update private.device_codes set used_at = now() where code_hash = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex') returning * into c;
  if c.user_id is null then return 'code'; end if;

  if c.kind = 'health' then
    if p_event is distinct from 'steps' or p_steps is null or p_steps not between 0 and 200000
      or p_day is null or p_day not between today - 7 and today then return 'input'; end if;
    insert into private.daily_steps as x (user_id, day, steps) values (c.user_id, p_day, p_steps)
      on conflict (user_id, day) do update set steps = greatest(x.steps, excluded.steps);
    perform private.settle_steps(c.user_id, p_day);
    return 'ok';
  end if;

  if p_event is null or p_event not in ('live', 'stop') then return 'input'; end if;
  perform private.end_stale_live();
  select * into s from public.sessions where user_id = c.user_id and ended_at is null for update;
  if p_event = 'stop' then -- beendet nur, was die Uhr gestartet hat
    if exists (select 1 from private.live_sessions where session_id = s.id) then perform private.end_live(s.id, at); end if;
  elsif s.id is not null then
    update private.live_sessions set seen_at = now() where session_id = s.id;
  else
    if p_sport is null or p_sport !~ '^[a-z]{1,20}$' then return 'input'; end if;
    if (select count(*) from public.sessions x where x.user_id = c.user_id and x.created_at > now() - interval '1 day') >= 30 then return 'busy'; end if;
    -- Kurz nach dem Beenden in der App ist es noch dasselbe Training
    if exists (select 1 from public.sessions x where x.user_id = c.user_id and x.details ? 'live' and x.ended_at > at) then return 'ok'; end if;
    insert into public.sessions (user_id, started_at, sport, details) values (c.user_id, at, p_sport, '{"live": "garmin"}') returning * into s;
    insert into private.live_sessions (session_id) values (s.id);
  end if;
  return 'ok';
end $$;
revoke all on function private.berlin_day(timestamptz), private.settle_steps(uuid, date), private.steps_on_session(), private.end_live(uuid, timestamptz),
  private.end_stale_live(), public.device_event(text, text, text, date, int, int) from public, anon, authenticated;
grant execute on function public.device_event(text, text, text, date, int, int) to service_role;
