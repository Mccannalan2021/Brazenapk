-- Baby-name discovery catalog, imported from Onomaverse Names Datasets v2026.10.
-- Attribution: Names data from Onomaverse (https://onomaverse.com/datasets), licensed CC BY 4.0.
-- The source contains country-level name frequency and gender records; counts are intentionally not imported.
-- The original CSV SHA-256 is 0cfcc75add9651bd33cb1894feb2e06277bd138f5b06cde79f1a251b180eb5bf; 53,699 source rows; 21492 unique names; 70047 origin/country tags.
-- Global catalog rows are discoverable only through the paged RPCs. Personal hearts, passes and crowns stay private.

create table public.bm_baby_name_catalog_origins (
  name_id uuid not null references public.bm_baby_names(id) on delete cascade,
  kind text not null check (kind in ('origin','country')),
  label text not null check (char_length(label) between 1 and 160),
  primary key (name_id, kind, label)
);
create index bm_baby_name_catalog_origins_label on public.bm_baby_name_catalog_origins (kind, lower(label));
alter table public.bm_baby_name_catalog_origins enable row level security;
revoke all on public.bm_baby_name_catalog_origins from public, anon, authenticated;
