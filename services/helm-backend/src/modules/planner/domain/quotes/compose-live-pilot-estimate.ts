import {
  convertCurrency,
  fromMinorUnits,
  minorUnitsForCurrency,
} from '../../../pricing/domain/estimate-money';
import type {
  EstimateLineItem,
  EstimateLimitation,
  EstimateResult,
  FxReferenceView,
} from '../../../pricing/domain/estimate-types';
import { ESTIMATE_CALCULATION_VERSION } from '../../../pricing/domain/estimate-types';
import type { NormalizedPlannerRequest, StayCandidate } from '../types';

export const LIVE_PILOT_ITINERARY_VERSION = 'live-pilot-itinerary.v1';

export const AIRPORT_EXIT_MINUTES = 60;
export const INTERNATIONAL_CHECK_IN_MINUTES = 180;

/** Default evidence reuse window for live hotel/flight snapshots (minutes). */
export const LIVE_PILOT_EVIDENCE_TTL_MINUTES = 30;

export type LivePilotHotelQuote = {
  placeId: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  totalMinor: number;
  currency: 'USD';
  fetchedAt?: string;
};

export type LivePilotFlightQuote = {
  currency: 'USD';
  totalMinor: number;
  seller: string;
  baggageEvidence: string;
  outboundStops: 0 | 1;
  inboundStops: 0 | 1;
  outbound: Array<{
    from: string;
    to: string;
    departureLocal: string;
    arrivalLocal: string;
    flightNumber: string;
  }>;
  inbound: LivePilotFlightQuote['outbound'];
  outboundDurationMinutes: number;
  inboundDurationMinutes: number;
  checkedBagsPerAdult?: 1;
  fetchedAt?: string;
};

export type LivePilotAreaTransfer = {
  direction: string;
  totalMinor: number;
  currency: string;
  vehicle: string;
  source: string;
  areaRateId: string;
  priceBasis: string;
  driveMinutes?: number | null;
  sourceObservationId?: string;
};

export type LivePilotTransferReference = {
  direction: string;
  pickupLocal: string | null;
  totalMinor: number;
  currency: string;
  vehicle: string;
  source: string;
  fitAssumption: string;
  areaRateId: string;
  priceBasis: string;
  driveMinutes: number | null;
};

export type LivePilotProviderEvidence = {
  hotel: LivePilotHotelQuote | null;
  flight: LivePilotFlightQuote | null;
  fetchedAt: string;
  expiresAt: string;
};

export type LivePilotComposeInput = {
  normalized: NormalizedPlannerRequest;
  checkIn: string;
  checkOut: string;
  stay: StayCandidate;
  hotel: LivePilotHotelQuote | null;
  flight: LivePilotFlightQuote | null;
  flightStatus: string | null;
  /** One flat area rate per direction — never charge timed observations alongside these. */
  transfers: LivePilotAreaTransfer[];
  /** Experience (and experience-transport) lines already converted to display currency. */
  activityLines: EstimateLineItem[];
  activityMissing: EstimateLimitation[];
  fxByCurrency: Map<string, FxReferenceView>;
  commercialSettingsId: string;
  quoteTtlMinutes?: number;
  evidenceFetchedAt?: string;
};

export type LivePilotComposeResult = {
  estimate: EstimateResult;
  transferReferences: LivePilotTransferReference[];
  quoteVersion: typeof LIVE_PILOT_ITINERARY_VERSION;
  /** Always false for area-rate pricing: timing is validated separately or blocks checkout. */
  transferFitAssumed: false;
  providerEvidence: LivePilotProviderEvidence;
};

function phuketMinute(str: string | undefined): number | null {
  if (!str || !/^\d{4}-\d{2}-\d{2}[ T](?:[01]\d|2[0-3]):[0-5]\d$/.test(str)) return null;
  const minute = Date.parse(`${str.replace(' ', 'T')}:00+07:00`) / 60_000;
  return Number.isFinite(minute) ? minute : null;
}

function formatPhuketLocal(minute: number): string {
  const ms = minute * 60_000;
  const d = new Date(ms);
  // Asia/Bangkok is UTC+7 with no DST.
  const bangkok = new Date(ms + 7 * 60 * 60_000);
  const y = bangkok.getUTCFullYear();
  const mo = String(bangkok.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bangkok.getUTCDate()).padStart(2, '0');
  const hh = String(bangkok.getUTCHours()).padStart(2, '0');
  const mm = String(bangkok.getUTCMinutes()).padStart(2, '0');
  void d;
  return `${y}-${mo}-${day} ${hh}:${mm}`;
}

