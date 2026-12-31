import { AppException } from '../../../common/errors/app.exception';

const UNUSABLE_COVER_ALTS = new Set(['bangok', 'koh']);

/** True when `value` is a real IANA timezone name such as Asia/Bangkok. */
export function isIanaTimeZone(value: string): boolean {
  const timeZone = value.trim();
  // Intl also accepts numeric UTC offsets on newer runtimes.
  if (!timeZone || /^[+-]/.test(timeZone)) return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function normalizeDestinationTimeZone(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const timeZone = value.trim();
  if (!timeZone) return null;
  if (!isIanaTimeZone(timeZone)) {
    throw AppException.validation(
      'Timezone must be an IANA name such as Asia/Bangkok',
    );
  }
  return timeZone;
}

export function isUsableCoverAlt(value: string): boolean {
  const alt = value.trim();
  if (alt.length < 4 || alt.length > 500) return false;
  const lower = alt.toLowerCase();
  if (lower.includes('staging probe')) return false;
  if (UNUSABLE_COVER_ALTS.has(lower)) return false;
  return true;
}

export function normalizeCoverAltEn(value: string | undefined | null): string {
  const alt = value?.trim() ?? '';
  if (!alt) {
    throw AppException.validation('altTextEn is required');
  }
  if (alt.length > 500) {
    throw AppException.validation('altTextEn must be at most 500 characters');
  }
  if (!isUsableCoverAlt(alt)) {
    throw AppException.validation(
      'altTextEn must describe the photograph, not a probe label or truncated place name',
    );
  }
  return alt;
}

export function normalizeCoverAltAr(value: string | undefined | null): string | null {
  const alt = value?.trim() ?? '';
  if (alt.length > 500) {
    throw AppException.validation('altTextAr must be at most 500 characters');
  }
  return alt.length > 0 ? alt : null;
}
