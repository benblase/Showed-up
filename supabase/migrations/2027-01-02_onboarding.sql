-- Onboarding für neue Konten: erledigt oder nicht, Alter, beliebte Sportarten

-- Leer = Onboarding steht noch aus. Alle Konten von vorher gelten als erledigt.
alter table public.profiles add column onboarded_at timestamptz default now();
alter table public.profiles alter column onboarded_at drop default;
grant update (onboarded_at) on public.profiles to authenticated;

-- Alter: eigene Tabelle, weil Freunde die Profilzeile sehen. Lesen und schreiben kann es nur die Person selbst.
create table public.personal (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  age        smallint check (age between 10 and 99),
  age_at     date not null default current_date -- an diesem Tag war die Person so alt
);
alter table public.personal enable row level security;
revoke all on public.personal from anon, authenticated;
grant select, insert, update on public.personal to authenticated;
create policy "personal_read_own" on public.personal for select to authenticated using (profile_id = (select private.my_profile_id()));
create policy "personal_insert_own" on public.personal for insert to authenticated with check (profile_id = (select private.my_profile_id()));
create policy "personal_update_own" on public.personal for update to authenticated
  using (profile_id = (select private.my_profile_id())) with check (profile_id = (select private.my_profile_id()));

-- Vorschläge: nur die Sportarten, nach Beliebtheit. Erst ab drei Personen, damit niemand auf Einzelne schließen kann.
create function private.popular_sports() returns setof text
language sql stable security definer set search_path = '' as
$$ select s.sport from public.sessions s
   where (select private.my_profile_id()) is not null and s.ended_at is not null and s.sport not in ('open', 'other')
   group by s.sport having count(distinct s.user_id) >= 3
   order by count(distinct s.user_id) desc, count(*) desc, s.sport limit 12 $$;
create function public.popular_sports() returns setof text
language sql stable security invoker set search_path = '' as $$ select * from private.popular_sports() $$;
revoke all on function private.popular_sports(), public.popular_sports() from public, anon;
grant execute on function private.popular_sports(), public.popular_sports() to authenticated;