function hmOnDate(date: string, hm: string | null | undefined): number | null {
  if (!hm || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hm)) return null;
  return phuketMinute(`${date} ${hm}`);
}

/**
 * Derive the airport↔hotel pickup from the selected flight, buffers, and sourced drive.
 * Outbound: leave HKT at arrival + airport-exit buffer.
 * Return: leave the hotel so the car reaches HKT by departure − international check-in buffer.
 */
export function deriveTransferPickup(args: {
  direction: string;
  flight: LivePilotFlightQuote | null;
  driveMinutes: number;
}): { pickupLocal: string; windowNote: string } | { gap: string } {
  const { direction, flight, driveMinutes } = args;
  if (!flight) return { gap: 'No selected flight to derive airport pickup windows' };
  if (!Number.isFinite(driveMinutes) || driveMinutes < 1) {
    return { gap: 'Sourced drive duration is missing; transfer prices are shown but pickup timing cannot be verified for checkout' };
  }
  if (direction === 'airport_to_hotel') {
    const arrival = phuketMinute(flight.outbound.at(-1)?.arrivalLocal);
    if (arrival == null) return { gap: 'Outbound flight arrival time is missing' };
    const pickup = arrival + AIRPORT_EXIT_MINUTES;
    return {
      pickupLocal: formatPhuketLocal(pickup),
      windowNote: `Airport pickup from ${formatPhuketLocal(pickup)} (arrival + ${AIRPORT_EXIT_MINUTES}m exit buffer); ${driveMinutes}m drive to hotel`,
    };
  }
  if (direction === 'hotel_to_airport') {
    const departure = phuketMinute(flight.inbound[0]?.departureLocal);
    if (departure == null) return { gap: 'Return flight departure time is missing' };
    const arriveAirportBy = departure - INTERNATIONAL_CHECK_IN_MINUTES;
    const pickup = arriveAirportBy - driveMinutes;
    return {
      pickupLocal: formatPhuketLocal(pickup),
      windowNote: `Hotel pickup at ${formatPhuketLocal(pickup)} so the car reaches HKT by ${formatPhuketLocal(arriveAirportBy)} (${INTERNATIONAL_CHECK_IN_MINUTES}m before departure)`,
    };
  }
  return { gap: `Unknown transfer direction ${direction}` };
}

function hotelTimingGap(args: {
  direction: string;
  pickupLocal: string;
  driveMinutes: number;
  checkIn: string;
  checkOut: string;
  stay: StayCandidate;
}): string | null {
  const pickup = phuketMinute(args.pickupLocal);
  if (pickup == null) return 'Derived pickup time is invalid';
  if (args.direction === 'airport_to_hotel') {
    // Arriving before published check-in is allowed (wait / early luggage). Block only when
    // the derived hotel arrival falls on a calendar day before the stay check-in date.
    const hotelArrival = pickup + args.driveMinutes;
    const checkInDayStart = phuketMinute(`${args.checkIn} 00:00`);
    if (checkInDayStart != null && hotelArrival < checkInDayStart) {
      return `Hotel arrival ${formatPhuketLocal(hotelArrival)} is before check-in day ${args.checkIn}`;
    }
    void args.stay;
    return null;
  }
  if (args.direction === 'hotel_to_airport') {
    // Morning flights often leave before checkout; evening flights leave after.
    // Block only when the derived pickup falls after the checkout calendar day.
    const checkOutDayEnd = phuketMinute(`${args.checkOut} 23:59`);
    if (checkOutDayEnd != null && pickup > checkOutDayEnd) {
      return `Hotel pickup ${args.pickupLocal} is after checkout day ${args.checkOut} (${args.stay.checkOutTime ?? '12:00'} published checkout)`;
    }
    return null;
  }
  return null;
}

