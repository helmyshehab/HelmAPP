-- Synthetic catalog for the two Thailand checkout walkthroughs in CI.
-- Keep this outside migrations and the application seed.
begin;
select set_config('catalog.content_write_helper', '1', true);

insert into catalog.destinations (slug, name_en, name_ar, country_code)
values ('bangkok', 'Bangkok', 'بانكوك', 'TH'),
       ('krabi', 'Krabi', 'كرابي', 'TH'),
       ('phuket', 'Phuket', 'بوكيت', 'TH')
on conflict do nothing;

insert into geo.cities (slug, name_en, name_ar, country_code)
select slug, name_en, name_ar, 'TH'
from catalog.destinations where country_code = 'TH' and slug in ('bangkok', 'krabi', 'phuket')
on conflict do nothing;

create temp table thailand_test_places on commit drop as
select gen_random_uuid() as id, d.id as destination_id, c.id as city_id,
       fixture.category::catalog.place_category as category, fixture.slug, fixture.name
from (values
  ('bangkok', 'accommodation', 's-box-sukhumvit-hotel', 'Fixture Bangkok hotel'),
  ('krabi', 'accommodation', 'krabi-seabass-hotel', 'Fixture Krabi hotel'),
  ('phuket', 'accommodation', 'the-marina-phuket-hotel', 'Fixture Patong hotel'),
  ('phuket', 'accommodation', 'peranakan-boutique-hotel', 'Fixture Phuket Town hotel'),
  ('bangkok', 'cafe', 'thailand-ci-bangkok-cafe', 'Fixture Bangkok café'),
  ('bangkok', 'activity', 'thailand-ci-golden-mount', 'Fixture Golden Mount venue'),
  ('phuket', 'activity', 'thailand-ci-phuket-tours', 'Fixture Phuket boat venue')
) as fixture(city, category, slug, name)
join catalog.destinations d on d.slug = fixture.city and d.country_code = 'TH'
join geo.cities c on c.slug = fixture.city and c.country_code = 'TH';

insert into catalog.places (id, destination_id, city_id, category, slug, name_en, name_ar)
select id, destination_id, city_id, category, slug, name, name from thailand_test_places;

create temp table thailand_test_offers on commit drop as
select gen_random_uuid() as experience_id, gen_random_uuid() as offer_id,
       p.id as place_id, fixture.experience_slug, fixture.name, fixture.offer_code, fixture.amount
from (values
  ('thailand-ci-golden-mount', 'golden-mount-wat-saket', 'Golden Mount Wat Saket', 'entry', 100),
  ('thailand-ci-phuket-tours', 'james-bond-phang-nga-bay-and-hong-island-tour-from-phuket-ong-tour',
    'Fixture James Bond tour', 'phuket-pilot-workbook', 2150),
  ('thailand-ci-phuket-tours', 'phuket-maya-phi-phi-and-bamboo-island-with-buffet-lunch-boo-tour',
    'Fixture Phi Phi tour', 'phuket-pilot-workbook', 2800)
) as fixture(venue_slug, experience_slug, name, offer_code, amount)
join thailand_test_places p on p.slug = fixture.venue_slug;

insert into catalog.experiences (id, venue_place_id, slug, name_en, name_ar)
select experience_id, place_id, experience_slug, name, name from thailand_test_offers;

insert into catalog.experience_profiles (experience_id, activity_kind, opening_hours, duration_minutes)
select experience_id, 'paid_attraction', '{"daily":{"start":"08:00","end":"17:00"}}', 60
from thailand_test_offers where offer_code = 'entry';

insert into pricing.currencies (code, name_en, name_ar, minor_units)
values ('THB', 'Thai baht', 'بات تايلاندي', 2)
on conflict do nothing;

insert into pricing.offers (id, subject_kind, experience_id, code, name_en, availability_status)
select offer_id, 'experience', experience_id, offer_code, name, 'unknown' from thailand_test_offers;

insert into pricing.offer_rate_versions (
  offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
  amount_kind, amount, currency, tax_inclusion, effective_from, verification_status, source_ref
)
select offer_id, 1, 'base', 'adult', 'any', 'per_person',
       'supplier_provided', amount, 'THB', 'inclusive', date '2026-01-01', 'manual_verified', 'thailand-ci-fixture'
from thailand_test_offers;

do $publish$
declare step catalog.lifecycle_status;
begin
  foreach step in array array['pending_verification', 'verified', 'approved', 'published']::catalog.lifecycle_status[]
  loop
    update catalog.destinations set lifecycle_status = step,
      published_at = case when step = 'published' then now() else published_at end
    where id in (select destination_id from thailand_test_places) and lifecycle_status < step;
    update catalog.places set lifecycle_status = step,
      published_at = case when step = 'published' then now() else published_at end
    where id in (select id from thailand_test_places);
    update catalog.experiences set lifecycle_status = step,
      published_at = case when step = 'published' then now() else published_at end
    where id in (select experience_id from thailand_test_offers);
  end loop;
end
$publish$;
commit;
