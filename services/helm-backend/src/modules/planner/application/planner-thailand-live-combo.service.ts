import { Inject, Injectable, Optional } from '@nestjs/common';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { AppException } from '../../../common/errors/app.exception';
import { convertCurrency, fromMinorUnits, minorUnitsForCurrency } from '../../pricing/domain/estimate-money';
import type { EstimateLineItem, EstimateResult, FxReferenceView } from '../../pricing/domain/estimate-types';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import { filterStayCandidates } from '../domain/hard-filters';
import { assertCalendarDate, normalizePlannerRequest } from '../domain/normalize';
import { rankStayCandidates } from '../domain/ranking';
import { addDays, segmentToPlannerRequest, validateThailandComboSegments } from '../domain/thailand-combo';
import { transferMatrixVersionFor } from '../domain/transfers/destination-transfer-matrix';
import { PLANNER_SCORING_VERSION, PLANNER_TEMPLATE_VERSION } from '../domain/types';
import type { PlannerGenerateRequest, PlannerGenerateResponse, PlannerScheduleStop, StayCandidate } from '../domain/types';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';
import { thailandComboQuoteEvidence, type ExactUnitStayEvidence } from '../domain/thailand-combo-quote-evidence';
import {
  exactUnitQuoteDigest, exactUnitQuoteKey, exactUnitQuotePayload, exactUnitQuoteValidUntil, MOCK_UNIT_SUPPLIER,
  quotesExactUnitStay, type ExactUnitBinding,
} from '../domain/quotes/exact-unit-quote';
import { HotelLiveQuotesService, hotelEvidenceKeys, type HotelLiveQuote } from './hotel-live-quotes.service';
import { PlannerGenerateService } from './planner-generate.service';
import { suggestThailandTrip } from './thailand-local-ai';
import {
  chooseThailandFlightCards, THAILAND_FAST_LEG_MAX_MINUTES, THAILAND_LIVE_CHECKOUT_MIN_MS,
  THAILAND_LIVE_QUOTE_TTL_MINUTES, SerpApiThailandFlightsService, thailandFlightEvidenceKey, thailandRouteLegs,
  type ThailandFlightQuote,
} from './serpapi-thailand-flights.service';
import type { ThailandComboGenerateResult } from './planner-thailand-combo.service';

const version = 'thailand-live-combo-v1';
const domesticLeg = { from: 'BKK', to: 'HKT' } as const;
type Transfer = Awaited<ReturnType<PlannerRepository['listAirportAreaTransferRates']>>[number];
type ExactUnitStay = ExactUnitStayEvidence & { unitName: string };
type StayEvidence = { basis: 'property'; evidenceKeys: string[]; propertyToken: string } | ExactUnitStay;
type ExactUnitMatch = { stay: StayCandidate; hotel: HotelLiveQuote; evidence: ExactUnitStay };
type PricedStay = {
  hotel: HotelLiveQuote;
  hotelEvidence: StayEvidence;
  transfers: [Transfer, Transfer];
  plan: PlannerGenerateResponse;
  activities: EstimateLineItem[];
  museumVisit: boolean;
  stay: StayCandidate;
};
type StaySearch = { hotels: HotelLiveQuote[]; plans: PricedStay[] };
type Converter = (amount: number, currency: string) => number | null;

function timeMinutes(timestamp: string) {
  const [h, m] = timestamp.slice(-5).split(':').map(Number);
  return h! * 60 + m!;
}

function inCityWindow(stop: PlannerScheduleStop, nights: number, first: number, last: number) {
  return (stop.dayNumber !== 1 || timeMinutes(stop.startLocal) >= first) &&
    (stop.dayNumber <= nights || timeMinutes(stop.endLocal) <= last);
}

function stayLines(stay: PricedStay, destination: string, fx: Converter, currency: string) {
  const unit = stay.hotelEvidence.basis === 'exact_unit' ? ' · ' + stay.hotelEvidence.unitName : '';
  const lines = [sourceLine({
    key: 'live-hotel-' + destination, kind: 'accommodation_night', label: stay.hotel.hotelName + unit,
    amount: stay.hotel.totalMinor!, sourceCurrency: stay.hotel.currency, fx, currency,
    ref: stay.hotel.placeId, taxIncluded: true,
  })];
  for (const transfer of stay.transfers) {
    lines.push(sourceLine({
      key: 'live-transfer-' + destination + '-' + transfer.direction,
      kind: 'transport',
      label: transfer.direction === 'airport_to_hotel'
        ? 'Airport → hotel (' + destination + ')' : 'Hotel → airport (' + destination + ')',
      amount: transfer.totalMinor, sourceCurrency: transfer.currency, fx, currency, ref: transfer.areaRateId,
    }));
  }
  return [...lines, ...stay.activities.map((line) => ({ ...line, key: destination + '-' + line.key }))];
}

