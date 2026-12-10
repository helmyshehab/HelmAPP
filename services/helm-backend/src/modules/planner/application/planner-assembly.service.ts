import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { EstimateService } from '../../pricing/application/estimate.service';
import {
  ESTIMATE_CALCULATION_VERSION,
  type EstimateResult,
} from '../../pricing/domain/estimate-types';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import { evaluateBudgetFit } from '../domain/budget-fit';
import { validateFlightWindows } from '../domain/flight-windows';
import { supplierConfirmationFromEstimate } from '../domain/hard-filters';
import { checkOutFrom } from '../domain/normalize';
import { fillPhuketSingleBaseTemplate } from '../domain/templates/phuket-single-base.v1';
import { applyFreeAttractionVisit } from '../domain/templates/place-free-attraction';
import { applyDailyDiningVisits, diningInterestTags } from '../domain/templates/place-nearest-cafe';
import type {
  ExperienceCandidate,
  NormalizedPlannerRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
  PlannerScheduleStop,
  StayCandidate,
} from '../domain/types';
import {
  PLANNER_SCORING_VERSION,
  PLANNER_TEMPLATE_VERSION,
} from '../domain/types';
import { transferMatrixVersionFor } from '../domain/transfers/destination-transfer-matrix';
import {
  type LivePilotProviderEvidence,
} from '../domain/quotes/compose-live-pilot-estimate';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { AllInBudgetService } from './all-in-budget.service';
import { ItineraryScheduleValidator } from './itinerary-schedule.validator';
import { LiveItineraryBudgetService } from './live-itinerary-budget.service';

export type AssembledPlan = {
  response: PlannerGenerateResponse;
  stay: StayCandidate;
  experiences: ExperienceCandidate[];
  estimate: EstimateResult | null;
  checkIn: string;
  checkOut: string;
};

/**
 * Shared validate → reload facts → reprice path used by deterministic generation,
 * AI personalization, and draft edits.
 */
@Injectable()
export class PlannerAssemblyService {
  constructor(
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(PricingRepository) private readonly pricing: PricingRepository,
    @Inject(EstimateService) private readonly estimates: EstimateService,
    @Inject(ItineraryScheduleValidator)
    private readonly scheduleValidator: ItineraryScheduleValidator,
    @Inject(AllInBudgetService) private readonly allInBudget: AllInBudgetService,
    @Inject(LiveItineraryBudgetService) private readonly liveItineraryBudget: LiveItineraryBudgetService,
  ) {}

  async assemble(args: {
    destinationId: string;
    normalized: NormalizedPlannerRequest;
    checkIn: string;
    stay: StayCandidate;
    experiences: ExperienceCandidate[];
    baseLimitations?: PlannerLimitation[];
    aiProviderCalls?: number;
    generationMode?: 'deterministic' | 'personalized' | 'deterministic_fallback';
    reuseEvidence?: LivePilotProviderEvidence | null;
  }): Promise<AssembledPlan> {
    const filled = fillPhuketSingleBaseTemplate({
      checkIn: args.checkIn,
      nights: args.normalized.nights,
      stay: args.stay,
      experiencePicks: args.experiences,
      stopsPerDay: args.normalized.stopsPerDay,
      transferMatrix: this.scheduleValidator.matrixFor(args.normalized.destinationScope),
    });
    return this.finalizeSchedule({
      destinationId: args.destinationId,
      normalized: args.normalized,
      checkIn: args.checkIn,
      stay: args.stay,
      schedule: filled.schedule,
      experiences: [
        ...filled.experiences,
        ...args.experiences.filter((experience) =>
          experience.fixedHotelPickup && !filled.experiences.includes(experience)),
      ],
      baseLimitations: args.baseLimitations ?? [],
      aiProviderCalls: args.aiProviderCalls ?? 0,
      reuseEvidence: args.reuseEvidence,
    });
  }

  /**
   * Validate and price an already-built schedule (day regen / submit revalidation).
   * Service dates are derived from the schedule day numbers — not rebuilt afterward.
   */
  async assembleWithSchedule(args: {
    destinationId: string;
    normalized: NormalizedPlannerRequest;
    checkIn: string;
    stay: StayCandidate;
    schedule: PlannerScheduleStop[];
    experiences: ExperienceCandidate[];
    baseLimitations?: PlannerLimitation[];
    aiProviderCalls?: number;
    reuseEvidence?: LivePilotProviderEvidence | null;
    deadlineAt?: number;
    signal?: AbortSignal;
  }): Promise<AssembledPlan> {
    return this.finalizeSchedule({
      destinationId: args.destinationId,
      normalized: args.normalized,
      checkIn: args.checkIn,
      stay: args.stay,
      schedule: args.schedule,
      experiences: args.experiences,
      baseLimitations: args.baseLimitations ?? [],
      aiProviderCalls: args.aiProviderCalls ?? 0,
      reuseEvidence: args.reuseEvidence,
      deadlineAt: args.deadlineAt,
      signal: args.signal,
    });
  }

