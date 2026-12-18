import { z } from 'zod';
import { minorUnitsForCurrency, toMinorUnits } from './estimate-money';

export type ObservationScope =
  | 'legacy'
  | 'exact_unit_stay'
  /** Exact unit and dates, but the engine showed only a guest count, not adults and children. */
  | 'unit_stay_guest_count'
  | 'undated'
  | 'monthly_median'
  | 'property_level';

export type MandatoryFeeCompleteness = 'complete' | 'incomplete' | 'unknown' | 'conflict';

export type RateAccess = 'public' | 'members_only' | 'unknown';

export type RateAccessEvidence = {
  access: RateAccess;
  statement: string | null;
  sourceUrl: string | null;
};

export type FeeStatement = {
  statement: string;
  sourceUrl: string;
};

export type RateRestrictionStatus = 'verified' | 'unverified' | 'conflict';

/** Half-open date window: [start, end). A null bound is open on that side. */
export type DateWindow = {
  start: string | null;
  end: string | null;
};

/**
 * Rate-plan restrictions. With status 'verified', a null field means the source shows no such
 * restriction; otherwise null means not observed.
 */
export type RateRestrictions = {
  status: RateRestrictionStatus;
  statement: string | null;
  sourceUrl: string | null;
  minStayNights: number | null;
  /** Date-only window in the local calendar of bookingWindowTimezone. */
  bookingWindow: DateWindow | null;
  /** IANA timezone established by the rate source; required to evaluate a booking window. */
  bookingWindowTimezone: string | null;
  travelWindow: DateWindow | null;
  expiresAt: string | null;
  bundledServices: string[];
  isPackage: boolean;
};

export type TermConfirmationStatus = 'confirmed' | 'pending' | 'conflict';

export type SourceTiedTerm = {
  status: TermConfirmationStatus;
  summary: string | null;
  sourceUrl: string | null;
  ratePlanName: string | null;
};

export type PublicObservationTerms = {
  /** Terms shown directly on the rate-plan booking modal (e.g., RMS Cancellation Policy dialog). */
  ratePlanCancellation: SourceTiedTerm;
  /** Property-level general terms (e.g., website Terms & Conditions), kept separate from rate-plan modal. */
  propertyGeneralTerms: SourceTiedTerm | null;
  depositSchedule: SourceTiedTerm;
  balanceTiming: SourceTiedTerm;
  amendment: SourceTiedTerm;
  noShow: SourceTiedTerm;
};

export type OptionalExtraNote = {
  label: string;
  amount: string | null;
  currency: string | null;
  includedInDisplayedTotal: false;
};

export type RefundableDepositNote = {
  label: string;
  amount: string;
  currency: string;
  refundable: true;
  includedInDisplayedTotal: false;
};

export type PublicRateObservation = {
  id: string;
  accommodationUnitId: string | null;
  unitName: string;
  ratePlanName: string | null;
  observationScope: ObservationScope;
  checkIn: string | null;
  checkOut: string | null;
  adults: number | null;
  children: number | null;
  observedAt: string;
  sourceUrl: string;
  resolvedSourceUrl?: string;
  currency: string;
  displayedSubtotal: string | null;
  taxAndServiceAmount: string | null;
  displayedTotal: string;
  mandatoryFeeCompleteness: MandatoryFeeCompleteness;
  availabilityShown: string | null;
  terms: PublicObservationTerms;
  optionalExtras?: OptionalExtraNote[];
  refundableDeposits?: RefundableDepositNote[];
  /** Missing means unknown access. */
  rateAccess?: RateAccessEvidence;
  /** Guest count as displayed when the adult/child breakdown is not shown. */
  displayedGuestCount?: number | null;
  /** Required with fee completeness 'conflict'; each statement keeps its own source. */
  feeStatements?: FeeStatement[];
  /** Missing means unverified restrictions. */
  rateRestrictions?: RateRestrictions;
};

export type StaffPreviewQuery = {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
};