function sourceLine(args: {
  key: string; kind: EstimateLineItem['kind']; label: string; amount: number;
  sourceCurrency: string; currency: string; ref: string | null; fx: Converter; taxIncluded?: boolean;
}): EstimateLineItem {
  const total = args.fx(args.amount, args.sourceCurrency);
  return {
    key: args.key, kind: args.kind, label: args.label, quantity: 1,
    unitAmountMinor: total, totalMinor: total, currency: args.currency,
    sourceCurrency: args.sourceCurrency,
    sourceAmount: fromMinorUnits(BigInt(args.amount), minorUnitsForCurrency(args.sourceCurrency)),
    amountKind: 'sampled_estimate', taxInclusion: args.taxIncluded ? 'inclusive' : 'unknown',
    rateVersionRef: args.ref,
  };
}

function sum(lines: EstimateLineItem[]): number | null {
  return lines.every((line) => line.totalMinor != null)
    ? lines.reduce((total, line) => total + line.totalMinor!, 0) : null;
}

@Injectable()
export class PlannerThailandLiveComboService {
  constructor(
    @Inject(PlannerGenerateService) private readonly generate: PlannerGenerateService,
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(PricingRepository) private readonly pricing: PricingRepository,
    @Inject(SerpApiThailandFlightsService) private readonly flights: SerpApiThailandFlightsService,
    @Inject(HotelLiveQuotesService) private readonly hotels: HotelLiveQuotesService,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Optional() @Inject(PlannerLiveQuoteEvidenceRepository)
    private readonly evidence?: PlannerLiveQuoteEvidenceRepository,
  ) {}

  private get exactUnitsEnabled(): boolean {
    return this.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED === 'true' && this.evidence != null;
  }

  private get localAiModel(): string | undefined {
    return this.env.NODE_ENV !== 'production' && !this.env.PLANNER_AI_KILL_SWITCH
      ? this.env.PLANNER_THAILAND_LOCAL_AI_MODEL : undefined;
  }

