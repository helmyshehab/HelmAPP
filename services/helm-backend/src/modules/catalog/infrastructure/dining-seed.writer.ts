import { sql, type SQL } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import type { DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import {
  activateContentWriteHelper,
  type ContentWriteTx,
} from './content-write.helper';
import {
  DINING_TAGS,
  findExistingDiningVenue,
  normalizeVenueName,
  type DiningMatchRow,
  type DiningSeed,
  type DiningSeedVenue,
} from '../domain/dining-seed';
import { seedPublicationToLifecycle } from '../domain/lifecycle';

export type DiningSeedResult = {
  created: number;
  updated: number;
  venues: Array<{ externalKey: string; placeId: string; action: 'created' | 'updated' }>;
};

type LocatedVenue = DiningSeedVenue & { destinationId: string; cityId: string; areaId: string | null };

export class DiningSeedWriter {
  constructor(private readonly db: DrizzleClient) {}

  async apply(seed: DiningSeed, dryRun: boolean): Promise<DiningSeedResult> {
    const located = await this.locate(seed);
    if (dryRun) {
      return this.db.transaction(async (tx) => {
        const existing = await loadMatches(tx, located.map((venue) => venue.destinationId));
        return plan(located, existing);
      });
    }
    return this.db.transaction(async (tx) => {
      await activateContentWriteHelper(tx);
      const existing = await loadMatches(tx, located.map((venue) => venue.destinationId));
      const planned = plan(located, existing);
      for (const venue of located) {
        const match = findExistingDiningVenue(venue, existing);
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
            slug: venue.slug,
            normalizedName: normalizeVenueName(venue.nameEn),
          });
        }
      }
      return planned;
    });
  }

  private async locate(seed: DiningSeed): Promise<LocatedVenue[]> {
    const located: LocatedVenue[] = [];
    for (const [index, venue] of seed.venues.entries()) {
      const destinationId = await scalar(this.db, sql`
        select id from catalog.destinations
        where slug = ${venue.destinationSlug} and country_code = ${venue.countryCode.toUpperCase()}
        limit 1
      `);
      if (!destinationId) {
        throw AppException.validation(
          `venues.${index}: unknown destination ${venue.destinationSlug}/${venue.countryCode}`,
        );
      }
      const cityId = await scalar(this.db, sql`
        select id from geo.cities
        where country_code = ${venue.countryCode.toUpperCase()} and slug = ${venue.citySlug}
        limit 1
      `);
      if (!cityId) {
        throw AppException.validation(`venues.${index}: unknown city ${venue.citySlug}`);
      }
      let areaId: string | null = null;
      if (venue.areaSlug) {
        areaId = await scalar(this.db, sql`
          select a.id
          from geo.areas a
          where a.city_id = ${cityId}::uuid and a.slug = ${venue.areaSlug}
          limit 1
        `);
        if (!areaId) {
          throw AppException.validation(`venues.${index}: unknown area ${venue.areaSlug}`);
        }
      }
      located.push({ ...venue, destinationId, cityId, areaId });
    }
    return located;
  }
}

function plan(venues: readonly LocatedVenue[], existing: DiningMatchRow[]): DiningSeedResult {
  const seen = [...existing];
  const result: DiningSeedResult = { created: 0, updated: 0, venues: [] };
  for (const venue of venues) {
    const match = findExistingDiningVenue(venue, seen);
    if (match) {
      result.updated += 1;
      result.venues.push({ externalKey: venue.externalKey, placeId: match.placeId, action: 'updated' });
    } else {
      result.created += 1;
      result.venues.push({ externalKey: venue.externalKey, placeId: '', action: 'created' });
      seen.push({
        placeId: '',
        externalKey: venue.externalKey,
        googlePlaceId: venue.googlePlaceId ?? null,
        destinationId: venue.destinationId,
        cityId: venue.cityId,
        slug: venue.slug,
        normalizedName: normalizeVenueName(venue.nameEn),
      });
    }
  }
  return result;
}

