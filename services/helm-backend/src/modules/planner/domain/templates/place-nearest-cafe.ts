import type { PlannerScheduleStop } from '../types';
import { lookupTransferMinutes, type PlannerTransferMatrix } from '../transfers/phuket-area-transfer-matrix.v1';
import { deriveTravelParties } from '../travel-party';
import { planningSpanForTripDay } from '../opening-hours';

export const DEFAULT_MEALS_PER_DAY = 3;

const VISIT_MINUTES = 60;
const TRANSFER_BUFFER_MINUTES = 15;

export type NearbyCafe = {
  placeId: string;
  nameEn: string;
  category?: string;
  areaSlug: string;
  latitude: number;
  longitude: number;
  opens: string;
  closes: string;
  tags?: readonly string[];
  curationCategories?: readonly string[];
  mealTypes?: readonly string[];
  dietaryOptions?: readonly string[];
  halalStatus?: string | null;
  priceLevel?: number | null;
  lightMealMinor?: number | null;
  standardMealMinor?: number | null;
  premiumMealMinor?: number | null;
  recommendedOpens?: string | null;
  recommendedCloses?: string | null;
  /** Raw catalog JSON (daily and/or weekly). */
  openingHoursRaw?: unknown;
};

export type DiningMealTier = 'light' | 'standard' | 'premium';

/** Standard is the default food budget. Light and premium follow the traveler's preferences. */
export function diningInterestTags(input: {
  interestTags: readonly string[];
  adults: number;
  childCount: number;
}): string[] {
  return [
    ...input.interestTags,
    ...deriveTravelParties(input.adults, input.childCount, input.interestTags),
  ];
}

export function diningMealTier(interestTags: readonly string[]): DiningMealTier {
  const tags = new Set(interestTags);
  if (tags.has('fine_dining') || tags.has('luxury')) return 'premium';
  if (tags.has('street_food') || tags.has('budget')) return 'light';
  return 'standard';
}

export type PlacePoint = {
  placeId: string;
  areaSlug: string | null;
  latitude: number | null;
  longitude: number | null;
};

type Slot = {
  day: number;
  start: string;
  distanceKm: number;
  away: boolean;
  slackMinutes: number;
};

type RankedVisit = {
  cafe: NearbyCafe;
  slot: Slot;
  preference: number;
};

/**
 * Informational dining stops (cafés/restaurants). Not HELM charges.
 * Up to {@link DEFAULT_MEALS_PER_DAY} placements per trip day when scheduling allows.
 */
export function applyDailyDiningVisits(args: {
  schedule: PlannerScheduleStop[];
  checkIn: string;
  nights: number;
  maxMealsPerDay?: number;
  stay: PlacePoint;
  experiences: readonly { experienceId: string; fixedHotelPickup?: unknown }[];
  cafes: readonly NearbyCafe[];
  places: readonly PlacePoint[];
  matrix: PlannerTransferMatrix;
  interestTags?: readonly string[];
  budgetKind?: 'hard_cap' | 'target' | null;
}): PlannerScheduleStop[] {
  const maxMealsPerDay = args.maxMealsPerDay ?? DEFAULT_MEALS_PER_DAY;
  const interestTags = args.interestTags ?? [];
  const tier = diningMealTier(interestTags);
  const cafes = args.cafes.filter((cafe) => fitsTraveler(cafe, args.budgetKind, interestTags));
  if (cafes.length === 0) return args.schedule;

  const places = new Map(args.places.map((place) => [place.placeId, place]));
  places.set(args.stay.placeId, args.stay);
  const away = new Set(
    args.experiences.filter((experience) => experience.fixedHotelPickup).map((experience) => experience.experienceId),
  );
  const cafeIds = new Set(cafes.map((cafe) => cafe.placeId));
  let schedule = args.schedule.filter((stop) => !(stop.role === 'meal' && stop.placeId && cafeIds.has(stop.placeId)));

  let changed = false;
  for (let day = 1; day <= args.nights; day++) {
    const usedOnDay = new Set<string>();
    while (mealCountOnDay(schedule, day) < maxMealsPerDay) {
      let best: RankedVisit | null = null;
      for (const cafe of cafes) {
        if (usedOnDay.has(cafe.placeId)) continue;
        const cafeForDay = cafeWithDayHours(cafe, args.checkIn, day);
        if (!cafeForDay) continue;
        const preference = preferenceScore(cafe, interestTags);
        for (const slot of candidateSlots(
          schedule,
          args.nights,
          args.stay,
          places,
          cafeForDay,
          away,
          args.matrix,
          { onlyDay: day },
        )) {
          const ranked = { cafe, slot, preference };
          if (!best || betterVisit(ranked, best, tier)) best = ranked;
        }
      }
      if (!best) break;
      const stop: PlannerScheduleStop = {
        dayNumber: best.slot.day,
        role: 'meal',
        startLocal: best.slot.start,
        endLocal: addMinutes(best.slot.start, VISIT_MINUTES),
        placeId: best.cafe.placeId,
        areaSlug: best.cafe.areaSlug,
        durationMinutes: VISIT_MINUTES,
        label: `${best.cafe.nameEn} · Paid locally`,
      };
      schedule = insertStop(schedule, stop);
      usedOnDay.add(best.cafe.placeId);
      changed = true;
    }
  }
  return changed ? schedule : args.schedule;
}

