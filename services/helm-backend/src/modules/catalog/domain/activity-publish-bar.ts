import type { OpeningHoursPayloadInput } from './opening-hours-payload';
import { listingHoursSpan } from '../../planner/domain/opening-hours';

export type ActivityPublishCheckInput = {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  openingHours: OpeningHoursPayloadInput | unknown;
  durationMinutes: number | null | undefined;
  sourceUrls: readonly string[];
  isClosed: boolean;
  /** Paid offer, explicit_free offer, or free_attraction with no active offer. */
  hasBookableOrFreeEntry: boolean;
  areaId: string | null | undefined;
};

export type ActivityPublishReadiness = {
  ok: boolean;
  reasons: string[];
};

/**
 * Editorial bar for curated activity/experience publication.
 * Fail closed: pin, area, representable hours, duration, price-or-free, not closed.
 */
export function activityPublishReadiness(input: ActivityPublishCheckInput): ActivityPublishReadiness {
  const reasons: string[] = [];
  if (input.latitude == null || input.longitude == null) {
    reasons.push('missing_pin');
  }
  if (!input.areaId) {
    reasons.push('missing_area');
  }
  const hours = listingHoursSpan(input.openingHours);
  if (!hours) {
    reasons.push('missing_representable_hours');
  }
  if (input.durationMinutes == null || input.durationMinutes <= 0) {
    reasons.push('missing_duration');
  }
  if (input.sourceUrls.length === 0) {
    reasons.push('missing_source_url');
  }
  if (input.isClosed) {
    reasons.push('marked_closed');
  }
  if (!input.hasBookableOrFreeEntry) {
    reasons.push('missing_price_or_free_entry');
  }
  return { ok: reasons.length === 0, reasons };
}
