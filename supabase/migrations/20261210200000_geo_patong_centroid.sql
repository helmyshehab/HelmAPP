-- OSM subdistrict centroid for Patong scheduling (matches phuket-area-drive-minutes.v1).
update geo.areas a
set
  latitude = 7.899417,
  longitude = 98.308718,
  updated_at = now()
from geo.cities c
where a.city_id = c.id
  and c.slug = 'phuket'
  and c.country_code = 'TH'
  and a.slug = 'patong'
  and (a.latitude is null or a.longitude is null);