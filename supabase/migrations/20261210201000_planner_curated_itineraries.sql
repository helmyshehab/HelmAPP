create table if not exists planner.curated_itineraries (
  id uuid primary key default gen_random_uuid(),
  destination_id uuid not null references catalog.destinations (id) on delete cascade,
  slug text not null,
  title_en text not null,
  is_demo boolean not null default true,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (destination_id, slug)
);

create index if not exists curated_itineraries_destination_idx
  on planner.curated_itineraries (destination_id);

comment on table planner.curated_itineraries is
  'Editorial/demo ordered stops for AI fetch — not the traveler live publish bar.';