-- Push-Benachrichtigungen. Ablauf: Trigger -> private.pushes -> Edge Function "push" holt ab und verschickt.
-- Eine Benachrichtigung bekommt nur, wer den Inhalt auch in der App sieht (gleiche Regeln wie visible_profiles und sessions_read).
-- Ein Fehler hier darf nie einen Check-in, Kommentar oder eine Anfrage verhindern.
create extension if not exists pg_net with schema extensions;

-- 1) Was will ich bekommen? Ohne Zeile gilt alles als an, verschickt wird aber nur an angemeldete Geräte.
create table public.push_prefs (
  user_id   uuid primary key references public.profiles (id) on delete cascade,
  training  boolean not null default true, -- Check-in
  finished  boolean not null default true, -- Training beendet oder nachgetragen
  comments  boolean not null default true,
  reactions boolean not null default true,
  friends   boolean not null default true
);
alter table public.push_prefs enable row level security;
revoke all on public.push_prefs from anon, authenticated;
grant select, insert, update on public.push_prefs to authenticated;
create policy "push_prefs_own" on public.push_prefs for all to authenticated
  using (user_id = (select private.my_profile_id())) with check (user_id = (select private.my_profile_id()));

-- 2) Geräte: nur über die Funktionen unten erreichbar. Nur echte Push-Dienste, sonst könnte man den Server beliebige Adressen aufrufen lassen.
create table private.push_devices (
  endpoint   text primary key check (char_length(endpoint) <= 1000
    and endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/[!-~]+$'),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  p256dh     text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth       text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  seen_at    timestamptz not null default now()
);
create index push_devices_user_idx on private.push_devices (user_id);

-- 3) Schlüsselpaar: die Edge Function erzeugt es beim ersten Aufruf selbst. Der private Teil verlässt Supabase nie.
create table private.push_config (
  one         boolean primary key default true check (one),
  url         text not null,
  public_key  text,
  private_key text
);
insert into private.push_config (url) values ('https://mdfjicnpxykcghdzljuv.supabase.co/functions/v1/push');

-- 4) Ausgang: dient zugleich als Gedächtnis gegen doppelte Benachrichtigungen, nach zwei Tagen geleert
create table private.pushes (
  id         bigint generated always as identity primary key,
  to_id      uuid not null references public.profiles (id) on delete cascade,
  kind       text not null,
  actor_id   uuid not null references public.profiles (id) on delete cascade,
  ref        uuid not null,
  data       jsonb not null default '{}',
  created_at timestamptz not null default now(),
  taken_at   timestamptz,
  unique (to_id, kind, actor_id, ref)
);
create index pushes_actor_idx on private.pushes (actor_id);
create index pushes_open_idx on private.pushes (created_at) where taken_at is null;
revoke all on private.push_devices, private.push_config, private.pushes from public, anon, authenticated;

-- 5) Wer darf es wissen?
create function private.friends_of(p_id uuid) returns setof uuid
language sql stable security definer set search_path = '' as
$$ select to_id from private.friendships where from_id = p_id and status = 'accepted'
   union all select from_id from private.friendships where to_id = p_id and status = 'accepted' $$;
create function private.can_see(p_viewer uuid, s public.sessions) returns boolean
language sql stable security definer set search_path = '' as
$$ select p_viewer = s.user_id or (
     p_viewer in (select private.friends_of(s.user_id))
     and (s.started_at >= private.history_start()
       or p_viewer in (select private.founder_profiles()) or s.user_id not in (select private.founder_profiles()))) $$;

