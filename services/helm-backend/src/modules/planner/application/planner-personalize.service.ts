import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { AI_PORT, type AiPort } from '../../../infrastructure/ports/ai.port';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { buildPlannerAliases, resolvePlanningSelection } from '../domain/aliases';
import {
  boundStayOfferAlternatives,
  filterExperienceCandidates,
  filterStayCandidates,
} from '../domain/hard-filters';
import { normalizePlannerRequest } from '../domain/normalize';
import { validateThailandComboSegments } from '../domain/thailand-combo';
import {
  PLANNING_CONTRACT_VERSION,
  PLANNING_MAX_REGENERATIONS,
  PLANNING_PROVIDER_TIMEOUT_MS,
  parsePlanningResult,
  type PlanningInput,
} from '../domain/planning-contract';
import {
  cappedExperienceCandidates,
  cappedStayCandidates,
  rankExperienceCandidates,
  rankStayCandidates,
} from '../domain/ranking';
import { PLANNER_TEMPLATE_VERSION } from '../domain/types';
import type {
  ExperienceCandidate,
  PlannerGenerateRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
  StayCandidate,
} from '../domain/types';
import { fingerprintNormalizedRequest } from '../domain/request-fingerprint';
import { PlannerQuotaRepository } from '../infrastructure/planner-quota.repository';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { PlannerPreviewRepository } from '../infrastructure/planner-preview.repository';
import { PlannerAssemblyService } from './planner-assembly.service';
import {
  PlannerCuratedItineraryService,
  type CuratedItineraryView,
} from './planner-curated-itinerary.service';
import { PlannerGenerateService } from './planner-generate.service';
import { recommendThailandMultiCity } from '../domain/thailand-multi-city-recommend';
import { PlannerThailandComboService } from './planner-thailand-combo.service';

export type PlannerPersonalizeResponse = PlannerGenerateResponse & {
  mode: 'personalized' | 'deterministic_fallback';
  previewToken?: string;
  previewExpiresAt?: string;
  curatedItinerary?: CuratedItineraryView | null;
  planning?: {
    contractVersion: string;
    reasonCodes: string[];
    provider: string;
    latencyMs: number;
    promptTokens: number;
    completionTokens: number;
    providerSpendUsd: number;
  };
  combo?: {
    order: ['bangkok', 'phuket'];
    domesticLeg: { from: 'BKK'; to: 'HKT' };
    domesticQuoteId: string;
    segmentOutcomes: Array<{ destination: 'bangkok' | 'phuket'; outcome: string; nights: number }>;
  };
};

@Injectable()
export class PlannerPersonalizeService {
  constructor(
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(PlannerGenerateService) private readonly deterministic: PlannerGenerateService,
    @Inject(PlannerAssemblyService) private readonly assembly: PlannerAssemblyService,
    @Inject(PlannerCuratedItineraryService)
    private readonly curatedItineraries: PlannerCuratedItineraryService,
    @Inject(ModuleRef) private readonly moduleRef: ModuleRef,
    @Inject(PlannerQuotaRepository) private readonly quotas: PlannerQuotaRepository,
    @Inject(PlannerPreviewRepository) private readonly previews: PlannerPreviewRepository,
    @Inject(AI_PORT) private readonly ai: AiPort,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async personalize(
    principal: AuthPrincipal,
    raw: PlannerGenerateRequest,
    opts: { clientRequestKey?: string } = {},
  ): Promise<PlannerPersonalizeResponse> {
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED) {
      throw AppException.notFound('Personalized planner is not enabled');
    }

    const comboRequest = expandHelpMeChooseToThailandCombo(raw);
    if (comboRequest.segments && comboRequest.segments.length > 0) {
      const thailandCombo = this.moduleRef.get(PlannerThailandComboService, { strict: false });
      const combo = validateThailandComboSegments(comboRequest.segments);
      const normalizedFingerprint = fingerprintNormalizedRequest(
        normalizePlannerRequest(
          { ...comboRequest, destination: 'bangkok', nights: combo.totalNights, segments: undefined },
          {
            allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
            liveItineraryPilot: false,
          },
        ),
      );
      const fingerprint = createHash('sha256').update(JSON.stringify([
        normalizedFingerprint, combo.segments, comboRequest.thailandComboChoice ?? 'base',
        this.env.PLANNER_THAILAND_LIVE_COMBO_ENABLED,
      ])).digest('hex');
      if (opts.clientRequestKey) {
        const claim = await this.previews.claimOrAwait({
          userId: principal.userId, clientRequestKey: opts.clientRequestKey, requestFingerprint: fingerprint,
        });
        if (claim.kind === 'replay') return this.replayPreview(claim.row, principal);
      }
      try {
        const comboPlan = await thailandCombo.assemble(comboRequest);
        return await this.attachPreview({ ...comboPlan, mode: 'deterministic_fallback' },
          principal, opts.clientRequestKey, comboPlan, comboRequest, fingerprint);
      } catch (error) {
        if (opts.clientRequestKey) {
          await this.previews.failClaim({ userId: principal.userId, clientRequestKey: opts.clientRequestKey });
        }
        throw error;
      }
    }

    const normalized = normalizePlannerRequest(raw, {
      allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
      liveItineraryPilot:
        this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
        this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true',
    });
    const baseLimitations: PlannerLimitation[] = [...normalized.limitations];
    const inputFingerprint = fingerprintNormalizedRequest(normalized);

    // Claim (user_id, clientRequestKey) before quota / AI so concurrent retries share one generation.
    if (opts.clientRequestKey) {
      const claim = await this.previews.claimOrAwait({
        userId: principal.userId,
        clientRequestKey: opts.clientRequestKey,
        requestFingerprint: inputFingerprint,
      });
      if (claim.kind === 'replay') {
        return this.replayPreview(claim.row, principal);
      }
    }

    try {
      return await this.generateClaimed(
        principal,
        raw,
        opts,
        normalized,
        baseLimitations,
        inputFingerprint,
      );
    } catch (error) {
      if (opts.clientRequestKey) {
        await this.previews.failClaim({
          userId: principal.userId,
          clientRequestKey: opts.clientRequestKey,
        });
      }
      throw error;
    }
  }

