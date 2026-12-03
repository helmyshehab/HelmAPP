-- Prompt 4: durable field → job-excerpt → permission-version citations.
-- Publication rights checks must follow these links, not every job excerpt.

create table if not exists catalog.enrichment_field_citations (
  field_evidence_id uuid primary key
    references catalog.field_evidence(id) on delete cascade,
  job_id uuid not null
    references catalog.enrichment_jobs(id) on delete cascade,
  excerpt_id uuid not null
    references catalog.enrichment_excerpts(id) on delete restrict,
  local_evidence_id text not null
    constraint enrichment_field_citations_local_id_len
      check (char_length(local_evidence_id) between 2 and 32),
  permission_id uuid not null
    references catalog.source_permission_records(id) on delete restrict,
  -- Exact permission_version captured on enrichment_job_excerpts at job start
  permission_version integer not null
    constraint enrichment_field_citations_permission_version_positive
      check (permission_version >= 1),
  created_at timestamptz not null default now(),
  constraint enrichment_field_citations_job_excerpt_fk
    foreign key (job_id, excerpt_id)
    references catalog.enrichment_job_excerpts (job_id, excerpt_id)
    on delete cascade
);

create index if not exists idx_enrichment_field_citations_job
  on catalog.enrichment_field_citations (job_id);

create index if not exists idx_enrichment_field_citations_permission
  on catalog.enrichment_field_citations (permission_id);

create index if not exists idx_enrichment_field_citations_excerpt
  on catalog.enrichment_field_citations (excerpt_id);

comment on table catalog.enrichment_field_citations is
  'Links each enrichment field_evidence row to the exact job excerpt and permission_version that supported the field. Review-context-only excerpts never appear here.';

alter table catalog.enrichment_field_citations enable row level security;
alter table catalog.enrichment_field_citations force row level security;

drop policy if exists enrichment_field_citations_staff_select
  on catalog.enrichment_field_citations;
create policy enrichment_field_citations_staff_select
  on catalog.enrichment_field_citations
  for select
  using (
    identity.has_any_role(
      array['operator','administrator','super-administrator']::identity.app_role[]
    )
  );

revoke all on catalog.enrichment_field_citations from public;
revoke insert, update, delete on catalog.enrichment_field_citations
  from helm_authenticated, helm_anon;
grant select on catalog.enrichment_field_citations to helm_authenticated;
