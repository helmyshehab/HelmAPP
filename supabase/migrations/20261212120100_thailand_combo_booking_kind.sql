-- Allow Thailand multi-city combo bookings alongside Phuket planner checkout.
alter table bookings.demo_trip_bookings
  drop constraint if exists demo_trip_bookings_booking_kind_check;

alter table bookings.demo_trip_bookings
  add constraint demo_trip_bookings_booking_kind_check
  check (booking_kind in ('ubud_demo', 'phuket_planner', 'thailand_combo'));
