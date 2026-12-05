import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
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
} from '../domain/ranking';
import { fillPhuketSingleBaseTemplate } from '../domain/templates/phuket-single-base.v1';
import type {
  ExperienceCandidate,
  PlannerGenerateRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
  StayCandidate,
} from '../domain/types';
import {
  PLANNER_SCORING_VERSION,
  PLANNER_TEMPLATE_VERSION,
  PLANNER_TRANSFER_MATRIX_VERSION,
} from '../domain/types';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { AllInBudgetService } from './all-in-budget.service';
import {
  HotelLiveQuotesService,
  type HotelLiveSearchResult,
} from './hotel-live-quotes.service';
import { ItineraryScheduleValidator } from './itinerary-schedule.validator';

const MAX_DATE_ATTEMPTS = 8;
const MAX_STAY_ALTS = 6;
const MAX_EXP_ALTS = 8;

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
    @Inject(HotelLiveQuotesService) private readonly hotelQuotes: HotelLiveQuotesService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  normalize(raw: PlannerGenerateRequest) {
    return normalizePlannerRequest(raw, {
      allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
    });
  }

  validateSchedule(input: Parameters<ItineraryScheduleValidator['validate']>[0]) {
    return this.scheduleValidator.validate(input);
  }

  async generate(
    raw: PlannerGenerateRequest,
    hooks: PlannerGenerateHooks = {},
  ): Promise<PlannerGenerateResponse> {
    const aiProviderCalls = 0;
    const allIn = this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED;
    const normalized = normalizePlannerRequest(raw, { allInMockBudget: allIn });
    const baseLimitations: PlannerLimitation[] = [...normalized.limitations];

    const hardBudgetBlockedByUnsupported =
      normalized.budgetKind === 'hard_cap' &&
      normalized.unsupportedInclusions.length > 0 &&
      normalized.budgetAmountMinor != null;

    if (hardBudgetBlockedByUnsupported) {
      return this.finalizeResponse(
        noMatch({
          datesEvaluated: [],
          limitations: baseLimitations,
          blocking: baseLimitations.filter((l) => l.code === 'hard_budget_unsupported_inclusions'),
          aiProviderCalls,
        }),
        normalized,
        allIn,
      );
    }

    const destinationId = await this.plannerRepo.resolvePhuketDestinationId();
    if (!destinationId) {
      return this.finalizeResponse(
        noMatch({
          datesEvaluated: [],
          limitations: baseLimitations,
          blocking: [
            {
              code: 'no_published_phuket_destination',
              message: 'No published Phuket destination with public ancestry is available',
            },
          ],
          aiProviderCalls,
        }),
        normalized,
        allIn,
      );
    }

    const stayRaw = await this.plannerRepo.listEligibleStayCandidates(destinationId);
    const expRaw = await this.plannerRepo.listEligibleExperienceCandidates(destinationId);

    const stayFiltered = filterStayCandidates(stayRaw, normalized);
    const expFiltered = filterExperienceCandidates(expRaw, normalized);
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
      return this.finalizeResponse(
        noMatch({
          datesEvaluated: [],
          limitations: baseLimitations,
          blocking:
            blocking.length > 0
              ? blocking
              : [
                  {
                    code: 'no_eligible_stay',
                    message: 'No eligible single-unit Phuket stay matched mandatory constraints',
                  },
                ],
          aiProviderCalls,
        }),
        normalized,
        allIn,
      );
    }

    const dateLimit = allIn
      ? normalized.candidateCheckIns.length
      : Math.min(MAX_DATE_ATTEMPTS, normalized.candidateCheckIns.length);
    const datesTried: string[] = [];
    let lastBlocking: PlannerLimitation[] = [];
    let firstIncomplete: RankedCandidate | undefined;
    const completeFits: RankedCandidate[] = [];
    const targetComplete: RankedCandidate[] = [];

    for (const checkIn of normalized.candidateCheckIns.slice(0, dateLimit)) {
      datesTried.push(checkIn);
      const checkOut = checkOutFrom(checkIn, normalized.nights);
      const rankedStays = cappedStayCandidates(
        rankStayCandidates(stayAccepted, normalized.interestTags),
      );

      for (const stay of rankedStays.slice(0, MAX_STAY_ALTS)) {
        const rankedExps = cappedExperienceCandidates(
          rankExperienceCandidates(expFiltered.accepted, normalized.interestTags, stay.areaSlug),
        );

        const experienceCombos = buildExperienceOfferCombos(
          rankedExps,
          Math.max(1, normalized.stopsPerDay * Math.min(normalized.nights, 3)),
          MAX_EXP_ALTS,
        );

        for (const combo of experienceCombos) {
          const filled = fillPhuketSingleBaseTemplate({
            checkIn,
            nights: normalized.nights,
            stay,
            experiencePicks: combo,
            stopsPerDay: normalized.stopsPerDay,
            transferMatrix: this.scheduleValidator.transferMatrix,
          });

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

          if (allIn) {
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
              ...(allIn ? estimate.completeness.missing : []),
            ];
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
            destinationScope: 'phuket',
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
            supplierConfirmationRequired: confirmation,
            limitations,
            blockingConstraints: [],
            versions: {
              templateVersion: PLANNER_TEMPLATE_VERSION,
              transferMatrixVersion: PLANNER_TRANSFER_MATRIX_VERSION,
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

          if (allIn) {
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
            continue;
          }

          // Legacy first-fit path.
          if (isComplete) {
            return this.finalizeResponse(response, normalized, allIn);
          }
          firstIncomplete ??= ranked;
        }
      }
    }

    if (allIn) {
      const pool =
        normalized.budgetKind === 'hard_cap' ? completeFits : targetComplete;
      if (pool.length > 0) {
        pool.sort(compareRankedCandidates);
        const winner = pool[0]!;
        if (!(await this.selectionIsCurrent(destinationId, winner.stay, winner.experiences))) {
          return this.finalizeResponse(
            noMatch({
              datesEvaluated: datesTried,
              limitations: baseLimitations.concat([
                { code: 'stale_eligibility', message: 'Selected inventory changed during generation' },
              ]),
              blocking: [
                { code: 'stale_eligibility', message: 'Selected inventory changed during generation' },
              ],
              aiProviderCalls,
            }),
            normalized,
            allIn,
          );
        }
        const cheapestTotal = Math.min(...pool.map((c) => c.totalMinor));
        const response: PlannerGenerateResponse = {
          ...winner.response,
          datesEvaluated: datesTried,
          selectionReason:
            winner.totalMinor === cheapestTotal ? 'Cheapest trip checked.' : undefined,
        };
        return this.finalizeResponse(response, normalized, allIn);
      }

      if (
        normalized.budgetKind !== 'hard_cap' &&
        firstIncomplete &&
        (await this.selectionIsCurrent(destinationId, firstIncomplete.stay, firstIncomplete.experiences))
      ) {
        return this.finalizeResponse(
          { ...firstIncomplete.response, datesEvaluated: datesTried },
          normalized,
          allIn,
        );
      }

      return this.finalizeResponse(
        noMatch({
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
        }),
        normalized,
        allIn,
      );
    }

    if (firstIncomplete) {
      const { response, stay, experiences } = firstIncomplete;
      if (await this.selectionIsCurrent(destinationId, stay, experiences)) {
        return this.finalizeResponse(
          { ...response, datesEvaluated: datesTried },
          normalized,
          allIn,
        );
      }
      lastBlocking = [{ code: 'stale_eligibility', message: 'Selected inventory changed during generation' }];
    }

    return this.finalizeResponse(
      noMatch({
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
      }),
      normalized,
      allIn,
    );
  }

  /**
   * Attach honesty flags + optional automatic hotel observation.
   * Live stay totals stay outside authoritative estimate line items.
   */
  private async finalizeResponse(
    response: PlannerGenerateResponse,
    normalized: import('../domain/types').NormalizedPlannerRequest,
    allIn: boolean,
  ): Promise<PlannerGenerateResponse> {
    const synthetic = response.syntheticPricing === true || allIn;
    // Mock flights/transfers (or missing live stack) must never claim a verified live fit.
    const liveBudgetVerified = false;
    let next: PlannerGenerateResponse = {
      ...response,
      ...(synthetic || response.outcome !== 'no_match'
        ? { liveBudgetVerified }
        : { liveBudgetVerified: null }),
    };
    if (synthetic) {
      next = { ...next, syntheticPricing: true };
    }

    if (this.env.HOTEL_LIVE_QUOTES_ENABLED !== 'true' ||
        this.env.HOTEL_TRAVELER_QUOTES_ENABLED !== 'true') {
      return next;
    }
    if (next.outcome === 'no_match' && !next.selected?.placeId) {
      // Still report catalog coverage for flexible/fixed requests when party is supported.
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
  datesEvaluated: string[];
  limitations: PlannerLimitation[];
  blocking: PlannerLimitation[];
  aiProviderCalls: number;
}): PlannerGenerateResponse {
  return {
    outcome: 'no_match',
    destinationScope: 'phuket',
    datesEvaluated: args.datesEvaluated,
    estimate: null,
    hardBudgetFit: false,
    supplierConfirmationRequired: false,
    limitations: args.limitations,
    blockingConstraints: args.blocking,
    versions: {
      templateVersion: PLANNER_TEMPLATE_VERSION,
      transferMatrixVersion: PLANNER_TRANSFER_MATRIX_VERSION,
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
