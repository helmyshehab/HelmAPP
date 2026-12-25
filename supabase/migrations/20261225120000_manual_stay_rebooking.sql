-- Manual rebooking of a cancelled Bali mock stay. The confirmed reservation stays as history: cancelling only marks
-- it cancelled, with who, when, and a staff reason. A replacement reservation is a new row linked to the cancelled
-- one. The cancelled voucher is kept privately for staff and is no longer the stay's traveler voucher. No charge,
-- refund, or supplier call is made. Confirmed reservations still cannot be edited, and nothing is deleted.

alter table bookings.manual_stay_reservations
  drop constraint if exists manual_stay_reservations_service;

alter table bookings.manual_stay_reservations
  add column if not exists replaces_reservation_id uuid null
    references bookings.manual_stay_reservations(id) on delete restrict,
  add column if not exists booked_property_name text null,
  add column if not exists cancelled_at timestamptz null,
  add column if not exists cancelled_by uuid null,
  add column if not exists cancellation_reason text null,
  add column if not exists cancelled_document_bucket text null,
  add column if not exists cancelled_document_path text null,
  add column if not exists cancelled_document_file_name text null,
  add column if not exists cancelled_document_content_type text null,
  add column if not exists cancelled_document_byte_size bigint null;

alter table bookings.manual_stay_reservations
  drop constraint if exists manual_stay_reservations_status;
alter table bookings.manual_stay_reservations
  add constraint manual_stay_reservations_status check (status in ('open', 'confirmed', 'cancelled'));

alter table bookings.manual_stay_reservations
  drop constraint if exists manual_stay_reservations_confirmed;
alter table bookings.manual_stay_reservations
  add constraint manual_stay_reservations_confirmed check (
    (status = 'open') = (confirmed_at is null)
    and (confirmed_at is null) = (confirmed_by is null)
    and (status = 'open' or confirmation_reference is not null)
  );

alter table bookings.manual_stay_reservations
  drop constraint if exists manual_stay_reservations_cancelled;
alter table bookings.manual_stay_reservations
  add constraint manual_stay_reservations_cancelled check (
    (status = 'cancelled') = (cancelled_at is not null)
    and (cancelled_at is null) = (cancelled_by is null)
    and (cancelled_at is null) = (cancellation_reason is null)
    and (cancellation_reason is null or (cancellation_reason ~ '\S' and char_length(cancellation_reason) <= 1000))
  );

alter table bookings.manual_stay_reservations
  drop constraint if exists manual_stay_reservations_property_name;
alter table bookings.manual_stay_reservations
  add constraint manual_stay_reservations_property_name check (
    booked_property_name is null
    or (booked_property_name ~ '\S' and char_length(booked_property_name) <= 200)
  );

alter table bookings.manual_stay_reservations
  drop constraint if exists manual_stay_reservations_cancelled_document;
alter table bookings.manual_stay_reservations
  add constraint manual_stay_reservations_cancelled_document check (
    (cancelled_document_path is null) = (cancelled_document_bucket is null)
    and (cancelled_document_path is null) = (cancelled_document_file_name is null)
    and (cancelled_document_path is null) = (cancelled_document_content_type is null)
  );

-- One live reservation per stay. Cancelled rows stay as history and do not block a replacement.
create unique index if not exists manual_stay_reservations_live_service
  on bookings.manual_stay_reservations (service_id)
  where status in ('open', 'confirmed');

create unique index if not exists manual_stay_reservations_replaces
  on bookings.manual_stay_reservations (replaces_reservation_id)
  where replaces_reservation_id is not null;

