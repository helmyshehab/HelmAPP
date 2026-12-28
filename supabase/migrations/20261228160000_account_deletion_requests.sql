begin;

-- Keep only the subject and workflow timestamps after the account is removed.
-- The row blocks previously issued JWTs from recreating a deleted account.
create table if not exists identity.account_deletion_requests (
  user_id uuid primary key,
  requested_at timestamptz not null default now(),
  processing_at timestamptz,
  processing_by uuid,
  completed_at timestamptz,
  constraint account_deletion_completion_order check (
    completed_at is null or (processing_at is not null and completed_at >= processing_at)
  )
);

alter table identity.account_deletion_requests enable row level security;
create index if not exists account_deletion_pending_idx
  on identity.account_deletion_requests (requested_at, user_id) where completed_at is null;

commit;
