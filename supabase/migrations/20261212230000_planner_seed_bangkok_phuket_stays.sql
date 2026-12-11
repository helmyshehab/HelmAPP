-- Planning-seed stays for the Bangkok–Phuket mock planner.
-- Same rooms as services/helm-backend/scripts/publish-bangkok-stays.ts and
-- publish-phuket-planner-stay.ts. Rates are HELM seed amounts, not live hotel quotes.
-- Idempotent: a second apply leaves an already published stay in place.

insert into pricing.currencies (code, name_en, name_ar, minor_units)
values
  ('THB', 'Thai Baht', 'بات', 2),
  ('EGP', 'Egyptian Pound', 'جنيه', 2)
on conflict (code) do nothing;

insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
values ('THB', 'EGP', 1.5, '2026-01-01', 'planner-stay-seed')
on conflict do nothing;

do $$
declare
  spec record;
  v_dest_id uuid;
  v_city_id uuid;
  v_area_id uuid;
  v_place_id uuid;
  v_unit_id uuid;
  v_supplier_id uuid;
  v_offer_id uuid;
begin
  -- psql commits each statement, so the helper has to be set inside this block.
  perform set_config('catalog.content_write_helper', '1', true);

  for spec in
    select *
    from (values
      (
        'bangkok', 'bangkok', 'sukhumvit',
        'manual:bangkok:sukhumvit-planner-stay',
        'sukhumvit-planner-stay',
        'Sukhumvit Planner Stay',
        'إقامة سوخومفيت للتخطيط',
        'HELM planning stay near Asok / Terminal 21. Seed rates only — not a live OTA quote.',
        'إقامة تخطيط HELM قرب أسوك. أسعار البذرة فقط.',
        13.73726::numeric, 100.56035::numeric,
        'bangkok-planner-stay', 'Bangkok Planner Stay Seed',
        'sukhumvit-planner-stay-bar',
        3200::numeric
      ),
      (
        'phuket', 'phuket', 'patong',
        'manual:phuket:patong-planner-stay',
        'patong-planner-stay',
        'Patong Planner Stay',
        'إقامة باتونج للتخطيط',
        'HELM planning stay in Patong. Seed rates only — not a live OTA quote.',
        'إقامة تخطيط HELM في باتونج. أسعار البذرة فقط.',
        7.8965::numeric, 98.2965::numeric,
        'phuket-planner-stay', 'Phuket Planner Stay Seed',
        'patong-planner-stay-bar',
        2800::numeric
      )
    ) as t(
      dest_slug, city_slug, area_slug,
      external_key, place_slug, name_en, name_ar,
      short_en, short_ar, latitude, longitude,
      supplier_code, supplier_name, offer_code, nightly_thb
    )
  loop
    select d.id, c.id, a.id
      into v_dest_id, v_city_id, v_area_id
    from catalog.destinations d
    join geo.cities c on c.country_code = d.country_code and c.slug = spec.city_slug
    join geo.areas a on a.city_id = c.id and a.slug = spec.area_slug
    where d.slug = spec.dest_slug
    limit 1;

    if v_dest_id is null or v_city_id is null or v_area_id is null then
      -- Fresh CI databases do not have every destination yet. Staging does.
      raise notice 'planner stay seed skipped % / % / %', spec.dest_slug, spec.city_slug, spec.area_slug;
      continue;
    end if;

    select id into v_place_id
    from catalog.places
    where external_key = spec.external_key
    limit 1;

    if v_place_id is null then
      insert into catalog.places (
        destination_id, city_id, area_id, category, slug, name_en, name_ar,
        short_description_en, short_description_ar,
        external_key, latitude, longitude, lifecycle_status, is_featured
      ) values (
        v_dest_id, v_city_id, v_area_id, 'accommodation', spec.place_slug,
        spec.name_en, spec.name_ar, spec.short_en, spec.short_ar,
        spec.external_key, spec.latitude, spec.longitude, 'draft', true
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
    values (spec.supplier_code, spec.supplier_name)
    on conflict (code) do nothing;

    select id into v_supplier_id from pricing.suppliers where code = spec.supplier_code limit 1;

    select id into v_offer_id
    from pricing.offers
    where accommodation_unit_id = v_unit_id and code = spec.offer_code
    limit 1;

    if v_offer_id is null then
      insert into pricing.offers (
        subject_kind, accommodation_unit_id, supplier_id, code, name_en,
        availability_status, is_active
      ) values (
        'accommodation_unit', v_unit_id, v_supplier_id, spec.offer_code, spec.name_en, 'available', true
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
         'supplier_provided', spec.nightly_thb, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
        (v_offer_id, 1, 'base', 'unit', '2a1c', 'per_night',
         'supplier_provided', spec.nightly_thb, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
        (v_offer_id, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
         'supplier_provided', 400, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified');
    end if;
  end loop;
end $$;
