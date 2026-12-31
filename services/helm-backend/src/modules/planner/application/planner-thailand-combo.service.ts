import { Inject, Injectable, Optional } from '@nestjs/common';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { HotelLiveQuote } from './hotel-live-quotes.service';
import type { ThailandFlightQuote } from './serpapi-thailand-flights.service';
import { PlannerThailandLiveComboService } from './planner-thailand-live-combo.service';
import { AppException } from '../../../common/errors/app.exception';
import type {
  PlannerGenerateRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
  PlannerScheduleStop,
  StayCandidate,
} from '../domain/types';
import {
  addDays,
  domesticMoveLimitation,
  THAILAND_COMBO_MOCK_MOVE_LABEL,
  THAILAND_COMBO_MOCK_RETURN_LABEL,
  segmentToPlannerRequest,
  validateThailandComboSegments,
} from '../domain/thailand-combo';
import { THAILAND_COMBO_DOMESTIC_LEG } from '../domain/destination-airports';
import {
  ALL_IN_DOMESTIC_BKK_HKT,
  lookupOpenJawFlightQuotes,
} from '../domain/quotes/mock-all-in-quotes.v1';
import { transferMatrixVersionFor } from '../domain/transfers/destination-transfer-matrix';
import { PLANNER_SCORING_VERSION, PLANNER_TEMPLATE_VERSION } from '../domain/types';
import { AllInBudgetService } from './all-in-budget.service';
import { PlannerGenerateService } from './planner-generate.service';

export type ThailandComboGenerateResult = PlannerGenerateResponse & {
  combo: {
    order: ['bangkok', 'phuket'];
    domesticLeg: typeof THAILAND_COMBO_DOMESTIC_LEG;
    domesticQuoteId: string;
    openJaw: {
      wired: boolean;
      outboundQuoteId: string | null;
      returnQuoteId: string | null;
    };
    segmentOutcomes: Array<{ destination: 'bangkok' | 'phuket'; outcome: string; nights: number }>;
    live?: {
      status: 'verified' | 'incomplete';
      legs: Array<{ from: string; to: string; verified: ThailandFlightQuote | null;
        observed: ThailandFlightQuote | null; providerAvailable: boolean }>;
      cities: Array<{ destination: 'bangkok' | 'phuket'; nights: number; hotels: HotelLiveQuote[] }>;
      checkedHotelCount: number;
      flightUpgrade: { flights: ThailandFlightQuote[]; differenceMinor: number; currency: string } | null;
      hotelUpgrade: { bangkok: HotelLiveQuote; phuket: HotelLiveQuote; totalMinor: number;
        differenceMinor: number; currency: string } | null;
    };
  };
};

/**
 * Assembles a Bangkok-then-Phuket overnight trip by running the single-base
 * packer once per segment and inserting a domestic move stop between them.
 */
@Injectable()
export class PlannerThailandComboService {
  constructor(
    @Inject(PlannerGenerateService) private readonly plannerGenerate: PlannerGenerateService,
    @Inject(AllInBudgetService) private readonly allInBudget: AllInBudgetService,
    @Optional() @Inject(PlannerThailandLiveComboService) private readonly live?: PlannerThailandLiveComboService,
    @Optional() @Inject(APP_ENV) private readonly env?: AppEnv,
  ) {}

