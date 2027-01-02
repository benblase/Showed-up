-- Eigenes Konto löschen. Ablauf: close_account() schaltet es sofort ab, 30 Tage lang holt restore_account() es zurück,
-- danach löscht die Edge Function „purge-accounts“ erst die Fotos und dann über purge_account() alles andere.

alter table private.members add column closed_at timestamptz; -- gesetzt = abgeschaltet
create function private.purge_date(p_closed timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$ select p_closed + interval '720 hours' $$; -- 30 Tage

-- 1) Abgeschaltet heißt: kein Zugriff mehr (alle Regeln hängen an my_profile_id) und für niemanden sichtbar
create or replace function private.my_profile_id() returns uuid
language sql stable security definer set search_path = '' as
$$ select profile_id from private.members where user_id = (select auth.uid()) and closed_at is null $$;
create function private.is_closed(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.members where profile_id = p_id and closed_at is not null) $$;

create or replace function private.visible_profiles() returns setof uuid
language sql stable security definer set search_path = '' as
$$ with me as materialized (select private.my_profile_id() as id), friends as (
     select f.to_id as id from private.friendships f, me where f.from_id = me.id and f.status = 'accepted'
     union all select f.from_id from private.friendships f, me where f.to_id = me.id and f.status = 'accepted')
   select id from me where id is not null
   union all select id from friends where not private.is_closed(id) $$;

create or replace function private.people() returns table (id uuid, display_name text, relation text, since timestamptz)
language sql stable security definer set search_path = '' as
$$ with me as materialized (select private.my_profile_id() as id)
   select p.id, p.display_name,
     case when f.status = 'accepted' then 'friend'
          when f.from_id = me.id and f.status in ('pending', 'declined') then 'sent'
          when f.to_id = me.id and f.status = 'pending' then 'received'
          else 'none' end,
     case when f.status = 'pending' and f.to_id = me.id then f.created_at end
   from me
   join public.profiles p on p.id <> me.id
   left join private.friendships f
     on (f.from_id = me.id and f.to_id = p.id) or (f.to_id = me.id and f.from_id = p.id)
   where me.id is not null and not private.is_closed(p.id)
   order by lower(p.display_name) limit 1000 $$;

create or replace function private.ask_friend(p_id uuid) returns text
language plpgsql security definer set search_path = '' as
$$ declare
  me uuid := private.my_profile_id();
  f private.friendships;
begin
  if me is null or p_id is null or p_id = me or private.is_closed(p_id) or not exists (select 1 from public.profiles where id = p_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(least(me, p_id)::text || greatest(me, p_id)::text, 0));
  select * into f from private.friendships where (from_id = me and to_id = p_id) or (from_id = p_id and to_id = me) for update;
  if f.status = 'accepted' then return 'friend'; end if;
  if f.from_id = me and f.status in ('pending', 'declined') then return 'sent'; end if;
  if f.to_id = me and f.status = 'pending' then -- beide wollen: gleich verbunden
    update private.friendships set status = 'accepted', answered_at = now() where from_id = p_id and to_id = me;
    return 'friend';
  end if;
  if (select count(*) from private.friendships where from_id = me and status = 'pending') >= 50 then
    raise exception 'too many requests' using errcode = '54000';
  end if;
  if f.from_id is null then
    insert into private.friendships (from_id, to_id) values (me, p_id);
  else -- früher beendet oder von mir abgelehnt: neue Anfrage von mir
    update private.friendships set from_id = me, to_id = p_id, status = 'pending', created_at = now(), answered_at = null
      where from_id = f.from_id and to_id = f.to_id;
  end if;
  return 'sent';
end $$;

create or replace function private.popular_sports() returns setof text
language sql stable security definer set search_path = '' as
$$ select s.sport from public.sessions s
   where s.user_id <> (select private.my_profile_id()) and s.ended_at is not null and s.sport not in ('open', 'other')
     and (s.started_at >= private.history_start() or s.user_id not in (select private.founder_profiles()))
     and not exists (select 1 from private.members m where m.profile_id = s.user_id and m.closed_at is not null)
   group by s.sport having count(distinct s.user_id) >= 3
   order by count(distinct s.user_id) desc, count(*) desc, s.sport limit 12 $$;

create or replace function private.suggested_people() returns setof uuid
language sql stable security definer set search_path = '' as
$$ with me as materialized (select private.my_profile_id() as id)
   select p.id from me join public.profiles p on p.id <> me.id
   where me.id is not null and not private.is_closed(p.id) and not exists (select 1 from private.friendships f
     where f.status <> 'ended' and ((f.from_id = me.id and f.to_id = p.id) or (f.to_id = me.id and f.from_id = p.id)))
   order by (select count(*) from private.friendships f where f.status = 'accepted' and p.id in (f.from_id, f.to_id)) desc, p.created_at, p.id
   limit 5 $$;

