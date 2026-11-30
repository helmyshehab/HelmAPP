-- Allow multiple stay service rows per booking (split-stay simulated checkout).
-- lodging_slug distinguishes accommodation segments; activity_slug stays for activities.

alter table bookings.demo_booking_services
  add column if not exists lodging_slug text null;

alter table bookings.demo_booking_services
  drop constraint if exists demo_booking_services_activity_slug_check;

alter table bookings.demo_booking_services
  add constraint demo_booking_services_item_slug_check
  check (
    (
      kind = 'activity'
      and activity_slug is not null
      and length(trim(activity_slug)) > 0
      and lodging_slug is null
    )
    or (
      kind = 'stay'
      and activity_slug is null
      and (
        lodging_slug is null
        or length(trim(lodging_slug)) > 0
      )
    )
    or (
      kind in ('flights', 'domestic_flights', 'transfers')
      and activity_slug is null
      and lodging_slug is null
    )
  );

drop index if exists bookings.uq_demo_booking_services_item;

create unique index if not exists uq_demo_booking_services_item
  on bookings.demo_booking_services (
    booking_id,
    kind,
    coalesce(activity_slug, lodging_slug, '')
  );
