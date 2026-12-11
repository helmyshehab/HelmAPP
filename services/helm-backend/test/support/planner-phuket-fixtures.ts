/**
 * Labeled synthetic Phuket fixtures for Prompt 5 planner tests.
 * Not production pilot inventory — disposable DB only.
 */
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

export type PlannerFixtureIds = {
  destId: string;
  unpublishedAncestorId: string;
  hotelId: string;
  /** Cheaper Patong stay used by all-in budget transfer tradeoff tests. */
  patongHotelId: string;
  smallHotelId: string;
  activityPlaceId: string;
  remotePlaceId: string;
  unitId: string;
  patongUnitId: string;
  wholeUnitId: string;
  smallUnitId: string;
  experienceId: string;
  expOfferId: string;
  stayOfferId: string;
  patongStayOfferId: string;
  unknownAvailOfferId: string;
  unavailableOfferId: string;
  supplierId: string;
  areaKataId: string;
  areaPatongId: string;
  cityId: string;
  tagBeachId: string;
  tagHeritageId: string;
};

export async function advanceLifecycle(
  client: postgres.Sql,
  table: 'catalog.places' | 'catalog.experiences' | 'catalog.destinations',
  id: string,
) {
  for (const status of [
    'pending_verification',
    'verified',
    'approved',
    'published',
  ] as const) {
    await client.unsafe(
      `update ${table}
       set lifecycle_status = $2::catalog.lifecycle_status,
           published_at = case when $2 = 'published' then now() else published_at end
       where id = $1::uuid`,
      [id, status],
    );
  }
}

