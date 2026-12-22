-- Supplier booking and cancellation records for exact-unit stays. One row per attempt to book one paid stay service
-- with its supplier, bound to the booking's frozen exact-unit quote, its verified rate-plan mapping, and the verified
-- supplier agreement covering every night. Additive only; no booking, service, catalog, mapping, or rate row changes.
-- Status moves requested -> confirmed | failed, confirmed -> cancel_requested -> cancelled | cancel_failed, and
-- cancel_failed -> cancel_requested to retry. Each outcome is written once; identity and quote fields never change.
-- A stay service that has a live supplier booking can be confirmed only once the supplier has confirmed it, and only
-- with the supplier's booking reference. Refunds are out of scope.

create table if not exists bookings.supplier_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings.demo_trip_bookings(id) on delete restrict,
  service_id uuid not null references bookings.demo_booking_services(id) on delete restrict,
  attempt_no integer not null check (attempt_no >= 1),
  supplier_id uuid not null references pricing.suppliers(id) on delete restrict,
  agreement_id uuid not null references pricing.supplier_agreements(id) on delete restrict,
  rate_plan_mapping_id uuid not null references pricing.supplier_inventory_mappings(id) on delete restrict,
  estimate_snapshot_id uuid not null references pricing.estimate_snapshots(id) on delete restrict,
  quote_json jsonb not null,
  quote_sha256 text not null,
  supplier_quote_ref text not null,
  check_in date not null,
  check_out date not null,
  currency char(3) not null,
  total_minor bigint not null,
  cancellation_terms text not null,
  mock boolean not null,
  request_idempotency_key text not null,
  status text not null default 'requested',
  supplier_booking_ref text null,
  confirmed_at timestamptz null,
  failed_at timestamptz null,
  failure_reason text null,
  cancellation_idempotency_key text null,
  cancel_requested_at timestamptz null,
  cancel_requested_by uuid null,
  cancellation_reason text null,
  supplier_cancellation_ref text null,
  penalty_minor bigint null,
  cancelled_at timestamptz null,
  cancel_failed_at timestamptz null,
  cancel_failure_reason text null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  constraint supplier_bookings_quote check (
    jsonb_typeof(quote_json) = 'object' and quote_sha256 ~ '^[0-9a-f]{64}$'
    and supplier_quote_ref ~ '\S' and char_length(supplier_quote_ref) <= 200
    and cancellation_terms ~ '\S' and char_length(cancellation_terms) <= 200
  ),
  constraint supplier_bookings_stay check (check_out > check_in),
  constraint supplier_bookings_money check (currency ~ '^[A-Z]{3}$' and total_minor > 0),
  constraint supplier_bookings_keys check (
    request_idempotency_key ~ '^\S{1,200}$'
    and (cancellation_idempotency_key is null or cancellation_idempotency_key ~ '^\S{1,200}$')
  ),
  constraint supplier_bookings_status check (status in (
    'requested', 'confirmed', 'failed', 'cancel_requested', 'cancelled', 'cancel_failed'
  )),
  constraint supplier_bookings_confirmed check (
    (status in ('requested', 'failed')) = (supplier_booking_ref is null)
    and (supplier_booking_ref is null) = (confirmed_at is null)
    and (supplier_booking_ref is null or (supplier_booking_ref ~ '\S' and char_length(supplier_booking_ref) <= 200))
  ),
  constraint supplier_bookings_failed check (
    (status = 'failed') = (failed_at is not null)
    and (failed_at is null or coalesce(failure_reason ~ '\S', false))
    and (failed_at is not null or failure_reason is null)
  ),
  constraint supplier_bookings_cancel_requested check (
    (status in ('cancel_requested', 'cancelled', 'cancel_failed')) = (cancellation_idempotency_key is not null)
    and (cancellation_idempotency_key is null) = (cancel_requested_at is null)
    and (cancellation_idempotency_key is null) = (cancel_requested_by is null)
    and (cancellation_idempotency_key is null or coalesce(cancellation_reason ~ '\S', false))
    and (cancellation_idempotency_key is not null or cancellation_reason is null)
  ),
  constraint supplier_bookings_cancelled check (
    (status = 'cancelled') = (cancelled_at is not null)
    and (cancelled_at is null) = (supplier_cancellation_ref is null)
    and (cancelled_at is null) = (penalty_minor is null)
    and (penalty_minor is null or penalty_minor >= 0)
  ),
  constraint supplier_bookings_cancel_failed check (
    (cancel_failed_at is null) = (cancel_failure_reason is null)
    and (status <> 'cancel_failed' or cancel_failed_at is not null)
  )
);

