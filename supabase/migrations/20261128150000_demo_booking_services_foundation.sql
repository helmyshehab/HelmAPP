-- Per-service staff checklist for simulated paid demo bookings (plain Postgres + Supabase).
-- Document bytes live in the SUPABASE_ONLY booking-documents bucket; this table stores metadata only.

create table if not exists bookings.demo_booking_services (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings.demo_trip_bookings(id) on delete cascade,
  kind text not null
    check (kind in ('flights', 'domestic_flights', 'stay', 'activity', 'transfers')),
  activity_slug text null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'needs_attention')),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  attention_note text null,
  document_bucket text null,
  document_path text null,
  document_file_name text null,
  document_content_type text null,
  document_byte_size integer null
    check (document_byte_size is null or document_byte_size > 0),
  confirmed_at timestamptz null,
  confirmed_by uuid null references identity.user_accounts(id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  check (
    (kind = 'activity' and activity_slug is not null and length(trim(activity_slug)) > 0)
    or (kind <> 'activity' and activity_slug is null)
  ),
  check (
    (document_path is null and document_bucket is null and document_file_name is null
      and document_content_type is null and document_byte_size is null)
    or (document_path is not null and document_bucket is not null and document_file_name is not null
      and document_content_type is not null and document_byte_size is not null)
  )
);

create unique index if not exists uq_demo_booking_services_item
  on bookings.demo_booking_services (booking_id, kind, coalesce(activity_slug, ''));

create index if not exists idx_demo_booking_services_booking
  on bookings.demo_booking_services (booking_id, kind);

alter table bookings.demo_booking_services enable row level security;
revoke all on bookings.demo_booking_services from public, helm_authenticated;

-- Backfill flights/stay from legacy confirmations jsonb for bookings that pre-date this table.
insert into bookings.demo_booking_services (
  booking_id, kind, status, confirmed_at, confirmed_by, details, updated_at
)
select
  b.id,
  k.kind,
  case when b.confirmations ? k.kind then 'confirmed' else 'pending' end,
  case
    when b.confirmations ? k.kind
      then nullif(b.confirmations -> k.kind ->> 'confirmedAt', '')::timestamptz
    else null
  end,
  case
    when b.confirmations ? k.kind
      then nullif(b.confirmations -> k.kind ->> 'confirmedBy', '')::uuid
    else null
  end,
  '{}'::jsonb,
  clock_timestamp()
from bookings.demo_trip_bookings b
cross join lateral (
  select unnest(array['flights', 'stay']::text[]) as kind
) k
on conflict do nothing;

-- Map legacy bundled "activities" confirmation onto one activity row when possible.
insert into bookings.demo_booking_services (
  booking_id, kind, activity_slug, status, confirmed_at, confirmed_by, details, updated_at
)
select
  b.id,
  'activity',
  slug.activity_slug,
  case when b.confirmations ? 'activities' then 'confirmed' else 'pending' end,
  case
    when b.confirmations ? 'activities'
      then nullif(b.confirmations -> 'activities' ->> 'confirmedAt', '')::timestamptz
    else null
  end,
  case
    when b.confirmations ? 'activities'
      then nullif(b.confirmations -> 'activities' ->> 'confirmedBy', '')::uuid
    else null
  end,
  jsonb_build_object('activityName', slug.activity_slug),
  clock_timestamp()
from bookings.demo_trip_bookings b
cross join lateral (
  select jsonb_array_elements_text(
    coalesce(b.constraints_json -> 'selections' -> 'includedActivitySlugs', '[]'::jsonb)
  ) as activity_slug
) slug
where coalesce((b.quote_json ->> 'activitiesTotalEgp')::integer, 0) > 0
  and slug.activity_slug is not null
  and length(trim(slug.activity_slug)) > 0
on conflict do nothing;
