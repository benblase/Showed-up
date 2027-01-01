-- Favoriten in der Sportauswahl: Sport-ids in Reihenfolge, null = noch nichts selbst gewählt
alter table public.profiles add column favorites jsonb
  constraint favorites_shape check (favorites is null or favorites::text ~ '^\["[a-z]{1,20}"(, "[a-z]{1,20}"){0,11}\]$');
grant update (favorites) on public.profiles to authenticated;