  async assemble(raw: PlannerGenerateRequest): Promise<ThailandComboGenerateResult> {
    const { segments, totalNights } = validateThailandComboSegments(raw.segments);
    const bangkok = segments[0]!;
    const phuket = segments[1]!;
    const checkIn = raw.checkIn;
    if (!checkIn || raw.dateMode !== 'exact') throw AppException.validation('Thailand live combo requires exact dates');
    assertCalendarDate(checkIn, 'checkIn');
    const moveDate = addDays(checkIn, bangkok.nights);
    const checkOut = addDays(checkIn, totalNights);
    if (raw.checkOut && raw.checkOut !== checkOut) {
      throw AppException.validation('The dates must match the Bangkok and Phuket night counts');
    }
    const origin = raw.departureAirportCode?.trim().toUpperCase();
    if (!origin || !/^[A-Z]{3}$/.test(origin) || origin === 'BKK' || origin === 'HKT') {
      throw AppException.validation('Thailand live combo requires a valid international departure airport');
    }
    if (!this.hotels.isSupportedParty({ adults: raw.adults, children: raw.childrenAges?.length ?? 0 })) {
      throw AppException.validation('The live Thailand pilot supports two adults and one room');
    }
    const normalized = normalizePlannerRequest({
      ...raw, destination: 'bangkok', segments: undefined, nights: totalNights,
      checkIn, checkOut, budgetInclusions: ['flights', 'stays', 'transfers', 'activities'],
      displayCurrency: raw.budgetCurrency ?? raw.displayCurrency,
    }, { liveItineraryPilot: true });
    const currency = normalized.displayCurrency;
    const deadline = Date.now() + this.env.PLANNER_LIVE_SEARCH_DEADLINE_MS;
    const legs = thailandRouteLegs(origin, checkIn, moveDate, checkOut);
    const route = await Promise.all(legs.map((leg) => this.flights.search(leg, deadline)));
    const model = this.localAiModel;
    const cards = chooseThailandFlightCards(route);
    const displays = cards.bestVerified.map((quote, i) => quote ?? cards.observations[i]);
    const fxRows = await Promise.all(['USD', 'THB'].filter((source) => source !== currency).map(async (source) => [
      source, await this.pricing.getFxReference({
        baseCurrency: source, quoteCurrency: currency, onDate: normalized.asOfDate,
      }),
    ] as const));
    const fxRates = new Map<string, FxReferenceView | null>(fxRows);
    const fx: Converter = (amount, source) => {
      if (source === currency) return amount;
      const rate = fxRates.get(source);
      return rate ? Number(convertCurrency(BigInt(amount), minorUnitsForCurrency(source),
        minorUnitsForCurrency(currency), rate.rate, 'half_up')) : null;
    };
    const last = (index: number) => displays[index]?.flights.at(-1)?.arrivalLocal;
    const first = (index: number) => displays[index]?.flights[0]?.departureLocal;
    const bkkRequest = segmentToPlannerRequest(raw, bangkok, checkIn);
    const hktRequest = segmentToPlannerRequest(raw, phuket, moveDate);
    const convertible = (source: string) => fx(1, source) != null;
    const [bkk, hkt] = await Promise.all([
      this.searchCity(bkkRequest, bangkok.stayAreaSlug, 'BKK', last(0), first(1), deadline, convertible),
      this.searchCity(hktRequest, phuket.stayAreaSlug, 'HKT', last(1), first(2), deadline, convertible),
    ]);

    const flightLines = (flights: ThailandFlightQuote[]) => flights.map((flight, index) => sourceLine({
      key: 'live-flight-' + index,
      kind: 'transport', label: legs[index]!.from + ' → ' + legs[index]!.to + ' · ' + flight.seller,
      amount: flight.totalMinor, sourceCurrency: 'USD', currency, fx, ref: null,
    }));
    const budget = normalized.budgetAmountMinor;
    const combine = (bkkPlans: PricedStay[], hktPlans: PricedStay[], flights: ThailandFlightQuote[]) =>
      bkkPlans.flatMap((b) => hktPlans.flatMap((h) => {
      if (!b.activities.some(isPaidActivity) && !h.activities.some(isPaidActivity)) return [];
      const lines = [...flightLines(flights), ...stayLines(b, 'bangkok', fx, currency),
        ...stayLines(h, 'phuket', fx, currency)];
      const total = sum(lines);
      return total == null ? [] : [{ b, h, lines, total, flights }];
    })).sort((a, b) => a.total - b.total);
    const fits = ({ total }: { total: number }) => budget == null || total <= budget;
    const pairs = cards.base ? combine(bkk.plans, hkt.plans, cards.base) : [];
    const cities = [
      { destination: 'bangkok' as const, nights: bangkok.nights, hotels: bkk.hotels },
      { destination: 'phuket' as const, nights: phuket.nights, hotels: hkt.hotels },
    ];
    const priced = pairs.filter(fits);
    const candidates = priced.slice(0, 12);
    const suggestion = model && raw.thailandComboChoice !== 'flight_upgrade' && raw.thailandComboChoice !== 'hotel_upgrade'
      ? await suggestThailandTrip(model, currency, candidates.map(({ total, b, h }) => ({
        totalMinor: total, stays: [b.hotel.hotelName, h.hotel.hotelName],
        activities: [...b.activities, ...h.activities].filter(isPaidActivity).map((line) => line.label),
      })), normalized.interestTags, deadline) : { index: null, calls: 0 };
    const proposed = suggestion.index == null ? undefined : candidates[suggestion.index];
    const modelSelected = proposed != null && proposed.total === priced[0]?.total;
    const base = modelSelected ? proposed : priced[0];
    const nextHotel = base && priced.find(({ b, h, total }) => total >= base.total &&
      (b.hotel.placeId !== base.b.hotel.placeId || h.hotel.placeId !== base.h.hotel.placeId));
    const faster = cards.upgrade;
    let nextFlight: typeof base | undefined;
    if (base && faster && Date.now() < deadline) {
      const [bkkPlans, hktPlans] = await Promise.all([
        this.replanStay(bkkRequest, base.b, faster[0]!, faster[1]!),
        this.replanStay(hktRequest, base.h, faster[1]!, faster[2]!),
      ]);
      nextFlight = combine(bkkPlans, hktPlans, faster).find(fits);
    }
    const choice = raw.thailandComboChoice ?? 'base';
    const activityNames = (pair: { b: PricedStay; h: PricedStay }) =>
      [...pair.b.activities, ...pair.h.activities].filter(isPaidActivity).map((line) => line.label);
    const checkedActivityIds = (pair: { b: PricedStay; h: PricedStay }) =>
      [pair.b, pair.h].flatMap((stay) =>
        stay.plan.schedule?.flatMap((stop) => stop.experienceId ? [stop.experienceId] : []) ?? []);
    const baseActivityIds = base ? checkedActivityIds(base) : [];
    const withActivity = base && ['base', 'activity_add'].includes(choice) && priced.find((pair) =>
      pair.b.hotel.placeId === base.b.hotel.placeId && pair.h.hotel.placeId === base.h.hotel.placeId &&
      pair.b.stay.unitId === base.b.stay.unitId && pair.h.stay.unitId === base.h.stay.unitId &&
      checkedActivityIds(pair).length > baseActivityIds.length &&
      baseActivityIds.every((id) => checkedActivityIds(pair).includes(id)));
    const chosen = choice === 'flight_upgrade' ? nextFlight : choice === 'hotel_upgrade' ? nextHotel :
      choice === 'activity_add' ? withActivity || undefined : base;
    if (raw.thailandComboChoice && !chosen) {
      throw AppException.conflict('This option is no longer available within budget. Refresh the trip for current options.');
    }

    const live = {
      status: chosen ? 'verified' : 'incomplete',
      legs: legs.map((leg, index) => ({
        from: leg.from, to: leg.to, verified: chosen?.flights[index] ?? cards.bestVerified[index] ?? null,
        observed: cards.observations[index] ?? null, providerAvailable: route[index]!.providerAvailable,
      })),
      cities,
      checkedHotelCount: bkk.hotels.length + hkt.hotels.length,
      flightUpgrade: base && nextFlight
        ? { flights: nextFlight.flights, differenceMinor: nextFlight.total - base.total, currency } : null,
      hotelUpgrade: base && nextHotel ? {
        bangkok: nextHotel.b.hotel, phuket: nextHotel.h.hotel, totalMinor: nextHotel.total,
        differenceMinor: nextHotel.total - base.total, currency,
      } : null,
    } satisfies NonNullable<ThailandComboGenerateResult['combo']['live']>;
    const combo: ThailandComboGenerateResult['combo'] = {
      order: ['bangkok', 'phuket'], domesticLeg,
      domesticQuoteId: cards.base ? version + '-domestic' : '',
      openJaw: {
        wired: Boolean(cards.base),
        outboundQuoteId: cards.base ? version + '-outbound' : null,
        returnQuoteId: cards.base ? version + '-return' : null,
      },
      segmentOutcomes: cities.map(({ destination, nights, hotels }) => ({
        destination, nights, outcome: hotels.length ? 'live_hotel_observed' : 'missing_live_hotel',
      })),
      live,
    };
    const result: ThailandComboGenerateResult = {
      outcome: 'no_match', destinationScope: 'bangkok', datesEvaluated: [checkIn, moveDate],
      selectedCheckIn: checkIn, selectedCheckOut: checkOut, nights: totalNights,
      estimate: null, hardBudgetFit: budget == null ? null : false, liveBudgetVerified: false,
      syntheticPricing: false, supplierConfirmationRequired: true,
      limitations: [{ code: 'live_supplier_observation', message: 'Live prices require supplier confirmation before ticketing.' }],
      blockingConstraints: [],
      versions: {
        templateVersion: PLANNER_TEMPLATE_VERSION, scoringVersion: PLANNER_SCORING_VERSION,
        transferMatrixVersion: transferMatrixVersionFor('bangkok') + '+' + transferMatrixVersionFor('phuket'),
      },
      aiProviderCalls: suggestion.calls, combo,
    };
    if (!chosen) {
      if (!cards.base) {
        const exhausted = route.some((leg, index) => leg.quotaExhausted && !cards.bestVerified[index]);
        result.blockingConstraints.push({
          code: exhausted ? 'thailand_live_flight_quota_exhausted' : 'thailand_live_flights_unverified',
          message: exhausted
            ? 'The monthly flight search allowance was reached before all three seller fares could be checked.'
            : 'All three flights need a live seller price and an included checked bag for each adult.',
          field: 'flights',
        });
      }
      if (!bkk.hotels.length || !hkt.hotels.length) result.blockingConstraints.push({
        code: 'thailand_live_stays_incomplete',
        message: 'Both cities need an eligible mapped hotel, a live stay price, and verified airport transfer rates.',
        field: 'stays',
      });
      if (cards.base && bkk.hotels.length && hkt.hotels.length) result.blockingConstraints.push({
        code: pairs.length ? 'thailand_live_budget_exceeded' : 'thailand_live_costs_incomplete',
        message: pairs.length ? 'No verified trip checked fits the budget.' :
          'A priced activity that fits the dates and approved currency conversion are required.',
      });
      return result;
    }
    if (!nextFlight && chosen.flights.some((flight) => flight.durationMinutes > THAILAND_FAST_LEG_MAX_MINUTES)) {
      result.limitations.push({
        code: 'thailand_flight_upgrade_unavailable',
        message: faster
          ? 'The checked 18-hour flight upgrade did not fit the trip budget and schedule.'
          : 'The supplier checks did not find a baggage-inclusive option within 18 hours on every leg.',
        field: 'flights',
      });
    }
    const sourceEstimate = chosen.b.plan.estimate as unknown as EstimateResult;
    const liveWindowMs = THAILAND_LIVE_QUOTE_TTL_MINUTES * 60_000;
    const quoteExpiryMs = Math.min(
      ...chosen.flights.map((flight) => Date.parse(flight.observedAt) + liveWindowMs),
      ...[chosen.b, chosen.h].flatMap(({ hotel, hotelEvidence }) => hotelEvidence.basis === 'exact_unit'
        ? [Date.parse(hotelEvidence.expiresAt)]
        : hotel.observedAt ? [Date.parse(hotel.observedAt) + liveWindowMs] : []));
    if (quoteExpiryMs <= Date.now() + THAILAND_LIVE_CHECKOUT_MIN_MS) {
      result.combo.live!.status = 'incomplete';
      result.blockingConstraints.push({
        code: 'thailand_live_quote_expired',
        message: 'Supplier prices need a refresh before there is enough time to prepare checkout.',
      });
      return result;
    }
    const expiresAfter = (at: string) => new Date(Date.parse(at) + THAILAND_LIVE_QUOTE_TTL_MINUTES * 60_000).toISOString();
    const pricedStays = [['bangkok', chosen.b], ['phuket', chosen.h]] as const;
    const quoteEvidence = thailandComboQuoteEvidence.safeParse({
      version: 1,
      expiresAt: new Date(quoteExpiryMs).toISOString(),
      payable: { currency, totalMinor: chosen.total },
      flights: chosen.flights.map((quote, index) => ({
        evidenceKey: thailandFlightEvidenceKey(legs[index]!), seller: quote.seller, currency: quote.currency,
        totalMinor: quote.totalMinor, baggageEvidence: quote.baggageEvidence, durationMinutes: quote.durationMinutes,
        flights: quote.flights.map(({ from, to, departureLocal, arrivalLocal, flightNumber }) =>
          ({ from, to, departureLocal, arrivalLocal, flightNumber })),
        observedAt: quote.observedAt, expiresAt: expiresAfter(quote.observedAt),
      })),
      hotels: pricedStays.map(([, { hotel, hotelEvidence }]) => {
        if (hotelEvidence.basis === 'exact_unit') {
          const { unitName: _unitName, ...unit } = hotelEvidence;
          return unit;
        }
        const { basis: _basis, ...property } = hotelEvidence;
        return {
          ...property, placeId: hotel.placeId, checkIn: hotel.checkIn, checkOut: hotel.checkOut,
          adults: raw.adults, children: 0, currency: hotel.currency, totalMinor: hotel.totalMinor,
          observedAt: hotel.observedAt, expiresAt: hotel.observedAt && expiresAfter(hotel.observedAt),
        };
      }),
      transfers: pricedStays.flatMap(([, { transfers }]) => transfers.map((transfer) => ({
        areaRateId: transfer.areaRateId, direction: transfer.direction,
        currency: transfer.currency, totalMinor: transfer.totalMinor,
      }))),
      activities: pricedStays.flatMap(([destination, stay]) => stay.activities.map((line) => ({
        lineKey: destination + '-' + line.key, rateVersionId: line.rateVersionRef,
        serviceDate: stay.plan.selected?.experiences.find(({ experienceId }) =>
          line.key.startsWith('experience.' + experienceId + '.'))?.serviceDate,
        amount: line.sourceAmount, currency: line.sourceCurrency,
      }))),
    });
    const estimate: EstimateResult = {
      ...sourceEstimate,
      calculationVersion: version,
      fxReferenceId: [...fxRates.values()].find((rate) => rate != null)?.id ?? null,
      normalizedInputs: {
        ...sourceEstimate.normalizedInputs,
        stay: { ...sourceEstimate.normalizedInputs.stay, checkIn, checkOut },
        nights: Array.from({ length: totalNights }, (_, i) => addDays(checkIn, i)),
        experiences: [
          ...(sourceEstimate.normalizedInputs.experiences ?? []),
          ...((chosen.h.plan.estimate as unknown as EstimateResult).normalizedInputs.experiences ?? []),
        ],
      },
      selectedInventory: { ...sourceEstimate.selectedInventory,
        stayPlaceIds: [chosen.b.hotel.placeId, chosen.h.hotel.placeId], synthetic: false,
        ...(quoteEvidence.success ? { comboQuoteEvidence: quoteEvidence.data } : {}) },
      rateVersions: { lines: chosen.lines.map((line) => line.rateVersionRef) },
      lineItems: chosen.lines,
      totals: { currency, groupSubtotalMinor: chosen.total, groupTotalMinor: chosen.total,
        perPersonMinor: Math.floor(chosen.total / 2), perPersonTotalMinor: Math.floor(chosen.total / 2),
        marginMinor: 0, taxMinor: 0 },
      completeness: { isComplete: true, hardBudgetEligible: true, missing: [], limitations: result.limitations },
      availability: {
        overall: 'unknown',
        items: chosen.lines.map(({ key }) => ({ key, status: 'unknown', supplierConfirmationRequired: true })),
      },
      quoteExpiresAt: new Date(quoteExpiryMs).toISOString(),
    };
    const chosenDomestic = chosen.flights[1]!;
    const moveStop: PlannerScheduleStop = {
      dayNumber: bangkok.nights + 1, role: 'transfer',
      startLocal: chosenDomestic.flights[0]!.departureLocal.slice(-5),
      endLocal: chosenDomestic.flights.at(-1)!.arrivalLocal.slice(-5),
      durationMinutes: chosenDomestic.durationMinutes,
      label: 'Flight Bangkok → Phuket · ' + chosenDomestic.flights.map((f) => f.flightNumber).join(', '),
    };
    const chosenReturn = chosen.flights[2];
    const returnStop: PlannerScheduleStop | null = chosenReturn
      ? {
          dayNumber: totalNights + 1,
          role: 'transfer',
          startLocal: chosenReturn.flights[0]!.departureLocal.slice(-5),
          endLocal: chosenReturn.flights.at(-1)!.arrivalLocal.slice(-5),
          durationMinutes: chosenReturn.durationMinutes,
          label: 'Flight HKT → CAI · ' + chosenReturn.flights.map((f) => f.flightNumber).join(', '),
        }
      : null;
    const schedule = [
      ...chosen.b.plan.schedule ?? [], moveStop,
      ...(chosen.h.plan.schedule ?? []).map((stop) => ({ ...stop, dayNumber: stop.dayNumber + bangkok.nights })),
      ...(returnStop ? [returnStop] : []),
    ].sort((a, b) => a.dayNumber - b.dayNumber || a.startLocal.localeCompare(b.startLocal));
    const bkkSelection = chosen.b.plan.selected!;
    const describeHotels = (pair: { b: PricedStay; h: PricedStay }) =>
      ([['Bangkok', pair.b], ['Phuket', pair.h]] as const).map(([destination, value]) => ({
        destination, name: value.hotel.hotelName, area: value.stay.areaSlug,
        room: value.hotelEvidence.basis === 'exact_unit'
          ? value.hotelEvidence.unitName : 'Room for ' + raw.adults + ' adults',
      }));
    const comparison = chosen.b.museumVisit ? pairs.find(({ b, h, total }) =>
      !b.museumVisit && total > chosen.total &&
      b.hotel.placeId === chosen.b.hotel.placeId && h.hotel.placeId === chosen.h.hotel.placeId) : undefined;
    const museumExplanation = comparison
      ? 'Bangkok National Museum saves ' + currency + ' ' +
        fromMinorUnits(BigInt(comparison.total - chosen.total), minorUnitsForCurrency(currency)) +
        ' with the same flights and stays.'
      : 'This option includes Bangkok National Museum.';
    return {
      ...result, outcome: 'validated_complete', schedule,
      selected: { ...bkkSelection, experiences: [...bkkSelection.experiences, ...chosen.h.plan.selected!.experiences] },
      estimate: { ...estimate, hotels: describeHotels(chosen) },
      hardBudgetFit: budget == null ? null : true,
      liveBudgetVerified: budget == null ? null : true,
      selectionReason: choice === 'base' ? [
        modelSelected ? 'The local AI selected this verified option within budget.' : 'Lowest total within budget among the verified trips checked.',
        ...(chosen.b.museumVisit ? [museumExplanation] : []),
      ].join(' ') : undefined,
      alternateOptions: ([
        ['base', base], ['flight_upgrade', nextFlight], ['hotel_upgrade', nextHotel],
        ['activity_add', withActivity || undefined],
      ] as const).flatMap(([key, variant]) => variant && key !== choice ? [{
        selectionKey: 'thailand:' + key, selectedCheckIn: checkIn, selectedCheckOut: checkOut,
        totalMinor: variant.total, currency,
        ...((key === 'hotel_upgrade' || (key === 'base' && choice !== 'activity_add'))
          ? { hotels: describeHotels(variant) } : {}),
        ...(key === 'activity_add' || (key === 'base' && choice === 'activity_add')
          ? { activityNames: (key === 'activity_add' ? activityNames(variant) : activityNames(chosen))
              .filter((name) => !activityNames(key === 'activity_add' ? base! : variant).includes(name)) } : {}),
      }] : []),
    };
  }