-- 2) Für die App. closed_until: Tag der endgültigen Löschung, leer bei einem normalen Konto
create function private.closed_until() returns timestamptz
language sql stable security definer set search_path = '' as
$$ select private.purge_date(closed_at) from private.members where user_id = (select auth.uid()) $$;
create function private.close_account() returns timestamptz
language plpgsql security definer set search_path = '' as
$$ declare me uuid := private.my_profile_id(); begin
  if me is null then raise exception 'not allowed' using errcode = '42501'; end if;
  update private.members set closed_at = now() where profile_id = me;
  -- Geräte melden sich ohne Login: Codes (Uhr, Kurzbefehl) und Push-Adressen gehen gleich weg, sofern es sie schon gibt
  if to_regclass('private.device_codes') is not null then execute 'delete from private.device_codes where user_id = $1' using me; end if;
  if to_regclass('private.push_devices') is not null then execute 'delete from private.push_devices where user_id = $1' using me; end if;
  return private.closed_until();
end $$;
create function private.restore_account() returns void
language plpgsql security definer set search_path = '' as
$$ declare m private.members; begin
  select * into m from private.members where user_id = (select auth.uid()) for update;
  if m.closed_at is null or private.purge_date(m.closed_at) <= now() then raise exception 'not allowed' using errcode = '42501'; end if;
  -- Ein beim Abschalten laufendes Training endet mit dem Abschalten, sonst liefe es seit Tagen
  update public.sessions set ended_at = greatest(started_at, m.closed_at) where user_id = m.profile_id and ended_at is null;
  update private.members set closed_at = null where profile_id = m.profile_id;
end $$;
create function public.closed_until() returns timestamptz
language sql stable security invoker set search_path = '' as $$ select private.closed_until() $$;
create function public.close_account() returns timestamptz
language sql security invoker set search_path = '' as $$ select private.close_account() $$;
create function public.restore_account() returns void
language sql security invoker set search_path = '' as $$ select private.restore_account() $$;

-- 3) Endgültig löschen, nur für die Edge Function „purge-accounts“. Beide Funktionen kennen nur Konten, deren 30 Tage um sind.
-- Fotos: Supabase löscht Dateien nur über die Storage-Schnittstelle, darum hier die Liste.
create function public.accounts_to_purge() returns table (profile_id uuid, files text[])
language sql stable security definer set search_path = '' as
$$ select m.profile_id, array(select o.name from storage.objects o
     where o.bucket_id = 'checkins' and (storage.foldername(o.name))[1] = m.profile_id::text order by o.name limit 500)
   from private.members m where private.purge_date(m.closed_at) <= now() order by m.closed_at limit 20 $$;
-- true: alles weg. false: nicht fällig oder es liegen noch Fotos da.
create function public.purge_account(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as
$$ declare m private.members; begin
  select * into m from private.members where profile_id = p_id and private.purge_date(closed_at) <= now() for update;
  if m.profile_id is null or exists (select 1 from storage.objects o
    where o.bucket_id = 'checkins' and (storage.foldername(o.name))[1] = p_id::text) then return false; end if;
  -- „Mit dabei“ in Trainings von anderen: Name und ID dieser Person herausnehmen, das Training bleibt
  update public.sessions s set details = (s.details - 'with' - 'with_ids') || coalesce((
      select jsonb_build_object('with', jsonb_agg(w.name order by w.ord), 'with_ids', jsonb_agg(coalesce(s.details -> 'with_ids' -> (w.ord - 1)::int, 'null') order by w.ord))
      from jsonb_array_elements(s.details -> 'with') with ordinality w(name, ord)
      where s.details -> 'with_ids' ->> (w.ord - 1)::int is distinct from p_id::text having count(*) > 0), '{}')
    where s.user_id <> p_id and jsonb_typeof(s.details -> 'with') = 'array'
      and jsonb_typeof(s.details -> 'with_ids') = 'array' and s.details -> 'with_ids' ? p_id::text;
  delete from private.signups where profile_id = p_id or email = m.email;
  delete from private.photo_moves where split_part(old_path, '/', 1) = p_id::text or split_part(new_path, '/', 1) = p_id::text;
  delete from public.profiles where id = p_id; -- nimmt Trainings, Kommentare, Reaktionen, Freundschaften, Alter und Mitgliedschaft mit
  delete from auth.users where id = m.user_id;
  return true;
end $$;

revoke all on function private.purge_date(timestamptz), private.is_closed(uuid), private.closed_until(), private.close_account(), private.restore_account(),
  public.closed_until(), public.close_account(), public.restore_account(), public.accounts_to_purge(), public.purge_account(uuid) from public, anon, authenticated;
grant execute on function private.closed_until(), private.close_account(), private.restore_account(),
  public.closed_until(), public.close_account(), public.restore_account() to authenticated;
grant execute on function public.accounts_to_purge(), public.purge_account(uuid) to service_role;

-- 4) Jede Nacht nachsehen, wo es pg_cron gibt (Supabase). Der Aufruf enthält nichts, die Function holt sich alles selbst.
create function private.wake_purge() returns void
language plpgsql security definer set search_path = '' as
$$ begin
  if exists (select 1 from public.accounts_to_purge()) then
    perform net.http_post(url := 'https://mdfjicnpxykcghdzljuv.supabase.co/functions/v1/purge-accounts', body := '{}'::jsonb, timeout_milliseconds := 60000);
  end if;
end $$;
revoke all on function private.wake_purge() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    perform cron.schedule('purge-accounts', '17 2 * * *', 'select private.wake_purge()');
  end if;
end $$;
