import {
  convertCurrency,
  fromMinorUnits,
  minorUnitsForCurrency,
  toMinorUnits,
} from '../../../pricing/domain/estimate-money';
import type {
  EstimateLineItem,
  EstimateLimitation,
  EstimateResult,
  FxReferenceView,
} from '../../../pricing/domain/estimate-types';
import { ESTIMATE_CALCULATION_VERSION } from '../../../pricing/domain/estimate-types';
import type {
  ExperienceCandidate,
  NormalizedPlannerRequest,
  StayCandidate,
} from '../types';
import { destinationAirportForScope } from '../destination-airports';
import {
  ALL_IN_QUOTE_VERSION,
  lookupActivityQuote,
  lookupFlightQuote,
  lookupStayQuote,
  lookupTransferQuote,
  type AllInFlightQuote,
  type AllInSyntheticQuote,
  type AllInTransferQuote,
} from './mock-all-in-quotes.v1';

export type AllInComposeInput = {
  normalized: NormalizedPlannerRequest;
  checkIn: string;
  checkOut: string;
  stay: StayCandidate;
  experiences: ExperienceCandidate[];
  /** FX keyed by source currency → display/budget currency. */
  fxByCurrency: Map<string, FxReferenceView>;
  commercialSettingsId: string;
};

export type AllInComposeResult = {
  estimate: EstimateResult;
  flightQuote: AllInFlightQuote | null;
  transferQuote: AllInTransferQuote | null;
  quoteVersion: typeof ALL_IN_QUOTE_VERSION;
};

function partyCount(normalized: NormalizedPlannerRequest): number {
  return normalized.adults + normalized.childCount;
}

function convertQuoteAmount(
  quote: AllInSyntheticQuote,
  quantity: number,
  displayCurrency: string,
  fxByCurrency: Map<string, FxReferenceView>,
  missing: EstimateLimitation[],
): { totalMinor: number | null; unitMinor: number | null; fxId: string | null } {
  const sourceMinorUnits = minorUnitsForCurrency(quote.sourceCurrency);
  const displayMinorUnits = minorUnitsForCurrency(displayCurrency);
  let sourceUnitMinor: bigint;
  try {
    sourceUnitMinor = toMinorUnits(quote.amount, sourceMinorUnits, 'half_up');
  } catch {
    missing.push({
      code: 'invalid_synthetic_quote_amount',
      message: `Synthetic quote ${quote.quoteId} has an invalid amount`,
      field: quote.quoteId,
    });
    return { totalMinor: null, unitMinor: null, fxId: null };
  }

  const sourceTotal = sourceUnitMinor * BigInt(quantity);

  if (quote.sourceCurrency === displayCurrency) {
    return {
      totalMinor: Number(sourceTotal),
      unitMinor: Number(sourceUnitMinor),
      fxId: null,
    };
  }

  const fx = fxByCurrency.get(quote.sourceCurrency);
  if (!fx) {
    missing.push({
      code: 'missing_fx',
      message: `No approved FX rate from ${quote.sourceCurrency} to ${displayCurrency} for synthetic quote ${quote.quoteId}`,
      field: 'fx',
    });
    return { totalMinor: null, unitMinor: null, fxId: null };
  }

  const convertedTotal = convertCurrency(
    sourceTotal,
    sourceMinorUnits,
    displayMinorUnits,
    fx.rate,
    'half_up',
  );
  const convertedUnit = convertCurrency(
    sourceUnitMinor,
    sourceMinorUnits,
    displayMinorUnits,
    fx.rate,
    'half_up',
  );
  return {
    totalMinor: Number(convertedTotal),
    unitMinor: Number(convertedUnit),
    fxId: fx.id,
  };
}

/**
 * Build an EstimateResult-shaped all-in total from labeled synthetic quotes.
 * Does not call live providers. Marks every line as test/synthetic data.
 */