export async function seedPlannerPhuketFixtures(
  client: postgres.Sql,
): Promise<PlannerFixtureIds> {
  const ids: PlannerFixtureIds = {
    destId: randomUUID(),
    unpublishedAncestorId: randomUUID(),
    hotelId: randomUUID(),
    patongHotelId: randomUUID(),
    smallHotelId: randomUUID(),
    activityPlaceId: randomUUID(),
    remotePlaceId: randomUUID(),
    unitId: randomUUID(),
    patongUnitId: randomUUID(),
    wholeUnitId: randomUUID(),
    smallUnitId: randomUUID(),
    experienceId: randomUUID(),
    expOfferId: randomUUID(),
    stayOfferId: randomUUID(),
    patongStayOfferId: randomUUID(),
    unknownAvailOfferId: randomUUID(),
    unavailableOfferId: randomUUID(),
    supplierId: randomUUID(),
    areaKataId: randomUUID(),
    areaPatongId: randomUUID(),
    cityId: randomUUID(),
    tagBeachId: randomUUID(),
    tagHeritageId: randomUUID(),
  };

  await client`
    insert into pricing.currencies (code, name_en, name_ar, minor_units)
    values ('THB', 'Thai Baht', 'بات', 2), ('EGP', 'Egyptian Pound', 'جنيه', 2)
    on conflict (code) do nothing
  `;
  await client`
    insert into geo.countries (code, name_en, name_ar, default_currency)
    values ('TH', 'Thailand', 'تايلاند', 'THB')
    on conflict (code) do nothing
  `;
  await client`
    insert into geo.cities (id, country_code, slug, name_en, name_ar)
    values (${ids.cityId}::uuid, 'TH', ${'phuket-city-' + ids.cityId.slice(0, 8)}, 'Phuket City', 'مدينة بوكيت')
    on conflict do nothing
  `;
  await client`
    insert into geo.areas (id, city_id, slug, name_en, name_ar)
    values
      (${ids.areaKataId}::uuid, ${ids.cityId}::uuid, 'kata', 'Kata', 'كاتا'),
      (${ids.areaPatongId}::uuid, ${ids.cityId}::uuid, 'patong', 'Patong', 'باتونغ')
  `;

  // Migrations may already publish Phuket for planner readiness; reuse that row.
  const existingPhuket = await client`
    select id::text as id
    from catalog.destinations
    where slug = 'phuket'
    limit 1
  `;
  if (existingPhuket[0]?.id) {
    ids.destId = String(existingPhuket[0].id);
  } else {
    await client`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${ids.destId}::uuid, 'phuket', 'Phuket', 'بوكيت', 'TH', 'draft')
    `;
    await advanceLifecycle(client, 'catalog.destinations', ids.destId);
  }
  await client`
    insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
    values (
      ${ids.unpublishedAncestorId}::uuid,
      ${'phuket-draft-anc-' + ids.unpublishedAncestorId.slice(0, 6)},
      'Draft Anc',
      'مسودة',
      'TH',
      'draft'
    )
  `;

  await client`
    insert into catalog.tags (id, slug, name_en, name_ar, category, is_active)
    values
      (${ids.tagBeachId}::uuid, 'beach', 'Beach', 'شاطئ', 'activity', true),
      (${ids.tagHeritageId}::uuid, 'heritage', 'Heritage', 'تراث', 'attraction', true)
    on conflict (slug) do update set is_active = excluded.is_active
  `;
  // Dining migrations may already own slug=heritage with a different id.
  const tagRows = await client`
    select slug, id::text as id from catalog.tags where slug in ('beach', 'heritage')
  `;
  for (const row of tagRows as Array<{ slug: string; id: string }>) {
    if (row.slug === 'beach') ids.tagBeachId = row.id;
    if (row.slug === 'heritage') ids.tagHeritageId = row.id;
  }

  await client`
    insert into catalog.places (
      id, destination_id, city_id, area_id, category, slug, name_en, name_ar,
      lifecycle_status, is_featured, rating_value, rating_source
    ) values
      (${ids.hotelId}::uuid, ${ids.destId}::uuid, ${ids.cityId}::uuid, ${ids.areaKataId}::uuid,
       'accommodation', ${'kata-hotel-' + ids.hotelId.slice(0, 6)}, 'Kata Hotel', 'فندق كاتا',
       'draft', true, 4.6, 'staff'),
      (${ids.patongHotelId}::uuid, ${ids.destId}::uuid, ${ids.cityId}::uuid, ${ids.areaPatongId}::uuid,
       'accommodation', ${'patong-hotel-' + ids.patongHotelId.slice(0, 6)}, 'Patong Budget Hotel', 'فندق باتونغ',
       'draft', true, 4.6, 'staff'),
      (${ids.smallHotelId}::uuid, ${ids.destId}::uuid, ${ids.cityId}::uuid, ${ids.areaKataId}::uuid,
       'accommodation', ${'tiny-' + ids.smallHotelId.slice(0, 6)}, 'Tiny Room Hotel', 'صغير',
       'draft', false, 4.0, 'staff'),
      (${ids.activityPlaceId}::uuid, ${ids.destId}::uuid, ${ids.cityId}::uuid, ${ids.areaKataId}::uuid,
       'activity', ${'boat-' + ids.activityPlaceId.slice(0, 6)}, 'Kata Boat Pier', 'رصيف',
       'draft', true, 4.8, 'staff'),
      (${ids.remotePlaceId}::uuid, ${ids.destId}::uuid, ${ids.cityId}::uuid, ${ids.areaPatongId}::uuid,
       'activity', ${'patong-act-' + ids.remotePlaceId.slice(0, 6)}, 'Patong Show', 'باتونغ',
       'draft', false, 4.2, 'staff')
  `;
  for (const id of [
    ids.hotelId,
    ids.patongHotelId,
    ids.smallHotelId,
    ids.activityPlaceId,
    ids.remotePlaceId,
  ]) {
    await advanceLifecycle(client, 'catalog.places', id);
  }

  await client`
    insert into catalog.place_accommodation_details (
      place_id, accommodation_type, amenities, check_in_time, check_out_time
    ) values
      (
        ${ids.hotelId}::uuid, 'hotel',
        ${JSON.stringify([
          'accessibility:wheelchair',
          'safety:verified',
          'min_age:0',
        ])}::text::jsonb,
        '15:00', '11:00'
      ),
      (
        ${ids.patongHotelId}::uuid, 'hotel',
        ${JSON.stringify([
          'accessibility:wheelchair',
          'safety:verified',
          'min_age:0',
        ])}::text::jsonb,
        '15:00', '11:00'
      )
  `;
  await client`
    insert into catalog.place_activity_details (
      place_id, activity_type, typical_duration_minutes, suitable_for
    ) values (
      ${ids.activityPlaceId}::uuid, 'water_sports', 180,
      ${['accessibility:wheelchair', 'safety:life_jacket', 'min_age:5']}
    )
  `;
  await client`
    insert into catalog.place_dining_details (
      place_id, cuisine_types, meal_types, dietary_options, opening_hours
    ) values (
      ${ids.activityPlaceId}::uuid, ${['thai']}, ${['lunch']}, ${['vegetarian', 'halal']},
      ${JSON.stringify({ daily: { start: '09:00', end: '21:00' } })}::text::jsonb
    )
  `;

  await client`
    insert into catalog.place_tags (place_id, tag_id)
    values
      (${ids.hotelId}::uuid, ${ids.tagBeachId}::uuid),
      (${ids.patongHotelId}::uuid, ${ids.tagBeachId}::uuid),
      (${ids.activityPlaceId}::uuid, ${ids.tagBeachId}::uuid),
      (${ids.activityPlaceId}::uuid, ${ids.tagHeritageId}::uuid)
    on conflict do nothing
  `;

  await client`
    insert into catalog.accommodation_units (
      id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
    ) values
      (${ids.unitId}::uuid, ${ids.hotelId}::uuid, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 3, 2, 1),
      (${ids.patongUnitId}::uuid, ${ids.patongHotelId}::uuid, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 3, 2, 1),
      (${ids.wholeUnitId}::uuid, ${ids.hotelId}::uuid, 'villa', 'Villa', 'فيلا', 'whole_unit', 6, 4, 2),
      (${ids.smallUnitId}::uuid, ${ids.smallHotelId}::uuid, 'single', 'Single', 'فردي', 'room', 1, 1, 0)
  `;

  await client`
    insert into catalog.experiences (
      id, venue_place_id, offering_place_id, slug, name_en, name_ar, lifecycle_status
    ) values (
      ${ids.experienceId}::uuid, ${ids.activityPlaceId}::uuid, ${ids.activityPlaceId}::uuid,
      'sunset-cruise', 'Sunset Cruise', 'غروب', 'draft'
    )
  `;
  await advanceLifecycle(client, 'catalog.experiences', ids.experienceId);

  await client`
    insert into pricing.suppliers (id, code, name_en)
    values (${ids.supplierId}::uuid, ${'phuket-planner-' + ids.supplierId.slice(0, 6)}, 'Phuket Planner Co')
  `;

  await client`
    insert into pricing.offers (
      id, subject_kind, accommodation_unit_id, experience_id, supplier_id, code, name_en, availability_status, is_active
    ) values
      (${ids.stayOfferId}::uuid, 'accommodation_unit', ${ids.unitId}::uuid, null, ${ids.supplierId}::uuid,
       'stay-bar', 'Stay BAR', 'available', true),
      (${ids.patongStayOfferId}::uuid, 'accommodation_unit', ${ids.patongUnitId}::uuid, null, ${ids.supplierId}::uuid,
       'patong-stay-bar', 'Patong Stay BAR', 'available', true),
      (${ids.expOfferId}::uuid, 'experience', null, ${ids.experienceId}::uuid, ${ids.supplierId}::uuid,
       'cruise', 'Cruise', 'available', true),
      (${ids.unknownAvailOfferId}::uuid, 'experience', null, ${ids.experienceId}::uuid, ${ids.supplierId}::uuid,
       'cruise-unk', 'Cruise Unknown', 'unknown', true),
      (${ids.unavailableOfferId}::uuid, 'experience', null, ${ids.experienceId}::uuid, ${ids.supplierId}::uuid,
       'cruise-unavail', 'Cruise Unavail', 'unavailable', true)
  `;

  // Stay rates: Jan 2500, Feb 3000, cleaning 400 on check-in
  await client`
    insert into pricing.offer_rate_versions (
      offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
      amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
    ) values
      (${ids.stayOfferId}::uuid, 1, 'base', 'unit', '2a', 'per_night',
       'supplier_provided', 2500, 'THB', 'exclusive', '2026-01-01', '2026-02-01', 'manual_verified'),
      (${ids.stayOfferId}::uuid, 2, 'base', 'unit', '2a', 'per_night',
       'supplier_provided', 3000, 'THB', 'exclusive', '2026-02-01', null, 'manual_verified'),
      (${ids.stayOfferId}::uuid, 1, 'base', 'unit', '2a1c', 'per_night',
       'supplier_provided', 2500, 'THB', 'exclusive', '2026-01-01', '2026-02-01', 'manual_verified'),
      (${ids.stayOfferId}::uuid, 2, 'base', 'unit', '2a1c', 'per_night',
       'supplier_provided', 3000, 'THB', 'exclusive', '2026-02-01', null, 'manual_verified'),
      (${ids.stayOfferId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
       'supplier_provided', 400, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified')
  `;

  // Experience: as-of window 1000; visit window in Aug 1800; expired window before asOf
  await client`
    insert into pricing.offer_rate_versions (
      offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
      amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
    ) values
      (${ids.expOfferId}::uuid, 1, 'base', 'adult', 'any', 'per_person',
       'supplier_provided', 1000, 'THB', 'exclusive', '2026-01-01', '2026-08-01', 'manual_verified'),
      (${ids.expOfferId}::uuid, 2, 'base', 'adult', 'any', 'per_person',
       'supplier_provided', 1800, 'THB', 'exclusive', '2026-08-01', null, 'manual_verified'),
      (${ids.expOfferId}::uuid, 1, 'base', 'child', 'any', 'per_person',
       'supplier_provided', 900, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
      (${ids.expOfferId}::uuid, 1, 'transport', 'group', 'any', 'flat',
       'supplier_provided', 300, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
      (${ids.expOfferId}::uuid, 1, 'mandatory_fee', 'group', 'any', 'flat',
       'supplier_provided', 100, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
      (${ids.unknownAvailOfferId}::uuid, 1, 'base', 'adult', 'any', 'per_person',
       'supplier_provided', 1000, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
      (${ids.unknownAvailOfferId}::uuid, 1, 'base', 'child', 'any', 'per_person',
       'supplier_provided', 900, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified')
  `;

  await client`
    insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
    values ('THB', 'EGP', 1.5, '2026-01-01', 'staff_approved_sheet')
    on conflict do nothing
  `;

  return ids;
}
