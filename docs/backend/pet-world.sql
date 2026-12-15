-- Backend handoff only. Apply through the backend project's migration process.
create table public.bm_pet_world (
 relationship_id uuid primary key references public.bm_relationships(id) on delete cascade,
 revision integer not null default 0,
 body jsonb not null default '{"xp":0,"daily":0,"counts":{},"pending":{},"rooms":{},"wall":{},"side":{},"saved":{},"wins":{},"history":[]}'
);
alter table public.bm_pet_world enable row level security;
revoke all on public.bm_pet_world from public,anon,authenticated;
grant select on public.bm_pet_world to authenticated;
create policy pet_world_members on public.bm_pet_world for select to authenticated using (
 exists(select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
 where m.user_id=(select auth.uid()) and m.relationship_id=bm_pet_world.relationship_id and r.closed_at is null));
alter publication supabase_realtime add table public.bm_pet_world;

create function public.bm_pet_world_move(rid uuid,expected integer,op text,n integer,v integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); partner uuid; w jsonb; rev integer; gain integer:=0;
 today text:=(now() at time zone 'UTC')::date::text;
 keyname text; event text; g integer; s integer; seed integer; answer integer; offval integer;
begin
 select b.user_id into partner from public.bm_members a join public.bm_members b on b.relationship_id=a.relationship_id
 join public.bm_relationships r on r.id=a.relationship_id
 where a.relationship_id=rid and a.user_id=actor and b.user_id<>actor and r.closed_at is null;
 if partner is null or n is null or v is null then raise exception 'Active pair required'; end if;
 insert into public.bm_pet_world(relationship_id) values(rid) on conflict do nothing;
 select body,revision into w,rev from public.bm_pet_world where relationship_id=rid for update;
 if w->>'day' is distinct from today then
   w:=w||jsonb_build_object('day',today,'daily',0,'done','{}'::jsonb);
 end if;
 if op='read' then return w||jsonb_build_object('revision',rev); end if;
 if expected is distinct from rev then raise exception 'The room changed. Check the latest turn.';end if;
 if op='invite' and n between 0 and 6 then
   w:=w||jsonb_build_object('invite',jsonb_build_object('id',n,'from',actor));
 elsif op='dismiss' then w:=w-'invite';
 elsif op in ('wall','side') and n between 0 and 9 and v between 0 and (case op when 'wall' then 2 else 1 end) then
   w:=jsonb_set(w,array[op,n::text],to_jsonb(v));
 elsif op='place' and n between 0 and 9 and v between 0 and 7 and
  1+(w->>'xp')::int/100 >= (array[1,1,5,10,15,20,30,50])[v+1] then
   w:=jsonb_set(w,array['rooms',n::text],to_jsonb(v));
 elsif (op='care' and n between 0 and 9) or (op='quest' and n between 0 and 11) or
       (op='story' and n between 0 and 39 and n=coalesce((w->>'chapter')::int,0) and (w->>'xp')::int>=900) then
   keyname:=op||n;
   if op='quest' and (w->'done') ? keyname then raise exception 'Already celebrated today';end if;
   if op='story' then
    if v not between 0 and 1 then raise exception 'Choose a path';end if;
    if w->'pending'->>keyname is null then
      w:=w||jsonb_build_object('path',v);
    elsif (w->>'path')::int<>v then
      w:=(w#-array['pending',keyname])-'path';
      update public.bm_pet_world set body=w,revision=rev+1 where relationship_id=rid;
      return w||jsonb_build_object('revision',rev+1);
    end if;
   end if;
   if op='care' then
    w:=jsonb_set(w,array['counts',n::text],to_jsonb(coalesce((w->'counts'->>n::text)::int,0)+1));
   end if;
   if w->'pending'->>keyname=partner::text then
     w:=w#-array['pending',keyname];
     gain:=case op when 'care' then 10 else 30 end;
     event:=keyname;
     if op='story' then w:=(w-'path')||jsonb_build_object('chapter',n+1,'trail',coalesce(w->>'trail','')||v);end if;
     if op='quest' then w:=jsonb_set(w,array['done',keyname],'true');end if;
   elsif op='care' or w->'pending'->>keyname is null then
     w:=jsonb_set(w,array['pending',keyname],to_jsonb(actor));
   else raise exception 'Waiting for your partner';end if;
 elsif op='skip' and n between 0 and 11 then
   w:=w#-array['pending','quest'||n];
 elsif op='pause' and w ? 'round' then
   w:=jsonb_set(w-'round',array['saved',w->'round'->>'game'],w->'round');
 elsif op='start' and not (w ? 'round') and (w->'saved') ? n::text then
   w:=jsonb_set(w#-array['saved',n::text],'{round}',w->'saved'->n::text);
 elsif op='start' and n between 0 and 15 and not (w ? 'round') then
   w:=w||jsonb_build_object('round',jsonb_build_object('game',n,'step',0,'turn',actor,'picks','[]'::jsonb,'seed',floor(random()*99999)::int));
 elsif op='stop' then w:=w-'round';
 elsif op='play' and w->'round'->>'turn'=actor::text then
   g:=(w->'round'->>'game')::int;
   s:=(w->'round'->>'step')::int;
   seed:=(w->'round'->>'seed')::int;
   answer:=(seed+(s/2)*3+seed/(s/2+1))%4;
   if s%2=0 then
     if g in (0,3,9,10,13) and v between 0 and 3 then answer:=v;end if;
     w:=jsonb_set(w,'{round,picks}',(w->'round'->'picks')||to_jsonb(v));
   else
     answer:=(w->'round'->'picks'->>(s/2))::int;
   end if;
   offval:=(array[0,0,0,0,3,1,1,2,3,0,0,0,1,0,2,1])[g+1];
   if s%2=1 then answer:=case when offval=3 then 3-answer else (answer+offval)%4 end;end if;
   if n<>g or v<>answer then raise exception 'Try another move';end if;
   if s+1=(case when g<10 then 8 else 24 end) then
     w:=jsonb_set(w-'round',array['wins',g::text],to_jsonb(coalesce((w->'wins'->>g::text)::int,0)+1));
     gain:=20;event:='game'||g;
   else
     w:=jsonb_set(w,'{round}',(w->'round')||jsonb_build_object('step',s+1,'turn',partner));
   end if;
 else raise exception 'Move unavailable';end if;
 if event is not null then
   gain:=least(gain,150-(w->>'daily')::int);
   w:=w||jsonb_build_object('xp',(w->>'xp')::int+gain,'daily',(w->>'daily')::int+gain,
    'history',(jsonb_build_array(today||' '||event||' +'||gain)||(w->'history'))-100);
 end if;
 update public.bm_pet_world set body=w,revision=rev+1 where relationship_id=rid;
 return w||jsonb_build_object('revision',rev+1);
end;$$;
revoke all on function public.bm_pet_world_move(uuid,integer,text,integer,integer) from public,anon;
grant execute on function public.bm_pet_world_move(uuid,integer,text,integer,integer) to authenticated;