export function composeAllInEstimate(input: AllInComposeInput): AllInComposeResult {
  const { normalized, checkIn, checkOut, stay, experiences, fxByCurrency } = input;
  const displayCurrency = normalized.displayCurrency;
  const missing: EstimateLimitation[] = [];
  const limitations: EstimateLimitation[] = [
    {
      code: 'synthetic_test_pricing',
      message:
        'All-in totals use labeled synthetic/mock quotes (test data), not live supplier prices',
    },
  ];
  const lineItems: EstimateLineItem[] = [];
  let fxReferenceId: string | null = null;
  let subtotal: number | null = 0;

  const pushConverted = (
    opts: {
      key: string;
      kind: EstimateLineItem['kind'];
      label: string;
      quote: AllInSyntheticQuote;
      quantity: number;
    },
  ) => {
    const converted = convertQuoteAmount(
      opts.quote,
      opts.quantity,
      displayCurrency,
      fxByCurrency,
      missing,
    );
    if (converted.fxId) fxReferenceId = converted.fxId;
    if (converted.totalMinor == null || subtotal == null) {
      subtotal = null;
    } else {
      subtotal += converted.totalMinor;
    }
    lineItems.push({
      key: opts.key,
      kind: opts.kind,
      label: opts.label,
      quantity: opts.quantity,
      unitAmountMinor: converted.unitMinor,
      totalMinor: converted.totalMinor,
      currency: displayCurrency,
      sourceCurrency: opts.quote.sourceCurrency,
      sourceAmount: opts.quote.amount,
      amountKind: 'sampled_estimate',
      taxInclusion: 'unknown',
      rateVersionRef: opts.quote.quoteId,
      pricingBasis: {
        provider: opts.quote.provider,
        quoteVersion: opts.quote.quoteVersion,
        quoteId: opts.quote.quoteId,
        synthetic: true,
        testData: true,
      },
      notes: opts.quote.notes ?? 'Synthetic test data',
    });
  };

  let flightQuote: AllInFlightQuote | null = null;
  if (normalized.budgetInclusions.includes('flights')) {
    const origin = normalized.departureAirportCode;
    if (!origin) {
      missing.push({
        code: 'missing_departure_airport',
        message: 'Flights are included but departureAirportCode is missing',
        field: 'departureAirportCode',
      });
      subtotal = null;
    } else {
      flightQuote = lookupFlightQuote(
        origin,
        destinationAirportForScope(normalized.destinationScope),
      );
      if (!flightQuote) {
        missing.push({
          code: 'missing_flight_quote',
          message: `No synthetic flight quote for origin ${origin}`,
          field: 'departureAirportCode',
        });
        subtotal = null;
      } else {
        const qty = partyCount(normalized);
        pushConverted({
          key: `allin-flight-${flightQuote.quoteId}`,
          kind: 'transport',
          label: flightQuote.label,
          quote: flightQuote,
          quantity: qty,
        });
      }
    }
  }

  if (normalized.budgetInclusions.includes('stays')) {
    const stayQuote = lookupStayQuote({
      areaSlug: stay.areaSlug,
      placeSlug: stay.placeSlug,
    });
    if (!stayQuote) {
      missing.push({
        code: 'missing_stay_quote',
        message: `No synthetic stay quote for place ${stay.placeSlug} / area ${stay.areaSlug ?? 'unknown'}`,
        field: 'stays',
      });
      subtotal = null;
    } else {
      pushConverted({
        key: `allin-stay-${stayQuote.quoteId}`,
        kind: 'accommodation_night',
        label: `${stayQuote.label} · ${stay.placeNameEn}`,
        quote: stayQuote,
        quantity: normalized.nights,
      });
    }
  }

  if (normalized.budgetInclusions.includes('activities')) {
    for (const exp of experiences) {
      const activityQuote = lookupActivityQuote(exp.experienceSlug);
      if (!activityQuote) {
        missing.push({
          code: 'missing_activity_quote',
          message: `No synthetic activity quote for ${exp.experienceSlug}`,
          field: 'activities',
        });
        subtotal = null;
        continue;
      }
      pushConverted({
        key: `allin-activity-${activityQuote.quoteId}-${exp.experienceId}`,
        kind: 'experience',
        label: `${activityQuote.label} · ${exp.nameEn}`,
        quote: activityQuote,
        quantity: partyCount(normalized),
      });
    }
  }

  let transferQuote: AllInTransferQuote | null = null;
  if (normalized.budgetInclusions.includes('transfers')) {
    transferQuote = lookupTransferQuote(stay.areaSlug);
    if (!transferQuote) {
      missing.push({
        code: 'missing_transfer_quote',
        message: `No synthetic airport-transfer quote for area ${stay.areaSlug ?? 'unknown'}`,
        field: 'transfers',
      });
      subtotal = null;
    } else {
      pushConverted({
        key: `allin-transfer-${transferQuote.quoteId}`,
        kind: 'transport',
        label: transferQuote.label,
        quote: transferQuote,
        quantity: 1,
      });
    }
  }

  const hardBudgetEligible = missing.length === 0 && subtotal != null;
  const travelers = Math.max(1, partyCount(normalized));
  const perPerson =
    subtotal == null ? null : Math.floor(subtotal / travelers);

  const estimate: EstimateResult = {
    calculationVersion: `${ESTIMATE_CALCULATION_VERSION}+${ALL_IN_QUOTE_VERSION}`,
    commercialSettingsId: input.commercialSettingsId,
    fxReferenceId,
    displayCurrency,
    normalizedInputs: {
      party: { adults: normalized.adults, children: normalized.childCount },
      stay: {
        checkIn,
        checkOut,
        placeId: stay.placeId,
        accommodationUnitId: stay.unitId,
        offerId: stay.offerId ?? undefined,
        occupancyCode: normalized.occupancyCode,
        currency: 'THB',
      },
      experiences: experiences.map((e) => ({
        experienceId: e.experienceId,
        offerId: e.offerId,
      })),
      nights: Array.from({ length: normalized.nights }, (_, i) => {
        const d = new Date(`${checkIn}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + i);
        return d.toISOString().slice(0, 10);
      }),
      asOfDate: normalized.asOfDate,
    },
    selectedInventory: {
      stayPlaceId: stay.placeId,
      stayUnitId: stay.unitId,
      experienceIds: experiences.map((e) => e.experienceId),
      synthetic: true,
      quoteVersion: ALL_IN_QUOTE_VERSION,
    },
    rateVersions: {
      allInQuoteVersion: ALL_IN_QUOTE_VERSION,
      lines: lineItems.map((l) => l.rateVersionRef),
    },
    lineItems,
    totals: {
      currency: displayCurrency,
      groupSubtotalMinor: subtotal,
      perPersonMinor: perPerson,
      marginMinor: 0,
      taxMinor: 0,
      groupTotalMinor: subtotal,
      perPersonTotalMinor: perPerson,
    },
    completeness: {
      isComplete: hardBudgetEligible,
      hardBudgetEligible,
      missing,
      limitations,
    },
    availability: {
      overall: hardBudgetEligible ? 'available' : 'unknown',
      items: lineItems.map((l) => ({
        key: l.key,
        status: l.totalMinor == null ? 'unknown' : 'available',
        supplierConfirmationRequired: false,
        notes: 'Synthetic test quote',
      })),
    },
    quoteExpiresAt: null,
  };

  return {
    estimate,
    flightQuote,
    transferQuote,
    quoteVersion: ALL_IN_QUOTE_VERSION,
  };
}

/** Local HH:MM plus minutes, clamped to same calendar day representation. */
export function addLocalMinutes(hhmm: string, minutes: number): string {
  const [hs, ms] = hhmm.split(':').map(Number);
  const total = (hs ?? 0) * 60 + (ms ?? 0) + minutes;
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function subtractLocalMinutes(hhmm: string, minutes: number): string {
  return addLocalMinutes(hhmm, -minutes);
}

/** Debug helper — formats minor units for logs/tests. */
export function formatAllInMinor(minor: number | null, currency: string): string {
  if (minor == null) return `missing ${currency}`;
  const units = minorUnitsForCurrency(currency);
  return `${fromMinorUnits(BigInt(minor), units)} ${currency}`;
}
