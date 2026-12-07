-- Pet wardrobe (mobile lib/bm/pet-shop.ts): the Wife converts her points into cosmetic paw coins.
-- Each conversion is one permanent negative ledger row, reason 'pet_shop', keyed 'pet:<request_id>'
-- so retries and double taps convert once. Coins themselves live client-side (her own notes), so the
-- ledger is only touched here. Additive: widens two CHECK constraints and adds one RPC.
-- Rollback: drop function public.bm_pet_convert(uuid, integer, uuid); then restore the two CHECKs
-- from 20261015020938_brazenmallice_v5_directive.sql (only after no 'pet_shop' rows remain).

alter table public.bm_points_ledger drop constraint if exists bm_points_ledger_reason_check;

alter table public.bm_points_ledger add constraint bm_points_ledger_reason_check
  check (reason = any (array['habit_completed', 'reward_claimed', 'bonus', 'penance_deduction', 'correction', 'pet_shop']));

alter table public.bm_points_ledger drop constraint if exists bm_points_ledger_check;

alter table public.bm_points_ledger add constraint bm_points_ledger_check check (
  (reason = 'habit_completed' and amount >= 0 and occurrence_id is not null and claim_id is null)
  or (reason = 'reward_claimed' and amount < 0 and claim_id is not null and occurrence_id is null)
  or (reason = 'bonus' and amount > 0 and occurrence_id is null and claim_id is null)
  or (reason = 'penance_deduction' and amount < 0 and occurrence_id is null and claim_id is null)
  or (reason = 'correction' and amount <> 0 and occurrence_id is null and claim_id is null)
  or (reason = 'pet_shop' and amount < 0 and occurrence_id is null and claim_id is null)
);

-- Wife only, her own points only. amount is the positive number of points to convert (1–5000,
-- matching the app's CONVERT_MAX); the ledger row stores it negated.
create or replace function public.bm_pet_convert(relationship_id uuid, amount integer, request_id uuid)
returns public.bm_points_ledger
language plpgsql security definer set search_path = '' as $$
declare
  rid uuid := bm_pet_convert.relationship_id;
  k text;
  bal bigint;
  l public.bm_points_ledger;
begin
  if bm_pet_convert.request_id is null then raise exception 'A stable request_id is required' using errcode = '22023'; end if;
  k := 'pet:' || bm_pet_convert.request_id;
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'wife');
  select * into l from public.bm_points_ledger x where x.relationship_id = rid and x.idempotency_key = k;
  if found then
    if l.reason <> 'pet_shop' or l.user_id is distinct from auth.uid() or l.amount <> -bm_pet_convert.amount then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return l;
  end if;
  if bm_pet_convert.amount is null or bm_pet_convert.amount not between 1 and 5000 then
    raise exception 'Choose between 1 and 5000 points' using errcode = '22023';
  end if;
  select coalesce(sum(x.amount), 0) into bal from public.bm_points_ledger x where x.relationship_id = rid and x.user_id = auth.uid();
  if bal < bm_pet_convert.amount then raise exception 'Not enough points' using errcode = '22023'; end if;
  insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by)
    values (rid, auth.uid(), -bm_pet_convert.amount, 'pet_shop', 'Paw coins for her pet', k, auth.uid())
    returning * into l;
  perform bm_private.emit(rid, 'points_spent', 'points', bm_pet_convert.request_id,
    jsonb_build_object('amount', -bm_pet_convert.amount, 'kind', 'pet_shop'));
  return l;
end $$;

revoke all on function public.bm_pet_convert(uuid, integer, uuid) from public, anon;

grant execute on function public.bm_pet_convert(uuid, integer, uuid) to authenticated;
