import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import type { DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import {
  activateContentWriteHelper,
  type ContentWriteTx,
} from './content-write.helper';
import {
  NIGHTLIFE_TAGS,
  findExistingNightlifeVenue,
  normalizeVenueName,
  type NightlifeMatchRow,
  type NightlifeSeed,
  type NightlifeSeedVenue,
} from '../domain/nightlife-seed';
import { seedPublicationToLifecycle } from '../domain/lifecycle';

export type NightlifeSeedResult = {
  created: number;
  updated: number;
  venues: Array<{ externalKey: string; placeId: string; action: 'created' | 'updated' }>;
};

type LocatedVenue = NightlifeSeedVenue & {
  destinationId: string;
  cityId: string;
  areaId: string | null;
};

export class NightlifeSeedWriter {
  constructor(private readonly db: DrizzleClient) {}

  async apply(seed: NightlifeSeed, dryRun: boolean): Promise<NightlifeSeedResult> {
    const located = await this.locate(seed);
    if (dryRun) {
      return this.db.transaction(async (tx) => {
        const existing = await loadMatches(
          tx,
          located.map((venue) => venue.destinationId),
        );
        return plan(located, existing);
      });
    }
    return this.db.transaction(async (tx) => {
      await activateContentWriteHelper(tx);
      const existing = await loadMatches(
        tx,
        located.map((venue) => venue.destinationId),
      );
      const planned = plan(located, existing);
      for (const venue of located) {
        const match = findExistingNightlifeVenue(venue, existing);
        const outcome = planned.venues.find((row) => row.externalKey === venue.externalKey);
        if (!outcome) continue;
        if (match) {
          await updateVenue(tx, match.placeId, venue);
          outcome.placeId = match.placeId;
        } else {
          const placeId = await insertVenue(tx, venue);
          outcome.placeId = placeId;
          existing.push({
            placeId,
            externalKey: venue.externalKey,
            googlePlaceId: venue.googlePlaceId ?? null,
            destinationId: venue.destinationId,
            cityId: venue.cityId,
            normalizedName: normalizeVenueName(venue.nameEn),
            slug: venue.slug,
          });
        }
      }
      await linkParents(tx, located, planned.venues);
      return planned;
    });
  }

  private async locate(seed: NightlifeSeed): Promise<LocatedVenue[]> {
    const located: LocatedVenue[] = [];
    for (const [index, venue] of seed.venues.entries()) {
      const destinationId = await scalar(
        this.db,
        sql`
          select id from catalog.destinations
          where slug = ${venue.destinationSlug} and country_code = ${venue.countryCode.toUpperCase()}
          limit 1
        `,
      );
      if (!destinationId) {
        throw AppException.validation(
          `venues.${index}: unknown destination ${venue.destinationSlug}/${venue.countryCode}`,
        );
      }
      const cityId = await scalar(
        this.db,
        sql`
          select id from geo.cities
          where country_code = ${venue.countryCode.toUpperCase()} and slug = ${venue.citySlug}
          limit 1
        `,
      );
      if (!cityId) {
        throw AppException.validation(`venues.${index}: unknown city ${venue.citySlug}`);
      }
      let areaId: string | null = null;
      if (venue.areaSlug) {
        areaId = await scalar(
          this.db,
          sql`
            select a.id
            from geo.areas a
            where a.city_id = ${cityId}::uuid and a.slug = ${venue.areaSlug}
            limit 1
          `,
        );
        if (!areaId) {
          throw AppException.validation(`venues.${index}: unknown area ${venue.areaSlug}`);
        }
      }
      located.push({ ...venue, destinationId, cityId, areaId });
    }
    return located;
  }
}

function plan(venues: readonly LocatedVenue[], existing: NightlifeMatchRow[]): NightlifeSeedResult {
  const seen = [...existing];
  const result: NightlifeSeedResult = { created: 0, updated: 0, venues: [] };
  for (const venue of venues) {
    const match = findExistingNightlifeVenue(venue, seen);
    if (match) {
      result.updated += 1;
      result.venues.push({
        externalKey: venue.externalKey,
        placeId: match.placeId,
        action: 'updated',
      });
    } else {
      result.created += 1;
      result.venues.push({ externalKey: venue.externalKey, placeId: '', action: 'created' });
      seen.push({
        placeId: '',
        externalKey: venue.externalKey,
        googlePlaceId: venue.googlePlaceId ?? null,
        destinationId: venue.destinationId,
        cityId: venue.cityId,
        normalizedName: normalizeVenueName(venue.nameEn),
        slug: venue.slug,
      });
    }
  }
  return result;
}

async function loadMatches(
  tx: ContentWriteTx,
  destinationIds: string[],
): Promise<NightlifeMatchRow[]> {
  const ids = [...new Set(destinationIds)];
  if (ids.length === 0) return [];
  const idList = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const rows = await tx.execute(sql`
    select
      p.id as "placeId",
      p.external_key as "externalKey",
      d.google_place_id as "googlePlaceId",
      p.destination_id as "destinationId",
      p.city_id as "cityId",
      catalog.normalize_venue_name(p.name_en) as "normalizedName",
      p.slug as "slug"
    from catalog.places p
    left join catalog.place_nightlife_details d on d.place_id = p.id
    where p.destination_id in (${idList})
      and p.category = 'nightlife'
  `);
  return (rows as unknown as NightlifeMatchRow[]).map((row) => ({
    placeId: String(row.placeId),
    externalKey: row.externalKey ? String(row.externalKey) : null,
    googlePlaceId: row.googlePlaceId ? String(row.googlePlaceId) : null,
    destinationId: String(row.destinationId),
    cityId: row.cityId ? String(row.cityId) : null,
    normalizedName: row.normalizedName ? String(row.normalizedName) : null,
    slug: String(row.slug),
  }));
}

async function insertVenue(tx: ContentWriteTx, venue: LocatedVenue): Promise<string> {
  const inserted = await tx.execute(sql`
    insert into catalog.places (
      destination_id, city_id, area_id, category, subcategory, slug,
      name_en, name_ar, short_description_en, short_description_ar,
      description_en, description_ar, latitude, longitude, address_text,
      website_url, is_featured, external_key, lifecycle_status
    ) values (
      ${venue.destinationId}::uuid,
      ${venue.cityId}::uuid,
      ${venue.areaId}::uuid,
      'nightlife'::catalog.place_category,
      ${venue.venueType},
      ${venue.slug},
      ${venue.nameEn},
      ${venue.nameAr ?? venue.nameEn},
      ${venue.shortDescriptionEn ?? null},
      ${venue.shortDescriptionAr ?? null},
      ${venue.descriptionEn ?? null},
      ${venue.descriptionAr ?? null},
      ${venue.latitude ?? null},
      ${venue.longitude ?? null},
      ${venue.addressText ?? null},
      ${venue.websiteUrl ?? null},
      ${venue.isFeatured ?? false},
      ${venue.externalKey},
      ${seedPublicationToLifecycle(venue.publicationStatus)}::catalog.lifecycle_status
    )
    returning id
  `);
  const placeId = String((inserted as unknown as Array<{ id: string }>)[0]?.id ?? '');
  if (!placeId) throw AppException.validation(`Failed to insert ${venue.externalKey}`);
  await writeNightlife(tx, placeId, venue);
  await writeSources(tx, placeId, venue);
  return placeId;
}

async function updateVenue(
  tx: ContentWriteTx,
  placeId: string,
  venue: LocatedVenue,
): Promise<void> {
  const statusRows = await tx.execute(sql`
    select lifecycle_status from catalog.places where id = ${placeId}::uuid
  `);
  const published =
    String(
      (statusRows as unknown as Array<{ lifecycle_status: string }>)[0]?.lifecycle_status,
    ) === 'published';
  await tx.execute(sql`
    update catalog.places set
      city_id = ${venue.cityId}::uuid,
      area_id = coalesce(${venue.areaId}::uuid, area_id),
      subcategory = case when ${published} then subcategory else ${venue.venueType} end,
      name_en = case when ${published} then name_en else ${venue.nameEn} end,
      name_ar = case when ${published} then name_ar else ${venue.nameAr ?? venue.nameEn} end,
      short_description_en = case
        when ${published} then coalesce(short_description_en, ${venue.shortDescriptionEn ?? null})
        else coalesce(${venue.shortDescriptionEn ?? null}, short_description_en)
      end,
      description_en = case
        when ${published} then coalesce(description_en, ${venue.descriptionEn ?? null})
        else coalesce(${venue.descriptionEn ?? null}, description_en)
      end,
      latitude = coalesce(${venue.latitude ?? null}, latitude),
      longitude = coalesce(${venue.longitude ?? null}, longitude),
      address_text = coalesce(${venue.addressText ?? null}, address_text),
      website_url = coalesce(${venue.websiteUrl ?? null}, website_url),
      is_featured = coalesce(${venue.isFeatured ?? null}::boolean, is_featured),
      external_key = ${venue.externalKey}
    where id = ${placeId}::uuid
  `);
  await writeNightlife(tx, placeId, venue, published);
  if (!published) {
    await writeSources(tx, placeId, venue);
  }
}

async function writeNightlife(
  tx: ContentWriteTx,
  placeId: string,
  venue: LocatedVenue,
  preservePublished = false,
): Promise<void> {
  const normalized = normalizeVenueName(venue.nameEn);
  const hours =
    venue.openingHours === undefined
      ? undefined
      : venue.openingHours == null
        ? null
        : JSON.stringify(venue.openingHours);
  const transferNotes =
    venue.transferNotes === undefined
      ? undefined
      : venue.transferNotes == null
        ? null
        : JSON.stringify(venue.transferNotes);

  await tx.execute(sql`
    insert into catalog.place_nightlife_details (
      place_id, venue_type, music_genres, age_restriction, age_restriction_verified, event_notes,
      party_intensity, price_category, atmosphere_tags, secondary_categories, opening_hours,
      event_dependent_hours, recommended_arrival_local, recommended_duration_minutes,
      minimum_duration_minutes, maximum_duration_minutes, dress_code, reservation_policy,
      indoor, outdoor, swimming_pool, sunset_view, instagrammable, romantic, weather_dependent,
      boat_transfer_required, official_website, google_maps_url, instagram_url, booking_url,
      helm_priority, is_signature_experience, what_makes_it_special_en, what_makes_it_special_ar,
      entry_fee_min_minor, entry_fee_max_minor, average_spend_min_minor, average_spend_max_minor,
      price_currency, price_is_estimated, transfer_notes, normalized_name, google_place_id
    ) values (
      ${placeId}::uuid,
      ${venue.venueType},
      ${textArray(venue.musicGenres)},
      ${venue.ageRestriction ?? null},
      ${venue.ageRestrictionVerified ?? false},
      null,
      ${venue.partyIntensity ?? null},
      ${venue.priceCategory ?? null},
      ${textArray(venue.atmosphereTags)},
      ${textArray(venue.secondaryCategories)},
      ${hours === undefined ? null : hours}::jsonb,
      ${venue.eventDependentHours ?? false},
      ${venue.recommendedArrivalLocal ?? null},
      ${venue.recommendedDurationMinutes ?? null},
      ${venue.minimumDurationMinutes ?? null},
      ${venue.maximumDurationMinutes ?? null},
      ${venue.dressCode ?? null},
      ${venue.reservationPolicy ?? null},
      ${venue.indoor ?? null},
      ${venue.outdoor ?? null},
      ${venue.swimmingPool ?? null},
      ${venue.sunsetView ?? null},
      ${venue.instagrammable ?? null},
      ${venue.romantic ?? null},
      ${venue.weatherDependent ?? null},
      ${venue.boatTransferRequired ?? null},
      ${venue.websiteUrl ?? null},
      ${venue.googleMapsUrl ?? null},
      ${venue.instagramUrl ?? null},
      ${venue.bookingUrl ?? null},
      ${venue.helmPriority ?? null},
      ${venue.isSignatureExperience ?? false},
      ${venue.whatMakesItSpecialEn ?? null},
      ${venue.whatMakesItSpecialAr ?? null},
      ${venue.entryFeeMinMinor ?? null},
      ${venue.entryFeeMaxMinor ?? null},
      ${venue.averageSpendMinMinor ?? null},
      ${venue.averageSpendMaxMinor ?? null},
      ${venue.priceCurrency ?? null},
      ${venue.priceIsEstimated ?? true},
      ${transferNotes === undefined ? null : transferNotes}::jsonb,
      ${normalized},
      ${venue.googlePlaceId ?? null}
    )
    on conflict (place_id) do update set
      venue_type = case when ${preservePublished} then catalog.place_nightlife_details.venue_type else excluded.venue_type end,
      music_genres = excluded.music_genres,
      age_restriction = coalesce(excluded.age_restriction, catalog.place_nightlife_details.age_restriction),
      age_restriction_verified = excluded.age_restriction_verified,
      party_intensity = coalesce(excluded.party_intensity, catalog.place_nightlife_details.party_intensity),
      price_category = coalesce(excluded.price_category, catalog.place_nightlife_details.price_category),
      atmosphere_tags = excluded.atmosphere_tags,
      secondary_categories = excluded.secondary_categories,
      opening_hours = case
        when ${preservePublished} and catalog.place_nightlife_details.opening_hours is not null
          then catalog.place_nightlife_details.opening_hours
        when ${hours !== undefined && hours !== null} then excluded.opening_hours
        else catalog.place_nightlife_details.opening_hours
      end,
      event_dependent_hours = excluded.event_dependent_hours,
      recommended_arrival_local = coalesce(excluded.recommended_arrival_local, catalog.place_nightlife_details.recommended_arrival_local),
      recommended_duration_minutes = coalesce(excluded.recommended_duration_minutes, catalog.place_nightlife_details.recommended_duration_minutes),
      minimum_duration_minutes = coalesce(excluded.minimum_duration_minutes, catalog.place_nightlife_details.minimum_duration_minutes),
      maximum_duration_minutes = coalesce(excluded.maximum_duration_minutes, catalog.place_nightlife_details.maximum_duration_minutes),
      dress_code = coalesce(excluded.dress_code, catalog.place_nightlife_details.dress_code),
      reservation_policy = coalesce(excluded.reservation_policy, catalog.place_nightlife_details.reservation_policy),
      indoor = coalesce(excluded.indoor, catalog.place_nightlife_details.indoor),
      outdoor = coalesce(excluded.outdoor, catalog.place_nightlife_details.outdoor),
      swimming_pool = coalesce(excluded.swimming_pool, catalog.place_nightlife_details.swimming_pool),
      sunset_view = coalesce(excluded.sunset_view, catalog.place_nightlife_details.sunset_view),
      instagrammable = coalesce(excluded.instagrammable, catalog.place_nightlife_details.instagrammable),
      romantic = coalesce(excluded.romantic, catalog.place_nightlife_details.romantic),
      weather_dependent = coalesce(excluded.weather_dependent, catalog.place_nightlife_details.weather_dependent),
      boat_transfer_required = coalesce(excluded.boat_transfer_required, catalog.place_nightlife_details.boat_transfer_required),
      official_website = coalesce(excluded.official_website, catalog.place_nightlife_details.official_website),
      google_maps_url = coalesce(excluded.google_maps_url, catalog.place_nightlife_details.google_maps_url),
      instagram_url = coalesce(excluded.instagram_url, catalog.place_nightlife_details.instagram_url),
      booking_url = coalesce(excluded.booking_url, catalog.place_nightlife_details.booking_url),
      helm_priority = coalesce(excluded.helm_priority, catalog.place_nightlife_details.helm_priority),
      is_signature_experience = excluded.is_signature_experience,
      what_makes_it_special_en = coalesce(excluded.what_makes_it_special_en, catalog.place_nightlife_details.what_makes_it_special_en),
      what_makes_it_special_ar = coalesce(excluded.what_makes_it_special_ar, catalog.place_nightlife_details.what_makes_it_special_ar),
      entry_fee_min_minor = coalesce(excluded.entry_fee_min_minor, catalog.place_nightlife_details.entry_fee_min_minor),
      entry_fee_max_minor = coalesce(excluded.entry_fee_max_minor, catalog.place_nightlife_details.entry_fee_max_minor),
      average_spend_min_minor = coalesce(excluded.average_spend_min_minor, catalog.place_nightlife_details.average_spend_min_minor),
      average_spend_max_minor = coalesce(excluded.average_spend_max_minor, catalog.place_nightlife_details.average_spend_max_minor),
      price_currency = coalesce(excluded.price_currency, catalog.place_nightlife_details.price_currency),
      price_is_estimated = excluded.price_is_estimated,
      transfer_notes = case
        when ${transferNotes !== undefined && transferNotes !== null} then excluded.transfer_notes
        else catalog.place_nightlife_details.transfer_notes
      end,
      normalized_name = excluded.normalized_name,
      google_place_id = coalesce(excluded.google_place_id, catalog.place_nightlife_details.google_place_id),
      updated_at = now()
  `);

  await tx.execute(sql`delete from catalog.place_nightlife_categories where place_id = ${placeId}::uuid`);
  for (const category of venue.curationCategories ?? []) {
    await tx.execute(sql`
      insert into catalog.place_nightlife_categories (place_id, category)
      values (${placeId}::uuid, ${category})
    `);
  }

  const tagList = sql.join(
    NIGHTLIFE_TAGS.map((tag) => sql`${tag}`),
    sql`, `,
  );
  if (!preservePublished) {
    await tx.execute(sql`
      delete from catalog.place_tags
      where place_id = ${placeId}::uuid
        and tag_id in (select id from catalog.tags where slug in (${tagList}))
    `);
    for (const tag of venue.tags ?? []) {
      await tx.execute(sql`
        insert into catalog.place_tags (place_id, tag_id)
        select ${placeId}::uuid, t.id from catalog.tags t where t.slug = ${tag}
        on conflict do nothing
      `);
    }
  }
}

async function writeSources(
  tx: ContentWriteTx,
  placeId: string,
  venue: LocatedVenue,
): Promise<void> {
  for (const source of venue.sources ?? []) {
    const found = await tx.execute(sql`
      select id from catalog.sources
      where source_type = ${source.sourceType}::catalog.source_type
        and name = ${source.name}
        and url is not distinct from ${source.url ?? null}
      limit 1
    `);
    let sourceId = (found as unknown as Array<{ id: string }>)[0]?.id;
    if (!sourceId) {
      const sourceRows = await tx.execute(sql`
        insert into catalog.sources (source_type, name, url, notes)
        values (
          ${source.sourceType}::catalog.source_type,
          ${source.name},
          ${source.url ?? null},
          ${source.notes ?? null}
        )
        returning id
      `);
      sourceId = (sourceRows as unknown as Array<{ id: string }>)[0]?.id;
    }
    if (!sourceId) continue;
    await tx.execute(sql`
      insert into catalog.entity_sources (
        entity_type, entity_id, source_id, verification_status, notes
      ) values (
        'place',
        ${placeId}::uuid,
        ${sourceId}::uuid,
        ${source.verificationStatus ?? 'unverified'},
        ${source.notes ?? null}
      )
      on conflict (entity_type, entity_id, source_id) do nothing
    `);
  }
}

async function linkParents(
  tx: ContentWriteTx,
  venues: readonly LocatedVenue[],
  outcomes: NightlifeSeedResult['venues'],
): Promise<void> {
  for (const venue of venues) {
    if (!venue.parentPlaceSlug) continue;
    const child = outcomes.find((row) => row.externalKey === venue.externalKey);
    if (!child?.placeId) continue;
    const parentId = await scalar(
      tx,
      sql`
        select id from catalog.places
        where slug = ${venue.parentPlaceSlug}
          and destination_id = ${venue.destinationId}::uuid
          and category = 'nightlife'
        limit 1
      `,
    );
    if (!parentId) continue;
    await tx.execute(sql`
      update catalog.place_nightlife_details
      set parent_place_id = ${parentId}::uuid, updated_at = now()
      where place_id = ${child.placeId}::uuid
    `);
  }
}

function textArray(values: readonly string[] | undefined) {
  if (!values || values.length === 0) return sql`'{}'::text[]`;
  return sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;
}

async function scalar(
  db: { execute: (query: ReturnType<typeof sql>) => Promise<unknown> },
  query: ReturnType<typeof sql>,
): Promise<string | null> {
  const rows = await db.execute(query);
  const row = (rows as unknown as Array<{ id?: string }>)[0];
  return row?.id ? String(row.id) : null;
}
