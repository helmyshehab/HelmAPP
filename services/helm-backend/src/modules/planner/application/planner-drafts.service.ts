import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import type { EstimateResult } from '../../pricing/domain/estimate-types';
import {
  boundStayOfferAlternatives,
  filterExperienceCandidates,
  filterStayCandidates,
} from '../domain/hard-filters';
import { checkOutFrom, normalizePlannerRequest } from '../domain/normalize';
import { plannerEstimateLineSchema } from '../domain/planner-draft-content';
import {
  cappedExperienceCandidates,
  cappedStayCandidates,
  rankExperienceCandidates,
  rankStayCandidates,
} from '../domain/ranking';
import { fillPhuketSingleBaseTemplate } from '../domain/templates/phuket-single-base.v1';
import type {
  ExperienceCandidate,
  PlannerGenerateRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
  PlannerScheduleStop,
  PlannerSelectedInventory,
  StayCandidate,
} from '../domain/types';
import { PlannerDraftsRepository, type PlannerDraftRow } from '../infrastructure/planner-drafts.repository';
import {
  PlannerPreviewRepository,
  type PlannerPreviewRow,
} from '../infrastructure/planner-preview.repository';
import { PlannerQuotaRepository } from '../infrastructure/planner-quota.repository';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { ItineraryScheduleValidator } from './itinerary-schedule.validator';
import { PlannerAssemblyService } from './planner-assembly.service';

const DRAFT_REFRESH_PREVIEW_KIND = 'draft_refresh_v1' as const;

export type PhuketPlannerConstraintsV1 = {
  kind: 'phuket_planner_v1';
  version: 1;
  saveFingerprint: string;
  mode: 'personalized' | 'deterministic_fallback' | 'deterministic';
  selectedCheckIn: string;
  selectedCheckOut: string;
  nights: number;
  request: PlannerGenerateRequest;
  schedule: PlannerScheduleStop[];
  selected: PlannerSelectedInventory;
  limitations: PlannerLimitation[];
  estimateSummary: Record<string, unknown> | null;
  plannerVersions: Record<string, unknown>;
  answers: Record<string, unknown>;
  planning?: Record<string, unknown> | null;
};

export type PlannerDraftView = {
  draft: PlannerDraftRow;
  /** Traveler-facing Phuket planner snapshot (kind phuket_planner_v1). */
  content: Record<string, unknown> | null;
  itinerary: Awaited<ReturnType<PlannerDraftsRepository['getItineraryForOwner']>>;
  estimateSummary: Record<string, unknown> | null;
  refreshNeeded: boolean;
  planVersion: number;
  schedule?: PlannerScheduleStop[];
  selected?: PlannerSelectedInventory;
  limitations?: PlannerLimitation[];
};

export type PlannerDraftMutationResponse = PlannerDraftView & {
  conflict?: boolean;
  /** Signed minor-unit delta vs the draft estimate before this mutation (display currency). */
  estimateDeltaGroupTotalMinor?: number | null;
  previousGroupTotalMinor?: number | null;
  nextGroupTotalMinor?: number | null;
};

/** Fresh revalidation for an unchanged draft — does not mutate the saved row. */
export type PlannerDraftRefreshPreview = {
  draftId: string;
  basePlanVersion: number;
  previewToken: string;
  previewExpiresAt: string;
  content: Record<string, unknown>;
  estimateSummary: Record<string, unknown> | null;
  schedule: PlannerScheduleStop[];
  selected: PlannerSelectedInventory;
  limitations: PlannerLimitation[];
};

