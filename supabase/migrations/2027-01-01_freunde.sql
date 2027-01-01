-- Freunde und offene Registrierung. Ab hier sieht jede Person nur sich selbst und bestätigte Freunde.
-- Neue Datenbank: erst setup.sql, dann diese Datei.

-- 1) Freundschaften: ein Eintrag pro Paar, nur über die Funktionen unten änderbar
create table private.friendships (
  from_id     uuid not null references public.profiles (id) on delete cascade, -- hat angefragt
  to_id       uuid not null references public.profiles (id) on delete cascade, -- entscheidet
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'ended')),
  created_at  timestamptz not null default now(),
  answered_at timestamptz,
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create unique index friendships_pair_idx on private.friendships (least(from_id, to_id), greatest(from_id, to_id));
create index friendships_to_idx on private.friendships (to_id);
revoke all on private.friendships from public, anon, authenticated;

-- Wer bisher Mitglied war, sah sich gegenseitig: diese Paare bleiben verbunden
insert into private.friendships (from_id, to_id, status, answered_at)
select a.profile_id, b.profile_id, 'accepted', now()
from private.members a join private.members b on a.profile_id < b.profile_id;

-- 2) Wen darf ich sehen? Mich und bestätigte Freunde. Ohne Konto: niemanden.
create function private.visible_profiles() returns setof uuid
language sql stable security definer set search_path = '' as
$$ with me as materialized (select private.my_profile_id() as id)
   select id from me where id is not null
   union all select f.to_id from private.friendships f, me where f.from_id = me.id and f.status = 'accepted'
   union all select f.from_id from private.friendships f, me where f.to_id = me.id and f.status = 'accepted' $$;
revoke all on function private.visible_profiles() from public, anon;
grant execute on function private.visible_profiles() to authenticated;

alter policy "profiles_read" on public.profiles using (id in (select private.visible_profiles()));
alter policy "sessions_read" on public.sessions using (user_id in (select private.visible_profiles()));
-- Kommentare und Reaktionen: Session UND Verfasser müssen sichtbar sein (sessions filtert hier über die eigene Regel)
alter policy "reactions_read" on public.reactions
  using (user_id in (select private.visible_profiles()) and session_id in (select id from public.sessions));
alter policy "comments_read" on public.comments
  using (user_id in (select private.visible_profiles()) and session_id in (select id from public.sessions));
alter policy "reactions_insert_own" on public.reactions
  with check (user_id = (select private.my_profile_id()) and exists (select 1 from public.sessions s where s.id = session_id));
alter policy "comments_insert_own" on public.comments
  with check (user_id = (select private.my_profile_id()) and exists (select 1 from public.sessions s where s.id = session_id));
alter policy "checkins_read" on storage.objects
  using (bucket_id = 'checkins' and (storage.foldername(name))[1] in (select v::text from private.visible_profiles() v));

-- 3) Namen sind eindeutig, damit sich niemand als jemand anderes ausgeben kann
-- Erlaubt sind lateinische Buchstaben, Ziffern und wenige Zeichen: so sieht kein Name nur aus wie ein anderer.
create function private.name_ok(p_name text) returns boolean
language sql immutable set search_path = '' as
$$ select p_name ~ '^[A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff]([A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff .''_-]{0,28}[A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff.])?$' $$;
revoke all on function private.name_ok(text) from public, anon;
grant execute on function private.name_ok(text) to authenticated;
create unique index profiles_name_idx on public.profiles (lower(trim(display_name)));
alter table public.profiles add constraint profiles_name_clean
  check (private.name_ok(display_name));

-- 4) Personenliste und Anfragen
-- relation: friend, sent (von mir angefragt), received (wartet auf mich), none.
-- Eine abgelehnte Anfrage sieht für die anfragende Person weiter wie „angefragt“ aus.
create function private.people() returns table (id uuid, display_name text, relation text, since timestamptz)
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
   where me.id is not null
   order by lower(p.display_name) limit 1000 $$;

create function private.ask_friend(p_id uuid) returns text
language plpgsql security definer set search_path = '' as
$$ declare
  me uuid := private.my_profile_id();
  f private.friendships;
begin
  if me is null or p_id is null or p_id = me or not exists (select 1 from public.profiles where id = p_id) then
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

