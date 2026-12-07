-- Scott sees the reward claim notes (backend task 6a8162ae0c: "bm-host: add redeemed_at, redeem_note to its
-- bm_reward_claims select"). bm-host reads the couple through the service-only bm_scott_couple_data(caller) and only
-- falls back to its caller-session REST reads without the service key, so the REST select alone never reached Scott.
-- Each claim in that read now carries the same fields as bm-host's REST select: the request and decision notes, the
-- redemption instructions (20261024200028), the done note and the giver's feedback, with their times. Notes are cut at
-- 600 characters like bm-host's other free text; bm-host already trims the claims list when the couple data is too big.
--
-- bm_scott_couple_data is re-created from 20261024032108 (live body checked identical to the repository first); only the
-- 'claims' entry changes. Still service-only. No data change.
-- Rollback (new migration): re-create bm_scott_couple_data from 20261024032108.

create or replace function public.bm_scott_couple_data(caller uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; me text; d jsonb;
begin
  select m.relationship_id, m.role into rid, me from public.bm_members m
    join public.bm_relationships r on r.id = m.relationship_id and r.closed_at is null where m.user_id = caller;
  if rid is null then return null; end if;
  -- Couples on the current app keep today's view (bm-host falls back to the caller-session reads); Scott sees all
  -- from the moment a couple switches, when the new app also tells both partners.
  if bm_private.engine_of(rid) <> 2 then return null; end if;
  perform set_config('request.jwt.claim.sub', caller::text, true);
  d := jsonb_build_object(
    'me', me,
    'members', (select jsonb_agg(jsonb_build_object('role', m.role, 'name', coalesce(p.display_name, ''))) from public.bm_members m
      left join public.bm_profiles p on p.user_id = m.user_id where m.relationship_id = rid),
    'profiles', (select jsonb_object_agg(m.role, to_jsonb(ip) - 'avatar_path' - 'user_id') from public.bm_members m
      join public.bm_intimacy_profiles ip on ip.user_id = m.user_id where m.relationship_id = rid),
    'balances', public.bm_balances(),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('title', h.title, 'for', (select m.role from public.bm_members m where m.user_id = h.assigned_to),
        'points', h.points, 'active', h.active, 'frequency', h.frequency, 'penance', h.penance_title, 'deadline', h.deadline_enabled)), '[]')
      from (select * from public.bm_habits x where x.relationship_id = rid order by x.created_at desc limit 60) h),
    'task_days', (select coalesce(jsonb_agg(jsonb_build_object('task', h.title, 'due', o.due_at, 'state', o.state, 'outcome', o.outcome,
        'review', o.review_status, 'feedback', left(o.review_feedback, 300))), '[]')
      from (select * from public.bm_habit_occurrences x where x.relationship_id = rid and x.due_at > now() - interval '21 days' and x.due_at < now() + interval '1 day'
            order by x.due_at desc limit 100) o join public.bm_habits h on h.id = o.habit_id),
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('title', r.title, 'cost', r.cost, 'currency', r.currency, 'for',
        (select m.role from public.bm_members m where m.user_id = r.assigned_to), 'active', r.active, 'locked', r.locked)), '[]')
      from public.bm_rewards r where r.relationship_id = rid),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('reward', (select r.title from public.bm_rewards r where r.id = c.reward_id),
        'status', c.status, 'cost', c.cost, 'at', c.claimed_at,
        'request_note', left(c.request_note, 600), 'decided_at', c.decided_at, 'decision_note', left(c.decision_note, 600),
        'redeemed_at', c.redeemed_at, 'redeem_note', left(c.redeem_note, 600),
        'done_at', c.done_at, 'done_note', left(c.done_note, 600), 'feedback', left(c.feedback, 600), 'fulfilled_at', c.fulfilled_at)), '[]')
      from (select * from public.bm_reward_claims x where x.relationship_id = rid order by x.claimed_at desc limit 30) c),
    'penances', (select coalesce(jsonb_agg(jsonb_build_object('title', p.title, 'tier', p.tier, 'active', p.active,
        'served', exists(select 1 from public.bm_punishment_completions c where c.punishment_id = p.id))), '[]')
      from (select * from public.bm_punishments x where x.relationship_id = rid order by x.created_at desc limit 40) p),
    'petitions', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'status', p.status, 'verdict', p.verdict, 'note', p.note, 'at', p.created_at)), '[]')
      from (select * from public.bm_petitions x where x.relationship_id = rid order by x.created_at desc limit 20) p),
    'threads', bm_private.scott_threads(rid, caller),
    -- Two-way focus (20261023050000): his for her, and hers for him.
    'focus', (select f.body from public.bm_focus f where f.relationship_id = rid and f.ended_at is null and f.set_by = bm_private.member_with_role(rid, 'husband')),
    'focus_for_him', (select f.body from public.bm_focus f where f.relationship_id = rid and f.ended_at is null and f.set_by = bm_private.member_with_role(rid, 'wife')),
    'obedience', public.bm_obedience_record(),
    'safeword_paused', bm_private.paused(rid),
    'house_rules', (select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'body', left(x.body, 400), 'status', x.status)), '[]')
      from public.bm_house_rules x where x.relationship_id = rid),
    'reminders', (select coalesce(jsonb_agg(jsonb_build_object('title', y.title, 'by', (select m.role from public.bm_members m where m.user_id = y.author_id),
        'time', y.time, 'repeat', y.repeat, 'status', y.status)), '[]') from public.bm_reminders y where y.relationship_id = rid and y.status = 'active'),
    'pet', public.bm_pet_status(),
    'check_ins', (select coalesce(jsonb_agg(to_jsonb(c) - 'relationship_id' - 'photo' order by c.shared_at desc), '[]')
      from (select * from public.bm_check_ins x where x.relationship_id = rid order by x.shared_at desc limit 10) c),
    'diary', public.bm_raw_entries('all', null, null, 60),
    'cycle', public.bm_cycle_status(null),
    'cycle_days', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'relationship_id' - 'test_photo' order by c.day desc), '[]')
      from (select * from public.bm_cycle_days x where x.relationship_id = rid and x.day > now()::date - 120 order by x.day desc) c),
    'contraception', jsonb_build_object('plan', (bm_private.contraception_state(rid))->'proposal',
      'methods', (select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'status', x.status, 'owner', (select m.role from public.bm_members m where m.user_id = x.owner_id),
        'next_due', x.next_due)), '[]') from public.bm_contraception_methods x where x.relationship_id = rid)),
    'pregnancy', jsonb_build_object(
      'both_ready', exists(select 1 from public.bm_pregnancy_plans p where p.relationship_id = rid and p.closed_at is null),
      'trying', exists(select 1 from public.bm_trying_mode t where t.relationship_id = rid and t.active),
      'tests', (select coalesce(jsonb_agg(jsonb_build_object('day', t.day, 'result', t.result)), '[]') from public.bm_pregnancy_tests t where t.relationship_id = rid),
      'tracking', (select to_jsonb(p) - 'relationship_id' from public.bm_pregnancies p where p.relationship_id = rid and p.status <> 'ended'),
      -- Developer mode (2026-10-23): each partner's Get Pregnant choice, by role (absent = not chosen).
      'choices', (select coalesce(jsonb_object_agg(m.role, c.selected_at), '{}') from public.bm_pregnancy_choices c
        join public.bm_members m on m.user_id = c.user_id and m.relationship_id = rid where c.relationship_id = rid)),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'category', p.category,
        'marks', (select jsonb_object_agg(m.role, jsonb_build_object('status', s.status, 'rating', s.rating)) from public.bm_position_status s
                  join public.bm_members m on m.user_id = s.user_id and m.relationship_id = rid where s.position_id = p.id and s.relationship_id = rid),
        'notes', (select jsonb_agg(jsonb_build_object('by', n.author_role, 'private', n.is_private, 'body', left(n.body, 300))) from public.bm_position_notes n
                  where n.position_id = p.id and n.relationship_id = rid))), '[]')
      from public.bm_positions p where (p.relationship_id is null or p.relationship_id = rid)
        and (exists(select 1 from public.bm_position_status s where s.position_id = p.id and s.relationship_id = rid)
          or exists(select 1 from public.bm_position_notes n where n.position_id = p.id and n.relationship_id = rid))),
    'live_sessions', (select coalesce(jsonb_agg(jsonb_build_object('title', s.title, 'at', s.started_at, 'end', s.end_reason, 'summary', s.summary)), '[]')
      from (select * from public.bm_live_sessions x where x.relationship_id = rid and x.status = 'ended' order by x.started_at desc limit 5) s),
    'media', jsonb_build_object('body_items', (select count(*) from public.bm_body_media x where x.relationship_id = rid),
      'albums', (select coalesce(jsonb_agg(jsonb_build_object('title', a.title, 'items', (select count(*) from public.bm_media_items i where i.album_id = a.id))), '[]')
        from public.bm_media_albums a where a.relationship_id = rid and not a.archived)),
    'library', bm_private.scott_library(rid),
    'baby_names', bm_private.scott_baby_names(rid),
    'scott_reports', (select coalesce(jsonb_agg(jsonb_build_object('at', x.generated_at, 'report', left(x.report, 1500))), '[]')
      from (select * from public.bm_scott_reports y where y.relationship_id = rid order by y.created_at desc limit 2) x));
  perform set_config('request.jwt.claim.sub', '', true);
  return d;
end $$;

-- Unchanged: service-only (restated so this file stands on its own).
revoke all on function public.bm_scott_couple_data(uuid) from public, anon, authenticated;

grant execute on function public.bm_scott_couple_data(uuid) to service_role;

notify pgrst, 'reload schema';