/** One informational meal on the nearest-feasible day (legacy/tests). */
export function applyNearestCafeVisit(args: {
  schedule: PlannerScheduleStop[];
  checkIn?: string;
  nights: number;
  stay: PlacePoint;
  experiences: readonly { experienceId: string; fixedHotelPickup?: unknown }[];
  cafes: readonly NearbyCafe[];
  places: readonly PlacePoint[];
  matrix: PlannerTransferMatrix;
  interestTags?: readonly string[];
  budgetKind?: 'hard_cap' | 'target' | null;
}): PlannerScheduleStop[] {
  const checkIn = args.checkIn ?? new Date().toISOString().slice(0, 10);
  const interestTags = args.interestTags ?? [];
  const tier = diningMealTier(interestTags);
  const cafes = args.cafes.filter((cafe) => fitsTraveler(cafe, args.budgetKind, interestTags));
  if (cafes.length === 0) return args.schedule;
  const places = new Map(args.places.map((place) => [place.placeId, place]));
  places.set(args.stay.placeId, args.stay);
  const away = new Set(
    args.experiences.filter((experience) => experience.fixedHotelPickup).map((experience) => experience.experienceId),
  );
  const cafeIds = new Set(cafes.map((cafe) => cafe.placeId));
  const base = args.schedule.filter((stop) => !(stop.role === 'meal' && stop.placeId && cafeIds.has(stop.placeId)));

  let best: RankedVisit | null = null;
  for (const cafe of cafes) {
    const preference = preferenceScore(cafe, interestTags);
    for (let day = 1; day <= args.nights; day++) {
      const cafeForDay = cafeWithDayHours(cafe, checkIn, day);
      if (!cafeForDay) continue;
      const window = visitWindow(cafeForDay);
      for (const slot of candidateSlots(
        base,
        args.nights,
        args.stay,
        places,
        { ...cafeForDay, opens: window.opens, closes: window.closes },
        away,
        args.matrix,
      )) {
        const ranked = { cafe, slot, preference };
        if (!best || betterVisit(ranked, best, tier)) best = ranked;
      }
    }
  }
  if (!best) return args.schedule;

  const stop: PlannerScheduleStop = {
    dayNumber: best.slot.day,
    role: 'meal',
    startLocal: best.slot.start,
    endLocal: addMinutes(best.slot.start, VISIT_MINUTES),
    placeId: best.cafe.placeId,
    areaSlug: best.cafe.areaSlug,
    durationMinutes: VISIT_MINUTES,
    label: `${best.cafe.nameEn} · Paid locally`,
  };
  return insertStop(base, stop);
}

