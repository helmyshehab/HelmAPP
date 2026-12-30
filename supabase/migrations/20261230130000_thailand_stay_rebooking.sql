-- Keep the cancelled service and its voucher history; a replacement has a new service ID.
alter table bookings.demo_booking_services
  add column if not exists replaces_thailand_stay_cancellation_id uuid
    references bookings.thailand_stay_cancellations(id) on delete restrict;

create unique index if not exists uq_demo_booking_services_thailand_replacement
  on bookings.demo_booking_services (replaces_thailand_stay_cancellation_id)
  where replaces_thailand_stay_cancellation_id is not null;

create or replace function bookings.guard_thailand_stay_replacement()
returns trigger
language plpgsql
security definer
set search_path = bookings, pg_temp
as $$
declare
  original thailand_stay_cancellations%rowtype;
begin
  if tg_op = 'DELETE' then
    if old.replaces_thailand_stay_cancellation_id is not null then
      raise exception 'Thailand stay replacements are kept as history' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.replaces_thailand_stay_cancellation_id is distinct from old.replaces_thailand_stay_cancellation_id
       or (old.replaces_thailand_stay_cancellation_id is not null and (
         new.booking_id is distinct from old.booking_id or new.kind is distinct from old.kind
         or new.lodging_slug is distinct from old.lodging_slug or new.service_key is distinct from old.service_key
         or ((new.details is distinct from old.details or new.status is distinct from old.status
           or new.confirmed_at is distinct from old.confirmed_at or new.confirmed_by is distinct from old.confirmed_by)
           and not exists (select 1 from thailand_stay_cancellations where service_id = old.id))
       )) then
      raise exception 'Thailand stay replacements cannot be edited' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.replaces_thailand_stay_cancellation_id is null then
    return new;
  end if;
  select * into original from thailand_stay_cancellations where id = new.replaces_thailand_stay_cancellation_id;
  if not found or new.booking_id is distinct from original.booking_id or new.kind <> 'stay'
     or new.lodging_slug is distinct from (original.previous_service->>'lodging_slug')
     or new.status <> 'confirmed' or new.confirmed_at is null or new.confirmed_by is null
     or new.details - 'reservationReference' is distinct from (original.previous_service->'details') - 'reservationReference'
     or nullif(btrim(new.details->>'reservationReference'), '') is null
     or new.details->>'reservationReference' is not distinct from original.previous_service->'details'->>'reservationReference'
     or new.document_path is not null then
    raise exception 'Thailand stay replacement must match the cancelled reservation terms' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists demo_booking_services_thailand_replacement_guard on bookings.demo_booking_services;
create trigger demo_booking_services_thailand_replacement_guard
  before insert or update or delete on bookings.demo_booking_services
  for each row execute function bookings.guard_thailand_stay_replacement();