  private async finalizeSchedule(args: {
    destinationId: string;
    normalized: NormalizedPlannerRequest;
    checkIn: string;
    stay: StayCandidate;
    schedule: PlannerScheduleStop[];
    experiences: ExperienceCandidate[];
    baseLimitations: PlannerLimitation[];
    aiProviderCalls: number;
    reuseEvidence?: LivePilotProviderEvidence | null;
    deadlineAt?: number;
    signal?: AbortSignal;
  }): Promise<AssembledPlan> {
    const {
      destinationId,
      normalized,
      checkIn,
      stay,
      schedule,
      experiences,
      baseLimitations,
      aiProviderCalls,
      reuseEvidence,
    } = args;
    const checkOut = checkOutFrom(checkIn, normalized.nights);
    const cafeContext = await this.plannerRepo.listCafeVisitContext(destinationId, [
      stay.placeId,
      ...experiences.map((experience) => experience.placeId),
    ]);
    const freeAttractions = await this.plannerRepo.listFreeAttractionVisits(destinationId);
    const stayPoint = cafeContext.places.find((place) => place.placeId === stay.placeId);
    const stayPlace = {
      placeId: stay.placeId,
      areaSlug: stay.areaSlug,
      latitude: stayPoint?.latitude ?? null,
      longitude: stayPoint?.longitude ?? null,
    };
    const transferMatrix = this.scheduleValidator.matrixFor(normalized.destinationScope);
    const withCafe = applyDailyDiningVisits({
      schedule,
      checkIn,
      nights: normalized.nights,
      stay: stayPlace,
      experiences,
      cafes: cafeContext.cafes,
      places: cafeContext.places,
      matrix: transferMatrix,
      interestTags: diningInterestTags(normalized),
      budgetKind: normalized.budgetKind,
    });
    const scheduled = applyFreeAttractionVisit({
      schedule: withCafe,
      nights: normalized.nights,
      stay: stayPlace,
      experiences,
      attractions: freeAttractions,
      places: cafeContext.places,
      matrix: transferMatrix,
    });

    const windows = new Map(experiences.map((e) => [e.experienceId, e.openingWindows] as const));
    const validated = this.scheduleValidator.validate({
      checkIn,
      checkOut,
      nights: normalized.nights,
      schedule: scheduled,
      stayAreaSlug: stay.areaSlug,
      experienceWindows: windows,
      experiences,
      stayPlaceId: stay.placeId,
      transferMatrix,
    });
    if (!validated.ok) {
      return {
        response: noMatch({
          destinationScope: normalized.destinationScope,
          datesEvaluated: [checkIn],
          limitations: [...baseLimitations, ...validated.limitations],
          blocking: validated.limitations,
          aiProviderCalls,
        }),
        stay,
        experiences,
        estimate: null,
        checkIn,
        checkOut,
      };
    }

    const stillStayOk = await this.pricing.isUnitMarketEligible(stay.unitId);
    if (!stillStayOk) {
      return blocked('stale_eligibility', 'Selected stay lost publication eligibility', {
        destinationId,
        normalized,
        checkIn,
        checkOut,
        stay,
        experiences,
        baseLimitations,
        aiProviderCalls,
      });
    }
    if (stay.offerId) {
      const offerOk = await this.pricing.isOfferMarketEligible(stay.offerId);
      if (!offerOk) {
        return blocked('stale_eligibility', 'Selected stay offer lost eligibility', {
          destinationId,
          normalized,
          checkIn,
          checkOut,
          stay,
          experiences,
          baseLimitations,
          aiProviderCalls,
        });
      }
    }

    const experienceById = new Map(experiences.map((e) => [e.experienceId, e] as const));
    const experienceSelections = scheduled
      .filter((s) => s.role === 'experience' && s.experienceId && s.offerId)
      .map((stop) => {
        const candidate = experienceById.get(stop.experienceId!);
        return {
          experienceId: stop.experienceId!,
          offerId: stop.offerId!,
          serviceDate: addDays(checkIn, stop.dayNumber - 1),
          placeId: candidate?.placeId ?? stop.placeId ?? stay.placeId,
        };
      });

    for (const sel of experienceSelections) {
      const expOk = await this.pricing.isExperienceMarketEligible(sel.experienceId);
      const offerOk = await this.pricing.isOfferMarketEligible(sel.offerId);
      if (!expOk || !offerOk) {
        return blocked('stale_eligibility', 'Selected experience lost eligibility', {
          destinationId,
          normalized,
          checkIn,
          checkOut,
          stay,
          experiences,
          baseLimitations,
          aiProviderCalls,
        });
      }
    }

    let estimate: EstimateResult;
    let allInQuoteVersion: string | undefined;
    let liveExtras: Partial<PlannerGenerateResponse> = {};
    if (normalized.liveItineraryPilot) {
      const composed = await this.liveItineraryBudget.compose({
        normalized,
        checkIn,
        checkOut,
        stay,
        experiences,
        experienceSelections,
        reuseEvidence: reuseEvidence ?? null,
        deadlineAt: args.deadlineAt,
        signal: args.signal,
      });
      estimate = composed.estimate;
      liveExtras = {
        liveItineraryQuoteVersion: composed.quoteVersion,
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
              quote: composed.flight
                ? (composed.flight as unknown as Record<string, unknown>)
                : null,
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
        syntheticPricing: false,
      };
    } else if (normalized.allInMockBudget) {
      const composed = await this.allInBudget.compose({
        normalized,
        checkIn,
        checkOut,
        stay,
        experiences,
      });
      const flightWindows = validateFlightWindows({
        nights: normalized.nights,
        schedule: scheduled,
        flight: composed.flightQuote,
        transfer: composed.transferQuote,
      });
      if (!flightWindows.ok) {
        return {
          response: noMatch({
            datesEvaluated: [checkIn],
            limitations: [...baseLimitations, ...flightWindows.limitations],
            blocking: flightWindows.limitations,
            aiProviderCalls,
          }),
          stay,
          experiences,
          estimate: null,
          checkIn,
          checkOut,
        };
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
        return blocked('pricing_rejected_combination', 'Estimate rejected the selected inventory', {
          destinationId,
          normalized,
          checkIn,
          checkOut,
          stay,
          experiences,
          baseLimitations,
          aiProviderCalls,
        });
      }
    }

    if (!(await this.selectionIsCurrent(destinationId, stay, experiences))) {
      return blocked('stale_eligibility', 'Selected inventory changed during generation', {
        destinationId,
        normalized,
        checkIn,
        checkOut,
        stay,
        experiences,
        baseLimitations,
        aiProviderCalls,
      });
    }

    const budget = evaluateBudgetFit({ normalized, estimate });
    const limitations: PlannerLimitation[] = [...baseLimitations, ...budget.limitations];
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
      return {
        response: noMatch({
          datesEvaluated: [checkIn],
          limitations,
          blocking: budget.blocking ? [budget.blocking] : budget.limitations,
          aiProviderCalls,
        }),
        stay,
        experiences,
        estimate,
        checkIn,
        checkOut,
      };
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

    return {
      response: {
        outcome: isComplete ? 'validated_complete' : 'validated_incomplete_estimate',
        destinationScope: normalized.destinationScope,
        datesEvaluated: [checkIn],
        selectedCheckIn: checkIn,
        selectedCheckOut: checkOut,
        nights: normalized.nights,
        schedule: scheduled,
        selected: {
          destinationId,
          placeId: stay.placeId,
          accommodationUnitId: stay.unitId,
          stayOfferId: stay.offerId ?? undefined,
          experiences: experienceSelections,
        },
        estimate: responseEstimate as unknown as Record<string, unknown>,
        hardBudgetFit: budget.hardBudgetFit,
        supplierConfirmationRequired: Boolean(confirmation || liveExtras.supplierConfirmationRequired),
        limitations,
        blockingConstraints: [],
        versions: {
          templateVersion: PLANNER_TEMPLATE_VERSION,
          transferMatrixVersion: transferMatrixVersionFor(normalized.destinationScope),
          scoringVersion: PLANNER_SCORING_VERSION,
          calculationVersion: estimate.calculationVersion ?? ESTIMATE_CALCULATION_VERSION,
        },
        aiProviderCalls,
        liveBudgetVerified: normalized.liveItineraryPilot ? isComplete : false,
        ...(allInQuoteVersion
          ? { allInQuoteVersion, syntheticPricing: true as const }
          : {}),
        ...liveExtras,
      },
      stay,
      experiences,
      estimate: responseEstimate,
      checkIn,
      checkOut,
    };
  }

