-- Allow the test-only Bali stay checkout priced from mock supplier quotes.
alter table bookings.demo_trip_bookings
  drop constraint if exists demo_trip_bookings_booking_kind_check;

alter table bookings.demo_trip_bookings
  add constraint demo_trip_bookings_booking_kind_check
  check (booking_kind in ('ubud_demo', 'phuket_planner', 'thailand_combo', 'bali_stay_mock'));
