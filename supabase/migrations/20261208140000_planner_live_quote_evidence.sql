-- Live quote search: short-lived shared evidence, durable provider-call accounting,
-- and progressive live-search sessions. Additive only. Nest uses elevated DB role.

create schema if not exists planner;

-- ---------------------------------------------------------------------------
-- Monthly provider call counters (SerpAPI hotels / flights)
-- ---------------------------------------------------------------------------
create table if not exists planner.provider_call_counters (
  provider text not null,
  window_start text not null,
  reserved_count integer not null default 0,
  used_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (provider, window_start),
  constraint provider_call_counters_provider_check
    check (provider in ('google_hotels', 'google_flights')),
  constraint provider_call_counters_window_format
    check (window_start ~ '^[0-9]{4}-[0-9]{2}$'),
  constraint provider_call_counters_reserved_nonneg check (reserved_count >= 0),
  constraint provider_call_counters_used_nonneg check (used_count >= 0)
);

do $$ begin
  create type planner.provider_call_reservation_status as enum (
    'reserved', 'reconciled', 'refunded', 'expired', 'failed'
  );
exception when duplicate_object then null;
end $$;

create table if not exists planner.provider_call_reservations (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  window_start text not null,
  status planner.provider_call_reservation_status not null default 'reserved',
  reserved_units integer not null default 1,
  used_units integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  reconciled_at timestamptz null,
  constraint provider_call_reservations_provider_check
    check (provider in ('google_hotels', 'google_flights')),
  constraint provider_call_reservations_window_format
    check (window_start ~ '^[0-9]{4}-[0-9]{2}$'),
  constraint provider_call_reservations_reserved_positive check (reserved_units >= 1),
  constraint provider_call_reservations_used_nonneg check (used_units >= 0),
  constraint provider_call_reservations_metadata_object
    check (jsonb_typeof(metadata) = 'object')
);

create index if not exists idx_provider_call_reservations_provider_created
  on planner.provider_call_reservations (provider, created_at desc);

-- ---------------------------------------------------------------------------
-- Short-lived shared quote evidence (hotel / flight)
-- ---------------------------------------------------------------------------
create table if not exists planner.provider_quote_evidence (
  quote_key text primary key,
  provider text not null,
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint provider_quote_evidence_provider_check
    check (provider in ('google_hotels', 'google_flights')),
  constraint provider_quote_evidence_key_len
    check (char_length(quote_key) between 8 and 512),
  constraint provider_quote_evidence_payload_object
    check (jsonb_typeof(payload) = 'object'),
  constraint provider_quote_evidence_expires_after_fetch
    check (expires_at > fetched_at)
);

create index if not exists idx_provider_quote_evidence_expires
  on planner.provider_quote_evidence (expires_at);

create index if not exists idx_provider_quote_evidence_provider
  on planner.provider_quote_evidence (provider, expires_at);

-- ---------------------------------------------------------------------------
-- Progressive live search sessions (owner-scoped)
-- ---------------------------------------------------------------------------
do $$ begin
  create type planner.live_search_status as enum (
    'comparing', 'complete', 'expired', 'quota_exhausted', 'deadline_reached', 'cancelled'
  );
exception when duplicate_object then null;
end $$;

create table if not exists planner.live_search_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  status planner.live_search_status not null default 'comparing',
  dates_pending jsonb not null default '[]'::jsonb,
  dates_checked jsonb not null default '[]'::jsonb,
  primary_plan jsonb null,
  alternate_options jsonb not null default '[]'::jsonb,
  selection_reason text null,
  metrics jsonb not null default '{}'::jsonb,
  comparison_visible boolean not null default true,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint live_search_sessions_dates_pending_array
    check (jsonb_typeof(dates_pending) = 'array'),
  constraint live_search_sessions_dates_checked_array
    check (jsonb_typeof(dates_checked) = 'array'),
  constraint live_search_sessions_alternates_array
    check (jsonb_typeof(alternate_options) = 'array'),
  constraint live_search_sessions_metrics_object
    check (jsonb_typeof(metrics) = 'object'),
  constraint live_search_sessions_primary_object
    check (primary_plan is null or jsonb_typeof(primary_plan) = 'object')
);

create index if not exists idx_live_search_sessions_owner_expires
  on planner.live_search_sessions (user_id, expires_at desc);

create index if not exists idx_live_search_sessions_status_updated
  on planner.live_search_sessions (status, updated_at desc);

alter table planner.provider_call_counters enable row level security;
alter table planner.provider_call_counters force row level security;
alter table planner.provider_call_reservations enable row level security;
alter table planner.provider_call_reservations force row level security;
alter table planner.provider_quote_evidence enable row level security;
alter table planner.provider_quote_evidence force row level security;
alter table planner.live_search_sessions enable row level security;
alter table planner.live_search_sessions force row level security;

drop policy if exists live_search_sessions_owner_select on planner.live_search_sessions;
create policy live_search_sessions_owner_select on planner.live_search_sessions
  for select using (auth.uid() = user_id);

revoke all on planner.provider_call_counters from public, helm_authenticated;
revoke all on planner.provider_call_reservations from public, helm_authenticated;
revoke all on planner.provider_quote_evidence from public, helm_authenticated;
revoke all on planner.live_search_sessions from public, helm_authenticated;
grant select on planner.live_search_sessions to helm_authenticated;
grant usage on schema planner to helm_authenticated;
