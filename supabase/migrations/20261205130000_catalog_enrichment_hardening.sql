-- Prompt 4 hardening: stable fingerprint uniqueness, excerpt↔entity binding.

-- One job row per fingerprint forever — retries must reuse the same job
-- (failed rows no longer reset the attempt budget via a fresh insert).
drop index if exists catalog.uq_enrichment_jobs_fingerprint_active;

create unique index if not exists uq_enrichment_jobs_fingerprint
  on catalog.enrichment_jobs (fingerprint);

-- Bind staff excerpts to the canonical entity they may support.
alter table catalog.enrichment_excerpts
  add column if not exists entity_type text
    constraint enrichment_excerpts_entity_type_check
      check (entity_type is null or entity_type in ('place'));

alter table catalog.enrichment_excerpts
  add column if not exists entity_id uuid;

alter table catalog.enrichment_excerpts
  drop constraint if exists enrichment_excerpts_entity_pair;

alter table catalog.enrichment_excerpts
  add constraint enrichment_excerpts_entity_pair
  check (
    (entity_type is null and entity_id is null)
    or (entity_type is not null and entity_id is not null)
  );

create index if not exists idx_enrichment_excerpts_entity
  on catalog.enrichment_excerpts (entity_type, entity_id)
  where entity_id is not null;

comment on column catalog.enrichment_excerpts.entity_id is
  'Canonical catalog entity this excerpt may cite; enrichment jobs must match.';
