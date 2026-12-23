-- Traveler refund ledger for paid bookings. One row per refund an administrator asks the payment provider for, keyed
-- by the client's request key so a repeated request returns the same refund. Each refund returns part of one
-- succeeded charge (bookings.payment_intents) of the same booking, in that charge's currency. Status moves
-- requested -> succeeded | failed; a refund whose provider answer is unknown stays requested and is retried with the
-- same provider key. Requested and succeeded refunds together can never exceed their charge or the booking's amount
-- paid: the insert locks the booking and counts them, and bookings.demo_trip_bookings.amount_refunded_minor (succeeded
-- refunds only) stays within amount_paid_minor. A refunded charge stays succeeded. Supplier cancellation penalties stay on bookings.supplier_bookings and are not traveler refunds;
-- nothing here is written when a supplier booking is cancelled. Additive only; payment status is unchanged.

alter table bookings.demo_trip_bookings
  add column if not exists amount_refunded_minor bigint not null default 0;

alter table bookings.demo_trip_bookings drop constraint if exists demo_trip_bookings_amount_refunded_within_paid;
alter table bookings.demo_trip_bookings add constraint demo_trip_bookings_amount_refunded_within_paid
  check (amount_refunded_minor >= 0 and amount_refunded_minor <= amount_paid_minor);

create table if not exists bookings.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings.demo_trip_bookings(id) on delete restrict,
  payment_intent_id uuid not null references bookings.payment_intents(id) on delete restrict,
  amount_minor bigint not null,
  currency char(3) not null,
  client_request_key text not null,
  provider text not null,
  mock boolean not null,
  reason text not null,
  status text not null default 'requested',
  provider_refund_ref text null,
  succeeded_at timestamptz null,
  failed_at timestamptz null,
  failure_reason text null,
  requested_at timestamptz not null default now(),
  requested_by uuid not null references identity.user_accounts(id) on delete restrict,
  constraint payment_refunds_money check (amount_minor > 0 and currency ~ '^[A-Z]{3}$'),
  constraint payment_refunds_request check (
    client_request_key ~ '^\S{8,200}$' and provider ~ '^\S{1,50}$'
    and reason ~ '\S' and char_length(reason) <= 500
  ),
  constraint payment_refunds_status check (status in ('requested', 'succeeded', 'failed')),
  constraint payment_refunds_succeeded check (
    (status = 'succeeded') = (provider_refund_ref is not null)
    and (provider_refund_ref is null) = (succeeded_at is null)
    and (provider_refund_ref is null or (provider_refund_ref ~ '\S' and char_length(provider_refund_ref) <= 200))
  ),
  constraint payment_refunds_failed check (
    (status = 'failed') = (failed_at is not null)
    and (failed_at is null) = (failure_reason is null)
    and (failure_reason is null or (failure_reason ~ '\S' and char_length(failure_reason) <= 500))
  ),
  constraint payment_refunds_request_key unique (booking_id, client_request_key)
);

create index if not exists idx_payment_refunds_booking on bookings.payment_refunds (booking_id, requested_at);
create index if not exists idx_payment_refunds_intent on bookings.payment_refunds (payment_intent_id);

