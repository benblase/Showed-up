-- Alter: eigene Tabelle, weil Freunde die Profilzeile sehen. Lesen und schreiben kann es nur die Person selbst.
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