@Injectable()
export class PlannerDraftsService {
  constructor(
    @Inject(PlannerDraftsRepository) private readonly drafts: PlannerDraftsRepository,
    @Inject(PlannerPreviewRepository) private readonly previews: PlannerPreviewRepository,
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(PlannerAssemblyService) private readonly assembly: PlannerAssemblyService,
    @Inject(ItineraryScheduleValidator) private readonly scheduleValidator: ItineraryScheduleValidator,
    @Inject(PlannerQuotaRepository) private readonly quotas: PlannerQuotaRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  get(principal: AuthPrincipal, draftId: string): Promise<PlannerDraftView> {
    return this.getPlannerDraft(principal, draftId);
  }

  async saveFromPreview(
    principal: AuthPrincipal,
    args: {
      previewToken: string;
      clientRequestKey?: string;
      expected?: Record<string, unknown>;
      title?: string;
    },
  ): Promise<PlannerDraftView> {
    const liveItinerary =
      this.env.PLANNER_DETERMINISTIC_ENABLED &&
      this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
      this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true';
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED && !liveItinerary) {
      throw AppException.notFound('Personalized planner is not enabled');
    }

    const tokenHash = createHash('sha256').update(args.previewToken).digest('hex');
    const preview = await this.previews.getValidForOwner(principal.userId, tokenHash);
    if (!preview) {
      throw AppException.notFound('Planner preview not found or expired');
    }

    if (preview.payload.kind === DRAFT_REFRESH_PREVIEW_KIND) {
      throw AppException.validation('Accept this refresh on the original planner draft');
    }

    // Consumed preview → return the linked draft even if inventory drifted afterward.
    if (preview.consumedAt) {
      const existing = await this.drafts.findByPreviewSessionId(principal.userId, preview.id);
      if (existing) return this.buildDraftView(principal, existing.id, existing);
      throw AppException.conflict('Planner preview was already consumed');
    }

    const payload = preview.payload;
    const plan = payload.plan as PlannerGenerateResponse | undefined;
    const request = payload.request as PlannerGenerateRequest | undefined;
    const mode = (payload.mode as PhuketPlannerConstraintsV1['mode']) ?? 'personalized';
    if (!plan?.selected || !plan.schedule || !plan.selectedCheckIn || !request) {
      throw AppException.validation('Preview payload is missing a savable planner plan');
    }
    if (plan.outcome === 'no_match') {
      throw AppException.validation('Cannot save a planner preview with no matching itinerary');
    }

    // Thailand combo previews already composed open-jaw + dual-city schedules.
    // Persist without single-city reassembly (fail closed if estimate missing).
    if (request.segments && request.segments.length > 0) {
      return this.saveThailandComboFromPreview(principal, args, preview, plan, request, mode);
    }

    const normalized = normalizePlannerRequest(request, {
      allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
      liveItineraryPilot:
        this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
        this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true',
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
      throw AppException.conflict(
        'Inventory changed since preview; refresh and accept the updated plan before saving',
      );
    }
    const expIds = plan.selected.experiences.map((e) => e.experienceId);
    const expCandidates = await this.plannerRepo.listEligibleExperienceCandidates(
      destinationId,
      expIds,
    );
    const experiences: ExperienceCandidate[] = [];
    const eligibleExperiences = filterExperienceCandidates(expCandidates, normalized).accepted;
    for (const selected of plan.selected.experiences) {
      const match = eligibleExperiences.find(
        (c) => c.experienceId === selected.experienceId && c.offerId === selected.offerId,
      );
      if (!match) {
        throw AppException.conflict(
          'Inventory changed since preview; refresh and accept the updated plan before saving',
        );
      }
      experiences.push(match);
    }

    const reuseEvidence = providerEvidenceFromEstimate(plan.estimate);
    const assembled = await this.assembly.assembleWithSchedule({
      destinationId,
      normalized,
      checkIn: plan.selectedCheckIn,
      stay,
      schedule: plan.schedule,
      experiences,
      baseLimitations: plan.limitations ?? [],
      reuseEvidence,
    });
    if (assembled.response.outcome === 'no_match' || !assembled.estimate || !assembled.response.selected) {
      throw AppException.conflict(
        'Pricing or availability changed since preview; refresh and accept the updated plan before saving',
      );
    }

    const reviewed = plan.estimate as EstimateResult | null | undefined;
    if (
      !reviewed ||
      !isDeepStrictEqual(jsonValue(stripVolatileEstimate(reviewed)), jsonValue(stripVolatileEstimate(assembled.estimate))) ||
      !isDeepStrictEqual(jsonValue(reviewed.totals), jsonValue(assembled.estimate.totals)) ||
      !isDeepStrictEqual(jsonValue(reviewed.lineItems), jsonValue(assembled.estimate.lineItems)) ||
      !isDeepStrictEqual(jsonValue(reviewed.availability), jsonValue(assembled.estimate.availability))
    ) {
      throw AppException.conflict(
        'Pricing changed since preview; refresh and accept the updated plan before saving',
      );
    }

    const plannerSource: 'phuket_deterministic' | 'phuket_personalized' =
      mode === 'personalized' ? 'phuket_personalized' : 'phuket_deterministic';

    const constraints: Record<string, unknown> = {
      phuket: buildPhuketConstraints({
        saveFingerprint: preview.requestFingerprint,
        mode,
        request,
        plan: assembled.response,
        estimateSummary: publicEstimateSummary(
          assembled.estimate,
          assembled.response.hardBudgetFit,
          assembled.response.supplierConfirmationRequired,
          estimateHonestyFromPlan(assembled.response),
        ),
        planning: (payload.planning as Record<string, unknown> | null) ?? null,
      }),
    };

    const row = await this.drafts.saveFromPreview({
      userId: principal.userId,
      clientRequestKey: args.clientRequestKey,
      requestFingerprint: preview.requestFingerprint,
      destinationId,
      plannerSource,
      title: args.title,
      selectedCheckIn: assembled.checkIn,
      selectedCheckOut: assembled.checkOut,
      plannerVersions: assembled.response.versions,
      constraints,
      estimate: {
        calculationVersion: assembled.estimate.calculationVersion,
        commercialSettingsId: assembled.estimate.commercialSettingsId,
        fxReferenceId: assembled.estimate.fxReferenceId,
        displayCurrency: assembled.estimate.displayCurrency,
        normalizedInputs: assembled.estimate.normalizedInputs as unknown as Record<string, unknown>,
        selectedInventory: assembled.estimate.selectedInventory,
        rateVersions: assembled.estimate.rateVersions,
        lineItems: assembled.estimate.lineItems,
        totals: assembled.estimate.totals as unknown as Record<string, unknown>,
        completeness: assembled.estimate.completeness as unknown as Record<string, unknown>,
        availability: assembled.estimate.availability as unknown as Record<string, unknown>,
        quoteExpiresAt: assembled.estimate.quoteExpiresAt,
        isComplete: assembled.estimate.completeness.isComplete,
        hardBudgetEligible: assembled.estimate.completeness.hardBudgetEligible,
        createdBy: principal.userId,
      },
      schedule: assembled.response.schedule ?? [],
      previewTokenHash: tokenHash,
    });

    return this.buildDraftView(principal, row.id, row);
  }

  private async saveThailandComboFromPreview(
    principal: AuthPrincipal,
    args: {
      previewToken: string;
      clientRequestKey?: string;
      expected?: Record<string, unknown>;
      title?: string;
    },
    preview: PlannerPreviewRow,
    plan: PlannerGenerateResponse,
    request: PlannerGenerateRequest,
    mode: PhuketPlannerConstraintsV1['mode'],
  ): Promise<PlannerDraftView> {
    const estimate = plan.estimate as EstimateResult | null | undefined;
    if (!estimate || !plan.selected) {
      throw AppException.validation('Thailand combo preview is missing a priced estimate');
    }
    const liveCombo = estimate.calculationVersion === 'thailand-live-combo-v1';
    if (liveCombo && (!estimate.quoteExpiresAt || Date.parse(estimate.quoteExpiresAt) <= Date.now())) {
      throw AppException.conflict('The live Thailand quote expired. Search again for current prices.');
    }
    const tokenHash = createHash('sha256').update(args.previewToken).digest('hex');
    const checkIn = plan.selectedCheckIn!;
    const checkOut =
      plan.selectedCheckOut ?? checkOutFrom(checkIn, plan.nights ?? request.nights ?? 1);
    const constraints: Record<string, unknown> = {
      phuket: buildPhuketConstraints({
        saveFingerprint: preview.requestFingerprint,
        mode,
        request,
        plan,
        estimateSummary: publicEstimateSummary(
          estimate,
          plan.hardBudgetFit,
          plan.supplierConfirmationRequired,
          estimateHonestyFromPlan(plan),
        ),
        planning: null,
      }),
      thailandCombo: {
        kind: 'thailand_combo_v1',
        order: ['bangkok', 'phuket'],
        segments: request.segments,
        ...(liveCombo ? { quoteExpiresAt: estimate.quoteExpiresAt } : {}),
      },
    };
    const row = await this.drafts.saveFromPreview({
      userId: principal.userId,
      clientRequestKey: args.clientRequestKey,
      requestFingerprint: preview.requestFingerprint,
      destinationId: plan.selected.destinationId,
      plannerSource: 'phuket_deterministic',
      title: args.title ?? 'Bangkok → Phuket trip',
      selectedCheckIn: checkIn,
      selectedCheckOut: checkOut,
      plannerVersions: plan.versions,
      constraints,
      estimate: {
        calculationVersion: estimate.calculationVersion,
        commercialSettingsId: estimate.commercialSettingsId,
        fxReferenceId: estimate.fxReferenceId,
        displayCurrency: estimate.displayCurrency,
        normalizedInputs: estimate.normalizedInputs as unknown as Record<string, unknown>,
        selectedInventory: estimate.selectedInventory,
        rateVersions: estimate.rateVersions,
        lineItems: estimate.lineItems,
        totals: estimate.totals as unknown as Record<string, unknown>,
        completeness: estimate.completeness as unknown as Record<string, unknown>,
        availability: estimate.availability as unknown as Record<string, unknown>,
        quoteExpiresAt: estimate.quoteExpiresAt,
        isComplete: estimate.completeness.isComplete,
        hardBudgetEligible: estimate.completeness.hardBudgetEligible,
        createdBy: principal.userId,
      },
      schedule: plan.schedule ?? [],
      previewTokenHash: tokenHash,
    });
    return this.buildDraftView(principal, row.id, row);
  }

  async getPlannerDraft(principal: AuthPrincipal, draftId: string): Promise<PlannerDraftView> {
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED && !this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Planner drafts are not enabled');
    }
    const row = await this.drafts.getForOwner(principal.userId, draftId);
    if (!row) throw AppException.notFound('Planner draft not found');
    return this.buildDraftView(principal, draftId, row);
  }

