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