create or replace function bookings.enforce_payment_refund()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
declare
  v_paid bigint;
  v_currency text;
  v_reserved bigint;
  v_charge record;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'requested' or new.provider_refund_ref is not null or new.succeeded_at is not null
       or new.failed_at is not null or new.failure_reason is not null then
      raise exception 'refunds start as requested, with no outcome' using errcode = 'check_violation';
    end if;
    -- Serializes refunds per booking, so concurrent requests cannot together pass the amount paid.
    select amount_paid_minor, currency into v_paid, v_currency
    from bookings.demo_trip_bookings where id = new.booking_id for update;
    if not found then
      raise exception 'refund booking % does not exist', new.booking_id using errcode = 'foreign_key_violation';
    end if;
    if new.currency is distinct from v_currency then
      raise exception 'a refund must be in the booking currency %', v_currency using errcode = 'check_violation';
    end if;
    select coalesce(sum(amount_minor), 0) into v_reserved
    from bookings.payment_refunds where booking_id = new.booking_id and status <> 'failed';
    if v_reserved + new.amount_minor > v_paid then
      raise exception 'refunds would exceed the amount paid (% paid, % already refunded or pending)', v_paid, v_reserved
        using errcode = 'check_violation';
    end if;
    select pi.booking_id, pi.status, pi.amount_minor, pi.currency into v_charge
    from bookings.payment_intents pi where pi.id = new.payment_intent_id;
    if not found or v_charge.booking_id <> new.booking_id or v_charge.status <> 'succeeded' then
      raise exception 'a refund must return a succeeded charge of the same booking' using errcode = 'check_violation';
    end if;
    if new.currency is distinct from v_charge.currency then
      raise exception 'a refund must be in its charge currency %', v_charge.currency using errcode = 'check_violation';
    end if;
    select coalesce(sum(amount_minor), 0) into v_reserved
    from bookings.payment_refunds where payment_intent_id = new.payment_intent_id and status <> 'failed';
    if v_reserved + new.amount_minor > v_charge.amount_minor then
      raise exception 'refunds would exceed the charge (% charged, % already refunded or pending)',
        v_charge.amount_minor, v_reserved using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if (new.id, new.booking_id, new.payment_intent_id, new.amount_minor, new.currency, new.client_request_key, new.provider, new.mock,
      new.reason, new.requested_at, new.requested_by)
     is distinct from
     (old.id, old.booking_id, old.payment_intent_id, old.amount_minor, old.currency, old.client_request_key, old.provider, old.mock,
      old.reason, old.requested_at, old.requested_by) then
    raise exception 'refund requests are immutable' using errcode = 'read_only_sql_transaction';
  end if;
  if not (old.status = 'requested' and new.status in ('succeeded', 'failed')) then
    raise exception 'refund % cannot move from % to %', old.id, old.status, new.status
      using errcode = 'read_only_sql_transaction';
  end if;
  if new.status = 'succeeded' then
    update bookings.demo_trip_bookings
    set amount_refunded_minor = amount_refunded_minor + new.amount_minor
    where id = new.booking_id;
  end if;
  return new;
end;
$$;

drop trigger if exists payment_refunds_enforce on bookings.payment_refunds;
create trigger payment_refunds_enforce
  before insert or update on bookings.payment_refunds
  for each row execute function bookings.enforce_payment_refund();

create or replace function bookings.forbid_payment_refund_delete()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  raise exception 'refunds are kept as history' using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists payment_refunds_no_delete on bookings.payment_refunds;
create trigger payment_refunds_no_delete
  before delete on bookings.payment_refunds
  for each row execute function bookings.forbid_payment_refund_delete();

create or replace function bookings.keep_refunded_charge()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  if (new.booking_id, new.status, new.amount_minor, new.currency)
       is distinct from (old.booking_id, old.status, old.amount_minor, old.currency)
     and exists (select 1 from bookings.payment_refunds r where r.payment_intent_id = old.id) then
    raise exception 'a charge with refunds keeps its booking, status, amount, and currency'
      using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists payment_intents_keep_refunded on bookings.payment_intents;
create trigger payment_intents_keep_refunded
  before update on bookings.payment_intents
  for each row execute function bookings.keep_refunded_charge();

-- The refunded total moves only with a succeeded refund, which updates it from the refund trigger above.
create or replace function bookings.guard_amount_refunded()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  if new.amount_refunded_minor is distinct from old.amount_refunded_minor and pg_trigger_depth() < 2 then
    raise exception 'the refunded amount changes only when a refund succeeds' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists demo_trip_bookings_amount_refunded on bookings.demo_trip_bookings;
create trigger demo_trip_bookings_amount_refunded
  before update of amount_refunded_minor on bookings.demo_trip_bookings
  for each row execute function bookings.guard_amount_refunded();

alter table bookings.payment_refunds enable row level security;
alter table bookings.payment_refunds force row level security;

drop policy if exists payment_refunds_staff_read on bookings.payment_refunds;
create policy payment_refunds_staff_read on bookings.payment_refunds
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on bookings.payment_refunds from public, helm_anon, helm_authenticated;
