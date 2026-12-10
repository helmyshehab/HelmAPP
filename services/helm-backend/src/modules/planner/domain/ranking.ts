import {
  isNightlifeTagged,
  nightlifeAreaProximityScore,
} from './nightlife-preferences';
import type { ExperienceCandidate, StayCandidate } from './types';
import { partyFit } from './travel-party';

export const RANK_WEIGHTS = {
  interest: 30,
  budget: 25,
  editorial: 20,
  geography: 15,
  season: 10,
} as const;

const PER_SLOT_CAP = 8;
const TOTAL_SEARCH_CAP = 40;

export function cappedStayCandidates(ranked: StayCandidate[]): StayCandidate[] {
  return ranked.slice(0, Math.min(PER_SLOT_CAP, TOTAL_SEARCH_CAP));
}

export function cappedExperienceCandidates(ranked: ExperienceCandidate[]): ExperienceCandidate[] {
  return ranked.slice(0, Math.min(PER_SLOT_CAP * 2, TOTAL_SEARCH_CAP));
}

function interestScore(tags: string[], interestTags: string[]): number {
  if (interestTags.length === 0) return 0.5;
  const set = new Set(tags);
  let hits = 0;
  for (const t of interestTags) if (set.has(t)) hits += 1;
  return Math.min(1, hits / Math.max(1, Math.min(3, interestTags.length)));
}

function editorialScore(
  isFeatured: boolean,
  ratingValue: number | null,
  storedScore?: number | null,
): number {
  if (storedScore != null) return Math.min(1, Math.max(0, storedScore / 100));
  const rating = ratingValue == null ? 0.5 : Math.min(1, Math.max(0, ratingValue / 5));
  return (isFeatured ? 0.6 : 0.3) * 0.5 + rating * 0.5;
}

function geographyScore(areaSlug: string | null, preferredArea: string | null): number {
  if (!preferredArea || !areaSlug) return 0.5;
  return areaSlug === preferredArea ? 1 : 0.4;
}

function seasonScore(_candidate: StayCandidate | ExperienceCandidate): number {
  // Seasonality data is sparse in the pilot; keep a stable neutral score.
  return 0.5;
}

function budgetFitScore(kind: 'stay' | 'experience'): number {
  // Detailed budget fit is applied after estimate; shortlist uses a neutral prior.
  return kind === 'stay' ? 0.6 : 0.55;
}

export type EditorialRankWeights = {
  interest: number;
  budget: number;
  editorial: number;
  geography: number;
  season: number;
};

function weighted(
  parts: { interest: number; budget: number; editorial: number; geography: number; season: number },
  weights: EditorialRankWeights = RANK_WEIGHTS,
): number {
  return (
    parts.interest * weights.interest +
    parts.budget * weights.budget +
    parts.editorial * weights.editorial +
    parts.geography * weights.geography +
    parts.season * weights.season
  );
}

export function preferenceScoreForStay(
  stay: StayCandidate,
  interestTags: string[],
  preferredArea: string | null = null,
): number {
  return weighted({
    interest: interestScore(stay.tags, interestTags),
    budget: budgetFitScore('stay'),
    editorial: editorialScore(stay.isFeatured, stay.ratingValue),
    geography: geographyScore(stay.areaSlug, preferredArea),
    season: seasonScore(stay),
  });
}

export function preferenceScoreForExperience(
  experience: ExperienceCandidate,
  interestTags: string[],
  preferredArea: string | null = null,
  weights: EditorialRankWeights = RANK_WEIGHTS,
): number {
  const geography = isNightlifeTagged(experience)
    ? nightlifeAreaProximityScore(preferredArea, experience.areaSlug)
    : geographyScore(experience.areaSlug, preferredArea);
  return weighted({
    interest: interestScore(
      [...experience.tags, ...(experience.curationCategories ?? [])],
      interestTags,
    ),
    budget: budgetFitScore('experience'),
    editorial: editorialScore(experience.isFeatured, experience.ratingValue, experience.editorialScore),
    geography,
    season: seasonScore(experience),
  }, weights);
}

/** Combined preference score for a stay + experience set (mean of parts). */
export function preferenceScoreForTrip(
  stay: StayCandidate,
  experiences: ExperienceCandidate[],
  interestTags: string[],
): number {
  const stayScore = preferenceScoreForStay(stay, interestTags, stay.areaSlug);
  if (experiences.length === 0) return stayScore;
  const expTotal = experiences.reduce(
    (sum, e) => sum + preferenceScoreForExperience(e, interestTags, stay.areaSlug),
    0,
  );
  return (stayScore + expTotal / experiences.length) / 2;
}

