-- Chiang Mai traveler areas for the thin planner unlock.
-- Centroids are planning pins for area drive times, not venue doors.
-- Documented 10 Dec 2026 (Wikipedia Old City coords; Nimman/Riverside public maps).

-- Session-scoped so catalog.destinations writes keep the helper under psql -f.
select set_config('catalog.content_write_helper', '1', false);

insert into pricing.currencies (code, name_en, name_ar, minor_units)
values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
on conflict (code) do nothing;

insert into geo.countries (code, name_en, name_ar, default_currency)
values ('TH', 'Thailand', 'تايلاند', 'THB')
on conflict (code) do nothing;

insert into geo.cities (country_code, slug, name_en, name_ar, timezone, latitude, longitude)
values (
  'TH',
  'chiang-mai',
  'Chiang Mai',
  'شيانغ ماي',
  'Asia/Bangkok',
  18.795280,
  98.998610
)
on conflict (country_code, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  timezone = excluded.timezone,
  latitude = excluded.latitude,
  longitude = excluded.longitude;

insert into catalog.destinations (
  slug, name_en, name_ar, summary_en, summary_ar, country_code,
  city_id, timezone, latitude, longitude,
  lifecycle_status, tags, is_featured
)
select
  'chiang-mai',
  'Chiang Mai',
  'شيانغ ماي',
  'Old City temples with Nimman cafes and Ping River evenings.',
  'معابد المدينة القديمة مع مقاهي نيمان وأمسيات نهر بينغ.',
  'TH',
  c.id,
  'Asia/Bangkok',
  18.795280,
  98.998610,
  'draft',
  array['culture', 'food', 'city'],
  false
from geo.cities c
where c.country_code = 'TH' and c.slug = 'chiang-mai'
on conflict (slug) do update set
  city_id = excluded.city_id,
  timezone = excluded.timezone,
  latitude = excluded.latitude,
  longitude = excluded.longitude,
  summary_en = excluded.summary_en,
  summary_ar = excluded.summary_ar,
  tags = excluded.tags;

-- Promote Chiang Mai through explicit lifecycle when still draft.
do $$
declare
  s catalog.lifecycle_status;
  target uuid;
begin
  select id, lifecycle_status into target, s
  from catalog.destinations
  where slug = 'chiang-mai'
  limit 1;
  if target is null then
    raise exception 'chiang-mai destination missing after upsert';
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
    -- Old City moat square (Wikipedia Chiang Mai coordinates)
    ('old_city', 'Old City', 'المدينة القديمة', 18.795280::numeric(9, 6), 98.998610::numeric(9, 6)),
    -- Nimmanhaemin cafe district
    ('nimman', 'Nimman', 'نيمان', 18.797700::numeric(9, 6), 98.967600::numeric(9, 6)),
    -- Ping River / Wat Ket riverside corridor (planning centroid)
    ('riverside', 'Riverside', 'الضفة النهرية', 18.788000::numeric(9, 6), 99.004500::numeric(9, 6))
) as v(slug, name_en, name_ar, latitude, longitude) on true
where c.country_code = 'TH'
  and c.slug = 'chiang-mai'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;
