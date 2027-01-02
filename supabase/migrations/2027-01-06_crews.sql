-- „Pauls Crew“: mit wem die eigenen Freunde befreundet sind, als { Profil-ID: [Profil-IDs] }.
-- Nur für bestätigte Freunde, Fremde bleiben außen vor. Offene, abgelehnte und beendete Anfragen tauchen nie auf.
-- Genannt wird nur, wer auch in der Personenliste steht (private.people()), dazu man selbst. Was dort ausgeblendet ist, fehlt auch hier.
create function private.crews() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as materialized (select private.my_profile_id() as id),
  listed as materialized (select p.id from private.people() p union all select me.id from me),
  pairs as (
    select f.from_id as owner, f.to_id as friend from private.friendships f where f.status = 'accepted'
    union all select f.to_id, f.from_id from private.friendships f where f.status = 'accepted'
  )
  select coalesce(jsonb_object_agg(c.owner, c.friends), '{}') from (
    select x.owner, jsonb_agg(x.friend) as friends from pairs x
    where x.owner in (select private.visible_profiles()) and x.owner <> (select id from me)
      and x.friend in (select id from listed)
    group by x.owner) c;
$$;
create function public.crews() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.crews() $$;
revoke all on function private.crews(), public.crews() from public, anon;
grant execute on function private.crews(), public.crews() to authenticated;
