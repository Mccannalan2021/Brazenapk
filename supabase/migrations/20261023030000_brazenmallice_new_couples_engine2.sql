-- New couples start on engine 2 (Backend task 2d7bb3280b, ask 1). The mobile app is dropping its engine-1 code paths, and
-- the only real couple (1968c5cd…) is already on engine 2, so a couple created by bm_create_relationship (which relies on
-- the column default) must start on engine 2 as well. A new couple has no engine-1 notes to copy, and the rest of what
-- the switch sets up is created on first use: bm_pet_save creates her pet, bm_pet_settings_save the pet settings, and
-- pet status reads defaults until then. Existing relationships are untouched (a default only applies to new rows).
-- Catalog-only change: brief lock on bm_relationships, no rewrite, no data change, no grant change.
-- Rollback (new migration): alter table public.bm_relationships alter column engine_version set default 1;

alter table public.bm_relationships alter column engine_version set default 2;
