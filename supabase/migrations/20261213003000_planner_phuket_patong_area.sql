-- The Phuket planner stay matched, then failed schedule validation because it has
-- no area. Staging has no Phuket city, so Patong was never inserted.
-- Create the city and Patong, then point the seeded stay at that area.
-- The Phuket transfer matrix already includes the patong slug.
-- A database without the seeded stay records a notice and continues.

do $$
declare
  v_dest_id uuid;
  v_place_id uuid;
  v_city_id uuid;
  v_area_id uuid;
begin
  perform set_config('catalog.content_write_helper', '1', true);

  select id into v_place_id
  from catalog.places
  where external_key = 'manual:phuket:patong-planner-stay'
  limit 1;

  if v_place_id is null then
    raise notice 'planner phuket area seed skipped; stay missing';
    return;
  end if;

  select id into v_dest_id
  from catalog.destinations
  where slug = 'phuket'
  limit 1;

  insert into geo.cities (
    country_code, slug, name_en, name_ar, timezone, latitude, longitude
  ) values (
    'TH', 'phuket', 'Phuket', 'بوكيت', 'Asia/Bangkok',
    7.890590::numeric(9, 6), 98.398100::numeric(9, 6)
  )
  on conflict (country_code, slug) do update set
    name_en = excluded.name_en,
    timezone = excluded.timezone
  returning id into v_city_id;

  if v_city_id is null then
    select id into v_city_id
    from geo.cities
    where country_code = 'TH' and slug = 'phuket'
    limit 1;
  end if;

  insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
  values (
    v_city_id, 'patong', 'Patong', 'باتونغ',
    7.899417::numeric(9, 6), 98.308718::numeric(9, 6)
  )
  on conflict (city_id, slug) do update set
    name_en = excluded.name_en,
    latitude = excluded.latitude,
    longitude = excluded.longitude
  returning id into v_area_id;

  update catalog.places
  set city_id = v_city_id,
      area_id = v_area_id
  where id = v_place_id
    and (city_id is distinct from v_city_id or area_id is distinct from v_area_id);

  if v_dest_id is not null then
    update catalog.destinations
    set city_id = v_city_id,
        timezone = coalesce(timezone, 'Asia/Bangkok')
    where id = v_dest_id
      and city_id is null;
  end if;
end $$;