  async selectionIsCurrent(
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
    const stayOk = currentStays.some(
      (candidate) =>
        candidate.unitId === stay.unitId &&
        (stay.offerId == null || candidate.offerId === stay.offerId),
    );
    const experiencesOk = experiences.every((experience) =>
      currentExperiences.some(
        (candidate) =>
          candidate.experienceId === experience.experienceId &&
          candidate.offerId === experience.offerId,
      ),
    );
    return stayOk && experiencesOk;
  }
}

function blocked(
  code: string,
  message: string,
  args: {
    destinationId: string;
    normalized: NormalizedPlannerRequest;
    checkIn: string;
    checkOut: string;
    stay: StayCandidate;
    experiences: ExperienceCandidate[];
    baseLimitations: PlannerLimitation[];
    aiProviderCalls: number;
  },
): AssembledPlan {
  const blocking = [{ code, message }];
  return {
    response: noMatch({
      destinationScope: args.normalized.destinationScope,
      datesEvaluated: [args.checkIn],
      limitations: [...args.baseLimitations, ...blocking],
      blocking,
      aiProviderCalls: args.aiProviderCalls,
    }),
    stay: args.stay,
    experiences: args.experiences,
    estimate: null,
    checkIn: args.checkIn,
    checkOut: args.checkOut,
  };
}

function noMatch(args: {
  destinationScope?: NormalizedPlannerRequest['destinationScope'];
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
