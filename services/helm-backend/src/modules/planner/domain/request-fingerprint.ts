import { createHash } from 'node:crypto';
import type { NormalizedPlannerRequest } from './types';

/** Canonical fingerprint of normalized traveler input (not plan selections). */
export function fingerprintNormalizedRequest(
  normalized: NormalizedPlannerRequest,
): string {
  const payload = {
    destinationScope: normalized.destinationScope,
    dateMode: normalized.dateMode,
    candidateCheckIns: normalized.candidateCheckIns,
    nights: normalized.nights,
    adults: normalized.adults,
    childrenAges: normalized.childrenAges,
    requireWholeUnit: normalized.requireWholeUnit,
    occupancyCode: normalized.occupancyCode,
    budgetAmountMinor: normalized.budgetAmountMinor,
    budgetCurrency: normalized.budgetCurrency,
    budgetKind: normalized.budgetKind,
    budgetInclusions: [...normalized.budgetInclusions].sort(),
    interests: normalized.interests,
    pace: normalized.pace,
    restrictions: {
      dietary: [...normalized.restrictions.dietary].sort(),
      accessibility: [...normalized.restrictions.accessibility].sort(),
      safety: [...normalized.restrictions.safety].sort(),
      minAgeYears: normalized.restrictions.minAgeYears,
      excludedPlaceIds: [...normalized.restrictions.excludedPlaceIds].sort(),
      excludedExperienceIds: [...normalized.restrictions.excludedExperienceIds].sort(),
      excludedTags: [...normalized.restrictions.excludedTags].sort(),
    },
    marketCode: normalized.marketCode,
    displayCurrency: normalized.displayCurrency,
    allInMockBudget: normalized.allInMockBudget,
    departureAirportCode: normalized.departureAirportCode,
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
