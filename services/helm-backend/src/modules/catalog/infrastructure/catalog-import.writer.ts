import { sql, type SQL } from 'drizzle-orm';
import type { DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AppException } from '../../../common/errors/app.exception';
import type {
  CatalogImportDestination,
  CatalogImportPlace,
} from '../domain/import-format';
import {
  activateContentWriteHelper,
  bumpContentRevisionAndStaleOpenRevisions,
  lockEntityForContentWrite,
} from './content-write.helper';

type Tx = Parameters<Parameters<DrizzleClient['transaction']>[0]>[0];
type Executor = Pick<DrizzleClient, 'execute'>;

export type ImportAction = 'created' | 'updated' | 'skipped';

export type ImportEntityResult = {
  id: string;
  action: ImportAction;
};

function rowsOf<T extends Record<string, unknown>>(result: unknown): T[] {
  return result as T[];
}

/** Bind JS string[] as Postgres text[] (drizzle/postgres.js otherwise mangles arrays). */
function textArray(values: string[] | undefined | null): SQL {
  const list = values ?? [];
  if (list.length === 0) return sql`'{}'::text[]`;
  return sql`ARRAY[${sql.join(
    list.map((v) => sql`${v}`),
    sql`,`,
  )}]::text[]`;
}

async function listActiveProtectedFieldKeys(
  tx: Tx,
  entity: 'place' | 'destination',
  entityId: string,
): Promise<Set<string>> {
  const rows =
    entity === 'place'
      ? await exec<{ fieldKey: string }>(
          tx,
          sql`
            select field_key as "fieldKey" from catalog.protected_fields
            where place_id = ${entityId}::uuid and protected
            order by field_key asc
          `,
        )
      : await exec<{ fieldKey: string }>(
          tx,
          sql`
            select field_key as "fieldKey" from catalog.protected_fields
            where destination_id = ${entityId}::uuid and protected
            order by field_key asc
          `,
        );
  return new Set(rows.map((r) => r.fieldKey));
}

async function exec<T extends Record<string, unknown>>(
  tx: Executor,
  query: SQL,
): Promise<T[]> {
  return rowsOf<T>(await tx.execute(query));
}

/**
 * A supplied catalog `id` must name the row that owns the externalKey, or be unused. A legacy row
 * without an externalKey may only be adopted under its own id.
 */
async function assertSuppliedId(
  executor: Executor,
  entity: 'place' | 'destination',
  input: { id?: string; externalKey: string },
  keyOwnerId: string | null,
  adoptableId: string | null,
): Promise<void> {
  if (!input.id) return;
  const label = entity === 'place' ? 'Place' : 'Destination';
  if (keyOwnerId && keyOwnerId !== input.id) {
    throw AppException.validation(
      `${label} externalKey '${input.externalKey}' belongs to ${entity} ${keyOwnerId}, not the supplied id ${input.id}`,
    );
  }
  if (!keyOwnerId && adoptableId && adoptableId !== input.id) {
    throw AppException.validation(
      `${label} slug belongs to ${entity} ${adoptableId}, not the supplied id ${input.id}`,
    );
  }
  const byId = await exec<{ externalKey: string | null }>(
    executor,
    entity === 'place'
      ? sql`select external_key as "externalKey" from catalog.places where id = ${input.id}::uuid`
      : sql`select external_key as "externalKey" from catalog.destinations where id = ${input.id}::uuid`,
  );
  if (!byId[0] || byId[0].externalKey === input.externalKey) return;
  if (byId[0].externalKey === null && adoptableId === input.id) return;
  throw AppException.validation(
    `${label} id ${input.id} already belongs to ${
      byId[0].externalKey ? `externalKey '${byId[0].externalKey}'` : 'a record without an externalKey'
    }, not '${input.externalKey}'`,
  );
}

async function ensureSource(
  tx: Tx,
  input: { sourceType: string; name: string; url?: string; notes?: string },
): Promise<string> {
  const existing = await exec<{ id: string }>(
    tx,
    sql`
      select id from catalog.sources
      where name = ${input.name}
        and source_type = ${input.sourceType}::catalog.source_type
      limit 1
    `,
  );
  if (existing[0]?.id) return String(existing[0].id);
  const inserted = await exec<{ id: string }>(
    tx,
    sql`
      insert into catalog.sources (source_type, name, url, notes)
      values (
        ${input.sourceType}::catalog.source_type,
        ${input.name},
        ${input.url ?? null},
        ${input.notes ?? null}
      )
      returning id
    `,
  );
  if (!inserted[0]?.id) throw AppException.validation('Failed to insert source');
  return String(inserted[0].id);
}

async function linkEntitySource(
  tx: Tx,
  input: {
    entityType: string;
    entityId: string;
    sourceId: string;
    collectedAt?: string;
    notes?: string;
  },
) {
  await tx.execute(sql`
    insert into catalog.entity_sources (
      entity_type, entity_id, source_id, collected_at, verification_status, notes
    ) values (
      ${input.entityType},
      ${input.entityId}::uuid,
      ${input.sourceId}::uuid,
      ${input.collectedAt ?? null}::date,
      'unverified',
      ${input.notes ?? null}
    )
    on conflict (entity_type, entity_id, source_id) do nothing
  `);
}

