-- Helm حلم — Step 6.3 database integrity harness
-- Run as a privileged role (e.g. postgres) with ON_ERROR_STOP.
-- Covers parent-cycle rejection, geo FK/match, and audit index presence.
-- Concurrency (two sessions) is covered by Node tests with independent connections.
\set ON_ERROR_STOP on

do $$
declare
  root_id uuid := gen_random_uuid();
  mid_id uuid := gen_random_uuid();
  leaf_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  n int;
begin
  -- Privileged harness writes go through the Nest content-write gate.
  perform set_config('catalog.content_write_helper', '1', true);

  -- Valid nested hierarchy: root → mid → leaf
  insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
  values
    (root_id, 's63-root-' || substr(root_id::text, 1, 8), 'S63 Root', 'جذر', 'TR', 'draft'),
    (mid_id, 's63-mid-' || substr(mid_id::text, 1, 8), 'S63 Mid', 'وسط', 'TR', 'draft'),
    (leaf_id, 's63-leaf-' || substr(leaf_id::text, 1, 8), 'S63 Leaf', 'ورقة', 'TR', 'draft'),
    (other_id, 's63-other-' || substr(other_id::text, 1, 8), 'S63 Other', 'آخر', 'TR', 'draft');

  update catalog.destinations set parent_id = root_id where id = mid_id;
  update catalog.destinations set parent_id = mid_id where id = leaf_id;

  select count(*) into n from catalog.destinations
  where id in (root_id, mid_id, leaf_id) and (
    (id = mid_id and parent_id = root_id) or
    (id = leaf_id and parent_id = mid_id) or
    (id = root_id and parent_id is null)
  );
  if n <> 3 then
    raise exception 'valid nested hierarchy was not preserved (%)', n;
  end if;

  -- Self-parent rejected
  begin
    update catalog.destinations set parent_id = root_id where id = root_id;
    raise exception 'self-parent should have been rejected';
  exception
    when check_violation then null;
    when others then
      if sqlerrm like '%cannot reference itself%' or sqlerrm like '%parent_not_self%' then
        null;
      else
        raise;
      end if;
  end;

  -- Direct cycle rejected (root → mid already; mid → root)
  begin
    update catalog.destinations set parent_id = mid_id where id = root_id;
    raise exception 'direct cycle should have been rejected';
  exception
    when check_violation then null;
    when others then
      if sqlerrm like '%hierarchy cycle%' then null; else raise; end if;
  end;

  -- Indirect cycle rejected (leaf under mid under root; root → leaf)
  begin
    update catalog.destinations set parent_id = leaf_id where id = root_id;
    raise exception 'indirect cycle should have been rejected';
  exception
    when check_violation then null;
    when others then
      if sqlerrm like '%hierarchy cycle%' then null; else raise; end if;
  end;

  -- After rejected updates, hierarchy unchanged
  if (select parent_id from catalog.destinations where id = root_id) is not null then
    raise exception 'root parent_id changed after rejected cycle updates';
  end if;
  if (select parent_id from catalog.destinations where id = mid_id) is distinct from root_id then
    raise exception 'mid parent_id changed after rejected cycle updates';
  end if;
  if (select parent_id from catalog.destinations where id = leaf_id) is distinct from mid_id then
    raise exception 'leaf parent_id changed after rejected cycle updates';
  end if;

  -- Valid reparent to unrelated node
  update catalog.destinations set parent_id = other_id where id = leaf_id;
  if (select parent_id from catalog.destinations where id = leaf_id) is distinct from other_id then
    raise exception 'valid reparent to unrelated node failed';
  end if;
  update catalog.destinations set parent_id = mid_id where id = leaf_id;

  -- Unknown country_code rejected by FK
  begin
    update catalog.destinations set country_code = 'ZZ' where id = other_id;
    raise exception 'orphan country_code should have been rejected';
  exception
    when foreign_key_violation then null;
  end;

  -- City/country mismatch rejected
  begin
    update catalog.destinations
    set city_id = 'c2222222-2222-2222-2222-222222222222' -- GE Tbilisi
    where id = other_id; -- country_code TR
    raise exception 'city/country mismatch should have been rejected';
  exception
    when check_violation then null;
    when others then
      if sqlerrm like '%does not match country_code%' then null; else raise; end if;
  end;

  -- Matching city accepted
  update catalog.destinations
  set city_id = 'c1111111-1111-1111-1111-111111111111' -- TR Istanbul
  where id = other_id;

  -- Audit index exists
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'ops'
      and tablename = 'audit_events'
      and indexname = 'idx_audit_events_entity_created'
  ) then
    raise exception 'idx_audit_events_entity_created missing';
  end if;

  -- Cleanup test rows (destination FKs none for these drafts)
  delete from catalog.destinations where id in (root_id, mid_id, leaf_id, other_id);
