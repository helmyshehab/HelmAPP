import type { ExperienceCandidate, StayCandidate } from './types';
import type {
  PlanningCandidateExperience,
  PlanningCandidateStay,
} from './planning-contract';

export type PlannerAliasMaps = {
  stayByAlias: Map<string, StayCandidate>;
  stayOfferByAlias: Map<string, { stay: StayCandidate; offerId: string }>;
  experienceByAlias: Map<string, ExperienceCandidate>;
  experienceOfferByAlias: Map<
    string,
    { experience: ExperienceCandidate; offerId: string }
  >;
  compactStays: PlanningCandidateStay[];
  compactExperiences: PlanningCandidateExperience[];
};

/** Pricing-derived bands only; candidates without rates stay unknown. */
function costBandFromCandidate(_rating: number | null): PlanningCandidateStay['costBand'] {
  return 'unknown';
}

/**
 * Build request-scoped aliases for eligible shortlist rows.
 * Offers belonging to the same unit/experience share a base alias + offer suffix.
 */
export function buildPlannerAliases(
  stays: StayCandidate[],
  experiences: ExperienceCandidate[],
): PlannerAliasMaps {
  const stayByAlias = new Map<string, StayCandidate>();
  const stayOfferByAlias = new Map<string, { stay: StayCandidate; offerId: string }>();
  const experienceByAlias = new Map<string, ExperienceCandidate>();
  const experienceOfferByAlias = new Map<
    string,
    { experience: ExperienceCandidate; offerId: string }
  >();
  const compactStays: PlanningCandidateStay[] = [];
  const compactExperiences: PlanningCandidateExperience[] = [];

  const staysByUnit = new Map<string, StayCandidate[]>();
  for (const stay of stays) {
    const list = staysByUnit.get(stay.unitId) ?? [];
    list.push(stay);
    staysByUnit.set(stay.unitId, list);
  }

  let stayIdx = 0;
  for (const [, unitStays] of staysByUnit) {
    stayIdx += 1;
    const baseAlias = `S${stayIdx}`;
    const primary = unitStays.find((s) => s.offerId) ?? unitStays[0]!;
    stayByAlias.set(baseAlias, primary);
    const offerAliases: string[] = [];
    let offerIdx = 0;
    for (const stay of unitStays) {
      if (!stay.offerId) continue;
      offerIdx += 1;
      const offerAlias = `${baseAlias}o${offerIdx}`;
      offerAliases.push(offerAlias);
      stayOfferByAlias.set(offerAlias, { stay, offerId: stay.offerId });
    }
    compactStays.push({
      alias: baseAlias,
      offerAliases,
      areaSlug: primary.areaSlug,
      tags: primary.tags,
      unitKind: primary.unitKind,
      maxOccupancy: primary.maxOccupancy,
      costBand: costBandFromCandidate(primary.ratingValue),
      restrictionFacts: {
        accessibility: primary.accessibilityFacts,
        dietary: primary.dietaryOptions,
        safety: primary.safetyFacts,
        minAgeYears: primary.minAgeYears,
      },
    });
  }

  const expsById = new Map<string, ExperienceCandidate[]>();
  for (const exp of experiences) {
    const list = expsById.get(exp.experienceId) ?? [];
    list.push(exp);
    expsById.set(exp.experienceId, list);
  }

  let expIdx = 0;
  for (const [, list] of expsById) {
    expIdx += 1;
    const baseAlias = `E${expIdx}`;
    const primary = list[0]!;
    experienceByAlias.set(baseAlias, primary);
    const offerAliases: string[] = [];
    let offerIdx = 0;
    for (const exp of list) {
      offerIdx += 1;
      const offerAlias = `${baseAlias}o${offerIdx}`;
      offerAliases.push(offerAlias);
      experienceOfferByAlias.set(offerAlias, { experience: exp, offerId: exp.offerId });
    }
    compactExperiences.push({
      alias: baseAlias,
      offerAliases,
      areaSlug: primary.areaSlug,
      tags: primary.tags,
      durationMinutes: primary.durationMinutes,
      openingWindows: primary.openingWindows,
      costBand: costBandFromCandidate(primary.ratingValue),
      restrictionFacts: {
        accessibility: primary.accessibilityFacts,
        dietary: primary.dietaryOptions,
        safety: primary.safetyFacts,
        minAgeYears: primary.minAgeYears,
      },
    });
  }

  return {
    stayByAlias,
    stayOfferByAlias,
    experienceByAlias,
    experienceOfferByAlias,
    compactStays,
    compactExperiences,
  };
}

export type ResolvedPlanningSelection = {
  stay: StayCandidate;
  experiences: ExperienceCandidate[];
  limitations: Array<{ code: string; message: string; field?: string }>;
};

export function resolvePlanningSelection(
  maps: PlannerAliasMaps,
  selection: {
    stayAlias: string;
    stayOfferAlias?: string;
    experienceSlots: Array<{
      dayNumber: number;
      experienceAlias: string;
      offerAlias: string;
    }>;
  },
): ResolvedPlanningSelection {
  const limitations: ResolvedPlanningSelection['limitations'] = [];
  let stay = maps.stayByAlias.get(selection.stayAlias);
  if (!stay) {
    limitations.push({
      code: 'invalid_alias',
      message: `Unknown stay alias ${selection.stayAlias}`,
      field: 'stayAlias',
    });
  }
  if (selection.stayOfferAlias) {
    const offer = maps.stayOfferByAlias.get(selection.stayOfferAlias);
    if (!offer) {
      limitations.push({
        code: 'invalid_alias',
        message: `Unknown stay offer alias ${selection.stayOfferAlias}`,
        field: 'stayOfferAlias',
      });
    } else if (stay && offer.stay.unitId !== stay.unitId) {
      limitations.push({
        code: 'offer_ownership',
        message: 'Stay offer alias does not belong to the selected stay unit',
        field: 'stayOfferAlias',
      });
    } else if (offer) {
      stay = offer.stay;
    }
  }

  const experiences: ExperienceCandidate[] = [];
  const seenExp = new Set<string>();
  for (const slot of selection.experienceSlots) {
    const base = maps.experienceByAlias.get(slot.experienceAlias);
    const offer = maps.experienceOfferByAlias.get(slot.offerAlias);
    if (!base) {
      limitations.push({
        code: 'invalid_alias',
        message: `Unknown experience alias ${slot.experienceAlias}`,
        field: 'experienceAlias',
      });
      continue;
    }
    if (!offer) {
      limitations.push({
        code: 'invalid_alias',
        message: `Unknown experience offer alias ${slot.offerAlias}`,
        field: 'offerAlias',
      });
      continue;
    }
    if (offer.experience.experienceId !== base.experienceId) {
      limitations.push({
        code: 'offer_ownership',
        message: `Offer ${slot.offerAlias} does not belong to experience ${slot.experienceAlias}`,
        field: 'offerAlias',
      });
      continue;
    }
    if (seenExp.has(offer.experience.experienceId)) {
      limitations.push({
        code: 'duplicate_experience',
        message: `Experience ${slot.experienceAlias} selected more than once`,
      });
      continue;
    }
    seenExp.add(offer.experience.experienceId);
    experiences.push(offer.experience);
  }

  return {
    stay: stay!,
    experiences,
    limitations,
  };
}