  async replaceStay(
    principal: AuthPrincipal,
    draftId: string,
    body: { expectedPlanVersion: number; unitId: string; offerId?: string },
  ): Promise<PlannerDraftMutationResponse> {
    return this.replaceInventory(principal, draftId, body.expectedPlanVersion, async (ctx) => {
      const stay = ctx.stayCandidates.find(
        (c) =>
          c.unitId === body.unitId &&
          (body.offerId == null ? true : c.offerId === body.offerId),
      );
      if (!stay) {
        throw AppException.validation('Replacement stay is not in the eligible shortlist');
      }
      return this.assembly.assemble({
        destinationId: ctx.destinationId,
        normalized: ctx.normalized,
        checkIn: ctx.checkIn,
        stay,
        experiences: ctx.selectedExperiences,
        baseLimitations: ctx.baseLimitations,
        generationMode: 'deterministic',
      });
    });
  }

  async replaceExperience(
    principal: AuthPrincipal,
    draftId: string,
    body: {
      expectedPlanVersion: number;
      experienceId: string;
      offerId: string;
      replaceExperienceId?: string;
    },
  ): Promise<PlannerDraftMutationResponse> {
    return this.replaceInventory(principal, draftId, body.expectedPlanVersion, async (ctx) => {
      const destinationId = ctx.destinationId;
      const expShortlist = cappedExperienceCandidates(
        rankExperienceCandidates(
          filterExperienceCandidates(
            await this.plannerRepo.listEligibleExperienceCandidates(destinationId),
            ctx.normalized,
          ).accepted,
          ctx.normalized.interestTags,
          ctx.stay.areaSlug,
        ),
      );
      const experience = expShortlist.find(
        (c) => c.experienceId === body.experienceId && c.offerId === body.offerId,
      );
      if (!experience) {
        throw AppException.validation('Replacement experience is not in the eligible shortlist');
      }

      const replaceTarget =
        body.replaceExperienceId ?? ctx.selectedExperiences[0]?.experienceId;
      if (
        replaceTarget &&
        !ctx.selectedExperiences.some((e) => e.experienceId === replaceTarget)
      ) {
        throw AppException.validation('Target experience is not part of this draft');
      }
      const experiences = ctx.selectedExperiences.map((e) =>
        e.experienceId === replaceTarget ? experience : e,
      );
      if (!experiences.some((e) => e.experienceId === experience.experienceId)) {
        experiences.push(experience);
      }

      return this.assembly.assemble({
        destinationId: ctx.destinationId,
        normalized: ctx.normalized,
        checkIn: ctx.checkIn,
        stay: ctx.stay,
        experiences,
        baseLimitations: ctx.baseLimitations,
        generationMode: 'deterministic',
      });
    });
  }

  async removeExperience(
    principal: AuthPrincipal,
    draftId: string,
    body: { expectedPlanVersion: number; experienceId: string },
  ): Promise<PlannerDraftMutationResponse> {
    return this.replaceInventory(principal, draftId, body.expectedPlanVersion, async (ctx) => {
      const remaining = ctx.selectedExperiences.filter((e) => e.experienceId !== body.experienceId);
      if (remaining.length === ctx.selectedExperiences.length) {
        throw AppException.validation('Experience is not part of this draft');
      }
      if (remaining.length === 0) {
        throw AppException.validation('Draft must keep at least one experience');
      }
      return this.assembly.assemble({
        destinationId: ctx.destinationId,
        normalized: ctx.normalized,
        checkIn: ctx.checkIn,
        stay: ctx.stay,
        experiences: remaining,
        baseLimitations: ctx.baseLimitations,
        generationMode: 'deterministic',
      });
    });
  }

  async regenerateDay(
    principal: AuthPrincipal,
    draftId: string,
    body: { expectedPlanVersion: number; dayNumber: number },
  ): Promise<PlannerDraftMutationResponse> {
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED) {
      throw AppException.notFound('Planner draft edits are not enabled');
    }

    const reservation = await this.quotas.reserve({
      userId: principal.userId,
      operation: 'day_regen',
      dailyLimit: this.env.PLANNER_QUOTA_DAY_REGEN_PER_DAY,
      metadata: { draftId, dayNumber: body.dayNumber },
    });
    if (!reservation) {
      throw AppException.validation('Planner day-regeneration daily quota exceeded');
    }

