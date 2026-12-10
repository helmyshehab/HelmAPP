import { sql, type SQL } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import type { DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import {
  activateContentWriteHelper,
  type ContentWriteTx,
} from './content-write.helper';
import {
  ACTIVITY_TAGS,
  findExistingActivity,
  normalizeVenueName,
  type ActivityMatchRow,
  type ActivitySeed,
  type ActivitySeedActivity,
} from '../domain/activity-seed';
import { seedPublicationToLifecycle } from '../domain/lifecycle';

export type ActivitySeedResult = {
  created: number;
  updated: number;
  activities: Array<{ externalKey: string; experienceSlug: string; placeId: string; experienceId: string; action: 'created' | 'updated' }>;
};

type LocatedActivity = ActivitySeedActivity & {
  destinationId: string;
  cityId: string;
  areaId: string | null;
};

export class ActivitySeedWriter {
  constructor(private readonly db: DrizzleClient) {}

  async apply(seed: ActivitySeed, dryRun: boolean): Promise<ActivitySeedResult> {
    const located = await this.locate(seed);
    return this.db.transaction(async (tx) => {
      if (!dryRun) await activateContentWriteHelper(tx);
      const existing = await loadMatches(tx, located.map((activity) => activity.destinationId));
      const planned = plan(located, existing);
      if (dryRun) return planned;
      for (const activity of located) {
        const match = findExistingActivity(activity, existing);
        const outcome = planned.activities.find((row) =>
          row.externalKey === activity.externalKey && row.experienceSlug === activity.experienceSlug);
        if (!outcome) continue;
        const placeId = match ? await updatePlace(tx, match.placeId, activity) : await insertPlace(tx, activity);
        const experienceId = match?.experienceId
          ? await updateExperience(tx, match.experienceId, placeId, activity)
          : await insertExperience(tx, placeId, activity);
        await writeProfile(tx, experienceId, activity);
        await writeOffers(tx, experienceId, activity);
        outcome.placeId = placeId;
        outcome.experienceId = experienceId;
        existing.push({
          placeId,
          experienceId,
          externalKey: activity.externalKey,
          placeSlug: activity.placeSlug,
          experienceSlug: activity.experienceSlug,
          googlePlaceId: activity.googlePlaceId ?? null,
          destinationId: activity.destinationId,
          cityId: activity.cityId,
          normalizedName: normalizeVenueName(activity.nameEn),
        });
      }
      return planned;
    });
  }

  private async locate(seed: ActivitySeed): Promise<LocatedActivity[]> {
    const located: LocatedActivity[] = [];
    for (const [index, activity] of seed.activities.entries()) {
      const destinationId = await scalar(this.db, sql`
        select id from catalog.destinations
        where slug = ${activity.destinationSlug} and country_code = ${activity.countryCode.toUpperCase()}
        limit 1
      `);
      if (!destinationId) {
        throw AppException.validation(
          `activities.${index}: unknown destination ${activity.destinationSlug}/${activity.countryCode}`,
        );
      }
      const cityId = await scalar(this.db, sql`
        select id from geo.cities
        where country_code = ${activity.countryCode.toUpperCase()} and slug = ${activity.citySlug}
        limit 1
      `);
      if (!cityId) throw AppException.validation(`activities.${index}: unknown city ${activity.citySlug}`);
      let areaId: string | null = null;
      if (activity.areaSlug) {
        areaId = await scalar(this.db, sql`
          select a.id from geo.areas a
          where a.city_id = ${cityId}::uuid and a.slug = ${activity.areaSlug}
          limit 1
        `);
        if (!areaId) throw AppException.validation(`activities.${index}: unknown area ${activity.areaSlug}`);
      }
      located.push({ ...activity, destinationId, cityId, areaId });
    }
    return located;
  }
}

function plan(activities: readonly LocatedActivity[], existing: ActivityMatchRow[]): ActivitySeedResult {
  const seen = [...existing];
  const result: ActivitySeedResult = { created: 0, updated: 0, activities: [] };
  for (const activity of activities) {
    const match = findExistingActivity(activity, seen);
    const created = !match;
    if (created) result.created += 1;
    else result.updated += 1;
    result.activities.push({
      externalKey: activity.externalKey,
      experienceSlug: activity.experienceSlug,
      placeId: match?.placeId ?? '',
      experienceId: match?.experienceId ?? '',
      action: created ? 'created' : 'updated',
    });
    seen.push({
      placeId: match?.placeId ?? '',
      experienceId: match?.experienceId ?? `new:${activity.experienceSlug}`,
      externalKey: activity.externalKey,
      placeSlug: activity.placeSlug,
      experienceSlug: activity.experienceSlug,
      googlePlaceId: activity.googlePlaceId ?? null,
      destinationId: activity.destinationId,
      cityId: activity.cityId,
      normalizedName: normalizeVenueName(activity.nameEn),
    });
  }
  return result;
}

async function loadMatches(tx: ContentWriteTx, destinationIds: string[]): Promise<ActivityMatchRow[]> {
  const ids = [...new Set(destinationIds)];
  if (ids.length === 0) return [];
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = await tx.execute(sql`
    select
      p.id as "placeId",
      e.id as "experienceId",
      p.external_key as "externalKey",
      p.slug as "placeSlug",
      e.slug as "experienceSlug",
      prof.google_place_id as "googlePlaceId",
      p.destination_id as "destinationId",
      p.city_id as "cityId",
      catalog.normalize_venue_name(p.name_en) as "normalizedName"
    from catalog.places p
    left join catalog.experiences e on e.venue_place_id = p.id
    left join catalog.experience_profiles prof on prof.experience_id = e.id
    where p.destination_id in (${idList})
      and p.category in ('activity', 'attraction', 'nightlife')
  `);
  return (rows as unknown as ActivityMatchRow[]).map((row) => ({
    placeId: String(row.placeId),
    experienceId: row.experienceId ? String(row.experienceId) : null,
    externalKey: row.externalKey ? String(row.externalKey) : null,
    placeSlug: row.placeSlug ? String(row.placeSlug) : null,
    experienceSlug: row.experienceSlug ? String(row.experienceSlug) : null,
    googlePlaceId: row.googlePlaceId ? String(row.googlePlaceId) : null,
    destinationId: String(row.destinationId),
    cityId: row.cityId ? String(row.cityId) : null,
    normalizedName: row.normalizedName ? String(row.normalizedName) : null,
  }));
}

async function insertPlace(tx: ContentWriteTx, activity: LocatedActivity): Promise<string> {
  const lifecycle = seedPublicationToLifecycle(activity.publicationStatus);
  const inserted = await tx.execute(sql`
    insert into catalog.places (
      destination_id, city_id, area_id, category, subcategory, slug,
      name_en, name_ar, short_description_en, short_description_ar,
      description_en, description_ar, latitude, longitude, address_text,
      website_url, is_featured, external_key, lifecycle_status
    ) values (
      ${activity.destinationId}::uuid,
      ${activity.cityId}::uuid,
      ${activity.areaId}::uuid,
      ${activity.placeCategory}::catalog.place_category,
      ${activity.activityKind ?? activity.placeCategory},
      ${activity.placeSlug},
      ${activity.nameEn},
      ${activity.nameAr},
      ${activity.shortDescriptionEn ?? null},
      ${activity.shortDescriptionAr ?? null},
      ${activity.descriptionEn ?? null},
      ${activity.descriptionAr ?? null},
      ${activity.latitude ?? null},
      ${activity.longitude ?? null},
      ${activity.addressText ?? null},
      ${activity.officialWebsiteUrl ?? null},
      ${activity.isFeatured ?? false},
      ${activity.externalKey},
      ${lifecycle}::catalog.lifecycle_status
    )
    returning id
  `);
  const placeId = String((inserted as unknown as Array<{ id: string }>)[0]?.id ?? '');
  if (!placeId) throw AppException.validation(`Failed to insert ${activity.externalKey}`);
  return placeId;
}

async function updatePlace(tx: ContentWriteTx, placeId: string, activity: LocatedActivity): Promise<string> {
  const statusRows = await tx.execute(sql`
    select lifecycle_status from catalog.places where id = ${placeId}::uuid
  `);
  const published = String((statusRows as unknown as Array<{ lifecycle_status: string }>)[0]?.lifecycle_status) === 'published';
  await tx.execute(sql`
    update catalog.places set
      city_id = ${activity.cityId}::uuid,
      area_id = coalesce(${activity.areaId}::uuid, area_id),
      category = case
        when ${published} then category
        else ${activity.placeCategory}::catalog.place_category
      end,
      subcategory = case
        when ${published} then subcategory
        else ${activity.activityKind ?? activity.placeCategory}
      end,
      name_en = case when ${published} then name_en else ${activity.nameEn} end,
      name_ar = case when ${published} then name_ar else ${activity.nameAr} end,
      short_description_en = case
        when ${published} then coalesce(short_description_en, ${activity.shortDescriptionEn ?? null})
        else coalesce(${activity.shortDescriptionEn ?? null}, short_description_en)
      end,
      short_description_ar = case
        when ${published} then coalesce(short_description_ar, ${activity.shortDescriptionAr ?? null})
        else coalesce(${activity.shortDescriptionAr ?? null}, short_description_ar)
      end,
      description_en = case
        when ${published} then coalesce(description_en, ${activity.descriptionEn ?? null})
        else coalesce(${activity.descriptionEn ?? null}, description_en)
      end,
      description_ar = case
        when ${published} then coalesce(description_ar, ${activity.descriptionAr ?? null})
        else coalesce(${activity.descriptionAr ?? null}, description_ar)
      end,
      latitude = coalesce(${activity.latitude ?? null}, latitude),
      longitude = coalesce(${activity.longitude ?? null}, longitude),
      address_text = coalesce(${activity.addressText ?? null}, address_text),
      website_url = coalesce(${activity.officialWebsiteUrl ?? null}, website_url),
      is_featured = coalesce(${activity.isFeatured ?? null}::boolean, is_featured),
      external_key = ${activity.externalKey}
    where id = ${placeId}::uuid
  `);
  return placeId;
}

async function insertExperience(tx: ContentWriteTx, placeId: string, activity: LocatedActivity): Promise<string> {
  const lifecycle = seedPublicationToLifecycle(activity.publicationStatus);
  const inserted = await tx.execute(sql`
    insert into catalog.experiences (venue_place_id, slug, name_en, name_ar, lifecycle_status)
    values (
      ${placeId}::uuid,
      ${activity.experienceSlug},
      ${activity.experienceNameEn ?? activity.nameEn},
      ${activity.experienceNameAr ?? activity.nameAr},
      ${lifecycle}::catalog.lifecycle_status
    )
    returning id
  `);
  const experienceId = String((inserted as unknown as Array<{ id: string }>)[0]?.id ?? '');
  if (!experienceId) throw AppException.validation(`Failed to insert experience ${activity.experienceSlug}`);
  return experienceId;
}

async function updateExperience(
  tx: ContentWriteTx,
  experienceId: string,
  placeId: string,
  activity: LocatedActivity,
): Promise<string> {
  await tx.execute(sql`
    update catalog.experiences set
      venue_place_id = ${placeId}::uuid,
      slug = ${activity.experienceSlug},
      name_en = ${activity.experienceNameEn ?? activity.nameEn},
      name_ar = ${activity.experienceNameAr ?? activity.nameAr}
    where id = ${experienceId}::uuid
  `);
  return experienceId;
}

async function writeProfile(tx: ContentWriteTx, experienceId: string, activity: LocatedActivity): Promise<void> {
  const hours = activity.openingHours === undefined
    ? null
    : activity.openingHours == null
      ? null
      : JSON.stringify(activity.openingHours);
  await tx.execute(sql`
    insert into catalog.experience_profiles (
      experience_id, activity_kind, google_place_id, official_website_url, booking_url,
      opening_hours, duration_minutes, season_months, weather_dependent, physical_intensity,
      min_age_years, max_age_years, transport_requirement, inclusions, exclusions,
      estimated_price_min_minor, estimated_price_max_minor, estimated_price_currency,
      editorial_score, editorial_notes, is_closed, is_unsafe, suitable_parties, normalized_name
    ) values (
      ${experienceId}::uuid,
      ${activity.activityKind ?? null},
      ${activity.googlePlaceId ?? null},
      ${activity.officialWebsiteUrl ?? null},
      ${activity.bookingUrl ?? null},
      ${hours}::jsonb,
      ${activity.durationMinutes ?? null},
      ${smallintArray(activity.seasonMonths)},
      ${activity.weatherDependent ?? null},
      ${activity.physicalIntensity ?? null},
      ${activity.minAgeYears ?? null},
      ${activity.maxAgeYears ?? null},
      ${activity.transportRequirement ?? null},
      ${textArray(activity.inclusions)},
      ${textArray(activity.exclusions)},
      ${activity.estimatedPriceMinMinor ?? null},
      ${activity.estimatedPriceMaxMinor ?? null},
      ${activity.estimatedPriceCurrency ?? null},
      ${activity.editorialScore ?? null},
      ${activity.editorialNotes ?? null},
      ${activity.isClosed ?? null},
      ${activity.isUnsafe ?? null},
      ${textArray(activity.suitableParties)},
      ${normalizeVenueName(activity.nameEn)}
    )
    on conflict (experience_id) do update set
      activity_kind = coalesce(excluded.activity_kind, catalog.experience_profiles.activity_kind),
      google_place_id = coalesce(excluded.google_place_id, catalog.experience_profiles.google_place_id),
      official_website_url = coalesce(excluded.official_website_url, catalog.experience_profiles.official_website_url),
      booking_url = coalesce(excluded.booking_url, catalog.experience_profiles.booking_url),
      opening_hours = coalesce(excluded.opening_hours, catalog.experience_profiles.opening_hours),
      duration_minutes = coalesce(excluded.duration_minutes, catalog.experience_profiles.duration_minutes),
      season_months = coalesce(excluded.season_months, catalog.experience_profiles.season_months),
      weather_dependent = coalesce(excluded.weather_dependent, catalog.experience_profiles.weather_dependent),
      physical_intensity = coalesce(excluded.physical_intensity, catalog.experience_profiles.physical_intensity),
      min_age_years = coalesce(excluded.min_age_years, catalog.experience_profiles.min_age_years),
      max_age_years = coalesce(excluded.max_age_years, catalog.experience_profiles.max_age_years),
      transport_requirement = coalesce(excluded.transport_requirement, catalog.experience_profiles.transport_requirement),
      inclusions = coalesce(excluded.inclusions, catalog.experience_profiles.inclusions),
      exclusions = coalesce(excluded.exclusions, catalog.experience_profiles.exclusions),
      estimated_price_min_minor = coalesce(excluded.estimated_price_min_minor, catalog.experience_profiles.estimated_price_min_minor),
      estimated_price_max_minor = coalesce(excluded.estimated_price_max_minor, catalog.experience_profiles.estimated_price_max_minor),
      estimated_price_currency = coalesce(excluded.estimated_price_currency, catalog.experience_profiles.estimated_price_currency),
      editorial_score = coalesce(excluded.editorial_score, catalog.experience_profiles.editorial_score),
      editorial_notes = coalesce(excluded.editorial_notes, catalog.experience_profiles.editorial_notes),
      is_closed = coalesce(excluded.is_closed, catalog.experience_profiles.is_closed),
      is_unsafe = coalesce(excluded.is_unsafe, catalog.experience_profiles.is_unsafe),
      suitable_parties = coalesce(excluded.suitable_parties, catalog.experience_profiles.suitable_parties),
      normalized_name = coalesce(excluded.normalized_name, catalog.experience_profiles.normalized_name),
      updated_at = now()
  `);
  await tx.execute(sql`delete from catalog.experience_curation_categories where experience_id = ${experienceId}::uuid`);
  for (const category of activity.curationCategories ?? []) {
    await tx.execute(sql`
      insert into catalog.experience_curation_categories (experience_id, category)
      values (${experienceId}::uuid, ${category})
    `);
  }
  const tagList = sql.join(ACTIVITY_TAGS.map((tag) => sql`${tag}`), sql`, `);
  await tx.execute(sql`
    delete from catalog.place_tags pt
    using catalog.tags t
    where pt.tag_id = t.id and pt.place_id = (
      select venue_place_id from catalog.experiences where id = ${experienceId}::uuid
    ) and t.slug in (${tagList})
  `);
  for (const tag of activity.tags ?? []) {
    await tx.execute(sql`
      insert into catalog.place_tags (place_id, tag_id)
      select venue_place_id, t.id
      from catalog.experiences e
      join catalog.tags t on t.slug = ${tag}
      where e.id = ${experienceId}::uuid
      on conflict do nothing
    `);
  }
  if (activity.rating) {
    const placeId = await scalarTx(tx, sql`select venue_place_id as id from catalog.experiences where id = ${experienceId}::uuid`);
    if (!placeId) return;
    await tx.execute(sql`
      insert into catalog.place_ratings (
        place_id, rating_value, rating_scale, review_count, platform, observed_at, is_primary
      ) values (
        ${placeId}::uuid,
        ${activity.rating.value},
        ${activity.rating.scale},
        ${activity.rating.reviewCount ?? null},
        ${activity.rating.platform},
        ${activity.rating.observedAt}::date,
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
        rating_value = ${activity.rating.value},
        rating_scale = ${activity.rating.scale},
        rating_source = ${activity.rating.platform},
        review_count = ${activity.rating.reviewCount ?? null},
        rating_observed_at = ${activity.rating.observedAt}::timestamptz
      where id = ${placeId}::uuid
    `);
  }
  const placeId = await scalarTx(tx, sql`select venue_place_id as id from catalog.experiences where id = ${experienceId}::uuid`);
  for (const source of activity.sources ?? []) {
    if (!placeId) break;
    await linkSource(tx, placeId, source);
  }
}

async function writeOffers(tx: ContentWriteTx, experienceId: string, activity: LocatedActivity): Promise<void> {
  for (const offer of activity.offers ?? []) {
    let supplierId = await scalarTx(tx, sql`select id from pricing.suppliers where code = ${offer.supplierCode} limit 1`);
    if (!supplierId) {
      supplierId = await scalarTx(tx, sql`
        insert into pricing.suppliers (code, name_en, name_ar)
        values (${offer.supplierCode}, ${offer.supplierNameEn}, ${offer.supplierNameAr ?? null})
        returning id
      `);
    }
    const existingOffer = await scalarTx(tx, sql`
      select id from pricing.offers
      where experience_id = ${experienceId}::uuid and code = ${offer.code}
      limit 1
    `);
    if (existingOffer) continue;
    const offerId = await scalarTx(tx, sql`
      insert into pricing.offers (
        subject_kind, experience_id, supplier_id, code, name_en, name_ar, availability_status, is_active
      ) values (
        'experience',
        ${experienceId}::uuid,
        ${supplierId}::uuid,
        ${offer.code},
        ${offer.nameEn},
        ${offer.nameAr ?? null},
        'unknown',
        true
      )
      returning id
    `);
    if (!offerId) continue;
    await tx.execute(sql`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code,
        price_unit, amount_kind, amount, currency, source_url, effective_from, effective_until,
        verification_status, verified_at
      ) values (
        ${offerId}::uuid,
        1,
        'base',
        ${offer.partyBasis}::pricing.party_basis,
        'any',
        ${offer.priceUnit}::pricing.price_unit,
        ${offer.amountKind}::pricing.rate_amount_kind,
        ${offer.amount},
        ${offer.currency.toUpperCase()},
        ${offer.sourceUrl},
        ${offer.effectiveFrom}::date,
        ${offer.effectiveUntil ?? null}::date,
        'manual_verified',
        ${offer.effectiveFrom}::date
      )
    `);
  }
}

async function linkSource(
  tx: ContentWriteTx,
  placeId: string,
  source: NonNullable<ActivitySeedActivity['sources']>[number],
): Promise<void> {
  const found = await tx.execute(sql`
    select id from catalog.sources
    where source_type = ${source.sourceType}::catalog.source_type
      and name = ${source.name}
      and url is not distinct from ${source.url ?? null}
    limit 1
  `);
  let sourceId = (found as unknown as Array<{ id: string }>)[0]?.id;
  if (!sourceId) {
    const inserted = await tx.execute(sql`
      insert into catalog.sources (source_type, name, url, notes)
      values (
        ${source.sourceType}::catalog.source_type,
        ${source.name},
        ${source.url ?? null},
        ${source.notes ?? null}
      )
      returning id
    `);
    sourceId = (inserted as unknown as Array<{ id: string }>)[0]?.id;
  }
  if (!sourceId) return;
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

function textArray(values: readonly string[] | null | undefined): SQL {
  if (values == null) return sql`null::text[]`;
  if (values.length === 0) return sql`'{}'::text[]`;
  return sql`ARRAY[${sql.join(values.map((value) => sql`${value}`), sql`, `)}]::text[]`;
}

function smallintArray(values: readonly number[] | null | undefined): SQL {
  if (values == null) return sql`null::smallint[]`;
  if (values.length === 0) return sql`'{}'::smallint[]`;
  return sql`ARRAY[${sql.join(values.map((value) => sql`${value}`), sql`, `)}]::smallint[]`;
}

async function scalar(db: DrizzleClient, query: ReturnType<typeof sql>): Promise<string | null> {
  const rows = await db.execute(query);
  const id = (rows as unknown as Array<{ id: string }>)[0]?.id;
  return id ? String(id) : null;
}

async function scalarTx(tx: ContentWriteTx, query: ReturnType<typeof sql>): Promise<string | null> {
  const rows = await tx.execute(query);
  const id = (rows as unknown as Array<{ id: string }>)[0]?.id;
  return id ? String(id) : null;
}
