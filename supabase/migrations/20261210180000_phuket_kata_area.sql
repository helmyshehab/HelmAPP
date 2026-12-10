-- Kata is a pickup area for the Phuket Paradise Trip ATV.
-- Center is the OpenStreetMap Kata Yai neighbourhood node 2079695941, retrieved 10 Dec 2026.
-- The island named Kata farther north was not used.

insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
select c.id, 'kata', 'Kata', 'كاتا', 7.821035::numeric(9, 6), 98.298369::numeric(9, 6)
from geo.cities c
where c.country_code = 'TH'
  and c.slug = 'phuket'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;
