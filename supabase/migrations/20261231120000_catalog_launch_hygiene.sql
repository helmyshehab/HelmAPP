-- Repair published destination timezones and cover alt text that staging
-- currently serves, then reject future non-IANA timezone writes.

select set_config('catalog.content_write_helper', '1', false);

update catalog.destinations
set timezone = 'Europe/Istanbul'
where slug = 'istanbul'
  and (timezone is null or not pricing.is_known_timezone(timezone));

update catalog.destinations
set timezone = 'Asia/Bangkok'
where slug in ('bangkok', 'phuket', 'chiang-mai', 'koh-phi-phi', 'krabi', 'pattaya')
  and (timezone is null or not pricing.is_known_timezone(timezone));

update catalog.destinations
set timezone = 'Asia/Makassar'
where slug in ('ubud', 'canggu', 'seminyak', 'uluwatu')
  and (timezone is null or not pricing.is_known_timezone(timezone));

update catalog.media_assets as m
set alt_text_en = d.name_en
from catalog.destination_media as dm
join catalog.destinations as d on d.id = dm.destination_id
where dm.media_id = m.id
  and dm.is_cover = true
  and (
    m.alt_text_en ilike '%staging probe%'
    or lower(btrim(m.alt_text_en)) in ('bangok', 'koh')
  );

update catalog.media_assets as m
set alt_text_en = p.name_en
from catalog.place_media as pm
join catalog.places as p on p.id = pm.place_id
where pm.media_id = m.id
  and pm.is_cover = true
  and (
    m.alt_text_en ilike '%staging probe%'
    or lower(btrim(m.alt_text_en)) in ('bangok', 'koh')
  );

update catalog.media_assets as m
set alt_text_en = d.name_en
from catalog.destination_media as dm
join catalog.destinations as d on d.id = dm.destination_id
where dm.media_id = m.id
  and dm.is_cover = true
  and lower(btrim(m.alt_text_en)) = lower(d.slug)
  and m.alt_text_en is distinct from d.name_en;

update catalog.media_assets as m
set alt_text_en = p.title_en
from packages.package_media as pm
join packages.packages as p on p.id = pm.package_id
where pm.media_id = m.id
  and pm.is_cover = true
  and lower(btrim(m.alt_text_en)) in ('bali', 'ubud');

alter table catalog.destinations
  drop constraint if exists destinations_timezone_iana;

alter table catalog.destinations
  add constraint destinations_timezone_iana
  check (timezone is null or pricing.is_known_timezone(timezone));
