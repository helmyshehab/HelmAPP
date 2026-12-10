-- Bangkok (BKK) flight search route + staff planning transfer rates for Sukhumvit/Silom.
-- Observation amounts are planning midpoints from published taxi guidance (meter + AOT
-- airport surcharge + expressway), not a live Grab quote and not a HELM checkout offer.
-- Sources checked 10 Dec 2026:
--   https://suvarnabhumi.airportthai.co.th/service/airport-guide/detail/Transportation_BKK
--   https://bangkok-bkk-international-airport.com/en/routes/bkk-to-sukhumvit (330–460 THB typical)

-- Session-scoped so catalog writes later in this file keep the helper active under psql -f.
select set_config('catalog.content_write_helper', '1', false);

insert into pricing.currencies (code, name_en, name_ar, minor_units)
values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
on conflict (code) do nothing;

-- CAI → BKK search route for the Bangkok destination (open-jaw outbound is HKT later).
insert into planner.flight_search_routes (destination_id, departure_airport, arrival_airport)
select d.id, 'CAI', 'BKK'
from catalog.destinations d
where d.slug = 'bangkok'
on conflict do nothing;

-- Anchor observation place: published Sukhumvit stay when present; else skip rates.
do $$
declare
  stay_place uuid;
  sukhumvit_area uuid;
  silom_area uuid;
  obs_out uuid;
  obs_in uuid;
begin
  select p.id into stay_place
  from catalog.places p
  join catalog.destinations d on d.id = p.destination_id
  where d.slug = 'bangkok'
    and p.category = 'accommodation'
    and p.lifecycle_status = 'published'
    and p.external_key = 'manual:bangkok:sukhumvit-planner-stay'
  limit 1;

  if stay_place is null then
    raise notice 'bangkok planner stay missing — run publish-bangkok-stays.ts before transfer rates apply';
    return;
  end if;

  select a.id into sukhumvit_area
  from geo.areas a
  join geo.cities c on c.id = a.city_id
  where c.slug = 'bangkok' and c.country_code = 'TH' and a.slug = 'sukhumvit'
  limit 1;

  select a.id into silom_area
  from geo.areas a
  join geo.cities c on c.id = a.city_id
  where c.slug = 'bangkok' and c.country_code = 'TH' and a.slug = 'silom'
  limit 1;

  if sukhumvit_area is null then
    raise exception 'sukhumvit area missing';
  end if;

  insert into planner.airport_transfer_observations (
    place_id, airport, direction, pickup_at, quoted_adults, vehicle,
    price_basis, total_minor, currency, source, evidence_note, drive_minutes
  ) values (
    stay_place, 'BKK', 'airport_to_hotel', '2026-08-10 14:00:00+07', 2, 'meter_taxi',
    'per_vehicle_one_way', 40000, 'THB',
    'aot_public_taxi_guidance',
    'Planning midpoint ~400 THB one-way BKK→Sukhumvit from published taxi guidance (meter + THB 50 AOT surcharge + expressway). Not a live supplier quote.',
    45
  )
  on conflict do nothing
  returning id into obs_out;

  if obs_out is null then
    select id into obs_out
    from planner.airport_transfer_observations
    where place_id = stay_place and airport = 'BKK' and direction = 'airport_to_hotel'
      and quoted_adults = 2 and vehicle = 'meter_taxi' and total_minor = 40000
    limit 1;
  end if;

  insert into planner.airport_transfer_observations (
    place_id, airport, direction, pickup_at, quoted_adults, vehicle,
    price_basis, total_minor, currency, source, evidence_note, drive_minutes
  ) values (
    stay_place, 'BKK', 'hotel_to_airport', '2026-08-13 11:00:00+07', 2, 'meter_taxi',
    'per_vehicle_one_way', 40000, 'THB',
    'aot_public_taxi_guidance',
    'Planning midpoint ~400 THB one-way Sukhumvit→BKK from the same published taxi guidance band. AOT surcharge page covers airport pickup; return treated as planning mirror.',
    45
  )
  on conflict do nothing
  returning id into obs_in;

  if obs_in is null then
    select id into obs_in
    from planner.airport_transfer_observations
    where place_id = stay_place and airport = 'BKK' and direction = 'hotel_to_airport'
      and quoted_adults = 2 and vehicle = 'meter_taxi' and total_minor = 40000
    limit 1;
  end if;

  if obs_out is not null then
    insert into planner.airport_area_transfer_rates (
      area_id, airport, direction, quoted_adults, vehicle, price_basis,
      total_minor, currency, source_observation_id
    ) values
      (sukhumvit_area, 'BKK', 'airport_to_hotel', 2, 'meter_taxi', 'per_vehicle_one_way', 40000, 'THB', obs_out),
      (sukhumvit_area, 'BKK', 'hotel_to_airport', 2, 'meter_taxi', 'per_vehicle_one_way', 40000, 'THB', coalesce(obs_in, obs_out))
    on conflict (area_id, airport, direction, quoted_adults, vehicle) do update set
      total_minor = excluded.total_minor,
      currency = excluded.currency,
      source_observation_id = excluded.source_observation_id,
      recorded_at = now();

    if silom_area is not null then
      -- Silom is a similar central band; reuse the same observation provenance.
      insert into planner.airport_area_transfer_rates (
        area_id, airport, direction, quoted_adults, vehicle, price_basis,
        total_minor, currency, source_observation_id
      ) values
        (silom_area, 'BKK', 'airport_to_hotel', 2, 'meter_taxi', 'per_vehicle_one_way', 42000, 'THB', obs_out),
        (silom_area, 'BKK', 'hotel_to_airport', 2, 'meter_taxi', 'per_vehicle_one_way', 42000, 'THB', coalesce(obs_in, obs_out))
      on conflict (area_id, airport, direction, quoted_adults, vehicle) do update set
        total_minor = excluded.total_minor,
        currency = excluded.currency,
        source_observation_id = excluded.source_observation_id,
        recorded_at = now();
    end if;
  end if;
end $$;
