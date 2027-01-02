-- Onboarding für neue Konten: erledigt oder nicht, Alter, Vorschläge für Sportarten und Crew

-- Leer = Onboarding steht noch aus. Alle Konten von vorher gelten als erledigt.
alter table public.profiles add column onboarded_at timestamptz default now();
alter table public.profiles alter column onboarded_at drop default;
grant update (onboarded_at) on public.profiles to authenticated;

-- Alter: eigene Tabelle, weil Freunde die Profilzeile sehen. Lesen und schreiben kann es nur die Person selbst.
-- Kann schon da sein: 2027-01-02_alter.sql (Einstellungen im Profil) legt dieselbe Tabelle an.
do $$ begin if to_regclass('public.personal') is null then
create table public.personal (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  age        smallint check (age between 1 and 120),
  age_at     date not null default current_date -- an diesem Tag war die Person so alt
);
alter table public.personal enable row level security;
revoke all on public.personal from anon, authenticated;
grant select, insert, update on public.personal to authenticated;
create policy "personal_read_own" on public.personal for select to authenticated using (profile_id = (select private.my_profile_id()));
create policy "personal_insert_own" on public.personal for insert to authenticated with check (profile_id = (select private.my_profile_id()));
create policy "personal_update_own" on public.personal for update to authenticated
  using (profile_id = (select private.my_profile_id())) with check (profile_id = (select private.my_profile_id()));
end if; end $$;

-- Vorschläge: nur die Sportarten, nach Beliebtheit. Erst ab drei anderen Personen, damit niemand auf Einzelne schließen kann:
-- wer fragt, zählt nicht mit, und Altes von Ben und Lena auch nicht (Grenze aus 2027-01-01_freunde_4_silvester.sql).
create function private.popular_sports() returns setof text
language sql stable security definer set search_path = '' as
$$ select s.sport from public.sessions s
   where s.user_id <> (select private.my_profile_id()) and s.ended_at is not null and s.sport not in ('open', 'other')
     and (s.started_at >= private.history_start() or s.user_id not in (select private.founder_profiles()))
   group by s.sport having count(distinct s.user_id) >= 3
   order by count(distinct s.user_id) desc, count(*) desc, s.sport limit 12 $$;
create function public.popular_sports() returns setof text
language sql stable security invoker set search_path = '' as $$ select * from private.popular_sports() $$;

-- Vorschläge für die Crew: höchstens fünf Personen ohne Verbindung zu mir, zuerst die mit den meisten Freunden.
-- Gibt nur ids aus. Namen und ids kennt jede angemeldete Person schon aus people().
create function private.suggested_people() returns setof uuid
language sql stable security definer set search_path = '' as
$$ with me as materialized (select private.my_profile_id() as id)
   select p.id from me join public.profiles p on p.id <> me.id
   where me.id is not null and not exists (select 1 from private.friendships f
     where f.status <> 'ended' and ((f.from_id = me.id and f.to_id = p.id) or (f.to_id = me.id and f.from_id = p.id)))
   order by (select count(*) from private.friendships f where f.status = 'accepted' and p.id in (f.from_id, f.to_id)) desc, p.created_at, p.id
   limit 5 $$;
create function public.suggested_people() returns setof uuid
language sql stable security invoker set search_path = '' as $$ select * from private.suggested_people() $$;

revoke all on function private.popular_sports(), public.popular_sports(), private.suggested_people(), public.suggested_people() from public, anon;
grant execute on function private.popular_sports(), public.popular_sports(), private.suggested_people(), public.suggested_people() to authenticated;