async function ensureTag(tx: Tx, slug: string): Promise<string> {
  const existing = await exec<{ id: string }>(
    tx,
    sql`select id from catalog.tags where slug = ${slug} limit 1`,
  );
  if (existing[0]?.id) return String(existing[0].id);
  const name = slug.replace(/-/g, ' ');
  const inserted = await exec<{ id: string }>(
    tx,
    sql`
      insert into catalog.tags (slug, name_en, name_ar, is_active)
      values (${slug}, ${name}, ${name}, true)
      returning id
    `,
  );
  if (!inserted[0]?.id) throw AppException.validation(`Failed to create tag ${slug}`);
  return String(inserted[0].id);
}

async function linkPlaceTags(tx: Tx, placeId: string, tags: string[]) {
  for (const slug of tags) {
    const tagId = await ensureTag(tx, slug);
    await tx.execute(sql`
      insert into catalog.place_tags (place_id, tag_id)
      values (${placeId}::uuid, ${tagId}::uuid)
      on conflict do nothing
    `);
  }
}

async function linkDestinationTags(tx: Tx, destinationId: string, tags: string[]) {
  for (const slug of tags) {
    const tagId = await ensureTag(tx, slug);
    await tx.execute(sql`
      insert into catalog.destination_tags (destination_id, tag_id)
      values (${destinationId}::uuid, ${tagId}::uuid)
      on conflict do nothing
    `);
  }
}

function isProtected(protectedKeys: Set<string>, fieldKey: string): boolean {
  return protectedKeys.has(fieldKey);
}

