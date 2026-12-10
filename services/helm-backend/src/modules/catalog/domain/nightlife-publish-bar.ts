import type { OpeningHoursPayloadInput } from './opening-hours-payload';
import { listingHoursSpan } from '../../planner/domain/opening-hours';

export type NightlifePublishCheckInput = {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  openingHours: OpeningHoursPayloadInput | unknown;
  eventDependentHours: boolean;
  sourceUrls: readonly string[];
  googleRating: number | null | undefined;
  ratingSourced: boolean;
};

export type NightlifePublishReadiness = {
  ok: boolean;
  reasons: string[];
};

/**
 * Editorial bar for curated nightlife publication.
 * Ratings must stay null unless ratingSourced is true.
 * Event-dependent venues may skip representable weekly hours when flagged.
 */
export function nightlifePublishReadiness(
  input: NightlifePublishCheckInput,
): NightlifePublishReadiness {
  const reasons: string[] = [];
  if (input.latitude == null || input.longitude == null) {
    reasons.push('missing_pin');
  }
  if (!input.eventDependentHours) {
    const hours = listingHoursSpan(input.openingHours);
    if (!hours) {
      reasons.push('missing_representable_hours');
    }
  }
  if (input.sourceUrls.length === 0) {
    reasons.push('missing_source_url');
  }
  if (input.googleRating != null && !input.ratingSourced) {
    reasons.push('rating_without_source');
  }
  return { ok: reasons.length === 0, reasons };
}
