-- Jahresziel in aktiven Tagen, ein Wert pro Jahr: {"2027": 250}. Wie das Wochenziel für Freunde lesbar.
alter table public.profiles add column year_goals jsonb not null default '{}'::jsonb
  constraint year_goals_shape check (year_goals::text ~ '^\{("20[0-9]{2}": [1-9][0-9]{0,2}(, "20[0-9]{2}": [1-9][0-9]{0,2}){0,30})?\}$');
grant update (year_goals) on public.profiles to authenticated;
