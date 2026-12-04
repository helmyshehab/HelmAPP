import type {
  CountryAdmin,
  CountryMediaPlatform,
  CountryMediaRole,
} from "@helm/api-client-ts";
import {
  COVER_ACCEPT,
  COVER_MAX_BYTES,
  COVER_MIME_TYPES,
  validateAltTextAr,
  validateAltTextEn,
  validateCoverFile,
} from "../destinations/cover";

export {
  COVER_ACCEPT,
  COVER_MAX_BYTES,
  COVER_MIME_TYPES,
  validateAltTextAr,
  validateAltTextEn,
  validateCoverFile,
};

export const COUNTRY_MEDIA_ROLES: CountryMediaRole[] = [
  "portrait",
  "hero",
  "cover",
];

export const COUNTRY_MEDIA_PLATFORMS: CountryMediaPlatform[] = [
  "shared",
  "web",
  "mobile",
];

export type CountryMediaSlotView = {
  role: CountryMediaRole;
  platform: CountryMediaPlatform;
  url: string | null;
  altTextEn: string;
  altTextAr: string;
  attribution: string;
  sourceUrl: string;
  mediaId?: string;
  expiresAt?: string;
};

export function roleLabel(role: CountryMediaRole): string {
  switch (role) {
    case "portrait":
      return "Atlas portrait";
    case "hero":
      return "Country hero";
    case "cover":
      return "Shared cover";
    default:
      return role;
  }
}

export function platformLabel(platform: CountryMediaPlatform): string {
  switch (platform) {
    case "shared":
      return "Shared";
    case "web":
      return "Web";
    case "mobile":
      return "Mobile";
    default:
      return platform;
  }
}

export function slotFromCountry(
  country: CountryAdmin,
  role: CountryMediaRole,
  platform: CountryMediaPlatform,
): CountryMediaSlotView | null {
  const match = (country.media ?? []).find(
    (item) => item.role === role && item.platform === platform,
  );
  if (!match) return null;
  return {
    role,
    platform,
    url: match.previewUrl ?? null,
    altTextEn: match.altTextEn?.trim() ?? "",
    altTextAr: match.altTextAr?.trim() ?? "",
    attribution: match.attribution?.trim() ?? "",
    sourceUrl: match.sourceUrl?.trim() ?? "",
    mediaId: match.mediaId,
    expiresAt: match.expiresAt,
  };
}

export function validateAttribution(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length > 1000) {
    return "Attribution must be at most 1000 characters.";
  }
  return null;
}

export function validateSourceUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2000) {
    return "Source URL must be at most 2000 characters.";
  }
  try {
    // eslint-disable-next-line no-new
    new URL(trimmed);
  } catch {
    return "Source URL must be a valid URL.";
  }
  return null;
}
