import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import {
  STORAGE_PORT,
  CATALOG_MEDIA_BUCKET,
  PLACE_COVER_BUCKET,
  COUNTRY_MEDIA_BUCKET,
  CATALOG_COVER_URL_TTL_SECONDS,
  type StoragePort,
} from '../../../infrastructure/ports/storage.port';
import { CATEGORY_GROUPS, isPlaceCategory } from '../domain/categories';
import { CatalogRepository } from '../infrastructure/catalog.repository';
import { toPublicCatalogCover, type CatalogCoverRow } from './destination-cover.mapper';
import {
  countryMediaRoles,
  emptyCountryMediaMap,
  pickCountryMediaForPlatform,
  toPublicCountryMedia,
  type CountryMediaAssetRow,
  type CountryMediaResolvedMap,
} from './country-media.mapper';
import {
  assertNoInternalLeak,
  toPublicDestination,
  toPublicPlace,
} from './public-catalog.mapper';

@Injectable()
export class CatalogQueryService {
  constructor(
    @Inject(CatalogRepository) private readonly repo: CatalogRepository,
    @Optional() @Inject(STORAGE_PORT) private readonly storage?: StoragePort | null,
  ) {}

  async listPublicDestinations(query: {
    country?: string;
    featured?: boolean;
    q?: string;
    limit?: number;
    offset?: number;
  }) {
    const result = await this.repo.listDestinations({
      country: query.country?.toUpperCase(),
      featured: query.featured,
      q: query.q,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      publicOnly: true,
    });
    const coverById = await this.repo.listPublicDestinationCovers(
      result.items.map((row) => String(row.id)),
    );
    const items = await Promise.all(result.items.map(async (row) => {
      const body = toPublicDestination(row) as Record<string, unknown>;
      const coverRow = coverById.get(String(row.id));
      const cover = await this.resolveCover(coverRow, CATALOG_MEDIA_BUCKET);
      if (cover) body.cover = cover;
      return body;
    }));
    const response = { ...result, items };
    assertNoInternalLeak(response);
    return response;
  }

  async getPublicDestination(slug: string) {
    const row = await this.repo.getDestinationBySlug(slug, true);
    if (!row) throw AppException.notFound(`Destination not found: ${slug}`);
    const body = toPublicDestination(row) as Record<string, unknown>;
    const coverRow = await this.repo.getActiveDestinationCover(String(row.id));
    const cover = await this.resolveCover(coverRow, CATALOG_MEDIA_BUCKET);
    if (cover) body.cover = cover;
    assertNoInternalLeak(body);
    return body;
  }

  async listPublicPlaces(query: {
    country?: string;
    city?: string;
    area?: string;
    destinationSlug?: string;
    category?: string;
    subcategory?: string;
    minRating?: number;
    priceLevel?: number;
    tag?: string;
    featured?: boolean;
    q?: string;
    sort?: 'name' | 'rating' | 'updated';
    limit?: number;
    offset?: number;
  }) {
    if (query.category && !isPlaceCategory(query.category)) {
      throw AppException.validation(`Invalid category: ${query.category}`);
    }
    if (query.priceLevel != null && (query.priceLevel < 1 || query.priceLevel > 4)) {
      throw AppException.validation('priceLevel must be 1–4');
    }
    if (query.minRating != null && (query.minRating < 0 || query.minRating > 10)) {
      throw AppException.validation('minRating out of range');
    }
    if (query.country && !/^[A-Za-z]{2}$/.test(query.country)) {
      throw AppException.validation('country must be ISO-3166 alpha-2');
    }
    if (query.destinationSlug != null && query.destinationSlug.trim().length === 0) {
      throw AppException.validation('destinationSlug must be non-empty when provided');
    }
    if (query.limit != null && (query.limit < 1 || query.limit > 100)) {
      throw AppException.validation('limit must be 1–100');
    }
    if (query.offset != null && query.offset < 0) {
      throw AppException.validation('offset must be >= 0');
    }

    const result = await this.repo.listPlaces({
      country: query.country?.toUpperCase(),
      city: query.city,
      area: query.area,
      destinationSlug: query.destinationSlug?.trim(),
      category: query.category,
      subcategory: query.subcategory,
      minRating: query.minRating,
      priceLevel: query.priceLevel,
      tags: query.tag ? [query.tag] : undefined,
      featured: query.featured,
      q: query.q,
      sort: query.sort ?? 'name',
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      publicOnly: true,
    });
    const coverById = await this.repo.listPublicPlaceCovers(
      result.items.map((row) => String(row.id)),
    );
    const items = await Promise.all(result.items.map(async (row) => {
      const place = toPublicPlace(row) as Record<string, unknown>;
      const coverRow = coverById.get(String(row.id));
      const cover = await this.resolveCover(coverRow, PLACE_COVER_BUCKET);
      if (cover) place.cover = cover;
      return place;
    }));
    const body = { ...result, items };
    assertNoInternalLeak(body);
    return body;
  }