end
$$;

-- Prompt 2 pricing integrity: overlap exclusion, occupancy, snapshot immutability
do $$
declare
  dest uuid := gen_random_uuid();
  hotel uuid := gen_random_uuid();
  unit uuid := gen_random_uuid();
  exp uuid := gen_random_uuid();
  offer uuid := gen_random_uuid();
  snap uuid;
  settings_id uuid;
begin
  perform set_config('catalog.content_write_helper', '1', true);

  insert into geo.countries (code, name_en, name_ar, default_currency)
  values ('TH', 'Thailand', 'تايلاند', 'THB')
  on conflict (code) do nothing;
  insert into pricing.currencies (code, name_en, minor_units)
  values ('THB', 'Thai Baht', 2)
  on conflict (code) do nothing;

  insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
  values (dest, 's63-phuket-' || substr(dest::text, 1, 8), 'Phuket', 'بوكيت', 'TH', 'draft');

  insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
  values (hotel, dest, 'accommodation', 's63-hotel-' || substr(hotel::text, 1, 8), 'Hotel', 'فندق', 'draft');

  insert into catalog.accommodation_units (
    id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
  ) values (unit, hotel, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 3, 2, 1);

  begin
    perform pricing.validate_unit_occupancy(unit, 3, 0);
    raise exception 'occupancy over max_adults should fail';
  exception
    when check_violation then null;
  end;

  insert into catalog.experiences (id, venue_place_id, slug, name_en, name_ar, lifecycle_status)
  values (exp, hotel, 'spa', 'Spa', 'سبا', 'draft');

  insert into pricing.offers (id, subject_kind, experience_id, code, name_en)
  values (offer, 'experience', exp, 'std', 'Standard');

  insert into pricing.offer_rate_versions (
    offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
    amount_kind, amount, currency, effective_from, verification_status
  ) values (
    offer, 1, 'base', 'adult', 'any', 'per_person',
    'supplier_provided', 100, 'THB', '2026-01-01', 'manual_verified'
  );

  begin
    insert into pricing.offer_rate_versions (
      offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
      amount_kind, amount, currency, effective_from, verification_status
    ) values (
      offer, 2, 'base', 'adult', 'any', 'per_person',
      'supplier_provided', 110, 'THB', '2026-01-15', 'manual_verified'
    );
    raise exception 'overlapping offer rates should be rejected';
  exception
    when exclusion_violation then null;
    when others then
      if sqlerrm like '%overlap%' or sqlerrm like '%exclude%' or sqlerrm like '%conflict%'
         or sqlerrm like '%offer_rate_versions_no_overlap%' then
        null;
      else
        raise;
      end if;
  end;

  -- Adjacent windows are valid
  update pricing.offer_rate_versions
    set effective_until = '2026-02-01'
  where offer_id = offer and version_no = 1;
  insert into pricing.offer_rate_versions (
    offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
    amount_kind, amount, currency, effective_from, verification_status
  ) values (
    offer, 2, 'base', 'adult', 'any', 'per_person',
    'supplier_provided', 110, 'THB', '2026-02-01', 'manual_verified'
  );

  select id into settings_id from pricing.commercial_settings where version_no = 1;
  if settings_id is null then
    raise exception 'commercial_settings v1 missing';
  end if;

  insert into pricing.estimate_snapshots (
    calculation_version, commercial_settings_id, display_currency,
    normalized_inputs, selected_inventory, rate_versions, line_items, totals,
    completeness, availability, is_complete, hard_budget_eligible
  ) values (
    'estimate-calc-v1', settings_id, 'EGP',
    '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb,
    '{"isComplete":false,"hardBudgetEligible":false,"missing":[],"limitations":[]}'::jsonb,
    '{}'::jsonb, false, false
  )
  returning id into snap;

  begin
    update pricing.estimate_snapshots set display_currency = 'USD' where id = snap;
    raise exception 'estimate snapshot update should be immutable';
  exception
    when others then
      if sqlerrm like '%immutable%' then null; else raise; end if;
  end;

  begin
    delete from pricing.estimate_snapshots where id = snap;
    raise exception 'estimate snapshot delete should be immutable';
  exception
    when others then
      if sqlerrm like '%immutable%' then null; else raise; end if;
  end;

  -- Leave immutable snapshot + draft catalog rows; harness is transactional in CI via migrate+run.
end
$$;
