import { isNightlifeTagged } from '../domain/nightlife-preferences';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { EstimateService } from '../../pricing/application/estimate.service';
import {
  ESTIMATE_CALCULATION_VERSION,
  type EstimateResult,
} from '../../pricing/domain/estimate-types';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import { evaluateBudgetFit } from '../domain/budget-fit';
import { validateFlightWindows } from '../domain/flight-windows';
import {
  boundStayOfferAlternatives,
  filterExperienceCandidates,
  filterStayCandidates,
  supplierConfirmationFromEstimate,
} from '../domain/hard-filters';
import { checkOutFrom, normalizePlannerRequest } from '../domain/normalize';
import {
  cappedExperienceCandidates,
  cappedStayCandidates,
  preferenceScoreForTrip,
  rankExperienceCandidates,
  rankStayCandidates,
  selectLiveQuoteStays,
} from '../domain/ranking';
import { fingerprintNormalizedRequest } from '../domain/request-fingerprint';
import { fillPhuketSingleBaseTemplate, fixedHotelPickupFits } from '../domain/templates/phuket-single-base.v1';
import { applyFreeAttractionVisit, type FreeAttraction } from '../domain/templates/place-free-attraction';
import {
  applyDailyDiningVisits,
  diningInterestTags,
  type NearbyCafe,
  type PlacePoint,
} from '../domain/templates/place-nearest-cafe';
import type {
  ExperienceCandidate,
  PlannerGenerateRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
  PlannerScheduleStop,
  StayCandidate,
} from '../domain/types';
import { noEligibleStayMessage } from '../domain/no-eligible-stay';
import {
  PLANNER_SCORING_VERSION,
  PLANNER_TEMPLATE_VERSION,
  type PlannerDestinationScope,
} from '../domain/types';
import { destinationAirportForScope } from '../domain/destination-airports';
import { transferMatrixVersionFor } from '../domain/transfers/destination-transfer-matrix';
import { LIVE_PILOT_ITINERARY_VERSION } from '../domain/quotes/compose-live-pilot-estimate';
import {
  hotelQuoteEvidenceKey,
  pilotFlightEvidenceKey,
} from '../domain/quotes/live-quote-keys';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { AllInBudgetService } from './all-in-budget.service';
import {
  HOTEL_QUOTE_SUPPORTED_PARTY,
  HotelLiveQuotesService,
  hotelProviderContext,
  type LiveHotelMapping,
  type HotelLiveSearchResult,
} from './hotel-live-quotes.service';
import { ItineraryScheduleValidator } from './itinerary-schedule.validator';
import { LiveItineraryBudgetService, type LiveItineraryComposeArgs } from './live-itinerary-budget.service';
import {
  LiveItinerarySearchOrchestrator,
  type LiveAlternateRefreshResult,
  type LiveDateAttempt,
  type LiveSearchSelectResult,
  type PlannedDateLookups,
} from './live-itinerary-search.orchestrator';
import { PlannerAssemblyService } from './planner-assembly.service';
import { PlannerPreviewIssuerService } from './planner-preview-issuer.service';

const MAX_DATE_ATTEMPTS = 8;
const MAX_STAY_ALTS = 6;
const MAX_EXP_ALTS = 8;
const MAX_LIVE_HOTELS_PER_DATE = 2;

export type PlannerGenerateHooks = {
  /** Test seam: mutate catalog after shortlist retrieval, before scheduling/pricing. */
  afterShortlist?: (ctx: {
    destinationId: string;
    stays: StayCandidate[];
    experiences: ExperienceCandidate[];
  }) => Promise<void> | void;
};

type RankedCandidate = {
  response: PlannerGenerateResponse;
  preferenceScore: number;
  totalMinor: number;
  stableKey: string;
  stay: StayCandidate;
  experiences: ExperienceCandidate[];
  complete: boolean;
};

