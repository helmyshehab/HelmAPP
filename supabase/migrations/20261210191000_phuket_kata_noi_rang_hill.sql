-- Kata Noi and Rang Hill, the two dining areas that were not in the traveler area list.
-- Kata Noi center is OpenStreetMap bay 12133572193 (Ao Kata Noi), retrieved 10 Dec 2026.
-- Rang Hill center is OpenStreetMap peak 11445859246 (Khao Rang), retrieved 10 Dec 2026.

insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
select c.id, v.slug, v.name_en, v.name_ar, v.latitude, v.longitude
from geo.cities c
cross join (
  values
    ('kata-noi', 'Kata Noi', 'كاتا نوي', 7.806574::numeric(9, 6), 98.296778::numeric(9, 6)),
    ('rang-hill', 'Rang Hill', 'كاو رانغ', 7.893471::numeric(9, 6), 98.379956::numeric(9, 6))
) as v(slug, name_en, name_ar, latitude, longitude)
where c.country_code = 'TH'
  and c.slug = 'phuket'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;
