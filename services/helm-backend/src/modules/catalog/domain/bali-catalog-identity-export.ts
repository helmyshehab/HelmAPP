import { LIFECYCLE_STATUSES, type LifecycleStatus } from './lifecycle';

export const BALI_IDENTITY_EXPORT_SCOPE = 'bali';

export const BALI_DESTINATION_SLUGS = [
  'bali',
  'canggu',
  'ubud',
  'seminyak',
  'uluwatu',
] as const;

export type BaliCatalogIdentityDestination = {
  id: string;
  externalKey: string | null;
  slug: string;
  nameEn: string;
  nameAr: string;
  aliases: string[];
  lifecycleStatus: LifecycleStatus;
  parentId: string | null;
  countryCode: string;
  addressText: string | null;
  latitude: number | null;
  longitude: number | null;
  websiteUrl: string | null;
  websiteDomain: string | null;
  mappingKeys: string[];
};

export type BaliCatalogIdentityPlace = {
  id: string;
  externalKey: string | null;
  slug: string;
  nameEn: string;
  nameAr: string;
  aliases: string[];
  lifecycleStatus: LifecycleStatus;
  destinationId: string;
  destinationSlug: string;
  addressText: string | null;
  latitude: number | null;
  longitude: number | null;
  websiteUrl: string | null;
  websiteDomain: string | null;
  bookingUrls: string[];
  bookingDomains: string[];
  mappingKeys: string[];
};

export type BaliCatalogIdentityMapping = {
  mappingKey: string;
  placeId: string | null;
  destinationId: string | null;
  supplierCode: string | null;
  approved: boolean;
};

export type BaliCatalogIdentityExport = {
  scope: typeof BALI_IDENTITY_EXPORT_SCOPE;
  exportedAt: string;
  statusesVisible: readonly LifecycleStatus[];
  destinations: BaliCatalogIdentityDestination[];
  places: BaliCatalogIdentityPlace[];
  identityMappings: BaliCatalogIdentityMapping[];
};

export function hostnameOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.trim().toLowerCase();
    return host || null;
  } catch {
    return null;
  }
}

export function uniqueSorted(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))].sort();
}

export function emptyBaliCatalogIdentityExport(exportedAt = new Date().toISOString()): BaliCatalogIdentityExport {
  return {
    scope: BALI_IDENTITY_EXPORT_SCOPE,
    exportedAt,
    statusesVisible: LIFECYCLE_STATUSES,
    destinations: [],
    places: [],
    identityMappings: [],
  };
}
