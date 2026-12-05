-- Phuket planner booking checkout: payment ledger on demo bookings + idempotent intents.
-- Ubud demo rows keep defaults (booking_kind = ubud_demo, payment fully paid on insert).

alter table bookings.demo_trip_bookings
  add column if not exists booking_kind text not null default 'ubud_demo'
    constraint demo_trip_bookings_booking_kind_check
      check (booking_kind in ('ubud_demo', 'phuket_planner'));

alter table bookings.demo_trip_bookings
  add column if not exists payment_status text not null default 'paid_in_full'
    constraint demo_trip_bookings_payment_status_check
      check (payment_status in (
        'awaiting_payment',
        'deposit_paid',
        'paid_in_full'
      ));

alter table bookings.demo_trip_bookings
  add column if not exists currency text not null default 'EGP';

alter table bookings.demo_trip_bookings
  add column if not exists total_minor bigint not null default 0
    constraint demo_trip_bookings_total_minor_nonneg check (total_minor >= 0);

alter table bookings.demo_trip_bookings
  add column if not exists deposit_minor bigint not null default 0
    constraint demo_trip_bookings_deposit_minor_nonneg check (deposit_minor >= 0);

alter table bookings.demo_trip_bookings
  add column if not exists balance_minor bigint not null default 0
    constraint demo_trip_bookings_balance_minor_nonneg check (balance_minor >= 0);

alter table bookings.demo_trip_bookings
  add column if not exists amount_paid_minor bigint not null default 0
    constraint demo_trip_bookings_amount_paid_nonneg check (amount_paid_minor >= 0);

alter table bookings.demo_trip_bookings
  add column if not exists balance_due_date date null;

alter table bookings.demo_trip_bookings
  add column if not exists plan_version integer null;

alter table bookings.demo_trip_bookings
  add column if not exists estimate_snapshot_id uuid null;

alter table bookings.demo_trip_bookings
  add column if not exists offer_fingerprint text null;

alter table bookings.demo_trip_bookings
  add column if not exists synthetic_pricing boolean not null default false;

alter table bookings.demo_trip_bookings
  add column if not exists mock_payment boolean not null default true;

-- Backfill Ubud demos: treat historical rows as fully paid at quote total when present.
update bookings.demo_trip_bookings
set payment_status = 'paid_in_full',
    amount_paid_minor = greatest(
      coalesce((quote_json ->> 'totalEgpMinor')::bigint, 0),
      coalesce(((quote_json ->> 'totalEgp')::numeric * 100)::bigint, 0),
      amount_paid_minor
    ),
    total_minor = greatest(
      coalesce((quote_json ->> 'totalEgpMinor')::bigint, 0),
      coalesce(((quote_json ->> 'totalEgp')::numeric * 100)::bigint, 0),
      total_minor
    ),
    deposit_minor = greatest(
      coalesce((quote_json ->> 'totalEgpMinor')::bigint, 0),
      coalesce(((quote_json ->> 'totalEgp')::numeric * 100)::bigint, 0),
      deposit_minor
    )
where booking_kind = 'ubud_demo';

create table if not exists bookings.checkout_offers (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  draft_id uuid null,
  preview_token_hash text null,
  plan_version integer not null,
  estimate_snapshot_id uuid null,
  offer_fingerprint text not null,
  payload_json jsonb not null check (jsonb_typeof(payload_json) = 'object'),
  status text not null default 'open'
    constraint checkout_offers_status_check check (status in ('open', 'accepted', 'expired', 'superseded')),
  expires_at timestamptz not null,
  accepted_booking_id uuid null,
  created_at timestamptz not null default clock_timestamp(),
  accepted_at timestamptz null
);

create index if not exists idx_checkout_offers_owner_created
  on bookings.checkout_offers (user_id, created_at desc);

create table if not exists bookings.payment_intents (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings.demo_trip_bookings(id) on delete cascade,
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  purpose text not null
    constraint payment_intents_purpose_check check (purpose in ('deposit', 'balance', 'full')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null,
  client_request_key text not null,
  provider text not null default 'mock',
  provider_session_id text null,
  status text not null default 'created'
    constraint payment_intents_status_check
      check (status in ('created', 'failed', 'succeeded')),
  mock boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (booking_id, client_request_key)
);

create index if not exists idx_payment_intents_booking
  on bookings.payment_intents (booking_id, created_at desc);

alter table bookings.checkout_offers enable row level security;
alter table bookings.payment_intents enable row level security;
revoke all on bookings.checkout_offers from public, helm_authenticated;
revoke all on bookings.payment_intents from public, helm_authenticated;
