-- HELM Prompt 4 — Authorized catalog enrichment jobs + source permission policy
-- Additive only. Staff-only. No outbound fetch. Provider spend stays disabled (mock adapter).

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Source permission records (independent capability flags)
-- A URL / workbook permission_reference alone never authorizes processing.
-- ---------------------------------------------------------------------------
create table if not exists catalog.source_permission_records (
  id uuid primary key default gen_random_uuid(),
  source_id uuid null references catalog.sources(id) on delete restrict,
  -- Staff approval packet (contract ID, ticket, signed note). Not a URL.
  approval_reference text not null
    constraint source_permission_approval_reference_len
      check (char_length(trim(approval_reference)) between 4 and 200),
  reviewer_id uuid not null references identity.user_accounts(id),
  reviewed_at timestamptz not null default now(),
  valid_from timestamptz not null default now(),
  valid_until timestamptz null,
  revoked_at timestamptz null,
  revoked_by uuid null references identity.user_accounts(id),
  retention_until timestamptz not null,
  attribution text null
    constraint source_permission_attribution_len
      check (attribution is null or char_length(attribution) <= 500),
  -- Independent capability flags (default deny)
  allow_retrieve boolean not null default false,
  allow_retain boolean not null default false,
  allow_model_processing boolean not null default false,
  allow_traveler_display boolean not null default false,
  permission_version integer not null default 1
    constraint source_permission_version_positive check (permission_version >= 1),
  notes text null
    constraint source_permission_notes_len
      check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_permission_validity_window check (
    valid_until is null or valid_until > valid_from
  ),
  constraint source_permission_revoke_shape check (
    (revoked_at is null and revoked_by is null)
    or (revoked_at is not null and revoked_by is not null)
  ),
  constraint source_permission_retention_after_from check (
    retention_until >= valid_from
  )
);

create index if not exists idx_source_permission_source
  on catalog.source_permission_records (source_id)
  where source_id is not null;

create index if not exists idx_source_permission_active
  on catalog.source_permission_records (id)
  where revoked_at is null;

drop trigger if exists source_permission_records_set_updated_at
  on catalog.source_permission_records;
create trigger source_permission_records_set_updated_at
  before update on catalog.source_permission_records
  for each row execute function ops.set_updated_at();

comment on table catalog.source_permission_records is
  'Staff-approved source use rights. Retrieval, retention, model processing, and traveler display are independent.';

-- ---------------------------------------------------------------------------
-- Staff-supplied bounded excerpts (raw text staff-only; retention enforced)
-- ---------------------------------------------------------------------------
create table if not exists catalog.enrichment_excerpts (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references catalog.sources(id) on delete restrict,
  permission_id uuid not null references catalog.source_permission_records(id) on delete restrict,
  -- Compact local ID supplied to the model (ev1, ev2, …) — not a catalog UUID
  local_evidence_id text not null
    constraint enrichment_excerpts_local_id_len
      check (char_length(local_evidence_id) between 2 and 32),
  excerpt_text text null
    constraint enrichment_excerpts_text_len
      check (excerpt_text is null or char_length(excerpt_text) between 1 and 4000),
  excerpt_sha256 text not null
    constraint enrichment_excerpts_sha_len
      check (char_length(excerpt_sha256) = 64),
  field_hints text[] not null default '{}',
  retention_until timestamptz not null,
  purged_at timestamptz null,
  created_by uuid not null references identity.user_accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint enrichment_excerpts_purged_clears_text check (
    (purged_at is null and excerpt_text is not null)
    or (purged_at is not null and excerpt_text is null)
  )
);

create unique index if not exists uq_enrichment_excerpts_permission_local
  on catalog.enrichment_excerpts (permission_id, local_evidence_id);

create index if not exists idx_enrichment_excerpts_retention
  on catalog.enrichment_excerpts (retention_until)
  where purged_at is null;

drop trigger if exists enrichment_excerpts_set_updated_at on catalog.enrichment_excerpts;
create trigger enrichment_excerpts_set_updated_at
  before update on catalog.enrichment_excerpts
  for each row execute function ops.set_updated_at();

comment on table catalog.enrichment_excerpts is
  'Bounded staff-supplied source excerpts. Raw text is staff-only and purged after retention_until.';