create function private.push_add(p_to uuid, p_pref text, p_kind text, p_actor uuid, p_ref uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as
$$ begin
  if p_to = p_actor or not exists (select 1 from private.push_devices where user_id = p_to) then return; end if;
  if (select (to_jsonb(x) ->> p_pref)::boolean from public.push_prefs x where x.user_id = p_to) is false then return; end if;
  insert into private.pushes (to_id, kind, actor_id, ref, data) values (p_to, p_kind, p_actor, p_ref, p_data) on conflict do nothing;
end $$;
-- Weckt die Edge Function nach dem Speichern. Der Aufruf enthält nichts, sie holt sich alles über push_take.
create function private.push_wake() returns void
language plpgsql security definer set search_path = '' as
$$ begin
  if exists (select 1 from private.pushes where taken_at is null and created_at > now() - interval '10 minutes') then
    perform net.http_post(url := (select url from private.push_config), body := '{}'::jsonb);
  end if;
  delete from private.pushes where created_at < now() - interval '2 days';
end $$;

-- 6) Anlässe
-- Training: beim Einchecken ('start') und wenn es fertig ist ('done'), beides getrennt abwählbar.
-- Nachgetragene Trainings melden sich einmal als 'done', und nur am selben Tag. Ältere nie.
-- Je Person höchstens ein 'start' und ein nachgetragenes 'done' in 30 Minuten. Das Beenden eines laufenden Trainings zählt dabei nicht mit.
create function private.push_on_session() returns trigger
language plpgsql security definer set search_path = '' as
$$ declare v uuid; v_kind text; v_live boolean := tg_op = 'UPDATE'; begin
  if new.details ? 'import' then return null; end if; -- aus Strava übernommen: steht auch nicht im Feed
  if new.ended_at is null then
    if new.started_at between now() - interval '3 hours' and now() + interval '5 minutes' then v_kind := 'start'; end if;
  elsif (new.started_at at time zone 'Europe/Berlin')::date = (now() at time zone 'Europe/Berlin')::date
    or (v_live and new.ended_at > now() - interval '3 hours') then v_kind := 'done';
  end if;
  if v_kind is null then return null; end if;
  for v in select private.friends_of(new.user_id) loop
    if private.can_see(v, new) and (v_live or not exists (select 1 from private.pushes p where p.to_id = v and p.actor_id = new.user_id
      and p.kind = v_kind and p.created_at > now() - interval '30 minutes')) then
      perform private.push_add(v, case v_kind when 'start' then 'training' else 'finished' end, v_kind, new.user_id, new.id,
        jsonb_build_object('sport', new.sport, 'minutes', round(extract(epoch from new.ended_at - new.started_at) / 60)));
    end if;
  end loop;
  perform private.push_wake();
  return null;
exception when others then raise warning 'push: %', sqlerrm; return null;
end $$;

-- Kommentar: an die Person, der das Training gehört, und an alle, die dort schon kommentiert haben
create function private.push_on_comment() returns trigger
language plpgsql security definer set search_path = '' as
$$ declare s public.sessions; v uuid; begin
  select * into s from public.sessions where id = new.session_id;
  for v in select s.user_id union select c.user_id from public.comments c where c.session_id = s.id loop
    if private.can_see(v, s) and v in (select private.friends_of(new.user_id)) then
      perform private.push_add(v, 'comments', 'comment', new.user_id, new.id,
        jsonb_build_object('body', new.body, 'mine', v = s.user_id, 'session', s.id));
    end if;
  end loop;
  perform private.push_wake();
  return null;
exception when others then raise warning 'push: %', sqlerrm; return null;
end $$;

-- Reaktion: eine Benachrichtigung je Person und Training, auch bei mehreren Emojis
create function private.push_on_reaction() returns trigger
language plpgsql security definer set search_path = '' as
$$ declare s public.sessions; begin
  select * into s from public.sessions where id = new.session_id;
  if s.user_id in (select private.friends_of(new.user_id)) then
    perform private.push_add(s.user_id, 'reactions', 'reaction', new.user_id, s.id,
      jsonb_build_object('emoji', new.emoji, 'sport', s.sport, 'day', (s.started_at at time zone 'Europe/Berlin')::date));
    perform private.push_wake();
  end if;
  return null;
exception when others then raise warning 'push: %', sqlerrm; return null;
end $$;

-- Anfrage und Annahme. Eine Ablehnung erfährt niemand, genau wie in der App.
create function private.push_on_friendship() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status <> 'pending') then
    perform private.push_add(new.to_id, 'friends', 'request', new.from_id, new.from_id, '{}');
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status = 'pending' then
    perform private.push_add(new.from_id, 'friends', 'accepted', new.to_id, new.to_id, '{}');
  else return null;
  end if;
  perform private.push_wake();
  return null;
