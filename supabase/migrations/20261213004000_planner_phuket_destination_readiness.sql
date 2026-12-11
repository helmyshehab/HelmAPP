-- Phuket planner destination readiness (expansion invariant).
-- Bangkok and Chiang Mai already create city + destination + areas in migrations.
-- Staging Phuket was published without city_id / Patong, so Build could not price a stay.
-- This migration makes "published Phuket" imply:
--   geo.cities.phuket, geo.areas.patong, destination.city_id, and a priced planner stay.
-- Rates are HELM seed amounts, not live hotel quotes.
-- Ends with a hard check so migration-apply CI fails if readiness is incomplete.

select set_config('catalog.content_write_helper', '1', false);

insert into pricing.currencies (code, name_en, name_ar, minor_units)
values
  ('THB', 'Thai Baht', 'بات تايلاندي', 2),
  ('EGP', 'Egyptian Pound', 'جنيه', 2)
on conflict (code) do nothing;

insert into geo.countries (code, name_en, name_ar, default_currency)
values ('TH', 'Thailand', 'تايلاند', 'THB')
on conflict (code) do nothing;

insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
values ('THB', 'EGP', 1.5, '2026-01-01', 'planner-stay-seed')
on conflict do nothing;

insert into geo.cities (country_code, slug, name_en, name_ar, timezone, latitude, longitude)
values (
  'TH',
  'phuket',
  'Phuket',
  'بوكيت',
  'Asia/Bangkok',
  7.890590::numeric(9, 6),
  98.398100::numeric(9, 6)
)
on conflict (country_code, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  timezone = excluded.timezone,
  latitude = excluded.latitude,
  longitude = excluded.longitude;

insert into catalog.destinations as d (
  slug, name_en, name_ar, summary_en, summary_ar, country_code,
  city_id, timezone, latitude, longitude,
  lifecycle_status, tags, is_featured
)
select
  'phuket',
  'Phuket',
  'بوكيت',
  'Andaman island hub spanning Patong, Kata/Karon, Phuket Old Town, and the quieter north-west beaches — not one walkable resort.',
  'مركز جزر أندامان عبر باتونغ وكاتا/كارون والبلدة القديمة والشواطئ الشمالية الغربية — ليست منتجعاً واحداً قابلاً للمشي.',
  'TH',
  c.id,
  'Asia/Bangkok',
  7.890590,
  98.398100,
  'draft',
  array['beach', 'islands', 'dining', 'nightlife', 'diving', 'old_town'],
  true
from geo.cities c
where c.country_code = 'TH' and c.slug = 'phuket'
on conflict (slug) do update set
  city_id = coalesce(d.city_id, excluded.city_id),
  timezone = coalesce(d.timezone, excluded.timezone),
  latitude = coalesce(d.latitude, excluded.latitude),
  longitude = coalesce(d.longitude, excluded.longitude),
  summary_en = coalesce(nullif(d.summary_en, ''), excluded.summary_en),
  summary_ar = coalesce(nullif(d.summary_ar, ''), excluded.summary_ar),
  tags = case
    when cardinality(d.tags) > 0 then d.tags
    else excluded.tags
  end,
  is_featured = d.is_featured or excluded.is_featured;

do $$
declare
  s catalog.lifecycle_status;
  target uuid;
begin
  select id, lifecycle_status into target, s
  from catalog.destinations
  where slug = 'phuket'
  limit 1;
  if target is null then
    raise exception 'phuket destination missing after upsert';
  end if;
  if s = 'published' then
    return;
  end if;
  foreach s in array array[
    'pending_verification'::catalog.lifecycle_status,
    'verified'::catalog.lifecycle_status,
    'approved'::catalog.lifecycle_status,
    'published'::catalog.lifecycle_status
  ]
  loop
    update catalog.destinations
    set lifecycle_status = s,
        published_at = case when s = 'published' then coalesce(published_at, now()) else published_at end
    where id = target
      and lifecycle_status is distinct from s
      and lifecycle_status not in ('archived', 'rejected');
  end loop;
end $$;

insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
select c.id, v.slug, v.name_en, v.name_ar, v.latitude, v.longitude
from geo.cities c
join (
  values
    ('patong', 'Patong', 'باتونغ', 7.899417::numeric(9, 6), 98.308718::numeric(9, 6))
) as v(slug, name_en, name_ar, latitude, longitude) on true
where c.country_code = 'TH'
  and c.slug = 'phuket'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;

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

  if v_dest_id is null then
    raise exception 'phuket planner readiness missing destination';
  end if;

  if v_city_id is null then
    select id into v_city_id
    from geo.cities
    where country_code = 'TH' and slug = 'phuket'
    limit 1;
    update catalog.destinations
    set city_id = v_city_id,
        timezone = coalesce(timezone, 'Asia/Bangkok')
    where id = v_dest_id
      and city_id is null;
  end if;

  select a.id into v_area_id
  from geo.areas a
  where a.city_id = v_city_id and a.slug = 'patong'
  limit 1;

  if v_area_id is null then
    raise exception 'phuket planner readiness missing patong area';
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
  else
    update catalog.places
    set city_id = v_city_id,
        area_id = v_area_id,
        destination_id = v_dest_id
    where id = v_place_id
      and (
        city_id is distinct from v_city_id
        or area_id is distinct from v_area_id
        or destination_id is distinct from v_dest_id
      );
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

-- Fail closed: both Thailand combo cities must be plannable after this file.
do $$
declare
  v_bkk int;
  v_hkt int;
  v_phuket_city uuid;
begin
  select count(*)::int into v_bkk
  from catalog.places p
  join catalog.destinations d on d.id = p.destination_id
  join catalog.accommodation_units u on u.place_id = p.id and u.is_active
  join pricing.offers o
    on o.accommodation_unit_id = u.id
   and o.is_active
   and o.availability_status is distinct from 'unavailable'
  where d.slug = 'bangkok'
    and d.lifecycle_status = 'published'
    and p.lifecycle_status = 'published'
    and p.external_key = 'manual:bangkok:sukhumvit-planner-stay'
    and p.area_id is not null;

  select count(*)::int into v_hkt
  from catalog.places p
  join catalog.destinations d on d.id = p.destination_id
  join catalog.accommodation_units u on u.place_id = p.id and u.is_active
  join pricing.offers o
    on o.accommodation_unit_id = u.id
   and o.is_active
   and o.availability_status is distinct from 'unavailable'
  where d.slug = 'phuket'
    and d.lifecycle_status = 'published'
    and d.city_id is not null
    and p.lifecycle_status = 'published'
    and p.external_key = 'manual:phuket:patong-planner-stay'
    and p.area_id is not null;

  select c.id into v_phuket_city
  from geo.cities c
  where c.country_code = 'TH' and c.slug = 'phuket'
  limit 1;

  if v_phuket_city is null then
    raise exception 'phuket planner readiness missing geo.cities.phuket';
  end if;

  if not exists (
    select 1 from geo.areas a
    where a.city_id = v_phuket_city and a.slug = 'patong'
  ) then
    raise exception 'phuket planner readiness missing geo.areas.patong';
  end if;

  if v_bkk < 1 then
    raise exception 'thailand planner readiness missing Bangkok Sukhumvit stay';
  end if;

  if v_hkt < 1 then
    raise exception 'thailand planner readiness missing Phuket Patong stay';
  end if;
end $$;
