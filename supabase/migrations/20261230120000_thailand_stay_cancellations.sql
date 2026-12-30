-- Staff record a hotel cancellation already confirmed outside HELM.
create table if not exists bookings.thailand_stay_cancellations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings.demo_trip_bookings(id) on delete restrict,
  service_id uuid not null unique references bookings.demo_booking_services(id) on delete restrict,
  cancelled_at timestamptz not null default clock_timestamp(),
  cancelled_by uuid not null,
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  cancellation_reference text null check (char_length(btrim(cancellation_reference)) between 1 and 120),
  previous_service jsonb not null check (jsonb_typeof(previous_service) = 'object')
);

create or replace function bookings.preserve_thailand_stay_cancellation()
returns trigger
language plpgsql
set search_path = bookings, pg_temp
as $$
begin
  raise exception 'Thailand stay cancellations are kept as history' using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists thailand_stay_cancellations_immutable on bookings.thailand_stay_cancellations;
create trigger thailand_stay_cancellations_immutable
  before update or delete on bookings.thailand_stay_cancellations
  for each row execute function bookings.preserve_thailand_stay_cancellation();

create or replace function bookings.guard_cancelled_thailand_stay()
returns trigger
language plpgsql
security definer
set search_path = bookings, pg_temp
as $$
begin
  if exists (select 1 from bookings.thailand_stay_cancellations where service_id = old.id)
     and (old.status <> 'confirmed' or new.status <> 'needs_attention' or new.attention_note is null
       or new.confirmed_at is not null or new.confirmed_by is not null
       or new.document_bucket is not null or new.document_path is not null
       or new.document_file_name is not null or new.document_content_type is not null
       or new.document_byte_size is not null or new.details <> '{}'::jsonb) then
    raise exception 'this manually cancelled Thailand stay cannot be reopened'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists demo_booking_services_thailand_cancellation_guard on bookings.demo_booking_services;
create trigger demo_booking_services_thailand_cancellation_guard
  before update on bookings.demo_booking_services
  for each row execute function bookings.guard_cancelled_thailand_stay();

alter table bookings.thailand_stay_cancellations enable row level security;
alter table bookings.thailand_stay_cancellations force row level security;
revoke all on bookings.thailand_stay_cancellations from public, helm_anon, helm_authenticated;