  async getPublicPlace(slug: string) {
    const row = await this.repo.getPlaceBySlug(slug, true);
    if (!row) throw AppException.notFound(`Place not found: ${slug}`);
    const placeId = String(row.id);
    const category = String(row.category);
    const [media, tags, details, coverRow] = await Promise.all([
      this.repo.listPublicMediaForPlace(placeId),
      this.repo.listPublicTagsForPlace(placeId),
      this.repo.getPublicPlaceDetails(placeId, category),
      this.repo.getActivePlaceCover(placeId),
    ]);
    // List endpoints stay lean — category details only on the detail route.
    // Keep legacy media[] (PublicMediaRef) for detail; traveler-safe cover is separate.
    const body: Record<string, unknown> = {
      ...toPublicPlace(row),
      tags,
      media,
      details: details ?? null,
    };
    const cover = await this.resolveCover(coverRow, PLACE_COVER_BUCKET);
    if (cover) body.cover = cover;
    assertNoInternalLeak(body);
    return body;
  }

  private async resolveCover(row: CatalogCoverRow | null | undefined, bucket: string) {
    if (!row || !this.storage || row.storageBucket !== bucket) return;
    try {
      const url = await this.storage.createSignedDownloadUrl(
        row.storagePath, CATALOG_COVER_URL_TTL_SECONDS, bucket,
      );
      return toPublicCatalogCover(row, url);
    } catch {
      // Place discovery remains available when storage signing is unavailable.
      return undefined;
    }
  }

  listCategories() {
    return { items: CATEGORY_GROUPS };
  }

  async listTags() {
    const items = await this.repo.listTags(true);
    return { items };
  }

  async listCountries(query: {
    active?: boolean;
    q?: string;
    limit?: number;
    offset?: number;
    includeMedia?: boolean;
    platform?: 'web' | 'mobile';
  }) {
    const result = await this.repo.listCountries({
      active: query.active,
      q: query.q,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    });
    if (!query.includeMedia) return result;

    const platform = query.platform ?? 'web';
    const codes = result.items.map((row) => String(row.code));
    const mediaByCode = await this.resolvePublicCountryMediaMap(codes, platform);
    const items = result.items.map((row) => {
      const body = { ...row } as Record<string, unknown>;
      const media = mediaByCode.get(String(row.code).toUpperCase());
      if (media && Object.keys(media).length > 0) body.media = media;
      assertNoInternalLeak(body);
      return body;
    });
    return { ...result, items };
  }

  async getCountry(
    code: string,
    query: { platform?: 'web' | 'mobile' } = {},
  ) {
    const country = await this.repo.getCountryByCode(code);
    if (!country) throw AppException.notFound('Country not found');
    const platform = query.platform ?? 'web';
    const mediaByCode = await this.resolvePublicCountryMediaMap(
      [String(country.code)],
      platform,
    );
    const body = { ...country } as Record<string, unknown>;
    const media = mediaByCode.get(String(country.code).toUpperCase());
    if (media && Object.keys(media).length > 0) body.media = media;
    assertNoInternalLeak(body);
    return body;
  }

  private async resolvePublicCountryMediaMap(
    countryCodes: string[],
    platform: 'web' | 'mobile',
  ): Promise<Map<string, CountryMediaResolvedMap>> {
    const rows = await this.repo.listCountryMedia({
      countryCodes,
      publicOnly: true,
    });
    const byCode = new Map<string, CountryMediaAssetRow[]>();
    for (const row of rows) {
      if (row.storageBucket !== COUNTRY_MEDIA_BUCKET) continue;
      const code = row.countryCode.toUpperCase();
      const list = byCode.get(code) ?? [];
      list.push(row);
      byCode.set(code, list);
    }

    const expiresAt = new Date(
      Date.now() + CATALOG_COVER_URL_TTL_SECONDS * 1000,
    ).toISOString();
    const out = new Map<string, CountryMediaResolvedMap>();

    for (const [code, list] of byCode) {
      const resolved = emptyCountryMediaMap();
      for (const role of countryMediaRoles()) {
        const picked = pickCountryMediaForPlatform(list, role, platform);
        if (!picked || !this.storage) continue;
        try {
          const url = await this.storage.createSignedDownloadUrl(
            picked.storagePath,
            CATALOG_COVER_URL_TTL_SECONDS,
            COUNTRY_MEDIA_BUCKET,
          );
          resolved[role] = toPublicCountryMedia(picked, url, expiresAt);
        } catch {
          // Country listing remains available when storage signing fails.
        }
      }
      if (Object.keys(resolved).length > 0) out.set(code, resolved);
    }

    // Ensure codes with no media still have an empty entry skipped by callers.
    return out;
  }

  async listCities(query: {
    country?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) {
    return this.repo.listCities({
      country: query.country,
      q: query.q,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    });
  }
}
