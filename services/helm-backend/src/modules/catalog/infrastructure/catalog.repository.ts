import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AppException } from '../../../common/errors/app.exception';
import type { LifecycleStatus } from '../domain/lifecycle';
import { LIFECYCLE_STATUSES } from '../domain/lifecycle';
import type { PlaceCategory } from '../domain/categories';
import {
  BALI_DESTINATION_SLUGS,
  BALI_IDENTITY_EXPORT_SCOPE,
  hostnameOf,
  uniqueSorted,
  type BaliCatalogIdentityExport,
} from '../domain/bali-catalog-identity-export';
import { CATALOG_MEDIA_BUCKET, PLACE_COVER_BUCKET } from '../../../infrastructure/ports/storage.port';
import {
  activateContentWriteHelper,
  bumpContentRevisionAndStaleOpenRevisions,
  DESTINATION_PARENT_HIERARCHY_LOCK_KEY,
  lockDestinationParentHierarchy as acquireDestinationParentHierarchyLock,
  lockEntityForContentWrite,
  type ContentWriteTx,
} from './content-write.helper';

export { DESTINATION_PARENT_HIERARCHY_LOCK_KEY };

type SqlExecutor = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

export type PlaceListFilters = {
  country?: string;
  city?: string;
  area?: string;
  /** Exact match on joined destination slug (`catalog.destinations.slug`). */
  destinationSlug?: string;
  category?: string;
  subcategory?: string;
  minRating?: number;
  priceLevel?: number;
  tags?: string[];
  featured?: boolean;
  q?: string;
  sort?: 'name' | 'rating' | 'updated';
  limit: number;
  offset: number;
  /** When true, only published (public). When false, staff sees all. */
  publicOnly: boolean;
};

export type DestinationListFilters = {
  country?: string;
  featured?: boolean;
  q?: string;
  lifecycleStatus?: LifecycleStatus;
  parentId?: string;
  topLevelOnly?: boolean;
  limit: number;
  offset: number;
  publicOnly: boolean;
};

const DESTINATION_ADMIN_COLUMNS = sql`
  d.id, d.slug, d.name_en as "nameEn", d.name_ar as "nameAr",
  d.short_description_en as "shortDescriptionEn",
  d.short_description_ar as "shortDescriptionAr",
  d.summary_en as "summaryEn", d.summary_ar as "summaryAr",
  d.description_en as "descriptionEn", d.description_ar as "descriptionAr",
  d.country_code as "countryCode", d.city_id as "cityId",
  d.parent_id as "parentId",
  d.timezone, d.latitude, d.longitude,
  d.address_text as "addressText", d.website_url as "websiteUrl",
  d.is_featured as "isFeatured", d.external_key as "externalKey",
  d.lifecycle_status as "lifecycleStatus",
  d.verified_by as "verifiedBy", d.verified_at as "verifiedAt",
  d.approved_by as "approvedBy", d.approved_at as "approvedAt",
  d.rejected_by as "rejectedBy", d.rejected_at as "rejectedAt",
  d.rejection_reason as "rejectionReason",
  d.archived_at as "archivedAt",
  d.published_at as "publishedAt",
  d.created_at as "createdAt", d.updated_at as "updatedAt"
`;