/** Upsert category details while skipping individually protected columns. */
async function upsertPlaceDetails(
  tx: Tx,
  placeId: string,
  place: CatalogImportPlace,
  protectedKeys: Set<string> = new Set(),
): Promise<boolean> {
  let wrote = false;
  const p = (key: string) => isProtected(protectedKeys, key);

  if (place.accommodation) {
    const a = place.accommodation;
    const typeKey = 'place_accommodation_details.accommodation_type';
    const starKey = 'place_accommodation_details.star_rating';
    const amenitiesKey = 'place_accommodation_details.amenities';
    const anyOpen = !p(typeKey) || !p(starKey) || !p(amenitiesKey);
    if (anyOpen) {
      await tx.execute(sql`
        insert into catalog.place_accommodation_details (
          place_id, accommodation_type, star_rating, amenities
        ) values (
          ${placeId}::uuid,
          ${p(typeKey) ? 'hotel' : (a.accommodationType ?? 'hotel')},
          ${p(starKey) ? null : (a.starRating ?? null)},
          ${p(amenitiesKey) ? '[]' : JSON.stringify(a.amenities ?? [])}::jsonb
        )
        on conflict (place_id) do update set
          accommodation_type = case
            when ${p(typeKey)} then catalog.place_accommodation_details.accommodation_type
            else excluded.accommodation_type end,
          star_rating = case
            when ${p(starKey)} then catalog.place_accommodation_details.star_rating
            else coalesce(excluded.star_rating, catalog.place_accommodation_details.star_rating) end,
          amenities = case
            when ${p(amenitiesKey)} then catalog.place_accommodation_details.amenities
            else excluded.amenities end,
          updated_at = now()
      `);
      wrote = true;
    }
  }
  if (place.dining) {
    const d = place.dining;
    const cuisineKey = 'place_dining_details.cuisine_types';
    const mealKey = 'place_dining_details.meal_types';
    const dietaryKey = 'place_dining_details.dietary_options';
    if (!p(cuisineKey) || !p(mealKey) || !p(dietaryKey)) {
      await tx.execute(sql`
        insert into catalog.place_dining_details (
          place_id, cuisine_types, meal_types, dietary_options
        ) values (
          ${placeId}::uuid,
          ${p(cuisineKey) ? sql`'{}'::text[]` : textArray(d.cuisineTypes)},
          ${p(mealKey) ? sql`'{}'::text[]` : textArray(d.mealTypes)},
          ${p(dietaryKey) ? sql`'{}'::text[]` : textArray(d.dietaryOptions)}
        )
        on conflict (place_id) do update set
          cuisine_types = case
            when ${p(cuisineKey)} then catalog.place_dining_details.cuisine_types
            else excluded.cuisine_types end,
          meal_types = case
            when ${p(mealKey)} then catalog.place_dining_details.meal_types
            else excluded.meal_types end,
          dietary_options = case
            when ${p(dietaryKey)} then catalog.place_dining_details.dietary_options
            else excluded.dietary_options end,
          updated_at = now()
      `);
      wrote = true;
    }
  }
  if (place.attraction) {
    const a = place.attraction;
    const typeKey = 'place_attraction_details.attraction_type';
    const durKey = 'place_attraction_details.typical_duration_minutes';
    const bookKey = 'place_attraction_details.booking_required';
    const suitKey = 'place_attraction_details.suitable_for';
    if (!p(typeKey) || !p(durKey) || !p(bookKey) || !p(suitKey)) {
      await tx.execute(sql`
        insert into catalog.place_attraction_details (
          place_id, attraction_type, typical_duration_minutes, booking_required, suitable_for
        ) values (
          ${placeId}::uuid,
          ${p(typeKey) ? 'landmark' : (a.attractionType ?? 'landmark')},
          ${p(durKey) ? null : (a.typicalDurationMinutes ?? null)},
          ${p(bookKey) ? null : (a.bookingRequired ?? null)},
          ${p(suitKey) ? sql`'{}'::text[]` : textArray(a.suitableFor)}
        )
        on conflict (place_id) do update set
          attraction_type = case
            when ${p(typeKey)} then catalog.place_attraction_details.attraction_type
            else excluded.attraction_type end,
          typical_duration_minutes = case
            when ${p(durKey)} then catalog.place_attraction_details.typical_duration_minutes
            else coalesce(excluded.typical_duration_minutes, catalog.place_attraction_details.typical_duration_minutes) end,
          booking_required = case
            when ${p(bookKey)} then catalog.place_attraction_details.booking_required
            else coalesce(excluded.booking_required, catalog.place_attraction_details.booking_required) end,
          suitable_for = case
            when ${p(suitKey)} then catalog.place_attraction_details.suitable_for
            else excluded.suitable_for end,
          updated_at = now()
      `);
      wrote = true;
    }
  }
  if (place.activity) {
    const a = place.activity;
    const typeKey = 'place_activity_details.activity_type';
    const durKey = 'place_activity_details.typical_duration_minutes';
    const bookKey = 'place_activity_details.booking_required';
    if (!p(typeKey) || !p(durKey) || !p(bookKey)) {
      await tx.execute(sql`
        insert into catalog.place_activity_details (
          place_id, activity_type, typical_duration_minutes, booking_required
        ) values (
          ${placeId}::uuid,
          ${p(typeKey) ? 'tour' : (a.activityType ?? 'tour')},
          ${p(durKey) ? null : (a.typicalDurationMinutes ?? null)},
          ${p(bookKey) ? null : (a.bookingRequired ?? null)}
        )
        on conflict (place_id) do update set
          activity_type = case
            when ${p(typeKey)} then catalog.place_activity_details.activity_type
            else excluded.activity_type end,
          typical_duration_minutes = case
            when ${p(durKey)} then catalog.place_activity_details.typical_duration_minutes
            else coalesce(excluded.typical_duration_minutes, catalog.place_activity_details.typical_duration_minutes) end,
          booking_required = case
            when ${p(bookKey)} then catalog.place_activity_details.booking_required
            else coalesce(excluded.booking_required, catalog.place_activity_details.booking_required) end,
          updated_at = now()
      `);
      wrote = true;
    }
  }
  if (place.nightlife) {
    const n = place.nightlife;
    const typeKey = 'place_nightlife_details.venue_type';
    const musicKey = 'place_nightlife_details.music_genres';
    if (!p(typeKey) || !p(musicKey)) {
      await tx.execute(sql`
        insert into catalog.place_nightlife_details (
          place_id, venue_type, music_genres
        ) values (
          ${placeId}::uuid,
          ${p(typeKey) ? 'nightclub' : (n.venueType ?? 'nightclub')},
          ${p(musicKey) ? sql`'{}'::text[]` : textArray(n.musicGenres)}
        )
        on conflict (place_id) do update set
          venue_type = case
            when ${p(typeKey)} then catalog.place_nightlife_details.venue_type
            else excluded.venue_type end,
          music_genres = case
            when ${p(musicKey)} then catalog.place_nightlife_details.music_genres
            else excluded.music_genres end,
          updated_at = now()
      `);
      wrote = true;
    }
  }
  if (place.transport) {
    const t = place.transport;
    const typeKey = 'place_transport_details.transport_type';
    const notesKey = 'place_transport_details.service_notes';
    if (!p(typeKey) || !p(notesKey)) {
      await tx.execute(sql`
        insert into catalog.place_transport_details (
          place_id, transport_type, service_notes
        ) values (
          ${placeId}::uuid,
          ${p(typeKey) ? 'local' : (t.transportType ?? 'local')},
          ${p(notesKey) ? null : (t.serviceNotes ?? null)}
        )
        on conflict (place_id) do update set
          transport_type = case
            when ${p(typeKey)} then catalog.place_transport_details.transport_type
            else excluded.transport_type end,
          service_notes = case
            when ${p(notesKey)} then catalog.place_transport_details.service_notes
            else coalesce(excluded.service_notes, catalog.place_transport_details.service_notes) end,
          updated_at = now()
      `);
      wrote = true;
    }
  }
  return wrote;
}

