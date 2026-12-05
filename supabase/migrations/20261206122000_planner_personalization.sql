-- Prompt 6 — Phuket planner personalization, draft versioning, usage quotas.
-- Additive only. Estimate snapshots remain immutable.

create schema if not exists planner;

-- ---------------------------------------------------------------------------
-- Trip drafts: planner metadata + optimistic version
-- ---------------------------------------------------------------------------
alter table trips.trip_drafts
  add column if not exists plan_version integer not null default 1;

alter table trips.trip_drafts
  add column if not exists planner_source text null;

alter table trips.trip_drafts
  drop constraint if exists trip_drafts_planner_source_check;
alter table trips.trip_drafts
  add constraint trip_drafts_planner_source_check
  check (
    planner_source is null
    or planner_source in ('phuket_deterministic', 'phuket_personalized')
  );

alter table trips.trip_drafts
  add column if not exists estimate_snapshot_id uuid null
    references pricing.estimate_snapshots(id) on delete set null;

alter table trips.trip_drafts
  add column if not exists selected_check_in date null;

alter table trips.trip_drafts
  add column if not exists selected_check_out date null;

alter table trips.trip_drafts
  add column if not exists planner_versions jsonb null;

alter table trips.trip_drafts
  drop constraint if exists trip_drafts_plan_version_positive;
alter table trips.trip_drafts
  add constraint trip_drafts_plan_version_positive check (plan_version >= 1);

alter table trips.trip_drafts
  drop constraint if exists trip_drafts_planner_versions_object;
alter table trips.trip_drafts
  add constraint trip_drafts_planner_versions_object
  check (planner_versions is null or jsonb_typeof(planner_versions) = 'object');

create index if not exists idx_trip_drafts_estimate_snapshot
  on trips.trip_drafts (estimate_snapshot_id)
  where estimate_snapshot_id is not null;

-- ---------------------------------------------------------------------------
-- Itinerary items: typed planner references (additive)
-- ---------------------------------------------------------------------------
alter table trips.itinerary_days
  add column if not exists local_date date null;

alter table trips.itinerary_items
  add column if not exists role text null;

alter table trips.itinerary_items
  add column if not exists place_id uuid null references catalog.places(id) on delete set null;

alter table trips.itinerary_items
  add column if not exists experience_id uuid null references catalog.experiences(id) on delete set null;

alter table trips.itinerary_items
  add column if not exists accommodation_unit_id uuid null
    references catalog.accommodation_units(id) on delete set null;

alter table trips.itinerary_items
  add column if not exists offer_id uuid null references pricing.offers(id) on delete set null;

alter table trips.itinerary_items
  add column if not exists start_local text null;

alter table trips.itinerary_items
  add column if not exists end_local text null;

alter table trips.itinerary_items
  add column if not exists duration_minutes integer null;

alter table trips.itinerary_items
  add column if not exists area_slug text null;

alter table trips.itinerary_items
  drop constraint if exists itinerary_items_role_check;
alter table trips.itinerary_items
  add constraint itinerary_items_role_check
  check (
    role is null
    or role in ('accommodation', 'experience', 'meal', 'rest', 'transfer')
  );

alter table trips.itinerary_items
  drop constraint if exists itinerary_items_duration_nonneg;
alter table trips.itinerary_items
  add constraint itinerary_items_duration_nonneg
  check (duration_minutes is null or duration_minutes >= 0);

alter table trips.itinerary_items
  drop constraint if exists itinerary_items_local_time_format;
alter table trips.itinerary_items
  add constraint itinerary_items_local_time_format
  check (
    (start_local is null or start_local ~ '^[0-2][0-9]:[0-5][0-9]$')
    and (end_local is null or end_local ~ '^[0-2][0-9]:[0-5][0-9]$')
  );

-- ---------------------------------------------------------------------------
-- Owner-scoped expiring preview sessions (save from preview reference)
-- ---------------------------------------------------------------------------
create table if not exists planner.preview_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  client_request_key text null,
  request_fingerprint text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  consumed_at timestamptz null,
  constraint preview_sessions_token_hash_len check (char_length(token_hash) between 32 and 128),
  constraint preview_sessions_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint preview_sessions_client_key_len
    check (client_request_key is null or char_length(client_request_key) between 8 and 128)
);

create unique index if not exists idx_preview_sessions_token_hash
  on planner.preview_sessions (token_hash);

create unique index if not exists idx_preview_sessions_owner_client_key
  on planner.preview_sessions (user_id, client_request_key)
  where client_request_key is not null;

create index if not exists idx_preview_sessions_owner_expires
  on planner.preview_sessions (user_id, expires_at desc);

alter table planner.preview_sessions enable row level security;
alter table planner.preview_sessions force row level security;

drop policy if exists preview_sessions_owner_select on planner.preview_sessions;
create policy preview_sessions_owner_select on planner.preview_sessions
  for select using (auth.uid() = user_id);

-- Writes go through Nest with elevated role.
revoke all on planner.preview_sessions from public, helm_authenticated;
grant select on planner.preview_sessions to helm_authenticated;
grant usage on schema planner to helm_authenticated;

-- ---------------------------------------------------------------------------
-- Usage quotas: atomic reservation before AI adapter calls
-- ---------------------------------------------------------------------------
do $$ begin
  create type planner.usage_operation as enum ('full_generate', 'day_regen');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type planner.usage_reservation_status as enum (
    'reserved', 'reconciled', 'expired', 'failed'
  );
exception when duplicate_object then null;
end $$;

create table if not exists planner.usage_counters (
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  operation planner.usage_operation not null,
  window_start date not null,
  reserved_count integer not null default 0,
  reconciled_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, operation, window_start),
  constraint usage_counters_reserved_nonneg check (reserved_count >= 0),
  constraint usage_counters_reconciled_nonneg check (reconciled_count >= 0)
);

create table if not exists planner.usage_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  operation planner.usage_operation not null,
  status planner.usage_reservation_status not null default 'reserved',
  window_start date not null,
  worst_case_cost_units integer not null default 1,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  reconciled_at timestamptz null,
  constraint usage_reservations_cost_positive check (worst_case_cost_units >= 1),
  constraint usage_reservations_metadata_object check (jsonb_typeof(metadata) = 'object')
);

create index if not exists idx_usage_reservations_owner_created
  on planner.usage_reservations (user_id, created_at desc);

alter table planner.usage_counters enable row level security;
alter table planner.usage_counters force row level security;
alter table planner.usage_reservations enable row level security;
alter table planner.usage_reservations force row level security;

revoke all on planner.usage_counters from public, helm_authenticated;
revoke all on planner.usage_reservations from public, helm_authenticated;
-- No traveler JWT access to quota internals; Nest uses elevated DB role.
