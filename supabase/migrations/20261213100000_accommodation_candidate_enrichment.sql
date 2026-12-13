-- Unpublished sourcing records. A verified supplier identity is separate from publication.
create table if not exists catalog.accommodation_candidates (
  helm_id text primary key,
  destination_slug text not null check (destination_slug in ('bangkok', 'phuket')),
  source_name text not null,
  source_record jsonb not null,
  identity_state text not null default 'pending_verification'
    check (identity_state in ('pending_verification', 'provider_matched', 'manual_review_required')),
  evidence jsonb not null default '{}'::jsonb,
  google_property_token text,
  booking_mode text check (booking_mode in ('hotel', 'vacation_rental')),
  last_checked_at timestamptz,
  imported_at timestamptz not null default now()
);

create unique index if not exists accommodation_candidates_google_token
  on catalog.accommodation_candidates (google_property_token)
  where google_property_token is not null;

create table if not exists catalog.accommodation_price_observations (
  helm_id text not null references catalog.accommodation_candidates(helm_id) on delete cascade,
  property_token text not null,
  market text not null,
  check_in date not null,
  check_out date not null check (check_out > check_in),
  adults integer not null check (adults > 0),
  children integer not null check (children >= 0),
  currency char(3) not null,
  before_taxes_minor integer check (before_taxes_minor > 0),
  total_minor integer not null check (total_minor > 0),
  provider_search_id text not null,
  observed_at timestamptz not null,
  primary key (helm_id, provider_search_id)
);

create index if not exists accommodation_price_observations_window
  on catalog.accommodation_price_observations (helm_id, market, check_in, check_out, observed_at desc);

-- Extend the existing staff-managed exact identity mappings. The planner additionally
-- checks current place publication and never reads supplier mappings from candidate rows.
alter table catalog.intake_identity_mappings
  add column if not exists provider_metadata jsonb not null default '{}'::jsonb;

alter table catalog.accommodation_candidates enable row level security;
alter table catalog.accommodation_price_observations enable row level security;

drop policy if exists accommodation_candidates_staff_read on catalog.accommodation_candidates;
create policy accommodation_candidates_staff_read on catalog.accommodation_candidates
  for select using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists accommodation_price_observations_staff_read on catalog.accommodation_price_observations;
create policy accommodation_price_observations_staff_read on catalog.accommodation_price_observations
  for select using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on catalog.accommodation_candidates, catalog.accommodation_price_observations from public, helm_anon;
grant select on catalog.accommodation_candidates, catalog.accommodation_price_observations to helm_authenticated;