export type StaffPublicObservationItem = {
  observationId: string;
  accommodationUnitId: string | null;
  unitName: string;
  ratePlanName: string | null;
  observationScope: ObservationScope;
  currency: string;
  displayedSubtotal: string | null;
  taxAndServiceAmount: string | null;
  displayedTotal: string;
  mandatoryFeeCompleteness: MandatoryFeeCompleteness;
  feeStatements: FeeStatement[];
  availabilityShown: string | null;
  observedAt: string;
  sourceUrl: string;
  resolvedSourceUrl: string | null;
  adults: number | null;
  children: number | null;
  displayedGuestCount: number | null;
  rateAccess: RateAccessEvidence;
  rateRestrictions: RateRestrictions;
  terms: PublicObservationTerms;
  optionalExtras: OptionalExtraNote[];
  refundableDeposits: RefundableDepositNote[];
  /** Hard guardrails: public observations can never become confirmed rates, bookable inventory, or package totals. */
  priceKind: 'public_observation';
  supplierConfirmed: false;
  bookableAvailability: false;
  packageTotalEligible: false;
  /** Visible in staff preview even when excluded from all-in ranking. */
  visibleInStaffPreview: true;
  eligibleForAllInRanking: boolean;
  rankingExclusions: string[];
};

export type StaffPublicObservationPreview = {
  query: StaffPreviewQuery;
  /** Booking windows and offer expiry are checked against this instant. */
  evaluatedAt: string;
  items: StaffPublicObservationItem[];
  rankedObservationIds: string[];
  cheapestObservationId: string | null;
  rankingBlockers: string[];
};

const sourceTiedTermSchema = z.object({
  status: z.enum(['confirmed', 'pending', 'conflict']),
  summary: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  ratePlanName: z.string().nullable(),
});

const storedTermsSchema = z.object({
  ratePlanCancellation: sourceTiedTermSchema.optional(),
  propertyGeneralTerms: sourceTiedTermSchema.nullable().optional(),
  depositSchedule: sourceTiedTermSchema.optional(),
  balanceTiming: sourceTiedTermSchema.optional(),
  amendment: sourceTiedTermSchema.optional(),
  noShow: sourceTiedTermSchema.optional(),
});

const optionalExtrasSchema = z.array(
  z.object({
    label: z.string(),
    amount: z.string().nullable(),
    currency: z.string().nullable(),
  }),
);

const refundableDepositsSchema = z.array(
  z.object({ label: z.string(), amount: z.string(), currency: z.string() }),
);

/** Stored terms that are missing or malformed are reported as pending, never as confirmed. */
export function parseStoredTerms(raw: unknown, ratePlanName: string | null): PublicObservationTerms {
  const pending = (): SourceTiedTerm => ({ status: 'pending', summary: null, sourceUrl: null, ratePlanName });
  const parsed = storedTermsSchema.safeParse(raw);
  const terms = parsed.success ? parsed.data : {};
  return {
    ratePlanCancellation: terms.ratePlanCancellation ?? pending(),
    propertyGeneralTerms: terms.propertyGeneralTerms ?? null,
    depositSchedule: terms.depositSchedule ?? pending(),
    balanceTiming: terms.balanceTiming ?? pending(),
    amendment: terms.amendment ?? pending(),
    noShow: terms.noShow ?? pending(),
  };
}

export function parseStoredOptionalExtras(raw: unknown): OptionalExtraNote[] {
  const parsed = optionalExtrasSchema.safeParse(raw);
  return parsed.success ? parsed.data.map((extra) => ({ ...extra, includedInDisplayedTotal: false })) : [];
}

export function parseStoredRefundableDeposits(raw: unknown): RefundableDepositNote[] {
  const parsed = refundableDepositsSchema.safeParse(raw);
  return parsed.success
    ? parsed.data.map((deposit) => ({ ...deposit, refundable: true, includedInDisplayedTotal: false }))
    : [];
}

/** Evidence text counts only when it has a non-whitespace character. */
export function hasEvidenceText(value: string | null | undefined): value is string {
  return typeof value === 'string' && /\S/.test(value);
}