exception when others then raise warning 'push: %', sqlerrm; return null;
end $$;

create trigger push_on_session after insert on public.sessions for each row execute function private.push_on_session();
create trigger push_on_session_end after update of ended_at on public.sessions for each row
  when (old.ended_at is null and new.ended_at is not null) execute function private.push_on_session();
create trigger push_on_comment after insert on public.comments for each row execute function private.push_on_comment();
create trigger push_on_reaction after insert on public.reactions for each row execute function private.push_on_reaction();
create trigger push_on_friendship after insert or update of status on private.friendships for each row execute function private.push_on_friendship();

-- 7) Für die App: Schlüssel holen, Gerät an- und abmelden
create function private.push_key() returns text
language sql stable security definer set search_path = '' as
$$ select public_key from private.push_config where private.my_profile_id() is not null $$;
-- Ein Gerät gehört immer der zuletzt angemeldeten Person; höchstens 10 Geräte je Person
create function private.push_register(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as
$$ declare me uuid := private.my_profile_id(); begin
  if me is null then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into private.push_devices (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, seen_at = now();
  delete from private.push_devices where user_id = me and endpoint not in
    (select d.endpoint from private.push_devices d where d.user_id = me order by d.endpoint = p_endpoint desc, d.seen_at desc limit 10);
end $$;
create function private.push_forget(p_endpoint text) returns void
language sql security definer set search_path = '' as
$$ delete from private.push_devices where endpoint = p_endpoint and user_id = private.my_profile_id() $$;
create function public.push_key() returns text
language sql stable security invoker set search_path = '' as $$ select private.push_key() $$;
create function public.push_register(p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security invoker set search_path = '' as $$ select private.push_register(p_endpoint, p_p256dh, p_auth) $$;
create function public.push_forget(p_endpoint text) returns void
language sql security invoker set search_path = '' as $$ select private.push_forget(p_endpoint) $$;

-- 8) Nur für die Edge Function "push"
create function public.push_keys(p_public text default null, p_private text default null)
returns table (public_key text, private_key text)
language plpgsql security definer set search_path = '' as
$$ begin
  if p_public is not null and p_private is not null then -- nur beim ersten Mal, danach bleibt das Paar bestehen
    update private.push_config c set public_key = p_public, private_key = p_private where c.private_key is null;
  end if;
  return query select c.public_key, c.private_key from private.push_config c where c.private_key is not null;
end $$;
-- Gibt jede Benachrichtigung genau einmal heraus und löscht dabei ihren Inhalt. Älter als 10 Minuten: verfällt.
create function public.push_take()
returns table (id bigint, kind text, actor_id uuid, actor text, ref uuid, data jsonb, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as
$$ declare r record; begin
  for r in select p.* from private.pushes p where p.taken_at is null order by p.id limit 200 for update skip locked loop
    update private.pushes p set taken_at = now(), data = '{}' where p.id = r.id;
    if r.created_at > now() - interval '10 minutes' then
      return query select r.id, r.kind, r.actor_id, a.display_name, r.ref, r.data, d.endpoint, d.p256dh, d.auth
        from private.push_devices d join public.profiles a on a.id = r.actor_id where d.user_id = r.to_id;
    end if;
  end loop;
end $$;
create function public.push_gone(p_endpoint text) returns void
language sql security definer set search_path = '' as $$ delete from private.push_devices where endpoint = p_endpoint $$;

revoke all on function private.friends_of(uuid), private.can_see(uuid, public.sessions), private.push_add(uuid, text, text, uuid, uuid, jsonb), private.push_wake(),
  private.push_on_session(), private.push_on_comment(), private.push_on_reaction(), private.push_on_friendship(),
  private.push_key(), private.push_register(text, text, text), private.push_forget(text),
  public.push_key(), public.push_register(text, text, text), public.push_forget(text),
  public.push_keys(text, text), public.push_take(), public.push_gone(text) from public, anon, authenticated;
grant execute on function private.push_key(), private.push_register(text, text, text), private.push_forget(text),
  public.push_key(), public.push_register(text, text, text), public.push_forget(text) to authenticated;
grant execute on function public.push_keys(text, text), public.push_take(), public.push_gone(text) to service_role;
