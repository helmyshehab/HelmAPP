-- HELM Prompt 3 — Staff Excel/CSV catalog intake (batch + row history)
-- Additive only. Reuses catalog.import_runs. Does not touch pricing offers/rates/estimates.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Extend import_runs with intake metadata (JSON imports leave these null)
-- ---------------------------------------------------------------------------
alter table catalog.import_runs
  add column if not exists intake_format text
    constraint import_runs_intake_format_check
      check (intake_format is null or intake_format in ('json', 'csv', 'xlsx')),
  add column if not exists source_filename text,
  add column if not exists content_sha256 text,
  add column if not exists parent_import_run_id uuid
    references catalog.import_runs(id) on delete set null;

create index if not exists idx_import_runs_parent
  on catalog.import_runs (parent_import_run_id)
  where parent_import_run_id is not null;

create index if not exists idx_import_runs_content_sha
  on catalog.import_runs (content_sha256)
  where content_sha256 is not null;

-- ---------------------------------------------------------------------------
-- Intake batches (one workbook/CSV dry-run or apply attempt)
-- ---------------------------------------------------------------------------
create table if not exists catalog.import_intake_batches (
  id uuid primary key default gen_random_uuid(),
  import_run_id uuid not null unique references catalog.import_runs(id) on delete cascade,
  format text not null check (format in ('csv', 'xlsx')),
  source_filename text,
  content_sha256 text not null,
  -- Staff-only original bytes (bounded at API). Null for companion-only metadata rows.
  original_bytes bytea,
  original_byte_length integer not null default 0
    check (original_byte_length >= 0),
  sheet_names text[] not null default '{}',
  bounds_summary jsonb not null default '{}'::jsonb,
  -- Concurrent apply guard: claim with UPDATE … WHERE apply_claimed_at is null
  apply_claimed_at timestamptz,
  apply_claimed_by uuid references identity.user_accounts(id),
  apply_completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint import_intake_batches_bytes_pair check (
    (original_bytes is null and original_byte_length = 0)
    or (original_bytes is not null and original_byte_length = length(original_bytes))
  )
);

create index if not exists idx_import_intake_batches_sha
  on catalog.import_intake_batches (content_sha256);

-- ---------------------------------------------------------------------------
-- Per-row intake history (original input + decision + outcome)
-- ---------------------------------------------------------------------------
create table if not exists catalog.import_intake_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references catalog.import_intake_batches(id) on delete cascade,
  row_number integer not null check (row_number >= 1),
  -- Stable identity for retries (supplied external_key or import-generated)
  external_key text not null,
  external_key_generated boolean not null default false,
  inventory_name text not null,
  original_input jsonb not null,
  decision text not null
    check (decision in (
      'ready_to_create',
      'matched',
      'skipped',
      'conflicting',
      'requires_review'
    )),
  match_place_id uuid references catalog.places(id) on delete set null,
  match_destination_id uuid references catalog.destinations(id) on delete set null,
  match_candidates jsonb not null default '[]'::jsonb,
  review_issues jsonb not null default '[]'::jsonb,
  resolved jsonb not null default '{}'::jsonb,
  -- Staff review actions captured before/during apply
  staff_action text
    check (staff_action is null or staff_action in (
      'create',
      'skip',
      'leave_matched',
      'propose_revision'
    )),
  staff_resolution jsonb not null default '{}'::jsonb,
  outcome text
    check (outcome is null or outcome in (
      'created',
      'skipped',
      'matched_unchanged',
      'revision_created',
      'failed',
      'blocked'
    )),
  outcome_entity_type text
    check (outcome_entity_type is null or outcome_entity_type in ('place', 'destination')),
  outcome_entity_id uuid,
  outcome_revision_id uuid,
  outcome_error text,
  outcome_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint import_intake_rows_batch_row_unique unique (batch_id, row_number),
  constraint import_intake_rows_batch_key_unique unique (batch_id, external_key)
);