create unique index if not exists uq_supplier_bookings_request_key on bookings.supplier_bookings (request_idempotency_key);
create unique index if not exists uq_supplier_bookings_cancellation_key
  on bookings.supplier_bookings (cancellation_idempotency_key) where cancellation_idempotency_key is not null;
create unique index if not exists uq_supplier_bookings_attempt on bookings.supplier_bookings (service_id, attempt_no);
-- One live (not failed) supplier booking per stay service; a failed attempt may be followed by a new one.
create unique index if not exists uq_supplier_bookings_live_service
  on bookings.supplier_bookings (service_id) where status <> 'failed';
create unique index if not exists uq_supplier_bookings_supplier_ref
  on bookings.supplier_bookings (supplier_id, supplier_booking_ref) where supplier_booking_ref is not null;
create index if not exists idx_supplier_bookings_booking on bookings.supplier_bookings (booking_id, created_at);

create or replace function bookings.enforce_supplier_booking()
returns trigger
language plpgsql
set search_path = bookings, pricing, pg_temp
as $$
declare
  v_night date;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'requested' or new.supplier_booking_ref is not null or new.confirmed_at is not null
       or new.failed_at is not null or new.cancellation_idempotency_key is not null
       or new.cancelled_at is not null or new.cancel_failed_at is not null then
      raise exception 'supplier bookings start as requested; outcomes are recorded when the supplier answers'
        using errcode = 'check_violation';
    end if;
    if not exists (
      select 1 from bookings.demo_booking_services s
      join bookings.demo_trip_bookings b on b.id = s.booking_id
      where s.id = new.service_id and s.booking_id = new.booking_id and s.kind = 'stay'
        and s.status in ('pending', 'needs_attention')
        and b.payment_status in ('deposit_paid', 'paid_in_full')
        and b.estimate_snapshot_id = new.estimate_snapshot_id
    ) then
      raise exception 'supplier bookings need an unconfirmed stay service of a paid booking and its own estimate snapshot'
        using errcode = 'check_violation';
    end if;
    if not exists (
      select 1 from pricing.supplier_inventory_mappings rm
      join pricing.supplier_inventory_mappings um
        on um.id = rm.parent_mapping_id and um.mapping_level = 'unit' and um.verification_status = 'verified'
      join pricing.supplier_inventory_mappings pm
        on pm.id = um.parent_mapping_id and pm.mapping_level = 'property' and pm.verification_status = 'verified'
      where rm.id = new.rate_plan_mapping_id and rm.mapping_level = 'rate_plan'
        and rm.verification_status = 'verified' and rm.supplier_id = new.supplier_id
    ) then
      raise exception 'supplier bookings need a verified rate-plan mapping of the same supplier'
        using errcode = 'check_violation';
    end if;
    if not exists (
      select 1 from pricing.supplier_authority_on(new.supplier_id, 'accommodation', new.check_in) a
      where a.agreement_id = new.agreement_id
    ) then
      raise exception 'supplier bookings need the verified agreement covering the check-in date'
        using errcode = 'check_violation';
    end if;
    for v_night in select generate_series(new.check_in, new.check_out - 1, interval '1 day')::date loop
      if not exists (select 1 from pricing.supplier_authority_on(new.supplier_id, 'accommodation', v_night)) then
        raise exception 'no verified supplier agreement covers the night of %', v_night using errcode = 'check_violation';
      end if;
    end loop;
    return new;
  end if;

  if (new.id, new.booking_id, new.service_id, new.attempt_no, new.supplier_id, new.agreement_id,
      new.rate_plan_mapping_id, new.estimate_snapshot_id, new.quote_json, new.quote_sha256, new.supplier_quote_ref,
      new.check_in, new.check_out, new.currency, new.total_minor, new.cancellation_terms, new.mock,
      new.request_idempotency_key, new.created_at, new.created_by)
     is distinct from
     (old.id, old.booking_id, old.service_id, old.attempt_no, old.supplier_id, old.agreement_id,
      old.rate_plan_mapping_id, old.estimate_snapshot_id, old.quote_json, old.quote_sha256, old.supplier_quote_ref,
      old.check_in, old.check_out, old.currency, old.total_minor, old.cancellation_terms, old.mock,
      old.request_idempotency_key, old.created_at, old.created_by) then
    raise exception 'supplier booking identity and quote are immutable' using errcode = 'read_only_sql_transaction';
  end if;

  if not (
    (old.status = 'requested' and new.status in ('confirmed', 'failed'))
    or (old.status = 'confirmed' and new.status = 'cancel_requested')
    or (old.status = 'cancel_requested' and new.status in ('cancelled', 'cancel_failed'))
    or (old.status = 'cancel_failed' and new.status = 'cancel_requested')
  ) then
    raise exception 'supplier booking % cannot move from % to %', old.id, old.status, new.status
      using errcode = 'read_only_sql_transaction';
  end if;

  -- Each outcome is written only by its own transition, then kept.
  if ((new.supplier_booking_ref, new.confirmed_at) is distinct from (old.supplier_booking_ref, old.confirmed_at)
       and not (old.status = 'requested' and new.status = 'confirmed'))
     or ((new.failed_at, new.failure_reason) is distinct from (old.failed_at, old.failure_reason)
       and new.status <> 'failed')
     or ((new.cancellation_idempotency_key, new.cancel_requested_at, new.cancel_requested_by, new.cancellation_reason)
       is distinct from
       (old.cancellation_idempotency_key, old.cancel_requested_at, old.cancel_requested_by, old.cancellation_reason)
       and not (old.status = 'confirmed' and new.status = 'cancel_requested'))
     or ((new.supplier_cancellation_ref, new.penalty_minor, new.cancelled_at)
       is distinct from (old.supplier_cancellation_ref, old.penalty_minor, old.cancelled_at)
       and new.status <> 'cancelled')
     or ((new.cancel_failed_at, new.cancel_failure_reason) is distinct from (old.cancel_failed_at, old.cancel_failure_reason)
       and new.status <> 'cancel_failed') then
    raise exception 'supplier booking % outcomes are recorded once, by their own transition', old.id
      using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists supplier_bookings_enforce on bookings.supplier_bookings;
