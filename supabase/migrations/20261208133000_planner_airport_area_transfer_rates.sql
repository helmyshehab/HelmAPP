-- Area-wide planning references have no pickup time or supplier availability claim.
create table if not exists planner.airport_area_transfer_rates (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references geo.areas(id) on delete restrict,
  airport char(3) not null check (airport ~ '^[A-Z]{3}$'),
  direction text not null check (direction in ('airport_to_hotel', 'hotel_to_airport')),
  quoted_adults smallint not null check (quoted_adults > 0),
  vehicle text not null check (length(trim(vehicle)) > 0),
  price_basis text not null default 'per_vehicle_one_way' check (price_basis = 'per_vehicle_one_way'),
  total_minor integer not null check (total_minor > 0),
  currency char(3) not null references pricing.currencies(code),
  source_observation_id uuid not null references planner.airport_transfer_observations(id) on delete restrict,
  recorded_at timestamptz not null default now(),
  unique (area_id, airport, direction, quoted_adults, vehicle)
);

alter table planner.airport_area_transfer_rates enable row level security;
alter table planner.airport_area_transfer_rates force row level security;
revoke all on planner.airport_area_transfer_rates from public, helm_authenticated, helm_anon;