create index if not exists idx_import_intake_rows_batch_decision
  on catalog.import_intake_rows (batch_id, decision);

create index if not exists idx_import_intake_rows_external_key
  on catalog.import_intake_rows (external_key);

create index if not exists idx_import_intake_rows_outcome
  on catalog.import_intake_rows (batch_id, outcome)
  where outcome is not null;

drop trigger if exists import_intake_rows_set_updated_at on catalog.import_intake_rows;
create trigger import_intake_rows_set_updated_at
  before update on catalog.import_intake_rows
  for each row execute function ops.set_updated_at();

-- ---------------------------------------------------------------------------
-- Optional approved supplier / partner identity mappings (exact-key match)
-- ---------------------------------------------------------------------------
create table if not exists catalog.intake_identity_mappings (
  id uuid primary key default gen_random_uuid(),
  mapping_key text not null,
  place_id uuid references catalog.places(id) on delete cascade,
  destination_id uuid references catalog.destinations(id) on delete cascade,
  supplier_code text,
  notes text,
  approved boolean not null default true,
  approved_by uuid references identity.user_accounts(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intake_identity_mappings_key_unique unique (mapping_key),
  constraint intake_identity_mappings_one_target check (
    (place_id is not null and destination_id is null)
    or (place_id is null and destination_id is not null)
  )
);

drop trigger if exists intake_identity_mappings_set_updated_at on catalog.intake_identity_mappings;
create trigger intake_identity_mappings_set_updated_at
  before update on catalog.intake_identity_mappings
  for each row execute function ops.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS — staff-only; original workbook bytes never public
-- ---------------------------------------------------------------------------
alter table catalog.import_intake_batches enable row level security;
alter table catalog.import_intake_batches force row level security;
alter table catalog.import_intake_rows enable row level security;
alter table catalog.import_intake_rows force row level security;
alter table catalog.intake_identity_mappings enable row level security;
alter table catalog.intake_identity_mappings force row level security;

drop policy if exists import_intake_batches_staff_select on catalog.import_intake_batches;
create policy import_intake_batches_staff_select on catalog.import_intake_batches
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists import_intake_batches_staff_insert on catalog.import_intake_batches;
create policy import_intake_batches_staff_insert on catalog.import_intake_batches
  for insert
  with check (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists import_intake_batches_admin_all on catalog.import_intake_batches;
create policy import_intake_batches_admin_all on catalog.import_intake_batches
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

drop policy if exists import_intake_rows_staff_select on catalog.import_intake_rows;
create policy import_intake_rows_staff_select on catalog.import_intake_rows
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists import_intake_rows_staff_insert on catalog.import_intake_rows;
create policy import_intake_rows_staff_insert on catalog.import_intake_rows
  for insert
  with check (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists import_intake_rows_admin_all on catalog.import_intake_rows;
create policy import_intake_rows_admin_all on catalog.import_intake_rows
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

drop policy if exists intake_identity_mappings_staff_select on catalog.intake_identity_mappings;
create policy intake_identity_mappings_staff_select on catalog.intake_identity_mappings
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists intake_identity_mappings_admin_all on catalog.intake_identity_mappings;
create policy intake_identity_mappings_admin_all on catalog.intake_identity_mappings
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

-- ---------------------------------------------------------------------------
-- Grants: Nest service role owns writes; JWT staff read-only on intake tables
-- ---------------------------------------------------------------------------
revoke all on catalog.import_intake_batches from public;
revoke all on catalog.import_intake_rows from public;
revoke all on catalog.intake_identity_mappings from public;

revoke insert, update, delete on
  catalog.import_intake_batches,
  catalog.import_intake_rows,
  catalog.intake_identity_mappings
from helm_authenticated, helm_anon;

grant select on
  catalog.import_intake_batches,
  catalog.import_intake_rows,
  catalog.intake_identity_mappings
to helm_authenticated;