  private async generateClaimed(
    principal: AuthPrincipal,
    raw: PlannerGenerateRequest,
    opts: { clientRequestKey?: string },
    normalized: ReturnType<typeof normalizePlannerRequest>,
    baseLimitations: PlannerLimitation[],
    inputFingerprint: string,
  ): Promise<PlannerPersonalizeResponse> {
    const destinationId = await this.plannerRepo.resolveDestinationIdBySlug(
      normalized.destinationScope,
    );
    if (!destinationId) {
      return this.finishFallback(raw, baseLimitations, principal, opts.clientRequestKey, undefined, 0, inputFingerprint);
    }

    const stayRaw = await this.plannerRepo.listEligibleStayCandidates(destinationId);
    const expRaw = await this.plannerRepo.listEligibleExperienceCandidates(destinationId);
    const stayFiltered = filterStayCandidates(stayRaw, normalized);
    const expFiltered = filterExperienceCandidates(expRaw, normalized);
    baseLimitations.push(...stayFiltered.limitations, ...expFiltered.limitations);

    const stayAccepted = boundStayOfferAlternatives(stayFiltered.accepted);
    if (stayAccepted.length === 0) {
      return this.finishFallback(raw, baseLimitations, principal, opts.clientRequestKey, undefined, 0, inputFingerprint);
    }

    const checkIn = normalized.candidateCheckIns[0]!;
    const rankedStays = cappedStayCandidates(
      rankStayCandidates(stayAccepted, normalized.interestTags),
    );
    const staySeed = rankedStays[0]!;
    const rankedExps = cappedExperienceCandidates(
      rankExperienceCandidates(expFiltered.accepted, normalized.interestTags, staySeed.areaSlug),
    );
    const aliases = buildPlannerAliases(rankedStays, rankedExps);

    const planningInput: PlanningInput = {
      contractVersion: PLANNING_CONTRACT_VERSION,
      preferences: {
        interests: normalized.interests,
        pace: normalized.pace,
        nights: normalized.nights,
        adults: normalized.adults,
        childCount: normalized.childCount,
        budgetKind: normalized.budgetKind,
        budgetCurrency: normalized.budgetCurrency,
        budgetAmountMinor: normalized.budgetAmountMinor,
        restrictions: {
          dietary: normalized.restrictions.dietary,
          accessibility: normalized.restrictions.accessibility,
          safety: normalized.restrictions.safety,
          minAgeYears: normalized.restrictions.minAgeYears,
        },
      },
      skeleton: {
        checkInCandidates: normalized.candidateCheckIns.slice(0, 5),
        stopsPerDay: normalized.stopsPerDay,
        templateVersion: PLANNER_TEMPLATE_VERSION,
      },
      candidates: {
        stays: aliases.compactStays,
        experiences: aliases.compactExperiences,
      },
    };

    if (this.env.PLANNER_AI_KILL_SWITCH) {
      baseLimitations.push({
        code: 'ai_kill_switch',
        message: 'AI personalization disabled by kill switch; using deterministic fallback',
      });
      return this.finishFallback(raw, baseLimitations, principal, opts.clientRequestKey, undefined, 0, inputFingerprint);
    }

    const reservation = await this.quotas.reserve({
      userId: principal.userId,
      operation: 'full_generate',
      dailyLimit: this.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY,
      worstCaseCostUnits: 1 + PLANNING_MAX_REGENERATIONS,
      metadata: {
        destinationScope: normalized.destinationScope,
        contractVersion: PLANNING_CONTRACT_VERSION,
      },
    });
    if (!reservation) {
      throw AppException.validation('Personalized planner daily quota exceeded');
    }

    let aiCalls = 0;
    let adapterMeta: PlannerPersonalizeResponse['planning'];
    try {
      let selection = await this.callPlannerAi(planningInput);
      aiCalls += 1;
      adapterMeta = {
        contractVersion: PLANNING_CONTRACT_VERSION,
        reasonCodes: selection.result?.reasonCodes ?? [],
        provider: selection.provider,
        latencyMs: selection.latencyMs,
        promptTokens: selection.promptTokens,
        completionTokens: selection.completionTokens,
        providerSpendUsd: selection.providerSpendUsd,
      };

      if (selection.outcome !== 'ok' || !selection.result) {
        baseLimitations.push({
          code: `ai_${selection.outcome}`,
          message: selection.refusalCode
            ? `AI ${selection.outcome}: ${selection.refusalCode}`
            : `AI personalization ${selection.outcome}; attempting repair`,
        });
        // One bounded regeneration for timeout/invalid when still under regen budget.
        if (
          (selection.outcome === 'timeout' || selection.outcome === 'invalid') &&
          PLANNING_MAX_REGENERATIONS >= 1
        ) {
          selection = await this.callPlannerAi(planningInput);
          aiCalls += 1;
          adapterMeta = {
            contractVersion: PLANNING_CONTRACT_VERSION,
            reasonCodes: selection.result?.reasonCodes ?? [],
            provider: selection.provider,
            latencyMs: selection.latencyMs,
            promptTokens: selection.promptTokens,
            completionTokens: selection.completionTokens,
            providerSpendUsd: selection.providerSpendUsd,
          };
        }
      }

      if (selection.outcome !== 'ok' || !selection.result) {
        await this.quotas.reconcile({
          reservationId: reservation.reservationId,
          status: 'failed',
          metadata: { outcome: selection.outcome, aiCalls },
        });
        return this.finishFallback(
          raw,
          baseLimitations,
          principal,
          opts.clientRequestKey,
          adapterMeta,
          aiCalls,
          inputFingerprint,
        );
      }

      const parsed = parsePlanningResult(selection.result);
      if (!parsed.ok) {
        baseLimitations.push({
          code: 'ai_invalid_output',
          message: `AI output failed schema validation: ${parsed.message}`,
        });
        await this.quotas.reconcile({
          reservationId: reservation.reservationId,
          status: 'failed',
          metadata: { outcome: 'invalid_schema', aiCalls },
        });
        return this.finishFallback(
          raw,
          baseLimitations,
          principal,
          opts.clientRequestKey,
          adapterMeta,
          aiCalls,
          inputFingerprint,
        );
      }

      const resolved = resolvePlanningSelection(aliases, parsed.value);
      if (resolved.limitations.length > 0 || !resolved.stay) {
        baseLimitations.push(...resolved.limitations);
        await this.quotas.reconcile({
          reservationId: reservation.reservationId,
          status: 'failed',
          metadata: { outcome: 'invalid_alias', aiCalls },
        });
        return this.finishFallback(
          raw,
          baseLimitations,
          principal,
          opts.clientRequestKey,
          adapterMeta,
          aiCalls,
          inputFingerprint,
        );
      }

      // Reject slot days outside the trip window.
      const invalidSlots = parsed.value.experienceSlots.filter(
        (slot) => slot.dayNumber < 1 || slot.dayNumber > normalized.nights,
      );
      if (invalidSlots.length > 0) {
        baseLimitations.push({
          code: 'ai_invalid_slot_day',
          message: 'AI assigned experiences to days outside the trip window',
        });
        await this.quotas.reconcile({
          reservationId: reservation.reservationId,
          status: 'failed',
          metadata: { outcome: 'invalid_slot_day', aiCalls },
        });
        return this.finishFallback(
          raw,
          baseLimitations,
          principal,
          opts.clientRequestKey,
          adapterMeta,
          aiCalls,
          inputFingerprint,
        );
      }

      const assembled = await this.assembly.assemble({
        destinationId,
        normalized,
        checkIn,
        stay: resolved.stay,
        experiences: resolved.experiences,
        baseLimitations,
        aiProviderCalls: aiCalls,
        generationMode: 'personalized',
      });

      if (assembled.response.outcome === 'no_match') {
        const repaired = await this.deterministic.generate(raw);
        baseLimitations.push({
          code: 'ai_selection_repaired',
          message: 'AI selection failed validation/pricing; deterministic repair applied',
        });
        await this.quotas.reconcile({
          reservationId: reservation.reservationId,
          status: 'reconciled',
          metadata: { outcome: 'repaired_deterministic', aiCalls },
        });
        return this.attachPreview(
          withMode(mergeLimitations(repaired, baseLimitations), 'deterministic_fallback', [], adapterMeta, aiCalls),
          principal,
          opts.clientRequestKey,
          repaired,
          raw,
          inputFingerprint,
        );
      }

      await this.quotas.reconcile({
        reservationId: reservation.reservationId,
        status: 'reconciled',
        metadata: {
          outcome: 'personalized',
          aiCalls,
          providerSpendUsd: adapterMeta?.providerSpendUsd ?? 0,
        },
      });

      const personalized: PlannerPersonalizeResponse = {
        ...assembled.response,
        mode: 'personalized',
        planning: adapterMeta,
        limitations: [...assembled.response.limitations, ...parsed.value.reasonCodes.map((code) => ({
          code: `reason_${code}`,
          message: `Selection reason: ${code}`,
        }))],
      };
      return this.attachPreview(
        personalized,
        principal,
        opts.clientRequestKey,
        personalized,
        raw,
        inputFingerprint,
      );
    } catch (error) {
      await this.quotas.reconcile({
        reservationId: reservation.reservationId,
        status: 'failed',
        metadata: { outcome: 'exception', aiCalls },
      });
      throw error;
    }
  }

