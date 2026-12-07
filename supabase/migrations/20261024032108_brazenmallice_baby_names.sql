-- Baby names (owner's request, 2026-10-24): a name game inside Family planning, for both partners.
--   Add it: either partner adds a girl or boy name; adding it hearts it for you and tells your partner.
--   Heart / pass: each partner votes on every name. Votes are SECRET: neither partner can read the other's hearts,
--   passes or crowns (bm_baby_name_votes is own-rows-only). When both heart a name it becomes a match and moves to
--   the couple's catalog (bm_baby_name_matches), with Scott's name page (bm-host mode "baby_name", saved through
--   bm_baby_name_details_save), numerology "name stone" and, once pregnancy tracking has a due date, the baby's
--   birthstone, flower and star sign. Crown it: each partner secretly crowns one girl and one boy match; when both
--   crown the same name it is "decided".
--   Notes: either partner writes notes on any name in the game, shared with the partner or private (author only).
--   Built-in starter names (200, relationship_id null) stay out of a partner's game until that partner asks for them
--   (bm_baby_names_suggest, per person and per gender). A built-in name still shows for someone who voted on it,
--   when it is a match, or when the partner left a shared note on it. Adding a name that is also built in makes it
--   the couple's own name (visible to both) and carries over any votes, match and notes the couple had on it.
--   Inbox items use kinds contraception_baby_* so they follow the existing "Family planning" mute switch; unread
--   items are re-worded rather than re-raised, so a run of adds or votes never sends a run of pushes or emails.
--   bm_scott_couple_data gains 'baby_names': current matches and their notes only (never votes, passes or crowns).
-- Additive; touches no existing rows, so no snapshot. Rollback (new migration): remove bm_baby_names and
-- bm_baby_name_matches from supabase_realtime; drop tables bm_baby_name_notes, bm_baby_name_prefs,
-- bm_baby_name_votes, bm_baby_name_matches, bm_baby_names; drop the bm_private.baby_* helpers and the public
-- bm_baby_* functions; re-create bm_scott_couple_data from 20261023050000.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table public.bm_baby_names (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid references public.bm_relationships(id),          -- null = built-in starter name
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  gender text not null check (gender in ('boy','girl')),
  origin text not null default '' check (char_length(origin) <= 60),
  meaning text not null default '' check (char_length(meaning) <= 160),
  seed_key text unique,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((relationship_id is null) = (seed_key is not null))
);

create unique index bm_baby_names_builtin on public.bm_baby_names(gender, lower(name)) where relationship_id is null;

create unique index bm_baby_names_custom on public.bm_baby_names(relationship_id, gender, lower(name)) where relationship_id is not null;

create index on public.bm_baby_names(added_by);

create table public.bm_baby_name_votes (
  relationship_id uuid not null references public.bm_relationships(id),
  name_id uuid not null references public.bm_baby_names(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  vote text not null check (vote in ('heart','pass')),
  crowned boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (relationship_id, name_id, user_id),
  check (vote = 'heart' or not crowned)
);

create index on public.bm_baby_name_votes(name_id);

create index on public.bm_baby_name_votes(user_id);

create table public.bm_baby_name_matches (
  relationship_id uuid not null references public.bm_relationships(id),
  name_id uuid not null references public.bm_baby_names(id) on delete cascade,
  matched_at timestamptz,                       -- null while one of you has taken the heart back
  first_matched_at timestamptz not null default now(),
  decided_at timestamptz,
  details jsonb check (details is null or (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 8192)),
  details_at timestamptz,
  primary key (relationship_id, name_id)
);

create index on public.bm_baby_name_matches(name_id);

create table public.bm_baby_name_notes (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  name_id uuid not null references public.bm_baby_names(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  is_private boolean not null default false,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.bm_baby_name_notes(relationship_id, name_id, created_at);

create index on public.bm_baby_name_notes(name_id);

create index on public.bm_baby_name_notes(author_id);

-- Per person: which built-in starter names they asked to see. No row = none.
create table public.bm_baby_name_prefs (
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  suggest_girls boolean not null default false,
  suggest_boys boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (relationship_id, user_id)
);

create index on public.bm_baby_name_prefs(user_id);

alter table public.bm_baby_names enable row level security;

alter table public.bm_baby_name_votes enable row level security;

alter table public.bm_baby_name_matches enable row level security;

alter table public.bm_baby_name_notes enable row level security;

alter table public.bm_baby_name_prefs enable row level security;

revoke all on public.bm_baby_names, public.bm_baby_name_votes, public.bm_baby_name_matches, public.bm_baby_name_notes,
  public.bm_baby_name_prefs from public, anon, authenticated;

grant select on public.bm_baby_names, public.bm_baby_name_votes, public.bm_baby_name_matches, public.bm_baby_name_notes,
  public.bm_baby_name_prefs to authenticated;

create policy members_read on public.bm_baby_names for select to authenticated
  using (relationship_id is null or bm_private.role_in(relationship_id) is not null);

-- Secret hearts: only your own votes.
create policy own_read on public.bm_baby_name_votes for select to authenticated
  using (bm_private.role_in(relationship_id) is not null and user_id = (select auth.uid()));

create policy members_read on public.bm_baby_name_matches for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

-- Shared notes, and your own private ones.
create policy members_read on public.bm_baby_name_notes for select to authenticated
  using (bm_private.role_in(relationship_id) is not null and (author_id = (select auth.uid()) or not is_private));

create policy own_read on public.bm_baby_name_prefs for select to authenticated
  using (bm_private.role_in(relationship_id) is not null and user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Built-in starter names (shown to a partner only once they ask for suggestions)
-- ---------------------------------------------------------------------------------------------
insert into public.bm_baby_names(seed_key, name, gender, origin, meaning) values
  ('girl:luna', 'Luna', 'girl', 'Latin', 'moon'),
  ('girl:olivia', 'Olivia', 'girl', 'Latin', 'olive tree'),
  ('girl:poppy', 'Poppy', 'girl', 'English', 'the red flower'),
  ('girl:ivy', 'Ivy', 'girl', 'English', 'the evergreen vine'),
  ('girl:mila', 'Mila', 'girl', 'Slavic', 'gracious, dear'),
  ('girl:rosie', 'Rosie', 'girl', 'Latin', 'rose'),
  ('girl:isla', 'Isla', 'girl', 'Scottish', 'island'),
  ('girl:aurora', 'Aurora', 'girl', 'Latin', 'dawn'),
  ('girl:hazel', 'Hazel', 'girl', 'English', 'the hazel tree'),
  ('girl:stella', 'Stella', 'girl', 'Latin', 'star'),
  ('girl:daisy', 'Daisy', 'girl', 'English', 'day''s eye'),
  ('girl:freya', 'Freya', 'girl', 'Norse', 'lady'),
  ('girl:clara', 'Clara', 'girl', 'Latin', 'bright, clear'),
  ('girl:willow', 'Willow', 'girl', 'English', 'the willow tree'),
  ('girl:maisie', 'Maisie', 'girl', 'Scottish', 'pearl'),
  ('girl:iris', 'Iris', 'girl', 'Greek', 'rainbow'),
  ('girl:ellie', 'Ellie', 'girl', 'Greek', 'light'),
  ('girl:wren', 'Wren', 'girl', 'English', 'the little songbird'),
  ('girl:phoebe', 'Phoebe', 'girl', 'Greek', 'bright, radiant'),
  ('girl:nova', 'Nova', 'girl', 'Latin', 'new'),
  ('girl:lily', 'Lily', 'girl', 'English', 'the lily flower'),
  ('girl:violet', 'Violet', 'girl', 'Latin', 'the violet flower'),
  ('girl:ruby', 'Ruby', 'girl', 'Latin', 'red gemstone'),
  ('girl:pearl', 'Pearl', 'girl', 'English', 'pearl'),
  ('girl:grace', 'Grace', 'girl', 'Latin', 'grace'),
  ('girl:hope', 'Hope', 'girl', 'English', 'hope'),
  ('girl:joy', 'Joy', 'girl', 'English', 'joy'),
  ('girl:bella', 'Bella', 'girl', 'Italian', 'beautiful'),
  ('girl:sophie', 'Sophie', 'girl', 'Greek', 'wisdom'),
  ('girl:lucy', 'Lucy', 'girl', 'Latin', 'light'),
  ('girl:alice', 'Alice', 'girl', 'Germanic', 'noble'),
  ('girl:amelia', 'Amelia', 'girl', 'Germanic', 'work'),
  ('girl:ava', 'Ava', 'girl', 'Latin', 'bird'),
  ('girl:emma', 'Emma', 'girl', 'Germanic', 'whole, universal'),
  ('girl:chloe', 'Chloe', 'girl', 'Greek', 'green shoot'),
  ('girl:zoe', 'Zoe', 'girl', 'Greek', 'life'),
  ('girl:evie', 'Evie', 'girl', 'Hebrew', 'life'),
  ('girl:nora', 'Nora', 'girl', 'Greek', 'light'),
  ('girl:penny', 'Penny', 'girl', 'Greek', 'weaver'),
  ('girl:matilda', 'Matilda', 'girl', 'Germanic', 'mighty in battle'),
  ('girl:mabel', 'Mabel', 'girl', 'Latin', 'lovable'),
  ('girl:thea', 'Thea', 'girl', 'Greek', 'goddess'),
  ('girl:cora', 'Cora', 'girl', 'Greek', 'maiden'),
  ('girl:lyra', 'Lyra', 'girl', 'Greek', 'lyre'),
  ('girl:skye', 'Skye', 'girl', 'Scottish', 'misty isle'),
  ('girl:juniper', 'Juniper', 'girl', 'Latin', 'the juniper tree'),
  ('girl:margot', 'Margot', 'girl', 'French', 'pearl'),
  ('girl:esme', 'Esme', 'girl', 'French', 'esteemed'),
  ('girl:bonnie', 'Bonnie', 'girl', 'Scottish', 'pretty'),
  ('girl:harper', 'Harper', 'girl', 'English', 'harp player'),
  ('girl:sadie', 'Sadie', 'girl', 'Hebrew', 'princess'),
  ('girl:ophelia', 'Ophelia', 'girl', 'Greek', 'help'),
  ('girl:rosalie', 'Rosalie', 'girl', 'Latin', 'rose'),
  ('girl:seraphina', 'Seraphina', 'girl', 'Hebrew', 'fiery angel'),
  ('girl:fleur', 'Fleur', 'girl', 'French', 'flower'),
  ('girl:bea', 'Bea', 'girl', 'Latin', 'she who brings joy'),
  ('girl:goldie', 'Goldie', 'girl', 'English', 'golden'),
  ('girl:annie', 'Annie', 'girl', 'Hebrew', 'grace'),
  ('girl:winnie', 'Winnie', 'girl', 'Welsh', 'fair, blessed'),
  ('girl:tilly', 'Tilly', 'girl', 'Germanic', 'mighty'),
  ('girl:pippa', 'Pippa', 'girl', 'Greek', 'lover of horses'),
  ('girl:arabella', 'Arabella', 'girl', 'Latin', 'yielding to prayer'),
  ('girl:belle', 'Belle', 'girl', 'French', 'beautiful'),
  ('girl:cleo', 'Cleo', 'girl', 'Greek', 'glory'),
  ('girl:niamh', 'Niamh', 'girl', 'Irish', 'bright, radiant'),
  ('girl:sienna', 'Sienna', 'girl', 'Italian', 'reddish-brown'),
  ('girl:talia', 'Talia', 'girl', 'Hebrew', 'dew from heaven'),
  ('girl:zara', 'Zara', 'girl', 'Arabic', 'radiance'),
  ('girl:ayla', 'Ayla', 'girl', 'Turkish', 'halo of moonlight'),
  ('girl:anya', 'Anya', 'girl', 'Russian', 'grace'),
  ('girl:zuri', 'Zuri', 'girl', 'Swahili', 'beautiful'),
  ('girl:amara', 'Amara', 'girl', 'Igbo', 'grace'),
  ('girl:kaia', 'Kaia', 'girl', 'Scandinavian', 'pure'),
  ('girl:ada', 'Ada', 'girl', 'Germanic', 'noble'),
  ('girl:elsie', 'Elsie', 'girl', 'Hebrew', 'pledged to God'),
  ('girl:lottie', 'Lottie', 'girl', 'French', 'free'),
  ('girl:molly', 'Molly', 'girl', 'Irish', 'star of the sea'),
  ('girl:millie', 'Millie', 'girl', 'English', 'gentle strength'),
  ('girl:hattie', 'Hattie', 'girl', 'Germanic', 'ruler of the home'),
  ('girl:dottie', 'Dottie', 'girl', 'Greek', 'gift of God'),
  ('girl:effie', 'Effie', 'girl', 'Greek', 'well-spoken'),
  ('girl:honey', 'Honey', 'girl', 'English', 'sweet as honey'),
  ('girl:clementine', 'Clementine', 'girl', 'Latin', 'gentle, merciful'),
  ('girl:gemma', 'Gemma', 'girl', 'Italian', 'gem'),
  ('girl:jasmine', 'Jasmine', 'girl', 'Persian', 'the jasmine flower'),
  ('girl:leila', 'Leila', 'girl', 'Arabic', 'night'),
  ('girl:mae', 'Mae', 'girl', 'English', 'spring'),
  ('girl:naomi', 'Naomi', 'girl', 'Hebrew', 'pleasantness'),
  ('girl:olive', 'Olive', 'girl', 'Latin', 'olive tree'),
  ('girl:paloma', 'Paloma', 'girl', 'Spanish', 'dove'),
  ('girl:rhea', 'Rhea', 'girl', 'Greek', 'flowing'),
  ('girl:sunny', 'Sunny', 'girl', 'English', 'bright, cheerful'),
  ('girl:tessa', 'Tessa', 'girl', 'Greek', 'harvester'),
  ('girl:vera', 'Vera', 'girl', 'Russian', 'faith'),
  ('girl:aria', 'Aria', 'girl', 'Italian', 'air, melody'),
  ('girl:eloise', 'Eloise', 'girl', 'Germanic', 'healthy'),
  ('girl:delilah', 'Delilah', 'girl', 'Hebrew', 'delicate'),
  ('girl:celeste', 'Celeste', 'girl', 'Latin', 'heavenly'),
  ('girl:imogen', 'Imogen', 'girl', 'Celtic', 'maiden'),
  ('girl:primrose', 'Primrose', 'girl', 'English', 'first rose'),
  ('boy:leo', 'Leo', 'boy', 'Latin', 'lion'),
  ('boy:theo', 'Theo', 'boy', 'Greek', 'gift of God'),
  ('boy:milo', 'Milo', 'boy', 'Germanic', 'merciful'),
  ('boy:arlo', 'Arlo', 'boy', 'English', 'fortified hill'),
  ('boy:finn', 'Finn', 'boy', 'Irish', 'fair'),
  ('boy:teddy', 'Teddy', 'boy', 'English', 'wealthy guardian'),
  ('boy:oliver', 'Oliver', 'boy', 'Latin', 'olive tree'),
  ('boy:felix', 'Felix', 'boy', 'Latin', 'lucky, happy'),
  ('boy:jasper', 'Jasper', 'boy', 'Persian', 'treasurer'),
  ('boy:otis', 'Otis', 'boy', 'Germanic', 'wealth'),
  ('boy:noah', 'Noah', 'boy', 'Hebrew', 'rest, comfort'),
  ('boy:ezra', 'Ezra', 'boy', 'Hebrew', 'help'),
  ('boy:rory', 'Rory', 'boy', 'Irish', 'red king'),
  ('boy:hugo', 'Hugo', 'boy', 'Germanic', 'mind'),
  ('boy:asher', 'Asher', 'boy', 'Hebrew', 'happy, blessed'),
  ('boy:kai', 'Kai', 'boy', 'Hawaiian', 'sea'),
  ('boy:albie', 'Albie', 'boy', 'English', 'noble, bright'),
  ('boy:beau', 'Beau', 'boy', 'French', 'handsome'),
  ('boy:jude', 'Jude', 'boy', 'Hebrew', 'praised'),
  ('boy:rowan', 'Rowan', 'boy', 'Irish', 'the rowan tree'),
  ('boy:henry', 'Henry', 'boy', 'Germanic', 'ruler of the home'),
  ('boy:charlie', 'Charlie', 'boy', 'Germanic', 'free man'),
  ('boy:oscar', 'Oscar', 'boy', 'Irish', 'deer lover'),
  ('boy:archie', 'Archie', 'boy', 'Germanic', 'genuine, bold'),
  ('boy:alfie', 'Alfie', 'boy', 'English', 'elf counsel'),
  ('boy:freddie', 'Freddie', 'boy', 'Germanic', 'peaceful ruler'),
  ('boy:louie', 'Louie', 'boy', 'Germanic', 'famous warrior'),
  ('boy:jack', 'Jack', 'boy', 'English', 'God is gracious'),
  ('boy:max', 'Max', 'boy', 'Latin', 'greatest'),
  ('boy:luca', 'Luca', 'boy', 'Latin', 'light'),
  ('boy:ellis', 'Ellis', 'boy', 'Welsh', 'kind'),
  ('boy:remy', 'Remy', 'boy', 'French', 'oarsman'),
  ('boy:elijah', 'Elijah', 'boy', 'Hebrew', 'my God is Yahweh'),
  ('boy:isaac', 'Isaac', 'boy', 'Hebrew', 'he will laugh'),
  ('boy:levi', 'Levi', 'boy', 'Hebrew', 'joined'),
  ('boy:micah', 'Micah', 'boy', 'Hebrew', 'who is like God'),
  ('boy:gabriel', 'Gabriel', 'boy', 'Hebrew', 'God is my strength'),
  ('boy:samuel', 'Samuel', 'boy', 'Hebrew', 'God has heard'),
  ('boy:toby', 'Toby', 'boy', 'Hebrew', 'God is good'),
  ('boy:bodhi', 'Bodhi', 'boy', 'Sanskrit', 'awakening'),
  ('boy:ari', 'Ari', 'boy', 'Hebrew', 'lion'),
  ('boy:atlas', 'Atlas', 'boy', 'Greek', 'bearer of the heavens'),
  ('boy:casper', 'Casper', 'boy', 'Persian', 'treasurer'),
  ('boy:dexter', 'Dexter', 'boy', 'Latin', 'fortunate'),
  ('boy:eli', 'Eli', 'boy', 'Hebrew', 'ascended'),
  ('boy:emmett', 'Emmett', 'boy', 'Germanic', 'whole, universal'),
  ('boy:evan', 'Evan', 'boy', 'Welsh', 'God is gracious'),
  ('boy:frankie', 'Frankie', 'boy', 'Latin', 'free one'),
  ('boy:george', 'George', 'boy', 'Greek', 'farmer'),
  ('boy:harvey', 'Harvey', 'boy', 'Breton', 'battle worthy'),
  ('boy:hudson', 'Hudson', 'boy', 'English', 'son of Hugh'),
  ('boy:jonah', 'Jonah', 'boy', 'Hebrew', 'dove'),
  ('boy:lenny', 'Lenny', 'boy', 'Germanic', 'brave lion'),
  ('boy:lucas', 'Lucas', 'boy', 'Latin', 'light-giving'),
  ('boy:nico', 'Nico', 'boy', 'Greek', 'victory of the people'),
  ('boy:otto', 'Otto', 'boy', 'Germanic', 'fortune'),
  ('boy:sonny', 'Sonny', 'boy', 'English', 'little one'),
  ('boy:reggie', 'Reggie', 'boy', 'Latin', 'king'),
  ('boy:stanley', 'Stanley', 'boy', 'English', 'stony meadow'),
  ('boy:tommy', 'Tommy', 'boy', 'Aramaic', 'twin'),
  ('boy:wilder', 'Wilder', 'boy', 'English', 'wild one'),
  ('boy:rio', 'Rio', 'boy', 'Spanish', 'river'),
  ('boy:noel', 'Noel', 'boy', 'French', 'Christmas'),
  ('boy:ivo', 'Ivo', 'boy', 'Germanic', 'yew tree'),
  ('boy:monty', 'Monty', 'boy', 'French', 'mountain'),
  ('boy:huxley', 'Huxley', 'boy', 'English', 'Hugh''s meadow'),
  ('boy:orson', 'Orson', 'boy', 'Latin', 'bear cub'),
  ('boy:rupert', 'Rupert', 'boy', 'Germanic', 'bright fame'),
  ('boy:sebastian', 'Sebastian', 'boy', 'Greek', 'venerable'),
  ('boy:arthur', 'Arthur', 'boy', 'Celtic', 'bear'),
  ('boy:barney', 'Barney', 'boy', 'Aramaic', 'son of consolation'),
  ('boy:elio', 'Elio', 'boy', 'Greek', 'sun'),
  ('boy:austin', 'Austin', 'boy', 'Latin', 'magnificent'),
  ('boy:benji', 'Benji', 'boy', 'Hebrew', 'son of the right hand'),
  ('boy:billy', 'Billy', 'boy', 'Germanic', 'resolute protector'),
  ('boy:bobby', 'Bobby', 'boy', 'Germanic', 'bright fame'),
  ('boy:caleb', 'Caleb', 'boy', 'Hebrew', 'wholehearted'),
  ('boy:declan', 'Declan', 'boy', 'Irish', 'full of goodness'),
  ('boy:ethan', 'Ethan', 'boy', 'Hebrew', 'strong, firm'),
  ('boy:finley', 'Finley', 'boy', 'Irish', 'fair warrior'),
  ('boy:gus', 'Gus', 'boy', 'Latin', 'great'),
  ('boy:joey', 'Joey', 'boy', 'Hebrew', 'God will increase'),
  ('boy:kit', 'Kit', 'boy', 'Greek', 'bearer of Christ'),
  ('boy:leon', 'Leon', 'boy', 'Greek', 'lion'),
  ('boy:liam', 'Liam', 'boy', 'Irish', 'strong-willed protector'),
  ('boy:mason', 'Mason', 'boy', 'English', 'stoneworker'),
  ('boy:nate', 'Nate', 'boy', 'Hebrew', 'gift of God'),
  ('boy:oakley', 'Oakley', 'boy', 'English', 'oak meadow'),
  ('boy:ollie', 'Ollie', 'boy', 'Latin', 'olive tree'),
  ('boy:patrick', 'Patrick', 'boy', 'Latin', 'nobleman'),
  ('boy:rafael', 'Rafael', 'boy', 'Hebrew', 'God has healed'),
  ('boy:river', 'River', 'boy', 'English', 'river'),
  ('boy:ronan', 'Ronan', 'boy', 'Irish', 'little seal'),
  ('boy:silas', 'Silas', 'boy', 'Latin', 'of the forest'),
  ('boy:wyatt', 'Wyatt', 'boy', 'English', 'brave in war'),
  ('boy:zachary', 'Zachary', 'boy', 'Hebrew', 'God remembers'),
  ('boy:ziggy', 'Ziggy', 'boy', 'Germanic', 'victorious protector'),
  ('boy:bear', 'Bear', 'boy', 'English', 'bear'),
  ('boy:alexander', 'Alexander', 'boy', 'Greek', 'defender of the people'),
  ('boy:cody', 'Cody', 'boy', 'Irish', 'helpful');

-- ---------------------------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------------------------
create function bm_private.baby_member(out rid uuid, out my_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  select m.relationship_id, m.role into rid, my_role from public.bm_members m where m.user_id = auth.uid();
  if rid is null or bm_private.role_in(rid) is null then
    raise exception 'Join your partner before playing baby names' using errcode = '42501';
  end if;
end $$;

-- Pythagorean name number (letters a-z after removing accents), master numbers 11, 22, 33 kept, with Cheiro's
-- lucky stone, colour, day and planet. Just for fun; null when the name has no Latin letters.
create function bm_private.baby_numerology(nm text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare s text := regexp_replace(translate(lower(coalesce(nm, '')),
          'áàâäãåāéèêëēíìîïīóòôöõøōúùûüūýÿñçšžł', 'aaaaaaaeeeeeiiiiiooooooouuuuuyyncszl'), '[^a-z]', '', 'g');
  n int := 0; i int; k int; t jsonb;
begin
  if s = '' then return null; end if;
  for i in 1..length(s) loop n := n + ((ascii(substr(s, i, 1)) - 97) % 9) + 1; end loop;
  while n > 9 and n not in (11, 22, 33) loop
    n := (select sum(d::int) from regexp_split_to_table(n::text, '') d);
  end loop;
  k := case n when 11 then 2 when 22 then 4 when 33 then 6 else n end;
  t := (array[
    '{"title":"The Leader","stone":"Topaz","colour":"Gold","day":"Sunday","planet":"Sun"}',
    '{"title":"The Peacemaker","stone":"Moonstone","colour":"Cream","day":"Monday","planet":"Moon"}',
    '{"title":"The Creative","stone":"Amethyst","colour":"Purple","day":"Thursday","planet":"Jupiter"}',
    '{"title":"The Builder","stone":"Sapphire","colour":"Electric blue","day":"Saturday","planet":"Uranus"}',
    '{"title":"The Adventurer","stone":"Diamond","colour":"Silver grey","day":"Wednesday","planet":"Mercury"}',
    '{"title":"The Nurturer","stone":"Turquoise","colour":"Rose pink","day":"Friday","planet":"Venus"}',
    '{"title":"The Dreamer","stone":"Pearl","colour":"Sea green","day":"Monday","planet":"Neptune"}',
    '{"title":"The Achiever","stone":"Black pearl","colour":"Navy","day":"Saturday","planet":"Saturn"}',
    '{"title":"The Big Heart","stone":"Ruby","colour":"Crimson","day":"Tuesday","planet":"Mars"}'])[k]::jsonb;
  return t || jsonb_build_object('number', n, 'master', n > 9,
    'title', case n when 11 then 'The Visionary' when 22 then 'The Master Builder' when 33 then 'The Master Teacher' else t->>'title' end);
end $$;

-- The open pregnancy tracking's due date (null without one).
create function bm_private.baby_due(rid uuid) returns date language sql stable security definer set search_path = '' as $$
  select p.due_date from public.bm_pregnancies p where p.relationship_id = rid and p.status <> 'ended'
  order by p.created_at desc limit 1
$$;

-- Modern birthstones, birth flowers and the star sign for a due date.
create function bm_private.baby_due_facts(d date) returns jsonb language plpgsql immutable set search_path = '' as $$
declare mo int; md int; z text; zs text;
begin
  if d is null then return null; end if;
  mo := extract(month from d)::int; md := mo * 100 + extract(day from d)::int;
  select x.z, x.s into z, zs from (values
    (119, 'Capricorn', '♑'), (218, 'Aquarius', '♒'), (320, 'Pisces', '♓'), (419, 'Aries', '♈'), (520, 'Taurus', '♉'),
    (620, 'Gemini', '♊'), (722, 'Cancer', '♋'), (822, 'Leo', '♌'), (922, 'Virgo', '♍'), (1022, 'Libra', '♎'),
    (1121, 'Scorpio', '♏'), (1221, 'Sagittarius', '♐'), (1231, 'Capricorn', '♑')) x(upto, z, s)
  where md <= x.upto order by x.upto limit 1;
  return jsonb_build_object('due_date', d,
    'month', (array['January','February','March','April','May','June','July','August','September','October','November','December'])[mo],
    'birthstone', (array['Garnet','Amethyst','Aquamarine','Diamond','Emerald','Pearl','Ruby','Peridot','Sapphire','Opal','Topaz','Turquoise'])[mo],
    'also', (array['[]','[]','["Bloodstone"]','[]','[]','["Alexandrite","Moonstone"]','[]','["Spinel","Sardonyx"]','[]',
                   '["Tourmaline"]','["Citrine"]','["Tanzanite","Zircon"]'])[mo]::jsonb,
    'flower', (array['Carnation','Violet','Daffodil','Daisy','Lily of the valley','Rose','Larkspur','Gladiolus','Aster',
                     'Marigold','Chrysanthemum','Narcissus'])[mo],
    'zodiac', z, 'zodiac_symbol', zs);
end $$;

-- A name id as this couple plays it: their own names, or a built-in name. A built-in name the couple has since added
-- as their own resolves to their own row. Not found = not in their game.
create function bm_private.baby_resolve(rid uuid, nid uuid) returns public.bm_baby_names
language plpgsql stable security definer set search_path = '' as $$
declare n public.bm_baby_names; c public.bm_baby_names;
begin
  select * into n from public.bm_baby_names x where x.id = nid and (x.relationship_id is null or x.relationship_id = rid);
  if not found then raise exception 'That name isn''t in your game.' using errcode = '42501'; end if;
  if n.relationship_id is null then
    select * into c from public.bm_baby_names x where x.relationship_id = rid and x.gender = n.gender and lower(x.name) = lower(n.name);
    if found then return c; end if;
  end if;
  return n;
end $$;

-- One name as the caller sees it. Never the partner's vote. `with_page` adds Scott's page and always the numerology.
create function bm_private.baby_name_json(n public.bm_baby_names, v public.bm_baby_name_votes, mt public.bm_baby_name_matches,
  notes bigint, partner_note boolean, with_page boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', n.id, 'name', n.name, 'gender', n.gender, 'origin', n.origin, 'meaning', n.meaning,
    'built_in', n.relationship_id is null,
    'added_by', case when n.relationship_id is null or n.added_by is null then null
                     when n.added_by = auth.uid() then 'me' else 'partner' end,
    'mine', v.vote, 'my_crown', coalesce(v.crowned, false),
    'match', case when mt.matched_at is null then null else
      jsonb_build_object('matched_at', mt.matched_at, 'first_matched_at', mt.first_matched_at, 'decided_at', mt.decided_at,
        'has_details', mt.details is not null)
      || case when with_page then jsonb_build_object('details', mt.details, 'details_at', mt.details_at) else '{}'::jsonb end end,
    'notes', coalesce(notes, 0), 'partner_note', coalesce(partner_note, false),
    'numerology', case when with_page or mt.matched_at is not null then bm_private.baby_numerology(n.name) end,
    'created_at', n.created_at)
$$;

create function bm_private.baby_name_view(rid uuid, nid uuid, with_page boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select bm_private.baby_name_json(n, v, mt,
    (select count(*) from public.bm_baby_name_notes x where x.relationship_id = rid and x.name_id = n.id
       and (x.author_id = auth.uid() or not x.is_private)),
    exists(select 1 from public.bm_baby_name_notes x where x.relationship_id = rid and x.name_id = n.id
       and x.author_id is distinct from auth.uid() and not x.is_private),
    with_page)
  from public.bm_baby_names n
  left join public.bm_baby_name_votes v on v.relationship_id = rid and v.name_id = n.id and v.user_id = auth.uid()
  left join public.bm_baby_name_matches mt on mt.relationship_id = rid and mt.name_id = n.id
  where n.id = nid
$$;

-- Match when both current members heart the name; otherwise the match pauses and its crowns and "decided" clear.
-- True when the match has just switched on.
create function bm_private.baby_match_sync(rid uuid, nid uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare hearts int; was timestamptz; had boolean;
begin
  select count(*) into hearts from public.bm_baby_name_votes v
   where v.relationship_id = rid and v.name_id = nid and v.vote = 'heart' and bm_private.member_of(rid, v.user_id);
  select true, x.matched_at into had, was from public.bm_baby_name_matches x where x.relationship_id = rid and x.name_id = nid;
  if hearts >= 2 then
    insert into public.bm_baby_name_matches(relationship_id, name_id, matched_at) values (rid, nid, now())
    on conflict (relationship_id, name_id) do update set matched_at = coalesce(bm_baby_name_matches.matched_at, now());
    return was is null;
  end if;
  if had then
    update public.bm_baby_name_matches x set matched_at = null, decided_at = null where x.relationship_id = rid and x.name_id = nid;
    update public.bm_baby_name_votes x set crowned = false where x.relationship_id = rid and x.name_id = nid and x.crowned;
  end if;
  return false;
end $$;

-- "Decided" = the one current match of that gender both members crowned. Returns the name that has just become decided.
create function bm_private.baby_decided_sync(rid uuid, g text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare winner uuid; newly uuid;
begin
  select mt.name_id into winner from public.bm_baby_name_matches mt join public.bm_baby_names n on n.id = mt.name_id
   where mt.relationship_id = rid and mt.matched_at is not null and n.gender = g
     and (select count(*) from public.bm_baby_name_votes v where v.relationship_id = rid and v.name_id = mt.name_id
          and v.crowned and bm_private.member_of(rid, v.user_id)) >= 2
   limit 1;
  update public.bm_baby_name_matches mt set decided_at = null
   where mt.relationship_id = rid and mt.decided_at is not null and mt.name_id is distinct from winner
     and exists(select 1 from public.bm_baby_names n where n.id = mt.name_id and n.gender = g);
  if winner is not null then
    update public.bm_baby_name_matches x set decided_at = now() where x.relationship_id = rid and x.name_id = winner and x.decided_at is null
    returning x.name_id into newly;
  end if;
  return newly;
end $$;

-- A built-in name the couple adds as their own: carry over the couple's votes, match, notes and inbox items.
create function bm_private.baby_adopt(rid uuid, old_id uuid, new_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.bm_baby_name_votes(relationship_id, name_id, user_id, vote, crowned, updated_at)
  select v.relationship_id, new_id, v.user_id, v.vote, v.crowned, v.updated_at from public.bm_baby_name_votes v
   where v.relationship_id = rid and v.name_id = old_id
  on conflict (relationship_id, name_id, user_id) do nothing;
  delete from public.bm_baby_name_votes v where v.relationship_id = rid and v.name_id = old_id;
  insert into public.bm_baby_name_matches(relationship_id, name_id, matched_at, first_matched_at, decided_at, details, details_at)
  select x.relationship_id, new_id, x.matched_at, x.first_matched_at, x.decided_at, x.details, x.details_at
    from public.bm_baby_name_matches x where x.relationship_id = rid and x.name_id = old_id
  on conflict (relationship_id, name_id) do nothing;
  delete from public.bm_baby_name_matches x where x.relationship_id = rid and x.name_id = old_id;
  update public.bm_baby_name_notes x set name_id = new_id where x.relationship_id = rid and x.name_id = old_id;
  update public.bm_notifications x set item_id = new_id where x.relationship_id = rid and x.item_type = 'baby_name' and x.item_id = old_id;
end $$;

-- Inbox items (kinds contraception_baby_*: the "Family planning" mute switch). New names and matches gather into one
-- item per person; while that item is unread only its words change (created_at stays, so the push and email
-- triggers don't fire again). Decided and notes use one item per name.
create function bm_private.baby_notify(rid uuid, recipient uuid, what text, nid uuid, extra text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare k text := 'contraception_baby_' || case what when 'new' then 'name' else what end;
  item uuid := case when what in ('new', 'match') then md5(rid::text || ':baby:' || what || ':' || recipient::text)::uuid else nid end;
  me_title text := bm_private.title_of(rid, bm_private.member_role(rid, auth.uid()));
  nm text := (select n.name from public.bm_baby_names n where n.id = nid);
  since timestamptz; cnt int; heading text; msg text;
begin
  if recipient is null or nm is null then return; end if;
  select x.created_at into since from public.bm_notifications x
   where x.user_id = recipient and x.kind = k and x.item_type = 'baby_name' and x.item_id = item and x.read_at is null;
  if what = 'new' then
    heading := 'New baby names to heart 🎀';
    select count(*) into cnt from public.bm_baby_names n where n.relationship_id = rid
      and not exists(select 1 from public.bm_baby_name_votes v where v.relationship_id = rid and v.name_id = n.id and v.user_id = recipient);
    msg := case when since is null or cnt <= 1 then me_title || ' added ' || nm || '.' else cnt || ' names are waiting for your heart.' end;
  elsif what = 'match' then
    heading := 'It''s a match 💞';
    select count(*) into cnt from public.bm_baby_name_matches x
     where x.relationship_id = rid and x.matched_at is not null and x.first_matched_at >= coalesce(since, now());
    msg := case when since is null or cnt <= 1 then 'You both love ' || nm || '.' else cnt || ' new matches in your baby names.' end;
  elsif what = 'decided' then
    heading := 'It''s decided 👑'; msg := 'You both crowned ' || nm || '.';
  else
    heading := 'A note on ' || nm || ' 📝'; msg := me_title || ': ' || left(coalesce(extra, ''), 140);
  end if;
  if since is not null then
    update public.bm_notifications x set title = left(heading, 200), body = left(msg, 2000)
     where x.user_id = recipient and x.kind = k and x.item_type = 'baby_name' and x.item_id = item;
  else
    perform bm_private.notify_upsert(rid, recipient, k, 'baby_name', item, heading, msg);
  end if;
end $$;

-- Scott's name page: exactly these keys, text and short lists within these limits.
create function bm_private.baby_details_valid(d jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(d) = 'object'
    and (select count(*) from jsonb_object_keys(d)) = 12
    and (select bool_and(jsonb_typeof(d->t.k) = 'string' and char_length(d->>t.k) <= t.lim) from (values
          ('meaning', 300), ('origin', 120), ('pronunciation', 80), ('vibe', 200), ('popularity', 200),
          ('fun_fact', 300), ('scott_says', 300)) t(k, lim))
    and (select bool_and(jsonb_typeof(d->t.k) = 'array' and jsonb_array_length(d->t.k) <= t.cnt
          and not exists(select 1 from jsonb_array_elements(d->t.k) e where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > t.lim))
         from (values ('nicknames', 8, 30), ('famous', 6, 80), ('personality', 6, 30), ('middle_names', 8, 30),
               ('sibling_names', 8, 30)) t(k, cnt, lim)), false)
$$;

-- For Scott: the couple's matches and their notes only. Never votes, passes or crowns (they stay secret).
create function bm_private.scott_baby_names(rid uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'matches', coalesce(jsonb_agg(jsonb_build_object('name', n.name, 'gender', n.gender, 'decided', mt.decided_at is not null,
        'origin', n.origin, 'meaning', n.meaning,
        'notes', (select coalesce(jsonb_agg(jsonb_build_object('by', bm_private.member_role(rid, x.author_id), 'private', x.is_private,
            'body', left(x.body, 300)) order by x.created_at), '[]'::jsonb)
          from public.bm_baby_name_notes x where x.relationship_id = rid and x.name_id = n.id))
      order by mt.first_matched_at), '[]'::jsonb),
    'counts', jsonb_build_object('girls', count(*) filter (where n.gender = 'girl'), 'boys', count(*) filter (where n.gender = 'boy')))
  from public.bm_baby_name_matches mt join public.bm_baby_names n on n.id = mt.name_id
  where mt.relationship_id = rid and mt.matched_at is not null
$$;

-- ---------------------------------------------------------------------------------------------
-- RPCs (signed-in members only)
-- ---------------------------------------------------------------------------------------------
-- Everything the game shows, in deck order: names still to vote on first (the couple's own, newest first, then the
-- built-in names you asked for, shuffled for you), then the ones you've voted on, newest vote first.
create function public.bm_baby_names_board() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m record; me uuid := auth.uid(); sg boolean := false; sb boolean := false; items jsonb; d date;
begin
  select * into m from bm_private.baby_member();
  select p.suggest_girls, p.suggest_boys into sg, sb from public.bm_baby_name_prefs p where p.relationship_id = m.rid and p.user_id = me;
  sg := coalesce(sg, false); sb := coalesce(sb, false);
  select coalesce(jsonb_agg(bm_private.baby_name_json(n, v, mt, nt.cnt, nt.partner_note, false) order by
      (v.vote is not null),
      case when v.vote is null then (n.relationship_id is null) end,
      case when v.vote is null and n.relationship_id is not null then n.created_at end desc nulls last,
      case when v.vote is not null then v.updated_at end desc nulls last,
      md5(me::text || n.id::text)), '[]'::jsonb)
    into items
  from public.bm_baby_names n
  left join public.bm_baby_name_votes v on v.relationship_id = m.rid and v.name_id = n.id and v.user_id = me
  left join public.bm_baby_name_matches mt on mt.relationship_id = m.rid and mt.name_id = n.id and mt.matched_at is not null
  left join (select x.name_id, count(*) filter (where x.author_id = me or not x.is_private) cnt,
                    bool_or(x.author_id is distinct from me and not x.is_private) partner_note
               from public.bm_baby_name_notes x where x.relationship_id = m.rid group by x.name_id) nt on nt.name_id = n.id
  where n.relationship_id = m.rid
     or (n.relationship_id is null
         and not exists(select 1 from public.bm_baby_names c where c.relationship_id = m.rid and c.gender = n.gender and lower(c.name) = lower(n.name))
         and ((n.gender = 'girl' and sg) or (n.gender = 'boy' and sb) or v.name_id is not null or mt.name_id is not null
              or coalesce(nt.partner_note, false)));
  d := bm_private.baby_due(m.rid);
  return jsonb_build_object(
    'my_role', m.my_role,
    'suggestions', jsonb_build_object('girls', sg, 'boys', sb),
    'due', bm_private.baby_due_facts(d),
    'counts', (select jsonb_build_object(
        'to_vote', count(*) filter (where i->>'mine' is null),
        'hearted', count(*) filter (where i->>'mine' = 'heart'),
        'passed', count(*) filter (where i->>'mine' = 'pass'),
        'matches', count(*) filter (where jsonb_typeof(i->'match') = 'object'),
        'girl_matches', count(*) filter (where jsonb_typeof(i->'match') = 'object' and i->>'gender' = 'girl'),
        'boy_matches', count(*) filter (where jsonb_typeof(i->'match') = 'object' and i->>'gender' = 'boy'),
        'added_by_me', count(*) filter (where i->>'added_by' = 'me'))
      from jsonb_array_elements(items) i),
    'decided', jsonb_build_object(
      'girl', (select jsonb_build_object('id', n.id, 'name', n.name) from public.bm_baby_name_matches x join public.bm_baby_names n on n.id = x.name_id
               where x.relationship_id = m.rid and x.matched_at is not null and x.decided_at is not null and n.gender = 'girl' limit 1),
      'boy', (select jsonb_build_object('id', n.id, 'name', n.name) from public.bm_baby_name_matches x join public.bm_baby_names n on n.id = x.name_id
              where x.relationship_id = m.rid and x.matched_at is not null and x.decided_at is not null and n.gender = 'boy' limit 1)),
    'names', items);
end $$;

-- One name page: the name (Scott's page and numerology included), its notes (shared ones and your private ones) and
-- the baby's birthstone, flower and star sign once tracking has a due date.
create function public.bm_baby_name_card(name_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare m record; n public.bm_baby_names;
begin
  select * into m from bm_private.baby_member();
  n := bm_private.baby_resolve(m.rid, bm_baby_name_card.name_id);
  return jsonb_build_object(
    'name', bm_private.baby_name_view(m.rid, n.id, true),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'mine', x.author_id is not distinct from auth.uid(),
        'author_role', bm_private.member_role(m.rid, x.author_id), 'body', x.body, 'is_private', x.is_private,
        'created_at', x.created_at, 'updated_at', x.updated_at) order by x.created_at), '[]'::jsonb)
      from public.bm_baby_name_notes x where x.relationship_id = m.rid and x.name_id = n.id and (x.author_id = auth.uid() or not x.is_private)),
    'due', bm_private.baby_due_facts(bm_private.baby_due(m.rid)));
end $$;

-- Add it: adding a name hearts it for you. A name the couple already has is hearted, not added twice; a built-in name
-- becomes the couple's own (so the partner sees it without asking for suggestions).
create function public.bm_baby_name_add(name text, gender text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m record; nm text; g text := lower(btrim(coalesce(bm_baby_name_add.gender, ''))); n public.bm_baby_names; b public.bm_baby_names;
  created boolean := false; adopted boolean := false; first boolean; just boolean;
begin
  select * into m from bm_private.baby_member();
  if g not in ('girl', 'boy') then raise exception 'Pick Girl or Boy.' using errcode = '22023'; end if;
  nm := regexp_replace(btrim(coalesce(bm_baby_name_add.name, '')), '\s+', ' ', 'g');
  if nm ~ '[[:cntrl:]]' or nm ~ '[0-9<>{}\[\]|\\/@#$%^&*=+_~"!?;:,()]' then
    raise exception 'Just the name — no numbers or symbols.' using errcode = '22023';
  end if;
  if char_length(nm) not between 1 and 40 then raise exception 'Names are 1–40 letters.' using errcode = '22023'; end if;
  if nm = lower(nm) then nm := initcap(nm); end if;
  perform bm_private.lock_relationship(m.rid);
  select * into n from public.bm_baby_names x where x.relationship_id = m.rid and x.gender = g and lower(x.name) = lower(nm);
  if not found then
    if (select count(*) from public.bm_baby_names x where x.relationship_id = m.rid) >= 500 then
      raise exception 'That''s 500 names — time to pick! 💞' using errcode = '22023';
    end if;
    select * into b from public.bm_baby_names x where x.relationship_id is null and x.gender = g and lower(x.name) = lower(nm);
    adopted := found;
    insert into public.bm_baby_names(relationship_id, name, gender, origin, meaning, added_by)
    values (m.rid, nm, g, coalesce(b.origin, ''), coalesce(b.meaning, ''), auth.uid()) returning * into n;
    created := true;
    if adopted then perform bm_private.baby_adopt(m.rid, b.id, n.id); end if;
  end if;
  first := not exists(select 1 from public.bm_baby_name_matches x where x.relationship_id = m.rid and x.name_id = n.id);
  insert into public.bm_baby_name_votes(relationship_id, name_id, user_id, vote) values (m.rid, n.id, auth.uid(), 'heart')
  on conflict (relationship_id, name_id, user_id) do update set vote = 'heart', updated_at = now()
    where public.bm_baby_name_votes.vote <> 'heart';
  just := bm_private.baby_match_sync(m.rid, n.id);
  if just and first then
    perform bm_private.emit(m.rid, 'baby_name_match', 'baby_name', n.id, jsonb_build_object('name', n.name, 'gender', n.gender));
    perform bm_private.baby_notify(m.rid, bm_private.partner_of(m.rid, auth.uid()), 'match', n.id);
  elsif created then
    perform bm_private.baby_notify(m.rid, bm_private.partner_of(m.rid, auth.uid()), 'new', n.id);
  end if;
  return jsonb_build_object('name', bm_private.baby_name_view(m.rid, n.id, false), 'created', created, 'adopted', adopted,
    'just_matched', just);
end $$;

-- Heart, pass, or null to take your vote back. Your vote stays yours: the partner only ever learns about a match.
create function public.bm_baby_name_vote(name_id uuid, vote text) returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m record; n public.bm_baby_names; first boolean; just boolean;
begin
  select * into m from bm_private.baby_member();
  if bm_baby_name_vote.vote is not null and bm_baby_name_vote.vote not in ('heart', 'pass') then
    raise exception 'Heart or pass.' using errcode = '22023';
  end if;
  perform bm_private.lock_relationship(m.rid);
  n := bm_private.baby_resolve(m.rid, bm_baby_name_vote.name_id);
  if bm_baby_name_vote.vote is null then
    delete from public.bm_baby_name_votes x where x.relationship_id = m.rid and x.name_id = n.id and x.user_id = auth.uid();
  else
    insert into public.bm_baby_name_votes(relationship_id, name_id, user_id, vote) values (m.rid, n.id, auth.uid(), bm_baby_name_vote.vote)
    on conflict (relationship_id, name_id, user_id) do update
      set vote = excluded.vote, crowned = public.bm_baby_name_votes.crowned and excluded.vote = 'heart', updated_at = now();
  end if;
  first := not exists(select 1 from public.bm_baby_name_matches x where x.relationship_id = m.rid and x.name_id = n.id);
  just := bm_private.baby_match_sync(m.rid, n.id);
  if just and first then
    perform bm_private.emit(m.rid, 'baby_name_match', 'baby_name', n.id, jsonb_build_object('name', n.name, 'gender', n.gender));
    perform bm_private.baby_notify(m.rid, bm_private.partner_of(m.rid, auth.uid()), 'match', n.id);
  end if;
  perform bm_private.baby_decided_sync(m.rid, n.gender);
  return jsonb_build_object('name', bm_private.baby_name_view(m.rid, n.id, false), 'just_matched', just);
end $$;

-- Your one secret crown per gender, on a current match. Both crowns on one name = decided.
create function public.bm_baby_name_crown(name_id uuid, crowned boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m record; n public.bm_baby_names; newly uuid;
begin
  select * into m from bm_private.baby_member();
  perform bm_private.lock_relationship(m.rid);
  n := bm_private.baby_resolve(m.rid, bm_baby_name_crown.name_id);
  if not exists(select 1 from public.bm_baby_name_matches x where x.relationship_id = m.rid and x.name_id = n.id and x.matched_at is not null) then
    raise exception 'Heart it together first.' using errcode = '22023';
  end if;
  if coalesce(bm_baby_name_crown.crowned, false) then
    update public.bm_baby_name_votes v set crowned = false
     where v.relationship_id = m.rid and v.user_id = auth.uid() and v.crowned and v.name_id <> n.id
       and exists(select 1 from public.bm_baby_names x where x.id = v.name_id and x.gender = n.gender);
    update public.bm_baby_name_votes v set crowned = true, updated_at = now()
     where v.relationship_id = m.rid and v.name_id = n.id and v.user_id = auth.uid() and v.vote = 'heart';
  else
    update public.bm_baby_name_votes v set crowned = false where v.relationship_id = m.rid and v.name_id = n.id and v.user_id = auth.uid();
  end if;
  newly := bm_private.baby_decided_sync(m.rid, n.gender);
  if newly is not null then
    perform bm_private.emit(m.rid, 'baby_name_decided', 'baby_name', newly,
      (select jsonb_build_object('name', x.name, 'gender', x.gender) from public.bm_baby_names x where x.id = newly));
    perform bm_private.baby_notify(m.rid, bm_private.partner_of(m.rid, auth.uid()), 'decided', newly);
  end if;
  return jsonb_build_object('name', bm_private.baby_name_view(m.rid, n.id, false), 'just_decided', newly is not null);
end $$;

-- Only the one who added a name removes it, for both (its votes, match, notes and inbox items go with it).
create function public.bm_baby_name_remove(name_id uuid) returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m record; n public.bm_baby_names;
begin
  select * into m from bm_private.baby_member();
  perform bm_private.lock_relationship(m.rid);
  n := bm_private.baby_resolve(m.rid, bm_baby_name_remove.name_id);
  if n.relationship_id is null then raise exception 'Built-in names can''t be removed — pass instead.' using errcode = '22023'; end if;
  if n.added_by is distinct from auth.uid() then raise exception 'Only the one who added it can remove it.' using errcode = '42501'; end if;
  delete from public.bm_notifications x where x.relationship_id = m.rid and x.item_type = 'baby_name' and x.item_id = n.id;
  delete from public.bm_baby_names x where x.id = n.id;
end $$;

-- Saves Scott's name page (written by bm-host mode "baby_name", which never writes itself). Matched names only.
create function public.bm_baby_name_details_save(name_id uuid, details jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m record; n public.bm_baby_names;
begin
  select * into m from bm_private.baby_member();
  n := bm_private.baby_resolve(m.rid, bm_baby_name_details_save.name_id);
  if not exists(select 1 from public.bm_baby_name_matches x where x.relationship_id = m.rid and x.name_id = n.id) then
    raise exception 'Heart it together first.' using errcode = '22023';
  end if;
  if not bm_private.baby_details_valid(bm_baby_name_details_save.details) then
    raise exception 'That name page isn''t valid.' using errcode = '22023';
  end if;
  update public.bm_baby_name_matches x set details = bm_baby_name_details_save.details, details_at = now()
   where x.relationship_id = m.rid and x.name_id = n.id;
  return bm_private.baby_name_view(m.rid, n.id, true);
end $$;

-- Built-in starter names stay hidden until you ask for them: girls, boys, both or none (null keeps a setting).
create function public.bm_baby_names_suggest(girls boolean default null, boys boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m record; p public.bm_baby_name_prefs;
begin
  select * into m from bm_private.baby_member();
  insert into public.bm_baby_name_prefs(relationship_id, user_id, suggest_girls, suggest_boys)
  values (m.rid, auth.uid(), coalesce(girls, false), coalesce(boys, false))
  on conflict (relationship_id, user_id) do update
    set suggest_girls = coalesce(bm_baby_names_suggest.girls, public.bm_baby_name_prefs.suggest_girls),
        suggest_boys = coalesce(bm_baby_names_suggest.boys, public.bm_baby_name_prefs.suggest_boys), updated_at = now()
  returning * into p;
  return jsonb_build_object('girls', p.suggest_girls, 'boys', p.suggest_boys);
end $$;

-- Notes on a name: create (note_id null) or edit your own. Shared notes tell the partner; private ones are yours alone.
create function public.bm_baby_name_note_save(note_id uuid, name_id uuid, body text, private_note boolean default false)
returns public.bm_baby_name_notes language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m record; n public.bm_baby_names; x public.bm_baby_name_notes; was_private boolean;
  b text := btrim(coalesce(bm_baby_name_note_save.body, '')); priv boolean := coalesce(bm_baby_name_note_save.private_note, false);
begin
  select * into m from bm_private.baby_member();
  if char_length(b) not between 1 and 1000 then raise exception 'Notes are 1–1000 characters.' using errcode = '22023'; end if;
  if bm_baby_name_note_save.note_id is null then
    perform bm_private.lock_relationship(m.rid);
    n := bm_private.baby_resolve(m.rid, bm_baby_name_note_save.name_id);
    if (select count(*) from public.bm_baby_name_notes y where y.relationship_id = m.rid and y.name_id = n.id) >= 100 then
      raise exception 'This name already has 100 notes.' using errcode = '22023';
    end if;
    insert into public.bm_baby_name_notes(relationship_id, name_id, author_id, is_private, body)
    values (m.rid, n.id, auth.uid(), priv, b) returning * into x;
    was_private := true;
  else
    select y.is_private into was_private from public.bm_baby_name_notes y
     where y.id = bm_baby_name_note_save.note_id and y.relationship_id = m.rid and y.author_id = auth.uid();
    update public.bm_baby_name_notes y set body = b, is_private = priv, updated_at = now()
     where y.id = bm_baby_name_note_save.note_id and y.relationship_id = m.rid and y.author_id = auth.uid() returning * into x;
    if not found then raise exception 'You can only edit your own notes.' using errcode = '42501'; end if;
  end if;
  if not priv and was_private then
    perform bm_private.baby_notify(m.rid, bm_private.partner_of(m.rid, auth.uid()), 'note', x.name_id, b);
  end if;
  return x;
end $$;

create function public.bm_baby_name_note_delete(note_id uuid) returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m record;
begin
  select * into m from bm_private.baby_member();
  delete from public.bm_baby_name_notes y where y.id = bm_baby_name_note_delete.note_id and y.relationship_id = m.rid and y.author_id = auth.uid();
  if not found then raise exception 'You can only delete your own notes.' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Scott sees the matches: bm_scott_couple_data, same body as 20261023050000 plus the baby_names line.
-- ---------------------------------------------------------------------------------------------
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
        'status', c.status, 'cost', c.cost, 'at', c.claimed_at)), '[]')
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

-- ---------------------------------------------------------------------------------------------
-- Privileges, realtime
-- ---------------------------------------------------------------------------------------------
alter publication supabase_realtime add table public.bm_baby_names, public.bm_baby_name_matches, public.bm_baby_name_notes;

revoke all on function bm_private.baby_member(), bm_private.baby_numerology(text), bm_private.baby_due(uuid),
  bm_private.baby_due_facts(date), bm_private.baby_resolve(uuid, uuid),
  bm_private.baby_name_json(public.bm_baby_names, public.bm_baby_name_votes, public.bm_baby_name_matches, bigint, boolean, boolean),
  bm_private.baby_name_view(uuid, uuid, boolean), bm_private.baby_match_sync(uuid, uuid), bm_private.baby_decided_sync(uuid, text),
  bm_private.baby_adopt(uuid, uuid, uuid), bm_private.baby_notify(uuid, uuid, text, uuid, text), bm_private.baby_details_valid(jsonb),
  bm_private.scott_baby_names(uuid)
  from public, anon, authenticated;

revoke all on function public.bm_baby_names_board(), public.bm_baby_name_card(uuid), public.bm_baby_name_add(text, text),
  public.bm_baby_name_vote(uuid, text), public.bm_baby_name_crown(uuid, boolean), public.bm_baby_name_remove(uuid),
  public.bm_baby_name_details_save(uuid, jsonb), public.bm_baby_names_suggest(boolean, boolean),
  public.bm_baby_name_note_save(uuid, uuid, text, boolean), public.bm_baby_name_note_delete(uuid)
  from public, anon;

grant execute on function public.bm_baby_names_board(), public.bm_baby_name_card(uuid), public.bm_baby_name_add(text, text),
  public.bm_baby_name_vote(uuid, text), public.bm_baby_name_crown(uuid, boolean), public.bm_baby_name_remove(uuid),
  public.bm_baby_name_details_save(uuid, jsonb), public.bm_baby_names_suggest(boolean, boolean),
  public.bm_baby_name_note_save(uuid, uuid, text, boolean), public.bm_baby_name_note_delete(uuid)
  to authenticated;

notify pgrst, 'reload schema';
