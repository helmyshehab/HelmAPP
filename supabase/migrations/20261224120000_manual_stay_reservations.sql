-- Manual hotel reservations recorded by staff for property-level stays. Staff book the hotel outside HELM and record
-- the booking channel, the actual supplier cost and currency, the confirmation reference, internal notes, and what was
-- actually booked. One row per stay service. Supplier cost and notes are staff-only and never reach a traveler.
-- When the booked terms differ materially from what the traveler accepted (property, dates, guests, or a change staff
-- flag), the stay stays pending until the traveler accepts that exact version of the terms. A booking that would raise
-- the traveler's price cannot be confirmed at all until HELM can collect and reconcile the difference.
-- The supplier cost never changes the traveler's accepted total.
-- A confirmed reservation is never changed and no reservation is deleted. A Bali mock stay can be confirmed only
-- through its confirmed reservation, with the same reference. The accepted booking snapshot on planner bookings is
-- frozen. No supplier call, payment, or refund is made here; legacy Ubud demo bookings are unaffected.

create table if not exists bookings.manual_stay_reservations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings.demo_trip_bookings(id) on delete restrict,
  service_id uuid not null references bookings.demo_booking_services(id) on delete restrict,
  booking_channel text not null,
  supplier_cost_minor bigint not null,
  supplier_currency char(3) not null,
  confirmation_reference text null,
  internal_notes text null,
  booked_property_matches boolean not null,
  booked_check_in_at text not null,
  booked_check_out_at text not null,
  booked_adults integer not null,
  booked_children integer not null default 0,
  booked_room text null,
  booked_meals text null,
  booked_cancellation_terms text null,
  traveler_price_increase_minor bigint not null default 0,
  other_material_change text null,
  material_changes jsonb not null default '[]'::jsonb,
  terms_version text not null,
  traveler_accepted_version text null,
  traveler_accepted_at timestamptz null,
  traveler_accepted_by uuid null,
  status text not null default 'open',
  confirmed_at timestamptz null,
  confirmed_by uuid null,
  recorded_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint manual_stay_reservations_service unique (service_id),
  constraint manual_stay_reservations_channel check (booking_channel in (
    'hotel_direct', 'hotel_extranet', 'bed_bank', 'online_travel_agency', 'travel_agent', 'other'
  )),
  constraint manual_stay_reservations_cost check (supplier_cost_minor > 0 and supplier_currency ~ '^[A-Z]{3}$'),
  constraint manual_stay_reservations_text check (
    (confirmation_reference is null or (confirmation_reference ~ '^\S(.*\S)?$' and char_length(confirmation_reference) <= 120))
    and (internal_notes is null or char_length(internal_notes) <= 4000)
    and (booked_room is null or (booked_room ~ '\S' and char_length(booked_room) <= 200))
    and (booked_meals is null or (booked_meals ~ '\S' and char_length(booked_meals) <= 200))
    and (booked_cancellation_terms is null or (booked_cancellation_terms ~ '\S' and char_length(booked_cancellation_terms) <= 1000))
    and (other_material_change is null or (other_material_change ~ '\S' and char_length(other_material_change) <= 1000))
  ),
  constraint manual_stay_reservations_stay check (
    booked_check_in_at ~ '^\d{4}-\d{2}-\d{2}T' and booked_check_out_at ~ '^\d{4}-\d{2}-\d{2}T'
    and left(booked_check_out_at, 10) > left(booked_check_in_at, 10)
    and booked_adults between 1 and 20 and booked_children between 0 and 20
  ),
  constraint manual_stay_reservations_increase check (traveler_price_increase_minor >= 0),
  constraint manual_stay_reservations_changes check (jsonb_typeof(material_changes) = 'array'),
  constraint manual_stay_reservations_version check (terms_version ~ '^[0-9a-f]{64}$'),
  constraint manual_stay_reservations_acceptance check (
    (traveler_accepted_version is null) = (traveler_accepted_at is null)
    and (traveler_accepted_at is null) = (traveler_accepted_by is null)
  ),
  constraint manual_stay_reservations_status check (status in ('open', 'confirmed')),
  constraint manual_stay_reservations_confirmed check (
    (status = 'confirmed') = (confirmed_at is not null)
    and (confirmed_at is null) = (confirmed_by is null)
    and (status = 'open' or confirmation_reference is not null)
  )
);

