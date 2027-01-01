-- Showed Up · Datenbank-Setup für eine neue, leere Supabase-Datenbank (Stand 1.0, mit Login)

-- 1) Tabellen
create table public.profiles (
  id           uuid primary key default gen_random_uuid(),
  display_name text not null default 'Gymrat' check (char_length(display_name) between 1 and 30),
  weekly_goal  int  not null default 3 check (weekly_goal between 1 and 14),
  categories   jsonb not null default '{}'::jsonb check (jsonb_typeof(categories) = 'object'), -- umbenannte und gelöschte Kategorien je Sportart
  created_at   timestamptz not null default now()
);
create table public.sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  note        text check (char_length(note) <= 280),
  photo_path  text,
  created_at  timestamptz not null default now(),
  sport       text not null default 'gym' check (char_length(sport) <= 30),
  details     jsonb not null default '{}'::jsonb,
  constraint ended_after_start check (ended_at is null or ended_at >= started_at)
);
create index sessions_started_at_idx on public.sessions (started_at desc);
create unique index one_active_session on public.sessions (user_id) where ended_at is null;

-- 2) Freigegebene E-Mails (über die API nicht lesbar)
create schema private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create table private.members (
  email      text primary key check (email = lower(email)),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  user_id    uuid unique references auth.users (id) on delete set null
);
create function private.my_profile_id() returns uuid
language sql stable security definer set search_path = '' as
$$ select profile_id from private.members where user_id = (select auth.uid()) $$;
revoke all on function private.my_profile_id() from public, anon;
grant execute on function private.my_profile_id() to authenticated;
create function public.my_profile_id() returns uuid
language sql stable security invoker set search_path = '' as
$$ select private.my_profile_id() $$;
revoke all on function public.my_profile_id() from public, anon;
grant execute on function public.my_profile_id() to authenticated;

-- 3) Nur für die Edge Function "first-login"
create function public.claim_lookup(p_email text)
returns table (claimed boolean, existing_user uuid)
language sql stable security definer set search_path = '' as
$$ select m.user_id is not null, u.id
   from private.members m left join auth.users u on lower(u.email) = m.email
   where m.email = lower(trim(p_email)) $$;
create function public.claim_finish(p_email text, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as
$$ begin
  update private.members set user_id = p_user where email = lower(trim(p_email)) and user_id is null;
  return found;
end $$;
revoke all on function public.claim_lookup(text) from public, anon, authenticated;
revoke all on function public.claim_finish(text, uuid) from public, anon, authenticated;
grant execute on function public.claim_lookup(text) to service_role;
grant execute on function public.claim_finish(text, uuid) to service_role;

-- Registrieren können sich nur freigegebene E-Mails
create or replace function private.only_members_sign_up() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin
  if not exists (select 1 from private.members where email = lower(new.email)) then
    raise exception 'signup not allowed' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.only_members_sign_up() from public, anon, authenticated;
create trigger only_members_sign_up before insert on auth.users
  for each row execute function private.only_members_sign_up();

-- 4) Zugriffsregeln: Mitglieder sehen alles, ändern nur Eigenes
alter table public.profiles enable row level security;
alter table public.sessions enable row level security;
revoke all on public.profiles, public.sessions from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, weekly_goal, categories) on public.profiles to authenticated;
grant select, insert, update, delete on public.sessions to authenticated;
create policy "profiles_read" on public.profiles for select to authenticated using ((select private.my_profile_id()) is not null);
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (id = (select private.my_profile_id())) with check (id = (select private.my_profile_id()));
create policy "sessions_read" on public.sessions for select to authenticated using ((select private.my_profile_id()) is not null);
create policy "sessions_insert_own" on public.sessions for insert to authenticated with check (user_id = (select private.my_profile_id()));
create policy "sessions_update_own" on public.sessions for update to authenticated
  using (user_id = (select private.my_profile_id())) with check (user_id = (select private.my_profile_id()));
create policy "sessions_delete_own" on public.sessions for delete to authenticated using (user_id = (select private.my_profile_id()));

-- 4b) Reaktionen und Kommentare: Mitglieder sehen alles, schreiben und löschen nur Eigenes
create table public.reactions (
  session_id uuid not null references public.sessions (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (session_id, user_id, emoji)
);
create index reactions_user_id_idx on public.reactions (user_id);
create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) <= 500 and char_length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index comments_session_id_idx on public.comments (session_id);
create index comments_user_id_idx on public.comments (user_id);
alter table public.reactions enable row level security;
alter table public.comments enable row level security;
revoke all on public.reactions, public.comments from anon, authenticated;
grant select, delete on public.reactions, public.comments to authenticated;
grant insert (session_id, user_id, emoji) on public.reactions to authenticated;
grant insert (session_id, user_id, body) on public.comments to authenticated;
create policy "reactions_read" on public.reactions for select to authenticated using ((select private.my_profile_id()) is not null);
create policy "reactions_insert_own" on public.reactions for insert to authenticated with check (user_id = (select private.my_profile_id()));
create policy "reactions_delete_own" on public.reactions for delete to authenticated using (user_id = (select private.my_profile_id()));
create policy "comments_read" on public.comments for select to authenticated using ((select private.my_profile_id()) is not null);
create policy "comments_insert_own" on public.comments for insert to authenticated with check (user_id = (select private.my_profile_id()));
create policy "comments_delete_own" on public.comments for delete to authenticated using (user_id = (select private.my_profile_id()));

-- 5) Fotos: privater Speicher, ein Ordner pro Person
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checkins', 'checkins', false, 5242880, array['image/jpeg']);
create policy "checkins_read" on storage.objects for select to authenticated
  using (bucket_id = 'checkins' and (select private.my_profile_id()) is not null);
create policy "checkins_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'checkins' and (storage.foldername(name))[1] = (select private.my_profile_id())::text);
create policy "checkins_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'checkins' and (storage.foldername(name))[1] = (select private.my_profile_id())::text);
