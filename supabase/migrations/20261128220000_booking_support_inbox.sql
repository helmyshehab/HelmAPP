-- Booking-linked support inbox: one thread per demo booking, plain-text messages.

create table if not exists bookings.support_threads (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique
    references bookings.demo_trip_bookings (id) on delete cascade,
  traveler_user_id uuid not null
    references identity.user_accounts (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  last_message_at timestamptz null,
  traveler_last_read_at timestamptz null,
  staff_last_read_at timestamptz null,
  traveler_has_unread boolean not null default false,
  staff_has_unread boolean not null default false
);

create index if not exists idx_support_threads_staff_inbox
  on bookings.support_threads (
    staff_has_unread desc,
    last_message_at desc nulls last,
    updated_at desc,
    id desc
  );

create index if not exists idx_support_threads_traveler
  on bookings.support_threads (
    traveler_user_id,
    last_message_at desc nulls last,
    updated_at desc,
    id desc
  );

create table if not exists bookings.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null
    references bookings.support_threads (id) on delete cascade,
  sender_user_id uuid not null
    references identity.user_accounts (id),
  sender_role text not null
    check (sender_role in ('traveler', 'staff')),
  body text not null
    check (char_length(btrim(body)) >= 1 and char_length(body) <= 4000),
  client_request_key text not null
    check (char_length(btrim(client_request_key)) >= 8 and char_length(client_request_key) <= 128),
  created_at timestamptz not null default clock_timestamp(),
  unique (thread_id, sender_user_id, client_request_key)
);

create index if not exists idx_support_messages_thread_created
  on bookings.support_messages (thread_id, created_at asc, id asc);

alter table bookings.support_threads enable row level security;
alter table bookings.support_messages enable row level security;
revoke all on bookings.support_threads from public, helm_authenticated;
revoke all on bookings.support_messages from public, helm_authenticated;