  private async searchCity(
    raw: PlannerGenerateRequest, area: string | undefined, airport: string,
    arrive: string | undefined, depart: string | undefined, deadline: number,
    convertible: (currency: string) => boolean,
  ): Promise<StaySearch> {
    const out: StaySearch = { hotels: [], plans: [] };
    const destination = await this.planner.resolveDestinationIdBySlug(raw.destination);
    if (!destination) return out;
    const normalized = normalizePlannerRequest(raw);
    const candidates = filterStayCandidates(await this.planner.listEligibleStayCandidates(destination), normalized);
    const museum = this.localAiModel && raw.destination === 'bangkok'
      ? (await this.planner.listEligibleExperienceCandidates(destination)).find(
        (item) => item.experienceSlug === 'bangkok-national-museum',
      ) : undefined;
    const mapped = await this.hotels.loadMappings(destination);
    const bindings = this.exactUnitsEnabled
      ? await this.planner.listExactUnitBindings([...new Set(candidates.accepted.map(({ unitId }) => unitId))])
      : [];
    const boundPlaces = new Set(bindings.map(({ placeId }) => placeId));
    const ranked = rankStayCandidates(candidates.accepted, normalized.interestTags)
      .filter((stay) => stay.areaId && (Object.hasOwn(mapped, stay.placeId) || boundPlaces.has(stay.placeId)) &&
        (!area || stay.areaSlug === area));
    const shortlistedPlaces = new Set<string>();
    const transferCache = new Map<string, Promise<Transfer[]>>();
    const hotelEvidenceAge = Math.max(0, THAILAND_LIVE_QUOTE_TTL_MINUTES -
      (THAILAND_LIVE_CHECKOUT_MIN_MS + Math.max(0, deadline - Date.now())) / 60_000);
    const shortlist: Array<{
      stay: StayCandidate;
      transfers: [Transfer, Transfer];
      plans: Awaited<ReturnType<PlannerThailandLiveComboService['planStay']>>;
      exact: ExactUnitMatch | null;
    }> = [];
    const hasFlightTimes = arrive != null && depart != null;
    let shortlistedPaidActivity = false;
    for (const ranking of ranked) {
      if (Date.now() >= deadline) break;
      if (shortlistedPlaces.has(ranking.placeId)) continue;
      const exact = boundPlaces.has(ranking.placeId) ? await this.exactUnitQuote(
        ranked.filter(({ placeId }) => placeId === ranking.placeId), bindings, raw,
        deadline + THAILAND_LIVE_CHECKOUT_MIN_MS, convertible) : null;
      if (!exact && !Object.hasOwn(mapped, ranking.placeId)) continue;
      const stay = exact?.stay ?? ranking;
      const areaId = stay.areaId!;
      const rateQuery = transferCache.get(areaId) ??
        this.planner.listAirportAreaTransferRates(areaId, airport, raw.adults);
      transferCache.set(areaId, rateQuery);
      const rates = await rateQuery;
      const inbound = rates.find((rate) => rate.direction === 'airport_to_hotel' && rate.driveMinutes != null);
      const outbound = rates.find((rate) => rate.direction === 'hotel_to_airport' && rate.driveMinutes != null);
      if (!inbound || !outbound) continue;
      const plans = hasFlightTimes ? await this.planStay(raw, stay, inbound, outbound, arrive, depart, museum?.experienceId) : [];
      if (hasFlightTimes && plans.length === 0) continue;

      const hasPaidActivity = plans.some(({ activities }) => activities.some(isPaidActivity));
      if (shortlist.length === this.hotels.maxHotels) {
        if (!hasPaidActivity) continue;
        const displaced = shortlist.pop()!;
        shortlistedPlaces.delete(displaced.stay.placeId);
      }
      shortlist.push({ stay, transfers: [inbound, outbound], plans, exact });
      shortlistedPlaces.add(stay.placeId);
      shortlistedPaidActivity ||= hasPaidActivity;
      if (shortlist.length >= this.hotels.maxHotels && (!hasFlightTimes || shortlistedPaidActivity)) break;
    }
    for (const { stay, transfers, plans, exact } of shortlist) {
      if (Date.now() >= deadline) break;
      if (exact) {
        out.hotels.push(exact.hotel);
        for (const { plan, activities, museumVisit } of plans) {
          out.plans.push({ hotel: exact.hotel, hotelEvidence: exact.evidence, transfers, plan, activities, museumVisit, stay });
        }
        continue;
      }
      const hotelResult = await this.hotels.search({
        mode: 'fixed', checkIn: raw.checkIn!, checkOut: raw.checkOut!,
      }, stay.placeId, { adults: raw.adults, children: 0 }, {
        destinationSlug: raw.destination, deadlineAt: deadline, maxEvidenceAgeMinutes: hotelEvidenceAge,
      });
      const hotel = hotelResult.cheapestChecked;
      if (!hotel || hotel.totalMinor == null) continue;
      out.hotels.push(hotel);
      const mapping = mapped[stay.placeId]!;
      const hotelEvidence: StayEvidence = {
        basis: 'property',
        evidenceKeys: hotelEvidenceKeys(stay.placeId, mapping, { checkIn: raw.checkIn!, checkOut: raw.checkOut! },
          { adults: raw.adults, children: 0 }),
        propertyToken: mapping.token,
      };
      for (const { plan, activities, museumVisit } of plans) {
        out.plans.push({ hotel, hotelEvidence, transfers, plan, activities, museumVisit, stay });
      }
    }
    return out;
  }