create index if not exists idx_manual_stay_reservations_booking on bookings.manual_stay_reservations (booking_id);

create or replace function bookings.enforce_manual_stay_reservation()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'confirmed' then
      raise exception 'a confirmed hotel reservation is never changed' using errcode = 'read_only_sql_transaction';
    end if;
    if (new.id, new.booking_id, new.service_id, new.recorded_by, new.created_at)
       is distinct from (old.id, old.booking_id, old.service_id, old.recorded_by, old.created_at) then
      raise exception 'hotel reservation identity is immutable' using errcode = 'read_only_sql_transaction';
    end if;
  elsif new.status <> 'open' then
    raise exception 'a hotel reservation is recorded before it is confirmed' using errcode = 'check_violation';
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

drop trigger if exists manual_stay_reservations_enforce on bookings.manual_stay_reservations;
create trigger manual_stay_reservations_enforce
  before insert or update on bookings.manual_stay_reservations
  for each row execute function bookings.enforce_manual_stay_reservation();

create or replace function bookings.forbid_manual_stay_reservation_delete()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  raise exception 'hotel reservations are kept as history' using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists manual_stay_reservations_no_delete on bookings.manual_stay_reservations;
create trigger manual_stay_reservations_no_delete
  before delete on bookings.manual_stay_reservations
  for each row execute function bookings.forbid_manual_stay_reservation_delete();

-- A Bali mock stay is confirmed only through its confirmed hotel reservation, with that reservation's reference.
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
  where r.service_id = new.id;
  if not found or v_status <> 'confirmed' then
    raise exception 'this stay is confirmed only through its recorded hotel reservation' using errcode = 'check_violation';
  end if;
  if new.details ->> 'reservationReference' is distinct from v_ref then
    raise exception 'this stay must be confirmed with its hotel reservation reference' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists demo_booking_services_manual_stay_confirmation on bookings.demo_booking_services;
create trigger demo_booking_services_manual_stay_confirmation
  before insert or update on bookings.demo_booking_services
  for each row execute function bookings.require_manual_stay_confirmation();

-- What the traveler accepted at checkout stays as it was, whatever the catalog says later.
create or replace function bookings.freeze_accepted_booking_snapshot()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  if old.booking_kind <> 'ubud_demo'
     and (new.user_id, new.draft_id, new.quote_id, new.title, new.quote_json, new.constraints_json, new.booking_kind,
          new.currency, new.total_minor, new.deposit_minor, new.balance_minor, new.balance_due_date, new.plan_version,
          new.estimate_snapshot_id, new.offer_fingerprint, new.synthetic_pricing, new.mock_payment, new.created_at)
       is distinct from
         (old.user_id, old.draft_id, old.quote_id, old.title, old.quote_json, old.constraints_json, old.booking_kind,
          old.currency, old.total_minor, old.deposit_minor, old.balance_minor, old.balance_due_date, old.plan_version,
          old.estimate_snapshot_id, old.offer_fingerprint, old.synthetic_pricing, old.mock_payment, old.created_at) then
    raise exception 'the accepted booking snapshot is immutable' using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists demo_trip_bookings_freeze_snapshot on bookings.demo_trip_bookings;
create trigger demo_trip_bookings_freeze_snapshot
  before update on bookings.demo_trip_bookings
  for each row execute function bookings.freeze_accepted_booking_snapshot();

alter table bookings.manual_stay_reservations enable row level security;
alter table bookings.manual_stay_reservations force row level security;

drop policy if exists manual_stay_reservations_staff_read on bookings.manual_stay_reservations;
create policy manual_stay_reservations_staff_read on bookings.manual_stay_reservations
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on bookings.manual_stay_reservations from public, helm_anon, helm_authenticated;
