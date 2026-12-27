-- Keep one hosted Paymob checkout per booking, even if a database is misconfigured across modes.
create unique index if not exists payment_intents_one_paymob_mode_checkout_uidx
  on bookings.payment_intents (booking_id)
  where provider in ('paymob_sandbox', 'paymob_live');

create unique index if not exists payment_intents_one_paymob_live_transaction_uidx
  on bookings.payment_intents (provider_transaction_id)
  where provider = 'paymob_live' and provider_transaction_id is not null;

-- An ambiguous refund must reserve the charge in either Paymob mode.
create unique index if not exists payment_refunds_one_open_paymob_mode_charge_uidx
  on bookings.payment_refunds (payment_intent_id)
  where provider in ('paymob_sandbox', 'paymob_live') and status = 'requested';
