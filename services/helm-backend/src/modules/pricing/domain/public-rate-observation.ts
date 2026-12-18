import { z } from 'zod';
import { minorUnitsForCurrency, toMinorUnits } from './estimate-money';

export type ObservationScope =
  | 'legacy'
  | 'exact_unit_stay'
  | 'undated'
  | 'monthly_median'
  | 'property_level';

export type MandatoryFeeCompleteness = 'complete' | 'incomplete' | 'unknown';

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
  availabilityShown: string | null;
  observedAt: string;
  sourceUrl: string;
  resolvedSourceUrl: string | null;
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

export function evaluatePublicRateObservation(
  query: StaffPreviewQuery,
  obs: PublicRateObservation,
): StaffPublicObservationItem {
  const exclusions: string[] = [];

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

  if (obs.adults == null || obs.children == null) {
    exclusions.push('mismatched_party');
  } else if (obs.adults !== query.adults || obs.children !== query.children) {
    exclusions.push('mismatched_party');
  }

  if (obs.mandatoryFeeCompleteness === 'unknown') {
    exclusions.push('mandatory_fees_unknown');
  } else if (obs.mandatoryFeeCompleteness === 'incomplete') {
    exclusions.push('mandatory_fees_incomplete');
  }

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
    availabilityShown: obs.availabilityShown,
    observedAt: obs.observedAt,
    sourceUrl: obs.sourceUrl,
    resolvedSourceUrl: obs.resolvedSourceUrl ?? null,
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
): StaffPublicObservationPreview {
  const items = observations.map((obs) => evaluatePublicRateObservation(query, obs));
  const rankable = items.filter((item) => item.eligibleForAllInRanking);
  const currencies = new Set(rankable.map((item) => item.currency));

  if (currencies.size > 1) {
    return {
      query,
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
    items,
    rankedObservationIds: ranked,
    cheapestObservationId: ranked[0] ?? null,
    rankingBlockers: [],
  };
}
