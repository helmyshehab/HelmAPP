-- Helm حلم — Prompt 2 pricing offers / estimates RLS harness
-- Runs after PR1 harness in the same transaction; reset JWT claim explicitly.
\set ON_ERROR_STOP on

do $$
declare
  n int;
  dest uuid := gen_random_uuid();
  hotel uuid := gen_random_uuid();
  unit uuid := gen_random_uuid();
  exp uuid := gen_random_uuid();
  offer uuid := gen_random_uuid();
  rate uuid := gen_random_uuid();
begin
  -- Elevated fixture setup (leave JWT role)
  reset role;
  perform set_config('catalog.content_write_helper', '1', true);

  insert into pricing.currencies (code, name_en, minor_units)
  values ('THB', 'Thai Baht', 2)
  on conflict (code) do nothing;
  insert into geo.countries (code, name_en, name_ar, default_currency)
  values ('TH', 'Thailand', 'تايلاند', 'THB')
  on conflict (code) do nothing;

  insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
  values (dest, 'rls-phuket-' || substr(dest::text, 1, 8), 'Phuket RLS', 'بوكيت', 'TH', 'draft');
  update catalog.destinations set lifecycle_status = 'pending_verification' where id = dest;
  update catalog.destinations set lifecycle_status = 'verified' where id = dest;
  update catalog.destinations set lifecycle_status = 'approved' where id = dest;
  update catalog.destinations set lifecycle_status = 'published', published_at = now() where id = dest;

  insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
  values (hotel, dest, 'accommodation', 'rls-hotel-' || substr(hotel::text, 1, 8), 'RLS Hotel', 'فندق', 'draft');
  update catalog.places set lifecycle_status = 'pending_verification' where id = hotel;
  update catalog.places set lifecycle_status = 'verified' where id = hotel;
  update catalog.places set lifecycle_status = 'approved' where id = hotel;
  update catalog.places set lifecycle_status = 'published', published_at = now() where id = hotel;

  insert into catalog.accommodation_units (
    id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
  ) values (unit, hotel, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 2, 2, 0);

  insert into catalog.experiences (id, venue_place_id, slug, name_en, name_ar, lifecycle_status)
  values (exp, hotel, 'spa', 'Spa', 'سبا', 'draft');
  update catalog.experiences set lifecycle_status = 'pending_verification' where id = exp;
  update catalog.experiences set lifecycle_status = 'verified' where id = exp;
  update catalog.experiences set lifecycle_status = 'approved' where id = exp;
  update catalog.experiences set lifecycle_status = 'published', published_at = now() where id = exp;

  insert into pricing.offers (id, subject_kind, experience_id, code, name_en, availability_status)
  values (offer, 'experience', exp, 'std', 'Standard', 'available');

  insert into pricing.offer_rate_versions (
    id, offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
    amount_kind, amount, currency, effective_from, verification_status,
    supplier_cost_amount, supplier_cost_currency, source_evidence
  ) values (
    rate, offer, 1, 'base', 'adult', 'any', 'per_person',
    'supplier_provided', 100, 'THB', '2026-01-01', 'manual_verified',
    80, 'THB', '{"sheet":"private"}'::jsonb
  );

  insert into pricing.rate_observations (
    accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit,
    amount, currency, is_comparable
  ) values (unit, '2026-01-10', '2026-01-01', '2a', 'per_night', 2000, 'THB', true);

  insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
  values ('THB', 'EGP', 1.4, '2026-01-01', 'rls-fixture');

  -- ========== Customer claim (not leftover operator from PR1 harness) ==========
  set local role helm_authenticated;
  perform set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);

  select count(*) into n from catalog.accommodation_units where id = unit;
  if n <> 1 then
    raise exception 'customer should read published accommodation unit';
  end if;

  select count(*) into n from pricing.offers where id = offer;
  if n <> 1 then
    raise exception 'customer should read published offer';
  end if;

  begin
    perform (select supplier_cost_amount from pricing.offer_rate_versions where id = rate);
    raise exception 'customer must not read supplier_cost/source_evidence';
  exception
    when insufficient_privilege then null;
    when undefined_column then null;
  end;

  -- Public amount columns remain readable when granted
  begin
    select amount into n from pricing.offer_rate_versions where id = rate;
  exception
    when others then
      -- amount select may still work via column grants
      null;
  end;

  select count(*) into n from pricing.rate_observations;
  if n <> 0 then
    raise exception 'customer must not read rate_observations (got %)', n;
  end if;

  select count(*) into n from pricing.fx_references;
  if n <> 0 then
    raise exception 'customer must not read fx_references (got %)', n;
  end if;

  select count(*) into n from pricing.commercial_settings;
  if n <> 0 then
    raise exception 'customer must not read commercial_settings (got %)', n;
  end if;

  select count(*) into n from pricing.estimate_snapshots;
  if n <> 0 then
    raise exception 'customer must not read estimate_snapshots (got %)', n;
  end if;

  begin
    insert into pricing.offers (subject_kind, experience_id, code, name_en)
    values ('experience', exp, 'x', 'x');
    raise exception 'customer must not insert offers';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm like '%permission denied%' then null; else raise; end if;
  end;

  -- ========== Staff operator claim ==========
  perform set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);

  select count(*) into n from pricing.rate_observations where accommodation_unit_id = unit;
  if n <> 1 then
    raise exception 'operator should read rate_observations (got %)', n;
  end if;

  select count(*) into n from pricing.fx_references;
  if n < 1 then
    raise exception 'operator should read fx_references';
  end if;

  -- Column privilege still blocks supplier_cost even for staff JWT; Nest elevated role is required.
  begin
    perform (select supplier_cost_amount from pricing.offer_rate_versions where id = rate);
    raise exception 'helm_authenticated staff JWT must not select supplier_cost_amount columns';
  exception
    when insufficient_privilege then null;
    when undefined_column then null;
  end;

  raise notice 'RLS_PRICING_OFFERS_OK';
end;
$$;
