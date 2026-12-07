-- Match the existing mobile title and Desire screens without changing membership roles.
-- Existing owner-write / active-partner-read RLS covers these additive fields.
create function bm_private.valid_desire_map(m jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare section record; entry record; item jsonb;
begin
  if m is null or jsonb_typeof(m)<>'object' then return false; end if;
  if octet_length(m::text)>65536 then return false; end if;
  for section in select key,value from jsonb_each(m) loop
    if section.key not in ('ratings','custom','answers','notes')
      or jsonb_typeof(section.value)<>'object' then return false; end if;
    if (select count(*) from jsonb_each(section.value))>500 then return false; end if;
    for entry in select key,value from jsonb_each(section.value) loop
      if length(trim(entry.key)) not between 1 and 160 then return false; end if;
      if section.key='custom' then
        if jsonb_typeof(entry.value)<>'array' then return false; end if;
        if jsonb_array_length(entry.value)>20 then return false; end if;
        for item in select value from jsonb_array_elements(entry.value) loop
          if jsonb_typeof(item)<>'string' or length(trim(item #>> '{}')) not between 1 and 60
            then return false; end if;
        end loop;
      else
        if jsonb_typeof(entry.value)<>'string' then return false; end if;
        if section.key='ratings' and (entry.value #>> '{}') not in ('love','yes','try','ask','no')
          then return false; end if;
        if section.key='answers' and length(entry.value #>> '{}')>600 then return false; end if;
        if section.key='notes' and length(entry.value #>> '{}')>300 then return false; end if;
      end if;
    end loop;
  end loop;
  return true;
end $$;

revoke all on function bm_private.valid_desire_map(jsonb) from public, anon, authenticated;
-- Pure CHECK validator: no data access and no elevated privileges.
grant execute on function bm_private.valid_desire_map(jsonb) to authenticated;

alter table public.bm_intimacy_profiles
  add column role_title text not null default 'Wife'
    check (role_title in ('Wife','Slave','Sub','Hoe')),
  add column husband_title text not null default 'Husband'
    check (husband_title in ('Husband','Master','Sir','Daddy')),
  add column desire_map jsonb not null default '{}'::jsonb
    check (bm_private.valid_desire_map(desire_map));

comment on column public.bm_intimacy_profiles.role_title is
  'Display preference only; authorization always uses bm_members.role.';
comment on column public.bm_intimacy_profiles.husband_title is
  'Display preference on the owner profile; partner cannot edit this row.';
comment on column public.bm_intimacy_profiles.desire_map is
  'Private ratings, custom items, answers and notes; owner writes, active partner reads.';

-- Rollback: preserve/export these columns before dropping them in a new migration.
-- This migration itself preserves all existing rows and does not widen RLS or grants.
notify pgrst, 'reload schema';