-- ---------------------------------------------------------------------------
-- Enrichment job status
-- ---------------------------------------------------------------------------
do $$ begin
  create type catalog.enrichment_job_status as enum (
    'queued',
    'running',
    'succeeded',
    'failed',
    'needs_review',
    'cancelled'
  );
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- Enrichment jobs (fingerprint-deduped, claimable, retryable)
-- ---------------------------------------------------------------------------
create table if not exists catalog.enrichment_jobs (
  id uuid primary key default gen_random_uuid(),
  intake_row_id uuid not null references catalog.import_intake_rows(id) on delete restrict,
  entity_type text not null
    constraint enrichment_jobs_entity_type_check check (entity_type in ('place')),
  entity_id uuid not null,
  base_content_revision integer not null
    constraint enrichment_jobs_base_revision_positive check (base_content_revision >= 1),
  -- Stable fingerprint over row + entity + base revision + evidence/permission versions + contract
  fingerprint text not null
    constraint enrichment_jobs_fingerprint_len
      check (char_length(fingerprint) = 64),
  contract_version text not null default 'helm.enrichment.result.v1'
    constraint enrichment_jobs_contract_version_len
      check (char_length(contract_version) between 8 and 80),
  evidence_version text not null
    constraint enrichment_jobs_evidence_version_len
      check (char_length(evidence_version) = 64),
  permission_version text not null
    constraint enrichment_jobs_permission_version_len
      check (char_length(permission_version) = 64),
  status catalog.enrichment_job_status not null default 'queued',
  attempt_count integer not null default 0
    constraint enrichment_jobs_attempt_count_nonneg check (attempt_count >= 0),
  max_attempts integer not null default 3
    constraint enrichment_jobs_max_attempts_positive check (max_attempts >= 1 and max_attempts <= 10),
  claim_token uuid null,
  claimed_at timestamptz null,
  claimed_by uuid null references identity.user_accounts(id),
  claim_expires_at timestamptz null,
  started_at timestamptz null,
  finished_at timestamptz null,
  -- Sanitized review payload only — never raw excerpts, workbook bytes, or full prompts
  result_summary jsonb not null default '{}'::jsonb
    constraint enrichment_jobs_result_summary_object
      check (jsonb_typeof(result_summary) = 'object'),
  error_code text null
    constraint enrichment_jobs_error_code_len
      check (error_code is null or char_length(error_code) <= 80),
  error_message text null
    constraint enrichment_jobs_error_message_len
      check (error_message is null or char_length(error_message) <= 500),
  outcome_revision_id uuid null references catalog.entity_revisions(id) on delete set null,
  prior_revision_id uuid null references catalog.entity_revisions(id) on delete set null,
  excerpt_ids uuid[] not null default '{}',
  created_by uuid not null references identity.user_accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint enrichment_jobs_claim_shape check (
    (claim_token is null and claimed_at is null and claimed_by is null and claim_expires_at is null)
    or (
      claim_token is not null
      and claimed_at is not null
      and claimed_by is not null
      and claim_expires_at is not null
    )
  )
);

-- Concurrent start dedupe: one active job per fingerprint
create unique index if not exists uq_enrichment_jobs_fingerprint_active
  on catalog.enrichment_jobs (fingerprint)
  where status in ('queued', 'running', 'succeeded', 'needs_review');

create index if not exists idx_enrichment_jobs_intake_row
  on catalog.enrichment_jobs (intake_row_id, created_at desc);

create index if not exists idx_enrichment_jobs_entity
  on catalog.enrichment_jobs (entity_type, entity_id, created_at desc);

create index if not exists idx_enrichment_jobs_status_claim
  on catalog.enrichment_jobs (status, claim_expires_at)
  where status = 'running';

drop trigger if exists enrichment_jobs_set_updated_at on catalog.enrichment_jobs;
create trigger enrichment_jobs_set_updated_at
  before update on catalog.enrichment_jobs
  for each row execute function ops.set_updated_at();

comment on table catalog.enrichment_jobs is
  'Staff enrichment attempts from resolved intake rows. Fingerprint-deduped; claim-token fenced; mock-only in Prompt 4.';

-- ---------------------------------------------------------------------------
-- Job ↔ excerpt association (immutable snapshot of what the job used)
-- ---------------------------------------------------------------------------
create table if not exists catalog.enrichment_job_excerpts (
  job_id uuid not null references catalog.enrichment_jobs(id) on delete cascade,
  excerpt_id uuid not null references catalog.enrichment_excerpts(id) on delete restrict,
  local_evidence_id text not null,
  permission_id uuid not null references catalog.source_permission_records(id) on delete restrict,
  permission_version integer not null,
  primary key (job_id, excerpt_id)
);

create index if not exists idx_enrichment_job_excerpts_excerpt
  on catalog.enrichment_job_excerpts (excerpt_id);

-- ---------------------------------------------------------------------------
-- RLS — staff select; Nest service role owns writes (JWT cannot mutate)
-- ---------------------------------------------------------------------------
alter table catalog.source_permission_records enable row level security;
alter table catalog.source_permission_records force row level security;
alter table catalog.enrichment_excerpts enable row level security;
alter table catalog.enrichment_excerpts force row level security;
alter table catalog.enrichment_jobs enable row level security;
alter table catalog.enrichment_jobs force row level security;
alter table catalog.enrichment_job_excerpts enable row level security;
alter table catalog.enrichment_job_excerpts force row level security;

drop policy if exists source_permission_records_staff_select on catalog.source_permission_records;
create policy source_permission_records_staff_select on catalog.source_permission_records
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists enrichment_excerpts_staff_select on catalog.enrichment_excerpts;
create policy enrichment_excerpts_staff_select on catalog.enrichment_excerpts
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists enrichment_jobs_staff_select on catalog.enrichment_jobs;
create policy enrichment_jobs_staff_select on catalog.enrichment_jobs
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists enrichment_job_excerpts_staff_select on catalog.enrichment_job_excerpts;
create policy enrichment_job_excerpts_staff_select on catalog.enrichment_job_excerpts
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on catalog.source_permission_records from public;
revoke all on catalog.enrichment_excerpts from public;
revoke all on catalog.enrichment_jobs from public;
revoke all on catalog.enrichment_job_excerpts from public;

revoke insert, update, delete on
  catalog.source_permission_records,
  catalog.enrichment_excerpts,
  catalog.enrichment_jobs,
  catalog.enrichment_job_excerpts
from helm_authenticated, helm_anon;

grant select on
  catalog.source_permission_records,
  catalog.enrichment_excerpts,
  catalog.enrichment_jobs,
  catalog.enrichment_job_excerpts
to helm_authenticated;
