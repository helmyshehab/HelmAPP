import { PHUKET_NIGHTLIFE_DURATION_DEFAULTS } from '../../catalog/domain/nightlife-seed';
import { listingHoursSpan } from './opening-hours';
import { PHUKET_AREA_DRIVE_MINUTES } from './transfers/phuket-area-drive-minutes.v1';
import type { ExperienceCandidate, NormalizedPlannerRequest, PlannerLimitation } from './types';

const NIGHTLIFE_TAG_HINTS = new Set([
  'nightlife',
  'bar',
  'beach_club',
  'electronic_music',
  'hip_hop',
  'techno',
  'rooftop',
  'sunset',
  'pool_party',
  'romantic',
]);

/** Soft preference: traveler asked for nightlife interest. */
export function nightlifeInterestActive(req: Pick<NormalizedPlannerRequest, 'interests' | 'interestTags'>): boolean {
  if (req.interests.includes('nightlife')) return true;
  return req.interestTags.some((tag) => NIGHTLIFE_TAG_HINTS.has(tag));
}

export function isNightlifeTagged(candidate: Pick<ExperienceCandidate, 'tags' | 'curationCategories' | 'placeSlug'>): boolean {
  if (candidate.placeSlug && candidate.placeSlug in PHUKET_NIGHTLIFE_DURATION_DEFAULTS) return true;
  const tags = [...candidate.tags, ...(candidate.curationCategories ?? [])];
  return tags.some((tag) => NIGHTLIFE_TAG_HINTS.has(tag));
}

/** Duration defaults for the Phuket flagship nightlife set (minutes). */
export function nightlifeDurationMinutes(placeSlug: string, fallback: number | null = null): number | null {
  return PHUKET_NIGHTLIFE_DURATION_DEFAULTS[placeSlug] ?? fallback;
}

/**
 * Event-dependent or incomplete nightlife hours are never confirmed availability.
 */
export function nightlifeHoursConfirmed(input: {
  eventDependentHours: boolean;
  openingHours: unknown;
}): boolean {
  if (input.eventDependentHours) return false;
  return listingHoursSpan(input.openingHours) != null;
}

/**
 * Prefer stay-area proximity via the Phuket drive matrix (lower minutes → higher soft score).
 */
export function nightlifeAreaProximityScore(
  stayAreaSlug: string | null | undefined,
  venueAreaSlug: string | null | undefined,
): number {
  if (!stayAreaSlug || !venueAreaSlug) return 0.5;
  if (stayAreaSlug === venueAreaSlug) return 1;
  const minutes = PHUKET_AREA_DRIVE_MINUTES[stayAreaSlug]?.[venueAreaSlug];
  if (minutes == null) return 0.4;
  if (minutes <= 15) return 0.9;
  if (minutes <= 30) return 0.7;
  if (minutes <= 45) return 0.5;
  return 0.3;
}

/**
 * Skip nightlife-tagged experiences when a verified min age excludes the youngest traveler.
 * Unverified ages stay soft (no hard skip).
 */
export function filterNightlifeByVerifiedAge(
  candidates: readonly ExperienceCandidate[],
  req: NormalizedPlannerRequest,
): { accepted: ExperienceCandidate[]; limitations: PlannerLimitation[] } {
  if (!nightlifeInterestActive(req)) {
    return { accepted: [...candidates], limitations: [] };
  }
  const youngest =
    req.childrenAges.length > 0
      ? Math.min(...req.childrenAges)
      : req.restrictions.minAgeYears ?? 18;
  const accepted: ExperienceCandidate[] = [];
  const limitations: PlannerLimitation[] = [];
  for (const candidate of candidates) {
    if (!isNightlifeTagged(candidate)) {
      accepted.push(candidate);
      continue;
    }
    if (
      candidate.ageFactKnown &&
      candidate.minAgeYears != null &&
      youngest < candidate.minAgeYears
    ) {
      limitations.push({
        code: 'age_restriction',
        message: `Nightlife ${candidate.placeSlug}: minimum age ${candidate.minAgeYears} excludes youngest traveler (${youngest})`,
        field: 'childrenAges',
      });
      continue;
    }
    accepted.push(candidate);
  }
  return { accepted, limitations };
}

/**
 * Minimal pace conflict: avoid scheduling a late nightlife stop when the next calendar
 * morning already has an early hard experience (before 09:00), especially for family/relaxed pace.
 */
export function lateNightlifeConflictsWithEarlyNextDay(input: {
  nightlifeEndLocal: string;
  nextDayEarliestStartLocal: string | null;
  pace: NormalizedPlannerRequest['pace'];
  hasChildren: boolean;
}): boolean {
  const nightlifeEnd = parseHm(input.nightlifeEndLocal);
  const nextStart =
    input.nextDayEarliestStartLocal == null ? null : parseHm(input.nextDayEarliestStartLocal);
  if (nextStart == null) return false;
  const lateNight = nightlifeEnd >= 23 * 60 || nightlifeEnd <= 4 * 60;
  const earlyMorning = nextStart <= 9 * 60;
  if (!lateNight || !earlyMorning) return false;
  return input.hasChildren || input.pace === 'relaxed';
}

/** Nightlife spend is paid locally — never a HELM all-in charge kind. */
export const NIGHTLIFE_HELM_CHARGE_KINDS = [] as const;

export function isHelmNightlifeChargeKind(_kind: string): boolean {
  return false;
}

function parseHm(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
