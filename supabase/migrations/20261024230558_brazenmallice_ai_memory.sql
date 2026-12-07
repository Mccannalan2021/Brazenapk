-- The bots remember (owner 2026-10-24: "Make the bots remember and build a relationship with u").
-- Until now Scott and Isabel only knew the current conversation (kept on the device) plus the couple's data, so a fresh
-- conversation, or another phone, started from zero. Each person now has one private memory per bot:
--   bm_ai_memory (user_id, persona 'scott' | 'isabel'): the bot's own notes about that person (≤ 6000 chars), when they
--   first met, how many times they've talked and when they last did. bm-host reads it at the start of each chat or
--   advice turn and saves the bot's rewritten notes (and the visit) through bm_ai_memory_save with the CALLER's session.
-- Privacy: only the person can read their own memories (own_read); there are no direct writes; the partner can't see
-- them (they're the bot's notes about you, not shared data). bm_ai_memory_forget(persona) wipes one bot's memory of you
-- (null = both). Deleting the account removes them (on delete cascade).
-- Additive: one new table, three member RPCs. Rollback (new migration): drop the three functions and the table.

create table public.bm_ai_memory (
  user_id uuid not null references auth.users(id) on delete cascade,
  persona text not null check (persona in ('scott', 'isabel')),
  notes text not null default '' check (char_length(notes) <= 6000),
  chats integer not null default 0 check (chats >= 0),
  first_met_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, persona)
);

alter table public.bm_ai_memory enable row level security;

revoke all on public.bm_ai_memory from public, anon, authenticated;

grant select on public.bm_ai_memory to authenticated;

create policy own_read on public.bm_ai_memory for select to authenticated using (user_id = (select auth.uid()));

-- The caller's memory for one bot ({} before they've met). previous_seen_at is the visit before this one.
create function public.bm_ai_memory_get(persona text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('notes', m.notes, 'chats', m.chats, 'first_met_at', m.first_met_at,
      'last_seen_at', m.last_seen_at)
    from public.bm_ai_memory m where m.user_id = auth.uid() and m.persona = bm_ai_memory_get.persona), '{}'::jsonb)
$$;

-- Records a visit and, when notes is not null, replaces the notes (trimmed; '' keeps them). new_chat counts a new
-- conversation. Returns the row as bm_ai_memory_get does.
create function public.bm_ai_memory_save(persona text, notes text default null, new_chat boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n text := btrim(coalesce(notes, ''));
begin
  if uid is null then raise exception 'Please sign in again' using errcode = '42501'; end if;
  if persona is null or persona not in ('scott', 'isabel') then raise exception 'Unknown bot' using errcode = '22023'; end if;
  if char_length(n) > 6000 then n := left(n, 5999) || '…'; end if;
  insert into public.bm_ai_memory as m (user_id, persona, notes, chats)
  values (uid, bm_ai_memory_save.persona, n, case when new_chat then 1 else 0 end)
  on conflict on constraint bm_ai_memory_pkey do update set
    notes = case when n = '' then m.notes else n end,
    chats = m.chats + case when new_chat then 1 else 0 end,
    last_seen_at = now(),
    updated_at = case when n = '' or n = m.notes then m.updated_at else now() end;
  return public.bm_ai_memory_get(bm_ai_memory_save.persona);
end $$;

-- Wipes one bot's memory of the caller (null = both). Returns how many were removed.
create function public.bm_ai_memory_forget(persona text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare k integer;
begin
  if auth.uid() is null then raise exception 'Please sign in again' using errcode = '42501'; end if;
  delete from public.bm_ai_memory m where m.user_id = auth.uid()
    and (bm_ai_memory_forget.persona is null or m.persona = bm_ai_memory_forget.persona);
  get diagnostics k = row_count;
  return k;
end $$;

revoke all on function public.bm_ai_memory_get(text), public.bm_ai_memory_save(text, text, boolean),
  public.bm_ai_memory_forget(text) from public, anon;

grant execute on function public.bm_ai_memory_get(text), public.bm_ai_memory_save(text, text, boolean),
  public.bm_ai_memory_forget(text) to authenticated;