@Injectable()
export class CatalogRepository {
  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient) {}

  private requireDb(): DrizzleClient {
    if (!this.db) {
      throw AppException.validation('Catalog database is not configured (DATABASE_URL)');
    }
    return this.db;
  }

  async listDestinations(filters: DestinationListFilters) {
    const db = this.requireDb();
    const limit = Math.min(Math.max(filters.limit, 1), 100);
    const offset = Math.max(filters.offset, 0);
    const lifecycle = filters.lifecycleStatus ?? null;
    const parentId = filters.parentId ?? null;
    const topLevelOnly = filters.topLevelOnly === true;
    const where = sql`
      (
        ${filters.publicOnly} = false
        or (
          d.lifecycle_status = 'published'
          and catalog.destination_ancestry_is_public(d.id)
        )
      )
      and (${filters.country ?? null}::text is null or d.country_code = ${filters.country ?? null})
      and (${filters.featured ?? null}::boolean is null or d.is_featured = ${filters.featured ?? null})
      and (${lifecycle}::text is null or d.lifecycle_status = ${lifecycle}::catalog.lifecycle_status)
      and (${parentId}::uuid is null or d.parent_id = ${parentId}::uuid)
      and (${topLevelOnly} = false or d.parent_id is null)
      and (
        ${filters.q ?? null}::text is null
        or d.name_en ilike '%' || ${filters.q ?? null} || '%'
        or d.name_ar ilike '%' || ${filters.q ?? null} || '%'
        or d.slug ilike '%' || ${filters.q ?? null} || '%'
      )
    `;
    const rows = await db.execute(sql`
      select
        d.id, d.slug, d.name_en as "nameEn", d.name_ar as "nameAr",
        d.summary_en as "summaryEn", d.summary_ar as "summaryAr",
        d.country_code as "countryCode", d.city_id as "cityId",
        d.parent_id as "parentId",
        d.timezone, d.latitude, d.longitude, d.is_featured as "isFeatured",
        d.tags, d.lifecycle_status as "lifecycleStatus",
        d.published_at as "publishedAt", d.updated_at as "updatedAt"
      from catalog.destinations d
      where ${where}
      order by d.is_featured desc, d.slug asc
      limit ${limit} offset ${offset}
    `);
    const countRes = await db.execute(sql`
      select count(*)::int as c
      from catalog.destinations d
      where ${where}
    `);
    const total = Number((countRes as unknown as { c: number }[])[0]?.c ?? 0);
    return { items: rows as unknown as Record<string, unknown>[], total, limit, offset };
  }

  async getDestinationBySlug(slug: string, publicOnly: boolean) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        d.id, d.slug, d.name_en as "nameEn", d.name_ar as "nameAr",
        d.summary_en as "summaryEn", d.summary_ar as "summaryAr",
        d.description_en as "descriptionEn", d.description_ar as "descriptionAr",
        d.country_code as "countryCode", d.city_id as "cityId",
        d.timezone, d.latitude, d.longitude, d.is_featured as "isFeatured",
        d.tags, d.lifecycle_status as "lifecycleStatus",
        d.verified_by as "verifiedBy", d.approved_by as "approvedBy",
        d.rejection_reason as "rejectionReason",
        d.published_at as "publishedAt", d.updated_at as "updatedAt"
      from catalog.destinations d
      where d.slug = ${slug}
        and (
          ${publicOnly} = false
          or (
            d.lifecycle_status = 'published'
            and catalog.destination_ancestry_is_public(d.id)
          )
        )
      limit 1
    `);
    const list = rows as unknown as Record<string, unknown>[];
    return list[0] ?? null;
  }

  async listPlaces(filters: PlaceListFilters) {
    const db = this.requireDb();
    const limit = Math.min(Math.max(filters.limit, 1), 100);
    const offset = Math.max(filters.offset, 0);
    const tag = filters.tags?.[0] ?? null;

    const orderSql =
      filters.sort === 'rating'
        ? sql`p.rating_value desc nulls last, p.slug asc`
        : filters.sort === 'updated'
          ? sql`p.updated_at desc, p.slug asc`
          : sql`p.name_en asc, p.slug asc`;

    const rows = await db.execute(sql`
      select
        p.id, p.slug, p.name_en as "nameEn", p.name_ar as "nameAr",
        p.category, p.subcategory,
        p.short_description_en as "shortDescriptionEn",
        p.short_description_ar as "shortDescriptionAr",
        p.destination_id as "destinationId",
        p.city_id as "cityId", p.area_id as "areaId",
        p.latitude, p.longitude, p.address_text as "addressText",
        p.website_url as "websiteUrl",
        p.price_level as "priceLevel",
        p.rating_value as "ratingValue",
        p.rating_scale as "ratingScale",
        p.rating_source as "ratingSource",
        p.review_count as "reviewCount",
        p.rating_observed_at as "ratingObservedAt",
        p.is_featured as "isFeatured",
        p.lifecycle_status as "lifecycleStatus",
        p.updated_at as "updatedAt",
        d.slug as "destinationSlug",
        d.country_code as "countryCode",
        coalesce((
          select json_agg(distinct cat.category order by cat.category)
          from (
            select c.category from catalog.place_dining_categories c where c.place_id = p.id
            union all
            select nc.category from catalog.place_nightlife_categories nc where nc.place_id = p.id
            union all
            select ec.category
            from catalog.experiences e
            join catalog.experience_curation_categories ec on ec.experience_id = e.id
            where e.venue_place_id = p.id
          ) cat
        ), '[]'::json) as "curationCategories"
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      left join geo.cities c on c.id = p.city_id
      left join geo.areas a on a.id = p.area_id
      where
        (
          ${filters.publicOnly} = false
          or (
            p.lifecycle_status = 'published'
            and catalog.destination_ancestry_is_public(p.destination_id)
          )
        )
        and (${filters.country ?? null}::text is null or d.country_code = ${filters.country ?? null})
        and (${filters.city ?? null}::text is null or c.slug = ${filters.city ?? null})
        and (${filters.area ?? null}::text is null or a.slug = ${filters.area ?? null})
        and (
          ${filters.destinationSlug ?? null}::text is null
          or d.slug = ${filters.destinationSlug ?? null}
        )
        and (${filters.category ?? null}::text is null or p.category::text = ${filters.category ?? null})
        and (${filters.subcategory ?? null}::text is null or p.subcategory = ${filters.subcategory ?? null})
        and (${filters.minRating ?? null}::numeric is null or p.rating_value >= ${filters.minRating ?? null})
        and (${filters.priceLevel ?? null}::int is null or p.price_level = ${filters.priceLevel ?? null})
        and (${filters.featured ?? null}::boolean is null or p.is_featured = ${filters.featured ?? null})
        and (
          ${tag}::text is null
          or exists (
            select 1 from catalog.place_tags pt
            join catalog.tags t on t.id = pt.tag_id
            where pt.place_id = p.id and t.slug = ${tag}
          )
        )
        and (
          ${filters.q ?? null}::text is null
          or p.name_en ilike '%' || ${filters.q ?? null} || '%'
          or p.name_ar ilike '%' || ${filters.q ?? null} || '%'
          or p.slug ilike '%' || ${filters.q ?? null} || '%'
        )
      order by ${orderSql}
      limit ${limit} offset ${offset}
    `);

    const countRes = await db.execute(sql`
      select count(*)::int as c
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      left join geo.cities c on c.id = p.city_id
      left join geo.areas a on a.id = p.area_id
      where
        (
          ${filters.publicOnly} = false
          or (
            p.lifecycle_status = 'published'
            and catalog.destination_ancestry_is_public(p.destination_id)
          )
        )
        and (${filters.country ?? null}::text is null or d.country_code = ${filters.country ?? null})
        and (${filters.city ?? null}::text is null or c.slug = ${filters.city ?? null})
        and (${filters.area ?? null}::text is null or a.slug = ${filters.area ?? null})
        and (
          ${filters.destinationSlug ?? null}::text is null
          or d.slug = ${filters.destinationSlug ?? null}
        )
        and (${filters.category ?? null}::text is null or p.category::text = ${filters.category ?? null})
        and (${filters.subcategory ?? null}::text is null or p.subcategory = ${filters.subcategory ?? null})
        and (${filters.minRating ?? null}::numeric is null or p.rating_value >= ${filters.minRating ?? null})
        and (${filters.priceLevel ?? null}::int is null or p.price_level = ${filters.priceLevel ?? null})
        and (${filters.featured ?? null}::boolean is null or p.is_featured = ${filters.featured ?? null})
        and (
          ${tag}::text is null
          or exists (
            select 1 from catalog.place_tags pt
            join catalog.tags t on t.id = pt.tag_id
            where pt.place_id = p.id and t.slug = ${tag}
          )
        )
        and (
          ${filters.q ?? null}::text is null
          or p.name_en ilike '%' || ${filters.q ?? null} || '%'
          or p.name_ar ilike '%' || ${filters.q ?? null} || '%'
          or p.slug ilike '%' || ${filters.q ?? null} || '%'
        )
    `);
    const total = Number((countRes as unknown as { c: number }[])[0]?.c ?? 0);
    return { items: rows as unknown as Record<string, unknown>[], total, limit, offset };
  }

  async getPlaceBySlug(slug: string, publicOnly: boolean) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        p.id, p.slug, p.name_en as "nameEn", p.name_ar as "nameAr",
        p.category, p.subcategory,
        p.short_description_en as "shortDescriptionEn",
        p.short_description_ar as "shortDescriptionAr",
        p.description_en as "descriptionEn",
        p.description_ar as "descriptionAr",
        p.destination_id as "destinationId",
        p.city_id as "cityId", p.area_id as "areaId",
        p.latitude, p.longitude, p.address_text as "addressText",
        p.contact_phone as "contactPhone",
        p.contact_email as "contactEmail",
        p.website_url as "websiteUrl",
        p.price_level as "priceLevel",
        p.rating_value as "ratingValue",
        p.rating_scale as "ratingScale",
        p.rating_source as "ratingSource",
        p.review_count as "reviewCount",
        p.rating_observed_at as "ratingObservedAt",
        p.is_featured as "isFeatured",
        p.lifecycle_status as "lifecycleStatus",
        p.verified_by as "verifiedBy",
        p.approved_by as "approvedBy",
        p.rejection_reason as "rejectionReason",
        p.external_key as "externalKey",
        p.published_at as "publishedAt",
        p.updated_at as "updatedAt",
        d.slug as "destinationSlug",
        d.country_code as "countryCode"
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where p.slug = ${slug}
        and (
          ${publicOnly} = false
          or (
            p.lifecycle_status = 'published'
            and catalog.destination_ancestry_is_public(p.destination_id)
          )
        )
      limit 1
    `);
    const list = rows as unknown as Record<string, unknown>[];
    return list[0] ?? null;
  }

  async listPublicMediaForPlace(placeId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        m.id, m.storage_bucket as "storageBucket", m.storage_path as "storagePath",
        m.alt_text_en as "altTextEn", m.alt_text_ar as "altTextAr",
        m.attribution, pm.sort_order as "sortOrder", pm.is_cover as "isCover"
      from catalog.place_media pm
      join catalog.media_assets m on m.id = pm.media_id
      where pm.place_id = ${placeId}::uuid
        and pm.is_active = true
        and m.is_active = true
        and m.is_public = true
        and m.storage_bucket <> ${PLACE_COVER_BUCKET}
      order by pm.is_cover desc, pm.sort_order asc, m.created_at asc
    `);
    return rows as unknown as Record<string, unknown>[];
  }

  async listPublicTagsForPlace(placeId: string): Promise<string[]> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select t.slug
      from catalog.place_tags pt
      join catalog.tags t on t.id = pt.tag_id
      where pt.place_id = ${placeId}::uuid
        and t.is_active = true
      order by t.slug asc
    `);
    return (rows as unknown as { slug: string }[]).map((r) => r.slug);
  }

  /**
   * Public category-specific detail for a place. Returns null when no detail row exists.
   * Never includes staff-only / provenance fields.
   */
  async getPublicPlaceDetails(
    placeId: string,
    category: string,
  ): Promise<Record<string, unknown> | null> {
    const db = this.requireDb();
    const diningCategories = new Set(['restaurant', 'cafe', 'bar', 'beach_club']);

    if (category === 'accommodation') {
      const rows = await db.execute(sql`
        select
          'accommodation' as type,
          accommodation_type as "accommodationType",
          star_rating as "starRating",
          amenities,
          room_features as "roomFeatures",
          check_in_time as "checkInTime",
          check_out_time as "checkOutTime"
        from catalog.place_accommodation_details
        where place_id = ${placeId}::uuid
        limit 1
      `);
      return (rows as unknown as Record<string, unknown>[])[0] ?? null;
    }

    if (diningCategories.has(category)) {
      const rows = await db.execute(sql`
        select
          'dining' as type,
          d.cuisine_types as "cuisineTypes",
          d.meal_types as "mealTypes",
          d.dietary_options as "dietaryOptions",
          d.opening_hours as "openingHours",
          d.venue_kind as "venueKind",
          d.best_visit_time as "bestVisitTime",
          d.menu_url as "menuUrl",
          d.google_maps_url as "googleMapsUrl",
          d.instagram_url as "instagramUrl",
          d.light_meal_minor as "lightMealMinor",
          d.standard_meal_minor as "standardMealMinor",
          d.premium_meal_minor as "premiumMealMinor",
          d.meal_currency as "mealCurrency",
          d.reservation_recommended as "reservationRecommended",
          case
            when d.halal_status in ('halal', 'not_halal') then d.halal_status
            else null
          end as "halalStatus",
          d.recommended_order as "recommendedOrder",
          d.image_urls as "imageUrls",
          coalesce((
            select json_agg(c.category order by c.category)
            from catalog.place_dining_categories c
            where c.place_id = d.place_id
          ), '[]'::json) as "curationCategories",
          coalesce((
            select json_agg(json_build_object(
              'name', i.name,
              'kind', i.kind,
              'priceMinMinor', i.price_min_minor,
              'priceMaxMinor', i.price_max_minor,
              'currency', i.currency
            ) order by i.sort_order)
            from catalog.place_dining_items i
            where i.place_id = d.place_id
          ), '[]'::json) as items
        from catalog.place_dining_details d
        where d.place_id = ${placeId}::uuid
        limit 1
      `);
      return (rows as unknown as Record<string, unknown>[])[0] ?? null;
    }

    if (category === 'attraction') {
      const rows = await db.execute(sql`
        select
          'attraction' as type,
          attraction_type as "attractionType",
          typical_duration_minutes as "typicalDurationMinutes",
          booking_required as "bookingRequired",
          suitable_for as "suitableFor",
          seasonal_notes as "seasonalNotes"
        from catalog.place_attraction_details
        where place_id = ${placeId}::uuid
        limit 1
      `);
      return (rows as unknown as Record<string, unknown>[])[0] ?? null;
    }

    if (category === 'activity') {
      const rows = await db.execute(sql`
        select
          'activity' as type,
          activity_type as "activityType",
          typical_duration_minutes as "typicalDurationMinutes",
          booking_required as "bookingRequired",
          suitable_for as "suitableFor",
          seasonal_availability as "seasonalAvailability"
        from catalog.place_activity_details
        where place_id = ${placeId}::uuid
        limit 1
      `);
      return (rows as unknown as Record<string, unknown>[])[0] ?? null;
    }

    if (category === 'nightlife') {
      const rows = await db.execute(sql`
        select
          'nightlife' as type,
          venue_type as "venueType",
          music_genres as "musicGenres",
          age_restriction as "ageRestriction",
          event_notes as "eventNotes"
        from catalog.place_nightlife_details
        where place_id = ${placeId}::uuid
        limit 1
      `);
      const row = (rows as unknown as Record<string, unknown>[])[0];
      if (!row) return null;
      // age_restriction_verified is staff-only — never selected
      return row;
    }

    if (category === 'transport') {
      const rows = await db.execute(sql`
        select
          'transport' as type,
          transport_type as "transportType",
          service_notes as "serviceNotes"
        from catalog.place_transport_details
        where place_id = ${placeId}::uuid
        limit 1
      `);
      return (rows as unknown as Record<string, unknown>[])[0] ?? null;
    }

    return null;
  }

  async listTags(activeOnly: boolean) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select id, slug, name_en as "nameEn", name_ar as "nameAr",
             category::text as category, is_active as "isActive"
      from catalog.tags
      where (${activeOnly} = false or is_active = true)
      order by slug asc
    `);
    return rows as unknown as Record<string, unknown>[];
  }

  async createPlace(input: {
    destinationId: string;
    category: PlaceCategory;
    subcategory: string;
    slug: string;
    nameEn: string;
    nameAr: string;
    shortDescriptionEn?: string;
    descriptionEn?: string;
    externalKey?: string;
    actorId: string;
  }) {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      await activateContentWriteHelper(tx);
      const rows = await tx.execute(sql`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar,
          short_description_en, description_en, external_key, lifecycle_status
        ) values (
          ${input.destinationId}::uuid,
          ${input.category}::catalog.place_category,
          ${input.subcategory},
          ${input.slug},
          ${input.nameEn},
          ${input.nameAr},
          ${input.shortDescriptionEn ?? null},
          ${input.descriptionEn ?? null},
          ${input.externalKey ?? null},
          'draft'
        )
        returning id, slug, lifecycle_status as "lifecycleStatus"
      `);
      return (rows as unknown as Record<string, unknown>[])[0];
    });
  }

  async getPlaceLifecycle(id: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select id, lifecycle_status as "lifecycleStatus", slug, name_en as "nameEn", category
      from catalog.places where id = ${id}::uuid
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  /** Snapshot used by diningPublishReadiness before publishing restaurant/cafe places. */
  async getDiningPublishSnapshot(placeId: string): Promise<{
    latitude: number | null;
    longitude: number | null;
    openingHours: unknown;
    sourceUrls: string[];
    googleRating: number | null;
    ratingSourced: boolean;
  } | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        p.latitude,
        p.longitude,
        d.opening_hours as "openingHours",
        p.rating_value as "ratingValue",
        (
          select coalesce(array_agg(distinct s.url) filter (where s.url is not null and length(trim(s.url)) > 0), '{}')
          from catalog.entity_sources es
          join catalog.sources s on s.id = es.source_id
          where es.entity_type = 'place' and es.entity_id = p.id
        ) as "sourceUrls"
      from catalog.places p
      left join catalog.place_dining_details d on d.place_id = p.id
      where p.id = ${placeId}::uuid
      limit 1
    `);
    const row = (rows as unknown as Array<Record<string, unknown>>)[0];
    if (!row) return null;
    const sourceUrls = Array.isArray(row.sourceUrls)
      ? row.sourceUrls.map(String).filter((url) => url.length > 0)
      : [];
    const rating =
      row.ratingValue === null || row.ratingValue === undefined ? null : Number(row.ratingValue);
    return {
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      openingHours: row.openingHours ?? null,
      sourceUrls,
      googleRating: Number.isFinite(rating as number) ? (rating as number) : null,
      ratingSourced: Number.isFinite(rating as number) && sourceUrls.length > 0,
    };
  }

  /** Snapshot used by nightlifePublishReadiness before publishing nightlife places. */
  async getNightlifePublishSnapshot(placeId: string): Promise<{
    latitude: number | null;
    longitude: number | null;
    openingHours: unknown;
    eventDependentHours: boolean;
    sourceUrls: string[];
    googleRating: number | null;
    ratingSourced: boolean;
  } | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        p.latitude,
        p.longitude,
        n.opening_hours as "openingHours",
        coalesce(n.event_dependent_hours, false) as "eventDependentHours",
        p.rating_value as "ratingValue",
        (
          select coalesce(array_agg(distinct s.url) filter (where s.url is not null and length(trim(s.url)) > 0), '{}')
          from catalog.entity_sources es
          join catalog.sources s on s.id = es.source_id
          where es.entity_type = 'place' and es.entity_id = p.id
        ) as "sourceUrls"
      from catalog.places p
      left join catalog.place_nightlife_details n on n.place_id = p.id
      where p.id = ${placeId}::uuid
      limit 1
    `);
    const row = (rows as unknown as Array<Record<string, unknown>>)[0];
    if (!row) return null;
    const sourceUrls = Array.isArray(row.sourceUrls)
      ? row.sourceUrls.map(String).filter((url) => url.length > 0)
      : [];
    const rating =
      row.ratingValue === null || row.ratingValue === undefined ? null : Number(row.ratingValue);
    return {
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      openingHours: row.openingHours ?? null,
      eventDependentHours: Boolean(row.eventDependentHours),
      sourceUrls,
      googleRating: Number.isFinite(rating as number) ? (rating as number) : null,
      ratingSourced: Number.isFinite(rating as number) && sourceUrls.length > 0,
    };
  }

  /** Snapshot used by activityPublishReadiness before publishing experiences. */
  async getActivityPublishSnapshot(experienceId: string): Promise<{
    latitude: number | null;
    longitude: number | null;
    areaId: string | null;
    openingHours: unknown;
    durationMinutes: number | null;
    sourceUrls: string[];
    isClosed: boolean;
    hasBookableOrFreeEntry: boolean;
  } | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        v.latitude,
        v.longitude,
        v.area_id as "areaId",
        prof.opening_hours as "openingHours",
        prof.duration_minutes as "durationMinutes",
        coalesce(prof.is_closed, false) as "isClosed",
        prof.activity_kind as "activityKind",
        exists (
          select 1 from pricing.offers o
          where o.experience_id = e.id and o.is_active = true
        ) as "hasActiveOffer",
        exists (
          select 1
          from pricing.offers o
          join pricing.offer_rate_versions rv on rv.offer_id = o.id
          where o.experience_id = e.id and o.is_active = true
            and rv.verification_status is distinct from 'rejected'
            and (
              rv.amount_kind = 'explicit_free'
              or (rv.amount_kind = 'supplier_provided' and rv.amount is not null)
            )
        ) as "hasPricedOrFreeOffer",
        (
          select coalesce(array_agg(distinct s.url) filter (where s.url is not null and length(trim(s.url)) > 0), '{}')
          from catalog.entity_sources es
          join catalog.sources s on s.id = es.source_id
          where (es.entity_type = 'experience' and es.entity_id = e.id)
             or (es.entity_type = 'place' and es.entity_id = v.id)
        ) as "sourceUrls"
      from catalog.experiences e
      join catalog.places v on v.id = e.venue_place_id
      left join catalog.experience_profiles prof on prof.experience_id = e.id
      where e.id = ${experienceId}::uuid
      limit 1
    `);
    const row = (rows as unknown as Array<Record<string, unknown>>)[0];
    if (!row) return null;
    const sourceUrls = Array.isArray(row.sourceUrls)
      ? row.sourceUrls.map(String).filter((url) => url.length > 0)
      : [];
    const freeAttractionNoOffer =
      String(row.activityKind ?? '') === 'free_attraction' && row.hasActiveOffer !== true;
    return {
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      areaId: row.areaId ? String(row.areaId) : null,
      openingHours: row.openingHours ?? null,
      durationMinutes:
        row.durationMinutes == null ? null : Number(row.durationMinutes),
      sourceUrls,
      isClosed: row.isClosed === true,
      hasBookableOrFreeEntry: row.hasPricedOrFreeOffer === true || freeAttractionNoOffer,
    };
  }

  async getPlaceById(id: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        p.id, p.slug, p.name_en as "nameEn", p.name_ar as "nameAr",
        p.category, p.subcategory,
        p.short_description_en as "shortDescriptionEn",
        p.short_description_ar as "shortDescriptionAr",
        p.description_en as "descriptionEn",
        p.description_ar as "descriptionAr",
        p.destination_id as "destinationId",
        p.city_id as "cityId", p.area_id as "areaId",
        p.latitude, p.longitude, p.address_text as "addressText",
        p.website_url as "websiteUrl",
        p.price_level as "priceLevel",
        p.rating_value as "ratingValue",
        p.rating_scale as "ratingScale",
        p.rating_source as "ratingSource",
        p.review_count as "reviewCount",
        p.rating_observed_at as "ratingObservedAt",
        p.is_featured as "isFeatured",
        p.lifecycle_status as "lifecycleStatus",
        p.verified_by as "verifiedBy",
        p.approved_by as "approvedBy",
        p.rejection_reason as "rejectionReason",
        p.external_key as "externalKey",
        p.published_at as "publishedAt",
        p.updated_at as "updatedAt",
        d.slug as "destinationSlug",
        d.country_code as "countryCode"
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where p.id = ${id}::uuid
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  async listPlaceMedia(placeId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        m.id, m.storage_bucket as "storageBucket", m.storage_path as "storagePath",
        m.alt_text_en as "altTextEn", m.alt_text_ar as "altTextAr",
        m.attribution, pm.sort_order as "sortOrder", pm.is_cover as "isCover"
      from catalog.place_media pm
      join catalog.media_assets m on m.id = pm.media_id
      where pm.place_id = ${placeId}::uuid
        and pm.is_active = true
        and m.is_active = true
      order by pm.is_cover desc, pm.sort_order asc, m.created_at asc
    `);
    return rows as unknown as Record<string, unknown>[];
  }

  async transitionPlace(input: {
    id: string;
    from: LifecycleStatus;
    to: LifecycleStatus;
    actorId: string;
    rejectionReason?: string;
  }) {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select lifecycle_status as "lifecycleStatus", content_revision as "contentRevision"
        from catalog.places
        where id = ${input.id}::uuid
        for update
      `);
      const current = (locked as unknown as { lifecycleStatus: string; contentRevision: number }[])[0];
      if (!current) return null;
      if (current.lifecycleStatus !== input.from) return null;

      if (input.to === 'published') {
        await this.assertEnrichmentRightsForPublication(tx, input.id);
      }

      const beforeRevision = Number(current.contentRevision);
      const rows = await tx.execute(sql`
        update catalog.places set
          lifecycle_status = ${input.to}::catalog.lifecycle_status,
          verified_by = case when ${input.to} = 'verified' then ${input.actorId}::uuid else verified_by end,
          verified_at = case when ${input.to} = 'verified' then now() else verified_at end,
          approved_by = case when ${input.to} = 'approved' then ${input.actorId}::uuid else approved_by end,
          approved_at = case when ${input.to} = 'approved' then now() else approved_at end,
          rejected_by = case when ${input.to} = 'rejected' then ${input.actorId}::uuid else rejected_by end,
          rejected_at = case when ${input.to} = 'rejected' then now() else rejected_at end,
          rejection_reason = case
            when ${input.to} = 'rejected' then ${input.rejectionReason ?? null}
            else rejection_reason
          end,
          archived_at = case when ${input.to} = 'archived' then now() else archived_at end,
          published_at = case
            when ${input.to} = 'published' then coalesce(published_at, now())
            else published_at
          end
        where id = ${input.id}::uuid
          and lifecycle_status = ${input.from}::catalog.lifecycle_status
        returning id, slug, lifecycle_status as "lifecycleStatus", content_revision as "contentRevision"
      `);
      const updated = (rows as unknown as Record<string, unknown>[])[0];
      if (updated && Number(updated.contentRevision) !== beforeRevision) {
        throw AppException.conflict('Lifecycle transition must not bump content_revision');
      }
      return updated ?? null;
    });
  }

  /**
   * Block first public visibility only when enrichment-applied values still
   * remain on the place and the permissions cited by those fields are no
   * longer traveler-safe. Review-context-only excerpts are ignored.
   * Place row is already locked; cited permissions lock in stable ID order.
   */
  private async assertEnrichmentRightsForPublication(
    tx: Parameters<Parameters<DrizzleClient['transaction']>[0]>[0],
    placeId: string,
  ): Promise<void> {
    const placeRows = (await tx.execute(sql`
      select
        name_en as "nameEn",
        short_description_en as "shortDescriptionEn",
        short_description_ar as "shortDescriptionAr",
        description_en as "descriptionEn",
        description_ar as "descriptionAr",
        address_text as "addressText",
        website_url as "websiteUrl",
        contact_phone as "contactPhone",
        contact_email as "contactEmail",
        subcategory,
        price_level as "priceLevel",
        latitude,
        longitude
      from catalog.places
      where id = ${placeId}::uuid
    `)) as unknown as Array<Record<string, unknown>>;
    const place = placeRows[0];
    if (!place) return;

    const appliedJobs = (await tx.execute(sql`
      select
        j.id as "jobId",
        r.id as "revisionId",
        r.applied_result as "appliedResult"
      from catalog.enrichment_jobs j
      join catalog.entity_revisions r
        on r.id = j.outcome_revision_id
       and r.status = 'approved'
      where j.entity_type = 'place'
        and j.entity_id = ${placeId}::uuid
    `)) as unknown as Array<{
      jobId: string;
      revisionId: string;
      appliedResult: Record<string, unknown> | null;
    }>;

    if (appliedJobs.length === 0) return;

    const fieldMap: Record<string, string> = {
      'place.name_en': 'nameEn',
      'place.subcategory': 'subcategory',
      'place.short_description_en': 'shortDescriptionEn',
      'place.short_description_ar': 'shortDescriptionAr',
      'place.description_en': 'descriptionEn',
      'place.description_ar': 'descriptionAr',
      'place.address_text': 'addressText',
      'place.website_url': 'websiteUrl',
      'place.contact_phone': 'contactPhone',
      'place.contact_email': 'contactEmail',
      'place.price_level': 'priceLevel',
      'place.latitude': 'latitude',
      'place.longitude': 'longitude',
    };

    const unwrapApplied = (raw: unknown): unknown => {
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'value' in (raw as object)) {
        return (raw as { value: unknown }).value;
      }
      return raw;
    };
    const sameValue = (current: unknown, applied: unknown): boolean => {
      if (current === null || current === undefined) return false;
      if (applied === null || applied === undefined) return false;
      if (typeof current === 'number' || typeof applied === 'number') {
        return Number(current) === Number(applied);
      }
      return String(current).trim() === String(applied).trim();
    };

    // Remaining enrichment-backed fields → require durable citation links.
    const remainingFields: Array<{ revisionId: string; fieldKey: string }> = [];
    for (const job of appliedJobs) {
      const applied = job.appliedResult;
      const fields =
        applied && typeof applied === 'object' && applied.fields && typeof applied.fields === 'object'
          ? (applied.fields as Record<string, unknown>)
          : {};
      for (const [key, raw] of Object.entries(fields)) {
        const placeKey = fieldMap[key];
        if (!placeKey) continue;
        const appliedValue = unwrapApplied(raw);
        if (sameValue(place[placeKey], appliedValue)) {
          remainingFields.push({ revisionId: String(job.revisionId), fieldKey: key });
        }
      }
    }

    if (remainingFields.length === 0) return;

    const citedPermissionIds = new Set<string>();
    for (const remaining of remainingFields) {
      const citationRows = (await tx.execute(sql`
        select
          c.permission_id as "permissionId",
          c.permission_version as "citedPermissionVersion"
        from catalog.field_evidence fe
        join catalog.enrichment_field_citations c
          on c.field_evidence_id = fe.id
        where fe.revision_id = ${remaining.revisionId}::uuid
          and fe.field_key = ${remaining.fieldKey}
      `)) as unknown as Array<{
        permissionId: string;
        citedPermissionVersion: number;
      }>;

      if (citationRows.length === 0) {
        throw AppException.conflict(
          `Cannot publish: enrichment-derived field ${remaining.fieldKey} remains on the place without durable source citation links`,
        );
      }
      for (const c of citationRows) {
        citedPermissionIds.add(String(c.permissionId));
      }
    }

    const permissionIdList = [...citedPermissionIds].sort();
    if (permissionIdList.length === 0) return;

    // Lock only field-cited permissions, in stable ID order (entity already locked).
    const locked = (await tx.execute(sql`
      select p.id as "permissionId"
      from catalog.source_permission_records p
      where p.id in (${sql.join(
        permissionIdList.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
      order by p.id asc
      for update of p
    `)) as unknown as Array<{ permissionId: string }>;

    if (locked.length !== permissionIdList.length) {
      throw AppException.conflict(
        'Cannot publish: enrichment field citation permission rows could not be locked',
      );
    }

    // Validate each remaining field against the exact cited permission versions.
    const now = Date.now();
    for (const remaining of remainingFields) {
      const fieldCitations = (await tx.execute(sql`
        select
          c.permission_id as "permissionId",
          c.permission_version as "citedPermissionVersion",
          p.revoked_at as "revokedAt",
          p.allow_traveler_display as "allowTravelerDisplay",
          p.allow_retain as "allowRetain",
          p.valid_from as "validFrom",
          p.valid_until as "validUntil",
          p.retention_until as "retentionUntil",
          p.permission_version as "currentPermissionVersion"
        from catalog.field_evidence fe
        join catalog.enrichment_field_citations c on c.field_evidence_id = fe.id
        join catalog.source_permission_records p on p.id = c.permission_id
        where fe.revision_id = ${remaining.revisionId}::uuid
          and fe.field_key = ${remaining.fieldKey}
        order by p.id asc
      `)) as unknown as Array<{
        permissionId: string;
        citedPermissionVersion: number;
        revokedAt: unknown;
        allowTravelerDisplay: boolean;
        allowRetain: boolean;
        validFrom: unknown;
        validUntil: unknown;
        retentionUntil: unknown;
        currentPermissionVersion: number;
      }>;

      if (fieldCitations.length === 0) {
        throw AppException.conflict(
          `Cannot publish: enrichment-derived field ${remaining.fieldKey} remains on the place without durable source citation links`,
        );
      }

      for (const row of fieldCitations) {
        if (row.revokedAt) {
          throw AppException.conflict(
            'Cannot publish: enrichment source permission was revoked while enrichment-derived values remain on the place',
          );
        }
        if (!row.allowRetain) {
          throw AppException.conflict(
            'Cannot publish: enrichment source retention withdrawn while enrichment-derived values remain on the place',
          );
        }
        if (!row.allowTravelerDisplay) {
          throw AppException.conflict(
            'Cannot publish: enrichment source lacks traveler display rights for values still on the place',
          );
        }
        if (row.validFrom && new Date(String(row.validFrom)).getTime() > now) {
          throw AppException.conflict(
            'Cannot publish: enrichment source permission is not yet valid while enrichment-derived values remain on the place',
          );
        }
        if (row.validUntil && new Date(String(row.validUntil)).getTime() <= now) {
          throw AppException.conflict(
            'Cannot publish: enrichment source permission expired while enrichment-derived values remain on the place',
          );
        }
        if (row.retentionUntil && new Date(String(row.retentionUntil)).getTime() <= now) {
          throw AppException.conflict(
            'Cannot publish: enrichment source retention elapsed while enrichment-derived values remain on the place',
          );
        }
        if (Number(row.currentPermissionVersion) !== Number(row.citedPermissionVersion)) {
          throw AppException.conflict(
            'Cannot publish: enrichment source permission version changed while enrichment-derived values remain on the place',
          );
        }
      }
    }
  }

  async findPlaceByExternalKey(externalKey: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select id, slug, lifecycle_status as "lifecycleStatus", external_key as "externalKey"
      from catalog.places where external_key = ${externalKey}
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  async findDestinationBySlug(slug: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select id, slug, lifecycle_status as "lifecycleStatus"
      from catalog.destinations where slug = ${slug} limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  async insertImportRun(input: {
    actorUserId: string;
    dryRun: boolean;
    status: string;
    sourceLabel?: string;
    summary: Record<string, unknown>;
    errorReport: unknown[];
  }) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      insert into catalog.import_runs (
        actor_user_id, dry_run, status, source_label, summary, error_report
      ) values (
        ${input.actorUserId}::uuid,
        ${input.dryRun},
        ${input.status},
        ${input.sourceLabel ?? null},
        ${JSON.stringify(input.summary)}::jsonb,
        ${JSON.stringify(input.errorReport)}::jsonb
      )
      returning id, created_at as "createdAt"
    `);
    return (rows as unknown as Record<string, unknown>[])[0];
  }

  async listImportRuns(input: {
    status?: string;
    dryRun?: boolean;
    sourceLabel?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: Record<string, unknown>[]; total: number }> {
    const db = this.requireDb();
    const statusFilter =
      input.status != null
        ? sql`and status = ${input.status}`
        : sql``;
    const dryRunFilter =
      input.dryRun != null ? sql`and dry_run = ${input.dryRun}` : sql``;
    const sourceFilter =
      input.sourceLabel != null && input.sourceLabel.trim() !== ''
        ? sql`and source_label ilike ${`%${input.sourceLabel.trim()}%`}`
        : sql``;

    const countRows = await db.execute(sql`
      select count(*)::int as total
      from catalog.import_runs
      where true
      ${statusFilter}
      ${dryRunFilter}
      ${sourceFilter}
    `);
    const total = Number(
      (countRows as unknown as { total: number }[])[0]?.total ?? 0,
    );

    const rows = await db.execute(sql`
      select
        id,
        dry_run as "dryRun",
        status,
        source_label as "sourceLabel",
        actor_user_id as "actorUserId",
        created_at as "createdAt",
        summary,
        coalesce(jsonb_array_length(error_report), 0)::int as "errorCount"
      from catalog.import_runs
      where true
      ${statusFilter}
      ${dryRunFilter}
      ${sourceFilter}
      order by created_at desc, id desc
      limit ${input.limit} offset ${input.offset}
    `);

    return {
      items: rows as unknown as Record<string, unknown>[],
      total,
    };
  }

  async getImportRunById(id: string): Promise<Record<string, unknown> | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id,
        dry_run as "dryRun",
        status,
        source_label as "sourceLabel",
        actor_user_id as "actorUserId",
        created_at as "createdAt",
        summary,
        error_report as "errorReport",
        coalesce(jsonb_array_length(error_report), 0)::int as "errorCount"
      from catalog.import_runs
      where id = ${id}::uuid
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  async upsertImportedPlace(input: {
    externalKey: string;
    destinationId: string;
    category: string;
    subcategory: string;
    slug: string;
    nameEn: string;
    nameAr: string;
    shortDescriptionEn?: string;
    descriptionEn?: string;
    latitude?: number;
    longitude?: number;
    addressText?: string;
    websiteUrl?: string;
    contactPhone?: string;
    contactEmail?: string;
    priceLevel?: number;
    updateIfExists: boolean;
  }): Promise<{ id: string; action: 'created' | 'updated' | 'skipped' }> {
    const existing = await this.findPlaceByExternalKey(input.externalKey);
    const db = this.requireDb();
    if (existing) {
      if (!input.updateIfExists) {
        return { id: String(existing.id), action: 'skipped' };
      }
      await db.execute(sql`
        update catalog.places set
          name_en = ${input.nameEn},
          name_ar = ${input.nameAr},
          short_description_en = ${input.shortDescriptionEn ?? null},
          description_en = ${input.descriptionEn ?? null},
          subcategory = ${input.subcategory},
          latitude = ${input.latitude ?? null},
          longitude = ${input.longitude ?? null},
          address_text = ${input.addressText ?? null},
          website_url = ${input.websiteUrl ?? null},
          contact_phone = ${input.contactPhone ?? null},
          contact_email = ${input.contactEmail ?? null},
          price_level = ${input.priceLevel ?? null}
        where id = ${String(existing.id)}::uuid
      `);
      return { id: String(existing.id), action: 'updated' };
    }
    const rows = await db.execute(sql`
      insert into catalog.places (
        destination_id, category, subcategory, slug, name_en, name_ar,
        short_description_en, description_en, latitude, longitude,
        address_text, website_url, contact_phone, contact_email,
        price_level, external_key, lifecycle_status
      ) values (
        ${input.destinationId}::uuid,
        ${input.category}::catalog.place_category,
        ${input.subcategory},
        ${input.slug},
        ${input.nameEn},
        ${input.nameAr},
        ${input.shortDescriptionEn ?? null},
        ${input.descriptionEn ?? null},
        ${input.latitude ?? null},
        ${input.longitude ?? null},
        ${input.addressText ?? null},
        ${input.websiteUrl ?? null},
        ${input.contactPhone ?? null},
        ${input.contactEmail ?? null},
        ${input.priceLevel ?? null},
        ${input.externalKey},
        'draft'
      )
      returning id
    `);
    const createdRow = (rows as unknown as { id: string }[])[0];
    if (!createdRow?.id) {
      throw AppException.validation('Failed to insert imported place');
    }
    return { id: String(createdRow.id), action: 'created' };
  }

  async ensureSource(input: {
    sourceType: string;
    name: string;
    url?: string;
    notes?: string;
  }) {
    const db = this.requireDb();
    const existing = await db.execute(sql`
      select id from catalog.sources
      where name = ${input.name} and source_type = ${input.sourceType}::catalog.source_type
      limit 1
    `);
    const found = (existing as unknown as { id: string }[])[0];
    if (found) return found.id;
    const rows = await db.execute(sql`
      insert into catalog.sources (source_type, name, url, notes)
      values (
        ${input.sourceType}::catalog.source_type,
        ${input.name},
        ${input.url ?? null},
        ${input.notes ?? null}
      )
      returning id
    `);
    const inserted = (rows as unknown as { id: string }[])[0];
    if (!inserted?.id) {
      throw AppException.validation('Failed to insert catalog source');
    }
    return String(inserted.id);
  }

  async linkEntitySource(input: {
    entityType: string;
    entityId: string;
    sourceId: string;
    collectedAt?: string;
    notes?: string;
  }) {
    const db = this.requireDb();
    await db.execute(sql`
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

  async getDestinationById(id: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select ${DESTINATION_ADMIN_COLUMNS}
      from catalog.destinations d
      where d.id = ${id}::uuid
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  async getDestinationLifecycle(id: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select id, slug, lifecycle_status as "lifecycleStatus"
      from catalog.destinations
      where id = ${id}::uuid
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  async countryExists(code: string, activeOnly = true): Promise<boolean> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select 1 as ok
      from geo.countries
      where code = ${code.toUpperCase()}
        and (${activeOnly} = false or is_active = true)
      limit 1
    `);
    return (rows as unknown as unknown[]).length > 0;
  }

  async getCity(id: string): Promise<{ id: string; countryCode: string } | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select id, country_code as "countryCode"
      from geo.cities
      where id = ${id}::uuid
      limit 1
    `);
    const row = (rows as unknown as { id: string; countryCode: string }[])[0];
    return row ?? null;
  }

  /**
   * Transaction-scoped advisory lock for destination parent hierarchy mutations.
   * Call inside the same transaction, before any INSERT/UPDATE that takes
   * destination row locks when `parent_id` may change.
   */
  async lockDestinationParentHierarchy(executor: SqlExecutor): Promise<void> {
    await acquireDestinationParentHierarchyLock(executor as ContentWriteTx);
  }

  /**
   * Application-level parent-cycle check. Walking from `parentId` up the ancestor
   * chain: reject self-parent and any path that reaches `destinationId`.
   * Database trigger `catalog.enforce_destination_parent_acyclic` (Step 6.3)
   * remains the final integrity authority under concurrent writers.
   */
  async wouldCreateParentCycle(
    destinationId: string | null,
    parentId: string,
  ): Promise<boolean> {
    if (destinationId && destinationId === parentId) return true;
    const db = this.requireDb();
    const rows = await db.execute(sql`
      with recursive ancestors as (
        select id, parent_id, 1 as depth
        from catalog.destinations
        where id = ${parentId}::uuid
        union all
        select d.id, d.parent_id, a.depth + 1
        from catalog.destinations d
        join ancestors a on d.id = a.parent_id
        where a.depth < 64
      )
      select
        exists(select 1 from catalog.destinations where id = ${parentId}::uuid) as "parentExists",
        exists(
          select 1 from ancestors
          where ${destinationId ?? null}::uuid is not null
            and id = ${destinationId ?? null}::uuid
        ) as "hitsSelf",
        exists(
          select 1 from ancestors a
          join ancestors b on a.id = b.id and a.depth < b.depth
        ) as "hasLoop"
    `);
    const row = (rows as unknown as {
      parentExists: boolean;
      hitsSelf: boolean;
      hasLoop: boolean;
    }[])[0];
    if (!row?.parentExists) {
      throw AppException.validation('Parent destination not found');
    }
    return Boolean(row.hitsSelf || row.hasLoop);
  }

  async createDestination(
    input: {
      slug: string;
      nameEn: string;
      nameAr: string;
      countryCode: string;
      cityId?: string | null;
      parentId?: string | null;
      shortDescriptionEn?: string | null;
      shortDescriptionAr?: string | null;
      summaryEn?: string | null;
      summaryAr?: string | null;
      descriptionEn?: string | null;
      descriptionAr?: string | null;
      timezone?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      addressText?: string | null;
      websiteUrl?: string | null;
      isFeatured?: boolean;
      externalKey?: string | null;
    },
    tagSlugs?: string[],
  ) {
    const db = this.requireDb();
    const initialTags = tagSlugs ?? [];
    try {
      const id = await db.transaction(async (tx) => {
        await activateContentWriteHelper(tx);
        // Parent set on create: lock before INSERT takes row/FK locks.
        if (input.parentId) {
          await this.lockDestinationParentHierarchy(tx);
        }
        const rows = await tx.execute(sql`
          insert into catalog.destinations (
            slug, name_en, name_ar, country_code, city_id, parent_id,
            short_description_en, short_description_ar,
            summary_en, summary_ar, description_en, description_ar,
            timezone, latitude, longitude, address_text, website_url,
            is_featured, external_key, lifecycle_status
          ) values (
            ${input.slug},
            ${input.nameEn},
            ${input.nameAr},
            ${input.countryCode.toUpperCase()},
            ${input.cityId ?? null}::uuid,
            ${input.parentId ?? null}::uuid,
            ${input.shortDescriptionEn ?? null},
            ${input.shortDescriptionAr ?? null},
            ${input.summaryEn ?? null},
            ${input.summaryAr ?? null},
            ${input.descriptionEn ?? null},
            ${input.descriptionAr ?? null},
            ${input.timezone ?? null},
            ${input.latitude ?? null},
            ${input.longitude ?? null},
            ${input.addressText ?? null},
            ${input.websiteUrl ?? null},
            ${input.isFeatured ?? false},
            ${input.externalKey ?? null},
            'draft'
          )
          returning id
        `);
        const created = (rows as unknown as { id: string }[])[0];
        if (!created?.id) throw AppException.validation('Failed to create destination');
        const destinationId = String(created.id);
        if (initialTags.length > 0) {
          await this.replaceDestinationTagsOn(tx, destinationId, initialTags);
        }
        return destinationId;
      });
      return this.getDestinationById(id);
    } catch (err) {
      if (err instanceof AppException) throw err;
      throw this.mapDestinationWriteError(err, input.slug);
    }
  }

  async updateDestination(
    id: string,
    patch: {
      slug?: string;
      nameEn?: string;
      nameAr?: string;
      shortDescriptionEn?: string | null;
      shortDescriptionAr?: string | null;
      summaryEn?: string | null;
      summaryAr?: string | null;
      descriptionEn?: string | null;
      descriptionAr?: string | null;
      countryCode?: string;
      cityId?: string | null;
      parentId?: string | null;
      timezone?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      addressText?: string | null;
      websiteUrl?: string | null;
      isFeatured?: boolean;
      externalKey?: string | null;
    },
  ) {
    const db = this.requireDb();
    const supplied = Object.entries(patch).some(([, v]) => v !== undefined);
    if (!supplied) {
      return this.getDestinationById(id);
    }

    try {
      await db.transaction(async (tx) => {
        await activateContentWriteHelper(tx);
        // Lock first, then read canonical values under the lock so a waiting PATCH
        // cannot restore stale pre-lock field values for untouched columns.
        if (patch.parentId !== undefined) {
          await this.lockDestinationParentHierarchy(tx);
        }
        await lockEntityForContentWrite(tx, 'destination', id);

        const lockedRows = await tx.execute(sql`
          select
            slug, name_en as "nameEn", name_ar as "nameAr",
            short_description_en as "shortDescriptionEn",
            short_description_ar as "shortDescriptionAr",
            summary_en as "summaryEn", summary_ar as "summaryAr",
            description_en as "descriptionEn", description_ar as "descriptionAr",
            country_code as "countryCode", city_id as "cityId", parent_id as "parentId",
            timezone, latitude, longitude,
            address_text as "addressText", website_url as "websiteUrl",
            is_featured as "isFeatured", external_key as "externalKey"
          from catalog.destinations
          where id = ${id}::uuid
        `);
        const locked = (lockedRows as unknown as Record<string, unknown>[])[0];
        if (!locked) {
          throw AppException.notFound('Destination not found');
        }

        const nextSlug = patch.slug !== undefined ? patch.slug : String(locked.slug);
        const nextNameEn = patch.nameEn !== undefined ? patch.nameEn : String(locked.nameEn);
        const nextNameAr = patch.nameAr !== undefined ? patch.nameAr : String(locked.nameAr);
        const nextShortEn =
          patch.shortDescriptionEn !== undefined
            ? patch.shortDescriptionEn
            : (locked.shortDescriptionEn as string | null);
        const nextShortAr =
          patch.shortDescriptionAr !== undefined
            ? patch.shortDescriptionAr
            : (locked.shortDescriptionAr as string | null);
        const nextSummaryEn =
          patch.summaryEn !== undefined ? patch.summaryEn : (locked.summaryEn as string | null);
        const nextSummaryAr =
          patch.summaryAr !== undefined ? patch.summaryAr : (locked.summaryAr as string | null);
        const nextDescEn =
          patch.descriptionEn !== undefined
            ? patch.descriptionEn
            : (locked.descriptionEn as string | null);
        const nextDescAr =
          patch.descriptionAr !== undefined
            ? patch.descriptionAr
            : (locked.descriptionAr as string | null);
        const nextCountry = (
          patch.countryCode !== undefined ? patch.countryCode : String(locked.countryCode)
        ).toUpperCase();
        const nextCityId =
          patch.cityId !== undefined ? patch.cityId : (locked.cityId as string | null);
        const nextParentId =
          patch.parentId !== undefined ? patch.parentId : (locked.parentId as string | null);
        const nextTimezone =
          patch.timezone !== undefined ? patch.timezone : (locked.timezone as string | null);
        const nextLat =
          patch.latitude !== undefined ? patch.latitude : (locked.latitude as number | null);
        const nextLng =
          patch.longitude !== undefined ? patch.longitude : (locked.longitude as number | null);
        const nextAddress =
          patch.addressText !== undefined
            ? patch.addressText
            : (locked.addressText as string | null);
        const nextWebsite =
          patch.websiteUrl !== undefined ? patch.websiteUrl : (locked.websiteUrl as string | null);
        const nextFeatured =
          patch.isFeatured !== undefined ? patch.isFeatured : Boolean(locked.isFeatured);
        const nextExternalKey =
          patch.externalKey !== undefined
            ? patch.externalKey
            : (locked.externalKey as string | null);

        // Only write supplied fields; untouched columns keep the locked row values.
        await tx.execute(sql`
          update catalog.destinations set
            slug = case when ${patch.slug !== undefined} then ${nextSlug} else slug end,
            name_en = case when ${patch.nameEn !== undefined} then ${nextNameEn} else name_en end,
            name_ar = case when ${patch.nameAr !== undefined} then ${nextNameAr} else name_ar end,
            short_description_en = case
              when ${patch.shortDescriptionEn !== undefined} then ${nextShortEn}
              else short_description_en end,
            short_description_ar = case
              when ${patch.shortDescriptionAr !== undefined} then ${nextShortAr}
              else short_description_ar end,
            summary_en = case
              when ${patch.summaryEn !== undefined} then ${nextSummaryEn}
              else summary_en end,
            summary_ar = case
              when ${patch.summaryAr !== undefined} then ${nextSummaryAr}
              else summary_ar end,
            description_en = case
              when ${patch.descriptionEn !== undefined} then ${nextDescEn}
              else description_en end,
            description_ar = case
              when ${patch.descriptionAr !== undefined} then ${nextDescAr}
              else description_ar end,
            country_code = case
              when ${patch.countryCode !== undefined} then ${nextCountry}
              else country_code end,
            city_id = case
              when ${patch.cityId !== undefined} then ${nextCityId}::uuid
              else city_id end,
            parent_id = case
              when ${patch.parentId !== undefined} then ${nextParentId}::uuid
              else parent_id end,
            timezone = case
              when ${patch.timezone !== undefined} then ${nextTimezone}
              else timezone end,
            latitude = case
              when ${patch.latitude !== undefined} then ${nextLat}
              else latitude end,
            longitude = case
              when ${patch.longitude !== undefined} then ${nextLng}
              else longitude end,
            address_text = case
              when ${patch.addressText !== undefined} then ${nextAddress}
              else address_text end,
            website_url = case
              when ${patch.websiteUrl !== undefined} then ${nextWebsite}
              else website_url end,
            is_featured = case
              when ${patch.isFeatured !== undefined} then ${nextFeatured}
              else is_featured end,
            external_key = case
              when ${patch.externalKey !== undefined} then ${nextExternalKey}
              else external_key end
          where id = ${id}::uuid
        `);
        await bumpContentRevisionAndStaleOpenRevisions(tx, 'destination', id);
      });
    } catch (err) {
      if (err instanceof AppException && err.code === 'NOT_FOUND') return null;
      const slugHint =
        patch.slug !== undefined ? patch.slug : (await this.getDestinationById(id))?.slug;
      throw this.mapDestinationWriteError(err, String(slugHint ?? id));
    }
    return this.getDestinationById(id);
  }

  private mapDestinationWriteError(err: unknown, slug: string): Error {
    if (err instanceof AppException) return err;
    const blob = collectErrorText(err);
    const code = collectErrorCode(err);
    if (code === '40P01' || /deadlock detected/i.test(blob)) {
      return AppException.conflict(
        'Destination hierarchy update deadlocked; retry the parent change',
      );
    }
    if (
      /hierarchy cycle/i.test(blob) ||
      /cannot reference itself/i.test(blob) ||
      /parent_not_self/i.test(blob)
    ) {
      return AppException.validation('Parent destination would create a hierarchy cycle');
    }
    if (blob.includes('destinations_slug') || /unique/i.test(blob)) {
      return AppException.validation(`Destination slug already exists: ${slug}`);
    }
    return err instanceof Error ? err : new Error(blob);
  }

  /**
   * Optimistic lifecycle update: only succeeds when the row still has `from`.
   * Returns null when the destination is missing or the status changed concurrently.
   */
  async transitionDestination(input: {
    id: string;
    from: LifecycleStatus;
    to: LifecycleStatus;
    actorId: string;
    rejectionReason?: string;
  }) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      update catalog.destinations set
        lifecycle_status = ${input.to}::catalog.lifecycle_status,
        verified_by = case when ${input.to} = 'verified' then ${input.actorId}::uuid else verified_by end,
        verified_at = case when ${input.to} = 'verified' then now() else verified_at end,
        approved_by = case when ${input.to} = 'approved' then ${input.actorId}::uuid else approved_by end,
        approved_at = case when ${input.to} = 'approved' then now() else approved_at end,
        rejected_by = case when ${input.to} = 'rejected' then ${input.actorId}::uuid else rejected_by end,
        rejected_at = case when ${input.to} = 'rejected' then now() else rejected_at end,
        rejection_reason = case
          when ${input.to} = 'rejected' then ${input.rejectionReason ?? null}
          else rejection_reason
        end,
        archived_at = case when ${input.to} = 'archived' then now() else archived_at end,
        published_at = case
          when ${input.to} = 'published' then coalesce(published_at, now())
          else published_at
        end
      where id = ${input.id}::uuid
        and lifecycle_status = ${input.from}::catalog.lifecycle_status
      returning id
    `);
    const updated = (rows as unknown as { id: string }[])[0];
    if (!updated?.id) return null;
    return this.getDestinationById(String(updated.id));
  }

  async listDestinationTags(destinationId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select t.id, t.slug, t.name_en as "nameEn", t.name_ar as "nameAr"
      from catalog.destination_tags dt
      join catalog.tags t on t.id = dt.tag_id
      where dt.destination_id = ${destinationId}::uuid
      order by t.slug asc
    `);
    return rows as unknown as { id: string; slug: string; nameEn: string; nameAr: string }[];
  }

  async listDestinationTagsForMany(destinationIds: string[]) {
    if (destinationIds.length === 0) {
      return new Map<string, { id: string; slug: string; nameEn: string; nameAr: string }[]>();
    }
    const db = this.requireDb();
    const idList = sql.join(
      destinationIds.map((id) => sql`${id}::uuid`),
      sql`,`,
    );
    const rows = await db.execute(sql`
      select
        dt.destination_id as "destinationId",
        t.id, t.slug, t.name_en as "nameEn", t.name_ar as "nameAr"
      from catalog.destination_tags dt
      join catalog.tags t on t.id = dt.tag_id
      where dt.destination_id in (${idList})
      order by t.slug asc
    `);
    const map = new Map<string, { id: string; slug: string; nameEn: string; nameAr: string }[]>();
    for (const row of rows as unknown as {
      destinationId: string;
      id: string;
      slug: string;
      nameEn: string;
      nameAr: string;
    }[]) {
      const key = String(row.destinationId);
      const list = map.get(key) ?? [];
      list.push({ id: row.id, slug: row.slug, nameEn: row.nameEn, nameAr: row.nameAr });
      map.set(key, list);
    }
    return map;
  }

  async listDestinationSources(destinationId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        s.id, s.source_type::text as "sourceType", s.name, s.url,
        s.reference_code as "referenceCode", s.notes,
        es.collected_at as "collectedAt",
        es.verification_status as "verificationStatus",
        es.confidence
      from catalog.entity_sources es
      join catalog.sources s on s.id = es.source_id
      where es.entity_type = 'destination'
        and es.entity_id = ${destinationId}::uuid
      order by s.name asc
    `);
    return rows as unknown as Record<string, unknown>[];
  }

  async listDestinationMedia(destinationId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        m.id, m.storage_bucket as "storageBucket", m.storage_path as "storagePath",
        m.alt_text_en as "altTextEn", m.alt_text_ar as "altTextAr",
        m.attribution, dm.sort_order as "sortOrder", dm.is_cover as "isCover"
      from catalog.destination_media dm
      join catalog.media_assets m on m.id = dm.media_id
      where dm.destination_id = ${destinationId}::uuid
        and dm.is_active = true
        and m.is_active = true
      order by dm.is_cover desc, dm.sort_order asc, m.created_at asc
    `);
    return rows as unknown as Record<string, unknown>[];
  }

  /**
   * Explicit tag set replacement (D10). Empty array clears all tags.
   * Also syncs legacy destinations.tags text[] for consistency.
   */
  async replaceDestinationTags(destinationId: string, tagSlugs: string[]): Promise<void> {
    const db = this.requireDb();
    await db.transaction(async (tx) => {
      await this.replaceDestinationTagsOn(tx, destinationId, tagSlugs);
    });
  }

  private async replaceDestinationTagsOn(
    tx: Parameters<Parameters<DrizzleClient['transaction']>[0]>[0],
    destinationId: string,
    tagSlugs: string[],
  ): Promise<void> {
    const uniqueSlugs = [...new Set(tagSlugs.map((s) => s.trim()).filter(Boolean))];

    await tx.execute(sql`
      delete from catalog.destination_tags
      where destination_id = ${destinationId}::uuid
    `);

    for (const slug of uniqueSlugs) {
      const existing = await tx.execute(sql`
        select id, is_active as "isActive"
        from catalog.tags
        where slug = ${slug}
        limit 1
      `);
      const found = (existing as unknown as { id: string; isActive: boolean }[])[0];
      if (!found) {
        throw AppException.validation(`Unknown tag slug: ${slug}`);
      }
      if (!found.isActive) {
        throw AppException.validation(`Tag is inactive: ${slug}`);
      }
      await tx.execute(sql`
        insert into catalog.destination_tags (destination_id, tag_id)
        values (${destinationId}::uuid, ${String(found.id)}::uuid)
        on conflict do nothing
      `);
    }

    const tagsArray =
      uniqueSlugs.length === 0
        ? sql`'{}'::text[]`
        : sql`ARRAY[${sql.join(
            uniqueSlugs.map((v) => sql`${v}`),
            sql`,`,
          )}]::text[]`;
    await tx.execute(sql`
      update catalog.destinations
      set tags = ${tagsArray}
      where id = ${destinationId}::uuid
    `);
  }

  async listCountries(filters: {
    active?: boolean;
    q?: string;
    limit: number;
    offset: number;
  }) {
    const db = this.requireDb();
    const limit = Math.min(Math.max(filters.limit, 1), 100);
    const offset = Math.max(filters.offset, 0);
    const active = filters.active;
    const where = sql`
      (${active === undefined ? null : active}::boolean is null or is_active = ${active === undefined ? null : active})
      and (
        ${filters.q ?? null}::text is null
        or name_en ilike '%' || ${filters.q ?? null} || '%'
        or name_ar ilike '%' || ${filters.q ?? null} || '%'
        or code ilike '%' || ${filters.q ?? null} || '%'
      )
    `;
    const rows = await db.execute(sql`
      select
        code, name_en as "nameEn", name_ar as "nameAr",
        default_currency as "defaultCurrency", phone_code as "phoneCode",
        is_active as "isActive"
      from geo.countries
      where ${where}
      order by name_en asc, code asc
      limit ${limit} offset ${offset}
    `);
    const countRes = await db.execute(sql`
      select count(*)::int as c from geo.countries where ${where}
    `);
    const total = Number((countRes as unknown as { c: number }[])[0]?.c ?? 0);
    return { items: rows as unknown as Record<string, unknown>[], total, limit, offset };
  }

  async listCities(filters: {
    country?: string;
    q?: string;
    limit: number;
    offset: number;
  }) {
    const db = this.requireDb();
    const limit = Math.min(Math.max(filters.limit, 1), 100);
    const offset = Math.max(filters.offset, 0);
    const country = filters.country?.toUpperCase() ?? null;
    if (country) {
      const exists = await this.countryExists(country, false);
      if (!exists) {
        throw AppException.validation(`Unknown country code: ${country}`);
      }
    }
    const where = sql`
      (${country}::text is null or country_code = ${country})
      and (
        ${filters.q ?? null}::text is null
        or name_en ilike '%' || ${filters.q ?? null} || '%'
        or name_ar ilike '%' || ${filters.q ?? null} || '%'
        or slug ilike '%' || ${filters.q ?? null} || '%'
      )
    `;
    const rows = await db.execute(sql`
      select
        id, country_code as "countryCode", region_id as "regionId",
        slug, name_en as "nameEn", name_ar as "nameAr",
        timezone, latitude, longitude, is_active as "isActive"
      from geo.cities
      where ${where}
      order by name_en asc, slug asc
      limit ${limit} offset ${offset}
    `);
    const countRes = await db.execute(sql`
      select count(*)::int as c from geo.cities where ${where}
    `);
    const total = Number((countRes as unknown as { c: number }[])[0]?.c ?? 0);
    return { items: rows as unknown as Record<string, unknown>[], total, limit, offset };
  }

  /**
   * Batch-load active public covers for many destinations (avoids N+1).
   */
  async listPublicDestinationCovers(destinationIds: string[]) {
    const ids = [...new Set(destinationIds.map((id) => id.trim()).filter(Boolean))];
    if (ids.length === 0) {
      return new Map<
        string,
        {
          destinationId: string;
          storageBucket: string;
          storagePath: string;
          altTextEn: string | null;
          altTextAr: string | null;
        }
      >();
    }
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        dm.destination_id as "destinationId",
        m.storage_bucket as "storageBucket",
        m.storage_path as "storagePath",
        m.alt_text_en as "altTextEn",
        m.alt_text_ar as "altTextAr"
      from catalog.destination_media dm
      join catalog.destinations d on d.id = dm.destination_id and d.lifecycle_status = 'published'
      join catalog.media_assets m on m.id = dm.media_id
      where dm.destination_id in (${sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
        and dm.is_active = true
        and dm.is_cover = true
        and m.is_active = true
        and m.is_public = true
        and m.storage_bucket = ${CATALOG_MEDIA_BUCKET}
    `);
    const map = new Map<
      string,
      {
        destinationId: string;
        storageBucket: string;
        storagePath: string;
        altTextEn: string | null;
        altTextAr: string | null;
      }
    >();
    for (const row of rows as unknown as {
      destinationId: string;
      storageBucket: string;
      storagePath: string;
      altTextEn: string | null;
      altTextAr: string | null;
    }[]) {
      map.set(String(row.destinationId), row);
    }
    return map;
  }

  async getActiveDestinationCover(destinationId: string) {
    const map = await this.listPublicDestinationCovers([destinationId]);
    return map.get(destinationId) ?? null;
  }

  async getMediaAssetById(mediaId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id,
        storage_bucket as "storageBucket",
        storage_path as "storagePath",
        mime_type as "mimeType",
        byte_size as "byteSize",
        alt_text_en as "altTextEn",
        alt_text_ar as "altTextAr",
        is_public as "isPublic",
        is_active as "isActive"
      from catalog.media_assets
      where id = ${mediaId}::uuid
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  /** Active destination/place/package/country media references for a media asset. */
  async countActiveMediaReferences(mediaId: string): Promise<number> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select (
        (select count(*)::int from catalog.destination_media
          where media_id = ${mediaId}::uuid and is_active = true)
        +
        (select count(*)::int from catalog.place_media
          where media_id = ${mediaId}::uuid and is_active = true)
        +
        (select count(*)::int from packages.package_media
          where media_id = ${mediaId}::uuid and is_active = true)
        +
        (select count(*)::int from catalog.country_media
          where media_id = ${mediaId}::uuid and is_active = true)
      ) as c
    `);
    return Number((rows as unknown as { c: number }[])[0]?.c ?? 0);
  }

  async deactivateMediaAsset(mediaId: string): Promise<void> {
    const db = this.requireDb();
    await db.execute(sql`
      update catalog.media_assets
      set is_active = false, is_public = false, updated_at = now()
      where id = ${mediaId}::uuid
    `);
  }

  /**
   * Atomically replace the active cover for a destination.
   * Locks the destination row to serialize concurrent uploads.
   * Does not mutate destinations.lifecycle_status or published_at.
   */
  async replaceDestinationCover(input: {
    destinationId: string;
    mediaId: string;
    storageBucket: string;
    storagePath: string;
    mimeType: string;
    byteSize: number;
    altTextEn: string;
    altTextAr: string | null;
  }): Promise<{
    mediaId: string;
    replaced: Array<{
      mediaId: string;
      storageBucket: string;
      storagePath: string;
    }>;
  }> {
    const db = this.requireDb();
    try {
      return await db.transaction(async (tx) => {
        const locked = await tx.execute(sql`
          select id
          from catalog.destinations
          where id = ${input.destinationId}::uuid
          for update
        `);
        if ((locked as unknown as unknown[]).length === 0) {
          throw AppException.notFound('Destination not found');
        }

        await tx.execute(sql`
          insert into catalog.media_assets (
            id, storage_bucket, storage_path, mime_type, byte_size,
            alt_text_en, alt_text_ar, is_public, is_active
          ) values (
            ${input.mediaId}::uuid,
            ${input.storageBucket},
            ${input.storagePath},
            ${input.mimeType},
            ${input.byteSize},
            ${input.altTextEn},
            ${input.altTextAr},
            true,
            true
          )
        `);

        const deactivated = await tx.execute(sql`
          update catalog.destination_media dm
          set is_active = false, is_cover = false
          where dm.destination_id = ${input.destinationId}::uuid
            and dm.is_active = true
            and dm.is_cover = true
          returning dm.media_id as "mediaId"
        `);

        const replacedIds = (deactivated as unknown as { mediaId: string }[]).map((r) =>
          String(r.mediaId),
        );

        await tx.execute(sql`
          insert into catalog.destination_media (
            destination_id, media_id, sort_order, is_cover, is_active
          ) values (
            ${input.destinationId}::uuid,
            ${input.mediaId}::uuid,
            0,
            true,
            true
          )
        `);

        const replaced: Array<{
          mediaId: string;
          storageBucket: string;
          storagePath: string;
        }> = [];
        for (const mediaId of replacedIds) {
          if (mediaId === input.mediaId) continue;
          const assetRows = await tx.execute(sql`
            select
              id as "mediaId",
              storage_bucket as "storageBucket",
              storage_path as "storagePath"
            from catalog.media_assets
            where id = ${mediaId}::uuid
            limit 1
          `);
          const asset = (assetRows as unknown as {
            mediaId: string;
            storageBucket: string;
            storagePath: string;
          }[])[0];
          if (asset) replaced.push(asset);
        }

        return { mediaId: input.mediaId, replaced };
      });
    } catch (err) {
      if (err instanceof AppException) throw err;
      const code = collectErrorCode(err);
      const blob = collectErrorText(err);
      if (code === '23505' || /uq_destination_media_cover|unique/i.test(blob)) {
        throw AppException.conflict(
          'Another cover update is in progress; retry the upload',
        );
      }
      throw err instanceof Error ? err : new Error(blob);
    }
  }

  async updateDestinationCoverAltTexts(
    destinationId: string,
    input: { altTextEn: string; altTextAr: string | null },
  ): Promise<{ mediaId: string } | null> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const rows = await tx.execute(sql`
        select dm.media_id as "mediaId"
        from catalog.destination_media dm
        join catalog.media_assets m on m.id = dm.media_id
        where dm.destination_id = ${destinationId}::uuid
          and dm.is_active = true
          and dm.is_cover = true
          and m.is_active = true
        for update of dm
        limit 1
      `);
      const current = (rows as unknown as { mediaId: string }[])[0];
      if (!current) return null;

      await tx.execute(sql`
        update catalog.media_assets
        set
          alt_text_en = ${input.altTextEn},
          alt_text_ar = ${input.altTextAr},
          updated_at = now()
        where id = ${current.mediaId}::uuid
      `);
      return { mediaId: String(current.mediaId) };
    });
  }

  async deactivateDestinationCover(destinationId: string): Promise<{
    mediaId: string;
    storageBucket: string;
    storagePath: string;
  } | null> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      await tx.execute(sql`
        select id from catalog.destinations
        where id = ${destinationId}::uuid
        for update
      `);

      const rows = await tx.execute(sql`
        update catalog.destination_media dm
        set is_active = false, is_cover = false
        where dm.destination_id = ${destinationId}::uuid
          and dm.is_active = true
          and dm.is_cover = true
        returning dm.media_id as "mediaId"
      `);
      const deactivated = (rows as unknown as { mediaId: string }[])[0];
      if (!deactivated) return null;

      const assetRows = await tx.execute(sql`
        select
          id as "mediaId",
          storage_bucket as "storageBucket",
          storage_path as "storagePath"
        from catalog.media_assets
        where id = ${deactivated.mediaId}::uuid
        limit 1
      `);
      const asset = (assetRows as unknown as {
        mediaId: string;
        storageBucket: string;
        storagePath: string;
      }[])[0];
      return asset ?? null;
    });
  }

  /**
   * Batch-load active public covers for many places (avoids N+1).
   */
  async listPublicPlaceCovers(placeIds: string[]) {
    const ids = [...new Set(placeIds.map((id) => id.trim()).filter(Boolean))];
    if (ids.length === 0) {
      return new Map<
        string,
        {
          placeId: string;
          storageBucket: string;
          storagePath: string;
          altTextEn: string | null;
          altTextAr: string | null;
        }
      >();
    }
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        pm.place_id as "placeId",
        m.storage_bucket as "storageBucket",
        m.storage_path as "storagePath",
        m.alt_text_en as "altTextEn",
        m.alt_text_ar as "altTextAr"
      from catalog.place_media pm
      join catalog.places p on p.id = pm.place_id and p.lifecycle_status = 'published'
      join catalog.media_assets m on m.id = pm.media_id
      where pm.place_id in (${sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
        and pm.is_active = true
        and pm.is_cover = true
        and m.is_active = true
        and m.is_public = true
        and m.storage_bucket = ${PLACE_COVER_BUCKET}
    `);
    const map = new Map<
      string,
      {
        placeId: string;
        storageBucket: string;
        storagePath: string;
        altTextEn: string | null;
        altTextAr: string | null;
      }
    >();
    for (const row of rows as unknown as {
      placeId: string;
      storageBucket: string;
      storagePath: string;
      altTextEn: string | null;
      altTextAr: string | null;
    }[]) {
      map.set(String(row.placeId), row);
    }
    return map;
  }

  async getActivePlaceCover(placeId: string) {
    const map = await this.listPublicPlaceCovers([placeId]);
    return map.get(placeId) ?? null;
  }

  /**
   * Atomically replace the active cover for a place.
   * Locks the place row to serialize concurrent uploads.
   * Does not mutate places.lifecycle_status or published_at.
   */
  async replacePlaceCover(input: {
    placeId: string;
    mediaId: string;
    storageBucket: string;
    storagePath: string;
    mimeType: string;
    byteSize: number;
    altTextEn: string;
    altTextAr: string | null;
  }): Promise<{
    mediaId: string;
    replaced: Array<{
      mediaId: string;
      storageBucket: string;
      storagePath: string;
    }>;
  }> {
    const db = this.requireDb();
    try {
      return await db.transaction(async (tx) => {
        const locked = await tx.execute(sql`
          select id
          from catalog.places
          where id = ${input.placeId}::uuid
          for update
        `);
        if ((locked as unknown as unknown[]).length === 0) {
          throw AppException.notFound('Place not found');
        }

        await tx.execute(sql`
          insert into catalog.media_assets (
            id, storage_bucket, storage_path, mime_type, byte_size,
            alt_text_en, alt_text_ar, is_public, is_active
          ) values (
            ${input.mediaId}::uuid,
            ${input.storageBucket},
            ${input.storagePath},
            ${input.mimeType},
            ${input.byteSize},
            ${input.altTextEn},
            ${input.altTextAr},
            true,
            true
          )
        `);

        const deactivated = await tx.execute(sql`
          update catalog.place_media pm
          set is_active = false, is_cover = false
          where pm.place_id = ${input.placeId}::uuid
            and pm.is_active = true
            and pm.is_cover = true
          returning pm.media_id as "mediaId"
        `);

        const replacedIds = (deactivated as unknown as { mediaId: string }[]).map((r) =>
          String(r.mediaId),
        );

        await tx.execute(sql`
          insert into catalog.place_media (
            place_id, media_id, sort_order, is_cover, is_active
          ) values (
            ${input.placeId}::uuid,
            ${input.mediaId}::uuid,
            0,
            true,
            true
          )
        `);

        const replaced: Array<{
          mediaId: string;
          storageBucket: string;
          storagePath: string;
        }> = [];
        for (const mediaId of replacedIds) {
          if (mediaId === input.mediaId) continue;
          const assetRows = await tx.execute(sql`
            select
              id as "mediaId",
              storage_bucket as "storageBucket",
              storage_path as "storagePath"
            from catalog.media_assets
            where id = ${mediaId}::uuid
            limit 1
          `);
          const asset = (assetRows as unknown as {
            mediaId: string;
            storageBucket: string;
            storagePath: string;
          }[])[0];
          if (asset) replaced.push(asset);
        }

        return { mediaId: input.mediaId, replaced };
      });
    } catch (err) {
      if (err instanceof AppException) throw err;
      const code = collectErrorCode(err);
      const blob = collectErrorText(err);
      if (code === '23505' || /uq_place_media_cover|unique/i.test(blob)) {
        throw AppException.conflict(
          'Another cover update is in progress; retry the upload',
        );
      }
      throw err instanceof Error ? err : new Error(blob);
    }
  }

  async updatePlaceCoverAltTexts(
    placeId: string,
    input: { altTextEn: string; altTextAr: string | null },
  ): Promise<{ mediaId: string } | null> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const rows = await tx.execute(sql`
        select pm.media_id as "mediaId"
        from catalog.place_media pm
        join catalog.media_assets m on m.id = pm.media_id
        where pm.place_id = ${placeId}::uuid
          and pm.is_active = true
          and pm.is_cover = true
          and m.is_active = true
        for update of pm
        limit 1
      `);
      const current = (rows as unknown as { mediaId: string }[])[0];
      if (!current) return null;

      await tx.execute(sql`
        update catalog.media_assets
        set
          alt_text_en = ${input.altTextEn},
          alt_text_ar = ${input.altTextAr},
          updated_at = now()
        where id = ${current.mediaId}::uuid
      `);
      return { mediaId: String(current.mediaId) };
    });
  }

  async deactivatePlaceCover(placeId: string): Promise<{
    mediaId: string;
    storageBucket: string;
    storagePath: string;
  } | null> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      await tx.execute(sql`
        select id from catalog.places
        where id = ${placeId}::uuid
        for update
      `);

      const rows = await tx.execute(sql`
        update catalog.place_media pm
        set is_active = false, is_cover = false
        where pm.place_id = ${placeId}::uuid
          and pm.is_active = true
          and pm.is_cover = true
        returning pm.media_id as "mediaId"
      `);
      const deactivated = (rows as unknown as { mediaId: string }[])[0];
      if (!deactivated) return null;

      const assetRows = await tx.execute(sql`
        select
          id as "mediaId",
          storage_bucket as "storageBucket",
          storage_path as "storagePath"
        from catalog.media_assets
        where id = ${deactivated.mediaId}::uuid
        limit 1
      `);
      const asset = (assetRows as unknown as {
        mediaId: string;
        storageBucket: string;
        storagePath: string;
      }[])[0];
      return asset ?? null;
    });
  }

  async getCountryByCode(code: string): Promise<Record<string, unknown> | null> {
    const db = this.requireDb();
    const normalized = code.trim().toUpperCase();
    const rows = await db.execute(sql`
      select
        code, name_en as "nameEn", name_ar as "nameAr",
        default_currency as "defaultCurrency", phone_code as "phoneCode",
        is_active as "isActive"
      from geo.countries
      where code = ${normalized}
      limit 1
    `);
    return (rows as unknown as Record<string, unknown>[])[0] ?? null;
  }

  /**
   * Active country media rows for one or many country codes.
   * Includes both public traveler rows and staff rows (caller filters).
   */
  async listCountryMedia(filters: {
    countryCodes: string[];
    publicOnly?: boolean;
  }): Promise<
    Array<{
      countryCode: string;
      role: string;
      platform: string;
      mediaId: string;
      storageBucket: string;
      storagePath: string;
      altTextEn: string | null;
      altTextAr: string | null;
      attribution: string | null;
      sourceUrl: string | null;
      isPublic: boolean;
      isActive: boolean;
    }>
  > {
    const codes = [
      ...new Set(
        filters.countryCodes
          .map((code) => code.trim().toUpperCase())
          .filter((code) => /^[A-Z]{2}$/.test(code)),
      ),
    ];
    if (codes.length === 0) return [];

    const db = this.requireDb();
    const publicOnly = filters.publicOnly === true;
    const rows = await db.execute(sql`
      select
        cm.country_code as "countryCode",
        cm.role as "role",
        cm.platform as "platform",
        m.id as "mediaId",
        m.storage_bucket as "storageBucket",
        m.storage_path as "storagePath",
        m.alt_text_en as "altTextEn",
        m.alt_text_ar as "altTextAr",
        m.attribution as "attribution",
        m.source_url as "sourceUrl",
        m.is_public as "isPublic",
        m.is_active as "isActive"
      from catalog.country_media cm
      join catalog.media_assets m on m.id = cm.media_id
      where cm.country_code in (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
        and cm.is_active = true
        and m.is_active = true
        and (
          ${publicOnly} = false
          or (m.is_public = true)
        )
      order by cm.country_code asc, cm.role asc, cm.platform asc
    `);
    return rows as unknown as Array<{
      countryCode: string;
      role: string;
      platform: string;
      mediaId: string;
      storageBucket: string;
      storagePath: string;
      altTextEn: string | null;
      altTextAr: string | null;
      attribution: string | null;
      sourceUrl: string | null;
      isPublic: boolean;
      isActive: boolean;
    }>;
  }

  async replaceCountryMedia(input: {
    countryCode: string;
    role: string;
    platform: string;
    mediaId: string;
    storageBucket: string;
    storagePath: string;
    mimeType: string;
    byteSize: number;
    altTextEn: string;
    altTextAr: string | null;
    attribution: string | null;
    sourceUrl: string | null;
  }): Promise<{
    mediaId: string;
    replaced: Array<{
      mediaId: string;
      storageBucket: string;
      storagePath: string;
    }>;
  }> {
    const db = this.requireDb();
    const countryCode = input.countryCode.trim().toUpperCase();
    try {
      return await db.transaction(async (tx) => {
        const locked = await tx.execute(sql`
          select code
          from geo.countries
          where code = ${countryCode}
          for update
        `);
        if ((locked as unknown as unknown[]).length === 0) {
          throw AppException.notFound('Country not found');
        }

        await tx.execute(sql`
          insert into catalog.media_assets (
            id, storage_bucket, storage_path, mime_type, byte_size,
            alt_text_en, alt_text_ar, attribution, source_url,
            is_public, is_active
          ) values (
            ${input.mediaId}::uuid,
            ${input.storageBucket},
            ${input.storagePath},
            ${input.mimeType},
            ${input.byteSize},
            ${input.altTextEn},
            ${input.altTextAr},
            ${input.attribution},
            ${input.sourceUrl},
            true,
            true
          )
        `);

        const deactivated = await tx.execute(sql`
          update catalog.country_media cm
          set is_active = false
          where cm.country_code = ${countryCode}
            and cm.role = ${input.role}
            and cm.platform = ${input.platform}
            and cm.is_active = true
          returning cm.media_id as "mediaId"
        `);

        const replacedIds = (deactivated as unknown as { mediaId: string }[]).map((r) =>
          String(r.mediaId),
        );

        await tx.execute(sql`
          insert into catalog.country_media (
            country_code, media_id, role, platform, is_active
          ) values (
            ${countryCode},
            ${input.mediaId}::uuid,
            ${input.role},
            ${input.platform},
            true
          )
        `);

        const replaced: Array<{
          mediaId: string;
          storageBucket: string;
          storagePath: string;
        }> = [];
        for (const mediaId of replacedIds) {
          if (mediaId === input.mediaId) continue;
          const assetRows = await tx.execute(sql`
            select
              id as "mediaId",
              storage_bucket as "storageBucket",
              storage_path as "storagePath"
            from catalog.media_assets
            where id = ${mediaId}::uuid
            limit 1
          `);
          const asset = (assetRows as unknown as {
            mediaId: string;
            storageBucket: string;
            storagePath: string;
          }[])[0];
          if (asset) replaced.push(asset);
        }

        return { mediaId: input.mediaId, replaced };
      });
    } catch (err) {
      if (err instanceof AppException) throw err;
      const code = collectErrorCode(err);
      const blob = collectErrorText(err);
      if (code === '23505' || /uq_country_media_active_slot|unique/i.test(blob)) {
        throw AppException.conflict(
          'Another country media update is in progress; retry the upload',
        );
      }
      throw err instanceof Error ? err : new Error(blob);
    }
  }

  async updateCountryMediaMetadata(
    countryCode: string,
    role: string,
    platform: string,
    input: {
      altTextEn: string;
      altTextAr: string | null;
      attribution: string | null;
      sourceUrl: string | null;
    },
  ): Promise<{ mediaId: string } | null> {
    const db = this.requireDb();
    const normalized = countryCode.trim().toUpperCase();
    return db.transaction(async (tx) => {
      const rows = await tx.execute(sql`
        select cm.media_id as "mediaId"
        from catalog.country_media cm
        join catalog.media_assets m on m.id = cm.media_id
        where cm.country_code = ${normalized}
          and cm.role = ${role}
          and cm.platform = ${platform}
          and cm.is_active = true
          and m.is_active = true
        for update of cm
        limit 1
      `);
      const current = (rows as unknown as { mediaId: string }[])[0];
      if (!current) return null;

      await tx.execute(sql`
        update catalog.media_assets
        set
          alt_text_en = ${input.altTextEn},
          alt_text_ar = ${input.altTextAr},
          attribution = ${input.attribution},
          source_url = ${input.sourceUrl},
          updated_at = now()
        where id = ${current.mediaId}::uuid
      `);
      return { mediaId: String(current.mediaId) };
    });
  }

  async deactivateCountryMedia(
    countryCode: string,
    role: string,
    platform: string,
  ): Promise<{
    mediaId: string;
    storageBucket: string;
    storagePath: string;
  } | null> {
    const db = this.requireDb();
    const normalized = countryCode.trim().toUpperCase();
    return db.transaction(async (tx) => {
      await tx.execute(sql`
        select code from geo.countries
        where code = ${normalized}
        for update
      `);

      const rows = await tx.execute(sql`
        update catalog.country_media cm
        set is_active = false
        where cm.country_code = ${normalized}
          and cm.role = ${role}
          and cm.platform = ${platform}
          and cm.is_active = true
        returning cm.media_id as "mediaId"
      `);
      const deactivated = (rows as unknown as { mediaId: string }[])[0];
      if (!deactivated) return null;

      const assetRows = await tx.execute(sql`
        select
          id as "mediaId",
          storage_bucket as "storageBucket",
          storage_path as "storagePath"
        from catalog.media_assets
        where id = ${deactivated.mediaId}::uuid
        limit 1
      `);
      const asset = (assetRows as unknown as {
        mediaId: string;
        storageBucket: string;
        storagePath: string;
      }[])[0];
      return asset ?? null;
    });
  }

  async exportBaliCatalogIdentity(): Promise<BaliCatalogIdentityExport> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      await tx.execute(sql`set transaction read only`);

      const destinationRows = await tx.execute(sql`
        with recursive bali_roots as (
          select d.id
          from catalog.destinations d
          where d.country_code = 'ID'
            and (
              d.slug in (${sql.join(BALI_DESTINATION_SLUGS.map((slug) => sql`${slug}`), sql`, `)})
              or d.slug like 'bali-%'
            )
        ),
        bali_tree as (
          select id from bali_roots
          union
          select child.id
          from catalog.destinations child
          join bali_tree parent on child.parent_id = parent.id
          where child.country_code = 'ID'
        ),
        bali_related as (
          select id from bali_tree
          union
          select parent.id
          from catalog.destinations dest
          join bali_related related on dest.id = related.id
          join catalog.destinations parent on parent.id = dest.parent_id
          where parent.country_code = 'ID'
        )
        select
          d.id::text as id,
          d.external_key as "externalKey",
          d.slug,
          d.name_en as "nameEn",
          d.name_ar as "nameAr",
          d.lifecycle_status as "lifecycleStatus",
          d.parent_id::text as "parentId",
          d.country_code as "countryCode",
          d.address_text as "addressText",
          d.latitude::float8 as latitude,
          d.longitude::float8 as longitude,
          d.website_url as "websiteUrl"
        from catalog.destinations d
        join bali_related related on related.id = d.id
        order by d.slug, d.id
      `);

      const destinations = (destinationRows as unknown as Array<{
        id: string;
        externalKey: string | null;
        slug: string;
        nameEn: string;
        nameAr: string;
        lifecycleStatus: LifecycleStatus;
        parentId: string | null;
        countryCode: string;
        addressText: string | null;
        latitude: number | null;
        longitude: number | null;
        websiteUrl: string | null;
      }>);
      const destinationIds = destinations.map((row) => row.id);

      const placeRows = destinationIds.length === 0
        ? []
        : await tx.execute(sql`
            with recursive bali_roots as (
              select d.id
              from catalog.destinations d
              where d.country_code = 'ID'
                and (
                  d.slug in (${sql.join(BALI_DESTINATION_SLUGS.map((slug) => sql`${slug}`), sql`, `)})
                  or d.slug like 'bali-%'
                )
            ),
            bali_tree as (
              select id from bali_roots
              union
              select child.id
              from catalog.destinations child
              join bali_tree parent on child.parent_id = parent.id
              where child.country_code = 'ID'
            )
            select
              p.id::text as id,
              p.external_key as "externalKey",
              p.slug,
              p.name_en as "nameEn",
              p.name_ar as "nameAr",
              p.lifecycle_status as "lifecycleStatus",
              p.destination_id::text as "destinationId",
              d.slug as "destinationSlug",
              p.address_text as "addressText",
              p.latitude::float8 as latitude,
              p.longitude::float8 as longitude,
              p.website_url as "websiteUrl",
              coalesce((
                select json_agg(
                  json_build_object('type', s.source_type, 'url', s.url)
                  order by s.source_type, s.url
                )
                from catalog.entity_sources es
                join catalog.sources s on s.id = es.source_id
                where es.entity_type = 'place'
                  and es.entity_id = p.id
                  and s.url is not null
                  and s.source_type in ('booking_platform', 'hotel_website', 'official_website')
              ), '[]'::json) as "sourceLinks"
            from catalog.places p
            join catalog.destinations d on d.id = p.destination_id
            join bali_tree tree on tree.id = p.destination_id
            order by d.slug, p.slug, p.id
          `);

      const places = placeRows as unknown as Array<{
        id: string;
        externalKey: string | null;
        slug: string;
        nameEn: string;
        nameAr: string;
        lifecycleStatus: LifecycleStatus;
        destinationId: string;
        destinationSlug: string;
        addressText: string | null;
        latitude: number | null;
        longitude: number | null;
        websiteUrl: string | null;
        sourceLinks: Array<{ type: string; url: string }> | string;
      }>;
      const placeIds = places.map((row) => row.id);

      const mappingRows = destinationIds.length === 0 && placeIds.length === 0
        ? []
        : await tx.execute(sql`
            select
              m.mapping_key as "mappingKey",
              m.place_id::text as "placeId",
              m.destination_id::text as "destinationId",
              m.supplier_code as "supplierCode",
              m.approved
            from catalog.intake_identity_mappings m
            where
              (${placeIds.length === 0 ? sql`false` : sql`m.place_id in (${sql.join(placeIds.map((id) => sql`${id}::uuid`), sql`, `)})`})
              or (${destinationIds.length === 0 ? sql`false` : sql`m.destination_id in (${sql.join(destinationIds.map((id) => sql`${id}::uuid`), sql`, `)})`})
            order by m.mapping_key, m.id
          `);

      const identityMappings = (mappingRows as unknown as Array<{
        mappingKey: string;
        placeId: string | null;
        destinationId: string | null;
        supplierCode: string | null;
        approved: boolean;
      }>).map((row) => ({
        mappingKey: row.mappingKey,
        placeId: row.placeId,
        destinationId: row.destinationId,
        supplierCode: row.supplierCode,
        approved: Boolean(row.approved),
      }));

      const mappingKeysByPlace = new Map<string, string[]>();
      const mappingKeysByDestination = new Map<string, string[]>();
      for (const mapping of identityMappings) {
        if (mapping.placeId) {
          mappingKeysByPlace.set(
            mapping.placeId,
            uniqueSorted([...(mappingKeysByPlace.get(mapping.placeId) ?? []), mapping.mappingKey]),
          );
        }
        if (mapping.destinationId) {
          mappingKeysByDestination.set(
            mapping.destinationId,
            uniqueSorted([
              ...(mappingKeysByDestination.get(mapping.destinationId) ?? []),
              mapping.mappingKey,
            ]),
          );
        }
      }

      return {
        scope: BALI_IDENTITY_EXPORT_SCOPE,
        exportedAt: new Date().toISOString(),
        statusesVisible: LIFECYCLE_STATUSES,
        destinations: destinations.map((row) => {
          const mappingKeys = mappingKeysByDestination.get(row.id) ?? [];
          return {
            id: row.id,
            externalKey: row.externalKey,
            slug: row.slug,
            nameEn: row.nameEn,
            nameAr: row.nameAr,
            aliases: mappingKeys.filter((key) => key !== row.externalKey && key !== row.slug),
            lifecycleStatus: row.lifecycleStatus,
            parentId: row.parentId,
            countryCode: row.countryCode,
            addressText: row.addressText,
            latitude: row.latitude,
            longitude: row.longitude,
            websiteUrl: row.websiteUrl,
            websiteDomain: hostnameOf(row.websiteUrl),
            mappingKeys,
          };
        }),
        places: places.map((row) => {
          const sourceLinks = Array.isArray(row.sourceLinks)
            ? row.sourceLinks
            : typeof row.sourceLinks === 'string'
              ? (JSON.parse(row.sourceLinks) as Array<{ type: string; url: string }>)
              : [];
          const officialUrls = uniqueSorted(
            sourceLinks
              .filter((link) => link.type === 'official_website' || link.type === 'hotel_website')
              .map((link) => link.url),
          );
          const websiteUrl = row.websiteUrl ?? officialUrls[0] ?? null;
          const bookingUrls = uniqueSorted(
            sourceLinks
              .filter((link) => link.type === 'booking_platform')
              .map((link) => link.url),
          );
          const mappingKeys = mappingKeysByPlace.get(row.id) ?? [];
          return {
            id: row.id,
            externalKey: row.externalKey,
            slug: row.slug,
            nameEn: row.nameEn,
            nameAr: row.nameAr,
            aliases: mappingKeys.filter((key) => key !== row.externalKey && key !== row.slug),
            lifecycleStatus: row.lifecycleStatus,
            destinationId: row.destinationId,
            destinationSlug: row.destinationSlug,
            addressText: row.addressText,
            latitude: row.latitude,
            longitude: row.longitude,
            websiteUrl,
            websiteDomain: hostnameOf(websiteUrl),
            bookingUrls,
            bookingDomains: uniqueSorted(bookingUrls.map((url) => hostnameOf(url))),
            mappingKeys,
          };
        }),
        identityMappings,
      };
    });
  }
}

function collectErrorText(err: unknown): string {
  const parts: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur instanceof Error) {
      parts.push(cur.message);
      cur = cur.cause;
      continue;
    }
    if (cur && typeof cur === 'object' && 'message' in cur) {
      parts.push(String((cur as { message: unknown }).message));
    }
    break;
  }
  return parts.join('\n');
}

function collectErrorCode(err: unknown): string {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur && typeof cur === 'object' && 'code' in cur && (cur as { code: unknown }).code) {
      return String((cur as { code: unknown }).code);
    }
    cur = cur instanceof Error ? cur.cause : undefined;
  }
  return '';
}