function convertSourceMinor(args: {
  sourceTotalMinor: number;
  sourceCurrency: string;
  displayCurrency: string;
  fxByCurrency: Map<string, FxReferenceView>;
  missing: EstimateLimitation[];
  field: string;
  label: string;
}): { totalMinor: number | null; fxId: string | null } {
  const { sourceTotalMinor, sourceCurrency, displayCurrency, fxByCurrency, missing, field, label } =
    args;
  if (!Number.isSafeInteger(sourceTotalMinor) || sourceTotalMinor < 0) {
    missing.push({
      code: 'invalid_live_quote_amount',
      message: `${label} has an invalid amount`,
      field,
    });
    return { totalMinor: null, fxId: null };
  }
  if (sourceCurrency === displayCurrency) {
    return { totalMinor: sourceTotalMinor, fxId: null };
  }
  const fx = fxByCurrency.get(sourceCurrency);
  if (!fx) {
    missing.push({
      code: 'missing_fx',
      message: `No approved FX rate from ${sourceCurrency} to ${displayCurrency} for ${label}`,
      field: 'fx',
    });
    return { totalMinor: null, fxId: null };
  }
  const converted = convertCurrency(
    BigInt(sourceTotalMinor),
    minorUnitsForCurrency(sourceCurrency),
    minorUnitsForCurrency(displayCurrency),
    fx.rate,
    'half_up',
  );
  return { totalMinor: Number(converted), fxId: fx.id };
}

/**
 * Compose an itemized EGP (or display-currency) group estimate from live hotel/flight
 * quotes, Patong area transfer rates, and approved catalog activity lines.
 * Transfer prices and pickup timing are evaluated separately.
 */
