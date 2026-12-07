-- Wardrobe purchase wording (Backend task fb01d7577e, item 3). On a switched couple, buying a wardrobe item with too
-- few Pet Tokens said "Not enough paw coins yet. Convert some points first." Paw-coin conversion is retired once a
-- couple switches (bm_pet_convert refuses it), so the advice pointed at something she can't do. bm_private.record_rules
-- only runs for switched couples (bm_private.record_guard refuses engine 1 first), so only that one message changes:
-- now "Not enough Pet Tokens yet. You earn them from your reminders." Same checks, same error code (22023).
-- Body only: create or replace keeps the signature, owner and grants (no execute for anon/authenticated). The body is
-- copied unchanged from its only definition, 20261022140000, apart from that message.
-- Rollback (new migration): re-create bm_private.record_rules from 20261022140000.

create or replace function bm_private.record_rules(tbl text, op text, r jsonb, o jsonb, role text) returns void
language plpgsql stable security definer set search_path = '' as $$
declare rid uuid := (r->>'relationship_id')::uuid; me uuid := auth.uid(); x record; rem public.bm_reminders; t text; today date;
begin
  today := (now() at time zone bm_private.member_tz(rid, me))::date;
  case tbl
  when 'bm_alerts' then
    -- Only bm_register_partner_alert, which checks the event, message and proof, may create one.
    perform bm_private.may(current_setting('bm.trusted_alert', true) = r->>'id', 'Share alerts from the Notify partner screen.');
  when 'bm_permission_requests' then
    perform bm_private.need(r->>'act' in ('touch','orgasm','both'), 'Choose what you are asking for.');
    perform bm_private.need(length(coalesce(r->>'message','')) <= 600, 'Keep it under 600 characters.');
  when 'bm_permission_answers' then
    select q.author_id into x from public.bm_permission_requests q where q.id = (r->>'request_id')::uuid and q.relationship_id = rid;
    perform bm_private.need(found, 'That request is gone.');
    perform bm_private.may(x.author_id is distinct from me, 'You can''t answer your own request.');
    perform bm_private.need(r->>'decision' in ('approved','denied'), 'Choose yes or not now.');
    perform bm_private.need(length(coalesce(r->>'note','')) <= 600 and length(coalesce(r->>'spot_other','')) <= 80, 'That''s too long.');
  when 'bm_permission_reports' then
    perform bm_private.may(role = 'husband', 'Only he reports back.');
    perform bm_private.need(exists(select 1 from public.bm_permission_requests q where q.id = (r->>'request_id')::uuid
      and q.relationship_id = rid and q.author_id = me and q.act <> 'touch')
      and exists(select 1 from public.bm_permission_answers a where a.request_id = (r->>'request_id')::uuid and a.decision = 'approved'),
      'Report only on your own approved request.');
    perform bm_private.need(r->>'spot' in ('inside','mouth','face','chest','tummy','back','bum','thighs','feet','tissue','his_choice','other'), 'Say where you finished.');
    perform bm_private.need(length(btrim(coalesce(r->>'description',''))) between 1 and 600, 'Describe it (up to 600 characters).');
    perform bm_private.need(r->>'proof_path' is null or left(r->>'proof_path', length(rid::text||'/'||me::text||'/'||(r->>'id')||'/photo.'))
      = rid::text||'/'||me::text||'/'||(r->>'id')||'/photo.', 'Invalid proof location.');
  when 'bm_task_submissions' then
    perform bm_private.may(role = 'wife', 'Only she submits her tasks.');
    perform bm_private.need(exists(select 1 from public.bm_habit_occurrences oc where oc.id = (r->>'occurrence_id')::uuid
      and oc.relationship_id = rid and oc.assigned_to = me), 'That task isn''t yours.');
    perform bm_private.need(length(coalesce(r->>'text','')) <= 600 and bm_private.rid_photo(rid, r->>'photo'), 'Keep it under 600 characters.');
  when 'bm_penance_submissions' then
    perform bm_private.may(role = 'wife', 'Only she pays her penance.');
    perform bm_private.need(exists(select 1 from public.bm_punishments p where p.id = (r->>'punishment_id')::uuid
      and p.relationship_id = rid and p.assigned_to = me), 'That penance isn''t yours.');
    perform bm_private.need(length(coalesce(r->>'text','')) <= 600 and bm_private.rid_photo(rid, r->>'photo'), 'Keep it under 600 characters.');
  when 'bm_penance_reviews' then
    perform bm_private.may(role = 'husband', 'Only he gives the verdict.');
    perform bm_private.need(exists(select 1 from public.bm_punishments p where p.id = (r->>'punishment_id')::uuid and p.relationship_id = rid), 'That penance is gone.');
    perform bm_private.need(r->>'verdict' in ('accepted','revise'), 'Accept it or send it back.');
    perform bm_private.need(r->>'verdict' = 'accepted' or length(btrim(coalesce(r->>'feedback',''))) > 0, 'Tell her what she still owes you.');
    perform bm_private.need(length(coalesce(r->>'feedback','')) <= 2000, 'Keep it under 2000 characters.');
  when 'bm_diary_days' then
    perform bm_private.need(r->>'day' is not null and (r->>'day')::date <= today + 1, 'Pick a day that has happened.');
    perform bm_private.need(not exists(select 1 from public.bm_diary_days d where d.relationship_id = rid and d.author_id = me
      and d.day = (r->>'day')::date and d.id <> (r->>'id')::uuid), 'You already wrote that day — open it to add more.');
    perform bm_private.need(r->>'period' in ('Not shared','No period','Period started','Light flow','Medium flow','Heavy flow','Spotting','Period ended'), 'Choose a period option.');
    perform bm_private.need(coalesce((r->>'stress')::int, 1) between 1 and 10 and coalesce((r->>'loved')::int, 1) between 1 and 10, 'Use 1 to 10.');
    perform bm_private.need(greatest(length(coalesce(r->>'positions','')), length(coalesce(r->>'toys','')), length(coalesce(r->>'acts','')),
      length(coalesce(r->>'orgasm','')), length(coalesce(r->>'liked','')), length(coalesce(r->>'disliked','')), length(coalesce(r->>'notes',''))) <= 2000,
      'Keep each part under 2000 characters.');
    perform bm_private.need(btrim(concat(r->>'positions', r->>'toys', r->>'acts', r->>'orgasm', r->>'liked', r->>'disliked', r->>'notes')) <> ''
      or r->>'stress' is not null or r->>'loved' is not null or r->>'period' <> 'Not shared' or r->>'photo' is not null, 'Write something about your day first.');
    perform bm_private.need(bm_private.rid_photo(rid, r->>'photo'), 'Invalid photo.');
  when 'bm_experiences' then
    perform bm_private.need(length(btrim(coalesce(r->>'note_title',''))) between 1 and 160, 'Name the experience.');
    perform bm_private.need(r->>'category' in ('Positions','Toys','Acts','Places','Connection','Other')
      and r->>'status' in ('Want to try','Tried','Try again','Not for us'), 'Choose a category and status.');
    perform bm_private.need(coalesce(r->>'date_text','') = '' or bm_private.valid_day(r->>'date_text') is not null, 'Use a real date.');
    perform bm_private.need(length(coalesce(r->>'notes','')) <= 5000 and bm_private.rid_photo(rid, r->>'photo'), 'Keep the notes under 5000 characters.');
  when 'bm_experience_reviews' then
    perform bm_private.need(exists(select 1 from public.bm_experiences e where e.id = (r->>'entry_id')::uuid and e.relationship_id = rid), 'That experience is gone.');
    perform bm_private.need(not exists(select 1 from public.bm_experience_reviews v where v.entry_id = (r->>'entry_id')::uuid
      and v.author_id = me and v.id <> (r->>'id')::uuid), 'You already gave feedback — edit it instead.');
    perform bm_private.need(length(coalesce(r->>'feeling','')) <= 60 and length(coalesce(r->>'notes','')) <= 2000, 'That''s too long.');
  when 'bm_house_rules' then
    perform bm_private.may(role = 'husband', 'House rules are his to set.');
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'body','')) <= 1000
      and length(coalesce(r->>'category','')) <= 40 and r->>'status' in ('draft','active','archived'), 'Give the rule a title (up to 120 characters).');
  when 'bm_house_settings' then
    perform bm_private.may(role = 'husband', 'The house economy is his to set.');
    perform bm_private.need(coalesce(jsonb_typeof(r->'multipliers'),'object') in ('object','null') and coalesce(jsonb_typeof(r->'penance_tiers'),'array') in ('array','null')
      and coalesce(jsonb_typeof(r->'reward_streams'),'object') in ('object','null') and coalesce(jsonb_typeof(r->'penance_overrides'),'object') in ('object','null')
      and coalesce(jsonb_typeof(r->'task_difficulty'),'object') in ('object','null') and coalesce(jsonb_typeof(r->'removed_ids'),'array') in ('array','null')
      and pg_column_size(r) <= 200000, 'Those settings aren''t valid.');
  when 'bm_good_girl_levels' then
    perform bm_private.may(role = 'husband', 'Her level is his to set.');
    perform bm_private.need((r->>'level')::numeric between 0 and 100, 'Use 0 to 100.');
  when 'bm_reminders' then
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'details','')) <= 600, 'Give it a title (up to 120 characters).');
    perform bm_private.need(coalesce(r->>'time','') = '' or r->>'time' ~ '^([01]\d|2[0-3]):[0-5]\d$', 'Use a time like 21:30.');
    perform bm_private.need(r->>'repeat' in ('daily','weekdays','weekends','once') and r->>'status' in ('active','archived') and r->>'start_date' is not null, 'Choose when it repeats.');
    perform bm_private.need((r->>'link' is null or (left(r->>'link',1) = '/' and length(r->>'link') <= 120)) and length(coalesce(r->>'auto','')) <= 80, 'Invalid link.');
    if op = 'UPDATE' and role = 'wife' and o->>'author_id' = me::text then
      select * into rem from public.bm_reminders where id = (o->>'id')::uuid;
      perform bm_private.may(not bm_private.reminder_locked_v2(rem), 'This reminder is locked. Ask him to unlock it first.');
    end if;
    if r->>'status' = 'active' and (op = 'INSERT' or bm_private.rem_json(o) is distinct from bm_private.rem_json(r)) then
      select y.title into t from public.bm_reminders y where y.relationship_id = rid and y.author_id = me and y.id <> (r->>'id')::uuid
        and y.status = 'active' and bm_private.reminder_same(bm_private.rem_json(to_jsonb(y)), bm_private.rem_json(r))
        and bm_private.reminder_overlap(bm_private.rem_json(to_jsonb(y)), bm_private.rem_json(r)) limit 1;
      perform bm_private.need(t is null, format('You already have “%s” for that time of day. Change that one instead.', left(t, 80)));
    end if;
  when 'bm_reminder_approvals' then
    perform bm_private.may(role = 'husband', 'Only he approves her reminders.');
    perform bm_private.need(exists(select 1 from public.bm_reminders y where y.id = (r->>'reminder_id')::uuid and y.relationship_id = rid
      and y.author_id = bm_private.member_with_role(rid, 'wife')), 'That reminder is gone.');
    perform bm_private.need(r->>'status' in ('approved','declined','unlocked') and coalesce((r->>'points')::int, 0) between 0 and 500
      and length(coalesce(r->>'note','')) <= 300, 'Choose approve, decline or unlock (0-500 points).');
  when 'bm_favour_tasks' then
    perform bm_private.may(role = 'wife', 'Only she sets his tasks.');
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'details','')) <= 600
      and coalesce((r->>'points')::int, -1) between 0 and 500, 'Give it a title and 0-500 points.');
    perform bm_private.need(coalesce(r->>'time','') = '' or r->>'time' ~ '^([01]\d|2[0-3]):[0-5]\d$', 'Use a time like 21:30.');
    perform bm_private.need(r->>'repeat' in ('daily','weekdays','weekends','once') and r->>'status' in ('active','archived') and r->>'start_date' is not null, 'Choose when it repeats.');
  when 'bm_favour_task_done' then
    perform bm_private.may(role = 'husband', 'Only he marks his tasks done.');
    select * into x from public.bm_favour_tasks f where f.id = (r->>'task_id')::uuid and f.relationship_id = rid and f.author_id = bm_private.member_with_role(rid, 'wife');
    perform bm_private.need(found and x.status = 'active', 'She took that task off your list.');
    perform bm_private.need((r->>'day')::date between today - 1 and today + 1, 'Only today can be marked done.');
  when 'bm_favours' then
    perform bm_private.may(role = 'wife', 'Only she offers wifely favours.');
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'details','')) <= 600
      and coalesce((r->>'cost')::int, 0) between 1 and 5000 and r->>'status' in ('active','archived'), 'Name the favour and set 1-5000 points.');
  when 'bm_favour_claims' then
    perform bm_private.may(role = 'husband', 'Only he claims wifely favours.');
    select * into x from public.bm_favours f where f.id = (r->>'favour_id')::uuid and f.relationship_id = rid and f.author_id = bm_private.member_with_role(rid, 'wife');
    perform bm_private.need(found and x.status = 'active', 'She’s taken this favour off the menu.');
    perform bm_private.need(not exists(select 1 from public.bm_favour_claims c where c.favour_id = x.id
      and not exists(select 1 from public.bm_favour_given g where g.claim_id = c.id)), 'You’ve already claimed this one — it’s pending until she gives it.');
    perform bm_private.need(bm_private.favour_balance(rid) >= x.cost, 'You need more points for this one.');
  when 'bm_favour_given' then
    perform bm_private.may(role = 'wife', 'Only she gives his favours.');
    perform bm_private.need(exists(select 1 from public.bm_favour_claims c where c.id = (r->>'claim_id')::uuid and c.relationship_id = rid), 'That claim is gone.');
  when 'bm_pet_purchases' then
    perform bm_private.may(role = 'wife', 'The wardrobe is hers.');
    perform bm_private.need(coalesce(bm_private.pet_price(r->>'item'), 0) > 0, 'That item isn''t for sale.');
    perform bm_private.need(not exists(select 1 from public.bm_pet_purchases p where p.relationship_id = rid and p.author_id = me and p.item = r->>'item'), 'Already in the wardrobe.');
    perform bm_private.need(bm_private.paw_coins(rid, me) >= bm_private.pet_price(r->>'item'), 'Not enough Pet Tokens yet. You earn them from your reminders.');
  when 'bm_entries' then
    perform bm_private.need(r->>'category' = 'Goal' or (role = 'husband' and r->>'category' in ('Reflection','Family thoughts','Readiness','Priorities'))
      or (role = 'wife' and r->>'category' in ('Reflection','Emotional check-in','Desire','Journal response')), 'Choose what kind of entry this is.');
    perform bm_private.need(length(btrim(coalesce(r->>'text',''))) between 1 and 2000 and bm_private.rid_photo(rid, r->>'photo'), 'Write something (up to 2000 characters).');
  when 'bm_scott_reports' then
    perform bm_private.may(role = 'husband', 'Only he asks Scott for the synthesis.');
    perform bm_private.need(length(btrim(coalesce(r->>'report',''))) between 1 and 15000 and coalesce((r->>'entry_count')::int, -1) >= 0, 'The report is empty.');
  when 'bm_questions' then
    perform bm_private.need(length(btrim(coalesce(r->>'excerpt',''))) between 1 and 600 and length(btrim(coalesce(r->>'question',''))) between 1 and 600, 'Ask your question (up to 600 characters).');
    perform bm_private.need(coalesce(r->>'where_path','') = '' or (r->>'where_path' ~ '^/[\w\-/()\[\]]*$' and length(r->>'where_path') <= 120), 'Invalid screen.');
  when 'bm_question_replies' then
    perform bm_private.need(exists(select 1 from public.bm_questions q where q.id = (r->>'quote_id')::uuid and q.relationship_id = rid), 'That question is gone.');
    perform bm_private.need(length(btrim(coalesce(r->>'body',''))) between 1 and 600, 'Write your answer (up to 600 characters).');
  when 'bm_bug_reports' then
    perform bm_private.need(r->>'kind' in ('bug','feature') and length(btrim(coalesce(r->>'title',''))) between 1 and 120
      and length(coalesce(r->>'details','')) <= 4000 and r->>'severity' in ('annoying','broken','blocking'), 'Give it a title (up to 120 characters).');
    perform bm_private.need(coalesce(jsonb_typeof(r->'diagnostics'),'object') in ('object','null') and pg_column_size(r->'diagnostics') <= 40000, 'Diagnostics are too large.');
  when 'bm_bug_status_events' then
    perform bm_private.need(exists(select 1 from public.bm_bug_reports b where b.id = (r->>'report_id')::uuid and b.relationship_id = rid)
      and r->>'status' in ('open','in_progress','fixed'), 'That bug is gone.');
  when 'bm_position_unlocks' then
    perform bm_private.need(exists(select 1 from public.bm_positions p where p.id = (r->>'position_id')::uuid
      and (p.relationship_id is null or p.relationship_id = rid)), 'That position is gone.');
  else
    raise exception 'Not writable' using errcode = '42501';
  end case;
end $$;