    try {
      const result = await this.replaceInventory(
        principal,
        draftId,
        body.expectedPlanVersion,
        async (ctx) => {
          const maxDay = Math.max(0, ...ctx.schedule.map((s) => s.dayNumber));
          if (body.dayNumber < 1 || body.dayNumber > maxDay) {
            throw AppException.validation('dayNumber is outside the saved itinerary');
          }
          const targetSlots = ctx.schedule.filter(
            (s) => s.role === 'experience' && s.dayNumber === body.dayNumber,
          );
          if (targetSlots.length === 0) {
            throw AppException.validation('Selected day has no experience to regenerate');
          }

          // Exclude experiences already on any day (including the target day) so
          // regeneration cannot no-op by re-selecting the same stop.
          const usedExperienceIds = new Set(
            ctx.schedule
              .filter((s) => s.role === 'experience')
              .map((s) => s.experienceId)
              .filter(Boolean) as string[],
          );
          const ranked = rankExperienceCandidates(
            ctx.experienceCandidates.filter((e) => !usedExperienceIds.has(e.experienceId)),
            ctx.normalized.interestTags,
            ctx.stay.areaSlug,
          );
          const distinct = new Map<string, ExperienceCandidate>();
          for (const candidate of ranked) {
            if (!distinct.has(candidate.experienceId)) {
              distinct.set(candidate.experienceId, candidate);
            }
          }
          const dayPicks = [...distinct.values()].slice(0, targetSlots.length);
          if (dayPicks.length !== targetSlots.length) {
            throw AppException.validation('No alternate experience available for this day');
          }

          // Preserve every other day exactly; rebuild only the requested day's slots.
          const preserved = ctx.schedule.filter((s) => s.dayNumber !== body.dayNumber);
          const filled = fillPhuketSingleBaseTemplate({
            checkIn: ctx.checkIn,
            nights: ctx.normalized.nights,
            stay: ctx.stay,
            experiencePicks: [],
            experiencePicksByDay: new Map([[body.dayNumber, dayPicks]]),
            stopsPerDay: ctx.normalized.stopsPerDay,
            transferMatrix: this.scheduleValidator.matrixFor(ctx.normalized.destinationScope),
          });
          const rebuiltDay = filled.schedule.filter((s) => s.dayNumber === body.dayNumber);
          for (const pick of dayPicks) {
            if (
              !rebuiltDay.some(
                (s) => s.role === 'experience' && s.experienceId === pick.experienceId,
              )
            ) {
              throw AppException.validation('Replacement did not land on the requested day');
            }
          }

          const finalSchedule = [...preserved, ...rebuiltDay].sort(
            (a, b) =>
              a.dayNumber - b.dayNumber ||
              a.startLocal.localeCompare(b.startLocal) ||
              a.role.localeCompare(b.role),
          );

          const experiencesForEstimate: ExperienceCandidate[] = [];
          const seen = new Set<string>();
          for (const stop of finalSchedule) {
            if (stop.role !== 'experience' || !stop.experienceId) continue;
            if (seen.has(stop.experienceId)) continue;
            seen.add(stop.experienceId);
            const match =
              dayPicks.find((e) => e.experienceId === stop.experienceId) ??
              ctx.selectedExperiences.find((e) => e.experienceId === stop.experienceId) ??
              ctx.experienceCandidates.find((e) => e.experienceId === stop.experienceId);
            if (match) experiencesForEstimate.push(match);
          }

          return this.assembly.assembleWithSchedule({
            destinationId: ctx.destinationId,
            normalized: ctx.normalized,
            checkIn: ctx.checkIn,
            stay: ctx.stay,
            schedule: finalSchedule,
            experiences: experiencesForEstimate,
            baseLimitations: ctx.baseLimitations,
          });
        },
      );

      await this.quotas.reconcile({
        reservationId: reservation.reservationId,
        status: result.conflict ? 'failed' : 'reconciled',
        metadata: { outcome: result.conflict ? 'version_conflict' : 'regenerated' },
      });

      return result;
    } catch (error) {
      await this.quotas.reconcile({
        reservationId: reservation.reservationId,
        status: 'failed',
        metadata: { outcome: 'exception' },
      });
      throw error;
    }
  }

  /**
   * Revalidate/reprice the saved schedule without mutating the draft.
   * Traveler must accept the returned preview before submit is allowed.
   */
  async previewRefresh(
    principal: AuthPrincipal,
    draftId: string,
    body: { expectedPlanVersion: number },
  ): Promise<PlannerDraftRefreshPreview> {
    const liveItinerary =
      this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
      this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true';
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED && !liveItinerary) {
      throw AppException.notFound('Planner draft edits are not enabled');
    }

    const row = await this.drafts.getForOwner(principal.userId, draftId);
    if (!row) throw AppException.notFound('Planner draft not found');
    const phuket = readPhuketConstraints(row.constraints);
    if (!phuket) throw AppException.validation('Draft is missing planner constraints');
    if (row.planVersion !== body.expectedPlanVersion) {
      throw AppException.conflict(
        'Planner draft changed since preview; refresh and accept the updated plan before submitting',
      );
    }

    const assembled = await this.reassembleSavedSchedule(row, phuket);
    if (assembled.response.outcome === 'no_match' || !assembled.estimate || !assembled.response.selected) {
      throw AppException.conflict(
        'Inventory or pricing changed; reopen the draft, accept the refreshed preview, then submit again',
      );
    }

    const estimateSummary = publicEstimateSummary(
      assembled.estimate,
      assembled.response.hardBudgetFit,
      assembled.response.supplierConfirmationRequired,
      estimateHonestyFromPlan(assembled.response),
    );
    const content = travelerContentFromAssembled({
      phuket,
      plan: assembled.response,
      estimateSummary,
    });

    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const previewDeadline = Date.now() + this.env.PLANNER_PREVIEW_TTL_SECONDS * 1000;
    const quoteDeadline = assembled.estimate.quoteExpiresAt
      ? Date.parse(assembled.estimate.quoteExpiresAt)
      : previewDeadline;
    const expiresAt = new Date(Math.min(previewDeadline, quoteDeadline)).toISOString();
    const fingerprint = createHash('sha256')
      .update(
        `draft-refresh:${draftId}:${body.expectedPlanVersion}:${assembled.estimate.totals.groupTotalMinor}:${randomUUID()}`,
      )
      .digest('hex');

    await this.previews.createReady({
      userId: principal.userId,
      tokenHash,
      expiresAt,
      requestFingerprint: fingerprint,
      payload: {
        kind: DRAFT_REFRESH_PREVIEW_KIND,
        draftId,
        basePlanVersion: body.expectedPlanVersion,
        plan: assembled.response,
        estimateSummary,
        estimate: assembled.estimate,
        checkIn: assembled.checkIn,
        checkOut: assembled.checkOut,
        mode: phuket.mode,
        saveFingerprint: phuket.saveFingerprint,
        request: phuket.request,
        planning: phuket.planning ?? null,
      },
    });

    return {
      draftId,
      basePlanVersion: body.expectedPlanVersion,
      previewToken: token,
      previewExpiresAt: expiresAt,
      content,
      estimateSummary,
      schedule: assembled.response.schedule ?? [],
      selected: assembled.response.selected,
      limitations: assembled.response.limitations ?? [],
    };
  }

  /**
   * Atomically commit a refresh preview onto the same draft and bump planVersion.
   * If the draft version or live quote drifted, require a new preview.
   */
  async acceptRefresh(
    principal: AuthPrincipal,
    draftId: string,
    body: { expectedPlanVersion: number; previewToken: string },
  ): Promise<PlannerDraftMutationResponse> {
    const liveItinerary =
      this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
      this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true';
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED && !liveItinerary) {
      throw AppException.notFound('Planner draft edits are not enabled');
    }
    if (!body.previewToken || body.previewToken.length < 32) {
      throw AppException.validation('preview token is required');
    }

    const tokenHash = createHash('sha256').update(body.previewToken).digest('hex');
    const preview = await this.previews.getValidForOwner(principal.userId, tokenHash);
    if (!preview || preview.consumedAt) {
      throw AppException.conflict(
        'Refresh preview expired or was already used; request a new preview',
      );
    }
    const payload = preview.payload;
    if (payload.kind !== DRAFT_REFRESH_PREVIEW_KIND || payload.draftId !== draftId) {
      throw AppException.validation('Refresh preview does not match this draft');
    }
    if (Number(payload.basePlanVersion) !== body.expectedPlanVersion) {
      throw AppException.conflict(
        'Refresh preview is stale; request a new preview before accepting',
      );
    }

    const row = await this.drafts.getForOwner(principal.userId, draftId);
    if (!row) throw AppException.notFound('Planner draft not found');
    const phuket = readPhuketConstraints(row.constraints);
    if (!phuket) throw AppException.validation('Draft is missing planner constraints');
    if (row.planVersion !== body.expectedPlanVersion) {
      throw AppException.conflict(
        'Planner draft changed since preview; refresh and accept the updated plan before submitting',
      );
    }

    const plan = payload.plan as PlannerGenerateResponse;
    const previewSummary = payload.estimateSummary as Record<string, unknown> | null;
    if (!plan?.selected || !plan.schedule) {
      throw AppException.validation('Refresh preview is missing a savable plan');
    }

    const reviewedEstimate = payload.estimate as EstimateResult | undefined;
    const live = await this.reassembleSavedSchedule(row, phuket);
    if (live.response.outcome === 'no_match' || !live.estimate || !reviewedEstimate) {
      throw AppException.conflict('Inventory or pricing changed; request a new preview before accepting');
    }

    // Recalculation renews the quote expiry. Compare the rest of the estimate
    // and persist the original reviewed quote with its original expiry.
    const quote = ({ quoteExpiresAt: _expires, ...estimate }: EstimateResult) => estimate;
    if (
      !isDeepStrictEqual(jsonValue(quote(live.estimate)), quote(reviewedEstimate)) ||
      !isDeepStrictEqual(jsonValue(live.response.schedule), plan.schedule) ||
      !isDeepStrictEqual(jsonValue(live.response.selected), plan.selected) ||
      !isDeepStrictEqual(jsonValue(live.response.limitations), plan.limitations) ||
      !isDeepStrictEqual(jsonValue(live.response.versions), plan.versions)
    ) {
      throw AppException.conflict('Quote changed since preview; request a new preview before accepting');
    }

    return this.commitAssembledUpdate({
      principal,
      draftId,
      expectedPlanVersion: body.expectedPlanVersion,
      row,
      phuket,
      assembled: { ...live, response: plan, estimate: reviewedEstimate },
      estimateSummary: previewSummary,
      refreshPreviewId: preview.id,
    });
  }

  private async reassembleSavedSchedule(
    row: PlannerDraftRow,
    phuket: PhuketPlannerConstraintsV1,
  ): Promise<Awaited<ReturnType<PlannerAssemblyService['assembleWithSchedule']>>> {
    if (row.constraints.thailandCombo) {
      throw AppException.conflict('Regenerate this two-city trip to update the itinerary.');
    }
    const ctx = await this.buildEditContext(row, phuket);
    const reuseEvidence = await this.loadProviderEvidence(row.estimateSnapshotId);
    return this.assembly.assembleWithSchedule({
      destinationId: ctx.destinationId,
      normalized: ctx.normalized,
      checkIn: ctx.checkIn,
      stay: ctx.stay,
      schedule: phuket.schedule,
      experiences: ctx.selectedExperiences,
      baseLimitations: ctx.baseLimitations,
      reuseEvidence,
    });
  }

  private async loadProviderEvidence(
    estimateSnapshotId: string | null,
  ): Promise<import('../domain/quotes/compose-live-pilot-estimate').LivePilotProviderEvidence | null> {
    if (!estimateSnapshotId) return null;
    const snap = await this.drafts.getEstimateSnapshotSelectedInventory(estimateSnapshotId);
    return providerEvidenceFromEstimate(
      snap ? ({ selectedInventory: snap } as EstimateResult) : null,
    );
  }

  private async replaceInventory(
    principal: AuthPrincipal,
    draftId: string,
    expectedPlanVersion: number,
    assemble: (ctx: EditContext) => ReturnType<PlannerAssemblyService['assemble']>,
  ): Promise<PlannerDraftMutationResponse> {
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED) {
      throw AppException.notFound('Planner draft edits are not enabled');
    }

    const row = await this.drafts.getForOwner(principal.userId, draftId);
    if (!row) throw AppException.notFound('Planner draft not found');
    const phuket = readPhuketConstraints(row.constraints);
    if (!phuket) throw AppException.validation('Draft is missing planner constraints');

    if (row.planVersion !== expectedPlanVersion) {
      const view = await this.buildDraftView(principal, draftId, row);
      return { ...view, conflict: true };
    }

    if (row.constraints.thailandCombo) {
      throw AppException.conflict('Regenerate this two-city trip to update the itinerary.');
    }
    const ctx = await this.buildEditContext(row, phuket);
    const previousGroupTotalMinor = readEstimateGroupTotalMinor(
      (phuket as { estimateSummary?: Record<string, unknown> | null }).estimateSummary,
    );
    const assembled = await assemble(ctx);
    if (assembled.response.outcome === 'no_match' || !assembled.estimate) {
      throw AppException.validation('Replaced selections failed validation or pricing');
    }

    const estimate = assembled.estimate;
    const nextGroupTotalMinor = Number(estimate.totals?.groupTotalMinor);
    const estimateSummary = publicEstimateSummary(
      estimate,
      assembled.response.hardBudgetFit,
      assembled.response.supplierConfirmationRequired,
      estimateHonestyFromPlan(assembled.response),
    );
    const committed = await this.commitAssembledUpdate({
      principal,
      draftId,
      expectedPlanVersion,
      row,
      phuket,
      assembled: {
        response: assembled.response,
        estimate,
        checkIn: assembled.checkIn,
        checkOut: assembled.checkOut,
        stay: assembled.stay,
        experiences: assembled.experiences,
      },
      estimateSummary,
    });
    if (committed.conflict) return committed;
    const prev = previousGroupTotalMinor;
    const next = Number.isFinite(nextGroupTotalMinor) ? nextGroupTotalMinor : null;
    return {
      ...committed,
      previousGroupTotalMinor: prev,
      nextGroupTotalMinor: next,
      estimateDeltaGroupTotalMinor:
        prev != null && next != null ? next - prev : null,
    };
  }

  private async commitAssembledUpdate(args: {
    principal: AuthPrincipal;
    draftId: string;
    expectedPlanVersion: number;
    row: PlannerDraftRow;
    phuket: PhuketPlannerConstraintsV1;
    assembled: {
      response: PlannerGenerateResponse;
      estimate: EstimateResult;
      checkIn: string;
      checkOut: string;
      stay: StayCandidate;
      experiences: ExperienceCandidate[];
    };
    estimateSummary: Record<string, unknown> | null;
    refreshPreviewId?: string;
  }): Promise<PlannerDraftMutationResponse> {
    const { principal, draftId, expectedPlanVersion, row, phuket, assembled, estimateSummary } =
      args;
    if (!assembled.response.selected) {
      throw AppException.validation('Assembled plan is missing selected inventory');
    }

    const nextConstraints: Record<string, unknown> = {
      ...row.constraints,
      phuket: buildPhuketConstraints({
        saveFingerprint: phuket.saveFingerprint,
        mode: phuket.mode,
        request: phuket.request,
        plan: assembled.response,
        estimateSummary,
        planning: phuket.planning ?? null,
      }),
    };

    const applied = await this.drafts.applyPlanUpdate({
      userId: principal.userId,
      draftId,
      expectedPlanVersion,
      constraints: nextConstraints,
      refreshPreviewId: args.refreshPreviewId,
      plannerVersions: assembled.response.versions,
      estimate: {
        calculationVersion: assembled.estimate.calculationVersion,
        commercialSettingsId: assembled.estimate.commercialSettingsId,
        fxReferenceId: assembled.estimate.fxReferenceId,
        displayCurrency: assembled.estimate.displayCurrency,
        normalizedInputs: assembled.estimate.normalizedInputs as unknown as Record<string, unknown>,
        selectedInventory: assembled.estimate.selectedInventory,
        rateVersions: assembled.estimate.rateVersions,
        lineItems: assembled.estimate.lineItems,
        totals: assembled.estimate.totals as unknown as Record<string, unknown>,
        completeness: assembled.estimate.completeness as unknown as Record<string, unknown>,
        availability: assembled.estimate.availability as unknown as Record<string, unknown>,
        quoteExpiresAt: assembled.estimate.quoteExpiresAt,
        isComplete: assembled.estimate.completeness.isComplete,
        hardBudgetEligible: assembled.estimate.completeness.hardBudgetEligible,
        createdBy: principal.userId,
      },
      selectedCheckIn: assembled.checkIn,
      selectedCheckOut: assembled.checkOut,
      schedule: assembled.response.schedule ?? [],
      selected: assembled.response.selected,
    });

    if (!applied.ok) {
      const view = await this.buildDraftView(principal, draftId, applied.current);
      return { ...view, conflict: true };
    }

    return this.buildDraftView(principal, draftId, applied.row);
  }

  private async buildEditContext(row: PlannerDraftRow, phuket: PhuketPlannerConstraintsV1): Promise<EditContext> {
    const normalized = normalizePlannerRequest(phuket.request, {
      allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
      liveItineraryPilot:
        this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
        this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true',
    });
    const destinationId = row.destinationId ?? phuket.selected.destinationId;
    const stayRaw = await this.plannerRepo.listEligibleStayCandidates(destinationId);
    const expRaw = await this.plannerRepo.listEligibleExperienceCandidates(destinationId);
    const stayFiltered = filterStayCandidates(stayRaw, normalized);
    const expFiltered = filterExperienceCandidates(expRaw, normalized);
    const baseLimitations = [...phuket.limitations, ...stayFiltered.limitations, ...expFiltered.limitations];
    const rankedStays = cappedStayCandidates(
      rankStayCandidates(boundStayOfferAlternatives(stayFiltered.accepted), normalized.interestTags),
    );
    const rankedExps = cappedExperienceCandidates(
      rankExperienceCandidates(expFiltered.accepted, normalized.interestTags, rankedStays.find((s) =>
        s.unitId === phuket.selected.accommodationUnitId &&
        (phuket.selected.stayOfferId == null || s.offerId === phuket.selected.stayOfferId),
      )?.areaSlug ?? null),
    );

    const stay = stayFiltered.accepted.find(
      (candidate) =>
        candidate.unitId === phuket.selected.accommodationUnitId &&
        candidate.offerId === (phuket.selected.stayOfferId ?? null),
    );
    if (!stay) {
      throw AppException.conflict(
        'Saved stay offer is no longer eligible; refresh and accept the updated plan',
      );
    }

    const experiences: ExperienceCandidate[] = [];
    for (const selected of phuket.selected.experiences) {
      const match = expFiltered.accepted.find(
        (e) => e.experienceId === selected.experienceId && e.offerId === selected.offerId,
      );
      if (!match) {
        throw AppException.conflict(
          'Saved experience offer is no longer eligible; refresh and accept the updated plan',
        );
      }
      experiences.push(match);
    }
    if (experiences.length === 0 && phuket.selected.experiences.length > 0) {
      throw AppException.conflict('Selected experiences are no longer eligible');
    }

    return {
      destinationId,
      normalized,
      checkIn: row.selectedCheckIn ?? phuket.selectedCheckIn,
      stay,
      selectedExperiences: experiences,
      experienceCandidates: rankedExps,
      stayCandidates: rankedStays,
      schedule: phuket.schedule,
      baseLimitations,
    };
  }

  private async buildDraftView(
    principal: AuthPrincipal,
    draftId: string,
    row?: PlannerDraftRow,
  ): Promise<PlannerDraftView> {
    const draft = row ?? (await this.drafts.getForOwner(principal.userId, draftId));
    if (!draft) throw AppException.notFound('Planner draft not found');
    const itinerary = await this.drafts.getItineraryForOwner(principal.userId, draftId);
    const phuket = readPhuketConstraints(draft.constraints);
    const refreshNeeded = await this.computeRefreshNeeded(draft, phuket);
    let estimateSummary = phuket?.estimateSummary ?? null;
    if (estimateSummary && !Array.isArray(estimateSummary.lineItems) && draft.estimateSnapshotId) {
      const savedLines = await this.drafts.getEstimateSnapshotLineItems(draft.estimateSnapshotId);
      estimateSummary = { ...estimateSummary, lineItems: publicEstimateLines(savedLines) };
    }
    const content = phuket
      ? ({
          kind: phuket.kind,
          version: phuket.version,
          mode: phuket.mode,
          selectedCheckIn: phuket.selectedCheckIn,
          selectedCheckOut: phuket.selectedCheckOut,
          nights: phuket.nights,
          schedule: phuket.schedule,
          selected: phuket.selected,
          estimateSummary,
          limitations: phuket.limitations,
          plannerVersions: phuket.plannerVersions,
          answers: phuket.answers,
        } as Record<string, unknown>)
      : null;
    return {
      draft,
      content,
      itinerary,
      estimateSummary,
      refreshNeeded,
      planVersion: draft.planVersion,
      schedule: phuket?.schedule,
      selected: phuket?.selected,
      limitations: phuket?.limitations,
    };
  }

  /** True when saved selections lost eligibility or offer ownership. */
  async computeRefreshNeeded(
    row: PlannerDraftRow,
    phuket: PhuketPlannerConstraintsV1 | null,
  ): Promise<boolean> {
    if (!phuket?.selected) return true;
    const combo = row.constraints.thailandCombo as { quoteExpiresAt?: string } | undefined;
    if (combo) {
      // Demo estimates are saved without a supplier quote expiration.
      if (combo.quoteExpiresAt === undefined && phuket.estimateSummary?.syntheticPricing === true) {
        return false;
      }
      const expires = Date.parse(combo.quoteExpiresAt ?? '');
      return !Number.isFinite(expires) || expires <= Date.now() + 60_000;
    }
    const destinationId = row.destinationId ?? phuket.selected.destinationId;
    const stayRaw = await this.plannerRepo.listEligibleStayCandidates(
      destinationId,
      phuket.selected.accommodationUnitId,
    );
    const stayOk = stayRaw.some((candidate) =>
      phuket.selected.stayOfferId
        ? candidate.offerId === phuket.selected.stayOfferId
        : candidate.unitId === phuket.selected.accommodationUnitId,
    );
    if (!stayOk) return true;

    for (const selectedExp of phuket.selected.experiences) {
      const expRaw = await this.plannerRepo.listEligibleExperienceCandidates(
        destinationId,
        [selectedExp.experienceId],
      );
      const match = expRaw.some(
        (candidate) =>
          candidate.experienceId === selectedExp.experienceId &&
          candidate.offerId === selectedExp.offerId,
      );
      if (!match) return true;
    }
    return false;
  }

}