export function composeLivePilotEstimate(input: LivePilotComposeInput): LivePilotComposeResult {
  const { normalized, checkIn, checkOut, stay, fxByCurrency } = input;
  const displayCurrency = normalized.displayCurrency;
  const missing: EstimateLimitation[] = [];
  const limitations: EstimateLimitation[] = [
    {
      code: 'live_supplier_observation',
      message:
        'Hotel and flight amounts are live seller observations that still require supplier confirmation',
    },
  ];
  const lineItems: EstimateLineItem[] = [];
  let fxReferenceId: string | null = null;
  let subtotal: number | null = 0;
  const transferFitAssumed = false as const;
  const fetchedAt = input.evidenceFetchedAt ?? new Date().toISOString();
  const ttlMinutes = input.quoteTtlMinutes ?? LIVE_PILOT_EVIDENCE_TTL_MINUTES;
  const expiresAt = new Date(Date.parse(fetchedAt) + ttlMinutes * 60_000).toISOString();

  const addLine = (line: EstimateLineItem) => {
    lineItems.push(line);
    if (line.totalMinor == null || subtotal == null) subtotal = null;
    else subtotal += line.totalMinor;
  };

  const pushConverted = (opts: {
    key: string;
    kind: EstimateLineItem['kind'];
    label: string;
    quantity: number;
    sourceTotalMinor: number;
    sourceCurrency: string;
    amountKind: EstimateLineItem['amountKind'];
    rateVersionRef: string | null;
    pricingBasis?: Record<string, unknown>;
    notes?: string;
  }) => {
    const converted = convertSourceMinor({
      sourceTotalMinor: opts.sourceTotalMinor,
      sourceCurrency: opts.sourceCurrency,
      displayCurrency,
      fxByCurrency,
      missing,
      field: opts.key,
      label: opts.label,
    });
    if (converted.fxId) fxReferenceId = converted.fxId;
    const unit =
      converted.totalMinor == null
        ? null
        : Math.floor(converted.totalMinor / Math.max(1, opts.quantity));
    addLine({
      key: opts.key,
      kind: opts.kind,
      label: opts.label,
      quantity: opts.quantity,
      unitAmountMinor: unit,
      totalMinor: converted.totalMinor,
      currency: displayCurrency,
      sourceCurrency: opts.sourceCurrency,
      sourceAmount: fromMinorUnits(
        BigInt(opts.sourceTotalMinor),
        minorUnitsForCurrency(opts.sourceCurrency),
      ),
      amountKind: opts.amountKind,
      taxInclusion: 'unknown',
      rateVersionRef: opts.rateVersionRef,
      pricingBasis: opts.pricingBasis,
      notes: opts.notes,
    });
  };

  if (normalized.budgetInclusions.includes('stays')) {
    if (!input.hotel) {
      missing.push({
        code: 'missing_hotel_quote',
        message: 'No verified live hotel quote for the selected stay',
        field: 'stays',
      });
      subtotal = null;
    } else {
      pushConverted({
        key: `live-hotel-${input.hotel.placeId}`,
        kind: 'accommodation_night',
        label: `Live hotel · ${input.hotel.hotelName}`,
        quantity: normalized.nights,
        sourceTotalMinor: input.hotel.totalMinor,
        sourceCurrency: input.hotel.currency,
        amountKind: 'sampled_estimate',
        rateVersionRef: `live-hotel:${input.hotel.placeId}:${input.hotel.checkIn}`,
        pricingBasis: {
          provider: 'serpapi_google_hotels',
          quoteVersion: LIVE_PILOT_ITINERARY_VERSION,
          live: true,
        },
        notes: 'Live hotel observation; supplier confirmation required',
      });
    }
  }

  if (normalized.budgetInclusions.includes('flights')) {
    if (!input.flight) {
      missing.push({
        code: 'missing_flight_quote',
        message: input.flightStatus
          ? `No verified live flight quote (${input.flightStatus})`
          : 'No verified live flight quote for the selected dates',
        field: 'flights',
      });
      subtotal = null;
    } else {
      pushConverted({
        key: `live-flight-${input.flight.seller}`,
        kind: 'transport',
        label: `Live flight · ${input.flight.seller} (${input.flight.checkedBagsPerAdult ? '2 adults, 1 checked bag each' : '2 adults'})`,
        quantity: 1,
        sourceTotalMinor: input.flight.totalMinor,
        sourceCurrency: input.flight.currency,
        amountKind: 'sampled_estimate',
        rateVersionRef: `live-flight:${input.flight.seller}:${input.flight.totalMinor}`,
        pricingBasis: {
          provider: 'serpapi_google_flights',
          quoteVersion: LIVE_PILOT_ITINERARY_VERSION,
          live: true,
          seller: input.flight.seller,
          baggageEvidence: input.flight.baggageEvidence,
          outboundStops: input.flight.outboundStops,
          inboundStops: input.flight.inboundStops,
        },
        notes: input.flight.baggageEvidence,
      });
    }
  }

  const transferReferences: LivePilotTransferReference[] = [];

  if (normalized.budgetInclusions.includes('transfers')) {
    for (const [direction, leg] of [
      ['airport_to_hotel', 'outbound airport transfer'],
      ['hotel_to_airport', 'return airport transfer'],
    ] as const) {
      const rate = input.transfers.find((reference) => reference.direction === direction);
      if (!rate) {
        missing.push({
          code: 'missing_transfer_quote',
          message: `No staff-approved ${leg} area rate for the selected hotel area`,
          field: `transfers.${direction}`,
        });
        subtotal = null;
        continue;
      }

      const derived = deriveTransferPickup({
        direction,
        flight: input.flight,
        driveMinutes: rate.driveMinutes ?? 0,
      });
      let pickupLocal: string | null = null;
      let timingNote: string;
      let timingBlocks = false;

      if ('gap' in derived) {
        timingBlocks = true;
        timingNote = derived.gap;
        const code = rate.driveMinutes == null || rate.driveMinutes < 1
          ? 'missing_transfer_drive_duration'
          : 'transfer_timing_unverified';
        missing.push({
          code,
          message: derived.gap,
          field: `transfers.${direction}`,
        });
        subtotal = null;
      } else {
        pickupLocal = derived.pickupLocal;
        timingNote = derived.windowNote;
        const hotelGap = hotelTimingGap({
          direction,
          pickupLocal: derived.pickupLocal,
          driveMinutes: rate.driveMinutes!,
          checkIn,
          checkOut,
          stay,
        });
        if (hotelGap) {
          timingBlocks = true;
          timingNote = hotelGap;
          missing.push({
            code: 'transfer_timing_unverified',
            message: hotelGap,
            field: `transfers.${direction}`,
          });
          subtotal = null;
        }
      }

      transferReferences.push({
        direction: rate.direction,
        pickupLocal,
        totalMinor: rate.totalMinor,
        currency: rate.currency,
        vehicle: rate.vehicle,
        source: rate.source,
        fitAssumption: timingNote,
        areaRateId: rate.areaRateId,
        priceBasis: rate.priceBasis,
        driveMinutes: rate.driveMinutes ?? null,
      });

      pushConverted({
        key: `live-transfer-${rate.direction}`,
        kind: 'transport',
        label: `Pilot ${leg} · ${rate.source}`,
        quantity: 1,
        sourceTotalMinor: rate.totalMinor,
        sourceCurrency: rate.currency,
        amountKind: 'sampled_estimate',
        rateVersionRef: `pilot-area-transfer:${rate.areaRateId}`,
        pricingBasis: {
          provider: rate.source,
          quoteVersion: LIVE_PILOT_ITINERARY_VERSION,
          pilotReference: true,
          areaRateId: rate.areaRateId,
          priceBasis: rate.priceBasis,
          fitAssumed: false,
          timingBlocksCheckout: timingBlocks,
          vehicle: rate.vehicle,
          pickupLocal,
          driveMinutes: rate.driveMinutes ?? null,
          sourceObservationId: rate.sourceObservationId ?? null,
        },
        notes: timingNote,
      });
    }
  }

  if (normalized.budgetInclusions.includes('activities')) {
    for (const lim of input.activityMissing) {
      const remapped: EstimateLimitation =
        lim.code === 'unknown_price' || lim.code === 'expired_rate' || lim.code === 'missing_month_rate'
          ? {
              code: 'missing_activity_rate',
              message: lim.message,
              field: lim.field,
            }
          : lim;
      if (!missing.some((m) => m.code === remapped.code && m.field === remapped.field && m.message === remapped.message)) {
        missing.push(remapped);
      }
      if (remapped.code === 'missing_fx' || remapped.code === 'fx_required' || remapped.code === 'missing_activity_rate') {
        subtotal = null;
      }
    }
    if (input.activityLines.length === 0 && input.activityMissing.length === 0) {
      missing.push({
        code: 'missing_activity_rate',
        message: 'No approved activity rates were available for the selected experiences',
        field: 'activities',
      });
      subtotal = null;
    }
    for (const line of input.activityLines) {
      if (line.totalMinor == null) {
        missing.push({
          code: 'missing_activity_rate',
          message: `${line.label} is missing an approved activity rate`,
          field: line.key,
        });
        subtotal = null;
      }
      addLine({
        ...line,
        pricingBasis: {
          ...(line.pricingBasis ?? {}),
          quoteVersion: LIVE_PILOT_ITINERARY_VERSION,
          approvedCatalogRate: line.amountKind === 'supplier_provided' || line.amountKind === 'explicit_free',
        },
      });
    }
  }

  const complete = missing.length === 0 && subtotal != null;
  const groupTotal = complete ? subtotal : null;
  const travelers = Math.max(1, normalized.adults + normalized.childCount);
  const perPerson = groupTotal == null ? null : Math.floor(groupTotal / travelers);

  const providerEvidence: LivePilotProviderEvidence = {
    hotel: input.hotel,
    flight: input.flight,
    fetchedAt,
    expiresAt,
  };

  const estimate: EstimateResult = {
    calculationVersion: `${ESTIMATE_CALCULATION_VERSION}+${LIVE_PILOT_ITINERARY_VERSION}`,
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
      experiences: [],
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
      livePilot: true,
      quoteVersion: LIVE_PILOT_ITINERARY_VERSION,
      transferFitAssumed,
      providerEvidence,
    },
    rateVersions: {
      livePilotQuoteVersion: LIVE_PILOT_ITINERARY_VERSION,
      lines: lineItems.map((l) => l.rateVersionRef),
    },
    lineItems,
    totals: {
      currency: displayCurrency,
      groupSubtotalMinor: groupTotal,
      perPersonMinor: perPerson,
      marginMinor: 0,
      taxMinor: 0,
      groupTotalMinor: groupTotal,
      perPersonTotalMinor: perPerson,
    },
    completeness: {
      isComplete: complete,
      hardBudgetEligible: complete,
      missing,
      limitations,
    },
    availability: {
      overall: complete ? 'available' : 'unknown',
      items: lineItems.map((l) => ({
        key: l.key,
        status: l.totalMinor == null ? 'unknown' : 'available',
        supplierConfirmationRequired: true,
        notes: l.notes,
      })),
    },
    quoteExpiresAt: expiresAt,
  };

  return {
    estimate,
    transferReferences,
    quoteVersion: LIVE_PILOT_ITINERARY_VERSION,
    transferFitAssumed,
    providerEvidence,
  };
}
