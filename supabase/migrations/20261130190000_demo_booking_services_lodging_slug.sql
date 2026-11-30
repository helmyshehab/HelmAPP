-- Allow multiple stay service rows per booking (split-stay simulated checkout).
-- lodging_slug distinguishes accommodation segments; activity_slug stays for activities.

alter table bookings.demo_booking_services
  add column if not exists lodging_slug text null;

-- Replace the foundation activity_slug CHECK (unnamed at create time) with a
-- lodging-aware rule. Idempotent for plain-postgres CI re-apply.
do $$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'bookings'
      and rel.relname = 'demo_booking_services'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%activity_slug%'
      and con.conname <> 'demo_booking_services_item_slug_check'
  loop
    execute format(
      'alter table bookings.demo_booking_services drop constraint %I',
      c.conname
    );
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'demo_booking_services_item_slug_check'
      and conrelid = 'bookings.demo_booking_services'::regclass
  ) then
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
  end if;
end
$$;

drop index if exists bookings.uq_demo_booking_services_item;

create unique index if not exists uq_demo_booking_services_item
  on bookings.demo_booking_services (
    booking_id,
    kind,
    coalesce(activity_slug, lodging_slug, '')
  );
