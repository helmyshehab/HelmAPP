-- Staff-issued property-level hotel quotes for one traveler. The quote can name an unpublished
-- catalog stay. It does not publish the place, create a supplier mapping, or store a live rate.
-- Internal cost and staff notes stay on this table and never enter the traveler draft or booking
-- snapshot. An edit raises the revision and clears acceptance. Checkout freezes the accepted terms.

create table if not exists bookings.staff_stay_quotes (
  id uuid primary key default gen_random_uuid(),
  traveler_user_id uuid not null references identity.user_accounts(id) on delete restrict,
  place_id uuid not null references catalog.places(id) on delete restrict,
  destination_id uuid not null references catalog.destinations(id) on delete restrict,
  draft_id uuid not null references trips.trip_drafts(id) on delete restrict,
  property_name text not null,
  destination_slug text not null,
  check_in date not null,
  check_out date not null,
  adults integer not null,
  children integer not null default 0,
  traveler_total_minor bigint not null,
  currency char(3) not null,
  included_terms text null,
  included_terms_unknown boolean not null default true,
  cancellation_terms text null,
  cancellation_terms_unknown boolean not null default true,
  expires_at timestamptz not null,
  revision integer not null default 1,
  accepted_revision integer null,
  accepted_at timestamptz null,
  accepted_by uuid null,
  internal_cost_minor bigint null,
  internal_cost_currency char(3) null,
  internal_notes text null,
  status text not null default 'issued',
  issued_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_stay_quotes_stay check (
    check_out > check_in
    and adults between 1 and 20
    and children between 0 and 20
  ),
  constraint staff_stay_quotes_money check (
    traveler_total_minor > 0
    and currency ~ '^[A-Z]{3}$'
    and (
      (internal_cost_minor is null and internal_cost_currency is null)
      or (internal_cost_minor > 0 and internal_cost_currency ~ '^[A-Z]{3}$')
    )
  ),
  constraint staff_stay_quotes_terms check (
    char_length(property_name) between 1 and 200
    and destination_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    and (included_terms is null or (included_terms ~ '\S' and char_length(included_terms) <= 1000))
    and (cancellation_terms is null or (cancellation_terms ~ '\S' and char_length(cancellation_terms) <= 1000))
    and (internal_notes is null or char_length(internal_notes) <= 4000)
    and (included_terms_unknown or included_terms is not null)
    and (cancellation_terms_unknown or cancellation_terms is not null)
  ),
  constraint staff_stay_quotes_revision check (revision >= 1),
  constraint staff_stay_quotes_acceptance check (
    (accepted_revision is null) = (accepted_at is null)
    and (accepted_at is null) = (accepted_by is null)
    and (accepted_revision is null or accepted_revision = revision)
  ),
  constraint staff_stay_quotes_status check (status in ('issued', 'accepted', 'paid', 'superseded'))
);

create unique index if not exists staff_stay_quotes_draft
  on bookings.staff_stay_quotes (draft_id);
create index if not exists staff_stay_quotes_traveler
  on bookings.staff_stay_quotes (traveler_user_id, created_at desc);
create index if not exists staff_stay_quotes_place
  on bookings.staff_stay_quotes (place_id, created_at desc);

alter table bookings.staff_stay_quotes enable row level security;
alter table bookings.staff_stay_quotes force row level security;

drop policy if exists staff_stay_quotes_staff_read on bookings.staff_stay_quotes;
create policy staff_stay_quotes_staff_read on bookings.staff_stay_quotes
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists staff_stay_quotes_traveler_read on bookings.staff_stay_quotes;
create policy staff_stay_quotes_traveler_read on bookings.staff_stay_quotes
  for select
  using (traveler_user_id = auth.uid());

revoke all on bookings.staff_stay_quotes from public, helm_anon, helm_authenticated;
