-- Pillow talk, the Circle's chat (backend task 49b9211600; mobile 2026-10-24: /circle-chat over lib/bm/circle-chat.ts).
-- Each message is a shared position note (bm_position_notes, is_private = false) written with bm_position_save_note, so
-- the same words also show under that position in the Circle. While the chat is open the app reads the newest 150
-- (a poll every 5 s) and listens on a postgres_changes channel filtered by relationship_id.
--   1) Realtime: bm_position_notes joins supabase_realtime, so a partner's message arrives at once (until now only the
--      poll worked). RLS from 20261017120000 still decides who receives what: Realtime runs each subscriber's
--      members_read policy on the row, so a partner never receives the other's private notes; delete events carry only
--      the id.
--   2) The chat's read (relationship_id = ?, newest first) gets an index.
--   3) bm_position_save_note, re-created from 20261017120000 (live body checked identical to the repository first):
--      - the partner's inbox line reads like a chat: "<title> said something about <position> 💬", with the message
--        (first 300 characters) as the body. Still one item per position, re-raised by notify_upsert, never duplicated;
--        kind journal_position_note and item_type 'position' stay, so the Journal switch and routing are unchanged;
--      - replying on a position marks your own unread item for it read (you're in the conversation);
--      - a position holds up to 2000 notes (was 200), since a conversation reaches 200 quickly.
-- Additive: no data change, no grants change.
-- Rollback (new migration): alter publication supabase_realtime drop table public.bm_position_notes; drop index
-- public.bm_position_notes_relationship_id_created_at_idx; re-create bm_position_save_note from 20261017120000.

-- 1) Realtime (guarded, so a target that already publishes the table still applies).
do $$ begin
  if not exists(select 1 from pg_publication_tables
                where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bm_position_notes') then
    alter publication supabase_realtime add table public.bm_position_notes;
  end if;
end $$;

-- 2) The chat's read: the couple's newest notes first.
create index if not exists bm_position_notes_relationship_id_created_at_idx on public.bm_position_notes(relationship_id,created_at);

-- 3) Creates (note_id null) or edits the caller's own note. Private notes are visible only to their author.
create or replace function public.bm_position_save_note(note_id uuid, pos_id uuid, note_text text, private_note boolean default false)
returns public.bm_position_notes language plpgsql security definer set search_path='' as $$
declare m record; n public.bm_position_notes; b text:=btrim(coalesce(note_text,'')); priv boolean:=coalesce(private_note,false);
begin
  select * into m from bm_private.position_member();
  if char_length(b) not between 1 and 2000 then raise exception 'Notes must be 1–2000 characters' using errcode='22023'; end if;
  if note_id is null then
    if not exists(select 1 from public.bm_positions x where x.id=pos_id and (x.relationship_id is null or x.relationship_id=m.rid)) then
      raise exception 'Position not found' using errcode='42501';
    end if;
    perform bm_private.lock_relationship(m.rid);
    if (select count(*) from public.bm_position_notes x where x.relationship_id=m.rid and x.position_id=pos_id)>=2000 then
      raise exception 'This position already has 2000 notes' using errcode='22023';
    end if;
    insert into public.bm_position_notes(relationship_id,position_id,author_id,author_role,body,is_private)
    values(m.rid,pos_id,auth.uid(),m.my_role,b,priv) returning * into n;
    if not priv then
      perform bm_private.notify_upsert(m.rid,bm_private.live_partner(m.rid,auth.uid()),'journal_position_note','position',pos_id,
        bm_private.title_of(m.rid,m.my_role)||' said something about '
          ||coalesce((select x.name from public.bm_positions x where x.id=pos_id),'a position')||' 💬',
        case when char_length(b)>300 then left(b,299)||'…' else b end);
      update public.bm_notifications x set read_at=now()
      where x.user_id=auth.uid() and x.kind='journal_position_note' and x.item_type='position' and x.item_id=pos_id and x.read_at is null;
    end if;
  else
    update public.bm_position_notes x set body=b,is_private=priv,updated_at=now()
    where x.id=note_id and x.relationship_id=m.rid and x.author_id=auth.uid() returning * into n;
    if not found then raise exception 'You can only edit your own notes' using errcode='42501'; end if;
  end if;
  return n;
end $$;

notify pgrst, 'reload schema';