type EditContext = {
  destinationId: string;
  normalized: ReturnType<typeof normalizePlannerRequest>;
  checkIn: string;
  stay: StayCandidate;
  selectedExperiences: ExperienceCandidate[];
  experienceCandidates: ExperienceCandidate[];
  stayCandidates: StayCandidate[];
  schedule: PlannerScheduleStop[];
  baseLimitations: PlannerLimitation[];
};

function readPhuketConstraints(constraints: Record<string, unknown>): PhuketPlannerConstraintsV1 | null {
  const phuket = constraints.phuket;
  if (!phuket || typeof phuket !== 'object' || Array.isArray(phuket)) return null;
  const p = phuket as Record<string, unknown>;
  if (p.kind !== 'phuket_planner_v1') return null;
  return p as unknown as PhuketPlannerConstraintsV1;
}

function buildPhuketConstraints(args: {
  saveFingerprint: string;
  mode: PhuketPlannerConstraintsV1['mode'];
  request: PlannerGenerateRequest;
  plan: PlannerGenerateResponse;
  estimateSummary: Record<string, unknown> | null;
  planning: Record<string, unknown> | null;
}): PhuketPlannerConstraintsV1 {
  const checkIn = args.plan.selectedCheckIn!;
  const checkOut =
    args.plan.selectedCheckOut ??
    checkOutFrom(checkIn, args.plan.nights ?? args.request.nights ?? 1);
  const nights = args.plan.nights ?? args.request.nights ?? 1;
  return {
    kind: 'phuket_planner_v1',
    version: 1,
    saveFingerprint: args.saveFingerprint,
    mode: args.mode,
    selectedCheckIn: checkIn,
    selectedCheckOut: checkOut,
    nights,
    request: args.request,
    schedule: args.plan.schedule ?? [],
    selected: args.plan.selected!,
    limitations: args.plan.limitations ?? [],
    estimateSummary: args.estimateSummary,
    plannerVersions: {
      ...args.plan.versions,
      planningContractVersion:
        (args.planning?.contractVersion as string | undefined) ?? undefined,
    },
    answers: {
      destination: 'phuket',
      adults: args.request.adults,
      childrenAges: args.request.childrenAges,
      interests: args.request.interests,
      pace: args.request.pace,
      budgetCurrency: args.request.budgetCurrency,
      budgetAmountMinor: args.request.budgetAmountMinor ?? null,
      budgetKind: args.request.budgetKind,
      budgetInclusions: args.request.budgetInclusions,
      departureAirportCode: args.request.departureAirportCode,
    },
    planning: args.planning,
  };
}

