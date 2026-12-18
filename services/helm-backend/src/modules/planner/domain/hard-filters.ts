import {
  filterNightlifeByVerifiedAge,
  isNightlifeTagged,
  nightlifeInterestActive,
} from './nightlife-preferences';
import type {
  ExperienceCandidate,
  NormalizedPlannerRequest,
  PlannerLimitation,
  StayCandidate,
} from './types';

export type FilterResult<T> = {
  accepted: T[];
  limitations: PlannerLimitation[];
};

function excludesPlace(req: NormalizedPlannerRequest, placeId: string, tags: string[]): boolean {
  if (req.restrictions.excludedPlaceIds.includes(placeId)) return true;
  return tags.some((t) => req.restrictions.excludedTags.includes(t));
}

type FactKinds = {
  age?: boolean;
  accessibility?: boolean;
  dietary?: boolean;
  safety?: boolean;
};

function checkMandatoryFacts(
  label: string,
  candidate: {
    ageFactKnown: boolean;
    accessibilityFactKnown: boolean;
    dietaryFactKnown: boolean;
    safetyFactKnown: boolean;
    minAgeYears: number | null;
    accessibilityFacts: string[];
    dietaryOptions: string[];
    safetyFacts: string[];
  },
  req: NormalizedPlannerRequest,
  youngestTravelerAge: number,
  kinds: FactKinds,
): PlannerLimitation | null {
  if (kinds.age && (req.restrictions.minAgeYears != null || req.childrenAges.length > 0)) {
    if (!candidate.ageFactKnown) {
      return {
        code: 'verification_required',
        message: `${label}: age eligibility is unknown and needs verification`,
        field: 'restrictions.minAgeYears',
      };
    }
    if (candidate.minAgeYears != null && youngestTravelerAge < candidate.minAgeYears) {
      return {
        code: 'age_restriction',
        message: `${label}: minimum age ${candidate.minAgeYears} excludes youngest traveler (${youngestTravelerAge})`,
        field: 'childrenAges',
      };
    }
  }

  if (kinds.accessibility && req.restrictions.accessibility.length > 0) {
    if (!candidate.accessibilityFactKnown) {
      return {
        code: 'verification_required',
        message: `${label}: accessibility facts are unknown and need verification`,
        field: 'restrictions.accessibility',
      };
    }
    for (const need of req.restrictions.accessibility) {
      const token = need.startsWith('accessibility:') ? need : `accessibility:${need}`;
      if (!candidate.accessibilityFacts.includes(token) && !candidate.accessibilityFacts.includes(need)) {
        return {
          code: 'accessibility_mismatch',
          message: `${label}: missing required accessibility fact ${need}`,
          field: 'restrictions.accessibility',
        };
      }
    }
  }

  if (kinds.dietary && req.restrictions.dietary.length > 0) {
    if (!candidate.dietaryFactKnown) {
      return {
        code: 'verification_required',
        message: `${label}: dietary options are unknown and need verification`,
        field: 'restrictions.dietary',
      };
    }
    for (const need of req.restrictions.dietary) {
      if (!candidate.dietaryOptions.map((d) => d.toLowerCase()).includes(need.toLowerCase())) {
        return {
          code: 'dietary_mismatch',
          message: `${label}: missing dietary option ${need}`,
          field: 'restrictions.dietary',
        };
      }
    }
  }

  if (kinds.safety && req.restrictions.safety.length > 0) {
    if (!candidate.safetyFactKnown) {
      return {
        code: 'verification_required',
        message: `${label}: safety facts are unknown and need verification`,
        field: 'restrictions.safety',
      };
    }
    for (const need of req.restrictions.safety) {
      const token = need.startsWith('safety:') ? need : `safety:${need}`;
      if (!candidate.safetyFacts.includes(token) && !candidate.safetyFacts.includes(need)) {
        return {
          code: 'safety_mismatch',
          message: `${label}: missing required safety fact ${need}`,
          field: 'restrictions.safety',
        };
      }
    }
  }

  return null;
}

export function filterStayCandidates(
  candidates: StayCandidate[],
  req: NormalizedPlannerRequest,
  options: { deferOccupancy?: boolean } = {},
): FilterResult<StayCandidate> {
  const limitations: PlannerLimitation[] = [];
  const accepted: StayCandidate[] = [];
  const partySize = req.adults + req.childCount;
  const youngest =
    req.childrenAges.length > 0 ? Math.min(...req.childrenAges) : 18;

  let anyUnitTooSmall = false;

  for (const c of candidates) {
    if (excludesPlace(req, c.placeId, c.tags)) {
      limitations.push({
        code: 'explicit_exclusion',
        message: `Stay ${c.placeSlug} excluded by traveler restrictions`,
      });
      continue;
    }
    if (c.offerId && c.offerAvailability === 'unavailable') {
      limitations.push({
        code: 'confirmed_unavailable',
        message: `Stay offer for ${c.placeSlug} is confirmed unavailable`,
      });
      continue;
    }
    // Units may price via offer rates or monthly profiles (offerId null).
    if (req.requireWholeUnit && c.unitKind !== 'whole_unit') {
      continue;
    }
    if (
      !options.deferOccupancy &&
      (partySize > c.maxOccupancy ||
      req.adults > c.maxAdults ||
      req.childCount > c.maxChildren)
    ) {
      anyUnitTooSmall = true;
      continue;
    }

    // Stays: occupancy + accessibility (+ age when declared). Dietary/safety apply to experiences.
    const factIssue = checkMandatoryFacts(`Stay ${c.placeSlug}`, c, req, youngest, {
      age: true,
      accessibility: true,
    });
    if (factIssue) {
      limitations.push(factIssue);
      continue;
    }

    accepted.push(c);
  }

  if (accepted.length === 0 && anyUnitTooSmall) {
    limitations.push({
      code: 'multiple_units_required',
      message:
        'Party does not fit in one eligible accommodation unit; multi-unit stays are not supported in this release',
      field: 'occupancy',
    });
  }

  return { accepted, limitations };
}

