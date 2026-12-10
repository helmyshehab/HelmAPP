-- Bangkok traveler areas for the curated planner pilot.
-- Centroids are planning pins for area drive times, not venue doors.
-- Retrieved / documented 10 Dec 2026 alongside the OSRM bangkok-area-drive-minutes.v1 table.

-- Session-scoped (false): psql -f applies each statement in autocommit, so
-- transaction-local (true) would expire before catalog.destinations writes.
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
  'bangkok',
  'Bangkok',
  'بانكوك',
  'Asia/Bangkok',
  13.756300,
  100.501800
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
  'bangkok',
  'Bangkok',
  'بانكوك',
  'Sukhumvit base with Old Town temples, Silom dining, and riverside walks.',
  'قاعدة سوخومفيت مع معابد البلدة القديمة ومطاعم سيلوم ونزهات النهر.',
  'TH',
  c.id,
  'Asia/Bangkok',
  13.756300,
  100.501800,
  'draft',
  array['culture', 'food', 'city'],
  true
from geo.cities c
where c.country_code = 'TH' and c.slug = 'bangkok'
on conflict (slug) do update set
  city_id = excluded.city_id,
  timezone = excluded.timezone,
  latitude = excluded.latitude,
  longitude = excluded.longitude,
  summary_en = excluded.summary_en,
  summary_ar = excluded.summary_ar,
  tags = excluded.tags,
  is_featured = excluded.is_featured;

-- Promote Bangkok through explicit lifecycle when still draft.
do $$
declare
  s catalog.lifecycle_status;
  target uuid;
begin
  select id, lifecycle_status into target, s
  from catalog.destinations
  where slug = 'bangkok'
  limit 1;
  if target is null then
    raise exception 'bangkok destination missing after upsert';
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
    -- Near Asok / Terminal 21 (Sukhumvit planning centroid)
    ('sukhumvit', 'Sukhumvit', 'سوخومفيت', 13.737260::numeric(9, 6), 100.560350::numeric(9, 6)),
    -- Near Sala Daeng / Surawong (Silom planning centroid)
    ('silom', 'Silom', 'سيلوم', 13.726650::numeric(9, 6), 100.532400::numeric(9, 6)),
    -- Near Grand Palace / Sanam Luang (Rattanakosin planning centroid)
    ('rattanakosin', 'Rattanakosin', 'راتاناكوسين', 13.749990::numeric(9, 6), 100.491400::numeric(9, 6)),
    -- Near Iconsiam / Charoen Nakhon (riverside planning centroid)
    ('riverside', 'Riverside', 'الضفة النهرية', 13.726550::numeric(9, 6), 100.510000::numeric(9, 6))
) as v(slug, name_en, name_ar, latitude, longitude) on true
where c.country_code = 'TH'
  and c.slug = 'bangkok'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;
