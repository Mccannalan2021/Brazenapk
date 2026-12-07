-- Backend contract for BrazenMallice Mobile features that were waiting on the server:
-- capability flags, partner alerts with photo proof, permission photo proof, in-app partner
-- notifications, contraception plans, private Get Pregnant matching and the body media library.
-- Additive only. Rollback: drop the new RPCs/tables/policies/buckets in a later migration after
-- exporting their rows; the replaced functions keep their previous signatures and behaviour.

-- ---------------------------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------------------------
create function bm_private.uuid_shaped(v text) returns boolean language sql immutable set search_path='' as $$
  select coalesce(v ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
$$;

-- Versioned JSON note type, or null for ordinary love notes and malformed bodies.
create function bm_private.note_type(body text) returns text language plpgsql immutable set search_path='' as $$
begin
  if body is null or not pg_input_is_valid(body,'jsonb') then return null; end if;
  if jsonb_typeof(body::jsonb)<>'object' then return null; end if;
  return body::jsonb->>'type';
end $$;

create function bm_private.member_of(rid uuid, target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bm_members where relationship_id=rid and user_id=target)
$$;

-- ---------------------------------------------------------------------------------------------
-- Private photo proof for partner alerts and permission reports
-- Path: {relationship_id}/{author_id}/{note_id}/photo.{ext}; author-only insert, members read,
-- no client update or delete (proof is immutable once uploaded).
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
  ('bm-alert-proof','bm-alert-proof',false,10485760,array['image/jpeg','image/png','image/webp','image/heic','image/heif']),
  ('bm-permission-proof','bm-permission-proof',false,10485760,array['image/jpeg','image/png','image/webp','image/heic','image/heif']);

create function bm_private.photo_proof_uploadable(object_name text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=string_to_array(object_name,'/');
begin
  if coalesce(array_length(parts,1),0)<>4 or not bm_private.uuid_shaped(parts[1]) or not bm_private.uuid_shaped(parts[3])
    or parts[2] is distinct from auth.uid()::text or parts[4] !~ '^photo\.(jpg|png|webp|heic|heif)$' then return false; end if;
  return bm_private.role_in(parts[1]::uuid) is not null;
end $$;

create policy bm_photo_proof_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('bm-alert-proof','bm-permission-proof') and bm_private.photo_proof_uploadable(name));

create policy bm_photo_proof_read on storage.objects for select to authenticated
  using (bucket_id in ('bm-alert-proof','bm-permission-proof') and bm_private.proof_member(name));

-- Partner alerts are created only by bm_register_partner_alert and are immutable afterwards.
-- Legacy version 1 rows stay readable.
create function bm_private.note_alert_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' and bm_private.note_type(new.body)='partner-alert'
    and current_setting('bm.trusted_alert',true) is distinct from new.id::text then
    raise exception 'Share alerts from the Notify partner screen' using errcode='42501';
  end if;
  if tg_op='UPDATE' and new.body is distinct from old.body
    and 'partner-alert' in (bm_private.note_type(old.body),bm_private.note_type(new.body)) then
    raise exception 'Alerts cannot be edited' using errcode='42501';
  end if;
  return new;
end $$;

create trigger bm_note_alert_guard before insert or update on public.bm_notes for each row execute function bm_private.note_alert_guard();

create function public.bm_partner_alert_capabilities(relationship_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or bm_private.role_in(bm_partner_alert_capabilities.relationship_id) is null then
    raise exception 'Not authorized for this relationship' using errcode='42501';
  end if;
  -- Email stays off until a mail provider is configured for notify-partner.
  return jsonb_build_object(
    'email_available',false,
    'proof_available',exists(select 1 from storage.buckets where id='bm-alert-proof'),
    'permission_proof_available',exists(select 1 from storage.buckets where id='bm-permission-proof'));
end $$;

create function public.bm_register_partner_alert(relationship_id uuid, alert_id uuid, event text, description text, proof_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  rid uuid:=bm_register_partner_alert.relationship_id; aid uuid:=bm_register_partner_alert.alert_id;
  path text:=bm_register_partner_alert.proof_path; msg text:=trim(bm_register_partner_alert.description);
  existing public.bm_notes; label text; prefix text;
begin
  if auth.uid() is null or rid is null or aid is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  select * into existing from public.bm_notes n where n.id=aid;
  if found then
    -- Idempotent retry: never duplicate and never change the stored message or proof.
    if existing.author_id is distinct from auth.uid() or existing.relationship_id<>rid
      or bm_private.note_type(existing.body) is distinct from 'partner-alert' then
      raise exception 'This alert ID is already used' using errcode='22023';
    end if;
    return jsonb_build_object('alert_id',aid);
  end if;
  label:=case bm_register_partner_alert.event
    when 'masturbation' then 'I masturbated' when 'orgasm' then 'I just orgasmed'
    when 'touch' then 'I want to be touched' when 'cuddle' then 'I’d love a cuddle'
    when 'kiss' then 'I want a kiss' when 'miss_you' then 'I miss you'
    when 'thinking' then 'I’m thinking of you' when 'playful' then 'I’m feeling playful'
    when 'time' then 'I’d love some time together' when 'support' then 'I need reassurance'
    when 'aftercare' then 'I’d like some aftercare' when 'space' then 'I need a little space'
    when 'talk' then 'Can we talk?' when 'custom' then 'Something else' end;
  if label is null then raise exception 'Choose an update first' using errcode='22023'; end if;
  if msg is null or length(msg) not between 1 and 600 then raise exception 'Add a description up to 600 characters' using errcode='22023'; end if;
  prefix:=rid::text||'/'||auth.uid()::text||'/'||aid::text||'/photo.';
  if path is null or left(path,length(prefix))<>prefix or substr(path,length(prefix)+1) not in ('jpg','png','webp','heic','heif') then
    raise exception 'Invalid proof location' using errcode='22023';
  end if;
  if not exists(select 1 from storage.objects o where o.bucket_id='bm-alert-proof' and o.name=path and o.owner_id=auth.uid()::text) then
    raise exception 'Upload the photo before sharing your alert' using errcode='22023';
  end if;
  perform set_config('bm.trusted_alert',aid::text,true);
  insert into public.bm_notes(id,relationship_id,author_id,title,body) values(aid,rid,auth.uid(),label,
    jsonb_build_object('type','partner-alert','version',2,'event',bm_register_partner_alert.event,'message',msg,'notes','','proof',jsonb_build_object('path',path))::text);
  perform set_config('bm.trusted_alert','',true);
  return jsonb_build_object('alert_id',aid);
end $$;

-- In-app notification for one alert or permission step, called through notify-partner with the
-- caller's session. The recipient is always the other active member, never client-supplied.
-- UNIQUE(user_id,kind,item_type,item_id) on bm_notifications makes retries no-ops.
create function public.bm_notify_partner(note_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.bm_notes; kind text; recipient uuid; itype text; heading text;
begin
  select * into n from public.bm_notes where id=bm_notify_partner.note_id;
  if not found or auth.uid() is null or n.author_id is distinct from auth.uid() then
    raise exception 'Not authorized for this note' using errcode='42501';
  end if;
  perform bm_private.lock_relationship(n.relationship_id);
  if bm_private.role_in(n.relationship_id) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  kind:=bm_private.note_type(n.body);
  if kind='partner-alert' then
    if n.body::jsonb->>'version' is distinct from '2' or jsonb_typeof(n.body::jsonb->'proof'->'path') is distinct from 'string' then
      raise exception 'Only alerts with photo proof can be sent' using errcode='22023';
    end if;
    itype:='partner_alert'; heading:='Your partner shared a private update';
  elsif kind in ('permission-request','permission-answer','permission-report') then
    itype:='permission';
    heading:=case kind when 'permission-request' then 'Your partner is asking permission'
      when 'permission-answer' then 'Your partner answered your request' else 'Your partner sent proof' end;
  else
    raise exception 'This note cannot be sent as a notification' using errcode='22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id=n.relationship_id and m.user_id<>auth.uid();
  if recipient is null then raise exception 'Your partner has not joined yet' using errcode='22023'; end if;
  perform bm_private.notify(n.relationship_id,recipient,'partner_alert',itype,n.id,heading);
  return jsonb_build_object('logged',true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Contraception plan: the Wife proposes, the Husband approves or requests changes with feedback.
-- One current proposal per relationship; each new proposal bumps its revision. RPC-only writes.
-- ---------------------------------------------------------------------------------------------
create function bm_private.valid_contraception_methods(m text[]) returns boolean language sql immutable set search_path='' as $$
  select m is not null and coalesce(cardinality(m),0) between 1 and 18
    and not exists(select 1 from unnest(m) x where x is null or x not in ('external_condom','internal_condom','combined_pill',
      'progestogen_pill','patch','ring','injection','implant','hormonal_iud','copper_iud','diaphragm_cap','sponge','spermicide',
      'sterilisation','fertility_awareness','withdrawal','none','other'))
    and (select count(distinct x) from unnest(m) x)=cardinality(m)
    and (not ('none'=any(m)) or cardinality(m)=1)
$$;

create table public.bm_contraception_proposals (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null unique references public.bm_relationships(id),
  proposed_by uuid references auth.users(id) on delete set null,
  revision integer not null default 1 check (revision>=1),
  methods text[] not null check (bm_private.valid_contraception_methods(methods)),
  note text not null default '' check (length(note)<=600),
  status text not null default 'pending' check (status in ('pending','approved','changes_requested')),
  feedback text not null default '' check (length(feedback)<=600),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

alter table public.bm_contraception_proposals enable row level security;

revoke all on public.bm_contraception_proposals from anon, authenticated;

grant select on public.bm_contraception_proposals to authenticated;

create policy members_read on public.bm_contraception_proposals for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

create function bm_private.contraception_state(rid uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('proposal',(select jsonb_build_object('id',p.id,'revision',p.revision,'methods',to_jsonb(p.methods),
    'note',p.note,'status',p.status,'feedback',p.feedback,'submitted_at',p.submitted_at,'reviewed_at',p.reviewed_at)
    from public.bm_contraception_proposals p where p.relationship_id=rid))
$$;

create function public.bm_contraception_status(relationship_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or bm_private.role_in(bm_contraception_status.relationship_id) is null then
    raise exception 'Not authorized for this relationship' using errcode='42501';
  end if;
  return bm_private.contraception_state(bm_contraception_status.relationship_id);
end $$;

create function public.bm_propose_contraception(relationship_id uuid, methods text[], note text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rid uuid:=bm_propose_contraception.relationship_id; body text:=coalesce(trim(bm_propose_contraception.note),'');
  p public.bm_contraception_proposals; husband uuid;
begin
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  if not bm_private.valid_contraception_methods(bm_propose_contraception.methods) then
    raise exception 'Choose valid methods; winging it cannot be combined with other methods' using errcode='22023';
  end if;
  if length(body)>600 then raise exception 'Keep your note under 600 characters' using errcode='22023'; end if;
  update public.bm_contraception_proposals c set revision=c.revision+1,methods=bm_propose_contraception.methods,note=body,status='pending',
    feedback='',submitted_at=now(),reviewed_at=null,reviewed_by=null,proposed_by=auth.uid()
    where c.relationship_id=rid returning * into p;
  if not found then
    insert into public.bm_contraception_proposals(relationship_id,proposed_by,methods,note)
      values(rid,auth.uid(),bm_propose_contraception.methods,body) returning * into p;
  end if;
  select m.user_id into husband from public.bm_members m where m.relationship_id=rid and m.role='husband';
  perform bm_private.notify_upsert(rid,husband,'contraception_submitted','contraception',p.id,'Contraception plan to review','Revision '||p.revision);
  return bm_private.contraception_state(rid);
end $$;

create function public.bm_review_contraception(relationship_id uuid, proposal_id uuid, revision integer, approved boolean, feedback text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rid uuid:=bm_review_contraception.relationship_id; reply text:=trim(bm_review_contraception.feedback);
  decision text; p public.bm_contraception_proposals;
begin
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'husband');
  if bm_review_contraception.approved is null then raise exception 'Choose approve or request changes' using errcode='22023'; end if;
  if reply is null or length(reply) not between 1 and 600 then raise exception 'Feedback is required (up to 600 characters)' using errcode='22023'; end if;
  decision:=case when bm_review_contraception.approved then 'approved' else 'changes_requested' end;
  select * into p from public.bm_contraception_proposals c where c.relationship_id=rid for update;
  if not found or p.id<>bm_review_contraception.proposal_id or p.revision<>bm_review_contraception.revision then
    raise exception 'This proposal changed. Refresh before reviewing' using errcode='22023';
  end if;
  if p.status<>'pending' then
    -- A retried identical review is a no-op; a different second review is rejected.
    if p.status=decision and p.feedback=reply then return bm_private.contraception_state(rid); end if;
    raise exception 'This proposal was already reviewed' using errcode='22023';
  end if;
  update public.bm_contraception_proposals set status=decision,feedback=reply,reviewed_at=now(),reviewed_by=auth.uid() where id=p.id returning * into p;
  perform bm_private.notify_upsert(rid,p.proposed_by,'contraception_reviewed','contraception',p.id,
    case decision when 'approved' then 'Contraception plan approved' else 'Changes requested to your contraception plan' end,reply);
  update public.bm_notifications set read_at=coalesce(read_at,now())
    where user_id=auth.uid() and kind='contraception_submitted' and item_type='contraception' and item_id=p.id;
  return bm_private.contraception_state(rid);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Get Pregnant: each partner's choice stays hidden until both choose it. No client table access.
-- ---------------------------------------------------------------------------------------------
create table public.bm_pregnancy_choices (
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  selected_at timestamptz not null default now(),
  primary key (relationship_id,user_id)
);

create table public.bm_pregnancy_plans (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  husband_id uuid references auth.users(id) on delete set null,
  wife_id uuid references auth.users(id) on delete set null,
  matched_at timestamptz not null default now(),
  closed_at timestamptz
);

create unique index bm_pregnancy_plans_open on public.bm_pregnancy_plans(relationship_id) where closed_at is null;

create index on public.bm_pregnancy_choices(user_id);

alter table public.bm_pregnancy_choices enable row level security;

alter table public.bm_pregnancy_plans enable row level security;

revoke all on public.bm_pregnancy_choices, public.bm_pregnancy_plans from anon, authenticated;

-- Explicit deny documents that only the RPCs below may read or write these rows.
create policy no_client_access on public.bm_pregnancy_choices for all to authenticated using (false) with check (false);

create policy no_client_access on public.bm_pregnancy_plans for all to authenticated using (false) with check (false);

create function bm_private.pregnancy_state(rid uuid) returns jsonb language sql stable security definer set search_path='' as $$
  with mine as (select exists(select 1 from public.bm_pregnancy_choices c where c.relationship_id=rid and c.user_id=auth.uid()) as selected),
  plan as (select p.id,p.matched_at from public.bm_pregnancy_plans p where p.relationship_id=rid and p.closed_at is null)
  select jsonb_build_object('selected',mine.selected,
    'matched',mine.selected and exists(select 1 from plan),
    'matched_at',case when mine.selected then (select matched_at from plan) end,
    'plan_id',case when mine.selected then (select id from plan) end)
  from mine
$$;

create function public.bm_pregnancy_status(relationship_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or bm_private.role_in(bm_pregnancy_status.relationship_id) is null then
    raise exception 'Not authorized for this relationship' using errcode='42501';
  end if;
  return bm_private.pregnancy_state(bm_pregnancy_status.relationship_id);
end $$;

create function public.bm_set_pregnancy_choice(relationship_id uuid, selected boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rid uuid:=bm_set_pregnancy_choice.relationship_id; husband uuid; wife uuid; plan_id uuid;
  message text:='You both selected Get Pregnant. Talk together about next steps.';
begin
  -- The relationship lock serializes concurrent taps so a match creates exactly one plan.
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  if bm_set_pregnancy_choice.selected is null then raise exception 'Choose yes or no' using errcode='22023'; end if;
  if bm_set_pregnancy_choice.selected then
    insert into public.bm_pregnancy_choices(relationship_id,user_id) values(rid,auth.uid()) on conflict do nothing;
    select m.user_id into husband from public.bm_members m where m.relationship_id=rid and m.role='husband';
    select m.user_id into wife from public.bm_members m where m.relationship_id=rid and m.role='wife';
    if husband is not null and wife is not null
      and (select count(*) from public.bm_pregnancy_choices c where c.relationship_id=rid and c.user_id in (husband,wife))=2
      and not exists(select 1 from public.bm_pregnancy_plans p where p.relationship_id=rid and p.closed_at is null) then
      insert into public.bm_pregnancy_plans(relationship_id,husband_id,wife_id) values(rid,husband,wife) returning id into plan_id;
      perform bm_private.notify_upsert(rid,husband,'pregnancy_match','pregnancy',plan_id,'Get Pregnant request',message);
      perform bm_private.notify_upsert(rid,wife,'pregnancy_match','pregnancy',plan_id,'Get Pregnant task',message);
    end if;
  else
    -- Withdrawal closes the plan without recording or revealing who withdrew.
    delete from public.bm_pregnancy_choices c where c.relationship_id=rid and c.user_id=auth.uid();
    update public.bm_pregnancy_plans p set closed_at=now() where p.relationship_id=rid and p.closed_at is null;
  end if;
  return bm_private.pregnancy_state(rid);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Body media library. Path: {relationship_id}/{subject_id}/{uploader_id}/{uuid}.{ext}
-- Both active members read rows and (via signed URLs) objects; the uploader inserts and deletes.
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bm-body-media','bm-body-media',false,52428800,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm']);

create table public.bm_body_media (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  subject_id uuid not null references auth.users(id) on delete cascade,
  uploader_id uuid not null references auth.users(id) on delete cascade,
  body_part text not null check (length(trim(body_part)) between 1 and 80),
  caption text not null default '' check (length(caption)<=600),
  storage_path text not null unique check (length(storage_path)<=300),
  media_type text not null check (media_type in ('photo','video')),
  created_at timestamptz not null default now()
);

create index on public.bm_body_media(relationship_id,subject_id,body_part,created_at desc);

create index on public.bm_body_media(uploader_id);

create function bm_private.body_media_uploadable(object_name text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=string_to_array(object_name,'/');
begin
  if coalesce(array_length(parts,1),0)<>4 or not bm_private.uuid_shaped(parts[1]) or not bm_private.uuid_shaped(parts[2])
    or parts[3] is distinct from auth.uid()::text
    or parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic|heif|mp4|mov|webm)$' then return false; end if;
  return bm_private.role_in(parts[1]::uuid) is not null and bm_private.member_of(parts[1]::uuid,parts[2]::uuid);
end $$;

-- Objects are readable only while an accessible metadata row references them.
create function bm_private.body_media_readable(object_name text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bm_body_media m where m.storage_path=object_name and bm_private.role_in(m.relationship_id) is not null)
$$;

create function bm_private.body_media_referenced(object_name text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bm_body_media m where m.storage_path=object_name)
$$;

create policy bm_body_media_insert on storage.objects for insert to authenticated
  with check (bucket_id='bm-body-media' and bm_private.body_media_uploadable(name));

create policy bm_body_media_read on storage.objects for select to authenticated
  using (bucket_id='bm-body-media' and bm_private.body_media_readable(name));

-- Uploader may remove a failed upload or an object whose row was deleted.
create policy bm_body_media_delete on storage.objects for delete to authenticated
  using (bucket_id='bm-body-media' and owner_id=(select auth.uid())::text and not bm_private.body_media_referenced(name));

create function bm_private.body_media_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare prefix text; mime text;
begin
  if bm_private.role_in(new.relationship_id) is null or new.uploader_id is distinct from auth.uid()
    or not bm_private.member_of(new.relationship_id,new.subject_id) then
    raise exception 'Not authorized to add media here' using errcode='42501';
  end if;
  prefix:=new.relationship_id::text||'/'||new.subject_id::text||'/'||new.uploader_id::text||'/';
  if left(new.storage_path,length(prefix))<>prefix or not bm_private.body_media_uploadable(new.storage_path) then
    raise exception 'Media location does not match this item' using errcode='22023';
  end if;
  select o.metadata->>'mimetype' into mime from storage.objects o
    where o.bucket_id='bm-body-media' and o.name=new.storage_path and o.owner_id=auth.uid()::text;
  if not found then raise exception 'Upload the media before adding it' using errcode='22023'; end if;
  if mime is null or mime not like (case new.media_type when 'photo' then 'image/%' else 'video/%' end) then
    raise exception 'The file does not match the selected media type' using errcode='22023';
  end if;
  new.body_part:=trim(new.body_part); new.caption:=trim(new.caption); new.created_at:=now();
  return new;
end $$;

create trigger bm_body_media_guard before insert on public.bm_body_media for each row execute function bm_private.body_media_guard();

alter table public.bm_body_media enable row level security;

revoke all on public.bm_body_media from anon, authenticated;

grant select on public.bm_body_media to authenticated;

grant insert(relationship_id,subject_id,uploader_id,body_part,caption,storage_path,media_type) on public.bm_body_media to authenticated;

create policy members_read on public.bm_body_media for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

create policy uploader_insert on public.bm_body_media for insert to authenticated
  with check (uploader_id=(select auth.uid()) and bm_private.role_in(relationship_id) is not null);

-- Removes the metadata row; the object then becomes unreadable and the uploader may remove it
-- through the Storage API (SQL cannot delete Storage files). Account deletion also removes it.
create function public.bm_delete_body_media(media_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare m public.bm_body_media;
begin
  select * into m from public.bm_body_media where id=bm_delete_body_media.media_id;
  if not found then return; end if;
  if auth.uid() is null or m.uploader_id is distinct from auth.uid() then raise exception 'Only the uploader can delete this media' using errcode='42501'; end if;
  delete from public.bm_body_media where id=m.id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Lifecycle: leaving clears private pregnancy choices and closes any plan; account deletion also
-- removes alert/permission proof and body media the user uploaded or that depicts them.
-- ---------------------------------------------------------------------------------------------
create or replace function public.bm_leave_relationship() returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  select relationship_id into rid from public.bm_members where user_id=auth.uid();
  if rid is null then return jsonb_build_object('left',true); end if;
  perform bm_private.lock_relationship(rid);
  perform bm_private.emit(rid,'relationship_closed','relationship',rid);
  update public.bm_relationships set closed_at=now() where id=rid;
  update public.bm_partner_codes set used_at=coalesce(used_at,now()) where relationship_id=rid;
  delete from public.bm_pregnancy_choices where relationship_id=rid;
  update public.bm_pregnancy_plans set closed_at=now() where relationship_id=rid and closed_at is null;
  delete from public.bm_members where relationship_id=rid;
  return jsonb_build_object('left',true,'shared_data_access','revoked_for_both','points','retained_in_closed_relationship');
end $$;

create or replace function public.bm_owned_storage_objects(target uuid) returns table(bucket_id text, name text)
language sql stable security definer set search_path='' as $$
  select o.bucket_id,o.name from storage.objects o
  where o.owner_id=target::text and o.bucket_id in ('bm-avatars','bm-penance-proof','bm-alert-proof','bm-permission-proof','bm-body-media')
  union
  select o.bucket_id,o.name from storage.objects o join public.bm_body_media m on m.storage_path=o.name
  where o.bucket_id='bm-body-media' and m.subject_id=target
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges: new functions default to PUBLIC execute, so set them explicitly.
-- ---------------------------------------------------------------------------------------------
revoke all on function bm_private.uuid_shaped(text), bm_private.note_type(text), bm_private.member_of(uuid,uuid),
  bm_private.photo_proof_uploadable(text), bm_private.note_alert_guard(), bm_private.valid_contraception_methods(text[]),
  bm_private.contraception_state(uuid), bm_private.pregnancy_state(uuid), bm_private.body_media_uploadable(text),
  bm_private.body_media_readable(text), bm_private.body_media_referenced(text), bm_private.body_media_guard()
  from public, anon, authenticated;

-- Used by storage policies and CHECK constraints evaluated as the caller.
grant execute on function bm_private.uuid_shaped(text), bm_private.member_of(uuid,uuid), bm_private.photo_proof_uploadable(text),
  bm_private.valid_contraception_methods(text[]), bm_private.body_media_uploadable(text), bm_private.body_media_readable(text),
  bm_private.body_media_referenced(text) to authenticated;

revoke all on function public.bm_partner_alert_capabilities(uuid), public.bm_register_partner_alert(uuid,uuid,text,text,text),
  public.bm_notify_partner(uuid), public.bm_contraception_status(uuid), public.bm_propose_contraception(uuid,text[],text),
  public.bm_review_contraception(uuid,uuid,integer,boolean,text), public.bm_pregnancy_status(uuid),
  public.bm_set_pregnancy_choice(uuid,boolean), public.bm_delete_body_media(uuid), public.bm_leave_relationship()
  from public, anon;

grant execute on function public.bm_partner_alert_capabilities(uuid), public.bm_register_partner_alert(uuid,uuid,text,text,text),
  public.bm_notify_partner(uuid), public.bm_contraception_status(uuid), public.bm_propose_contraception(uuid,text[],text),
  public.bm_review_contraception(uuid,uuid,integer,boolean,text), public.bm_pregnancy_status(uuid),
  public.bm_set_pregnancy_choice(uuid,boolean), public.bm_delete_body_media(uuid), public.bm_leave_relationship()
  to authenticated;

revoke all on function public.bm_owned_storage_objects(uuid) from public, anon, authenticated;

grant execute on function public.bm_owned_storage_objects(uuid) to service_role;

notify pgrst, 'reload schema';