function mealCountOnDay(schedule: readonly PlannerScheduleStop[], day: number): number {
  return schedule.filter((stop) => stop.role === 'meal' && stop.dayNumber === day).length;
}

function isSoftFreeTime(stop: PlannerScheduleStop): boolean {
  return stop.role === 'rest' && stop.label === 'Free time';
}

function insertStop(schedule: PlannerScheduleStop[], stop: PlannerScheduleStop): PlannerScheduleStop[] {
  const next = [...schedule];
  let index = next.length;
  for (let i = 0; i < next.length; i++) {
    const current = next[i]!;
    if (
      current.dayNumber > stop.dayNumber ||
      (current.dayNumber === stop.dayNumber && current.startLocal > stop.startLocal)
    ) {
      index = i;
      break;
    }
  }
  next.splice(index, 0, stop);
  // Meals may use template Free time buffers. Drop intersecting Free time entirely so
  // abutting remnants do not fail same-area transfer checks against the cafe place.
  const mealStart = parseHm(stop.startLocal);
  const mealEnd = parseHm(stop.endLocal);
  return next.filter((current) => {
    if (current.dayNumber !== stop.dayNumber || !isSoftFreeTime(current)) return true;
    const freeStart = parseHm(current.startLocal);
    const freeEnd = parseHm(current.endLocal);
    return freeEnd <= mealStart || freeStart >= mealEnd;
  });
}

function cafeWithDayHours(cafe: NearbyCafe, checkIn: string, day: number): NearbyCafe | null {
  if (cafe.openingHoursRaw) {
    const span = planningSpanForTripDay(cafe.openingHoursRaw, checkIn, day);
    if (!span) return null;
    const window = visitWindow({ ...cafe, opens: span.start, closes: span.end });
    return { ...cafe, opens: window.opens, closes: window.closes };
  }
  return { ...cafe, ...visitWindow(cafe) };
}

