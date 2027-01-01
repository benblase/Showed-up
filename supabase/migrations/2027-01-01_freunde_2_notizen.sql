-- Die Texte aus dem WhatsApp-Chat 2026 sehen nur die Mitglieder von damals, nicht spätere Freunde.
alter table private.members add column founder boolean not null default false;
update private.members set founder = true where user_id is not null;
create function private.is_founder() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.members where user_id = (select auth.uid()) and founder) $$;
revoke all on function private.is_founder() from public, anon;
grant execute on function private.is_founder() to authenticated;

create table public.private_notes (
  session_id uuid primary key references public.sessions (id) on delete cascade,
  note       text check (char_length(note) <= 280)
);
alter table public.private_notes enable row level security;
revoke all on public.private_notes from anon, authenticated;
grant select on public.private_notes to authenticated;
grant update (note) on public.private_notes to authenticated;
create policy "private_notes_read" on public.private_notes for select to authenticated
  using ((select private.is_founder()) and session_id in (select id from public.sessions));
create policy "private_notes_update_own" on public.private_notes for update to authenticated
  using (session_id in (select id from public.sessions where user_id = (select private.my_profile_id())))
  with check (session_id in (select id from public.sessions where user_id = (select private.my_profile_id())));

insert into public.private_notes (session_id, note)
select id, note from public.sessions where details ? 'no_clock' and note <> '';
update public.sessions set note = null where details ? 'no_clock' and note <> '';
