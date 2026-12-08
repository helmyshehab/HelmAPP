-- A fixed hotel-to-hotel tour arrangement for a particular offer and service window.
create table if not exists planner.activity_hotel_pickups (
  offer_id uuid primary key references pricing.offers(id) on delete restrict,
  hotel_place_id uuid not null references catalog.places(id) on delete restrict,
  pickup_time time not null,
  return_time time not null,
  service_from date not null,
  service_until date not null,
  check (pickup_time < return_time),
  check (extract(second from pickup_time) = 0 and extract(second from return_time) = 0),
  check (service_from < service_until)
);

alter table planner.activity_hotel_pickups enable row level security;
alter table planner.activity_hotel_pickups force row level security;
revoke all on planner.activity_hotel_pickups from public, helm_authenticated, helm_anon;