async function loadMatches(tx: ContentWriteTx, destinationIds: string[]): Promise<DiningMatchRow[]> {
  const ids = [...new Set(destinationIds)];
  if (ids.length === 0) return [];
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = await tx.execute(sql`
    select
      p.id as "placeId",
      p.external_key as "externalKey",
      d.google_place_id as "googlePlaceId",
      p.destination_id as "destinationId",
      p.city_id as "cityId",
      p.slug as "slug",
      catalog.normalize_venue_name(p.name_en) as "normalizedName"
    from catalog.places p
    left join catalog.place_dining_details d on d.place_id = p.id
    where p.destination_id in (${idList})
      and p.category in ('restaurant', 'cafe')
  `);
  return (rows as unknown as DiningMatchRow[]).map((row) => ({
    placeId: String(row.placeId),
    externalKey: row.externalKey ? String(row.externalKey) : null,
    googlePlaceId: row.googlePlaceId ? String(row.googlePlaceId) : null,
    destinationId: String(row.destinationId),
    cityId: row.cityId ? String(row.cityId) : null,
    slug: row.slug ? String(row.slug) : null,
    normalizedName: row.normalizedName ? String(row.normalizedName) : null,
  }));
}

async function insertVenue(tx: ContentWriteTx, venue: LocatedVenue): Promise<string> {
  const inserted = await tx.execute(sql`
    insert into catalog.places (
      destination_id, city_id, area_id, category, subcategory, slug,
      name_en, name_ar, short_description_en, short_description_ar,
      description_en, description_ar, latitude, longitude, address_text,
      contact_phone, website_url, price_level, is_featured, external_key, lifecycle_status
    ) values (
      ${venue.destinationId}::uuid,
      ${venue.cityId}::uuid,
      ${venue.areaId}::uuid,
      ${venue.category}::catalog.place_category,
      ${venue.venueKind ?? venue.category},
      ${venue.slug},
      ${venue.nameEn},
      ${venue.nameAr},
      ${venue.shortDescriptionEn ?? null},
      ${venue.shortDescriptionAr ?? null},
      ${venue.descriptionEn ?? null},
      ${venue.descriptionAr ?? null},
      ${venue.latitude ?? null},
      ${venue.longitude ?? null},
      ${venue.addressText ?? null},
      ${venue.contactPhone ?? null},
      ${venue.websiteUrl ?? null},
      ${venue.priceLevel ?? null},
      ${venue.isFeatured ?? false},
      ${venue.externalKey},
      ${seedPublicationToLifecycle(venue.publicationStatus)}::catalog.lifecycle_status
    )
    returning id
  `);
  const placeId = String((inserted as unknown as Array<{ id: string }>)[0]?.id ?? '');
  if (!placeId) throw AppException.validation(`Failed to insert ${venue.externalKey}`);
  await writeDining(tx, placeId, venue);
  return placeId;
}

async function updateVenue(tx: ContentWriteTx, placeId: string, venue: LocatedVenue): Promise<void> {
  const statusRows = await tx.execute(sql`
    select lifecycle_status from catalog.places where id = ${placeId}::uuid
  `);
  const published = String((statusRows as unknown as Array<{ lifecycle_status: string }>)[0]?.lifecycle_status) === 'published';
  await tx.execute(sql`
    update catalog.places set
      city_id = ${venue.cityId}::uuid,
      area_id = coalesce(${venue.areaId}::uuid, area_id),
      category = case
        when ${published} then category
        else ${venue.category}::catalog.place_category
      end,
      subcategory = case
        when ${published} then subcategory
        else ${venue.venueKind ?? venue.category}
      end,
      name_en = case when ${published} then name_en else ${venue.nameEn} end,
      name_ar = case when ${published} then name_ar else ${venue.nameAr} end,
      short_description_en = case
        when ${published} then coalesce(short_description_en, ${venue.shortDescriptionEn ?? null})
        else coalesce(${venue.shortDescriptionEn ?? null}, short_description_en)
      end,
      short_description_ar = case
        when ${published} then coalesce(short_description_ar, ${venue.shortDescriptionAr ?? null})
        else coalesce(${venue.shortDescriptionAr ?? null}, short_description_ar)
      end,
      description_en = case
        when ${published} then coalesce(description_en, ${venue.descriptionEn ?? null})
        else coalesce(${venue.descriptionEn ?? null}, description_en)
      end,
      description_ar = case
        when ${published} then coalesce(description_ar, ${venue.descriptionAr ?? null})
        else coalesce(${venue.descriptionAr ?? null}, description_ar)
      end,
      latitude = coalesce(${venue.latitude ?? null}, latitude),
      longitude = coalesce(${venue.longitude ?? null}, longitude),
      address_text = coalesce(${venue.addressText ?? null}, address_text),
      contact_phone = coalesce(${venue.contactPhone ?? null}, contact_phone),
      website_url = coalesce(${venue.websiteUrl ?? null}, website_url),
      price_level = coalesce(${venue.priceLevel ?? null}, price_level),
      is_featured = coalesce(${venue.isFeatured ?? null}::boolean, is_featured),
      external_key = ${venue.externalKey}
    where id = ${placeId}::uuid
  `);
  await writeDining(tx, placeId, venue, published);
}

