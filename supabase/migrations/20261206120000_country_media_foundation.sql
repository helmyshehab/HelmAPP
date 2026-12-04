-- Country media join table (plain Postgres + Supabase).
-- Storage bucket/policies stay in SUPABASE_ONLY 20261206121000_country_media_storage.sql.
-- First-class country media for Atlas portraits, heroes, and covers.
-- Reuses catalog.media_assets; no gallery/video in this foundation.

create table if not exists catalog.country_media (
  id uuid primary key default gen_random_uuid(),
  country_code char(2) not null references geo.countries(code) on delete cascade,
  media_id uuid not null references catalog.media_assets(id) on delete cascade,
  role text not null
    check (role in ('portrait', 'hero', 'cover')),
  platform text not null default 'shared'
    check (platform in ('shared', 'web', 'mobile')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (country_code, media_id)
);

create index if not exists idx_country_media_lookup
  on catalog.country_media (country_code, role, platform);

create unique index if not exists uq_country_media_active_slot
  on catalog.country_media (country_code, role, platform)
  where is_active = true;

alter table catalog.country_media enable row level security;
alter table catalog.country_media force row level security;

drop policy if exists country_media_read on catalog.country_media;
create policy country_media_read on catalog.country_media
  for select
  using (
    is_active = true
    and exists (
      select 1 from catalog.media_assets m
      where m.id = media_id
        and (
          (m.is_public = true and m.is_active = true)
          or identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
        )
    )
  );

drop policy if exists country_media_write_admin on catalog.country_media;
create policy country_media_write_admin on catalog.country_media
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));
