import type { OpeningHoursPayloadInput } from './opening-hours-payload';
import { listingHoursSpan } from '../../planner/domain/opening-hours';

export type DiningPublishCheckInput = {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  openingHours: OpeningHoursPayloadInput | unknown;
  sourceUrls: readonly string[];
  googleRating: number | null | undefined;
  ratingSourced: boolean;
};

export type DiningPublishReadiness = {
  ok: boolean;
  reasons: string[];
};

/**
 * Editorial bar for curated dining publication (not wired to every admin path yet).
 * Ratings must stay null unless ratingSourced is true.
 */
export function diningPublishReadiness(input: DiningPublishCheckInput): DiningPublishReadiness {
  const reasons: string[] = [];
  if (input.latitude == null || input.longitude == null) {
    reasons.push('missing_pin');
  }
  const hours = listingHoursSpan(input.openingHours);
  if (!hours) {
    reasons.push('missing_representable_hours');
  }
  if (input.sourceUrls.length === 0) {
    reasons.push('missing_source_url');
  }
  if (input.googleRating != null && !input.ratingSourced) {
    reasons.push('rating_without_source');
  }
  return { ok: reasons.length === 0, reasons };
}