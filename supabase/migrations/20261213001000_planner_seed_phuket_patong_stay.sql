-- The first planner stay seed skipped Phuket when geo.areas.patong was missing.
-- Staging already recorded that file, so this follow-up creates Patong on the
-- Phuket destination's city and inserts the same planning stay.
-- Rates are HELM seed amounts, not live hotel quotes.
-- A database without a Phuket destination (fresh CI) records a notice and continues.

do $$
declare
  v_dest_id uuid;
  v_city_id uuid;
  v_area_id uuid;
  v_place_id uuid;
  v_unit_id uuid;
  v_supplier_id uuid;
  v_offer_id uuid;
begin
  perform set_config('catalog.content_write_helper', '1', true);

  select d.id, d.city_id
    into v_dest_id, v_city_id
  from catalog.destinations d
  where d.slug = 'phuket'
  limit 1;

  if v_dest_id is null or v_city_id is null then
    raise notice 'planner phuket stay seed skipped; destination or city missing';
    return;
  end if;

  select a.id
    into v_area_id
  from geo.areas a
  where a.city_id = v_city_id
    and a.slug = 'patong'
  limit 1;

  if v_area_id is null then
    insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
    values (
      v_city_id,
      'patong',
      'Patong',
      'باتونغ',
      7.899417::numeric(9, 6),
      98.308718::numeric(9, 6)
    )
    returning id into v_area_id;
  end if;

  select id into v_place_id
  from catalog.places
  where external_key = 'manual:phuket:patong-planner-stay'
  limit 1;

  if v_place_id is null then
    insert into catalog.places (
      destination_id, city_id, area_id, category, slug, name_en, name_ar,
      short_description_en, short_description_ar,
      external_key, latitude, longitude, lifecycle_status, is_featured
    ) values (
      v_dest_id, v_city_id, v_area_id, 'accommodation', 'patong-planner-stay',
      'Patong Planner Stay',
      'إقامة باتونج للتخطيط',
      'HELM planning stay in Patong. Seed rates only — not a live OTA quote.',
      'إقامة تخطيط HELM في باتونج. أسعار البذرة فقط.',
      'manual:phuket:patong-planner-stay',
      7.8965, 98.2965, 'draft', true
    )
    returning id into v_place_id;
  end if;

  insert into catalog.place_accommodation_details (
    place_id, accommodation_type, amenities, check_in_time, check_out_time
  ) values (
    v_place_id,
    'hotel',
    '["accessibility:wheelchair","safety:verified","min_age:0","wifi"]'::jsonb,
    '15:00',
    '11:00'
  )
  on conflict (place_id) do update set
    accommodation_type = excluded.accommodation_type,
    amenities = excluded.amenities,
    check_in_time = excluded.check_in_time,
    check_out_time = excluded.check_out_time;

  update catalog.places
  set lifecycle_status = 'pending_verification'
  where id = v_place_id and lifecycle_status = 'draft';

  update catalog.places
  set lifecycle_status = 'verified'
  where id = v_place_id and lifecycle_status = 'pending_verification';

  update catalog.places
  set lifecycle_status = 'approved'
  where id = v_place_id and lifecycle_status = 'verified';

  update catalog.places
  set lifecycle_status = 'published',
      published_at = coalesce(published_at, now())
  where id = v_place_id and lifecycle_status = 'approved';

  select id into v_unit_id
  from catalog.accommodation_units
  where place_id = v_place_id and slug = 'deluxe'
  limit 1;

  if v_unit_id is null then
    insert into catalog.accommodation_units (
      place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
    ) values (
      v_place_id, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 3, 2, 1
    )
    returning id into v_unit_id;
  end if;

  insert into pricing.suppliers (code, name_en)
  values ('phuket-planner-stay', 'Phuket Planner Stay Seed')
  on conflict (code) do nothing;

  select id into v_supplier_id from pricing.suppliers where code = 'phuket-planner-stay' limit 1;

  select id into v_offer_id
  from pricing.offers
  where accommodation_unit_id = v_unit_id and code = 'patong-planner-stay-bar'
  limit 1;

  if v_offer_id is null then
    insert into pricing.offers (
      subject_kind, accommodation_unit_id, supplier_id, code, name_en,
      availability_status, is_active
    ) values (
      'accommodation_unit', v_unit_id, v_supplier_id, 'patong-planner-stay-bar',
      'Patong Planner Stay', 'available', true
    )
    returning id into v_offer_id;
  else
    update pricing.offers
    set is_active = true, availability_status = 'available'
    where id = v_offer_id;
  end if;

  if not exists (
    select 1 from pricing.offer_rate_versions rates where rates.offer_id = v_offer_id
  ) then
    insert into pricing.offer_rate_versions (
      offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
      amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
    ) values
      (v_offer_id, 1, 'base', 'unit', '2a', 'per_night',
       'supplier_provided', 2800, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
      (v_offer_id, 1, 'base', 'unit', '2a1c', 'per_night',
       'supplier_provided', 2800, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
      (v_offer_id, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
       'supplier_provided', 400, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified');
  end if;
end $$;
