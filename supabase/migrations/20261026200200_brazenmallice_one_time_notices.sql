-- One-time notices (owner 2026-10-26: "give wife a pop up … make her hit I understand … only have that show up once").
--   1) public.bm_notices: a message for one partner that the app shows as a popup they can only close with its
--      button. Both partners read their couple's notices (the sender can see when it was acknowledged); nobody writes
--      the table directly, only through the functions below and backend migrations.
--   2) bm_notices_pending() -> the caller's unacknowledged notices in their open couple, oldest first (nothing when
--      they aren't paired). The app calls it when it opens and when it comes back to the front, and shows them one at
--      a time.
--   3) bm_notice_ack(notice_id) -> true: the caller tapped the button. Kept per person on the server, so it shows once
--      on every device; closing the app before tapping shows it again next time. Repeatable; the first tap's time is
--      kept.
--   4) The first notice: for each Wife whose role_title is "sadboi" (on development, the Wife renamed by
--      20261026200100; nobody elsewhere), from her Husband, titled "A message from <his title>": "I will change your
--      sex fantasy name to sadboi, but you're forgetting the game's mandate.." with the button "I understand".
-- Account deletion: recipient_id is ON DELETE CASCADE (her notices go with her account), author_id ON DELETE SET NULL;
-- no triggers. Additive.
-- Rollback (new migration): drop public.bm_notices_pending(), public.bm_notice_ack(uuid) and public.bm_notices.

-- 1) Notices.
create table public.bm_notices (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  title text not null default '' check (char_length(title) <= 120),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  button_label text not null default 'I understand' check (char_length(btrim(button_label)) between 1 and 40),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz
);

comment on table public.bm_notices is 'One-time notices: a popup for one partner until they tap its button. Written only by bm_notice_ack and backend migrations.';

create index bm_notices_recipient_id_created_at_idx on public.bm_notices(recipient_id, created_at);

create index on public.bm_notices(relationship_id);

create index on public.bm_notices(author_id);

alter table public.bm_notices enable row level security;

revoke all on public.bm_notices from public, anon, authenticated;

grant select on public.bm_notices to authenticated;

create policy members_read on public.bm_notices for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

-- 2) What the caller still has to acknowledge.
create function public.bm_notices_pending()
returns setof public.bm_notices language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid;
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if rid is null or bm_private.role_in(rid) is null then return; end if;
  return query select * from public.bm_notices x
    where x.relationship_id = rid and x.recipient_id = me and x.acknowledged_at is null
    order by x.created_at, x.id;
end $$;

-- 3) "I understand."
create function public.bm_notice_ack(notice_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  update public.bm_notices x set acknowledged_at = coalesce(x.acknowledged_at, now())
    where x.id = bm_notice_ack.notice_id and x.recipient_id = me and bm_private.role_in(x.relationship_id) is not null;
  if not found then raise exception 'That notice isn''t yours' using errcode = '42501'; end if;
  return true;
end $$;

revoke all on function public.bm_notices_pending(), public.bm_notice_ack(uuid) from public, anon;

grant execute on function public.bm_notices_pending(), public.bm_notice_ack(uuid) to authenticated;

-- 4) His message to her, once.
insert into public.bm_notices(relationship_id, recipient_id, author_id, title, body, button_label)
select w.relationship_id, w.user_id, bm_private.member_with_role(w.relationship_id, 'husband'),
  'A message from ' || bm_private.his_title(w.relationship_id),
  $n$I will change your sex fantasy name to sadboi, but you're forgetting the game's mandate..$n$,
  'I understand'
from public.bm_members w
join public.bm_relationships r on r.id = w.relationship_id and r.closed_at is null
join public.bm_intimacy_profiles p on p.user_id = w.user_id
where w.role = 'wife' and p.role_title = 'sadboi';

notify pgrst, 'reload schema';
