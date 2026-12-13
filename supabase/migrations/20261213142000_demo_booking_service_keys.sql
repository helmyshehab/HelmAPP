alter table bookings.demo_booking_services add column if not exists service_key text;
drop index if exists bookings.uq_demo_booking_services_item;
create unique index uq_demo_booking_services_item
  on bookings.demo_booking_services (booking_id, kind, coalesce(service_key, activity_slug, lodging_slug, ''));