  /**
   * The first unit at this place, in ranking order, with a stored supplier quote for its verified supplier
   * inventory, these dates, and this party that includes every mandatory fee, is in a currency the trip can
   * convert, and stays payable until `payableUntil`. Never calls a supplier.
   */
  private async exactUnitQuote(
    stays: StayCandidate[], bindings: ExactUnitBinding[], raw: PlannerGenerateRequest, payableUntil: number,
    convertible: (currency: string) => boolean,
  ): Promise<ExactUnitMatch | null> {
    const checkIn = raw.checkIn!;
    const checkOut = raw.checkOut!;
    for (const stay of stays) {
      for (const binding of bindings.filter(({ unitId, offerId }) => unitId === stay.unitId && offerId === stay.offerId)) {
        if (binding.supplier === MOCK_UNIT_SUPPLIER && this.env.PAYMENT_PROVIDER !== 'mock') continue;
        const parts = { ...binding, checkIn, checkOut, adults: raw.adults, childAges: [] };
        const evidenceKey = exactUnitQuoteKey(parts);
        const parsed = exactUnitQuotePayload.safeParse(await this.evidence!.getFreshEvidence(evidenceKey));
        if (!parsed.success) continue;
        const quote = parsed.data;
        const validUntil = exactUnitQuoteValidUntil(quote, THAILAND_LIVE_QUOTE_TTL_MINUTES);
        if (!quotesExactUnitStay(quote, parts) || quote.mandatoryFeeCompleteness !== 'complete' ||
            !convertible(quote.currency) || Date.parse(quote.observedAt) > Date.now() ||
            validUntil <= payableUntil) continue;
        return {
          stay,
          hotel: {
            placeId: stay.placeId, hotelName: stay.placeNameEn, checkIn, checkOut, totalMinor: quote.totalMinor,
            observedAt: quote.observedAt, currency: quote.currency, status: 'priced', supplierConfirmationRequired: true,
          },
          evidence: {
            basis: 'exact_unit', evidenceKey, placeId: stay.placeId, unitId: stay.unitId, offerId: binding.offerId,
            mappingIds: binding.mappingIds, quote, quoteSha256: exactUnitQuoteDigest(quote),
            expiresAt: new Date(validUntil).toISOString(), unitName: binding.unitName,
          },
        };
      }
    }
    return null;
  }

