-- Rebuild Part B Phase 8: three built-in Circle positions brought in line with the library's content rule (decision 20:
-- nothing goes in or over the mouth, nothing pulls on the neck). Owner approved the change on 2026-10-22.
--   - Rank 50 "Gagged Doggy" becomes "Silenced Doggy": a rule of silence with the dropped-object stop signal, no gag.
--   - Rank 13 "Collar & Leash Doggy" and rank 69 "Leashed Oral": the leash is held, never tugged or pulled.
--   - Text only: ids, ranks, categories, intensities and gear are unchanged, so every couple's marks, notes, unlocks and
--     tasks that point at these positions stay as they are. The library copies follow through the bm_position_to_library
--     trigger (name, description, gear, safety). Only rank 50's softer variant is edited in the library, because it said
--     "a rule of silence instead of a gag".
--   - Matched by rank AND the old name, so the migration changes nothing if a position was already edited by hand.
--   - Content only: no couple's data is touched, so no snapshot is taken.
--   - The current app's Circle shows the new text and the new name straight away.
-- Rollback (new migration): restore the old text quoted above each update.

-- Rank 50. Old name: Gagged Doggy
-- Old summary: Doggy style wearing a ball gag, with drool and muffled sounds part of the fun.
-- Old safety:  Swap the spoken safeword for dropping a held object or a tap signal. Never use a gag with a blocked nose or nausea.
-- Old gear:    {"Ball gag","Small object to drop"}
update public.bm_positions set
  name = $c$Silenced Doggy$c$,
  summary = $c$Doggy style under a rule of silence: every sound is kept quiet by choice, and nothing goes in or over the mouth.$c$,
  safety = $c$Silence is a rule, not a gag: nothing goes in or over the mouth or nose. Swap the spoken safeword for dropping a held object or a tap signal, test it before you start, and stop at once on either.$c$,
  gear = array[$c$Small object to drop$c$],
  updated_at = now()
where relationship_id is null and rank = 50 and name = $c$Gagged Doggy$c$;

-- Rank 13. Old summary: Doggy style with a collar on and the leash held from behind, used for small tugs and control.
-- Old safety: Fit two fingers under the collar. Tug gently and briefly, and never put sustained pressure on the neck.
update public.bm_positions set
  summary = $c$Doggy style with a collar on and the leash held from behind, for control and closeness.$c$,
  safety = $c$Fit two fingers under the collar. The leash is held, never tugged or pulled: any guiding pull goes on a wrist cuff, never the neck. Take the collar off at once if it feels tight.$c$,
  updated_at = now()
where relationship_id is null and rank = 13 and name = $c$Collar & Leash Doggy$c$;

-- Rank 69. Old summary: Kneeling oral with a collar and leash used to guide pace and depth.
-- Old safety: Short gentle tugs only, never sustained pull on the neck.
update public.bm_positions set
  summary = $c$Kneeling oral with a collar and a leash held loosely, while the kneeling partner sets the pace and depth.$c$,
  safety = $c$The leash is held, never tugged or pulled, and nothing presses on the neck. The kneeling partner sets the pace and depth and taps to stop, and the other stops at once on a tap.$c$,
  updated_at = now()
where relationship_id is null and rank = 69 and name = $c$Leashed Oral$c$;

-- The library copy of rank 50. Old softer variant: A rule of silence instead of a gag.
update public.bm_library_entries e set
  softer = $c$Quiet rather than silent: murmurs and soft sounds are fine, and the rule starts for the last few minutes only.$c$,
  updated_at = now()
from public.bm_positions p
where p.relationship_id is null and p.rank = 50 and p.name = $c$Silenced Doggy$c$
  and e.id = p.id and e.section = 'positions';

do $$ begin
  if (select count(*) from public.bm_positions where relationship_id is null
        and ((rank = 50 and name = 'Silenced Doggy') or (rank = 13 and name = 'Collar & Leash Doggy')
          or (rank = 69 and name = 'Leashed Oral'))) <> 3 then
    raise exception 'the three position rewrites did not all apply';
  end if;
  if exists(select 1 from public.bm_positions where relationship_id is null and rank in (13, 50, 69)
        and (safety ~* 'tug gently|small tugs|sustained pull|ball gag|a gag|gagged' and safety !~* 'never|nothing goes')) then
    raise exception 'an old tug or gag instruction is still in a position note';
  end if;
  if (select count(*) from public.bm_library_entries e join public.bm_positions p on p.id = e.id
        where e.section = 'positions' and p.relationship_id is null and p.rank in (13, 50, 69)
          and e.name = p.name and e.safety = p.safety and e.description = p.summary) <> 3 then
    raise exception 'the library copies did not follow the three positions';
  end if;
end $$;