async function upsertPlaceRating(tx: Tx, placeId: string, place: CatalogImportPlace) {
  if (!place.rating) return;
  const r = place.rating;
  await tx.execute(sql`
    insert into catalog.place_ratings (
      place_id, rating_value, rating_scale, review_count, platform, observed_at, is_primary
    ) values (
      ${placeId}::uuid,
      ${r.value},
      ${r.scale},
      ${r.reviewCount ?? null},
      ${r.platform},
      ${r.observedAt}::date,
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
      rating_value = ${r.value},
      rating_scale = ${r.scale},
      rating_source = ${r.platform},
      review_count = ${r.reviewCount ?? null},
      rating_observed_at = ${r.observedAt}::timestamptz
    where id = ${placeId}::uuid
  `);
}

export class CatalogImportWriter {
  constructor(private readonly db: DrizzleClient) {}

  async countryExists(countryCode: string): Promise<boolean> {
    const rows = rowsOf<{ code: string }>(
      await this.db.execute(sql`
        select code from geo.countries where code = ${countryCode.toUpperCase()} limit 1
      `),
    );
    return Boolean(rows[0]);
  }

  async findCityId(countryCode: string, citySlug: string): Promise<string | null> {
    const rows = rowsOf<{ id: string }>(
      await this.db.execute(sql`
        select id from geo.cities
        where country_code = ${countryCode.toUpperCase()} and slug = ${citySlug}
        limit 1
      `),
    );
    return rows[0]?.id ? String(rows[0].id) : null;
  }

  async findDestinationByExternalKey(externalKey: string) {
    const rows = rowsOf<{ id: string; slug: string; lifecycleStatus: string }>(
      await this.db.execute(sql`
        select id, slug, lifecycle_status as "lifecycleStatus"
        from catalog.destinations where external_key = ${externalKey} limit 1
      `),
    );
    return rows[0] ?? null;
  }

  async findDestinationBySlug(slug: string, executor: Executor = this.db) {
    const rows = rowsOf<{
      id: string;
      slug: string;
      lifecycleStatus: string;
      externalKey: string | null;
    }>(
      await executor.execute(sql`
        select id, slug, lifecycle_status as "lifecycleStatus",
               external_key as "externalKey"
        from catalog.destinations where slug = ${slug} limit 1
      `),
    );
    return rows[0] ?? null;
  }

  async findPlaceByExternalKey(externalKey: string) {
    const rows = rowsOf<{ id: string; slug: string; lifecycleStatus: string }>(
      await this.db.execute(sql`
        select id, slug, lifecycle_status as "lifecycleStatus"
        from catalog.places where external_key = ${externalKey} limit 1
      `),
    );
    return rows[0] ?? null;
  }

  /**
   * Resolves the existing place a payload row refers to, applying the same identity rules in
   * preview and apply. A supplied `id` must agree with the place that owns the externalKey.
   * `destinationId` is null when the destination is created by the same payload.
   */
  async resolvePlaceIdentity(
    place: CatalogImportPlace,
    destinationId: string | null,
    executor: Executor = this.db,
  ): Promise<{ existingId: string | null }> {
    const byKey = await exec<{ id: string }>(
      executor,
      sql`select id from catalog.places where external_key = ${place.externalKey} limit 1`,
    );
    const bySlug = destinationId
      ? await exec<{ id: string; external_key: string | null }>(
          executor,
          sql`
            select id, external_key from catalog.places
            where destination_id = ${destinationId}::uuid
              and category = ${place.category}::catalog.place_category
              and slug = ${place.slug}
            limit 1
          `,
        )
      : [];

    if (bySlug[0] && byKey[0] && String(bySlug[0].id) !== String(byKey[0].id)) {
      throw AppException.validation(
        `Place slug '${place.slug}' conflicts with a different externalKey`,
      );
    }
    if (
      bySlug[0] &&
      !byKey[0] &&
      bySlug[0].external_key &&
      bySlug[0].external_key !== place.externalKey
    ) {
      throw AppException.validation(
        `Place slug '${place.slug}' already exists with a different externalKey`,
      );
    }
    const existingId = byKey[0] ? String(byKey[0].id) : null;
    await assertSuppliedId(executor, 'place', place, existingId, null);
    return { existingId };
  }

  /** Rejects a supplied destination `id` that disagrees with the destination owning the externalKey. */
  async assertDestinationIdentity(
    dest: CatalogImportDestination,
    keyOwnerId: string | null,
    adoptableId: string | null,
    executor: Executor = this.db,
  ): Promise<void> {
    await assertSuppliedId(executor, 'destination', dest, keyOwnerId, adoptableId);
  }

  /**
   * Import one destination atomically (row + tags + provenance).
   * Always creates as draft. Never silently overwrites without updateIfExists.
   * Pass `tx` to join an outer import transaction.
   */
  async importDestination(dest: CatalogImportDestination, outer?: Tx): Promise<ImportEntityResult> {
    if (outer) return this.importDestinationInTx(outer, dest);
    return this.db.transaction((tx) => this.importDestinationInTx(tx, dest));
  }