function estimateHonestyFromPlan(plan: {
  syntheticPricing?: boolean;
  liveBudgetVerified?: boolean | null;
  allInQuoteVersion?: string;
}) {
  return {
    syntheticPricing: plan.syntheticPricing,
    liveBudgetVerified:
      plan.liveBudgetVerified !== undefined
        ? plan.liveBudgetVerified
        : plan.syntheticPricing === true
          ? false
          : undefined,
    allInQuoteVersion: plan.allInQuoteVersion,
  };
}

/** Traveler-visible estimate fields only — no private rate rows. */
export function publicEstimateSummary(
  estimate: EstimateResult | null | undefined,
  hardBudgetFit: boolean | null = null,
  supplierConfirmationRequired = false,
  honesty: {
    syntheticPricing?: boolean;
    liveBudgetVerified?: boolean | null;
    allInQuoteVersion?: string;
  } = {},
): Record<string, unknown> | null {
  if (!estimate) return null;
  return {
    currency: estimate.displayCurrency ?? estimate.totals.currency ?? 'EGP',
    groupTotalMinor: estimate.totals.groupTotalMinor ?? null,
    groupSubtotalMinor: estimate.totals.groupSubtotalMinor ?? null,
    isComplete: estimate.completeness.isComplete,
    hardBudgetEligible: estimate.completeness.hardBudgetEligible,
    hardBudgetFit,
    supplierConfirmationRequired,
    missingCodes: (estimate.completeness.missing ?? []).map((m) => m.code),
    inclusionNotes: [],
    lineItems: publicEstimateLines(estimate.lineItems),
    hotels: (estimate as EstimateResult & { hotels?: unknown }).hotels,
    ...(honesty.syntheticPricing === true ? { syntheticPricing: true } : {}),
    ...(honesty.liveBudgetVerified !== undefined
      ? { liveBudgetVerified: honesty.liveBudgetVerified }
      : {}),
    ...(honesty.allInQuoteVersion
      ? { allInQuoteVersion: honesty.allInQuoteVersion }
      : {}),
  };
}