@Injectable()
export class PlannerGenerateService {
  constructor(
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(PricingRepository) private readonly pricing: PricingRepository,
    @Inject(EstimateService) private readonly estimates: EstimateService,
    @Inject(ItineraryScheduleValidator)
    private readonly scheduleValidator: ItineraryScheduleValidator,
    @Inject(AllInBudgetService) private readonly allInBudget: AllInBudgetService,
    @Inject(LiveItineraryBudgetService) private readonly liveItineraryBudget: LiveItineraryBudgetService,
    @Inject(HotelLiveQuotesService) private readonly hotelQuotes: HotelLiveQuotesService,
    @Inject(PlannerPreviewIssuerService) private readonly previewIssuer: PlannerPreviewIssuerService,
    @Inject(LiveItinerarySearchOrchestrator)
    private readonly liveSearchOrchestrator: LiveItinerarySearchOrchestrator,
    @Inject(PlannerAssemblyService) private readonly assembly: PlannerAssemblyService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** Test/ops seam: last live search metrics (no credentials or traveler PII). */
  lastLiveSearchMetrics: import('../domain/quotes/live-search-metrics').LiveSearchMetrics | null =
    null;

  private liveItineraryEnabled(): boolean {
    return (
      this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
      this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true'
    );
  }

  normalize(raw: PlannerGenerateRequest) {
    return normalizePlannerRequest(raw, {
      allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
      liveItineraryPilot: this.liveItineraryEnabled(),
    });
  }

  /**
   * Owner-scoped live-search alternate select with refresh-on-expired evidence.
   */
  async selectLiveSearchAlternate(args: {
    sessionId: string;
    userId: string;
    selectionKey: string;
    principal: AuthPrincipal;
    clientRequestKey?: string;
  }): Promise<LiveSearchSelectResult> {
    return this.liveSearchOrchestrator.selectAlternate({
      ...args,
      refreshSelected: (refreshArgs) => this.refreshLiveAlternatePlan(refreshArgs),
    });
  }

  /**
   * Reprice a single selected alternate within the live-search deadline.
   * Does not reuse expired provider evidence.
   */
  async refreshLiveAlternatePlan(args: {
    plan: PlannerGenerateResponse;
    request: PlannerGenerateRequest;
    deadlineAt: number;
    signal: AbortSignal;
  }): Promise<LiveAlternateRefreshResult> {
    const plan = args.plan;
    if (!plan.selected || !plan.schedule || !plan.selectedCheckIn) {
      return {
        plan,
        complete: false,
        missingRequiredPrice: true,
        providerCalls: { hotel: 0, flight: 0 },
      };
    }
    if (args.signal.aborted || Date.now() >= args.deadlineAt) {
      return {
        plan,
        complete: false,
        missingRequiredPrice: true,
        providerCalls: { hotel: 0, flight: 0 },
      };
    }

    const normalized = normalizePlannerRequest(args.request, {
      allInMockBudget: false,
      liveItineraryPilot: true,
    });
    const destinationId = plan.selected.destinationId;
    const stayCandidates = await this.plannerRepo.listEligibleStayCandidates(
      destinationId,
      plan.selected.accommodationUnitId,
    );
    const stay = filterStayCandidates(stayCandidates, normalized).accepted.find(
      (candidate) => candidate.offerId === (plan.selected!.stayOfferId ?? null),
    );
    if (!stay) {
      return {
        plan,
        complete: false,
        missingRequiredPrice: true,
        providerCalls: { hotel: 0, flight: 0 },
      };
    }
    const expIds = plan.selected.experiences.map((e) => e.experienceId);
    const expCandidates = await this.plannerRepo.listEligibleExperienceCandidates(
      destinationId,
      expIds,
    );
    const eligibleExperiences = filterExperienceCandidates(expCandidates, normalized).accepted;
    const experiences: ExperienceCandidate[] = [];
    for (const selected of plan.selected.experiences) {
      const match = eligibleExperiences.find(
        (c) => c.experienceId === selected.experienceId && c.offerId === selected.offerId,
      );
      if (!match) {
        return {
          plan,
          complete: false,
          missingRequiredPrice: true,
          providerCalls: { hotel: 0, flight: 0 },
        };
      }
      experiences.push(match);
    }

    // Force a fresh provider lookup for the selected option only.
    const assembled = await this.assembly.assembleWithSchedule({
      destinationId,
      normalized,
      checkIn: plan.selectedCheckIn,
      stay,
      schedule: plan.schedule,
      experiences,
      baseLimitations: plan.limitations ?? [],
      reuseEvidence: null,
      deadlineAt: args.deadlineAt,
      signal: args.signal,
    });
    const estimate = assembled.estimate;
    const complete =
      assembled.response.outcome === 'validated_complete' &&
      estimate?.completeness?.isComplete === true &&
      typeof estimate.totals?.groupTotalMinor === 'number';
    const missingRequiredPrice =
      !complete ||
      (estimate?.lineItems ?? []).some(
        (line) =>
          (line.key.startsWith('live-hotel') ||
            line.key.startsWith('live-flight') ||
            line.key.startsWith('live-transfer')) &&
          line.totalMinor == null,
      );

    const evidence = (
      estimate as { selectedInventory?: { providerEvidence?: unknown } } | null | undefined
    )?.selectedInventory?.providerEvidence;
    const reused =
      evidence &&
      typeof evidence === 'object' &&
      (evidence as { hotel?: unknown; flight?: unknown }).hotel != null;
    // assembleWithSchedule always refetches when reuseEvidence is null; count as 1+1 when priced.
    const providerCalls = {
      hotel: complete ? 1 : reused ? 0 : 1,
      flight: complete ? 1 : 0,
    };

    return {
      plan: {
        ...assembled.response,
        alternateOptions: plan.alternateOptions,
        liveSearch: plan.liveSearch,
        datesEvaluated: plan.datesEvaluated,
      },
      complete,
      missingRequiredPrice,
      providerCalls,
    };
  }

  validateSchedule(input: Parameters<ItineraryScheduleValidator['validate']>[0]) {
    return this.scheduleValidator.validate(input);
  }

  async generate(
    raw: PlannerGenerateRequest,
    hooks: PlannerGenerateHooks = {},
    opts: {
      principal?: AuthPrincipal;
      clientRequestKey?: string;
      /** When true, live orchestrator waits for all dates (baseline / tests). */
      awaitFullComparison?: boolean;
      /** Price and pack one preselected hotel for the multi-city planner. */
      comboSegment?: { unitId: string; paidActivities: 0 | 1; experienceId?: string };
    } = {},
  ): Promise<PlannerGenerateResponse> {
    const aiProviderCalls = 0;
    const liveItinerary = !opts.comboSegment && this.liveItineraryEnabled();
    const allIn = !opts.comboSegment && this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED && !liveItinerary;
    const rankedBudgetMode = allIn || liveItinerary;
    const normalized = normalizePlannerRequest(raw, {
      allInMockBudget: allIn,
      liveItineraryPilot: liveItinerary,
    });
    const baseLimitations: PlannerLimitation[] = [...normalized.limitations];
    const finish = (response: PlannerGenerateResponse) =>
      opts.comboSegment ? Promise.resolve(response) :
      this.finalizeResponse(response, normalized, allIn, liveItinerary, {
        principal: opts.principal,
        clientRequestKey: opts.clientRequestKey,
        request: raw,
      });

    const hardBudgetBlockedByUnsupported =
      normalized.budgetKind === 'hard_cap' &&
      normalized.unsupportedInclusions.length > 0 &&
      normalized.budgetAmountMinor != null;

    if (hardBudgetBlockedByUnsupported) {
      return finish(
        noMatch({
          datesEvaluated: [],
          limitations: baseLimitations,
          blocking: baseLimitations.filter((l) => l.code === 'hard_budget_unsupported_inclusions'),
          aiProviderCalls,
        }),
      );
    }

    const destinationId = await this.plannerRepo.resolveDestinationIdBySlug(
      normalized.destinationScope,
    );
    if (!destinationId) {
      return finish(noMatch({
          destinationScope: normalized.destinationScope,
          datesEvaluated: [],
          limitations: baseLimitations,
          blocking: [
            {
              code: `no_published_${normalized.destinationScope}_destination`,
              message: `No published ${normalized.destinationScope} destination with public ancestry is available`,
            },
          ],
          aiProviderCalls,
        }));
    }

    const stayRaw = await this.plannerRepo.listEligibleStayCandidates(destinationId, opts.comboSegment?.unitId);
    const expRaw = opts.comboSegment?.paidActivities === 0 ? [] :
      await this.plannerRepo.listEligibleExperienceCandidates(
        destinationId, opts.comboSegment?.experienceId ? [opts.comboSegment.experienceId] : undefined,
      );

    const stayFiltered = filterStayCandidates(stayRaw, normalized);
    const pricedExperiences = opts.comboSegment ? expRaw.filter((item) => !isNightlifeTagged(item)) : expRaw;
    const expFiltered = filterExperienceCandidates(pricedExperiences, normalized);
    baseLimitations.push(...stayFiltered.limitations, ...expFiltered.limitations);

    const stayAccepted = boundStayOfferAlternatives(stayFiltered.accepted);

    if (hooks.afterShortlist) {
      await hooks.afterShortlist({
        destinationId,
        stays: stayAccepted,
        experiences: expFiltered.accepted,
      });
    }

    if (stayAccepted.length === 0) {
      const blocking = stayFiltered.limitations.filter((l) =>
        ['multiple_units_required', 'verification_required', 'confirmed_unavailable'].includes(
          l.code,
        ),
      );
      return finish(noMatch({
          datesEvaluated: [],
          limitations: baseLimitations,
          blocking:
            blocking.length > 0
              ? blocking
              : [
                  {
                    code: 'no_eligible_stay',
                    message: noEligibleStayMessage(normalized.destinationScope),
                  },
                ],
          aiProviderCalls,
        }));
    }

    const cafeContext = {
      ...(await this.plannerRepo.listCafeVisitContext(destinationId, [
        ...stayAccepted.map((stay) => stay.placeId),
        ...expFiltered.accepted.map((experience) => experience.placeId),
      ])),
      freeAttractions: await this.plannerRepo.listFreeAttractionVisits(destinationId),
    };
    const liveHotelMappings = liveItinerary ? await this.hotelQuotes.loadMappings(destinationId) : {};
    const mappedLiveHotels = new Set(Object.keys(liveHotelMappings));
    const hasEligibleMappedStay = stayAccepted.some((stay) => mappedLiveHotels.has(stay.placeId));
    const dateLimit = rankedBudgetMode
      ? normalized.candidateCheckIns.length
      : Math.min(MAX_DATE_ATTEMPTS, normalized.candidateCheckIns.length);
    const datesTried: string[] = [];
    let lastBlocking: PlannerLimitation[] = [];
    let firstIncomplete: RankedCandidate | undefined;
    const completeFits: RankedCandidate[] = [];
    const targetComplete: RankedCandidate[] = [];

    const useOrchestrator =
      liveItinerary && this.env.PLANNER_LIVE_SEARCH_ORCHESTRATOR_ENABLED !== 'false';
    if (useOrchestrator) {
      const candidateCheckIns = normalized.candidateCheckIns.slice(0, dateLimit);
      const plannedLookups = await this.planDateLookups({
        destinationId,
        normalized,
        stayAccepted,
        checkIns: candidateCheckIns,
        mappedLiveHotels,
        liveHotelMappings,
      });
      const result = await this.liveSearchOrchestrator.search({
        normalized,
        request: raw,
        principal: opts.principal,
        clientRequestKey: opts.clientRequestKey,
        candidateCheckIns,
        plannedLookups,
        baseLimitations,
        awaitFullComparison: opts.awaitFullComparison === true,
        finalize: (response) =>
          this.finalizeResponse(response, normalized, allIn, liveItinerary, {
            principal: opts.principal,
            clientRequestKey: opts.clientRequestKey,
            request: raw,
          }),
        evaluateDate: async (checkIn, ctx) => {
          if (ctx.signal.aborted || Date.now() >= ctx.deadlineAt) {
            return { attempts: [], lastBlocking: [] };
          }
          const planned = plannedLookups.find((row) => row.checkIn === checkIn);
          const evaluated = await this.evaluateLiveDate({
            checkIn,
            destinationId,
            normalized,
            stayAccepted,
            expFilteredAccepted: expFiltered.accepted,
            mappedLiveHotels,
            hasEligibleMappedStay,
            baseLimitations,
            datesTriedSoFar: [],
            signal: ctx.signal,
            deadlineAt: ctx.deadlineAt,
            onProviderCall: ctx.onProviderCall,
            placeIds: planned?.placeIds ?? [],
            cafeContext,
          });
          return {
            attempts: evaluated.attempts,
            lastBlocking: evaluated.lastBlocking,
          };
        },
      });
      this.lastLiveSearchMetrics = result.metrics;
      return result.response;
    }

    dates: for (const checkIn of normalized.candidateCheckIns.slice(0, dateLimit)) {
      datesTried.push(checkIn);
      const checkOut = checkOutFrom(checkIn, normalized.nights);
      let covered: ReadonlySet<string> = new Set();
      let transferRoundTripMinor = new Map<string, number>();
      if (liveItinerary && normalized.departureAirportCode) {
        const arrival = await this.plannerRepo.findFlightSearchRoute(
          destinationId,
          normalized.departureAirportCode,
          destinationAirportForScope(normalized.destinationScope),
        );
        if (arrival) {
          covered = await this.plannerRepo.listPlacesWithTransferCoverage(
            arrival,
            checkIn,
            checkOut,
            normalized.adults,
          );
          transferRoundTripMinor = await this.plannerRepo.listTransferRoundTripMinorByPlace(
            arrival,
            normalized.adults,
          );
        }
      }
      const rankedStays = liveItinerary
        ? selectLiveQuoteStays({
            candidates: stayAccepted,
            interestTags: normalized.interestTags,
            mappedPlaceIds: mappedLiveHotels,
            coveredPlaceIds: covered,
            transferRoundTripMinor,
            requireTransferCoverage: normalized.budgetInclusions.includes('transfers'),
            limit: MAX_LIVE_HOTELS_PER_DATE,
          })
        : cappedStayCandidates(rankStayCandidates(stayAccepted, normalized.interestTags));
      const attemptedLiveHotels = new Set<string>();

      stays: for (const stay of rankedStays.slice(0, MAX_STAY_ALTS)) {
        if (liveItinerary && (attemptedLiveHotels.has(stay.placeId) ||
            (hasEligibleMappedStay && !mappedLiveHotels.has(stay.placeId)))) continue;
        if (liveItinerary && attemptedLiveHotels.size >= MAX_LIVE_HOTELS_PER_DATE) break;
        const eligibleForStay = expFiltered.accepted.filter(({ fixedHotelPickup }) =>
          !fixedHotelPickup || Array.from({ length: normalized.nights - 1 }, (_, index) => index + 2)
            .some((day) => fixedHotelPickupFits(fixedHotelPickup, stay.placeId, checkIn, normalized.nights, day)),
        );
        const rankedExps = cappedExperienceCandidates(
          rankExperienceCandidates(eligibleForStay, normalized.interestTags, stay.areaSlug),
        );
        const maxStops = opts.comboSegment?.paidActivities ??
          Math.max(1, normalized.stopsPerDay * Math.min(normalized.nights, 3));

        const experienceCombos = buildExperienceOfferCombos(
          rankedExps,
          rankedExps.every((experience) => experience.fixedHotelPickup)
            ? Math.min(maxStops, normalized.nights - 1)
            : maxStops,
          MAX_EXP_ALTS,
        );

        for (const combo of experienceCombos) {
          const filled = fillPhuketSingleBaseTemplate({
            checkIn,
            nights: normalized.nights,
            stay,
            experiencePicks: combo,
            stopsPerDay: normalized.stopsPerDay,
            transferMatrix: this.scheduleValidator.matrixFor(normalized.destinationScope),
          });
          filled.schedule = this.withCafeVisit(
            filled.schedule,
            checkIn,
            normalized.nights,
            stay,
            combo,
            cafeContext,
            diningInterestTags(normalized),
            normalized.budgetKind,
            normalized.destinationScope,
          );

          const windows = new Map(
            combo.map((e) => [e.experienceId, e.openingWindows] as const),
          );
          const validated = this.scheduleValidator.validate({
            checkIn,
            checkOut,
            nights: normalized.nights,
            schedule: filled.schedule,
            stayAreaSlug: stay.areaSlug,
            experienceWindows: windows,
            experiences: combo,
            stayPlaceId: stay.placeId,
            transferMatrix: this.scheduleValidator.matrixFor(normalized.destinationScope),
          });
          if (!validated.ok) {
            lastBlocking = validated.limitations;
            continue;
          }

          const stillStayOk = await this.pricing.isUnitMarketEligible(stay.unitId);
          if (!stillStayOk) {
            lastBlocking = [
              {
                code: 'stale_eligibility',
                message: 'Selected stay lost publication eligibility before return',
              },
            ];
            continue;
          }
          if (stay.offerId) {
            const offerOk = await this.pricing.isOfferMarketEligible(stay.offerId);
            if (!offerOk) {
              lastBlocking = [
                {
                  code: 'stale_eligibility',
                  message: 'Selected stay offer lost eligibility before return',
                },
              ];
              continue;
            }
          }

          const experienceSelections = filled.experiences.map((e) => {
            const stop = filled.schedule.find(
              (s) => s.role === 'experience' && s.experienceId === e.experienceId,
            );
            const dayOffset = stop ? stop.dayNumber - 1 : 0;
            return {
              experienceId: e.experienceId,
              offerId: e.offerId,
              serviceDate: addDays(checkIn, dayOffset),
              placeId: e.placeId,
            };
          });

          let experienceStale = false;
          for (const sel of experienceSelections) {
            const expOk = await this.pricing.isExperienceMarketEligible(sel.experienceId);
            const offerOk = await this.pricing.isOfferMarketEligible(sel.offerId);
            if (!expOk || !offerOk) {
              experienceStale = true;
              lastBlocking = [
                {
                  code: 'stale_eligibility',
                  message: 'Selected experience lost eligibility before return',
                },
              ];
              break;
            }
          }
          if (experienceStale) continue;

          let estimate: EstimateResult;
          let allInQuoteVersion: string | undefined;
          let liveExtras: Partial<PlannerGenerateResponse> = {};

          if (liveItinerary) {
            attemptedLiveHotels.add(stay.placeId);
            const composed = await this.liveItineraryBudget.compose({
              normalized,
              checkIn,
              checkOut,
              stay,
              experiences: filled.experiences,
              experienceSelections,
            });
            if (composed.flight && filled.experiences.some((experience) => experience.fixedHotelPickup)) {
              const arrival = composed.flight.outbound.at(-1)?.arrivalLocal.replace('T', ' ');
              const departure = composed.flight.inbound[0]?.departureLocal.replace('T', ' ');
              const conflict = filled.schedule.some((stop) => {
                if (!filled.experiences.some((experience) =>
                  experience.fixedHotelPickup && experience.offerId === stop.offerId)) return false;
                const date = addDays(checkIn, stop.dayNumber - 1);
                // Reserve flight days for airport travel while transfer timings remain unverified.
                return !arrival || !departure || date <= arrival.slice(0, 10) || date >= departure.slice(0, 10);
              });
              if (conflict) {
                lastBlocking = [{
                  code: 'fixed_pickup_flight_conflict',
                  message: 'A fixed hotel pickup overlaps the selected flight arrival or departure day',
                  field: 'schedule',
                }];
                continue;
              }
            }
            estimate = composed.estimate;
            liveExtras = {
              liveItineraryQuoteVersion: composed.quoteVersion ?? LIVE_PILOT_ITINERARY_VERSION,
              transferFitAssumed: composed.transferFitAssumed,
              transferReferences: composed.transferReferences,
              flightObservation: composed.flightSearch
                ? {
                    status: composed.flightSearch.status,
                    requests: composed.flightSearch.requests,
                    quote: composed.flight
                      ? (composed.flight as unknown as Record<string, unknown>)
                      : null,
                  }
                : {
                    status: composed.flightStatus,
                    requests: 0,
                    quote: null,
                  },
              hotelObservation: {
                status: composed.hotelStatus,
                hotelName: composed.hotel?.hotelName ?? null,
                placeId: composed.hotel?.placeId ?? stay.placeId,
                checkIn: composed.hotel?.checkIn ?? checkIn,
                checkOut: composed.hotel?.checkOut ?? checkOut,
                amountMinor: composed.hotel?.totalMinor ?? null,
                currency: 'USD',
                supplierConfirmationRequired: true,
                datesChecked: [{ checkIn, checkOut }],
                possibleCheckInDates: 1,
                rangeCoverage: 1,
                selectionReason: composed.hotel ? 'Cheapest stay checked.' : null,
              },
              supplierConfirmationRequired: true,
            };
          } else if (allIn) {
            const composed = await this.allInBudget.compose({
              normalized,
              checkIn,
              checkOut,
              stay,
              experiences: filled.experiences,
            });
            const flightWindows = validateFlightWindows({
              nights: normalized.nights,
              schedule: filled.schedule,
              flight: composed.flightQuote,
              transfer: composed.transferQuote,
            });
            if (!flightWindows.ok) {
              lastBlocking = flightWindows.limitations;
              continue;
            }
            estimate = composed.estimate;
            allInQuoteVersion = composed.quoteVersion;
          } else {
            try {
              estimate = await this.estimates.calculate({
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
                experiences: experienceSelections.map((e) => ({
                  experienceId: e.experienceId,
                  offerId: e.offerId,
                  serviceDate: e.serviceDate,
                })),
                asOfDate: normalized.asOfDate,
                displayCurrency: normalized.displayCurrency,
                marketCode: normalized.marketCode,
              });
            } catch (error) {
              if (!(error instanceof AppException) || error.code !== 'VALIDATION_FAILED') throw error;
              lastBlocking = [
                {
                  code: 'pricing_rejected_combination',
                  message: 'Estimate rejected the selected inventory; trying bounded alternatives',
                },
              ];
              continue;
            }
          }

          if (!(await this.selectionIsCurrent(destinationId, stay, filled.experiences))) {
            lastBlocking = [{
              code: 'stale_eligibility',
              message: 'Selected inventory changed during generation',
            }];
            continue;
          }

          if (!estimate.completeness.isComplete) {
            lastBlocking = estimate.completeness.missing.map((m) => ({
              code: m.code,
              message: m.message,
              field: m.field,
            }));
          }

          const budget = evaluateBudgetFit({ normalized, estimate });
          const limitations: PlannerLimitation[] = [
            ...baseLimitations,
            ...budget.limitations,
          ];
          for (const miss of estimate.completeness.missing) {
            limitations.push({ code: miss.code, message: miss.message, field: miss.field });
          }
          for (const lim of estimate.completeness.limitations) {
            limitations.push({ code: lim.code, message: lim.message, field: lim.field });
          }

          const confirmation = supplierConfirmationFromEstimate(estimate);
          if (confirmation) {
            limitations.push({
              code: 'supplier_confirmation_required',
              message:
                'One or more selected offers require supplier confirmation (from estimate availability)',
            });
          }

          if (budget.blocksHardBudget) {
            lastBlocking = [
              ...(budget.blocking ? [budget.blocking] : budget.limitations),
              ...(rankedBudgetMode ? estimate.completeness.missing : []),
            ];
            if (liveItinerary) {
              if (liveExtras.hotelObservation?.status === 'no_results') continue stays;
              if (normalized.dateMode !== 'exact') continue dates;
              return finish(noMatch({
                datesEvaluated: datesTried,
                limitations,
                blocking: lastBlocking,
                aiProviderCalls,
              }));
            }
            continue;
          }

          const missingInclusions = budget.limitations.filter(
            (limitation) => ['unpriced_budget_inclusion', 'missing_priced_inclusion'].includes(limitation.code),
          );
          const isComplete = estimate.completeness.isComplete && missingInclusions.length === 0;
          const responseEstimate = missingInclusions.length > 0 ? {
            ...estimate,
            completeness: {
              ...estimate.completeness,
              isComplete: false,
              hardBudgetEligible: false,
              missing: [...estimate.completeness.missing, ...missingInclusions],
            },
          } : estimate;

          const response: PlannerGenerateResponse = {
            outcome: isComplete ? 'validated_complete' : 'validated_incomplete_estimate',
            destinationScope: normalized.destinationScope,
            datesEvaluated: [...datesTried],
            selectedCheckIn: checkIn,
            selectedCheckOut: checkOut,
            nights: normalized.nights,
            schedule: filled.schedule,
            selected: {
              destinationId,
              placeId: stay.placeId,
              accommodationUnitId: stay.unitId,
              stayOfferId: stay.offerId ?? undefined,
              experiences: experienceSelections,
            },
            estimate: responseEstimate as unknown as Record<string, unknown>,
            hardBudgetFit: budget.hardBudgetFit,
            limitations,
            blockingConstraints: [],
            versions: {
              templateVersion: PLANNER_TEMPLATE_VERSION,
              transferMatrixVersion: transferMatrixVersionFor(normalized.destinationScope),
              scoringVersion: PLANNER_SCORING_VERSION,
              calculationVersion: estimate.calculationVersion ?? ESTIMATE_CALCULATION_VERSION,
            },
            aiProviderCalls,
            ...(allInQuoteVersion
              ? {
                  allInQuoteVersion,
                  syntheticPricing: true,
                }
              : {}),
            ...liveExtras,
            supplierConfirmationRequired:
              liveExtras.supplierConfirmationRequired === true || confirmation,
          };

          const totalMinor =
            responseEstimate.totals.groupTotalMinor ??
            responseEstimate.totals.groupSubtotalMinor ??
            Number.MAX_SAFE_INTEGER;
          const ranked: RankedCandidate = {
            response,
            preferenceScore: preferenceScoreForTrip(
              stay,
              filled.experiences,
              normalized.interestTags,
            ),
            totalMinor,
            stableKey: [
              checkIn,
              stay.placeId,
              stay.unitId,
              stay.offerId ?? '',
              ...filled.experiences.map((e) => `${e.experienceId}:${e.offerId}`),
            ].join('|'),
            stay,
            experiences: filled.experiences,
            complete: isComplete,
          };

          if (rankedBudgetMode) {
            if (isComplete) {
              if (
                normalized.budgetKind === 'hard_cap' &&
                normalized.budgetAmountMinor != null &&
                budget.hardBudgetFit === true
              ) {
                completeFits.push(ranked);
              } else if (normalized.budgetKind !== 'hard_cap') {
                targetComplete.push(ranked);
              }
            } else {
              firstIncomplete ??= ranked;
            }
            if (liveItinerary) {
              if (liveExtras.hotelObservation?.status === 'no_results') continue stays;
              if (normalized.dateMode !== 'exact') continue dates;
              if (!(await this.selectionIsCurrent(destinationId, stay, filled.experiences))) {
                return finish(noMatch({
                  datesEvaluated: datesTried,
                  limitations: baseLimitations,
                  blocking: [{ code: 'stale_eligibility', message: 'Selected inventory changed during generation' }],
                  aiProviderCalls,
                }));
              }
              return finish(ranked.response);
            }
            continue;
          }

          // Legacy first-fit path.
          if (isComplete) {
            return finish(response);
          }
          firstIncomplete ??= ranked;
        }
      }
    }

    if (rankedBudgetMode) {
      const pool =
        normalized.budgetKind === 'hard_cap' ? completeFits : targetComplete;
      if (pool.length > 0) {
        pool.sort(compareRankedCandidates);
        const winner = pool[0]!;
        if (!(await this.selectionIsCurrent(destinationId, winner.stay, winner.experiences))) {
          return finish(noMatch({
              datesEvaluated: datesTried,
              limitations: baseLimitations.concat([
                { code: 'stale_eligibility', message: 'Selected inventory changed during generation' },
              ]),
              blocking: [
                { code: 'stale_eligibility', message: 'Selected inventory changed during generation' },
              ],
              aiProviderCalls,
            }));
        }
        const cheapestTotal = Math.min(...pool.map((c) => c.totalMinor));
        const response: PlannerGenerateResponse = {
          ...winner.response,
          datesEvaluated: datesTried,
          selectionReason:
            winner.totalMinor === cheapestTotal ? 'Cheapest trip checked.' : undefined,
        };
        return finish(response);
      }

      if (
        normalized.budgetKind !== 'hard_cap' &&
        firstIncomplete &&
        (await this.selectionIsCurrent(destinationId, firstIncomplete.stay, firstIncomplete.experiences))
      ) {
        return finish({ ...firstIncomplete.response, datesEvaluated: datesTried });
      }

      return finish(noMatch({
          datesEvaluated: datesTried,
          limitations: baseLimitations.concat(lastBlocking),
          blocking:
            lastBlocking.length > 0
              ? lastBlocking
              : [
                  {
                    code: 'no_feasible_combination',
                    message:
                      normalized.budgetKind === 'hard_cap'
                        ? 'No complete all-in combination fit the hard budget after checking feasible dates, stays, activities, flights, and transfers'
                        : 'No stay/experience combination passed scheduling, eligibility recheck, and pricing constraints',
                  },
                ],
          aiProviderCalls,
        }));
    }

    if (firstIncomplete) {
      const { response, stay, experiences } = firstIncomplete;
      if (await this.selectionIsCurrent(destinationId, stay, experiences)) {
        return finish({ ...response, datesEvaluated: datesTried });
      }
      lastBlocking = [{ code: 'stale_eligibility', message: 'Selected inventory changed during generation' }];
    }

    return finish(noMatch({
        datesEvaluated: datesTried,
        limitations: baseLimitations.concat(lastBlocking),
        blocking:
          lastBlocking.length > 0
            ? lastBlocking
            : [
                {
                  code: 'no_feasible_combination',
                  message:
                    'No stay/experience combination passed scheduling, eligibility recheck, and pricing constraints',
                },
              ],
        aiProviderCalls,
      }));
  }

  /**
   * Rank the bounded live shortlist and name the evidence keys those lookups will use.
   * Cache checks and quota reservations use this plan before any provider call.
   */
  private async planDateLookups(args: {
    destinationId: string;
    normalized: import('../domain/types').NormalizedPlannerRequest;
    stayAccepted: StayCandidate[];
    checkIns: string[];
    mappedLiveHotels: ReadonlySet<string>;
    liveHotelMappings: Record<string, LiveHotelMapping>;
  }): Promise<PlannedDateLookups[]> {
    const partySupported =
      args.normalized.adults === HOTEL_QUOTE_SUPPORTED_PARTY.adults &&
      args.normalized.childCount === HOTEL_QUOTE_SUPPORTED_PARTY.children;
    const origin = args.normalized.departureAirportCode;
    const arrival = origin
      ? await this.plannerRepo.findFlightSearchRoute(
          args.destinationId,
          origin,
          destinationAirportForScope(args.normalized.destinationScope),
        )
      : null;
    const transferRoundTripMinor = arrival
      ? await this.plannerRepo.listTransferRoundTripMinorByPlace(arrival, args.normalized.adults)
      : new Map<string, number>();
    const plans: PlannedDateLookups[] = [];
    for (const checkIn of args.checkIns) {
      const checkOut = checkOutFrom(checkIn, args.normalized.nights);
      const covered = arrival
        ? await this.plannerRepo.listPlacesWithTransferCoverage(
            arrival,
            checkIn,
            checkOut,
            args.normalized.adults,
          )
        : new Set<string>();
      const stays = partySupported
        ? selectLiveQuoteStays({
            candidates: args.stayAccepted,
            interestTags: args.normalized.interestTags,
            mappedPlaceIds: args.mappedLiveHotels,
            coveredPlaceIds: covered,
            transferRoundTripMinor,
            requireTransferCoverage: args.normalized.budgetInclusions.includes('transfers'),
            limit: MAX_LIVE_HOTELS_PER_DATE,
          })
        : [];
      const hotelPlans = stays.flatMap((stay) => {
        const mapping = args.liveHotelMappings[stay.placeId];
        if (!mapping) return [];
        const providerContext = hotelProviderContext(mapping);
        const identity = {
          placeId: stay.placeId,
          checkIn,
          checkOut,
          adults: args.normalized.adults,
          children: args.normalized.childCount,
          currency: 'USD',
        };
        const key = hotelQuoteEvidenceKey({ ...identity, propertyToken: mapping.token, providerContext });
        return [{ key, legacyKey: providerContext ? key : hotelQuoteEvidenceKey(identity) }];
      });
      const hotelKeys = hotelPlans.map((plan) => plan.key);
      const hotelLegacyKeys = hotelPlans.map((plan) => plan.legacyKey);
      const flightKey =
        partySupported && origin && arrival && hotelKeys.length > 0
          ? pilotFlightEvidenceKey({
              origin,
              destination: arrival,
              checkIn,
              checkOut,
              preferredAirlines: this.env.PLANNER_PREFERRED_AIRLINES_ENABLED === 'true',
              allowPilotAirArabia: true,
            })
          : null;
      plans.push({
        checkIn,
        hotelKeys,
        hotelLegacyKeys,
        flightKey,
        placeIds: stays.map((stay) => stay.placeId),
      });
    }
    return plans;
  }

  private withCafeVisit(
    schedule: PlannerScheduleStop[],
    checkIn: string,
    nights: number,
    stay: StayCandidate,
    experiences: readonly ExperienceCandidate[],
    context: { cafes: NearbyCafe[]; places: PlacePoint[]; freeAttractions?: readonly FreeAttraction[] },
    interestTags: readonly string[],
    budgetKind: 'hard_cap' | 'target' | null,
    destinationScope: PlannerDestinationScope,
  ): PlannerScheduleStop[] {
    const stayPoint = context.places.find((place) => place.placeId === stay.placeId);
    const stayPlace = {
      placeId: stay.placeId,
      areaSlug: stay.areaSlug,
      latitude: stayPoint?.latitude ?? null,
      longitude: stayPoint?.longitude ?? null,
    };
    const transferMatrix = this.scheduleValidator.matrixFor(destinationScope);
    const withCafe = applyDailyDiningVisits({
      schedule,
      checkIn,
      nights,
      stay: stayPlace,
      experiences,
      cafes: context.cafes,
      places: context.places,
      matrix: transferMatrix,
      interestTags,
      budgetKind,
    });
    return applyFreeAttractionVisit({
      schedule: withCafe,
      nights,
      stay: stayPlace,
      experiences,
      attractions: context.freeAttractions ?? [],
      places: context.places,
      matrix: transferMatrix,
    });
  }

  /**
   * Evaluate stay/experience combos for one live check-in date.
   * Used by the concurrent live search orchestrator.
   */
  private async evaluateLiveDate(args: {
    checkIn: string;
    destinationId: string;
    normalized: import('../domain/types').NormalizedPlannerRequest;
    stayAccepted: StayCandidate[];
    expFilteredAccepted: ExperienceCandidate[];
    mappedLiveHotels: ReadonlySet<string>;
    hasEligibleMappedStay: boolean;
    baseLimitations: PlannerLimitation[];
    datesTriedSoFar: string[];
    signal?: AbortSignal;
    deadlineAt?: number;
    onProviderCall: (provider: 'hotel' | 'flight') => void;
    /** Ranked place ids reserved for this date. When set, no other stay is quoted. */
    placeIds?: string[];
    cafeContext: { cafes: NearbyCafe[]; places: PlacePoint[]; freeAttractions?: readonly FreeAttraction[] };
  }): Promise<{ attempts: LiveDateAttempt[]; lastBlocking: PlannerLimitation[] }> {
    if (args.signal?.aborted || (args.deadlineAt != null && Date.now() >= args.deadlineAt)) {
      return { attempts: [], lastBlocking: [] };
    }
    const { checkIn, destinationId, normalized } = args;
    const checkOut = checkOutFrom(checkIn, normalized.nights);
    const attempts: LiveDateAttempt[] = [];
    let lastBlocking: PlannerLimitation[] = [];
    let rankedStays: StayCandidate[];
    if (args.placeIds) {
      rankedStays = args.placeIds
        .map((placeId) => args.stayAccepted.find((stay) => stay.placeId === placeId))
        .filter((stay): stay is StayCandidate => stay != null);
    } else {
      let covered: ReadonlySet<string> = new Set();
      let transferRoundTripMinor = new Map<string, number>();
      if (normalized.departureAirportCode) {
        const arrival = await this.plannerRepo.findFlightSearchRoute(
          destinationId,
          normalized.departureAirportCode,
          destinationAirportForScope(normalized.destinationScope),
        );
        if (arrival) {
          covered = await this.plannerRepo.listPlacesWithTransferCoverage(
            arrival,
            checkIn,
            checkOut,
            normalized.adults,
          );
          transferRoundTripMinor = await this.plannerRepo.listTransferRoundTripMinorByPlace(
            arrival,
            normalized.adults,
          );
        }
      }
      rankedStays = selectLiveQuoteStays({
        candidates: args.stayAccepted,
        interestTags: normalized.interestTags,
        mappedPlaceIds: args.mappedLiveHotels,
        coveredPlaceIds: covered,
        transferRoundTripMinor,
        requireTransferCoverage: normalized.budgetInclusions.includes('transfers'),
        limit: MAX_LIVE_HOTELS_PER_DATE,
      });
    }
    const attemptedLiveHotels = new Set<string>();
    const flightLookup: NonNullable<LiveItineraryComposeArgs['flightLookup']> = {};

    for (const stay of rankedStays) {
      if (
        attemptedLiveHotels.has(stay.placeId) ||
        (args.hasEligibleMappedStay && !args.mappedLiveHotels.has(stay.placeId))
      ) {
        continue;
      }
      if (attemptedLiveHotels.size >= MAX_LIVE_HOTELS_PER_DATE) break;
      const hotelLookup: NonNullable<LiveItineraryComposeArgs['hotelLookup']> = {};

      const eligibleForStay = args.expFilteredAccepted.filter(
        ({ fixedHotelPickup }) =>
          !fixedHotelPickup ||
          Array.from({ length: normalized.nights - 1 }, (_, index) => index + 2).some((day) =>
            fixedHotelPickupFits(
              fixedHotelPickup,
              stay.placeId,
              checkIn,
              normalized.nights,
              day,
            ),
          ),
      );
      const rankedExps = cappedExperienceCandidates(
        rankExperienceCandidates(eligibleForStay, normalized.interestTags, stay.areaSlug),
      );
      const maxStops = Math.max(1, normalized.stopsPerDay * Math.min(normalized.nights, 3));
      const experienceCombos = buildExperienceOfferCombos(
        rankedExps,
        rankedExps.every((experience) => experience.fixedHotelPickup)
          ? Math.min(maxStops, normalized.nights - 1)
          : maxStops,
        MAX_EXP_ALTS,
      );

      for (const combo of experienceCombos) {
        const filled = fillPhuketSingleBaseTemplate({
          checkIn,
          nights: normalized.nights,
          stay,
          experiencePicks: combo,
          stopsPerDay: normalized.stopsPerDay,
          transferMatrix: this.scheduleValidator.matrixFor(normalized.destinationScope),
        });
        filled.schedule = this.withCafeVisit(
          filled.schedule,
          checkIn,
          normalized.nights,
          stay,
          combo,
          args.cafeContext,
          diningInterestTags(normalized),
          normalized.budgetKind,
          normalized.destinationScope,
        );
        const windows = new Map(combo.map((e) => [e.experienceId, e.openingWindows] as const));
        const validated = this.scheduleValidator.validate({
          checkIn,
          checkOut,
          nights: normalized.nights,
          schedule: filled.schedule,
          stayAreaSlug: stay.areaSlug,
          experienceWindows: windows,
          experiences: combo,
          stayPlaceId: stay.placeId,
          transferMatrix: this.scheduleValidator.matrixFor(normalized.destinationScope),
        });
        if (!validated.ok) {
          lastBlocking = validated.limitations;
          continue;
        }

        const stillStayOk = await this.pricing.isUnitMarketEligible(stay.unitId);
        if (!stillStayOk) {
          lastBlocking = [
            {
              code: 'stale_eligibility',
              message: 'Selected stay lost publication eligibility before return',
            },
          ];
          continue;
        }
        if (stay.offerId) {
          const offerOk = await this.pricing.isOfferMarketEligible(stay.offerId);
          if (!offerOk) {
            lastBlocking = [
              {
                code: 'stale_eligibility',
                message: 'Selected stay offer lost eligibility before return',
              },
            ];
            continue;
          }
        }

        const experienceSelections = filled.experiences.map((e) => {
          const stop = filled.schedule.find(
            (s) => s.role === 'experience' && s.experienceId === e.experienceId,
          );
          const dayOffset = stop ? stop.dayNumber - 1 : 0;
          return {
            experienceId: e.experienceId,
            offerId: e.offerId,
            serviceDate: addDays(checkIn, dayOffset),
            placeId: e.placeId,
          };
        });

        let experienceStale = false;
        for (const sel of experienceSelections) {
          const expOk = await this.pricing.isExperienceMarketEligible(sel.experienceId);
          const offerOk = await this.pricing.isOfferMarketEligible(sel.offerId);
          if (!expOk || !offerOk) {
            experienceStale = true;
            lastBlocking = [
              {
                code: 'stale_eligibility',
                message: 'Selected experience lost eligibility before return',
              },
            ];
            break;
          }
        }
        if (experienceStale) continue;

        if (args.signal?.aborted || (args.deadlineAt != null && Date.now() >= args.deadlineAt)) {
          return { attempts, lastBlocking };
        }
        attemptedLiveHotels.add(stay.placeId);
        const hotelStarted = Date.now();
        const composed = await this.liveItineraryBudget.compose({
          normalized,
          checkIn,
          checkOut,
          stay,
          experiences: filled.experiences,
          experienceSelections,
          signal: args.signal,
          deadlineAt: args.deadlineAt,
          onProviderCall: args.onProviderCall,
          hotelLookup,
          flightLookup,
        });
        const hotelLookupMs = Date.now() - hotelStarted;
        const flightDiscoveryMs = 0;
        const sellerPricingMs = 0;

        if (composed.flight && filled.experiences.some((experience) => experience.fixedHotelPickup)) {
          const arrival = composed.flight.outbound.at(-1)?.arrivalLocal.replace('T', ' ');
          const departure = composed.flight.inbound[0]?.departureLocal.replace('T', ' ');
          const conflict = filled.schedule.some((stop) => {
            if (
              !filled.experiences.some(
                (experience) =>
                  experience.fixedHotelPickup && experience.offerId === stop.offerId,
              )
            ) {
              return false;
            }
            const date = addDays(checkIn, stop.dayNumber - 1);
            return (
              !arrival ||
              !departure ||
              date <= arrival.slice(0, 10) ||
              date >= departure.slice(0, 10)
            );
          });
          if (conflict) {
            lastBlocking = [
              {
                code: 'fixed_pickup_flight_conflict',
                message:
                  'A fixed hotel pickup overlaps the selected flight arrival or departure day',
                field: 'schedule',
              },
            ];
            continue;
          }
        }

        const estimate = composed.estimate;
        const liveExtras: Partial<PlannerGenerateResponse> = {
          liveItineraryQuoteVersion: composed.quoteVersion ?? LIVE_PILOT_ITINERARY_VERSION,
          transferFitAssumed: composed.transferFitAssumed,
          transferReferences: composed.transferReferences,
          flightObservation: composed.flightSearch
            ? {
                status: composed.flightSearch.status,
                requests: composed.flightSearch.requests,
                quote: composed.flight
                  ? (composed.flight as unknown as Record<string, unknown>)
                  : null,
              }
            : {
                status: composed.flightStatus,
                requests: 0,
                quote: null,
              },
          hotelObservation: {
            status: composed.hotelStatus,
            hotelName: composed.hotel?.hotelName ?? null,
            placeId: composed.hotel?.placeId ?? stay.placeId,
            checkIn: composed.hotel?.checkIn ?? checkIn,
            checkOut: composed.hotel?.checkOut ?? checkOut,
            amountMinor: composed.hotel?.totalMinor ?? null,
            currency: 'USD',
            supplierConfirmationRequired: true,
            datesChecked: [{ checkIn, checkOut }],
            possibleCheckInDates: 1,
            rangeCoverage: 1,
            selectionReason: composed.hotel ? 'Cheapest stay checked.' : null,
          },
          supplierConfirmationRequired: true,
        };

        if (!(await this.selectionIsCurrent(destinationId, stay, filled.experiences))) {
          lastBlocking = [
            {
              code: 'stale_eligibility',
              message: 'Selected inventory changed during generation',
            },
          ];
          continue;
        }

        if (!estimate.completeness.isComplete) {
          lastBlocking = estimate.completeness.missing.map((m) => ({
            code: m.code,
            message: m.message,
            field: m.field,
          }));
        }

        const budget = evaluateBudgetFit({ normalized, estimate });
        const limitations: PlannerLimitation[] = [...args.baseLimitations, ...budget.limitations];
        for (const miss of estimate.completeness.missing) {
          limitations.push({ code: miss.code, message: miss.message, field: miss.field });
        }
        for (const lim of estimate.completeness.limitations) {
          limitations.push({ code: lim.code, message: lim.message, field: lim.field });
        }
        const confirmation = supplierConfirmationFromEstimate(estimate);
        if (confirmation) {
          limitations.push({
            code: 'supplier_confirmation_required',
            message:
              'One or more selected offers require supplier confirmation (from estimate availability)',
          });
        }

        if (budget.blocksHardBudget) {
          lastBlocking = [
            ...(budget.blocking ? [budget.blocking] : budget.limitations),
            ...estimate.completeness.missing,
          ];
          if (liveExtras.hotelObservation?.status === 'no_results') break;
          continue;
        }

        const missingInclusions = budget.limitations.filter((limitation) =>
          ['unpriced_budget_inclusion', 'missing_priced_inclusion'].includes(limitation.code),
        );
        const isComplete = estimate.completeness.isComplete && missingInclusions.length === 0;
        const responseEstimate =
          missingInclusions.length > 0
            ? {
                ...estimate,
                completeness: {
                  ...estimate.completeness,
                  isComplete: false,
                  hardBudgetEligible: false,
                  missing: [...estimate.completeness.missing, ...missingInclusions],
                },
              }
            : estimate;

        const response: PlannerGenerateResponse = {
          outcome: isComplete ? 'validated_complete' : 'validated_incomplete_estimate',
          destinationScope: normalized.destinationScope,
          datesEvaluated: [...args.datesTriedSoFar, checkIn],
          selectedCheckIn: checkIn,
          selectedCheckOut: checkOut,
          nights: normalized.nights,
          schedule: filled.schedule,
          selected: {
            destinationId,
            placeId: stay.placeId,
            accommodationUnitId: stay.unitId,
            stayOfferId: stay.offerId ?? undefined,
            experiences: experienceSelections,
          },
          estimate: responseEstimate as unknown as Record<string, unknown>,
          hardBudgetFit: budget.hardBudgetFit,
          limitations,
          blockingConstraints: [],
          versions: {
            templateVersion: PLANNER_TEMPLATE_VERSION,
            transferMatrixVersion: transferMatrixVersionFor(normalized.destinationScope),
            scoringVersion: PLANNER_SCORING_VERSION,
            calculationVersion: estimate.calculationVersion ?? ESTIMATE_CALCULATION_VERSION,
          },
          aiProviderCalls: 0,
          ...liveExtras,
          supplierConfirmationRequired:
            liveExtras.supplierConfirmationRequired === true || confirmation,
        };

        const totalMinor =
          responseEstimate.totals.groupTotalMinor ??
          responseEstimate.totals.groupSubtotalMinor ??
          Number.MAX_SAFE_INTEGER;

        attempts.push({
          checkIn,
          checkOut,
          response,
          preferenceScore: preferenceScoreForTrip(
            stay,
            filled.experiences,
            normalized.interestTags,
          ),
          totalMinor,
          stableKey: [
            checkIn,
            stay.placeId,
            stay.unitId,
            stay.offerId ?? '',
            ...filled.experiences.map((e) => `${e.experienceId}:${e.offerId}`),
          ].join('|'),
          complete: isComplete,
          hotelStatus: composed.hotelStatus,
          phaseMs: { hotelLookupMs, flightDiscoveryMs, sellerPricingMs },
        });

        // One priced attempt per hotel is enough for this date; move on.
        if (liveExtras.hotelObservation?.status === 'no_results') break;
        break;
      }
    }

    return { attempts, lastBlocking };
  }

  /**
   * Attach honesty flags + optional automatic hotel observation.
   * Live stay totals stay outside authoritative estimate line items unless the
   * live itinerary composer already embedded them in the estimate.
   */
  private async finalizeResponse(
    response: PlannerGenerateResponse,
    normalized: import('../domain/types').NormalizedPlannerRequest,
    allIn: boolean,
    liveItinerary = false,
    preview?: {
      principal?: AuthPrincipal;
      clientRequestKey?: string;
      request: PlannerGenerateRequest;
    },
  ): Promise<PlannerGenerateResponse> {
    const synthetic = response.syntheticPricing === true || allIn;
    const estimateComplete =
      response.estimate != null &&
      typeof response.estimate === 'object' &&
      (response.estimate as { completeness?: { isComplete?: boolean } }).completeness
        ?.isComplete === true;
    // Synthetic mock amounts must never claim a verified live fit.
    const liveBudgetVerified = liveItinerary
      ? estimateComplete && response.outcome === 'validated_complete' && !response.supplierConfirmationRequired
      : false;
    let next: PlannerGenerateResponse = {
      ...response,
      ...(synthetic || liveItinerary || response.outcome !== 'no_match'
        ? { liveBudgetVerified }
        : { liveBudgetVerified: null }),
    };
    if (synthetic) {
      next = { ...next, syntheticPricing: true };
    }
    if (liveItinerary) {
      next = { ...next, syntheticPricing: false };
      if (preview?.principal && next.selected && next.outcome !== 'no_match') {
        const issued = await this.previewIssuer.attachReadyPreview({
          principal: preview.principal,
          clientRequestKey: preview.clientRequestKey,
          plan: next,
          request: preview.request,
          inputFingerprint: fingerprintNormalizedRequest(normalized),
          mode: 'deterministic',
        });
        if (issued) {
          next = {
            ...next,
            previewToken: issued.previewToken,
            previewExpiresAt: issued.previewExpiresAt,
          };
        }
      }
      return next;
    }

    if (this.env.HOTEL_LIVE_QUOTES_ENABLED !== 'true' ||
        this.env.HOTEL_TRAVELER_QUOTES_ENABLED !== 'true') {
      return next;
    }
    if (next.outcome === 'no_match' && !next.selected?.placeId) {
      const observation = await this.hotelQuotes.observeForPlanner({ normalized });
      return { ...next, hotelObservation: toHotelObservation(observation) };
    }
    const observation = await this.hotelQuotes.observeForPlanner({
      normalized,
      selectedPlaceId: next.selected?.placeId,
    });
    return { ...next, hotelObservation: toHotelObservation(observation) };
  }

  private async selectionIsCurrent(
    destinationId: string,
    stay: StayCandidate,
    experiences: ExperienceCandidate[],
  ): Promise<boolean> {
    const [currentStays, currentExperiences] = await Promise.all([
      this.plannerRepo.listEligibleStayCandidates(destinationId, stay.unitId),
      this.plannerRepo.listEligibleExperienceCandidates(
        destinationId,
        experiences.map((experience) => experience.experienceId),
      ),
    ]);
    return currentStays.some((candidate) => isDeepStrictEqual(candidate, stay)) &&
      experiences.every((experience) =>
        currentExperiences.some((candidate) => isDeepStrictEqual(candidate, experience)),
      );
  }
}

function toHotelObservation(
  observation: HotelLiveSearchResult,
): NonNullable<PlannerGenerateResponse['hotelObservation']> {
  const best = observation.cheapestChecked;
  return {
    status: observation.status,
    hotelName: best?.hotelName ?? null,
    placeId: best?.placeId ?? null,
    checkIn: best?.checkIn ?? null,
    checkOut: best?.checkOut ?? null,
    amountMinor: best?.totalMinor ?? null,
    currency: 'USD',
    supplierConfirmationRequired: true,
    datesChecked: observation.datesChecked,
    possibleCheckInDates: observation.possibleCheckInDates,
    rangeCoverage: observation.rangeCoverage,
    selectionReason: observation.selectionReason,
  };
}

function compareRankedCandidates(a: RankedCandidate, b: RankedCandidate): number {
  // Higher preference first, then lower total, then stable key.
  if (b.preferenceScore !== a.preferenceScore) return b.preferenceScore - a.preferenceScore;
  if (a.totalMinor !== b.totalMinor) return a.totalMinor - b.totalMinor;
  return a.stableKey.localeCompare(b.stableKey);
}

function noMatch(args: {
  destinationScope?: PlannerDestinationScope;
  datesEvaluated: string[];
  limitations: PlannerLimitation[];
  blocking: PlannerLimitation[];
  aiProviderCalls: number;
}): PlannerGenerateResponse {
  const destinationScope = args.destinationScope ?? 'phuket';
  return {
    outcome: 'no_match',
    destinationScope,
    datesEvaluated: args.datesEvaluated,
    estimate: null,
    hardBudgetFit: false,
    supplierConfirmationRequired: false,
    limitations: args.limitations,
    blockingConstraints: args.blocking,
    versions: {
      templateVersion: PLANNER_TEMPLATE_VERSION,
      transferMatrixVersion: transferMatrixVersionFor(destinationScope),
      scoringVersion: PLANNER_SCORING_VERSION,
    },
    aiProviderCalls: args.aiProviderCalls,
  };
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Build unique-experience combos, then bounded offer swaps so an expired first
 * offer can yield to a valid second offer for the same experience.
 */
function buildExperienceOfferCombos(
  ranked: ExperienceCandidate[],
  needCount: number,
  maxCombos: number,
): ExperienceCandidate[][] {
  if (ranked.length === 0) return [[]];

  const primary: ExperienceCandidate[] = [];
  const seen = new Set<string>();
  for (const e of ranked) {
    if (seen.has(e.experienceId)) continue;
    seen.add(e.experienceId);
    primary.push(e);
    if (primary.length >= needCount) break;
  }

  const combos: ExperienceCandidate[][] = [primary];
  for (let slot = 0; slot < primary.length && combos.length < maxCombos; slot++) {
    const current = primary[slot]!;
    const alts = ranked.filter(
      (e) => e.experienceId === current.experienceId && e.offerId !== current.offerId,
    );
    for (const alt of alts) {
      combos.push(primary.map((e, idx) => (idx === slot ? alt : e)));
      if (combos.length >= maxCombos) break;
    }
  }

  // Rotate distinct experiences as additional combinations.
  const uniqueOrdered: ExperienceCandidate[] = [];
  const seenExp = new Set<string>();
  for (const e of ranked) {
    if (seenExp.has(e.experienceId)) continue;
    seenExp.add(e.experienceId);
    uniqueOrdered.push(e);
  }
  for (let i = 1; i < uniqueOrdered.length && combos.length < maxCombos; i++) {
    const rotated = [...uniqueOrdered.slice(i), ...uniqueOrdered.slice(0, i)].slice(0, needCount);
    const key = rotated.map((e) => `${e.experienceId}:${e.offerId}`).join(',');
    if (!combos.some((c) => c.map((e) => `${e.experienceId}:${e.offerId}`).join(',') === key)) {
      combos.push(rotated);
    }
  }

  return combos;
}