  private async replanStay(raw: PlannerGenerateRequest, current: PricedStay,
    inbound: ThailandFlightQuote, outbound: ThailandFlightQuote,
  ): Promise<PricedStay[]> {
    const plans = await this.planStay(raw, current.stay, ...current.transfers,
      inbound.flights.at(-1)!.arrivalLocal, outbound.flights[0]!.departureLocal);
    return plans.map((plan) => ({ ...current, ...plan }));
  }

  private async planStay(
    raw: PlannerGenerateRequest, stay: StayCandidate, inbound: Transfer, outbound: Transfer,
    arrive: string, depart: string, museumId?: string,
  ) {
    const results = [];
    const start = timeMinutes(arrive) + inbound.driveMinutes! + 60;
    const end = timeMinutes(depart) - outbound.driveMinutes! - 120;
    if (end < 0) return [];
    const variants: Array<{ paidActivities: 0 | 1; experienceId?: string }> =
      [{ paidActivities: 0 }, { paidActivities: 1 }];
    if (museumId) variants.push({ paidActivities: 1, experienceId: museumId });
    for (const { paidActivities, experienceId } of variants) {
      const plan = await this.generate.generate({
        ...raw, budgetAmountMinor: undefined, budgetKind: 'target', budgetInclusions: ['stays', 'activities'],
        displayCurrency: raw.budgetCurrency ?? raw.displayCurrency,
      }, {}, { comboSegment: { unitId: stay.unitId, paidActivities, experienceId } });
      const estimate = plan.estimate as unknown as EstimateResult | null;
      if (!plan.selected || !estimate || plan.outcome === 'no_match') continue;
      const activities = estimate.lineItems.filter((line) =>
        line.kind === 'experience' || (line.kind === 'transport' && line.key.startsWith('experience.')));
      if (paidActivities === 1 && !activities.some(isPaidActivity)) continue;
      if (activities.some((line) => line.totalMinor == null)) continue;
      const visible = (plan.schedule ?? []).flatMap((stop) => {
        if (stop.role === 'accommodation' && stop.dayNumber === 1) {
          const ready = Math.max(start, timeMinutes(stop.startLocal));
          if (ready >= 1439) return [];
          const duration = Math.min(stop.durationMinutes, 1439 - ready);
          return [{ ...stop, startLocal: localTime(ready), endLocal: localTime(ready + duration), durationMinutes: duration }];
        }
        if (stop.role === 'accommodation' && stop.dayNumber === raw.nights! + 1 && end < timeMinutes(stop.endLocal)) {
          return [];
        }
        return inCityWindow(stop, raw.nights!, start, end) ? [stop] : [];
      });
      if (visible.filter((stop) => stop.experienceId).length !==
          (plan.schedule ?? []).filter((stop) => stop.experienceId).length) continue;
      const museumVisit = museumId != null && plan.selected.experiences.some(({ experienceId }) => experienceId === museumId);
      results.push({ plan: { ...plan, schedule: visible }, activities, museumVisit });
    }
    return results;
  }
}

function localTime(minutes: number) {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

function isPaidActivity(line: EstimateLineItem) {
  return line.kind === 'experience' && (line.totalMinor ?? 0) > 0;
}