function publicEstimateLines(lines: readonly unknown[]) {
  return lines.flatMap((line) => {
    const parsed = plannerEstimateLineSchema.safeParse(line);
    return parsed.success ? [parsed.data] : [];
  });
}

function travelerContentFromAssembled(args: {
  phuket: PhuketPlannerConstraintsV1;
  plan: PlannerGenerateResponse;
  estimateSummary: Record<string, unknown> | null;
}): Record<string, unknown> {
  const built = buildPhuketConstraints({
    saveFingerprint: args.phuket.saveFingerprint,
    mode: args.phuket.mode,
    request: args.phuket.request,
    plan: args.plan,
    estimateSummary: args.estimateSummary,
    planning: args.phuket.planning ?? null,
  });
  return {
    kind: built.kind,
    version: built.version,
    mode: built.mode,
    selectedCheckIn: built.selectedCheckIn,
    selectedCheckOut: built.selectedCheckOut,
    nights: built.nights,
    schedule: built.schedule,
    selected: built.selected,
    estimateSummary: built.estimateSummary,
    limitations: built.limitations,
    plannerVersions: built.plannerVersions,
    answers: built.answers,
  };
}
function jsonValue(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function providerEvidenceFromEstimate(
  estimate: EstimateResult | Record<string, unknown> | null | undefined,
): import('../domain/quotes/compose-live-pilot-estimate').LivePilotProviderEvidence | null {
  if (!estimate || typeof estimate !== 'object') return null;
  const inventory = (estimate as EstimateResult).selectedInventory as
    | { providerEvidence?: import('../domain/quotes/compose-live-pilot-estimate').LivePilotProviderEvidence }
    | undefined;
  return inventory?.providerEvidence ?? null;
}

/** Quote expiry / evidence timestamps renew on reprice — ignore when comparing accepted totals. */
function stripVolatileEstimate(estimate: EstimateResult): Omit<EstimateResult, 'quoteExpiresAt'> & {
  quoteExpiresAt?: undefined;
  selectedInventory: Record<string, unknown>;
} {
  const { quoteExpiresAt: _expires, selectedInventory, ...rest } = estimate;
  const inventory = { ...(selectedInventory as Record<string, unknown>) };
  if (inventory.providerEvidence && typeof inventory.providerEvidence === 'object') {
    const evidence = { ...(inventory.providerEvidence as Record<string, unknown>) };
    delete evidence.fetchedAt;
    delete evidence.expiresAt;
    inventory.providerEvidence = evidence;
  }
  return { ...rest, selectedInventory: inventory };
}

function readEstimateGroupTotalMinor(summary: Record<string, unknown> | null | undefined): number | null {
  if (!summary) return null;
  const direct = summary.groupTotalMinor;
  if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
  const totals = summary.totals;
  if (totals && typeof totals === 'object' && totals !== null) {
    const nested = (totals as Record<string, unknown>).groupTotalMinor;
    if (typeof nested === 'number' && Number.isFinite(nested)) return nested;
  }
  return null;
}
