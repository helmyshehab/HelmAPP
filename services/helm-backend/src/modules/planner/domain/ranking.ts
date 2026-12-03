import type { ExperienceCandidate, StayCandidate } from './types';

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

function editorialScore(isFeatured: boolean, ratingValue: number | null): number {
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

function weighted(
  parts: { interest: number; budget: number; editorial: number; geography: number; season: number },
): number {
  return (
    parts.interest * RANK_WEIGHTS.interest +
    parts.budget * RANK_WEIGHTS.budget +
    parts.editorial * RANK_WEIGHTS.editorial +
    parts.geography * RANK_WEIGHTS.geography +
    parts.season * RANK_WEIGHTS.season
  );
}

export function rankStayCandidates(
  candidates: StayCandidate[],
  interestTags: string[],
  preferredArea: string | null = null,
): StayCandidate[] {
  return [...candidates].sort((a, b) => {
    const sa = weighted({
      interest: interestScore(a.tags, interestTags),
      budget: budgetFitScore('stay'),
      editorial: editorialScore(a.isFeatured, a.ratingValue),
      geography: geographyScore(a.areaSlug, preferredArea),
      season: seasonScore(a),
    });
    const sb = weighted({
      interest: interestScore(b.tags, interestTags),
      budget: budgetFitScore('stay'),
      editorial: editorialScore(b.isFeatured, b.ratingValue),
      geography: geographyScore(b.areaSlug, preferredArea),
      season: seasonScore(b),
    });
    if (sb !== sa) return sb - sa;
    return a.unitId.localeCompare(b.unitId);
  });
}

export function rankExperienceCandidates(
  candidates: ExperienceCandidate[],
  interestTags: string[],
  preferredArea: string | null = null,
): ExperienceCandidate[] {
  return [...candidates].sort((a, b) => {
    const sa = weighted({
      interest: interestScore(a.tags, interestTags),
      budget: budgetFitScore('experience'),
      editorial: editorialScore(a.isFeatured, a.ratingValue),
      geography: geographyScore(a.areaSlug, preferredArea),
      season: seasonScore(a),
    });
    const sb = weighted({
      interest: interestScore(b.tags, interestTags),
      budget: budgetFitScore('experience'),
      editorial: editorialScore(b.isFeatured, b.ratingValue),
      geography: geographyScore(b.areaSlug, preferredArea),
      season: seasonScore(b),
    });
    if (sb !== sa) return sb - sa;
    return a.experienceId.localeCompare(b.experienceId);
  });
}