const feeStatementsSchema = z.array(z.object({ statement: z.string(), sourceUrl: z.string() }));

/** Statements with blank text or a blank source are dropped. */
export function parseStoredFeeStatements(raw: unknown): FeeStatement[] {
  const parsed = feeStatementsSchema.safeParse(raw);
  return parsed.success
    ? parsed.data.filter((s) => hasEvidenceText(s.statement) && hasEvidenceText(s.sourceUrl))
    : [];
}

/** Calendar date (YYYY-MM-DD) of an instant in an IANA timezone, or null for an unknown timezone. */
export function localDateIn(instant: string, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(instant));
    const get = (type: string) => parts.find((p) => p.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return null;
  }
}

export function parseStoredBundledServices(raw: unknown): string[] {
  const parsed = z.array(z.string()).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

const UNKNOWN_ACCESS: RateAccessEvidence = { access: 'unknown', statement: null, sourceUrl: null };

const UNVERIFIED_RESTRICTIONS: RateRestrictions = {
  status: 'unverified',
  statement: null,
  sourceUrl: null,
  minStayNights: null,
  bookingWindow: null,
  bookingWindowTimezone: null,
  travelWindow: null,
  expiresAt: null,
  bundledServices: [],
  isPackage: false,
};

function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
}

function rateAccessExclusions(access: RateAccessEvidence): string[] {
  if (access.access === 'members_only') return ['rate_access_members_only'];
  if (access.access === 'public' && hasEvidenceText(access.statement) && hasEvidenceText(access.sourceUrl)) return [];
  return ['rate_access_unknown'];
}

function partyExclusions(query: StaffPreviewQuery, obs: PublicRateObservation): string[] {
  if (obs.adults != null && obs.children != null) {
    return obs.adults === query.adults && obs.children === query.children ? [] : ['mismatched_party'];
  }
  const guests = obs.displayedGuestCount ?? null;
  if (guests == null) return ['mismatched_party'];
  return guests === query.adults + query.children
    ? ['party_breakdown_unknown']
    : ['party_breakdown_unknown', 'mismatched_party'];
}

function feeExclusions(obs: PublicRateObservation): string[] {
  switch (obs.mandatoryFeeCompleteness) {
    case 'complete':
      return [];
    case 'incomplete':
      return ['mandatory_fees_incomplete'];
    case 'conflict':
      return ['mandatory_fees_conflict'];
    default:
      return ['mandatory_fees_unknown'];
  }
}

function restrictionExclusions(query: StaffPreviewQuery, r: RateRestrictions, evaluatedAt: string): string[] {
  const out: string[] = [];
  if (r.status === 'unverified') out.push('rate_restrictions_unverified');
  else if (r.status === 'conflict') out.push('rate_restrictions_conflict');
  else if (!hasEvidenceText(r.statement) || !hasEvidenceText(r.sourceUrl)) out.push('rate_restrictions_unverified');

  if (r.isPackage) out.push('package_not_room_only');
  if (r.minStayNights != null && nightsBetween(query.checkIn, query.checkOut) < r.minStayNights) {
    out.push('minimum_stay_not_met');
  }
  const tw = r.travelWindow;
  if (tw && ((tw.start && query.checkIn < tw.start) || (tw.end && query.checkOut > tw.end))) {
    out.push('travel_window_not_met');
  }
  const bw = r.bookingWindow;
  if (bw) {
    const bookingDate = hasEvidenceText(r.bookingWindowTimezone)
      ? localDateIn(evaluatedAt, r.bookingWindowTimezone)
      : null;
    if (bookingDate == null) {
      out.push('booking_window_timezone_unverified');
    } else if ((bw.start && bookingDate < bw.start) || (bw.end && bookingDate >= bw.end)) {
      out.push('booking_window_not_met');
    }
  }
  if (r.expiresAt && Date.parse(evaluatedAt) >= Date.parse(r.expiresAt)) {
    out.push('offer_expired');
  }
  return out;
}

