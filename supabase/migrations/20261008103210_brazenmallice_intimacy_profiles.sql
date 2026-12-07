-- Partner profiles: safewords, limits, wish lists and per-body-part preferences.
-- Readable by the owner and their active partner only; writable by the owner only.

-- True when target is the other member of the caller's active relationship. Text input so malformed
-- storage paths compare as false instead of raising a cast error inside storage policies.
create function bm_private.is_partner(target text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.bm_members me
    join public.bm_members them on them.relationship_id=me.relationship_id and them.user_id<>me.user_id
    join public.bm_relationships r on r.id=me.relationship_id and r.closed_at is null
    where me.user_id=auth.uid() and them.user_id::text=target)
$$;

-- Pure validators used by CHECK constraints; callers need EXECUTE, they read no data.
create function bm_private.valid_tags(items text[]) returns boolean language sql immutable set search_path='' as $$
  select items is not null and coalesce(cardinality(items),0)<=50
    and not exists(select 1 from unnest(items) x where x is null or length(trim(x)) not between 1 and 80)
$$;
create function bm_private.valid_body_map(m jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare part record; act jsonb;
begin
  if m is null or jsonb_typeof(m)<>'object' then return false; end if;
  for part in select key,value from jsonb_each(m) loop
    if part.key !~ '^[a-z0-9_]{1,40}$' or jsonb_typeof(part.value)<>'object'
      or jsonb_typeof(part.value->'off_limits') is distinct from 'boolean'
      or jsonb_typeof(part.value->'acts') is distinct from 'array'
      or jsonb_array_length(part.value->'acts')>60 then return false; end if;
    for act in select value from jsonb_array_elements(part.value->'acts') loop
      if jsonb_typeof(act)<>'object' or jsonb_typeof(act->'act') is distinct from 'string'
        or length(trim(act->>'act')) not between 1 and 80
        or coalesce(act->>'level','') not in ('yes','ask','no') then return false; end if;
    end loop;
  end loop;
  return true;
end $$;

create table public.bm_intimacy_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pronouns text not null default '' check (length(pronouns)<=40),
  pet_name text not null default '' check (length(pet_name)<=60),
  bio text not null default '' check (length(bio)<=500),
  avatar_path text check (avatar_path is null or (length(avatar_path)<=300 and avatar_path like user_id::text||'/%')),
  safeword_stop text not null default '' check (length(safeword_stop)<=40),
  safeword_slow text not null default '' check (length(safeword_slow)<=40),
  nonverbal_signal text not null default '' check (length(nonverbal_signal)<=200),
  hard_limits text[] not null default '{}' check (bm_private.valid_tags(hard_limits)),
  soft_limits text[] not null default '{}' check (bm_private.valid_tags(soft_limits)),
  want_to_try text[] not null default '{}' check (bm_private.valid_tags(want_to_try)),
  favorites text[] not null default '{}' check (bm_private.valid_tags(favorites)),
  aftercare text not null default '' check (length(aftercare)<=1000),
  body_map jsonb not null default '{}'::jsonb
    check (jsonb_typeof(body_map)='object' and pg_column_size(body_map)<=65536 and bm_private.valid_body_map(body_map)),
  updated_at timestamptz not null default now()
);

create function bm_private.intimacy_touch() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at:=now(); return new; end $$;
create trigger bm_intimacy_touch before insert or update on public.bm_intimacy_profiles
  for each row execute function bm_private.intimacy_touch();

-- Tell the partner limits changed without copying any list contents into history.
create function bm_private.intimacy_event() returns trigger language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  if tg_op='UPDATE' and (new.hard_limits,new.safeword_stop,new.safeword_slow,new.nonverbal_signal,new.body_map)
    is not distinct from (old.hard_limits,old.safeword_stop,old.safeword_slow,old.nonverbal_signal,old.body_map) then return new; end if;
  if tg_op='INSERT' and new.hard_limits='{}' and new.safeword_stop='' and new.safeword_slow=''
    and new.nonverbal_signal='' and new.body_map='{}'::jsonb then return new; end if;
  select m.relationship_id into rid from public.bm_members m where m.user_id=new.user_id;
  if rid is not null and bm_private.role_in(rid) is not null then
    perform bm_private.emit(rid,'limits_updated','relationship',new.user_id);
  end if;
  return new;
end $$;
create trigger bm_intimacy_event after insert or update on public.bm_intimacy_profiles
  for each row execute function bm_private.intimacy_event();

alter table public.bm_intimacy_profiles enable row level security;
revoke all on public.bm_intimacy_profiles from anon, authenticated;
grant select, insert, update on public.bm_intimacy_profiles to authenticated;
create policy own_or_partner_read on public.bm_intimacy_profiles for select to authenticated
  using (user_id=auth.uid() or bm_private.is_partner(user_id::text));
create policy own_insert on public.bm_intimacy_profiles for insert to authenticated with check (user_id=auth.uid());
create policy own_update on public.bm_intimacy_profiles for update to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());
-- No DELETE: the row cascades with the Auth user.

-- Active partner may view avatars; insert/update/delete stay owner-only.
create policy bm_avatar_partner_read on storage.objects for select to authenticated
  using (bucket_id='bm-avatars' and bm_private.is_partner((storage.foldername(name))[1]));

revoke all on function bm_private.is_partner(text), bm_private.valid_tags(text[]), bm_private.valid_body_map(jsonb),
  bm_private.intimacy_touch(), bm_private.intimacy_event() from public, anon, authenticated;
grant execute on function bm_private.is_partner(text), bm_private.valid_tags(text[]), bm_private.valid_body_map(jsonb) to authenticated;