const MAX_OFFERS_PER_EXPERIENCE = 3;
const MAX_OFFERS_PER_UNIT = 3;

export function filterExperienceCandidates(
  candidates: ExperienceCandidate[],
  req: NormalizedPlannerRequest,
): FilterResult<ExperienceCandidate> {
  const limitations: PlannerLimitation[] = [];
  const accepted: ExperienceCandidate[] = [];
  const youngest =
    req.childrenAges.length > 0 ? Math.min(...req.childrenAges) : 18;
  /** Keep a bounded set of offer alternatives per experience through pricing. */
  const offersByExperience = new Map<string, ExperienceCandidate[]>();
  const nightlifeAge = filterNightlifeByVerifiedAge(candidates, req);
  limitations.push(...nightlifeAge.limitations);
  const agePassed = new Set(nightlifeAge.accepted.map((c) => c.offerId));

  for (const c of candidates) {
    if (!agePassed.has(c.offerId)) {
      continue;
    }
    if (req.restrictions.excludedExperienceIds.includes(c.experienceId)) {
      limitations.push({
        code: 'explicit_exclusion',
        message: `Experience ${c.experienceSlug} excluded by traveler restrictions`,
      });
      continue;
    }
    if (excludesPlace(req, c.placeId, c.tags)) {
      limitations.push({
        code: 'explicit_exclusion',
        message: `Experience venue ${c.placeSlug} excluded by traveler restrictions`,
      });
      continue;
    }
    if (c.offerAvailability === 'unavailable') {
      limitations.push({
        code: 'confirmed_unavailable',
        message: `Experience offer for ${c.experienceSlug} is confirmed unavailable`,
      });
      continue;
    }
    if (c.isClosed === true || c.isUnsafe === true) {
      limitations.push({
        code: 'confirmed_unavailable',
        message: `Experience ${c.experienceSlug} is closed or not recommended`,
      });
      continue;
    }
    if (
      nightlifeInterestActive(req) &&
      isNightlifeTagged(c) &&
      c.eventDependentHours === true
    ) {
      limitations.push({
        code: 'verification_required',
        message: `Nightlife ${c.placeSlug}: hours are event-dependent and not confirmed availability`,
      });
      continue;
    }
    if (c.seasonMonths && c.seasonMonths.length > 0) {
      const months = new Set(c.seasonMonths);
      const inSeason = req.candidateCheckIns.some((day) => months.has(Number(day.slice(5, 7))));
      if (!inSeason) {
        limitations.push({
          code: 'confirmed_unavailable',
          message: `Experience ${c.experienceSlug} is outside its season for the requested dates`,
        });
        continue;
      }
    }

    const factIssue = checkMandatoryFacts(`Experience ${c.experienceSlug}`, c, req, youngest, {
      age: true,
      accessibility: true,
      dietary: true,
      safety: true,
    });
    if (factIssue) {
      limitations.push(factIssue);
      continue;
    }

    const list = offersByExperience.get(c.experienceId) ?? [];
    list.push(c);
    offersByExperience.set(c.experienceId, list);
  }

  for (const [, offers] of offersByExperience) {
    const ranked = [...offers].sort((a, b) => {
      const rank = (x: ExperienceCandidate) => (x.offerAvailability === 'available' ? 2 : 1);
      const d = rank(b) - rank(a);
      if (d !== 0) return d;
      return a.offerId.localeCompare(b.offerId);
    });
    accepted.push(...ranked.slice(0, MAX_OFFERS_PER_EXPERIENCE));
  }

  return { accepted, limitations };
}

/** Bound stay candidates that share a unit to a few offer alternatives (+ profile path). */
export function boundStayOfferAlternatives(candidates: StayCandidate[]): StayCandidate[] {
  const byUnit = new Map<string, StayCandidate[]>();
  for (const c of candidates) {
    const list = byUnit.get(c.unitId) ?? [];
    list.push(c);
    byUnit.set(c.unitId, list);
  }
  const out: StayCandidate[] = [];
  for (const [, list] of byUnit) {
    const withOffers = list
      .filter((c) => c.offerId)
      .sort((a, b) => (a.offerId ?? '').localeCompare(b.offerId ?? ''));
    const profileOnly = list.find((c) => !c.offerId);
    out.push(...withOffers.slice(0, MAX_OFFERS_PER_UNIT));
    // Monthly-profile path only when the unit has no active offer alternatives.
    if (profileOnly && withOffers.length === 0) {
      out.push(profileOnly);
    }
  }
  return out;
}

export function supplierConfirmationFromEstimate(estimate: {
  availability?: { overall?: string; items?: Array<{ supplierConfirmationRequired?: boolean }> };
}): boolean {
  if (estimate.availability?.overall === 'unknown') return true;
  return (estimate.availability?.items ?? []).some((i) => i.supplierConfirmationRequired === true);
}
