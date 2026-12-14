-- Correct the affected Thai activity offers without rewriting historical rate amounts.
-- Offer amounts are expressed in baht; catalog profile estimates use satang.
do $repair$
declare
  correction record;
  prior pricing.offer_rate_versions%rowtype;
  matched_offer_id uuid;
  next_version integer;
  effective_date constant date := date '2026-12-14';
begin
  for correction in
    select * from (values
      ('bangkok', 'bangkok-national-museum', 'bkk-national-museum-international-adult', 200, 240,
        'https://www.am2026thailand.go.th/press-releases/national-museum-bangkok', true),
      ('bangkok', 'golden-mount-wat-saket', 'entry', 0, 100,
        'https://www.tourismthailand.org/Attraction/wat-saket-and-the-golden-mount', true),
      ('bangkok', 'jim-thompson-house', 'adult-entry', 25000, 250,
        'https://jimthompsonhouse.org/', true),
      ('bangkok', 'mahanakhon-skywalk', 'adult-day', 100000, 1000,
        'https://www.kingpowermahanakhon.co.th/experience/mahanakhon-skywalk', true),
      ('bangkok', 'moca-bangkok', 'adult', 40000, 400,
        'https://www.mocabangkok.com/admission/', true),
      ('bangkok', 'museum-siam', 'foreigner-entry', 10000, 100,
        'https://www.museumsiam.org/museumsiam-visit.php', true),
      ('bangkok', 'rajadamnern-stadium', 'club-class', 180000, 1800,
        'https://rajadamnerntickets.com/events/muay-thai-at-rajadamnern-684de3a46553', true),
      ('bangkok', 'grand-palace', 'foreigner-entry', 50000, 500,
        'https://www.royalgrandpalace.th/en/visit/practical-information', true),
      ('bangkok', 'wat-arun', 'foreigner-entry', 10000, 200,
        'https://www.tourismthailand.org/Attraction/wat-arun-ratchawararam-ratchawaramahawihan', true),
      ('bangkok', 'wat-pho', 'foreigner-entry', 30000, 300,
        'https://watpho.org/en/contact/plan', true),
      ('phuket', 'andamanda-phuket', 'day-adult', 180000, 1800,
        'https://www.andamandaphuket.com/booking', true),
      ('phuket', 'andamanda-phuket', 'day-child', 120000, 1200,
        'https://www.andamandaphuket.com/booking', true),
      ('phuket', 'hanuman-world', 'zipline-10', 150000, 1500,
        'https://hanumanworldphuket.com/packages/zipline', true),
      ('phuket', 'hanuman-world', 'zipline-18', 220000, 2200,
        'https://hanumanworldphuket.com/packages/zipline', true),
      ('phuket', 'hanuman-world', 'zipline-32', 290000, 2900,
        'https://hanumanworldphuket.com/packages/zipline', true),
      ('phuket', 'phuket-elephant-sanctuary', 'hotel-pickup', 210000, 2100,
        'https://www.phuketelephantsanctuary.org/canopy-walkway-tour/', false),
      ('phuket', 'paradise-atv-big-buddha-1-hour', 'atv-1-hour', 130000, 1300,
        'https://www.klook.com/activity/123351-phuket-paradise-atv-and-zipline-experience/', false)
    ) as fixes(city, slug, offer_code, previous_amount, amount, source_url, verified)
  loop
    for matched_offer_id in
      select o.id
      from pricing.offers o
      join catalog.experiences e on e.id = o.experience_id
      join catalog.places p on p.id = e.venue_place_id
      join catalog.destinations d on d.id = p.destination_id
      where d.slug = correction.city and e.slug = correction.slug
        and o.code = correction.offer_code and o.is_active
      order by o.id
      for update of o
    loop
      select * into prior
      from pricing.offer_rate_versions r
      where r.offer_id = matched_offer_id and r.price_component = 'base'
        and r.amount = correction.previous_amount and r.currency = 'THB' and r.price_unit = 'per_person'
        and r.occupancy_code = 'any'
        and r.party_basis = (case when correction.offer_code = 'day-child' then 'child' else 'adult' end)::pricing.party_basis
        and r.effective_from <= effective_date
        and (r.effective_until is null or effective_date < r.effective_until);
      if not found then
        continue;
      end if;

      select max(version_no) + 1 into next_version
      from pricing.offer_rate_versions where offer_id = matched_offer_id;

      update pricing.offer_rate_versions
      set effective_until = effective_date, verification_status = 'rejected'
      where id = prior.id;

      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_url, methodology, verification_status, verified_at, source_evidence
      ) values (
        matched_offer_id, next_version, prior.price_component, prior.party_basis, prior.occupancy_code, prior.price_unit,
        (case when correction.verified then 'supplier_provided' else 'sampled_estimate' end)::pricing.rate_amount_kind,
        correction.amount, prior.currency, prior.tax_inclusion, effective_date, prior.effective_until,
        correction.source_url,
        case when correction.verified then 'Corrected to the published adult or child price in THB.'
          else 'Corrected the legacy satang amount to THB. Exact option price remains an estimate.' end,
        case when correction.verified then 'manual_verified' else 'unverified' end,
        case when correction.verified then effective_date else null end,
        jsonb_build_object('supersededRateId', prior.id, 'supersededAmount', prior.amount)
      );

      if correction.slug = 'golden-mount-wat-saket' then
        update pricing.offers
        set name_en = 'Golden Mount summit admission (foreign adult)'
        where id = matched_offer_id and name_en = 'Temple precinct visit';
      end if;
    end loop;
  end loop;

  perform set_config('catalog.content_write_helper', '1', true);
  update catalog.experience_profiles profile
  set estimated_price_max_minor = 10000
  from catalog.experiences experience
  join catalog.places venue on venue.id = experience.venue_place_id
  join catalog.destinations destination on destination.id = venue.destination_id
  where profile.experience_id = experience.id and destination.slug = 'bangkok'
    and experience.slug = 'golden-mount-wat-saket'
    and profile.estimated_price_currency = 'THB'
    and profile.estimated_price_min_minor = 10000 and profile.estimated_price_max_minor = 15000;
end
$repair$;
