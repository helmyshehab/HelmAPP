import { AppException } from '../../../common/errors/app.exception';
import { tagsForInterests, stopsForPace } from './interest-tags';
import { resolveOccupancyCode } from './occupancy';
import type {
  NormalizedPlannerRequest,
  PlannerBudgetInclusion,
  PlannerGenerateRequest,
  PlannerLimitation,
} from './types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IATA_RE = /^[A-Z]{3}$/;

/** Never priced — hard budgets cannot ignore these even in all-in mock mode. */
const ALWAYS_UNSUPPORTED: PlannerBudgetInclusion[] = ['other', 'meals'];

/** Priced when all-in mock or live itinerary pilot is enabled. */
const ALL_IN_PRICED_EXTRA: PlannerBudgetInclusion[] = ['flights', 'transfers'];

export type NormalizePlannerOptions = {
  allInMockBudget?: boolean;
  liveItineraryPilot?: boolean;
};

/** Strict calendar date: rejects 2027-02-30 and similar impossible days. */
export function assertCalendarDate(value: string, field: string): void {
  if (!DATE_RE.test(value)) {
    throw AppException.validation(`${field} must be a valid YYYY-MM-DD date`);
  }
  const [ys, ms, ds] = value.split('-');
  const y = Number(ys);
  const m = Number(ms);
  const d = Number(ds);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw AppException.validation(`${field} is not a real calendar date`);
  }
}