function candidateSlots(
  schedule: readonly PlannerScheduleStop[],
  nights: number,
  stay: PlacePoint,
  places: ReadonlyMap<string, PlacePoint>,
  cafe: NearbyCafe,
  away: ReadonlySet<string>,
  matrix: PlannerTransferMatrix,
  options?: { onlyDay?: number },
): Slot[] {
  const slots: Slot[] = [];
  const firstDay = options?.onlyDay ?? 1;
  const lastDay = options?.onlyDay ?? nights;
  for (let day = firstDay; day <= lastDay; day++) {
    const stops = schedule
      .filter((stop) => stop.dayNumber === day)
      .filter((stop) => isHm(stop.startLocal) && isHm(stop.endLocal))
      .sort((a, b) => parseHm(a.startLocal) - parseHm(b.startLocal));
    for (let i = 0; i < stops.length; i++) {
      const prev = stops[i]!;
      // Skip soft Free time as a "prev" boundary — those windows are handled as carveable slots below.
      if (isSoftFreeTime(prev)) continue;
      let nextIdx = i + 1;
      while (nextIdx < stops.length && isSoftFreeTime(stops[nextIdx]!)) nextIdx += 1;
      const nextHard = nextIdx < stops.length ? stops[nextIdx]! : undefined;

      const returnedFromTour = Boolean(prev.experienceId && away.has(prev.experienceId));
      const origin = returnedFromTour ? stay : pointFor(prev, places, stay);
      const fromArea = origin.areaSlug ?? prev.areaSlug ?? null;
      const toCafe = lookupTransferMinutes(fromArea, cafe.areaSlug, matrix);
      if (toCafe.minutes == null) continue;
      let earliest = parseHm(prev.endLocal) + toCafe.minutes + TRANSFER_BUFFER_MINUTES;
      earliest = Math.max(earliest, parseHm(cafe.opens));
      // Arrival day only: keep meals after typical check-in when day 1 has accommodation.
      if (day === 1 && schedule.some((stop) => stop.dayNumber === 1 && stop.role === 'accommodation')) {
        earliest = Math.max(earliest, parseHm('16:30'));
      }
      let latestFinish = parseHm(cafe.closes);
      // Soft Free time rests are skipped so meals can use the unpaid buffer until the next hard stop.
      if (nextHard) {
        const back = lookupTransferMinutes(cafe.areaSlug, nextHard.areaSlug ?? null, matrix);
        if (back.minutes == null) continue;
        latestFinish = Math.min(
          latestFinish,
          parseHm(nextHard.startLocal) - back.minutes - TRANSFER_BUFFER_MINUTES,
        );
      } else {
        const home = lookupTransferMinutes(cafe.areaSlug, stay.areaSlug ?? null, matrix);
        if (home.minutes == null) continue;
        latestFinish = Math.min(
          latestFinish,
          parseHm('22:00') - home.minutes - TRANSFER_BUFFER_MINUTES,
        );
      }
      if (earliest + VISIT_MINUTES > latestFinish) continue;
      const start = Math.max(earliest, latestFinish - VISIT_MINUTES);
      if (start + VISIT_MINUTES > latestFinish) continue;
      slots.push({
        day,
        start: formatHm(start),
        distanceKm: distanceKm(origin, cafe),
        away: returnedFromTour,
        slackMinutes: latestFinish - earliest,
      });
    }

    // Also consider Free time windows themselves when they are the first stop or follow only soft rests.
    for (const free of stops.filter((stop) => isSoftFreeTime(stop))) {
      const origin = stay;
      const toCafe = lookupTransferMinutes(stay.areaSlug, cafe.areaSlug, matrix);
      if (toCafe.minutes == null) continue;
      let earliest = parseHm(free.startLocal) + toCafe.minutes + TRANSFER_BUFFER_MINUTES;
      earliest = Math.max(earliest, parseHm(cafe.opens));
      if (day === 1 && schedule.some((stop) => stop.dayNumber === 1 && stop.role === 'accommodation')) {
        earliest = Math.max(earliest, parseHm('16:30'));
      }
      const home = lookupTransferMinutes(cafe.areaSlug, stay.areaSlug ?? null, matrix);
      if (home.minutes == null) continue;
      const latestFinish = Math.min(
        parseHm(cafe.closes),
        parseHm(free.endLocal) - home.minutes - TRANSFER_BUFFER_MINUTES,
      );
      if (earliest + VISIT_MINUTES > latestFinish) continue;
      const start = Math.max(earliest, latestFinish - VISIT_MINUTES);
      if (start + VISIT_MINUTES > latestFinish) continue;
      slots.push({
        day,
        start: formatHm(start),
        distanceKm: distanceKm(origin, cafe),
        away: false,
        slackMinutes: latestFinish - earliest,
      });
    }
  }
  return slots;
}

function betterVisit(candidate: RankedVisit, current: RankedVisit, tier: DiningMealTier): boolean {
  if (candidate.slot.distanceKm !== current.slot.distanceKm) {
    return candidate.slot.distanceKm < current.slot.distanceKm;
  }
  if (candidate.preference !== current.preference) return candidate.preference > current.preference;
  const price = compareMealCost(candidate.cafe, current.cafe, tier);
  if (price !== 0) return price < 0;
  if (candidate.slot.away !== current.slot.away) return !candidate.slot.away;
  if (candidate.slot.slackMinutes !== current.slot.slackMinutes) return candidate.slot.slackMinutes > current.slot.slackMinutes;
  if (candidate.slot.day !== current.slot.day) return candidate.slot.day < current.slot.day;
  return candidate.slot.start < current.slot.start;
}

function mealCost(cafe: NearbyCafe, tier: DiningMealTier): number | null {
  if (tier === 'light') return cafe.lightMealMinor ?? null;
  if (tier === 'premium') return cafe.premiumMealMinor ?? null;
  return cafe.standardMealMinor ?? null;
}

