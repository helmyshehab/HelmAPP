-- Soft-delete for private trip drafts (list/get hide deleted rows).
-- Submitted trip requests and demo bookings protect the draft from deletion.

alter table trips.trip_drafts
  add column if not exists deleted_at timestamptz null;

create index if not exists idx_trip_drafts_user_active
  on trips.trip_drafts (user_id, updated_at desc)
  where deleted_at is null;

create index if not exists idx_trip_drafts_user_deleted
  on trips.trip_drafts (user_id, deleted_at)
  where deleted_at is not null;
