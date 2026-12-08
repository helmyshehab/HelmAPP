-- Server-side inputs for live flight search and staff-observed airport transfers.
create table if not exists planner.flight_search_routes (
  destination_id uuid not null references catalog.destinations(id) on delete restrict,
  departure_airport text not null check (departure_airport ~ '^[A-Z]{3}$'),
  arrival_airport text not null check (arrival_airport ~ '^[A-Z]{3}$'),
  primary key (destination_id, departure_airport, arrival_airport),
  check (departure_airport <> arrival_airport)
);

create table if not exists planner.airport_transfer_observations (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references catalog.places(id) on delete restrict,
  airport text not null check (airport ~ '^[A-Z]{3}$'),
  direction text not null check (direction in ('airport_to_hotel', 'hotel_to_airport')),
  pickup_at timestamptz not null,
  quoted_adults smallint not null check (quoted_adults > 0),
  vehicle text not null check (length(trim(vehicle)) > 0),
  price_basis text not null check (price_basis = 'per_vehicle_one_way'),
  total_minor integer not null check (total_minor > 0),
  currency char(3) not null references pricing.currencies(code),
  source text not null check (length(trim(source)) > 0),
  evidence_note text not null check (length(trim(evidence_note)) > 0),
  recorded_at timestamptz not null default now(),
  unique (place_id, airport, direction, pickup_at, quoted_adults, vehicle, source, total_minor, currency)
);

alter table planner.flight_search_routes enable row level security;
alter table planner.airport_transfer_observations enable row level security;
alter table planner.flight_search_routes force row level security;
alter table planner.airport_transfer_observations force row level security;
revoke all on planner.flight_search_routes, planner.airport_transfer_observations from public, helm_authenticated;
