-- Chat with a stranger (owner 2026-10-26: "Under Us › Together create a menu called Chat with a stranger, which is really
-- just a chat between husband and wife"). A role-play chat: the two partners talk as if they'd just met, each under a
-- stranger name they pick. It's its own thread, apart from Pillow talk (bm_position_notes), so nothing here shows in
-- the Circle.
--   1) public.bm_stranger_messages: one row per message. Members of an open relationship read their couple's rows
--      (members_read); nobody writes the table directly, only through the two functions below.
--   2) bm_stranger_send(message, stranger_name): posts as the caller under that stranger name (1–40 characters; empty
--      or null keeps the caller's last one, else "Stranger"). The partner gets one inbox item for the whole chat
--      (kind journal_stranger_message, item_type stranger_chat, item_id = relationship id), re-raised on each message
--      by notify_upsert and never duplicated. The heading never names the partner, to keep the game going.
--      kind journal_* keeps it under the existing "Journal" mute switch (bm_private.notification_category).
--      Sending marks the sender's own unread item for the chat read.
--   3) bm_stranger_delete(message_id): the author removes their own message.
--   4) Realtime: the table joins supabase_realtime; Realtime runs each subscriber's members_read policy on the row, so
--      only the couple receives it. The app reads by (relationship_id, created_at), which gets an index.
-- Account deletion: author_id is ON DELETE SET NULL and the table has no BEFORE triggers, so Auth's blanking goes
-- through; author_role keeps the message in the right ink.
-- Additive: a new table and new functions, no change to existing data or grants.
-- Rollback (new migration): alter publication supabase_realtime drop table public.bm_stranger_messages;
-- drop function public.bm_stranger_send(text,text), public.bm_stranger_delete(uuid);
-- delete from public.bm_notifications where kind='journal_stranger_message'; drop table public.bm_stranger_messages.

-- 1) Messages.
create table public.bm_stranger_messages (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null check (author_role in ('husband','wife')),
  alias text not null check (char_length(alias) between 1 and 40),
  body text not null check (char_length(body) between 1 and 2000),
  -- clock_timestamp(), so messages sent in one transaction still sort in the order they were sent.
  created_at timestamptz not null default clock_timestamp()
);

create index bm_stranger_messages_relationship_id_created_at_idx on public.bm_stranger_messages(relationship_id,created_at);

create index on public.bm_stranger_messages(author_id);

alter table public.bm_stranger_messages enable row level security;

revoke all on public.bm_stranger_messages from anon, authenticated;

grant select on public.bm_stranger_messages to authenticated;

create policy members_read on public.bm_stranger_messages for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

-- 2) Send a message as a stranger.
create function public.bm_stranger_send(message text, stranger_name text default null)
returns public.bm_stranger_messages language plpgsql security definer set search_path='' as $$
declare rid uuid; my_role text; partner uuid; n public.bm_stranger_messages;
  b text:=btrim(coalesce(message,'')); a text:=btrim(coalesce(stranger_name,''));
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  select m.relationship_id,m.role into rid,my_role from public.bm_members m where m.user_id=auth.uid();
  if rid is null or bm_private.role_in(rid) is null then
    raise exception 'Join your partner before chatting' using errcode='42501';
  end if;
  if char_length(b) not between 1 and 2000 then raise exception 'Messages must be 1–2000 characters' using errcode='22023'; end if;
  if char_length(a)>40 then raise exception 'Keep your stranger name to 40 characters' using errcode='22023'; end if;
  if a='' then
    select x.alias into a from public.bm_stranger_messages x
    where x.relationship_id=rid and x.author_id=auth.uid() order by x.created_at desc limit 1;
    a:=coalesce(a,'Stranger');
  end if;
  perform bm_private.lock_relationship(rid);
  insert into public.bm_stranger_messages(relationship_id,author_id,author_role,alias,body)
  values(rid,auth.uid(),my_role,a,b) returning * into n;
  partner:=bm_private.live_partner(rid,auth.uid());
  perform bm_private.notify_upsert(rid,partner,'journal_stranger_message','stranger_chat',rid,
    left(a,40)||' sent you a message 💬',
    case when char_length(b)>300 then left(b,299)||'…' else b end);
  update public.bm_notifications x set read_at=now()
  where x.user_id=auth.uid() and x.kind='journal_stranger_message' and x.item_type='stranger_chat' and x.item_id=rid and x.read_at is null;
  return n;
end $$;

-- 3) Remove one of your own messages.
create function public.bm_stranger_delete(message_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  delete from public.bm_stranger_messages x
  where x.id=message_id and x.author_id=auth.uid() and bm_private.role_in(x.relationship_id) is not null;
  if not found then raise exception 'You can only delete your own messages' using errcode='42501'; end if;
  return true;
end $$;

revoke all on function public.bm_stranger_send(text,text), public.bm_stranger_delete(uuid) from public, anon;

grant execute on function public.bm_stranger_send(text,text), public.bm_stranger_delete(uuid) to authenticated;

-- 4) Realtime (guarded, so a target that already publishes the table still applies).
do $$ begin
  if not exists(select 1 from pg_publication_tables
                where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bm_stranger_messages') then
    alter publication supabase_realtime add table public.bm_stranger_messages;
  end if;
end $$;

notify pgrst, 'reload schema';
