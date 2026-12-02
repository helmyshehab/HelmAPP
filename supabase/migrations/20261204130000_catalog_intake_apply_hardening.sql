-- Prompt 3 follow-up: allow duplicate external_key rows in a batch (preview conflicts),
-- track the apply import run, and index claim recovery.

alter table catalog.import_intake_rows
  drop constraint if exists import_intake_rows_batch_key_unique;

create index if not exists idx_import_intake_rows_batch_external_key
  on catalog.import_intake_rows (batch_id, external_key);

alter table catalog.import_intake_batches
  add column if not exists apply_import_run_id uuid
    references catalog.import_runs(id) on delete set null;

create index if not exists idx_import_intake_batches_apply_run
  on catalog.import_intake_batches (apply_import_run_id)
  where apply_import_run_id is not null;

create index if not exists idx_import_intake_batches_claim
  on catalog.import_intake_batches (apply_claimed_at)
  where apply_claimed_at is not null and apply_completed_at is null;