  async assemble(raw: PlannerGenerateRequest): Promise<ThailandComboGenerateResult> {
    if (this.env?.PLANNER_THAILAND_LIVE_COMBO_ENABLED === 'true') {
      if (!this.live || this.env.HOTEL_LIVE_QUOTES_ENABLED !== 'true') {
        throw AppException.conflict('Live Thailand hotel quoting is not configured');
      }
      return this.live.assemble(raw);
    }
    const combo = validateThailandComboSegments(raw.segments);
    if (!raw.checkIn) {
      throw AppException.validation('thailand combo requires exact checkIn for the Bangkok segment start');
    }

    const bangkokCheckIn = raw.checkIn;
    const phuketCheckIn = addDays(bangkokCheckIn, combo.segments[0]!.nights);
    const bangkokReq = segmentToPlannerRequest(raw, combo.segments[0]!, bangkokCheckIn);
    const phuketReq = segmentToPlannerRequest(raw, combo.segments[1]!, phuketCheckIn);

    const bangkok = await this.plannerGenerate.generate(bangkokReq);
    const phuket = await this.plannerGenerate.generate(phuketReq);

    const limitations: PlannerLimitation[] = [
      ...combo.limitations,
      domesticMoveLimitation(),
      ...bangkok.limitations,
      ...phuket.limitations,
    ];

    const origin = raw.departureAirportCode?.trim().toUpperCase() ?? null;
    const openJawQuotes = origin
      ? lookupOpenJawFlightQuotes({
          originCode: origin,
          arriveAirport: 'BKK',
          returnAirport: 'HKT',
        })
      : null;

    const openJawMeta = {
      wired: Boolean(openJawQuotes),
      outboundQuoteId: openJawQuotes?.outbound.quoteId ?? null,
      returnQuoteId: openJawQuotes?.inbound.quoteId ?? null,
    };

    if (bangkok.outcome === 'no_match' || phuket.outcome === 'no_match') {
      return {
        outcome: 'no_match',
        destinationScope: 'bangkok',
        datesEvaluated: [...(bangkok.datesEvaluated ?? []), ...(phuket.datesEvaluated ?? [])],
        estimate: null,
        hardBudgetFit: false,
        supplierConfirmationRequired: false,
        limitations,
        blockingConstraints: [
          ...bangkok.blockingConstraints,
          ...phuket.blockingConstraints,
          {
            code: 'thailand_combo_segment_no_match',
            message: `Combo blocked: bangkok=${bangkok.outcome} phuket=${phuket.outcome}`,
          },
        ],
        versions: {
          templateVersion: PLANNER_TEMPLATE_VERSION,
          transferMatrixVersion: transferMatrixVersionFor('bangkok'),
          scoringVersion: PLANNER_SCORING_VERSION,
        },
        aiProviderCalls: (bangkok.aiProviderCalls ?? 0) + (phuket.aiProviderCalls ?? 0),
        combo: {
          order: ['bangkok', 'phuket'],
          domesticLeg: THAILAND_COMBO_DOMESTIC_LEG,
          domesticQuoteId: ALL_IN_DOMESTIC_BKK_HKT.quoteId,
          openJaw: openJawMeta,
          segmentOutcomes: [
            { destination: 'bangkok', outcome: bangkok.outcome, nights: combo.segments[0]!.nights },
            { destination: 'phuket', outcome: phuket.outcome, nights: combo.segments[1]!.nights },
          ],
        },
      };
    }

    const bangkokDays = combo.segments[0]!.nights;
    const moveStop: PlannerScheduleStop = {
      dayNumber: bangkokDays + 1,
      role: 'transfer',
      startLocal: '10:00',
      endLocal: '13:00',
      areaSlug: 'sukhumvit',
      durationMinutes: 180,
      label: THAILAND_COMBO_MOCK_MOVE_LABEL,
    };

    const phuketSchedule = (phuket.schedule ?? []).map((stop) => ({
      ...stop,
      dayNumber: stop.dayNumber + bangkokDays,
    }));

    const totalNights = combo.totalNights;
    const returnStop: PlannerScheduleStop = {
      dayNumber: totalNights + 1,
      role: 'transfer',
      startLocal: '18:00',
      endLocal: '00:00',
      areaSlug: 'patong',
      durationMinutes: 360,
      label: THAILAND_COMBO_MOCK_RETURN_LABEL,
    };
    const inclusions = new Set(raw.budgetInclusions ?? ['stays', 'flights', 'transfers']);
    const schedule = [
      ...(bangkok.schedule ?? []),
      moveStop,
      ...phuketSchedule,
      ...(inclusions.has('flights') && openJawQuotes ? [returnStop] : []),
    ].sort((a, b) => a.dayNumber - b.dayNumber || a.startLocal.localeCompare(b.startLocal));
    const checkOut = addDays(bangkokCheckIn, totalNights);

    let estimate: PlannerGenerateResponse['estimate'] = bangkok.estimate ?? phuket.estimate ?? null;
    let hardBudgetFit: boolean | null = null;
    let outcome: PlannerGenerateResponse['outcome'] = 'validated_incomplete_estimate';

    const bangkokStay = stayCandidateFromSelected(
      bangkok.selected,
      combo.segments[0]?.stayAreaSlug ?? 'sukhumvit',
      'Bangkok stay',
    );
    const phuketStay = stayCandidateFromSelected(
      phuket.selected,
      combo.segments[1]?.stayAreaSlug ?? 'patong',
      'Phuket stay',
    );

    try {
      const composed = await this.allInBudget.composeThailandCombo({
        marketCode: raw.marketCode ?? 'EG_OUTBOUND',
        asOfDate: raw.asOfDate ?? bangkokCheckIn,
        displayCurrency: raw.displayCurrency ?? raw.budgetCurrency ?? 'EGP',
        originCode: origin,
        adults: raw.adults ?? 2,
        childCount: Array.isArray(raw.childrenAges) ? raw.childrenAges.length : 0,
        bangkokNights: combo.segments[0]!.nights,
        phuketNights: combo.segments[1]!.nights,
        checkIn: bangkokCheckIn,
        checkOut,
        bangkokStay,
        phuketStay,
        includeFlights: inclusions.has('flights'),
        includeStays: inclusions.has('stays'),
        includeTransfers: inclusions.has('transfers'),
      });
      estimate = composed.estimate as unknown as Record<string, unknown>;
      openJawMeta.wired = composed.openJawWired;
      for (const lim of composed.estimate.completeness.limitations) {
        limitations.push({
          code: lim.code,
          message: lim.message,
          field: lim.field,
        });
      }
      for (const miss of composed.missing) {
        limitations.push({
          code: miss.code,
          message: miss.message,
          field: miss.field,
        });
      }
      if (composed.openJawWired && composed.missing.length === 0) {
        outcome = 'validated_complete';
        hardBudgetFit = composed.estimate.completeness.hardBudgetEligible;
      } else {
        outcome = 'validated_incomplete_estimate';
        hardBudgetFit = false;
      }
    } catch (err) {
      limitations.push({
        code: 'thailand_combo_estimate_compose_failed',
        message: err instanceof Error ? err.message : 'combo estimate compose failed',
        field: 'estimate',
      });
      limitations.push({
        code: 'thailand_combo_open_jaw',
        message:
          'International pricing is open-jaw (origin→BKK inbound, HKT→origin outbound). Combined estimate remains incomplete until live open-jaw quotes are wired.',
        field: 'departureAirportCode',
      });
    }

    if (!openJawMeta.wired) {
      limitations.push({
        code: 'thailand_combo_open_jaw',
        message:
          'International pricing is open-jaw (origin→BKK inbound, HKT→origin outbound). Combined estimate remains incomplete until live open-jaw quotes are wired.',
        field: 'departureAirportCode',
      });
    }

    return {
      outcome,
      destinationScope: 'bangkok',
      datesEvaluated: [...new Set([...(bangkok.datesEvaluated ?? []), ...(phuket.datesEvaluated ?? [])])],
      selectedCheckIn: bangkokCheckIn,
      selectedCheckOut: checkOut,
      nights: totalNights,
      schedule,
      selected: bangkok.selected
        ? {
            ...bangkok.selected,
            experiences: [
              ...(bangkok.selected.experiences ?? []),
              ...(phuket.selected?.experiences ?? []),
            ],
          }
        : undefined,
      estimate,
      hardBudgetFit,
      supplierConfirmationRequired:
        Boolean(bangkok.supplierConfirmationRequired) || Boolean(phuket.supplierConfirmationRequired),
      limitations,
      blockingConstraints: [],
      versions: {
        templateVersion: PLANNER_TEMPLATE_VERSION,
        transferMatrixVersion: `${transferMatrixVersionFor('bangkok')}+${transferMatrixVersionFor('phuket')}`,
        scoringVersion: PLANNER_SCORING_VERSION,
      },
      aiProviderCalls: (bangkok.aiProviderCalls ?? 0) + (phuket.aiProviderCalls ?? 0),
      syntheticPricing: true,
      liveBudgetVerified: false,
      selectionReason: 'Bangkok then Phuket overnight combo with mock open-jaw intl + synthetic domestic BKK→HKT.',
      allInQuoteVersion: ALL_IN_DOMESTIC_BKK_HKT.quoteVersion,
      combo: {
        order: ['bangkok', 'phuket'],
        domesticLeg: THAILAND_COMBO_DOMESTIC_LEG,
        domesticQuoteId: ALL_IN_DOMESTIC_BKK_HKT.quoteId,
        openJaw: openJawMeta,
        segmentOutcomes: [
          { destination: 'bangkok', outcome: bangkok.outcome, nights: combo.segments[0]!.nights },
          { destination: 'phuket', outcome: phuket.outcome, nights: combo.segments[1]!.nights },
        ],
      },
    };
  }
}

function stayCandidateFromSelected(
  selected: PlannerGenerateResponse['selected'],
  areaSlug: string,
  placeNameEn: string,
): StayCandidate | null {
  if (!selected?.placeId || !selected.accommodationUnitId) return null;
  return {
    placeId: selected.placeId,
    placeSlug: `${areaSlug}-stay`,
    placeNameEn,
    destinationId: selected.destinationId,
    areaId: null,
    areaSlug,
    unitId: selected.accommodationUnitId,
    unitSlug: 'unit',
    unitKind: 'room',
    maxOccupancy: 4,
    maxAdults: 4,
    maxChildren: 2,
    offerId: selected.stayOfferId ?? null,
    offerAvailability: 'unknown',
    tags: [],
    isFeatured: false,
    ratingValue: null,
    checkInTime: null,
    checkOutTime: null,
    dietaryOptions: [],
    suitableFor: [],
    accessibilityFacts: [],
    safetyFacts: [],
    minAgeYears: null,
    ageFactKnown: false,
    accessibilityFactKnown: false,
    dietaryFactKnown: false,
    safetyFactKnown: false,
  };
}