/**
 * Bounded live-quote shortlist.
 * Published stays already passed destination, occupancy, and verified-restriction filters.
 * Transfer coverage is required when the trip prices transfers and at least one mapped
 * stay can be transferred. Known round-trip transfer cost is ranked before preference
 * so a cheap room with an expensive transfer does not take a live-request slot.
 */
export function selectLiveQuoteStays(args: {
  candidates: StayCandidate[];
  interestTags: string[];
  mappedPlaceIds: ReadonlySet<string>;
  coveredPlaceIds: ReadonlySet<string>;
  transferRoundTripMinor: ReadonlyMap<string, number>;
  requireTransferCoverage: boolean;
  limit: number;
}): StayCandidate[] {
  const hasCoveredMapped = args.candidates.some(
    (stay) => args.mappedPlaceIds.has(stay.placeId) && args.coveredPlaceIds.has(stay.placeId),
  );
  const pool = args.candidates.filter((stay) => {
    if (
      args.requireTransferCoverage &&
      hasCoveredMapped &&
      args.mappedPlaceIds.has(stay.placeId) &&
      !args.coveredPlaceIds.has(stay.placeId)
    ) {
      return false;
    }
    return true;
  });
  const ranked = [...pool].sort((a, b) => {
    const mapped =
      Number(args.mappedPlaceIds.has(b.placeId)) - Number(args.mappedPlaceIds.has(a.placeId));
    if (mapped !== 0) return mapped;
    const costA = args.transferRoundTripMinor.get(a.placeId) ?? Number.POSITIVE_INFINITY;
    const costB = args.transferRoundTripMinor.get(b.placeId) ?? Number.POSITIVE_INFINITY;
    if (costA !== costB) return costA - costB;
    const preference =
      preferenceScoreForStay(b, args.interestTags) - preferenceScoreForStay(a, args.interestTags);
    if (preference !== 0) return preference;
    const offerRank = (stay: StayCandidate) => (stay.offerId ? 1 : 0);
    const offerDelta = offerRank(b) - offerRank(a);
    if (offerDelta !== 0) return offerDelta;
    return a.unitId.localeCompare(b.unitId);
  });
  const chosen: StayCandidate[] = [];
  const seen = new Set<string>();
  const hasMapped = ranked.some((stay) => args.mappedPlaceIds.has(stay.placeId));
  for (const stay of ranked) {
    if (seen.has(stay.placeId)) continue;
    if (hasMapped && !args.mappedPlaceIds.has(stay.placeId)) continue;
    seen.add(stay.placeId);
    chosen.push(stay);
    if (chosen.length >= args.limit) break;
  }
  return chosen;
}

export function rankStayCandidates(
  candidates: StayCandidate[],
  interestTags: string[],
  preferredArea: string | null = null,
): StayCandidate[] {
  return [...candidates].sort((a, b) => {
    const sa = preferenceScoreForStay(a, interestTags, preferredArea);
    const sb = preferenceScoreForStay(b, interestTags, preferredArea);
    if (sb !== sa) return sb - sa;
    // Prefer offer-priced stays over monthly-profile-only units when scores tie.
    const offerRank = (c: StayCandidate) => (c.offerId ? 1 : 0);
    const od = offerRank(b) - offerRank(a);
    if (od !== 0) return od;
    return a.unitId.localeCompare(b.unitId);
  });
}

export function rankExperienceCandidates(
  candidates: ExperienceCandidate[],
  interestTags: string[],
  preferredArea: string | null = null,
  options?: { weights?: EditorialRankWeights; parties?: readonly string[] },
): ExperienceCandidate[] {
  const weights = options?.weights ?? RANK_WEIGHTS;
  const parties = options?.parties ?? [];
  return [...candidates].sort((a, b) => {
    const sa = preferenceScoreForExperience(a, interestTags, preferredArea, weights);
    const sb = preferenceScoreForExperience(b, interestTags, preferredArea, weights);
    if (sb !== sa) return sb - sa;
    const party = partyFit(b.suitableParties, parties) - partyFit(a.suitableParties, parties);
    if (party !== 0) return party;
    return a.experienceId.localeCompare(b.experienceId);
  });
}