create function private.answer_friend(p_id uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as
$$ begin
  update private.friendships set status = case when p_accept then 'accepted' else 'declined' end, answered_at = now()
    where from_id = p_id and to_id = private.my_profile_id() and status = 'pending';
  if not found then raise exception 'request gone' using errcode = 'P0002'; end if;
  return case when p_accept then 'friend' else 'none' end;
end $$;

-- Freundschaft beenden oder eigene offene Anfrage zurückziehen
create function private.remove_friend(p_id uuid) returns void
language sql security definer set search_path = '' as
$$ update private.friendships set status = 'ended', answered_at = now()
   where (from_id = private.my_profile_id() and to_id = p_id and status in ('pending', 'accepted'))
      or (to_id = private.my_profile_id() and from_id = p_id and status = 'accepted') $$;

create function public.people() returns table (id uuid, display_name text, relation text, since timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.people() $$;
create function public.ask_friend(p_id uuid) returns text
language sql security invoker set search_path = '' as $$ select private.ask_friend(p_id) $$;
create function public.answer_friend(p_id uuid, p_accept boolean) returns text
language sql security invoker set search_path = '' as $$ select private.answer_friend(p_id, p_accept) $$;
create function public.remove_friend(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.remove_friend(p_id) $$;
revoke all on function private.people(), private.ask_friend(uuid), private.answer_friend(uuid, boolean), private.remove_friend(uuid),
  public.people(), public.ask_friend(uuid), public.answer_friend(uuid, boolean), public.remove_friend(uuid) from public, anon;
grant execute on function private.people(), private.ask_friend(uuid), private.answer_friend(uuid, boolean), private.remove_friend(uuid),
  public.people(), public.ask_friend(uuid), public.answer_friend(uuid, boolean), public.remove_friend(uuid) to authenticated;

-- 5) Registrierung: nur über die Edge Function „signup“, mit Schalter und Grenzen
create table private.settings (
  one         boolean primary key default true check (one),
  signup_open boolean not null default false
);
insert into private.settings default values;
create table private.signups (
  token        uuid primary key default gen_random_uuid(),
  email        text not null,
  display_name text not null,
  ip_hash      text,
  created_at   timestamptz not null default now(),
  profile_id   uuid references public.profiles (id) on delete set null, -- gesetzt, sobald das Konto steht
  told_at      timestamptz -- Ben hat davon erfahren
);
create index signups_created_idx on private.signups (created_at);
revoke all on private.settings, private.signups from public, anon, authenticated;

-- Freigabe für genau eine Registrierung, zwei Minuten gültig
create function public.open_signup(p_email text, p_name text, p_ip text)
returns table (status text, token uuid)
language plpgsql security definer set search_path = '' as
$$ declare
  v_email text := lower(trim(p_email));
  v_name  text := trim(p_name);
  v_ip    text := encode(sha256(convert_to(coalesce(p_ip, ''), 'UTF8')), 'hex');
  v_token uuid;
  v_state text := 'ok';
begin
  if not (select s.signup_open from private.settings s) then return query select 'closed', null::uuid; return; end if;
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return query select 'email', null::uuid; return; end if;
  if private.name_ok(v_name) is not true then return query select 'name', null::uuid; return; end if;
  perform pg_advisory_xact_lock(20270101);
  update private.signups s set ip_hash = null where s.ip_hash is not null and s.created_at < now() - interval '1 day';
  update private.signups s set email = '', display_name = '' where s.profile_id is null and s.email <> '' and s.created_at < now() - interval '1 day';
  if (select count(*) from private.signups s where s.ip_hash = v_ip and s.created_at > now() - interval '1 hour') >= 15
    or (select count(*) from private.signups s where s.created_at > now() - interval '1 day') >= 200
    or (select count(*) from private.signups s where s.profile_id is not null and s.created_at > now() - interval '1 day') >= 50
  then return query select 'busy', null::uuid; return; end if;
  if exists (select 1 from private.members m where m.email = v_email)
    or exists (select 1 from auth.users u where lower(u.email) = v_email) then v_state := 'taken';
  elsif exists (select 1 from public.profiles p where lower(trim(p.display_name)) = lower(v_name)) then v_state := 'name_taken';
  end if;
  insert into private.signups (email, display_name, ip_hash) values (v_email, v_name, v_ip) returning signups.token into v_token;
  return query select v_state, case when v_state = 'ok' then v_token end;
end $$;
revoke all on function public.open_signup(text, text, text) from public, anon, authenticated;
grant execute on function public.open_signup(text, text, text) to service_role;

-- Jedes neue Konto braucht eine gültige Freigabe, Profil und Mitgliedschaft entstehen hier
create function private.member_sign_up() returns trigger
language plpgsql security definer set search_path = '' as
$$ declare
  s private.signups;
  v_profile uuid;
begin
  select * into s from private.signups x
    where x.token::text = new.raw_user_meta_data->>'signup' and x.email = lower(new.email)
      and x.profile_id is null and x.created_at > now() - interval '2 minutes'
    for update;
  if s.token is null then raise exception 'signup not allowed' using errcode = '42501'; end if;
  insert into public.profiles (display_name) values (s.display_name) returning id into v_profile;
  insert into private.members (email, profile_id, user_id) values (s.email, v_profile, new.id);
  update private.signups x set profile_id = v_profile where x.token = s.token;
  return new;
end $$;
revoke all on function private.member_sign_up() from public, anon, authenticated;
create or replace trigger only_members_sign_up after insert on auth.users
  for each row execute function private.member_sign_up();

-- Der alte erste Login vergibt keine Passwörter mehr
revoke all on function public.claim_lookup(text), public.claim_finish(text, uuid) from service_role;

-- 6) „Mit dabei“ hängt an der Person, nicht am Namen: with_ids ist gleich lang wie with, null = kein Konto
update public.sessions s set details = s.details || jsonb_build_object('with_ids', (
  select jsonb_agg(p.id order by w.ord)
  from jsonb_array_elements_text(s.details->'with') with ordinality w(name, ord)
  left join public.profiles p on p.display_name = w.name and p.id <> s.user_id))
where jsonb_typeof(s.details->'with') = 'array' and jsonb_array_length(s.details->'with') > 0;