  private async callPlannerAi(input: PlanningInput) {
    return Promise.race([
      this.ai.planItinerary(input),
      new Promise<Awaited<ReturnType<AiPort['planItinerary']>>>((resolve) => {
        setTimeout(
          () =>
            resolve({
              provider: 'mock',
              latencyMs: PLANNING_PROVIDER_TIMEOUT_MS,
              mock: true,
              providerSpendUsd: 0,
              promptTokens: 0,
              completionTokens: 0,
              outcome: 'timeout',
              result: null,
            }),
          PLANNING_PROVIDER_TIMEOUT_MS,
        );
      }),
    ]);
  }

  private async finishFallback(
    raw: PlannerGenerateRequest,
    limitations: PlannerLimitation[],
    principal: AuthPrincipal,
    clientRequestKey: string | undefined,
    planning?: PlannerPersonalizeResponse['planning'],
    aiCalls = 0,
    inputFingerprint?: string,
  ): Promise<PlannerPersonalizeResponse> {
    const fallback = await this.deterministic.generate(raw);
    const fingerprint =
      inputFingerprint ??
      fingerprintNormalizedRequest(
        normalizePlannerRequest(raw, {
          allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED,
      liveItineraryPilot:
        this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
        this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true',
        }),
      );
    return this.attachPreview(
      withMode(mergeLimitations(fallback, limitations), 'deterministic_fallback', [], planning, aiCalls),
      principal,
      clientRequestKey,
      fallback,
      raw,
      fingerprint,
    );
  }

