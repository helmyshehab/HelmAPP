/**
 * Compose a labeled synthetic all-in estimate for Bangkok→Phuket open-jaw trips.
 * Mock/demo only — not live supplier fares.
 */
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
import type { StayCandidate } from '../types';
import {
  ALL_IN_DOMESTIC_BKK_HKT,
  ALL_IN_QUOTE_VERSION,
  lookupOpenJawFlightQuotes,
  lookupStayQuote,
  lookupTransferQuote,
  type AllInSyntheticQuote,
} from './mock-all-in-quotes.v1';

export type ThailandComboEstimateInput = {
  originCode: string | null | undefined;
  displayCurrency: string;
  adults: number;
  childCount: number;
  bangkokNights: number;
  phuketNights: number;
  checkIn: string;
  checkOut: string;
  bangkokStay: StayCandidate | null | undefined;
  phuketStay: StayCandidate | null | undefined;
  fxByCurrency: Map<string, FxReferenceView>;
  commercialSettingsId: string;
  includeFlights: boolean;
  includeStays: boolean;
  includeTransfers: boolean;
};

export type ThailandComboEstimateResult = {
  estimate: EstimateResult;
  openJawWired: boolean;
  missing: EstimateLimitation[];
};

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
      message: `No approved FX rate from ${quote.sourceCurrency} to ${displayCurrency}`,
      field: 'fx',
    });
    return { totalMinor: null, unitMinor: null, fxId: null };
  }

  return {
    totalMinor: Number(
      convertCurrency(sourceTotal, sourceMinorUnits, displayMinorUnits, fx.rate, 'half_up'),
    ),
    unitMinor: Number(
      convertCurrency(sourceUnitMinor, sourceMinorUnits, displayMinorUnits, fx.rate, 'half_up'),
    ),
    fxId: fx.id,
  };
}

