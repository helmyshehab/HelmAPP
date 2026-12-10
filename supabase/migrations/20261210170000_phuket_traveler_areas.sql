-- Phuket traveler areas outside Patong.
-- Centroids are OpenStreetMap administrative centers retrieved 10 Dec 2026.
-- They locate an area. They are not a venue pin and they are not a drive time.

insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
select c.id, v.slug, v.name_en, v.name_ar, v.latitude, v.longitude
from geo.cities c
join (
  values
    -- Phuket City Municipality, relation 18271854
    ('phuket-town', 'Phuket Town', 'مدينة بوكيت', 7.884784::numeric(9, 6), 98.391590::numeric(9, 6)),
    -- Tambon Chalong, relation 17100964
    ('chalong', 'Chalong', 'تشالونغ', 7.848143::numeric(9, 6), 98.341301::numeric(9, 6)),
    -- Tambon Karon, relation 14029489
    ('karon', 'Karon', 'كارون', 7.825913::numeric(9, 6), 98.299718::numeric(9, 6)),
    -- Tambon Rawai, relation 17100962
    ('rawai', 'Rawai', 'راواي', 7.791483::numeric(9, 6), 98.322376::numeric(9, 6)),
    -- Tambon Kathu, relation 17100970
    ('kathu', 'Kathu', 'كاتو', 7.909753::numeric(9, 6), 98.340348::numeric(9, 6)),
    -- Tambon Wichit, relation 17100967
    ('wichit', 'Wichit', 'ويتشيت', 7.851761::numeric(9, 6), 98.376251::numeric(9, 6)),
    -- Tambon Mai Khao, relation 17100960
    ('mai-khao', 'Mai Khao', 'ماي خاو', 8.145568::numeric(9, 6), 98.318903::numeric(9, 6)),
    -- Tambon Choeng Thale, relation 17100959
    ('choeng-thale', 'Choeng Thale', 'تشوينغ ثالي', 8.004779::numeric(9, 6), 98.297092::numeric(9, 6)),
    -- Tambon Pa Khlok, relation 17100966
    ('paklok', 'Pa Khlok', 'با كلوك', 8.040488::numeric(9, 6), 98.419839::numeric(9, 6)),
    -- Tambon Rassada, relation 17100961
    ('rassada', 'Rassada', 'راسادا', 7.902739::numeric(9, 6), 98.403690::numeric(9, 6))
) as v(slug, name_en, name_ar, latitude, longitude) on true
where c.country_code = 'TH'
  and c.slug = 'phuket'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;
