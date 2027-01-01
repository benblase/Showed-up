-- Freunde sehen von den beiden ersten Mitgliedern erst Einträge ab dem 31.12.2026 (deutsche Zeit), vorher galt der 25.12.
create function private.history_start() returns timestamptz
language sql immutable set search_path = '' as $$ select timestamptz '2026-12-30 23:00+00' $$;
revoke all on function private.history_start() from public, anon;
grant execute on function private.history_start() to authenticated;
alter policy "sessions_read" on public.sessions using (
  user_id in (select private.visible_profiles())
  and (started_at >= (select private.history_start()) or (select private.is_founder()) or user_id not in (select private.founder_profiles())));

-- Alte Foto-Links ungültig machen: betroffene Fotos bekommen neue Namen.
-- Die Edge Function kopiert, hängt photo_path um (nur wo noch der alte Pfad steht) und löscht danach die alte Datei.
create table private.photo_moves (
  old_path text primary key,
  new_path text not null unique,
  state    text not null default 'open' check (state in ('open', 'linked', 'gone', 'done'))
);
revoke all on private.photo_moves from public, anon, authenticated;
create function public.photo_moves_open(p_limit int) returns table (old_path text, new_path text, state text)
language sql stable security definer set search_path = '' as
$$ select m.old_path, m.new_path, m.state from private.photo_moves m where m.state <> 'done' order by m.old_path limit p_limit $$;
-- true: das Foto hängt jetzt am neuen Pfad. false: es wurde inzwischen gelöscht oder ersetzt.
create function public.photo_move_link(p_old text) returns boolean
language plpgsql security definer set search_path = '' as
$$ declare v_new text; begin
  select m.new_path into v_new from private.photo_moves m where m.old_path = p_old for update;
  if v_new is null then return false; end if;
  update public.sessions set photo_path = v_new where photo_path = p_old;
  update private.photo_moves m set state = case when exists (select 1 from public.sessions s where s.photo_path = v_new) then 'linked' else 'gone' end
    where m.old_path = p_old;
  return exists (select 1 from public.sessions s where s.photo_path = v_new);
end $$;
create function public.photo_move_done(p_old text) returns void
language sql security definer set search_path = '' as
$$ update private.photo_moves set state = 'done' where old_path = p_old and state in ('linked', 'gone') $$;
revoke all on function public.photo_moves_open(int), public.photo_move_link(text), public.photo_move_done(text) from public, anon, authenticated;
grant execute on function public.photo_moves_open(int), public.photo_move_link(text), public.photo_move_done(text) to service_role;
