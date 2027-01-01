-- Prüfregeln für Trainings und Fotospeicher. Nach setup.sql einspielen.

-- Zusatzangaben eines Trainings: nur bekannte Formen und begrenzte Größe, sonst bricht die Anzeige bei anderen
alter table public.sessions
  add constraint sport_id check (sport ~ '^[a-z]{1,20}$'),
  add constraint started_at_range check (started_at >= '2000-01-01 00:00+00' and started_at < '2100-01-01 00:00+00'),
  add constraint duration_max check (ended_at is null or ended_at - started_at <= interval '7 days'),
  add constraint photo_in_own_folder check (photo_path is null or photo_path ~ ('^' || user_id::text || '/[A-Za-z0-9_-]{1,80}\.jpg$')),
  add constraint details_shape check (
    jsonb_typeof(details) = 'object' and char_length(details::text) <= 4000
    and coalesce(jsonb_typeof(details -> 'title'), 'string') = 'string' and char_length(coalesce(details ->> 'title', '')) <= 60
    and coalesce(jsonb_typeof(details -> 'variant'), 'string') = 'string'
    and coalesce(jsonb_typeof(details -> 'group'), 'string') = 'string'
    and coalesce(jsonb_typeof(details -> 'no_clock'), 'boolean') = 'boolean'
    and coalesce(jsonb_typeof(details -> 'steps'), 'number') = 'number'
    and coalesce(jsonb_typeof(details -> 'distance_km'), 'number') = 'number'
    and coalesce(jsonb_typeof(details -> 'workout'), 'array') = 'array'
    and coalesce(jsonb_typeof(details -> 'with'), 'array') = 'array'
    and coalesce(jsonb_typeof(details -> 'with_ids'), 'array') = 'array'
    and not jsonb_path_exists(details, '$.workout[*] ? (@.type() != "string")')
    and not jsonb_path_exists(details, '$.with[*] ? (@.type() != "string")')
    and not jsonb_path_exists(details, '$.with_ids[*] ? (@.type() != "string" && @.type() != "null")'));

-- Fotos: nur einfache .jpg-Namen im eigenen Ordner, höchstens 2 MB und 60 Stück in 24 Stunden
create function private.may_upload(p_name text) returns boolean
language sql stable security definer set search_path = '' as
$$ select p_name ~ ('^' || (select private.my_profile_id())::text || '/[A-Za-z0-9_-]{1,80}\.jpg$')
   and (select count(*) from storage.objects o where o.bucket_id = 'checkins'
        and o.owner_id = (select auth.uid())::text and o.created_at > now() - interval '24 hours') < 60 $$;
revoke all on function private.may_upload(text) from public, anon;
grant execute on function private.may_upload(text) to authenticated;
alter policy "checkins_upload" on storage.objects with check (bucket_id = 'checkins' and (select private.may_upload(name)));
update storage.buckets set file_size_limit = 2097152 where id = 'checkins';
alter table public.profiles add constraint categories_size check (char_length(categories::text) <= 20000);