  private async importDestinationInTx(tx: Tx, dest: CatalogImportDestination): Promise<ImportEntityResult> {
      await activateContentWriteHelper(tx);
      const countries = await exec<{ code: string }>(
        tx,
        sql`select code from geo.countries where code = ${dest.countryCode.toUpperCase()} limit 1`,
      );
      if (!countries[0]) {
        throw AppException.validation(`Unknown country code: ${dest.countryCode}`);
      }

      let cityId: string | null = null;
      if (dest.citySlug) {
        const cities = await exec<{ id: string }>(
          tx,
          sql`
            select id from geo.cities
            where country_code = ${dest.countryCode.toUpperCase()}
              and slug = ${dest.citySlug}
            limit 1
          `,
        );
        if (!cities[0]) {
          throw AppException.validation(
            `Unknown city slug '${dest.citySlug}' for country ${dest.countryCode}`,
          );
        }
        cityId = String(cities[0].id);
      }

      const byKey = await exec<{ id: string; slug: string }>(
        tx,
        sql`
          select id, slug from catalog.destinations
          where external_key = ${dest.externalKey} limit 1
        `,
      );
      const bySlug = await exec<{ id: string; external_key: string | null }>(
        tx,
        sql`
          select id, external_key from catalog.destinations
          where slug = ${dest.slug} limit 1
        `,
      );

      if (bySlug[0] && byKey[0] && String(bySlug[0].id) !== String(byKey[0].id)) {
        throw AppException.validation(
          `Destination slug '${dest.slug}' conflicts with a different externalKey`,
        );
      }
      if (bySlug[0] && !byKey[0] && bySlug[0].external_key && bySlug[0].external_key !== dest.externalKey) {
        throw AppException.validation(
          `Destination slug '${dest.slug}' already exists with a different externalKey`,
        );
      }
      await assertSuppliedId(
        tx,
        'destination',
        dest,
        byKey[0] ? String(byKey[0].id) : null,
        bySlug[0] && !bySlug[0].external_key ? String(bySlug[0].id) : null,
      );

      let id: string;
      let action: ImportAction;

      if (byKey[0]) {
        if (!dest.updateIfExists) {
          return { id: String(byKey[0].id), action: 'skipped' };
        }
        id = String(byKey[0].id);
        await lockEntityForContentWrite(tx, 'destination', id);
        const protectedKeys = await listActiveProtectedFieldKeys(tx, 'destination', id);
        const before = await exec<{
          nameEn: string;
          nameAr: string;
          countryCode: string;
          cityId: string | null;
          summaryEn: string | null;
          summaryAr: string | null;
          shortDescriptionEn: string | null;
          shortDescriptionAr: string | null;
          latitude: number | null;
          longitude: number | null;
          timezone: string | null;
        }>(
          tx,
          sql`
            select
              name_en as "nameEn", name_ar as "nameAr", country_code as "countryCode",
              city_id as "cityId", summary_en as "summaryEn", summary_ar as "summaryAr",
              short_description_en as "shortDescriptionEn",
              short_description_ar as "shortDescriptionAr",
              latitude, longitude, timezone
            from catalog.destinations where id = ${id}::uuid
          `,
        );
        const prev = before[0];
        await tx.execute(sql`
          update catalog.destinations set
            name_en = case when ${protectedKeys.has('destination.name_en')} then name_en else ${dest.nameEn} end,
            name_ar = case when ${protectedKeys.has('destination.name_ar')} then name_ar else ${dest.nameAr} end,
            country_code = case
              when ${protectedKeys.has('destination.country_code')} then country_code
              else ${dest.countryCode.toUpperCase()} end,
            city_id = case
              when ${protectedKeys.has('destination.city_id')} then city_id
              when ${cityId !== null} then ${cityId}::uuid
              else city_id end,
            summary_en = case
              when ${protectedKeys.has('destination.summary_en')} then summary_en
              when ${dest.summaryEn !== undefined} then ${dest.summaryEn ?? null}
              else summary_en end,
            summary_ar = case
              when ${protectedKeys.has('destination.summary_ar')} then summary_ar
              when ${dest.summaryAr !== undefined} then ${dest.summaryAr ?? null}
              else summary_ar end,
            short_description_en = case
              when ${protectedKeys.has('destination.short_description_en')} then short_description_en
              when ${dest.shortDescriptionEn !== undefined} then ${dest.shortDescriptionEn ?? null}
              else short_description_en end,
            short_description_ar = case
              when ${protectedKeys.has('destination.short_description_ar')} then short_description_ar
              when ${dest.shortDescriptionAr !== undefined} then ${dest.shortDescriptionAr ?? null}
              else short_description_ar end,
            latitude = case
              when ${protectedKeys.has('destination.latitude')} then latitude
              when ${dest.latitude !== undefined} then ${dest.latitude ?? null}
              else latitude end,
            longitude = case
              when ${protectedKeys.has('destination.longitude')} then longitude
              when ${dest.longitude !== undefined} then ${dest.longitude ?? null}
              else longitude end,
            timezone = case
              when ${protectedKeys.has('destination.timezone')} then timezone
              when ${dest.timezone !== undefined} then ${dest.timezone ?? null}
              else timezone end,
            tags = case
              when ${dest.tags !== undefined} then ${textArray(dest.tags)}
              else tags end
          where id = ${id}::uuid
        `);
        const after = await exec<{
          nameEn: string;
          nameAr: string;
          countryCode: string;
          cityId: string | null;
          summaryEn: string | null;
          summaryAr: string | null;
          shortDescriptionEn: string | null;
          shortDescriptionAr: string | null;
          latitude: number | null;
          longitude: number | null;
          timezone: string | null;
        }>(
          tx,
          sql`
            select
              name_en as "nameEn", name_ar as "nameAr", country_code as "countryCode",
              city_id as "cityId", summary_en as "summaryEn", summary_ar as "summaryAr",
              short_description_en as "shortDescriptionEn",
              short_description_ar as "shortDescriptionAr",
              latitude, longitude, timezone
            from catalog.destinations where id = ${id}::uuid
          `,
        );
        const changed =
          !prev ||
          JSON.stringify(prev) !== JSON.stringify(after[0]) ||
          dest.tags !== undefined;
        if (changed) {
          await bumpContentRevisionAndStaleOpenRevisions(tx, 'destination', id);
          action = 'updated';
        } else {
          action = 'skipped';
        }
      } else if (bySlug[0] && !bySlug[0].external_key) {
        // Adopt legacy seed row lacking external_key when update requested
        if (!dest.updateIfExists) {
          throw AppException.validation(
            `Destination slug '${dest.slug}' already exists; set updateIfExists to adopt`,
          );
        }
        id = String(bySlug[0].id);
        await lockEntityForContentWrite(tx, 'destination', id);
        const protectedKeys = await listActiveProtectedFieldKeys(tx, 'destination', id);
        await tx.execute(sql`
          update catalog.destinations set
            external_key = ${dest.externalKey},
            name_en = case when ${protectedKeys.has('destination.name_en')} then name_en else ${dest.nameEn} end,
            name_ar = case when ${protectedKeys.has('destination.name_ar')} then name_ar else ${dest.nameAr} end,
            country_code = case
              when ${protectedKeys.has('destination.country_code')} then country_code
              else ${dest.countryCode.toUpperCase()} end,
            city_id = case
              when ${protectedKeys.has('destination.city_id')} then city_id
              else ${cityId}::uuid end,
            summary_en = case
              when ${protectedKeys.has('destination.summary_en')} then summary_en
              else ${dest.summaryEn ?? null} end,
            summary_ar = case
              when ${protectedKeys.has('destination.summary_ar')} then summary_ar
              else ${dest.summaryAr ?? null} end,
            short_description_en = case
              when ${protectedKeys.has('destination.short_description_en')} then short_description_en
              else ${dest.shortDescriptionEn ?? null} end,
            short_description_ar = case
              when ${protectedKeys.has('destination.short_description_ar')} then short_description_ar
              else ${dest.shortDescriptionAr ?? null} end,
            latitude = case
              when ${protectedKeys.has('destination.latitude')} then latitude
              else ${dest.latitude ?? null} end,
            longitude = case
              when ${protectedKeys.has('destination.longitude')} then longitude
              else ${dest.longitude ?? null} end,
            timezone = case
              when ${protectedKeys.has('destination.timezone')} then timezone
              else ${dest.timezone ?? null} end,
            tags = ${textArray(dest.tags)}
          where id = ${id}::uuid
        `);
        await bumpContentRevisionAndStaleOpenRevisions(tx, 'destination', id);
        action = 'updated';
      } else if (bySlug[0]) {
        throw AppException.validation(
          `Destination slug '${dest.slug}' already exists with a different externalKey`,
        );
      } else {
        const inserted = dest.id
          ? await exec<{ id: string }>(
              tx,
              sql`
                insert into catalog.destinations (
                  id, slug, name_en, name_ar, country_code, city_id,
                  summary_en, summary_ar, short_description_en, short_description_ar,
                  latitude, longitude, timezone, tags, external_key, lifecycle_status
                ) values (
                  ${dest.id}::uuid,
                  ${dest.slug},
                  ${dest.nameEn},
                  ${dest.nameAr},
                  ${dest.countryCode.toUpperCase()},
                  ${cityId},
                  ${dest.summaryEn ?? null},
                  ${dest.summaryAr ?? null},
                  ${dest.shortDescriptionEn ?? null},
                  ${dest.shortDescriptionAr ?? null},
                  ${dest.latitude ?? null},
                  ${dest.longitude ?? null},
                  ${dest.timezone ?? null},
                  ${textArray(dest.tags)},
                  ${dest.externalKey},
                  'draft'
                )
                returning id
              `,
            )
          : await exec<{ id: string }>(
              tx,
              sql`
                insert into catalog.destinations (
                  slug, name_en, name_ar, country_code, city_id,
                  summary_en, summary_ar, short_description_en, short_description_ar,
                  latitude, longitude, timezone, tags, external_key, lifecycle_status
                ) values (
                  ${dest.slug},
                  ${dest.nameEn},
                  ${dest.nameAr},
                  ${dest.countryCode.toUpperCase()},
                  ${cityId},
                  ${dest.summaryEn ?? null},
                  ${dest.summaryAr ?? null},
                  ${dest.shortDescriptionEn ?? null},
                  ${dest.shortDescriptionAr ?? null},
                  ${dest.latitude ?? null},
                  ${dest.longitude ?? null},
                  ${dest.timezone ?? null},
                  ${textArray(dest.tags)},
                  ${dest.externalKey},
                  'draft'
                )
                returning id
              `,
            );
        if (!inserted[0]?.id) {
          throw AppException.validation('Failed to insert destination');
        }
        id = String(inserted[0].id);
        action = 'created';
      }

      if (dest.tags?.length) {
        await linkDestinationTags(tx, id, dest.tags);
      }
      for (const source of dest.sources ?? []) {
        const sourceId = await ensureSource(tx, source);
        await linkEntitySource(tx, {
          entityType: 'destination',
          entityId: id,
          sourceId,
          collectedAt: source.collectedAt,
          notes: source.notes,
        });
      }

      return { id, action };
  }