export function evaluatePublicRateObservation(
  query: StaffPreviewQuery,
  obs: PublicRateObservation,
  evaluatedAt: string = new Date().toISOString(),
): StaffPublicObservationItem {
  const exclusions: string[] = [];
  const rateAccess = obs.rateAccess ?? UNKNOWN_ACCESS;
  const rateRestrictions = obs.rateRestrictions ?? UNVERIFIED_RESTRICTIONS;

  if (obs.observationScope === 'legacy') {
    exclusions.push('legacy_observation_not_stay_evidence');
  } else if (obs.observationScope === 'undated') {
    exclusions.push('undated_price');
  } else if (obs.observationScope === 'monthly_median') {
    exclusions.push('monthly_median_not_exact_stay');
  } else if (obs.observationScope === 'property_level') {
    exclusions.push('property_level_not_exact_unit');
  }

  if (!obs.accommodationUnitId) {
    exclusions.push('missing_exact_unit');
  }

  if (!obs.checkIn || !obs.checkOut) {
    if (!exclusions.includes('undated_price')) exclusions.push('undated_price');
  } else if (obs.checkIn !== query.checkIn || obs.checkOut !== query.checkOut) {
    exclusions.push('mismatched_dates');
  }

  exclusions.push(
    ...partyExclusions(query, obs),
    ...feeExclusions(obs),
    ...rateAccessExclusions(rateAccess),
    ...restrictionExclusions(query, rateRestrictions, evaluatedAt),
  );

  const eligibleForAllInRanking = exclusions.length === 0;

  return {
    observationId: obs.id,
    accommodationUnitId: obs.accommodationUnitId,
    unitName: obs.unitName,
    ratePlanName: obs.ratePlanName,
    observationScope: obs.observationScope,
    currency: obs.currency,
    displayedSubtotal: obs.displayedSubtotal,
    taxAndServiceAmount: obs.taxAndServiceAmount,
    displayedTotal: obs.displayedTotal,
    mandatoryFeeCompleteness: obs.mandatoryFeeCompleteness,
    feeStatements: obs.feeStatements ?? [],
    availabilityShown: obs.availabilityShown,
    observedAt: obs.observedAt,
    sourceUrl: obs.sourceUrl,
    resolvedSourceUrl: obs.resolvedSourceUrl ?? null,
    adults: obs.adults,
    children: obs.children,
    displayedGuestCount: obs.displayedGuestCount ?? null,
    rateAccess,
    rateRestrictions,
    terms: obs.terms,
    optionalExtras: obs.optionalExtras ?? [],
    refundableDeposits: obs.refundableDeposits ?? [],
    priceKind: 'public_observation',
    supplierConfirmed: false,
    bookableAvailability: false,
    packageTotalEligible: false,
    visibleInStaffPreview: true,
    eligibleForAllInRanking,
    rankingExclusions: [...new Set(exclusions)],
  };
}

export function buildStaffPublicObservationPreview(
  query: StaffPreviewQuery,
  observations: PublicRateObservation[],
  evaluatedAt: string = new Date().toISOString(),
): StaffPublicObservationPreview {
  const items = observations.map((obs) => evaluatePublicRateObservation(query, obs, evaluatedAt));
  const rankable = items.filter((item) => item.eligibleForAllInRanking);
  const currencies = new Set(rankable.map((item) => item.currency));

  if (currencies.size > 1) {
    return {
      query,
      evaluatedAt,
      items,
      rankedObservationIds: [],
      cheapestObservationId: null,
      rankingBlockers: ['mixed_currency_ranking'],
    };
  }

  const minor = (item: StaffPublicObservationItem) =>
    toMinorUnits(item.displayedTotal, minorUnitsForCurrency(item.currency));

  const ranked = [...rankable]
    .sort((a, b) => {
      const diff = minor(a) - minor(b);
      return diff < 0n ? -1 : diff > 0n ? 1 : a.observationId.localeCompare(b.observationId);
    })
    .map((item) => item.observationId);

  return {
    query,
    evaluatedAt,
    items,
    rankedObservationIds: ranked,
    cheapestObservationId: ranked[0] ?? null,
    rankingBlockers: [],
  };
}
