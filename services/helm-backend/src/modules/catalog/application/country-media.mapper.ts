import {
  COUNTRY_MEDIA_ROLES,
  type CountryMediaPlatform,
  type CountryMediaRole,
} from '../../../infrastructure/storage/catalog-media';

export type CountryMediaAssetRow = {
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
};

/** Traveler-facing country media. Never includes storage paths or credentials. */
export type CatalogCountryMediaPublic = {
  url: string;
  expiresAt: string;
  altTextEn?: string;
  altTextAr?: string;
};

export type CountryMediaResolvedMap = {
  portrait?: CatalogCountryMediaPublic;
  hero?: CatalogCountryMediaPublic;
  cover?: CatalogCountryMediaPublic;
};

export type CountryMediaStaffSlot = {
  role: CountryMediaRole;
  platform: CountryMediaPlatform | string;
  mediaId: string;
  storageBucket: string;
  storagePath: string;
  altTextEn: string | null;
  altTextAr: string | null;
  attribution: string | null;
  sourceUrl: string | null;
  previewUrl?: string;
  expiresAt?: string;
};

/**
 * Prefer platform-specific row, else shared, for one role.
 * No cross-role fallback.
 */
export function pickCountryMediaForPlatform(
  rows: CountryMediaAssetRow[],
  role: CountryMediaRole,
  platform: 'web' | 'mobile',
): CountryMediaAssetRow | null {
  const forRole = rows.filter((row) => row.role === role);
  const exact = forRole.find((row) => row.platform === platform);
  if (exact) return exact;
  const shared = forRole.find((row) => row.platform === 'shared');
  return shared ?? null;
}

export function toPublicCountryMedia(
  row: Pick<CountryMediaAssetRow, 'altTextEn' | 'altTextAr'>,
  url: string,
  expiresAt: Date | string,
): CatalogCountryMediaPublic {
  const altTextEn = row.altTextEn?.trim();
  const altTextAr = row.altTextAr?.trim();
  const media: CatalogCountryMediaPublic = {
    url,
    expiresAt:
      typeof expiresAt === 'string' ? expiresAt : expiresAt.toISOString(),
  };
  if (altTextEn) media.altTextEn = altTextEn;
  if (altTextAr) media.altTextAr = altTextAr;
  return media;
}

export function emptyCountryMediaMap(): CountryMediaResolvedMap {
  return {};
}

export function countryMediaRoles(): readonly CountryMediaRole[] {
  return COUNTRY_MEDIA_ROLES;
}
