-- Paymob sandbox checkout stores the merchant reference Paymob returns as merchant_order_id,
-- the hosted checkout URL for a pending attempt, and the provider transaction id used for refunds.
-- Additive only. Mock charges leave these columns null.

alter table bookings.payment_intents
  add column if not exists merchant_reference text null;

alter table bookings.payment_intents
  add column if not exists checkout_url text null;

alter table bookings.payment_intents
  add column if not exists provider_transaction_id text null;

create unique index if not exists payment_intents_merchant_reference_uidx
  on bookings.payment_intents (merchant_reference)
  where merchant_reference is not null;

-- Even a declined card can be retried in its original hosted session.
create unique index if not exists payment_intents_one_paymob_checkout_uidx
  on bookings.payment_intents (booking_id) where provider = 'paymob_sandbox';

-- A durable dispatch claim preserves the immutability of a requested refund.
create table if not exists bookings.paymob_refund_dispatches (
  refund_id uuid primary key references bookings.payment_refunds(id),
  dispatched_at timestamptz not null default clock_timestamp()
);
alter table bookings.paymob_refund_dispatches enable row level security;
alter table bookings.paymob_refund_dispatches force row level security;
revoke all on bookings.paymob_refund_dispatches from public, helm_anon, helm_authenticated;

create unique index if not exists payment_refunds_one_open_paymob_charge_uidx
  on bookings.payment_refunds (payment_intent_id)
  where provider = 'paymob_sandbox' and status = 'requested';