/** Lower meal estimate wins. A known estimate beats an unknown one. Price level is only the fallback. */
function compareMealCost(candidate: NearbyCafe, current: NearbyCafe, tier: DiningMealTier): number {
  const candidateMeal = mealCost(candidate, tier);
  const currentMeal = mealCost(current, tier);
  if (candidateMeal != null && currentMeal != null) return candidateMeal - currentMeal;
  if (candidateMeal != null) return -1;
  if (currentMeal != null) return 1;
  return (candidate.priceLevel ?? 99) - (current.priceLevel ?? 99);
}

/**
 * A hard cap needs a known cost: the selected meal estimate, or price level 1–3.
 * An explicit dietary conflict stays out. Unknown halal status does not.
 */
function fitsTraveler(
  cafe: NearbyCafe,
  budgetKind: 'hard_cap' | 'target' | null | undefined,
  interestTags: readonly string[],
): boolean {
  if (conflictsDiet(cafe, interestTags)) return false;
  if (budgetKind !== 'hard_cap') return true;
  const tier = diningMealTier(interestTags);
  if (mealCost(cafe, tier) != null) return true;
  return cafe.priceLevel != null && cafe.priceLevel <= 3;
}

function conflictsDiet(cafe: NearbyCafe, interestTags: readonly string[]): boolean {
  const wantsHalal = interestTags.includes('halal');
  if (wantsHalal && cafe.halalStatus === 'not_halal') return true;
  const offered = new Set(cafe.dietaryOptions ?? []);
  if (offered.size === 0) return false;
  const required = interestTags.filter((tag) => tag === 'vegan' || tag === 'vegetarian' || tag === 'gluten_free');
  return required.some((tag) => !offered.has(tag));
}

function preferenceScore(cafe: NearbyCafe, interestTags: readonly string[]): number {
  if (interestTags.length === 0) return 0;
  const known = new Set([
    ...(cafe.tags ?? []),
    ...(cafe.curationCategories ?? []),
    ...(cafe.mealTypes ?? []),
    ...(cafe.dietaryOptions ?? []),
  ]);
  let score = interestTags.filter((tag) => known.has(tag)).length;
  const groupVisit = interestTags.some((tag) => tag === 'friends' || tag === 'family' || tag === 'school_group');
  if (groupVisit && known.has('groups')) score += 1;
  return score;
}

function visitWindow(cafe: NearbyCafe): { opens: string; closes: string } {
  if (!cafe.recommendedOpens || !cafe.recommendedCloses) return { opens: cafe.opens, closes: cafe.closes };
  const opens = Math.max(parseHm(cafe.opens), parseHm(cafe.recommendedOpens));
  const closes = Math.min(parseHm(cafe.closes), parseHm(cafe.recommendedCloses));
  if (opens >= closes) return { opens: cafe.opens, closes: cafe.closes };
  return { opens: formatHm(opens), closes: formatHm(closes) };
}

function pointFor(stop: PlannerScheduleStop, places: ReadonlyMap<string, PlacePoint>, stay: PlacePoint): PlacePoint {
  if (stop.placeId && places.has(stop.placeId)) return places.get(stop.placeId)!;
  return {
    placeId: stop.placeId ?? stay.placeId,
    areaSlug: stop.areaSlug ?? stay.areaSlug,
    latitude: null,
    longitude: null,
  };
}

function distanceKm(origin: PlacePoint, cafe: NearbyCafe): number {
  if (origin.latitude == null || origin.longitude == null) {
    return origin.areaSlug === cafe.areaSlug ? 0 : Number.POSITIVE_INFINITY;
  }
  const earth = 6371;
  const lat1 = toRad(origin.latitude);
  const lat2 = toRad(cafe.latitude);
  const dLat = toRad(cafe.latitude - origin.latitude);
  const dLon = toRad(cafe.longitude - origin.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)));
}

function toRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function isHm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function parseHm(value: string): number {
  const [h, m] = value.split(':');
  return Number(h) * 60 + Number(m);
}

function formatHm(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function addMinutes(value: string, minutes: number): string {
  return formatHm(parseHm(value) + minutes);
}