  /**
   * Import one place atomically (row + details + tags + rating + provenance).
   * Pass `tx` to join an outer claim-owned apply transaction.
   */
  async importPlace(
    place: CatalogImportPlace,
    destinationId: string,
    tx?: Tx,
  ): Promise<ImportEntityResult> {
    if (tx) {
      return this.importPlaceInTx(tx, place, destinationId);
    }
    return this.db.transaction(async (inner) =>
      this.importPlaceInTx(inner, place, destinationId),
    );
  }

  private async importPlaceInTx(
    tx: Tx,
    place: CatalogImportPlace,
    destinationId: string,
  ): Promise<ImportEntityResult> {
      await activateContentWriteHelper(tx);
      const { existingId } = await this.resolvePlaceIdentity(place, destinationId, tx);

      let id: string;
      let action: ImportAction;

      let placeRowChanged = false;
      let protectedKeys = new Set<string>();

      if (existingId) {
        if (!place.updateIfExists) {
          return { id: existingId, action: 'skipped' };
        }
        id = existingId;
        await lockEntityForContentWrite(tx, 'place', id);
        protectedKeys = await listActiveProtectedFieldKeys(tx, 'place', id);
        const before = await exec<{
          nameEn: string;
          nameAr: string;
          subcategory: string;
          shortDescriptionEn: string | null;
          shortDescriptionAr: string | null;
          descriptionEn: string | null;
          descriptionAr: string | null;
          latitude: number | null;
          longitude: number | null;
          addressText: string | null;
          websiteUrl: string | null;
          contactPhone: string | null;
          contactEmail: string | null;
          priceLevel: number | null;
        }>(
          tx,
          sql`
            select
              name_en as "nameEn", name_ar as "nameAr", subcategory,
              short_description_en as "shortDescriptionEn",
              short_description_ar as "shortDescriptionAr",
              description_en as "descriptionEn", description_ar as "descriptionAr",
              latitude, longitude,
              address_text as "addressText", website_url as "websiteUrl",
              contact_phone as "contactPhone", contact_email as "contactEmail",
              price_level as "priceLevel"
            from catalog.places where id = ${id}::uuid
          `,
        );
        // Required fields always replace unless protected. Optional scalars: omitted → keep.
        await tx.execute(sql`
          update catalog.places set
            name_en = case when ${protectedKeys.has('place.name_en')} then name_en else ${place.nameEn} end,
            name_ar = case when ${protectedKeys.has('place.name_ar')} then name_ar else ${place.nameAr} end,
            subcategory = case when ${protectedKeys.has('place.subcategory')} then subcategory else ${place.subcategory} end,
            short_description_en = case
              when ${protectedKeys.has('place.short_description_en')} then short_description_en
              when ${place.shortDescriptionEn !== undefined} then ${place.shortDescriptionEn ?? null}
              else short_description_en end,
            short_description_ar = case
              when ${protectedKeys.has('place.short_description_ar')} then short_description_ar
              when ${place.shortDescriptionAr !== undefined} then ${place.shortDescriptionAr ?? null}
              else short_description_ar end,
            description_en = case
              when ${protectedKeys.has('place.description_en')} then description_en
              when ${place.descriptionEn !== undefined} then ${place.descriptionEn ?? null}
              else description_en end,
            description_ar = case
              when ${protectedKeys.has('place.description_ar')} then description_ar
              when ${place.descriptionAr !== undefined} then ${place.descriptionAr ?? null}
              else description_ar end,
            latitude = case
              when ${protectedKeys.has('place.latitude')} then latitude
              when ${place.latitude !== undefined} then ${place.latitude ?? null}
              else latitude end,
            longitude = case
              when ${protectedKeys.has('place.longitude')} then longitude
              when ${place.longitude !== undefined} then ${place.longitude ?? null}
              else longitude end,
            address_text = case
              when ${protectedKeys.has('place.address_text')} then address_text
              when ${place.addressText !== undefined} then ${place.addressText ?? null}
              else address_text end,
            website_url = case
              when ${protectedKeys.has('place.website_url')} then website_url
              when ${place.websiteUrl !== undefined} then ${place.websiteUrl ?? null}
              else website_url end,
            contact_phone = case
              when ${protectedKeys.has('place.contact_phone')} then contact_phone
              when ${place.contactPhone !== undefined} then ${place.contactPhone ?? null}
              else contact_phone end,
            contact_email = case
              when ${protectedKeys.has('place.contact_email')} then contact_email
              when ${place.contactEmail !== undefined} then ${place.contactEmail ?? null}
              else contact_email end,
            price_level = case
              when ${protectedKeys.has('place.price_level')} then price_level
              when ${place.priceLevel !== undefined} then ${place.priceLevel ?? null}
              else price_level end
          where id = ${id}::uuid
        `);
        const after = await exec<{
          nameEn: string;
          nameAr: string;
          subcategory: string;
          shortDescriptionEn: string | null;
          shortDescriptionAr: string | null;
          descriptionEn: string | null;
          descriptionAr: string | null;
          latitude: number | null;
          longitude: number | null;
          addressText: string | null;
          websiteUrl: string | null;
          contactPhone: string | null;
          contactEmail: string | null;
          priceLevel: number | null;
        }>(
          tx,
          sql`
            select
              name_en as "nameEn", name_ar as "nameAr", subcategory,
              short_description_en as "shortDescriptionEn",
              short_description_ar as "shortDescriptionAr",
              description_en as "descriptionEn", description_ar as "descriptionAr",
              latitude, longitude,
              address_text as "addressText", website_url as "websiteUrl",
              contact_phone as "contactPhone", contact_email as "contactEmail",
              price_level as "priceLevel"
            from catalog.places where id = ${id}::uuid
          `,
        );
        placeRowChanged = JSON.stringify(before[0]) !== JSON.stringify(after[0]);
        action = 'updated';
      } else {
        const inserted = await exec<{ id: string }>(
          tx,
          sql`
            insert into catalog.places (
              id, destination_id, category, subcategory, slug, name_en, name_ar,
              short_description_en, short_description_ar,
              description_en, description_ar,
              latitude, longitude, address_text, website_url,
              contact_phone, contact_email, price_level,
              external_key, lifecycle_status
            ) values (
              coalesce(${place.id ?? null}::uuid, gen_random_uuid()),
              ${destinationId}::uuid,
              ${place.category}::catalog.place_category,
              ${place.subcategory},
              ${place.slug},
              ${place.nameEn},
              ${place.nameAr},
              ${place.shortDescriptionEn ?? null},
              ${place.shortDescriptionAr ?? null},
              ${place.descriptionEn ?? null},
              ${place.descriptionAr ?? null},
              ${place.latitude ?? null},
              ${place.longitude ?? null},
              ${place.addressText ?? null},
              ${place.websiteUrl ?? null},
              ${place.contactPhone ?? null},
              ${place.contactEmail ?? null},
              ${place.priceLevel ?? null},
              ${place.externalKey},
              'draft'
            )
            returning id
          `,
        );
        if (!inserted[0]?.id) {
          throw AppException.validation('Failed to insert place');
        }
        id = String(inserted[0].id);
        action = 'created';
        placeRowChanged = true;
      }

      const detailsWrote =
        action === 'updated' || action === 'created'
          ? await upsertPlaceDetails(tx, id, place, protectedKeys)
          : false;
      let tagsOrSourcesWrote = false;
      if (place.tags?.length) {
        await linkPlaceTags(tx, id, place.tags);
        tagsOrSourcesWrote = true;
      }
      if (place.rating) {
        await upsertPlaceRating(tx, id, place);
        tagsOrSourcesWrote = true;
      }

      for (const source of place.sources ?? []) {
        const sourceId = await ensureSource(tx, source);
        await linkEntitySource(tx, {
          entityType: 'place',
          entityId: id,
          sourceId,
          collectedAt: source.collectedAt,
          notes: source.notes,
        });
        tagsOrSourcesWrote = true;
      }

      if (action === 'updated') {
        const contentChanged = placeRowChanged || detailsWrote || tagsOrSourcesWrote;
        if (contentChanged) {
          await bumpContentRevisionAndStaleOpenRevisions(tx, 'place', id);
        } else {
          action = 'skipped';
        }
      }

      return { id, action };
  }
}
