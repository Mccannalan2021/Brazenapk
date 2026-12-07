-- Chat with a stranger: a first-open warning, and nothing of the chat outside it (owner 2026-10-26: "Make a warning when
-- opening for the first time: partners pick their nickname, nothing leaves this chat").
--   1) bm_stranger_chat_warning() -> boolean: true until the caller has acknowledged the warning in this couple. The app
--      calls it when the chat opens and shows the warning while it's true.
--      bm_stranger_chat_ack() -> true: the caller tapped "Got it". Per person and couple, on every device; closing the app
--      before tapping shows it again next time. Kept in a backend-only table.
--   2) bm_stranger_send, re-created from 20261026120000 with one change: the partner's inbox body no longer carries the
--      message, only "Open Chat with a stranger to read it.", so the words stay in the chat. (Pushes and emails were
--      already discreet; Scott doesn't read the chat or the inbox.) Inbox items already raised keep their old body
--      until the next message re-raises them.
-- Additive. Rollback (new migration): drop the two functions and bm_private.stranger_chat_warned; re-create
-- bm_stranger_send from 20261026120000.

-- 1) Who has seen the warning.
create table bm_private.stranger_chat_warned (
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  primary key (relationship_id, user_id)
);

revoke all on bm_private.stranger_chat_warned from public, anon, authenticated;

create function public.bm_stranger_chat_warning() returns boolean
language plpgsql stable security definer set search_path='' as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  select m.relationship_id into rid from public.bm_members m where m.user_id=auth.uid();
  if rid is null or bm_private.role_in(rid) is null then
    raise exception 'Join your partner before chatting' using errcode='42501';
  end if;
  return not exists(select 1 from bm_private.stranger_chat_warned w where w.relationship_id=rid and w.user_id=auth.uid());
end $$;

create function public.bm_stranger_chat_ack() returns boolean
language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  select m.relationship_id into rid from public.bm_members m where m.user_id=auth.uid();
  if rid is null or bm_private.role_in(rid) is null then
    raise exception 'Join your partner before chatting' using errcode='42501';
  end if;
  insert into bm_private.stranger_chat_warned(relationship_id,user_id) values(rid,auth.uid())
  on conflict (relationship_id,user_id) do nothing;
  return true;
end $$;

revoke all on function public.bm_stranger_chat_warning(), public.bm_stranger_chat_ack() from public, anon;

grant execute on function public.bm_stranger_chat_warning(), public.bm_stranger_chat_ack() to authenticated;

-- 2) Send a message as a stranger (20261026120000; the inbox body no longer quotes the message).
create or replace function public.bm_stranger_send(message text, stranger_name text default null)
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
    'Open Chat with a stranger to read it.');
  update public.bm_notifications x set read_at=now()
  where x.user_id=auth.uid() and x.kind='journal_stranger_message' and x.item_type='stranger_chat' and x.item_id=rid and x.read_at is null;
  return n;
end $$;

notify pgrst, 'reload schema';
