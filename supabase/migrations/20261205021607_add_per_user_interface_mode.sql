alter table public.bm_profiles
  add column if not exists ui_mode text;

alter table public.bm_profiles
  drop constraint if exists bm_profiles_ui_mode_check;

alter table public.bm_profiles
  add constraint bm_profiles_ui_mode_check
  check (ui_mode is null or ui_mode in ('original', 'arcade'));

comment on column public.bm_profiles.ui_mode is
  'Per-user interface preference. NULL means the user has not selected a mode yet. Shared app data remains unchanged.';