  private async replayPreview(
    existing: Awaited<ReturnType<PlannerPreviewRepository['findByOwnerClientKey']>>,
    principal: AuthPrincipal,
  ): Promise<PlannerPersonalizeResponse> {
    if (!existing) throw AppException.notFound('Planner preview not found');
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(
      Date.now() + this.env.PLANNER_PREVIEW_TTL_SECONDS * 1000,
    ).toISOString();
    // Add a new usable token — do not invalidate tokens already returned to the traveler.
    const issued = await this.previews.issueReplayToken({
      previewId: existing.id,
      userId: principal.userId,
      tokenHash,
      expiresAt,
    });
    if (!issued) {
      throw AppException.notFound('Planner preview not found or expired');
    }
    const plan = issued.payload.plan as PlannerGenerateResponse;
    const mode = (issued.payload.mode as PlannerPersonalizeResponse['mode']) ?? 'personalized';
    const planning = issued.payload.planning as PlannerPersonalizeResponse['planning'] | undefined;
    return {
      ...plan,
      mode,
      planning,
      previewToken: token,
      previewExpiresAt: issued.expiresAt,
    };
  }

  private async withCuratedDemo(
    response: PlannerPersonalizeResponse,
  ): Promise<PlannerPersonalizeResponse> {
    try {
      const curated = await this.curatedItineraries.getDefaultDemo(response.destinationScope);
      return { ...response, curatedItinerary: curated };
    } catch {
      return { ...response, curatedItinerary: null };
    }
  }

