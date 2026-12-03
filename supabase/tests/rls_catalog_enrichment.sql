-- HELM Prompt 4 — enrichment jobs / source permissions RLS
-- Assumes: current_user = helm_authenticated, inside a transaction.
-- Seeds rows as elevated role, then proves staff visibility, customer isolation,
-- and direct-write denial without swallowing the failure assertions.
\set ON_ERROR_STOP on

do $$
declare
  n int;
  seed_source uuid := gen_random_uuid();
  seed_permission uuid := gen_random_uuid();
  seed_excerpt uuid := gen_random_uuid();
  seed_job uuid := gen_random_uuid();
  seed_citation_evidence uuid := gen_random_uuid();
  staff_id uuid := '66666666-6666-6666-6666-666666666666';
  customer_id uuid := '55555555-5555-5555-5555-555555555555';
  target_place_id uuid;
  intake_row_id uuid;
  rev_id uuid;
  job_seeded boolean := false;
  citation_seeded boolean := false;
begin
  -- Elevated seed (Nest service-role path simulation)
  reset role;
  perform set_config('catalog.content_write_helper', '1', true);

  select id into target_place_id
  from catalog.places
  order by created_at desc nulls last
  limit 1;

  if target_place_id is null then
    raise exception 'RLS enrichment harness requires at least one catalog.places row';
  end if;

  insert into catalog.sources (id, source_type, name)
  values (seed_source, 'manual_research', 'RLS enrichment fixture source');

  insert into catalog.source_permission_records (
    id, source_id, approval_reference, reviewer_id, retention_until,
    allow_retain, allow_model_processing, allow_traveler_display
  ) values (
    seed_permission,
    seed_source,
    'rls-enrich-seed-approval',
    staff_id,
    now() + interval '30 days',
    true,
    true,
    true
  );

  insert into catalog.enrichment_excerpts (
    id, source_id, permission_id, local_evidence_id, excerpt_text,
    excerpt_sha256, field_hints, retention_until, created_by,
    entity_type, entity_id
  ) values (
    seed_excerpt,
    seed_source,
    seed_permission,
    'ev-rls',
    'RLS seeded excerpt for staff visibility checks.',
    encode(digest('RLS seeded excerpt for staff visibility checks.', 'sha256'), 'hex'),
    array['place.address_text']::text[],
    now() + interval '30 days',
    staff_id,
    'place',
    target_place_id
  );

  select id into intake_row_id
  from catalog.import_intake_rows
  order by created_at desc nulls last
  limit 1;

  if intake_row_id is not null then
    insert into catalog.enrichment_jobs (
      id, intake_row_id, entity_type, entity_id, base_content_revision,
      fingerprint, contract_version, evidence_version, permission_version,
      status, attempt_count, max_attempts, excerpt_ids, created_by
    ) values (
      seed_job,
      intake_row_id,
      'place',
      target_place_id,
      1,
      encode(digest(seed_job::text, 'sha256'), 'hex'),
      'helm.enrichment.result.v1',
      encode(digest(seed_excerpt::text, 'sha256'), 'hex'),
      encode(digest(seed_permission::text, 'sha256'), 'hex'),
      'queued',
      0,
      3,
      array[seed_excerpt]::uuid[],
      staff_id
    );
    insert into catalog.enrichment_job_excerpts (
      job_id, excerpt_id, local_evidence_id, permission_id, permission_version
    ) values (
      seed_job, seed_excerpt, 'ev-rls', seed_permission, 1
    );
    job_seeded := true;

    select id into rev_id
    from catalog.entity_revisions
    where place_id = target_place_id
    order by created_at desc nulls last
    limit 1;
    if rev_id is not null then
      insert into catalog.field_evidence (
        id, place_id, revision_id, field_key, source_id,
        classification, extraction_method, verified_by
      ) values (
        seed_citation_evidence,
        target_place_id,
        rev_id,
        'place.address_text',
        seed_source,
        'reported_fact',
        'ai_enrichment_mock',
        staff_id
      );
      insert into catalog.enrichment_field_citations (
        field_evidence_id, job_id, excerpt_id, local_evidence_id,
        permission_id, permission_version
      ) values (
        seed_citation_evidence, seed_job, seed_excerpt, 'ev-rls',
        seed_permission, 1
      );
      citation_seeded := true;
    end if;
  end if;

  perform set_config('catalog.content_write_helper', '', true);

  -- ========== Customer isolation ==========
  set local role helm_authenticated;
  perform set_config('request.jwt.claim.sub', customer_id::text, true);

  select count(*) into n from catalog.source_permission_records where id = seed_permission;
  if n <> 0 then
    raise exception 'customer saw source_permission_records (%)', n;
  end if;

  select count(*) into n from catalog.enrichment_excerpts where id = seed_excerpt;
  if n <> 0 then
    raise exception 'customer saw enrichment_excerpts (%)', n;
  end if;

  if job_seeded then
    select count(*) into n from catalog.enrichment_jobs where id = seed_job;
    if n <> 0 then
      raise exception 'customer saw enrichment_jobs (%)', n;
    end if;
    select count(*) into n from catalog.enrichment_job_excerpts where job_id = seed_job;
    if n <> 0 then
      raise exception 'customer saw enrichment_job_excerpts (%)', n;
    end if;
  end if;

  if citation_seeded then
    select count(*) into n
    from catalog.enrichment_field_citations
    where field_evidence_id = seed_citation_evidence;
    if n <> 0 then
      raise exception 'customer saw enrichment_field_citations (%)', n;
    end if;
  end if;

  begin
    insert into catalog.source_permission_records (
      approval_reference, reviewer_id, retention_until,
      allow_retain, allow_model_processing
    ) values (
      'should-fail-customer',
      customer_id,
      now() + interval '30 days',
      true,
      true
    );
    raise exception 'customer inserted source_permission_records';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm like '%permission denied%'
         or sqlerrm like '%row-level security%'
         or sqlerrm like '%policy%' then null;
      else raise;
      end if;
  end;

  begin
    insert into catalog.enrichment_excerpts (
      source_id, permission_id, local_evidence_id, excerpt_text,
      excerpt_sha256, retention_until, created_by
    ) values (
      seed_source,
      seed_permission,
      'ev-bad',
      'customer write',
      encode(digest('customer write', 'sha256'), 'hex'),
      now() + interval '30 days',
      customer_id
    );
    raise exception 'customer inserted enrichment_excerpts';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm like '%permission denied%'
         or sqlerrm like '%row-level security%'
         or sqlerrm like '%policy%' then null;
      else raise;
      end if;
  end;

  -- ========== Staff visibility ==========
  perform set_config('request.jwt.claim.sub', staff_id::text, true);

  select count(*) into n from catalog.source_permission_records where id = seed_permission;
  if n <> 1 then
    raise exception 'operator should see seeded source_permission_records, got %', n;
  end if;

  select count(*) into n from catalog.enrichment_excerpts where id = seed_excerpt;
  if n <> 1 then
    raise exception 'operator should see seeded enrichment_excerpts, got %', n;
  end if;

  if job_seeded then
    select count(*) into n from catalog.enrichment_jobs where id = seed_job;
    if n <> 1 then
      raise exception 'operator should see seeded enrichment_jobs, got %', n;
    end if;
    select count(*) into n from catalog.enrichment_job_excerpts where job_id = seed_job;
    if n <> 1 then
      raise exception 'operator should see seeded enrichment_job_excerpts, got %', n;
    end if;
  end if;

  if citation_seeded then
    select count(*) into n
    from catalog.enrichment_field_citations
    where field_evidence_id = seed_citation_evidence;
    if n <> 1 then
      raise exception 'operator should see seeded enrichment_field_citations, got %', n;
    end if;
  end if;

  -- JWT staff must not mutate (Nest service role owns writes)
  begin
    insert into catalog.source_permission_records (
      approval_reference, reviewer_id, retention_until
    ) values (
      'operator-should-fail',
      staff_id,
      now() + interval '30 days'
    );
    raise exception 'operator inserted source_permission_records via JWT role';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm like '%permission denied%'
         or sqlerrm like '%row-level security%'
         or sqlerrm like '%policy%' then null;
      else raise;
      end if;
  end;

  begin
    update catalog.enrichment_excerpts
      set excerpt_text = 'mutated'
      where id = seed_excerpt;
    raise exception 'operator updated enrichment_excerpts via JWT role';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm like '%permission denied%'
         or sqlerrm like '%row-level security%'
         or sqlerrm like '%policy%' then null;
      else raise;
      end if;
  end;

  raise notice 'RLS_CATALOG_ENRICHMENT_OK';
end $$;
