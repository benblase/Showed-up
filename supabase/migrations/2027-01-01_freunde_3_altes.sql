-- Alles vor dem 25.12.2026 (deutsche Zeit) von den beiden ersten Mitgliedern sehen nur diese beiden.
-- Kommentare, Reaktionen und private_notes folgen der Regel für sessions, Fotos ab hier auch.
create function private.founder_profiles() returns setof uuid
language sql stable security definer set search_path = '' as
$$ select profile_id from private.members where founder $$;
revoke all on function private.founder_profiles() from public, anon;
grant execute on function private.founder_profiles() to authenticated;

alter policy "sessions_read" on public.sessions using (
  user_id in (select private.visible_profiles())
  and (started_at >= '2026-12-24 23:00+00' or (select private.is_founder()) or user_id not in (select private.founder_profiles())));

-- Fotos: eigener Ordner, Profilbilder von Freunden und Fotos an sichtbaren Trainings (sessions filtert über die eigene Regel)
create index sessions_photo_path_idx on public.sessions (photo_path) where photo_path is not null;
alter policy "checkins_read" on storage.objects using (
  bucket_id = 'checkins' and (
    (storage.foldername(name))[1] = (select private.my_profile_id())::text
    or ((storage.foldername(name))[1] in (select v::text from private.visible_profiles() v)
      and (name ~ '^[^/]+/avatar-[0-9]+\.jpg$' or exists (select 1 from public.sessions s where s.photo_path = name)))));