function assertDate(value: string, field: string): void {
  assertCalendarDate(value, field);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Thailand planner scopes share one local calendar, matching checkout's start-date gate. */
export const PLANNER_LOCAL_TIME_ZONE = 'Asia/Bangkok';

export function plannerLocalToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PLANNER_LOCAL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

function enumerateRange(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  while (cur <= to) {
    out.push(cur);
    cur = addDays(cur, 1);
    if (out.length > 62) break;
  }
  return out;
}

function sampleLiveCheckIns(from: string, to: string): string[] {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const first = from < today ? today : from;
  if (first > to) return [];
  const span = (Date.parse(to) - Date.parse(first)) / 86_400_000;
  return [...new Set([first, addDays(first, Math.floor(span / 2)), to])];
}

function unsupportedForMode(
  pricesFlightsAndTransfers: boolean,
): PlannerBudgetInclusion[] {
  if (pricesFlightsAndTransfers) return ALWAYS_UNSUPPORTED;
  return [...ALWAYS_UNSUPPORTED, ...ALL_IN_PRICED_EXTRA];
}

/**
 * Normalize traveler answers for the Phuket pilot.
 * Derives nights consistently from half-open [checkIn, checkOut) and rejects conflicts.
 * Flexible dates expand in a bounded deterministic order; callers receive datesEvaluated.
 */
export function normalizePlannerRequest(
  raw: PlannerGenerateRequest,
  options: NormalizePlannerOptions = {},
): NormalizedPlannerRequest {
  // Live itinerary takes precedence over synthetic all-in when both flags are on.
  const liveItineraryPilot = Boolean(options.liveItineraryPilot);
  const allInMockBudget = Boolean(options.allInMockBudget) && !liveItineraryPilot;
  const pricesFlightsAndTransfers = allInMockBudget || liveItineraryPilot;

  if (
    raw.destination !== 'phuket' &&
    raw.destination !== 'bangkok' &&
    raw.destination !== 'chiang-mai' &&
    raw.destination !== 'help_me_choose'
  ) {
    throw AppException.validation(
      'destination must be phuket, bangkok, chiang-mai, or help_me_choose for this pilot',
    );
  }
  if (!Number.isInteger(raw.adults) || raw.adults < 1 || raw.adults > 20) {
    throw AppException.validation('adults must be an integer between 1 and 20');
  }
  const childrenAges = [...(raw.childrenAges ?? [])].map((age) => {
    if (!Number.isInteger(age) || age < 0 || age > 17) {
      throw AppException.validation('childrenAges must be integers from 0 to 17');
    }
    return age;
  });
  if (raw.adults + childrenAges.length > 20) {
    throw AppException.validation('party size must not exceed 20 travelers');
  }

  const pace = raw.pace ?? 'balanced';
  const interests = [...(raw.interests ?? [])];
  if (interests.length > 5) {
    throw AppException.validation('at most 5 ranked interests are supported');
  }

  const budgetInclusions = [...(raw.budgetInclusions ?? ['stays', 'activities'])];
  if (budgetInclusions.length === 0) {
    throw AppException.validation('budgetInclusions must include at least one category');
  }
  const unsupportedList = unsupportedForMode(pricesFlightsAndTransfers);
  const unsupportedInclusions = budgetInclusions.filter((i) =>
    unsupportedList.includes(i),
  );

  const limitations: PlannerLimitation[] = [];
  for (const inc of unsupportedInclusions) {
    limitations.push({
      code: 'unsupported_budget_inclusion',
      message: pricesFlightsAndTransfers
        ? `Budget inclusion "${inc}" is not priced by the ${liveItineraryPilot ? 'live itinerary' : 'all-in mock'} planner; it remains a traveler limitation`
        : `Budget inclusion "${inc}" is not priced by the Phuket planner; it remains a traveler limitation`,
      field: 'budgetInclusions',
    });
  }

  const budgetKind = raw.budgetKind ?? 'target';
  const budgetCurrency = raw.budgetCurrency ?? 'EGP';
  const budgetAmountMinor =
    raw.budgetAmountMinor === undefined || raw.budgetAmountMinor === null
      ? null
      : raw.budgetAmountMinor;
  if (budgetAmountMinor != null && (!Number.isSafeInteger(budgetAmountMinor) || budgetAmountMinor < 0)) {
    throw AppException.validation('budgetAmountMinor must be a non-negative integer minor-unit amount');
  }

  if (budgetKind === 'hard_cap' && budgetAmountMinor == null) {
    throw AppException.validation('Hard budgets require budgetAmountMinor');
  }

  if (
    budgetKind === 'hard_cap' &&
    unsupportedInclusions.length > 0 &&
    budgetAmountMinor != null
  ) {
    limitations.push({
      code: 'hard_budget_unsupported_inclusions',
      message: pricesFlightsAndTransfers
        ? 'Hard all-in budget cannot be satisfied while unpriced inclusions (meals or other) are selected'
        : 'Hard all-in budget cannot be satisfied while unpriced inclusions (flights, meals, transfers, or other) are selected',
      field: 'budgetKind',
    });
  }

  let departureAirportCode: string | null = null;
  if (raw.departureAirportCode != null && raw.departureAirportCode !== '') {
    const code = raw.departureAirportCode.trim().toUpperCase();
    if (!IATA_RE.test(code)) {
      throw AppException.validation('departureAirportCode must be a 3-letter IATA code');
    }
    departureAirportCode = code;
  }

  if (pricesFlightsAndTransfers && budgetInclusions.includes('flights') && !departureAirportCode) {
    throw AppException.validation(
      'departureAirportCode is required when flights are included in the all-in budget planner',
    );
  }

  if (liveItineraryPilot && (raw.adults !== 2 || childrenAges.length !== 0)) {
    throw AppException.validation(
      'Live itinerary pilot supports exactly two adults and zero children',
    );
  }

  const occupancy = resolveOccupancyCode(raw.adults, childrenAges.length, raw.occupancyCode);
  if (occupancy.mismatchedExplicit) {
    limitations.push({
      code: 'occupancy_code_derived',
      message: `Requested occupancyCode did not match party composition; using ${occupancy.occupancyCode}`,
      field: 'occupancyCode',
    });
  }

  const asOfDate = raw.asOfDate ?? plannerLocalToday();
  assertDate(asOfDate, 'asOfDate');

  let nights = raw.nights;
  let candidateCheckIns: string[] = [];

  if (raw.dateMode === 'exact') {
    if (!raw.checkIn || !raw.checkOut) {
      throw AppException.validation('exact dates require checkIn and checkOut');
    }
    assertDate(raw.checkIn, 'checkIn');
    assertDate(raw.checkOut, 'checkOut');
    if (raw.checkOut <= raw.checkIn) {
      throw AppException.validation('checkOut must be after checkIn');
    }
    const derived = (Date.parse(raw.checkOut) - Date.parse(raw.checkIn)) / 86_400_000;
    if (nights != null && nights !== derived) {
      throw AppException.validation(
        `nights (${nights}) conflicts with checkIn/checkOut derived nights (${derived})`,
      );
    }
    nights = derived;
    candidateCheckIns = [raw.checkIn];
  } else if (raw.dateMode === 'flexible_month') {
    if (nights == null || !Number.isInteger(nights) || nights < 1 || nights > 14) {
      throw AppException.validation('flexible_month requires nights between 1 and 14');
    }
    const month = raw.preferredMonth;
    const year = raw.preferredYear;
    if (month == null || year == null || month < 1 || month > 12) {
      throw AppException.validation('flexible_month requires preferredMonth (1-12) and preferredYear');
    }
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const asOfMonthKey = asOfDate.slice(0, 7);
    if (monthKey < asOfMonthKey) {
      throw AppException.validation('flexible_month preferredMonth has already passed; choose a current or future month');
    }
    const dim = daysInMonth(year, month);
    const maxStartDay = Math.max(1, dim - nights);
    const firstStartDay = monthKey === asOfMonthKey ? Number(asOfDate.slice(8, 10)) : 1;
    if (firstStartDay > maxStartDay) {
      throw AppException.validation('flexible_month has no remaining start dates for these nights; choose a later month');
    }
    const dayIso = (day: number) => `${monthKey}-${String(day).padStart(2, '0')}`;
    // Deterministic order: first open day, then mid-month, then remaining ascending days.
    const preferred = [dayIso(firstStartDay)];
    const midDay = Math.min(15, maxStartDay);
    if (midDay > firstStartDay) preferred.push(dayIso(midDay));
    for (let day = firstStartDay + 1; day <= maxStartDay; day++) {
      if (day === midDay) continue;
      preferred.push(dayIso(day));
    }
    candidateCheckIns = liveItineraryPilot
      ? sampleLiveCheckIns(preferred[0]!, dayIso(maxStartDay))
      : preferred.slice(0, 14);
  } else if (raw.dateMode === 'flexible_range') {
    if (nights == null || !Number.isInteger(nights) || nights < 1 || nights > 14) {
      throw AppException.validation('flexible_range requires nights between 1 and 14');
    }
    if (!raw.flexibleFrom || !raw.flexibleTo) {
      throw AppException.validation('flexible_range requires flexibleFrom and flexibleTo');
    }
    assertDate(raw.flexibleFrom, 'flexibleFrom');
    assertDate(raw.flexibleTo, 'flexibleTo');
    if (raw.flexibleTo < raw.flexibleFrom) {
      throw AppException.validation('flexibleTo must be on or after flexibleFrom');
    }
    const lastStart = addDays(raw.flexibleTo, -(nights));
    if (lastStart < raw.flexibleFrom) {
      throw AppException.validation('flexible window is too short for the requested nights');
    }
    candidateCheckIns = liveItineraryPilot
      ? sampleLiveCheckIns(raw.flexibleFrom, lastStart)
      : enumerateRange(raw.flexibleFrom, lastStart).slice(0, 21);
  } else {
    throw AppException.validation('unsupported dateMode');
  }

  if (nights == null || nights < 1 || nights > 14) {
    throw AppException.validation('nights must resolve to a value between 1 and 14');
  }
  if (candidateCheckIns.length === 0) {
    throw AppException.validation('no candidate check-in dates could be derived');
  }

  const restrictions = raw.restrictions ?? {};
  return {
    // help_me_choose without segments stays on the Phuket pilot for flexible dates.
    // Exact-date help_me_choose is expanded to Bangkok→Phuket combo in personalize.
    destinationScope: raw.destination === 'help_me_choose' ? 'phuket' : raw.destination,
    dateMode: raw.dateMode,
    candidateCheckIns,
    nights,
    adults: raw.adults,
    childrenAges,
    childCount: childrenAges.length,
    requireWholeUnit: Boolean(raw.requireWholeUnit),
    occupancyCode: occupancy.occupancyCode,
    budgetAmountMinor,
    budgetCurrency,
    budgetKind,
    budgetInclusions,
    unsupportedInclusions,
    interests,
    interestTags: tagsForInterests(interests),
    pace,
    stopsPerDay: stopsForPace(pace),
    restrictions: {
      dietary: [...(restrictions.dietary ?? [])],
      accessibility: [...(restrictions.accessibility ?? [])],
      safety: [...(restrictions.safety ?? [])],
      excludedPlaceIds: [...(restrictions.excludedPlaceIds ?? [])],
      excludedExperienceIds: [...(restrictions.excludedExperienceIds ?? [])],
      excludedTags: [...(restrictions.excludedTags ?? [])],
      minAgeYears: restrictions.minAgeYears ?? null,
    },
    marketCode: raw.marketCode ?? 'EG_OUTBOUND',
    // Budget comparisons require estimate totals in the budget currency.
    displayCurrency:
      budgetAmountMinor != null
        ? budgetCurrency
        : (raw.displayCurrency ?? budgetCurrency),
    asOfDate,
    limitations,
    allInMockBudget,
    liveItineraryPilot,
    departureAirportCode,
  };
}

export function checkOutFrom(checkIn: string, nights: number): string {
  return addDays(checkIn, nights);
}