async function writeDining(
  tx: ContentWriteTx,
  placeId: string,
  venue: LocatedVenue,
  preservePublished = false,
): Promise<void> {
  const normalized = normalizeVenueName(venue.nameEn);
  const hours = venue.openingHours === undefined
    ? undefined
    : venue.openingHours == null
      ? null
      : JSON.stringify(venue.openingHours);
  const recommended = venue.recommendedVisitWindows === undefined
    ? undefined
    : venue.recommendedVisitWindows?.daily
      ? JSON.stringify({ daily: venue.recommendedVisitWindows.daily })
      : null;
  const hasMeals = venue.lightMealMinor !== undefined
    || venue.standardMealMinor !== undefined
    || venue.premiumMealMinor !== undefined;
  await tx.execute(sql`
    insert into catalog.place_dining_details (
      place_id, cuisine_types, meal_types, dietary_options, opening_hours,
      venue_kind, google_place_id, instagram_url, google_maps_url,
      recommended_visit_windows, normalized_name, price_min_minor, price_max_minor, price_currency,
      light_meal_minor, standard_meal_minor, premium_meal_minor, meal_currency,
      price_verification_status, url_verification_status, best_visit_time, menu_url,
      halal_status, reservation_recommended, service_charge_percentage, tax_percentage,
      minimum_spend_minor, recommended_order, image_urls, last_verified_at
    ) values (
      ${placeId}::uuid,
      ${textArray(venue.cuisineTypes)},
      ${textArray(venue.mealTypes)},
      ${textArray(venue.dietaryOptions)},
      ${hours === undefined ? null : hours}::jsonb,
      ${venue.venueKind ?? null},
      ${venue.googlePlaceId ?? null},
      ${venue.instagramUrl ?? null},
      ${venue.googleMapsUrl ?? null},
      ${recommended === undefined ? null : recommended}::jsonb,
      ${normalized},
      ${venue.priceMinMinor ?? null},
      ${venue.priceMaxMinor ?? null},
      ${venue.priceCurrency ?? null},
      ${venue.lightMealMinor ?? null},
      ${venue.standardMealMinor ?? null},
      ${venue.premiumMealMinor ?? null},
      ${venue.mealCurrency ?? null},
      ${venue.priceVerificationStatus ?? null},
      ${venue.urlVerificationStatus ?? null},
      ${venue.bestVisitTime ?? null},
      ${venue.menuUrl ?? null},
      ${venue.halalStatus ?? null},
      ${venue.reservationRecommended ?? null},
      ${venue.serviceChargePercentage ?? null},
      ${venue.taxPercentage ?? null},
      ${venue.minimumSpendMinor ?? null},
      ${textArray(venue.recommendedOrder)},
      ${textArray(venue.imageUrls)},
      ${venue.lastVerifiedAt ?? null}::date
    )
    on conflict (place_id) do update set
      cuisine_types = case
        when ${preservePublished} and cardinality(catalog.place_dining_details.cuisine_types) > 0 then (
          select coalesce(array_agg(item order by item), '{}')
          from (
            select distinct on (lower(item)) item
            from (
              select item, 0 as preference from unnest(catalog.place_dining_details.cuisine_types) item
              union all
              select item, 1 from unnest(excluded.cuisine_types) item
            ) candidates
            order by lower(item), preference, (item = lower(item)) desc, item
          ) merged
        )
        else excluded.cuisine_types
      end,
      meal_types = case
        when ${preservePublished} and cardinality(catalog.place_dining_details.meal_types) > 0 then (
          select coalesce(array_agg(item order by item), '{}')
          from (
            select distinct on (lower(item)) item
            from (
              select item, 0 as preference from unnest(catalog.place_dining_details.meal_types) item
              union all
              select item, 1 from unnest(excluded.meal_types) item
            ) candidates
            order by lower(item), preference, (item = lower(item)) desc, item
          ) merged
        )
        else excluded.meal_types
      end,
      dietary_options = case
        when ${preservePublished} and cardinality(catalog.place_dining_details.dietary_options) > 0 then (
          select coalesce(array_agg(item order by item), '{}')
          from (
            select distinct on (lower(item)) item
            from (
              select item, 0 as preference from unnest(catalog.place_dining_details.dietary_options) item
              union all
              select item, 1 from unnest(excluded.dietary_options) item
            ) candidates
            order by lower(item), preference, (item = lower(item)) desc, item
          ) merged
        )
        else excluded.dietary_options
      end,
      opening_hours = case
        when ${preservePublished} and catalog.place_dining_details.opening_hours is not null
          then catalog.place_dining_details.opening_hours
        when ${hours !== undefined && hours !== null} then excluded.opening_hours
        else catalog.place_dining_details.opening_hours
      end,
      venue_kind = excluded.venue_kind,
      google_place_id = coalesce(excluded.google_place_id, catalog.place_dining_details.google_place_id),
      instagram_url = coalesce(excluded.instagram_url, catalog.place_dining_details.instagram_url),
      google_maps_url = coalesce(excluded.google_maps_url, catalog.place_dining_details.google_maps_url),
      recommended_visit_windows = case
        when ${preservePublished} and catalog.place_dining_details.recommended_visit_windows is not null
          then catalog.place_dining_details.recommended_visit_windows
        when ${recommended !== undefined && recommended !== null} then excluded.recommended_visit_windows
        else catalog.place_dining_details.recommended_visit_windows
      end,
      normalized_name = excluded.normalized_name,
      price_min_minor = coalesce(excluded.price_min_minor, catalog.place_dining_details.price_min_minor),
      price_max_minor = coalesce(excluded.price_max_minor, catalog.place_dining_details.price_max_minor),
      price_currency = coalesce(excluded.price_currency, catalog.place_dining_details.price_currency),
      light_meal_minor = case when ${hasMeals} then ${venue.lightMealMinor ?? null} else catalog.place_dining_details.light_meal_minor end,
      standard_meal_minor = case when ${hasMeals} then ${venue.standardMealMinor ?? null} else catalog.place_dining_details.standard_meal_minor end,
      premium_meal_minor = case when ${hasMeals} then ${venue.premiumMealMinor ?? null} else catalog.place_dining_details.premium_meal_minor end,
      meal_currency = case when ${hasMeals} then ${venue.mealCurrency ?? null} else catalog.place_dining_details.meal_currency end,
      price_verification_status = case when ${venue.priceVerificationStatus !== undefined} then ${venue.priceVerificationStatus ?? null} else catalog.place_dining_details.price_verification_status end,
      url_verification_status = case when ${venue.urlVerificationStatus !== undefined} then ${venue.urlVerificationStatus ?? null} else catalog.place_dining_details.url_verification_status end,
      best_visit_time = case when ${venue.bestVisitTime !== undefined} then ${venue.bestVisitTime ?? null} else catalog.place_dining_details.best_visit_time end,
      menu_url = coalesce(${venue.menuUrl ?? null}, catalog.place_dining_details.menu_url),
      halal_status = case when ${venue.halalStatus !== undefined} then ${venue.halalStatus ?? null} else catalog.place_dining_details.halal_status end,
      reservation_recommended = case when ${venue.reservationRecommended !== undefined} then ${venue.reservationRecommended ?? null} else catalog.place_dining_details.reservation_recommended end,
      service_charge_percentage = case when ${venue.serviceChargePercentage !== undefined} then ${venue.serviceChargePercentage ?? null} else catalog.place_dining_details.service_charge_percentage end,
      tax_percentage = case when ${venue.taxPercentage !== undefined} then ${venue.taxPercentage ?? null} else catalog.place_dining_details.tax_percentage end,
      minimum_spend_minor = case when ${venue.minimumSpendMinor !== undefined} then ${venue.minimumSpendMinor ?? null} else catalog.place_dining_details.minimum_spend_minor end,
      recommended_order = case when ${venue.recommendedOrder !== undefined} then excluded.recommended_order else catalog.place_dining_details.recommended_order end,
      image_urls = case
        when ${preservePublished} and cardinality(catalog.place_dining_details.image_urls) > 0
          then catalog.place_dining_details.image_urls
        when ${venue.imageUrls !== undefined} then excluded.image_urls
        else catalog.place_dining_details.image_urls
      end,
      last_verified_at = coalesce(${venue.lastVerifiedAt ?? null}::date, catalog.place_dining_details.last_verified_at),
      updated_at = now()
  `);
  await tx.execute(sql`delete from catalog.place_dining_categories where place_id = ${placeId}::uuid`);
  for (const category of venue.curationCategories ?? []) {
    await tx.execute(sql`
      insert into catalog.place_dining_categories (place_id, category)
      values (${placeId}::uuid, ${category})
    `);
  }
  const tagList = sql.join(DINING_TAGS.map((tag) => sql`${tag}`), sql`, `);
  if (!preservePublished) {
    await tx.execute(sql`
      delete from catalog.place_tags pt
      using catalog.tags t
      where pt.tag_id = t.id and pt.place_id = ${placeId}::uuid and t.slug in (${tagList})
    `);
  }
  for (const tag of venue.tags ?? []) {
    await tx.execute(sql`
      insert into catalog.place_tags (place_id, tag_id)
      select ${placeId}::uuid, id from catalog.tags where slug = ${tag}
      on conflict do nothing
    `);
  }
  if (venue.dishes) {
    await tx.execute(sql`delete from catalog.place_dining_items where place_id = ${placeId}::uuid`);
    for (const [index, dish] of venue.dishes.entries()) {
      await tx.execute(sql`
        insert into catalog.place_dining_items (
          place_id, sort_order, kind, name, price_min_minor, price_max_minor,
          currency, verification_status, is_recommended
        ) values (
          ${placeId}::uuid,
          ${index},
          ${dish.kind},
          ${dish.name},
          ${dish.priceMinMinor ?? null},
          ${dish.priceMaxMinor ?? null},
          ${dish.currency ?? null},
          ${dish.verificationStatus ?? null},
          ${dish.recommended ?? false}
        )
      `);
    }
  }
  if (venue.rating) {
    await tx.execute(sql`
      insert into catalog.place_ratings (
        place_id, rating_value, rating_scale, review_count, platform, observed_at, is_primary
      ) values (
        ${placeId}::uuid,
        ${venue.rating.value},
        ${venue.rating.scale},
        ${venue.rating.reviewCount ?? null},
        ${venue.rating.platform},
        ${venue.rating.observedAt}::date,
        true
      )
      on conflict (place_id, platform, observed_at) do update set
        rating_value = excluded.rating_value,
        rating_scale = excluded.rating_scale,
        review_count = excluded.review_count,
        is_primary = true
    `);
    await tx.execute(sql`
      update catalog.places set
        rating_value = ${venue.rating.value},
        rating_scale = ${venue.rating.scale},
        rating_source = ${venue.rating.platform},
        review_count = ${venue.rating.reviewCount ?? null},
        rating_observed_at = ${venue.rating.observedAt}::timestamptz
      where id = ${placeId}::uuid
    `);
  }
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
        entity_type, entity_id, source_id, collected_at, verification_status, notes
      ) values (
        'place',
        ${placeId}::uuid,
        ${sourceId}::uuid,
        ${source.collectedAt ?? null}::date,
        ${source.verificationStatus ?? 'unverified'},
        ${source.notes ?? null}
      )
      on conflict (entity_type, entity_id, source_id) do nothing
    `);
  }
}

function textArray(values: string[] | undefined): SQL {
  const list = values ?? [];
  if (list.length === 0) return sql`'{}'::text[]`;
  return sql`ARRAY[${sql.join(list.map((value) => sql`${value}`), sql`, `)}]::text[]`;
}

async function scalar(db: DrizzleClient, query: ReturnType<typeof sql>): Promise<string | null> {
  const rows = await db.execute(query);
  const id = (rows as unknown as Array<{ id: string }>)[0]?.id;
  return id ? String(id) : null;
}
