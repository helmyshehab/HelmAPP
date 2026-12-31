import { randomUUID } from 'node:crypto';
import { AppException } from '../../common/errors/app.exception';
import {
  BOOKING_DOCUMENTS_BUCKET,
  CATALOG_COVER_MAX_BYTES,
  CATALOG_COVER_MIME_TYPES,
  CATALOG_MEDIA_BUCKET,
  COUNTRY_MEDIA_BUCKET,
  PLACE_COVER_BUCKET,
  PACKAGE_COVER_BUCKET,
  type CatalogCoverMimeType,
} from '../ports/storage.port';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COUNTRY_CODE_RE = /^[A-Za-z]{2}$/;

export const COUNTRY_MEDIA_ROLES = ['portrait', 'hero', 'cover'] as const;
export type CountryMediaRole = (typeof COUNTRY_MEDIA_ROLES)[number];

export const COUNTRY_MEDIA_PLATFORMS = ['shared', 'web', 'mobile'] as const;
export type CountryMediaPlatform = (typeof COUNTRY_MEDIA_PLATFORMS)[number];

export function isCountryMediaRole(value: string): value is CountryMediaRole {
  return (COUNTRY_MEDIA_ROLES as readonly string[]).includes(value);
}

export function isCountryMediaPlatform(
  value: string,
): value is CountryMediaPlatform {
  return (COUNTRY_MEDIA_PLATFORMS as readonly string[]).includes(value);
}

const EXT_BY_MIME: Record<CatalogCoverMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type ValidatedCatalogCoverImage = {
  mimeType: CatalogCoverMimeType;
  extension: string;
  byteSize: number;
  body: Uint8Array;
};

/** Covers smaller than this cannot fill an Explore thumbnail. */
export const CATALOG_COVER_MIN_EDGE = 64;

function readUInt16BE(body: Uint8Array, offset: number): number | null {
  if (offset + 1 >= body.length) return null;
  return (body[offset]! << 8) | body[offset + 1]!;
}

function readUInt24LE(body: Uint8Array, offset: number): number | null {
  if (offset + 2 >= body.length) return null;
  return body[offset]! | (body[offset + 1]! << 8) | (body[offset + 2]! << 16);
}