create or replace function bookings.enforce_manual_stay_reservation()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
declare
  v_replaced bookings.manual_stay_reservations%rowtype;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'cancelled' then
      raise exception 'a cancelled hotel reservation is never changed' using errcode = 'read_only_sql_transaction';
    end if;
    if old.status = 'confirmed' then
      if new.status is distinct from 'cancelled'
         or (new.id, new.booking_id, new.service_id, new.booking_channel, new.supplier_cost_minor, new.supplier_currency,
             new.confirmation_reference, new.internal_notes, new.booked_property_matches, new.booked_property_name,
             new.booked_check_in_at, new.booked_check_out_at, new.booked_adults, new.booked_children, new.booked_room,
             new.booked_meals, new.booked_cancellation_terms, new.traveler_price_increase_minor, new.other_material_change,
             new.material_changes, new.terms_version, new.traveler_accepted_version, new.traveler_accepted_at,
             new.traveler_accepted_by, new.confirmed_at, new.confirmed_by, new.recorded_by, new.created_at,
             new.replaces_reservation_id)
           is distinct from
            (old.id, old.booking_id, old.service_id, old.booking_channel, old.supplier_cost_minor, old.supplier_currency,
             old.confirmation_reference, old.internal_notes, old.booked_property_matches, old.booked_property_name,
             old.booked_check_in_at, old.booked_check_out_at, old.booked_adults, old.booked_children, old.booked_room,
             old.booked_meals, old.booked_cancellation_terms, old.traveler_price_increase_minor, old.other_material_change,
             old.material_changes, old.terms_version, old.traveler_accepted_version, old.traveler_accepted_at,
             old.traveler_accepted_by, old.confirmed_at, old.confirmed_by, old.recorded_by, old.created_at,
             old.replaces_reservation_id) then
        raise exception 'a confirmed hotel reservation is never changed' using errcode = 'read_only_sql_transaction';
      end if;
      return new;
    end if;
    if (new.id, new.booking_id, new.service_id, new.recorded_by, new.created_at, new.replaces_reservation_id)
       is distinct from (old.id, old.booking_id, old.service_id, old.recorded_by, old.created_at, old.replaces_reservation_id) then
      raise exception 'hotel reservation identity is immutable' using errcode = 'read_only_sql_transaction';
    end if;
  elsif new.status <> 'open' then
    raise exception 'a hotel reservation is recorded before it is confirmed' using errcode = 'check_violation';
  end if;

  if new.replaces_reservation_id is not null then
    select * into v_replaced from bookings.manual_stay_reservations where id = new.replaces_reservation_id;
    if not found or v_replaced.service_id <> new.service_id or v_replaced.status <> 'cancelled' then
      raise exception 'a replacement reservation must follow the cancelled reservation for the same stay'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.status = 'confirmed' and new.traveler_price_increase_minor > 0 then
    raise exception 'a traveler price increase cannot be confirmed until HELM can collect and reconcile the difference'
      using errcode = 'check_violation';
  end if;
  if new.status = 'confirmed' and jsonb_array_length(new.material_changes) > 0
     and new.traveler_accepted_version is distinct from new.terms_version then
    raise exception 'the traveler must accept the changed hotel terms before this stay is confirmed'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- A Bali mock stay is confirmed only through its live confirmed hotel reservation, with that reservation's reference.
create or replace function bookings.require_manual_stay_confirmation()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
declare
  v_kind text;
  v_status text;
  v_ref text;
begin
  if new.kind = 'stay' and tg_op = 'UPDATE' and old.status = 'confirmed' and new.status is distinct from 'confirmed' then
    select b.booking_kind into v_kind from bookings.demo_trip_bookings b where b.id = new.booking_id;
    if v_kind = 'bali_stay_mock' and not exists (
      select 1 from bookings.manual_stay_reservations r
      where r.service_id = new.id and r.status = 'cancelled'
        and not exists (
          select 1 from bookings.manual_stay_reservations live
          where live.service_id = new.id and live.status in ('open', 'confirmed')
        )
    ) then
      raise exception 'this stay is cancelled only through its confirmed hotel reservation'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.kind <> 'stay' or new.status <> 'confirmed'
     or (tg_op = 'UPDATE' and old.status = 'confirmed' and new.details is not distinct from old.details) then
    return new;
  end if;
  select b.booking_kind into v_kind from bookings.demo_trip_bookings b where b.id = new.booking_id;
  if v_kind is distinct from 'bali_stay_mock' then
    return new;
  end if;
  select r.status, r.confirmation_reference into v_status, v_ref
  from bookings.manual_stay_reservations r
  where r.service_id = new.id and r.status = 'confirmed';
  if not found or v_status <> 'confirmed' then
    raise exception 'this stay is confirmed only through its recorded hotel reservation' using errcode = 'check_violation';
  end if;
  if new.details ->> 'reservationReference' is distinct from v_ref then
    raise exception 'this stay must be confirmed with its hotel reservation reference' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