create trigger supplier_bookings_enforce
  before insert or update on bookings.supplier_bookings
  for each row execute function bookings.enforce_supplier_booking();

create or replace function bookings.forbid_supplier_booking_delete()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  raise exception 'supplier bookings are kept as history' using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists supplier_bookings_no_delete on bookings.supplier_bookings;
create trigger supplier_bookings_no_delete
  before delete on bookings.supplier_bookings
  for each row execute function bookings.forbid_supplier_booking_delete();

-- A stay service with a live supplier booking is confirmed only after the supplier confirms, with its reference.
-- Stays without a supplier booking (property-level and mock flows) are unaffected.
create or replace function bookings.require_supplier_confirmation()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
declare
  v_status text;
  v_ref text;
begin
  if new.kind <> 'stay' or new.status <> 'confirmed'
     or (old.status = 'confirmed' and new.details is not distinct from old.details) then
    return new;
  end if;
  select sb.status, sb.supplier_booking_ref into v_status, v_ref
  from bookings.supplier_bookings sb
  where sb.service_id = new.id and sb.status <> 'failed';
  if not found then
    return new;
  end if;
  if v_status <> 'confirmed' then
    raise exception 'this stay cannot be confirmed while its supplier booking is %', v_status
      using errcode = 'check_violation';
  end if;
  if new.details ->> 'reservationReference' is distinct from v_ref then
    raise exception 'this stay must be confirmed with the supplier booking reference'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists demo_booking_services_supplier_confirmation on bookings.demo_booking_services;
create trigger demo_booking_services_supplier_confirmation
  before update on bookings.demo_booking_services
  for each row execute function bookings.require_supplier_confirmation();

alter table bookings.supplier_bookings enable row level security;
alter table bookings.supplier_bookings force row level security;

drop policy if exists supplier_bookings_staff_read on bookings.supplier_bookings;
create policy supplier_bookings_staff_read on bookings.supplier_bookings
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on bookings.supplier_bookings from public, helm_anon, helm_authenticated;