function jpegDimensions(body: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 8 < body.length) {
    if (body[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = body[offset + 1]!;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const size = readUInt16BE(body, offset + 2);
    if (size == null || size < 2) return null;
    const sof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (sof) {
      const height = readUInt16BE(body, offset + 5);
      const width = readUInt16BE(body, offset + 7);
      if (width == null || height == null) return null;
      return { width, height };
    }
    offset += 2 + size;
  }
  return null;
}

function pngDimensions(body: Uint8Array): { width: number; height: number } | null {
  if (body.length < 24) return null;
  const width =
    (body[16]! << 24) | (body[17]! << 16) | (body[18]! << 8) | body[19]!;
  const height =
    (body[20]! << 24) | (body[21]! << 16) | (body[22]! << 8) | body[23]!;
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

function webpDimensions(body: Uint8Array): { width: number; height: number } | null {
  if (body.length < 30) return null;
  const chunk = String.fromCharCode(body[12]!, body[13]!, body[14]!, body[15]!);
  if (chunk === 'VP8X') {
    const width = readUInt24LE(body, 24);
    const height = readUInt24LE(body, 27);
    if (width == null || height == null) return null;
    return { width: width + 1, height: height + 1 };
  }
  if (chunk === 'VP8L' && body.length >= 25 && body[20] === 0x2f) {
    const bits = body[21]! | (body[22]! << 8) | (body[23]! << 16) | (body[24]! << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ' && body.length >= 30) {
    const width = (body[26]! | (body[27]! << 8)) & 0x3fff;
    const height = (body[28]! | (body[29]! << 8)) & 0x3fff;
    if (width <= 0 || height <= 0) return null;
    return { width, height };
  }
  return null;
}

export function readCatalogCoverDimensions(
  body: Uint8Array,
  mimeType: CatalogCoverMimeType,
): { width: number; height: number } | null {
  if (mimeType === 'image/jpeg') return jpegDimensions(body);
  if (mimeType === 'image/png') return pngDimensions(body);
  return webpDimensions(body);
}

function isCatalogCoverMime(value: string): value is CatalogCoverMimeType {
  return (CATALOG_COVER_MIME_TYPES as readonly string[]).includes(value);
}

/** Detect image type from magic bytes. Rejects non-images and ambiguous payloads. */
export function detectCatalogCoverMime(body: Uint8Array): CatalogCoverMimeType | null {
  if (body.length < 12) return null;

  // JPEG: FF D8 FF
  if (body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    body[0] === 0x89 &&
    body[1] === 0x50 &&
    body[2] === 0x4e &&
    body[3] === 0x47 &&
    body[4] === 0x0d &&
    body[5] === 0x0a &&
    body[6] === 0x1a &&
    body[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  const riff =
    body[0] === 0x52 &&
    body[1] === 0x49 &&
    body[2] === 0x46 &&
    body[3] === 0x46;
  const webp =
    body[8] === 0x57 &&
    body[9] === 0x45 &&
    body[10] === 0x42 &&
    body[11] === 0x50;
  if (riff && webp) return 'image/webp';

  return null;
}

/**
 * Validate cover bytes: size, magic-byte type, optional declared Content-Type match.
 * Does not trust client-declared MIME alone.
 */
export function validateCatalogCoverImage(
  body: Uint8Array,
  declaredContentType?: string | null,
): ValidatedCatalogCoverImage {
  if (!(body instanceof Uint8Array) || body.byteLength === 0) {
    throw AppException.validation('Cover image file is required');
  }
  if (body.byteLength > CATALOG_COVER_MAX_BYTES) {
    throw AppException.validation(
      `Cover image must be at most ${CATALOG_COVER_MAX_BYTES} bytes (5 MiB)`,
    );
  }

  const detected = detectCatalogCoverMime(body);
  if (!detected) {
    throw AppException.validation(
      'Cover image must be a JPEG, PNG, or WebP file (content did not match)',
    );
  }

  if (declaredContentType) {
    const normalized = declaredContentType.split(';')[0]?.trim().toLowerCase() ?? '';
    // Allow image/jpg as a common alias for image/jpeg.
    const declared =
      normalized === 'image/jpg' ? 'image/jpeg' : normalized;
    if (declared && isCatalogCoverMime(declared) && declared !== detected) {
      throw AppException.validation(
        `Cover Content-Type (${declared}) does not match file contents (${detected})`,
      );
    }
    if (declared && !isCatalogCoverMime(declared) && declared !== 'application/octet-stream') {
      throw AppException.validation(
        'Cover image Content-Type must be image/jpeg, image/png, or image/webp',
      );
    }
  }

  const dimensions = readCatalogCoverDimensions(body, detected);
  if (
    !dimensions ||
    dimensions.width < CATALOG_COVER_MIN_EDGE ||
    dimensions.height < CATALOG_COVER_MIN_EDGE
  ) {
    throw AppException.validation(
      `Cover image must be at least ${CATALOG_COVER_MIN_EDGE}×${CATALOG_COVER_MIN_EDGE} pixels`,
    );
  }

  return {
    mimeType: detected,
    extension: EXT_BY_MIME[detected],
    byteSize: body.byteLength,
    body,
  };
}

export function assertSafeStorageSegment(value: string, label: string): string {
  const trimmed = value.trim();
  if (!UUID_RE.test(trimmed)) {
    throw AppException.validation(`${label} must be a UUID`);
  }
  return trimmed.toLowerCase();
}

function buildEntityCoverObjectPath(input: {
  entityFolder: 'destinations' | 'places' | 'packages';
  entityId: string;
  entityLabel: string;
  objectId?: string;
  extension: string;
}): string {
  const entityId = assertSafeStorageSegment(input.entityId, input.entityLabel);
  const objectId = assertSafeStorageSegment(
    input.objectId ?? randomUUID(),
    'objectId',
  );
  const ext = input.extension.trim().toLowerCase().replace(/^\./, '');
  if (!/^(jpg|jpeg|png|webp)$/.test(ext)) {
    throw AppException.validation('Cover file extension must be jpg, jpeg, png, or webp');
  }
  const normalizedExt = ext === 'jpeg' ? 'jpg' : ext;
  return `${input.entityFolder}/${entityId}/cover/${objectId}.${normalizedExt}`;
}

/**
 * Safe object path for a destination cover.
 * Shape: destinations/{destinationId}/cover/{objectId}.{ext}
 */
export function buildDestinationCoverObjectPath(input: {
  destinationId: string;
  objectId?: string;
  extension: string;
}): string {
  return buildEntityCoverObjectPath({
    entityFolder: 'destinations',
    entityId: input.destinationId,
    entityLabel: 'destinationId',
    objectId: input.objectId,
    extension: input.extension,
  });
}

/**
 * Safe object path for a place cover.
 * Shape: places/{placeId}/cover/{objectId}.{ext}
 */
export function buildPlaceCoverObjectPath(input: {
  placeId: string;
  objectId?: string;
  extension: string;
}): string {
  return buildEntityCoverObjectPath({
    entityFolder: 'places',
    entityId: input.placeId,
    entityLabel: 'placeId',
    objectId: input.objectId,
    extension: input.extension,
  });
}

/**
 * Safe object path for a package cover.
 * Shape: packages/{packageId}/cover/{objectId}.{ext}
 */
export function buildPackageCoverObjectPath(input: {
  packageId: string;
  objectId?: string;
  extension: string;
}): string {
  return buildEntityCoverObjectPath({
    entityFolder: 'packages',
    entityId: input.packageId,
    entityLabel: 'packageId',
    objectId: input.objectId,
    extension: input.extension,
  });
}

/** ISO-3166-1 alpha-2 country code segment for storage paths. */
export function assertSafeCountryCodeSegment(value: string): string {
  const trimmed = value.trim();
  if (!COUNTRY_CODE_RE.test(trimmed)) {
    throw AppException.validation('countryCode must be a 2-letter ISO code');
  }
  return trimmed.toUpperCase();
}

export function assertCountryMediaRole(value: string): CountryMediaRole {
  const trimmed = value.trim().toLowerCase();
  if (!isCountryMediaRole(trimmed)) {
    throw AppException.validation(
      'Country media role must be portrait, hero, or cover',
    );
  }
  return trimmed;
}

export function assertCountryMediaPlatform(value: string): CountryMediaPlatform {
  const trimmed = value.trim().toLowerCase();
  if (!isCountryMediaPlatform(trimmed)) {
    throw AppException.validation(
      'Country media platform must be shared, web, or mobile',
    );
  }
  return trimmed;
}

/**
 * Safe object path for country media.
 * Shape: countries/{countryCode}/{role}/{platform}/{objectId}.{ext}
 */
export function buildCountryMediaObjectPath(input: {
  countryCode: string;
  role: CountryMediaRole | string;
  platform: CountryMediaPlatform | string;
  objectId?: string;
  extension: string;
}): string {
  const countryCode = assertSafeCountryCodeSegment(input.countryCode);
  const role = assertCountryMediaRole(String(input.role));
  const platform = assertCountryMediaPlatform(String(input.platform));
  const objectId = assertSafeStorageSegment(
    input.objectId ?? randomUUID(),
    'objectId',
  );
  const ext = input.extension.trim().toLowerCase().replace(/^\./, '');
  if (!/^(jpg|jpeg|png|webp)$/.test(ext)) {
    throw AppException.validation('Cover file extension must be jpg, jpeg, png, or webp');
  }
  const normalizedExt = ext === 'jpeg' ? 'jpg' : ext;
  return `countries/${countryCode}/${role}/${platform}/${objectId}.${normalizedExt}`;
}

export function assertCatalogMediaBucket(bucket: string): string {
  const trimmed = bucket.trim();
  if (
    trimmed !== CATALOG_MEDIA_BUCKET
    && trimmed !== PLACE_COVER_BUCKET
    && trimmed !== PACKAGE_COVER_BUCKET
    && trimmed !== COUNTRY_MEDIA_BUCKET
    && trimmed !== BOOKING_DOCUMENTS_BUCKET
  ) {
    throw AppException.validation(
      `Unsupported storage bucket: ${bucket}`,
    );
  }
  return trimmed;
}

/** Reject path traversal and absolute paths before talking to storage. */
export function assertSafeObjectPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
    throw AppException.validation('Invalid storage object path');
  }
  if (!/^[a-z0-9/._-]+$/i.test(trimmed)) {
    throw AppException.validation('Invalid storage object path characters');
  }
  return trimmed;
}