export function composeThailandComboAllInEstimate(
  input: ThailandComboEstimateInput,
): ThailandComboEstimateResult {
  const missing: EstimateLimitation[] = [];
  const limitations: EstimateLimitation[] = [
    {
      code: 'synthetic_test_pricing',
      message:
        'Thailand combo totals use labeled synthetic/mock quotes (test data), not live supplier prices',
    },
    {
      code: 'thailand_combo_open_jaw_mock',
      message:
        'International legs are mock open-jaw (origin→BKK outbound, HKT→origin return). Not a live airfare.',
      field: 'departureAirportCode',
    },
    {
      code: 'thailand_combo_domestic_synthetic',
      message: `Domestic BKK→HKT uses ${ALL_IN_DOMESTIC_BKK_HKT.label}`,
      field: 'segments',
    },
  ];

  const lineItems: EstimateLineItem[] = [];
  let fxReferenceId: string | null = null;
  let subtotal: number | null = 0;
  const party = Math.max(1, input.adults + input.childCount);
  let openJawWired = false;

  const push = (key: string, kind: EstimateLineItem['kind'], label: string, quote: AllInSyntheticQuote, quantity: number) => {
    const converted = convertQuoteAmount(
      quote,
      quantity,
      input.displayCurrency,
      input.fxByCurrency,
      missing,
    );
    if (converted.fxId) fxReferenceId = converted.fxId;
    if (converted.totalMinor == null || subtotal == null) subtotal = null;
    else subtotal += converted.totalMinor;
    lineItems.push({
      key,
      kind,
      label,
      quantity,
      unitAmountMinor: converted.unitMinor,
      totalMinor: converted.totalMinor,
      currency: input.displayCurrency,
      sourceCurrency: quote.sourceCurrency,
      sourceAmount: quote.amount,
      amountKind: 'sampled_estimate',
      taxInclusion: 'unknown',
      rateVersionRef: quote.quoteId,
      pricingBasis: {
        provider: quote.provider,
        quoteVersion: quote.quoteVersion,
        quoteId: quote.quoteId,
        synthetic: true,
        testData: true,
      },
      notes: quote.notes ?? 'Synthetic test data',
    });
  };

  if (input.includeFlights) {
    const origin = input.originCode?.trim().toUpperCase();
    if (!origin) {
      missing.push({
        code: 'missing_departure_airport',
        message: 'Flights are included but departureAirportCode is missing',
        field: 'departureAirportCode',
      });
      subtotal = null;
    } else {
      const openJaw = lookupOpenJawFlightQuotes({
        originCode: origin,
        arriveAirport: 'BKK',
        returnAirport: 'HKT',
      });
      if (!openJaw) {
        missing.push({
          code: 'missing_open_jaw_flight_quote',
          message: `No synthetic open-jaw quotes for ${origin}→BKK / HKT→${origin}`,
          field: 'departureAirportCode',
        });
        subtotal = null;
      } else {
        openJawWired = true;
        push(
          `allin-flight-${openJaw.outbound.quoteId}`,
          'transport',
          openJaw.outbound.label,
          openJaw.outbound,
          party,
        );
        push(
          `allin-flight-${openJaw.inbound.quoteId}`,
          'transport',
          openJaw.inbound.label,
          openJaw.inbound,
          party,
        );
      }
    }
    push(
      `allin-flight-${ALL_IN_DOMESTIC_BKK_HKT.quoteId}`,
      'transport',
      ALL_IN_DOMESTIC_BKK_HKT.label,
      ALL_IN_DOMESTIC_BKK_HKT,
      party,
    );
  }

  if (input.includeStays) {
    for (const [nights, stay, tag] of [
      [input.bangkokNights, input.bangkokStay, 'bangkok'] as const,
      [input.phuketNights, input.phuketStay, 'phuket'] as const,
    ]) {
      if (!stay) {
        missing.push({
          code: 'missing_combo_stay',
          message: `No stay selected for ${tag} segment`,
          field: 'stays',
        });
        subtotal = null;
        continue;
      }
      const stayQuote = lookupStayQuote({
        areaSlug: stay.areaSlug,
        placeSlug: stay.placeSlug,
      });
      if (!stayQuote) {
        missing.push({
          code: 'missing_stay_quote',
          message: `No synthetic stay quote for ${stay.placeSlug}`,
          field: 'stays',
        });
        subtotal = null;
        continue;
      }
      push(
        `allin-stay-${tag}-${stayQuote.quoteId}`,
        'accommodation_night',
        `${stayQuote.label} · ${stay.placeNameEn}`,
        stayQuote,
        nights,
      );
    }
  }

  if (input.includeTransfers) {
    for (const [stay, tag] of [
      [input.bangkokStay, 'bangkok'] as const,
      [input.phuketStay, 'phuket'] as const,
    ]) {
      if (!stay) continue;
      const transferQuote = lookupTransferQuote(stay.areaSlug);
      if (!transferQuote) {
        missing.push({
          code: 'missing_transfer_quote',
          message: `No synthetic transfer quote for ${stay.areaSlug ?? 'unknown'}`,
          field: 'transfers',
        });
        subtotal = null;
        continue;
      }
      push(
        `allin-transfer-${tag}-${transferQuote.quoteId}`,
        'transport',
        transferQuote.label,
        transferQuote,
        1,
      );
    }
  }

  const hardBudgetEligible = missing.length === 0 && subtotal != null;
  const perPerson = subtotal == null ? null : Math.floor(subtotal / party);

  const estimate: EstimateResult = {
    calculationVersion: `${ESTIMATE_CALCULATION_VERSION}+${ALL_IN_QUOTE_VERSION}+thailand-combo-openjaw`,
    commercialSettingsId: input.commercialSettingsId,
    fxReferenceId,
    displayCurrency: input.displayCurrency,
    normalizedInputs: {
      party: { adults: input.adults, children: input.childCount },
      stay: {
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        placeId: input.bangkokStay?.placeId ?? '',
        accommodationUnitId: input.bangkokStay?.unitId ?? '',
        occupancyCode: 'combo',
        currency: 'THB',
      },
      experiences: [],
      nights: Array.from(
        { length: input.bangkokNights + input.phuketNights },
        (_, i) => {
          const d = new Date(`${input.checkIn}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + i);
          return d.toISOString().slice(0, 10);
        },
      ),
      asOfDate: input.checkIn,
    },
    selectedInventory: {
      stayPlaceId: input.bangkokStay?.placeId ?? '',
      stayUnitId: input.bangkokStay?.unitId ?? '',
      experienceIds: [],
      synthetic: true,
      quoteVersion: ALL_IN_QUOTE_VERSION,
    },
    rateVersions: {
      allInQuoteVersion: ALL_IN_QUOTE_VERSION,
      lines: lineItems.map((l) => l.rateVersionRef),
    },
    lineItems,
    totals: {
      currency: input.displayCurrency,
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

  void fromMinorUnits;
  return { estimate, openJawWired, missing };
}