  private async attachPreview(
    response: PlannerPersonalizeResponse,
    principal: AuthPrincipal,
    clientRequestKey: string | undefined,
    plan: PlannerGenerateResponse,
    request: PlannerGenerateRequest,
    inputFingerprint: string,
  ): Promise<PlannerPersonalizeResponse> {
    if (plan.outcome === 'no_match' || !plan.selected) {
      if (clientRequestKey) {
        await this.previews.failClaim({
          userId: principal.userId,
          clientRequestKey,
        });
      }
      return this.withCuratedDemo(response);
    }
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const quoteExpiry = plan.estimate?.quoteExpiresAt;
    const expiresAt = new Date(Math.min(
      Date.now() + this.env.PLANNER_PREVIEW_TTL_SECONDS * 1000,
      typeof quoteExpiry === 'string' ? Date.parse(quoteExpiry) : Infinity,
    )).toISOString();
    const result = await this.previews.createReady({
      userId: principal.userId,
      tokenHash,
      expiresAt,
      clientRequestKey,
      requestFingerprint: inputFingerprint,
      payload: {
        plan,
        mode: response.mode,
        planning: response.planning ?? null,
        request,
      },
    });
    if (result.kind === 'replay') {
      if (clientRequestKey) {
        await this.previews.completeClaim({
          userId: principal.userId,
          clientRequestKey,
          previewSessionId: result.row.id,
        });
      }
      return this.withCuratedDemo(await this.replayPreview(result.row, principal));
    }
    if (clientRequestKey) {
      await this.previews.completeClaim({
        userId: principal.userId,
        clientRequestKey,
        previewSessionId: result.id,
      });
    }
    return this.withCuratedDemo({
      ...response,
      previewToken: token,
      previewExpiresAt: expiresAt,
    });
  }
}

function withMode(
  response: PlannerGenerateResponse,
  mode: PlannerPersonalizeResponse['mode'],
  extra: PlannerLimitation[] = [],
  planning?: PlannerPersonalizeResponse['planning'],
  aiCalls?: number,
): PlannerPersonalizeResponse {
  return {
    ...response,
    mode,
    planning,
    aiProviderCalls: aiCalls ?? response.aiProviderCalls,
    limitations: [...response.limitations, ...extra],
  };
}

function mergeLimitations(
  response: PlannerGenerateResponse,
  extra: PlannerLimitation[],
): PlannerGenerateResponse {
  return { ...response, limitations: [...response.limitations, ...extra] };
}

/**
 * Rules-first help-me-choose: exact-date Thailand trips with 2+ nights become
 * the flagship Bangkok→Phuket combo. Flexible/single-night stays on Phuket pilot.
 */
function expandHelpMeChooseToThailandCombo(raw: PlannerGenerateRequest): PlannerGenerateRequest {
  if (raw.segments && raw.segments.length > 0) return raw;
  if (raw.destination !== 'help_me_choose') return raw;
  if (raw.dateMode !== 'exact' || !raw.checkIn) return raw;

  let nights = raw.nights ?? null;
  if (nights == null && raw.checkOut) {
    const start = Date.parse(`${raw.checkIn}T00:00:00Z`);
    const end = Date.parse(`${raw.checkOut}T00:00:00Z`);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      nights = Math.round((end - start) / 86_400_000);
    }
  }
  if (nights == null || nights < 2) return raw;

  const rec = recommendThailandMultiCity(nights);
  return {
    ...raw,
    destination: 'bangkok',
    nights: rec.segments.reduce((sum, s) => sum + s.nights, 0),
    segments: rec.segments,
  };
}
