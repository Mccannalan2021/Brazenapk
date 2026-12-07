set local lock_timeout = '5s';
create table public.bm_husband_penance (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  issued_by uuid not null references auth.users(id) on delete cascade,
  assigned_to uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  detail text not null default '' check (char_length(detail) <= 500),
  state text not null default 'pending' check (state in ('pending','accepted','declined','completed','acknowledged','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (issued_by <> assigned_to)
);
create index bm_husband_penance_relationship_idx on public.bm_husband_penance(relationship_id,created_at desc);
create index bm_husband_penance_issuer_idx on public.bm_husband_penance(issued_by);
create index bm_husband_penance_assignee_idx on public.bm_husband_penance(assigned_to);
alter table public.bm_husband_penance enable row level security;
revoke all on public.bm_husband_penance from public, anon, authenticated;
grant select on public.bm_husband_penance to authenticated;
grant insert(id,relationship_id,issued_by,assigned_to,title,detail) on public.bm_husband_penance to authenticated;
grant update(state) on public.bm_husband_penance to authenticated;
create policy husband_penance_read on public.bm_husband_penance for select to authenticated using (
  (select auth.uid()) in (issued_by,assigned_to)
  and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
    where r.id=bm_husband_penance.relationship_id and r.closed_at is null and m.user_id=(select auth.uid())
    and ((m.role='wife' and m.user_id=bm_husband_penance.issued_by) or (m.role='husband' and m.user_id=bm_husband_penance.assigned_to)))
);
create policy husband_penance_issue on public.bm_husband_penance for insert to authenticated with check (
  issued_by=(select auth.uid()) and state='pending'
  and exists (select 1 from public.bm_members w join public.bm_members h on h.relationship_id=w.relationship_id join public.bm_relationships r on r.id=w.relationship_id
    where r.id=bm_husband_penance.relationship_id and r.closed_at is null and w.role='wife' and w.user_id=bm_husband_penance.issued_by and h.role='husband' and h.user_id=bm_husband_penance.assigned_to)
);
create policy husband_penance_change on public.bm_husband_penance for update to authenticated using (
  (select auth.uid()) in (issued_by,assigned_to)
  and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
    where r.id=bm_husband_penance.relationship_id and r.closed_at is null and m.user_id=(select auth.uid())
    and ((m.role='wife' and m.user_id=bm_husband_penance.issued_by) or (m.role='husband' and m.user_id=bm_husband_penance.assigned_to)))
) with check (
  (select auth.uid()) in (issued_by,assigned_to)
  and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
    where r.id=bm_husband_penance.relationship_id and r.closed_at is null and m.user_id=(select auth.uid())
    and ((m.role='wife' and m.user_id=bm_husband_penance.issued_by) or (m.role='husband' and m.user_id=bm_husband_penance.assigned_to)))
);
create function bm_private.husband_penance_transition() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.state = old.state then return new; end if;
  if not (
    (auth.uid()=old.assigned_to and ((old.state='pending' and new.state in ('accepted','declined')) or (old.state='accepted' and new.state='completed')))
    or (auth.uid()=old.issued_by and old.state='completed' and new.state='acknowledged')
    or (auth.uid() in (old.issued_by,old.assigned_to) and old.state in ('pending','accepted','completed') and new.state='cancelled')
  ) then raise exception 'This penance transition is not allowed' using errcode='42501'; end if;
  new.updated_at=now();
  return new;
end $$;
revoke all on function bm_private.husband_penance_transition() from public,anon,authenticated;
create trigger husband_penance_transition before update on public.bm_husband_penance for each row execute function bm_private.husband_penance_transition();
