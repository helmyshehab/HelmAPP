import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import {
  emptyLiveSearchMetrics,
  type LiveSearchMetrics,
} from '../domain/quotes/live-search-metrics';
import { fingerprintNormalizedRequest } from '../domain/request-fingerprint';
import type {
  NormalizedPlannerRequest,
  PlannerGenerateRequest,
  PlannerGenerateResponse,
  PlannerLimitation,
} from '../domain/types';
import {
  PlannerLiveQuoteEvidenceRepository,
  type LiveSearchAlternateOption,
  type LiveSearchStatus,
} from '../infrastructure/planner-live-quote-evidence.repository';
import { PlannerPreviewIssuerService } from './planner-preview-issuer.service';

export type LiveDateAttempt = {
  checkIn: string;
  checkOut: string;
  response: PlannerGenerateResponse;
  preferenceScore: number;
  totalMinor: number;
  stableKey: string;
  complete: boolean;
  hotelStatus: string | null;
  phaseMs: {
    hotelLookupMs: number;
    flightDiscoveryMs: number;
    sellerPricingMs: number;
  };
};

export type LiveDateEvalContext = {
  signal: AbortSignal;
  deadlineAt: number;
  onProviderCall: (provider: 'hotel' | 'flight') => void;
};

export type LiveDateEvaluator = (
  checkIn: string,
  ctx: LiveDateEvalContext,
) => Promise<{
  attempts: LiveDateAttempt[];
  lastBlocking: PlannerLimitation[];
}>;

/** Lookups one sampled date would make after the shortlist is ranked. */
export type PlannedDateLookups = {
  checkIn: string;
  /** Hotel evidence keys, in the order they will be requested. */
  hotelKeys: string[];
  /**
   * Older hotel keys for the same stay and party, aligned with hotelKeys.
   * A fresh legacy row still covers that lookup when it does not name another property.
   */
  hotelLegacyKeys?: Array<string | null>;
  /** Null when this date will not call the flight provider. */
  flightKey: string | null;
  placeIds: string[];
};

export type LiveSearchOrchestratorArgs = {
  normalized: NormalizedPlannerRequest;
  request: PlannerGenerateRequest;
  principal?: AuthPrincipal;
  clientRequestKey?: string;
  candidateCheckIns: string[];
  evaluateDate: LiveDateEvaluator;
  finalize: (response: PlannerGenerateResponse) => Promise<PlannerGenerateResponse>;
  baseLimitations: PlannerLimitation[];
  /** When true, wait for full comparison before returning (tests / serial baseline). */
  awaitFullComparison?: boolean;
  /**
   * When set, quota is reserved only for keys that are not already fresh.
   * A fully cached prefix proceeds with zero new capacity.
   */
  plannedLookups?: PlannedDateLookups[];
};

export type LiveSearchOrchestratorResult = {
  response: PlannerGenerateResponse;
  metrics: LiveSearchMetrics;
  sessionId: string | null;
};

export type LiveSearchSelectResult = {
  plan: PlannerGenerateResponse;
  requiresAcceptance: boolean;
  previousSelectedCheckIn: string | null;
  previousTotalMinor: number | null;
  priceDifferenceMinor: number | null;
  refreshed: boolean;
};

export type LiveAlternateRefreshResult = {
  plan: PlannerGenerateResponse;
  complete: boolean;
  missingRequiredPrice: boolean;
  providerCalls: { hotel: number; flight: number };
};

export type LiveAlternateRefreshFn = (args: {
  plan: PlannerGenerateResponse;
  request: PlannerGenerateRequest;
  deadlineAt: number;
  signal: AbortSignal;
}) => Promise<LiveAlternateRefreshResult>;

@Injectable()
export class LiveItinerarySearchOrchestrator {
  private readonly logger = new Logger(LiveItinerarySearchOrchestrator.name);
  private readonly activeContinuations = new Map<string, AbortController>();

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Optional()
    @Inject(PlannerLiveQuoteEvidenceRepository)
    private readonly evidence?: PlannerLiveQuoteEvidenceRepository,
    @Optional()
    @Inject(PlannerPreviewIssuerService)
    private readonly previewIssuer?: PlannerPreviewIssuerService,
  ) {}

  get maxConcurrentDates(): number {
    return this.env.PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES ?? 2;
  }

  get deadlineMs(): number {
    return this.env.PLANNER_LIVE_SEARCH_DEADLINE_MS ?? 45_000;
  }

  async search(args: LiveSearchOrchestratorArgs): Promise<LiveSearchOrchestratorResult> {
    const started = Date.now();
    const dateMode = args.normalized.dateMode;
    const metrics = emptyLiveSearchMetrics(
      `live-${dateMode}`,
      dateMode === 'exact' ? 'exact' : dateMode,
    );
    const deadlineAt = started + this.deadlineMs;
    const requestedCount = args.candidateCheckIns.length;
    let dateCount = requestedCount;
    const datesChecked: string[] = [];
    const completeAttempts: LiveDateAttempt[] = [];
    const alternatePlans: Record<string, PlannerGenerateResponse> = {};
    let firstIncomplete: LiveDateAttempt | undefined;
    let lastBlocking: PlannerLimitation[] = [];
    let primary: LiveDateAttempt | undefined;
    let hotelReservationId: string | null = null;
    let flightReservationId: string | null = null;
    let earlyReturnTriggered = false;

    const hotelCap = this.env.HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH ?? 200;
    const flightCap = this.env.PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH ?? 30;
    const hotelsPerDate = 2;
    const hotelAttemptsPer = 1 + (this.env.HOTEL_LIVE_QUOTE_MAX_RETRIES ?? 1);
    const flightPerSearch = this.env.PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH ?? 8;
    const freshKeys = new Set<string>();
    if (this.evidence && args.plannedLookups?.length) {
      const plannedKeys = args.plannedLookups.flatMap((plan) => [
        ...plan.hotelKeys,
        ...(plan.hotelLegacyKeys ?? []).filter((key): key is string => Boolean(key)),
        ...(plan.flightKey ? [plan.flightKey] : []),
      ]);
      for (const key of await this.evidence.listFreshQuoteKeys(plannedKeys)) freshKeys.add(key);
    }
    if (this.evidence) {
      // The pilot supplies at most three sampled dates. Try smaller prefixes when
      // another search or earlier usage has consumed part of the monthly budget.
      // Fresh evidence is excluded before any capacity is reserved.
      for (; dateCount > 0; dateCount--) {
        const demand = lookupDemand({
          checkIns: args.candidateCheckIns.slice(0, dateCount),
          plannedLookups: args.plannedLookups,
          freshKeys,
          hotelsPerDate,
          hotelAttemptsPer,
          flightPerSearch,
        });
        if (demand.hotelUnits < 1 && demand.flightUnits < 1) break;
        const flightRes =
          demand.flightUnits < 1
            ? { reservationId: 'noop' }
            : await this.evidence.reserveCapacity({
                provider: 'google_flights',
                units: demand.flightUnits,
                monthlyLimit: flightCap,
                metadata: { phase: 'live_search_predispatch' },
              });
        if (!flightRes) continue;
        try {
          const hotelRes =
            demand.hotelUnits < 1
              ? { reservationId: 'noop' }
              : await this.evidence.reserveCapacity({
                  provider: 'google_hotels',
                  units: demand.hotelUnits,
                  monthlyLimit: hotelCap,
                  metadata: { phase: 'live_search_predispatch' },
                });
          if (hotelRes) {
            hotelReservationId = hotelRes.reservationId;
            flightReservationId = flightRes.reservationId;
            break;
          }
        } finally {
          if (!hotelReservationId) await this.evidence.refundReservation(flightRes.reservationId);
        }
      }
      if (dateCount === 0) {
        metrics.quotaExhausted = true;
        const response = await args.finalize(
          noMatch({
            datesEvaluated: [],
            limitations: args.baseLimitations.concat([
              {
                code: 'provider_quota_exhausted',
                message: 'HELM has insufficient live quote allowance to check one date',
              },
            ]),
            blocking: [
              {
                code: 'provider_quota_exhausted',
                message: 'HELM has insufficient live quote allowance to check one date',
              },
            ],
          }),
        );
        metrics.totalSearchMs = Date.now() - started;
        return { response, metrics, sessionId: null };
      }
    }

    const datesPending = args.candidateCheckIns.slice(0, dateCount);
    if (args.plannedLookups) {
      for (const checkIn of datesPending) {
        const plan = args.plannedLookups.find((row) => row.checkIn === checkIn);
        if (!plan) continue;
        metrics.cacheHits.hotel += plan.hotelKeys.filter((key, index) =>
          hotelLookupFresh(key, plan.hotelLegacyKeys?.[index], freshKeys),
        ).length;
        if (plan.flightKey && freshKeys.has(plan.flightKey)) metrics.cacheHits.flight += 1;
      }
      metrics.cacheHits.total = metrics.cacheHits.hotel + metrics.cacheHits.flight;
    }
    metrics.concurrentDates = Math.min(this.maxConcurrentDates, dateCount);
    const quotaLimitation: PlannerLimitation | null = dateCount < requestedCount ? {
      code: 'live_search_quota_limited',
      message: `HELM’s remaining live quote allowance covered ${dateCount} of ${requestedCount} sampled dates.`,
      field: 'dates',
    } : null;
    const baseLimitations = quotaLimitation ? [...args.baseLimitations, quotaLimitation] : args.baseLimitations;
    const evaluateDate: LiveDateEvaluator = async (checkIn, ctx) => {
      const evaluation = await args.evaluateDate(checkIn, ctx);
      if (quotaLimitation) {
        for (const attempt of evaluation.attempts) {
          attempt.response.limitations = [...attempt.response.limitations, quotaLimitation];
        }
      }
      return evaluation;
    };

    let sessionId: string | null = null;
    if (this.evidence && args.principal?.userId) {
      const ttlSec = this.env.PLANNER_PREVIEW_TTL_SECONDS ?? 1800;
      try {
        sessionId = await this.evidence.createLiveSearchSession({
          userId: args.principal.userId,
          datesPending,
          expiresAt: new Date(Date.now() + ttlSec * 1000),
          metrics,
          requestPayload: args.request as unknown as Record<string, unknown>,
          inputFingerprint: fingerprintNormalizedRequest(args.normalized),
        });
      } catch (error) {
        await Promise.all(
          [hotelReservationId, flightReservationId]
            .filter((id): id is string => id != null)
            .map((id) => this.evidence!.refundReservation(id)),
        );
        throw error;
      }
    }

    const queue = [...datesPending];
    let inFlight = 0;
    let stopLaunching = false;
    const abort = new AbortController();
    if (sessionId) this.activeContinuations.set(sessionId, abort);
    const evalCtx: LiveDateEvalContext = {
      signal: abort.signal,
      deadlineAt,
      onProviderCall: (provider) => {
        metrics.providerCalls[provider]++;
        metrics.providerCalls.total++;
      },
    };

    const persistSession = async () => {
      if (!sessionId || !this.evidence) return;
      const { summaries, plans } = buildAlternateState(primary, completeAttempts, alternatePlans);
      await this.evidence.updateLiveSearchSession({
        sessionId,
        datesChecked: [...datesChecked],
        datesPending: queue.filter((d) => !datesChecked.includes(d)),
        primaryPlan: primary?.response ?? firstIncomplete?.response ?? null,
        alternateOptions: summaries,
        alternatePlans: plans,
        metrics,
        // Never claim cheapest until comparison finishes with all checked dates.
        selectionReason: null,
      });
    };

    const runOne = async (checkIn: string): Promise<void> => {
      if (abort.signal.aborted || Date.now() >= deadlineAt) {
        metrics.deadlineReached = Date.now() >= deadlineAt;
        return;
      }
      const { attempts, lastBlocking: blocking } = await evaluateDate(checkIn, evalCtx);
      if (abort.signal.aborted) return;
      datesChecked.push(checkIn);
      lastBlocking = blocking.length > 0 ? blocking : lastBlocking;
      for (const attempt of attempts) {
        metrics.phases.hotelLookupMs += attempt.phaseMs.hotelLookupMs;
        metrics.phases.flightDiscoveryMs += attempt.phaseMs.flightDiscoveryMs;
        metrics.phases.sellerPricingMs += attempt.phaseMs.sellerPricingMs;
        if (attempt.complete) {
          completeAttempts.push(attempt);
          alternatePlans[attempt.stableKey] = attempt.response;
          if (!primary) {
            primary = attempt;
            metrics.timeToFirstCompleteMs = Date.now() - started;
          }
        } else {
          firstIncomplete ??= attempt;
        }
      }
      metrics.datesChecked = [...datesChecked];
      metrics.providerCalls.total =
        metrics.providerCalls.hotel + metrics.providerCalls.flight;
      // After progressive early return, only continueComparison may touch the session
      // so the reviewed plan + checkout token stay intact.
      if (!earlyReturnTriggered) await persistSession();
    };

    const pump = async (): Promise<void> => {
      while (!stopLaunching && queue.length > 0) {
        if (Date.now() >= deadlineAt) {
          metrics.deadlineReached = true;
          stopLaunching = true;
          abort.abort();
          break;
        }
        if (abort.signal.aborted) {
          stopLaunching = true;
          break;
        }
        // Return the first complete without waiting on stalled sibling dates.
        if (
          primary &&
          !args.awaitFullComparison &&
          dateMode !== 'exact' &&
          sessionId &&
          !abort.signal.aborted
        ) {
          earlyReturnTriggered = true;
          stopLaunching = true;
          break;
        }
        if (inFlight >= this.maxConcurrentDates) {
          await new Promise((r) => setTimeout(r, 5));
          continue;
        }
        const next = queue.shift();
        if (!next) break;
        inFlight += 1;
        void runOne(next)
          .catch(() => {
            metrics.providerUnavailable = true;
          })
          .finally(() => {
            inFlight -= 1;
          });
      }
      // Drain / early-return while workers are in flight.
      if (!earlyReturnTriggered) {
        while (inFlight > 0) {
          if (Date.now() >= deadlineAt) {
            metrics.deadlineReached = true;
            abort.abort();
          }
          // First complete can return even while a sibling is still running.
          if (
            primary &&
            !args.awaitFullComparison &&
            dateMode !== 'exact' &&
            sessionId &&
            !abort.signal.aborted &&
            !metrics.deadlineReached
          ) {
            earlyReturnTriggered = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 10));
        }
      }
    };

    await pump();

    const remaining = queue.filter((d) => !datesChecked.includes(d));
    // In-flight dates that were launched but not yet recorded stay with the continuation.
    const shouldContinue =
      Boolean(sessionId) &&
      Boolean(primary) &&
      (remaining.length > 0 || (earlyReturnTriggered && inFlight > 0)) &&
      !args.awaitFullComparison &&
      dateMode !== 'exact' &&
      !metrics.deadlineReached;

    if (shouldContinue && sessionId && this.evidence && primary) {
      const { summaries, plans } = buildAlternateState(primary, completeAttempts, alternatePlans);
      await this.evidence.updateLiveSearchSession({
        sessionId,
        status: 'comparing',
        datesPending: remaining,
        datesChecked: [...datesChecked],
        primaryPlan: primary.response,
        alternateOptions: summaries,
        alternatePlans: plans,
        metrics,
        comparisonVisible: true,
        selectionReason: null,
      });

      void this.continueComparison({
        sessionId,
        remaining,
        evaluateDate,
        onProviderCall: evalCtx.onProviderCall,
        quotaLimited: quotaLimitation != null,
        deadlineAt,
        abort,
        primary,
        completeAttempts,
        alternatePlans,
        metrics,
        started,
        hotelReservationId,
        flightReservationId,
        datesChecked,
        waitForInFlight: () => inFlight,
      }).catch(() => this.logger.warn('Live comparison could not finish'));

      const response = await args.finalize({
        ...primary.response,
        datesEvaluated: [...datesChecked],
        selectionReason: undefined,
        liveSearch: {
          sessionId,
          status: 'comparing',
          datesChecked: [...datesChecked],
          datesPending: remaining,
          comparisonVisible: true,
        },
        alternateOptions: summaries,
      });
      // Persist finalized primary (with preview token) without letting background work mutate it.
      await this.evidence.updateLiveSearchSession({
        sessionId,
        primaryPlan: response,
      });
      metrics.totalSearchMs = Date.now() - started;
      return { response, metrics, sessionId };
    }

    // Finish in-request: exact, await-full, deadline, or no progressive session.
    while (
      remaining.length > 0 &&
      !metrics.deadlineReached &&
      !abort.signal.aborted &&
      Date.now() < deadlineAt
    ) {
      const batch = remaining.splice(0, this.maxConcurrentDates);
      await Promise.all(batch.map((d) => runOne(d)));
      if (Date.now() >= deadlineAt) {
        metrics.deadlineReached = true;
        abort.abort();
      }
    }

    metrics.totalSearchMs = Date.now() - started;
    metrics.datesChecked = [...datesChecked];
    metrics.providerCalls.total =
      metrics.providerCalls.hotel + metrics.providerCalls.flight;

    if (this.evidence) {
      if (hotelReservationId) {
        await this.evidence.consumeReservation({
          reservationId: hotelReservationId,
          usedUnits: metrics.providerCalls.hotel,
        });
      }
      if (flightReservationId) {
        await this.evidence.consumeReservation({
          reservationId: flightReservationId,
          usedUnits: metrics.providerCalls.flight,
        });
      }
    }

    const comparisonFinished =
      remaining.length === 0 && !metrics.deadlineReached && !abort.signal.aborted;
    const winner = comparisonFinished
      ? pickWinner(completeAttempts) ?? firstIncomplete
      : primary ?? firstIncomplete;
    const cheapest =
      completeAttempts.length > 0
        ? Math.min(...completeAttempts.map((c) => c.totalMinor))
        : null;
    const selectionReason =
      comparisonFinished &&
      !quotaLimitation &&
      winner?.complete &&
      cheapest != null &&
      winner.totalMinor === cheapest
        ? 'Cheapest trip checked.'
        : undefined;

    let status: LiveSearchStatus = metrics.deadlineReached
      ? 'deadline_reached'
      : metrics.quotaExhausted
        ? 'quota_exhausted'
        : 'complete';

    if (!winner) {
      const response = await args.finalize(
        noMatch({
          datesEvaluated: datesChecked,
          limitations: baseLimitations.concat(lastBlocking),
          blocking:
            lastBlocking.length > 0
              ? lastBlocking
              : [
                  {
                    code: metrics.deadlineReached
                      ? 'live_search_deadline'
                      : 'no_feasible_combination',
                    message: metrics.deadlineReached
                      ? 'Live search deadline reached before a complete itinerary was found'
                      : 'No stay/experience combination passed scheduling, eligibility recheck, and pricing constraints',
                  },
                ],
        }),
      );
      if (sessionId && this.evidence) {
        await this.evidence.updateLiveSearchSession({
          sessionId,
          status,
          datesChecked,
          datesPending: [],
          selectionReason: null,
          metrics,
        });
      }
      if (sessionId) this.activeContinuations.delete(sessionId);
      return {
        response: withLiveSearch(response, sessionId, status, datesChecked, []),
        metrics,
        sessionId,
      };
    }

    const { summaries, plans } = buildAlternateState(
      winner === primary ? primary : winner,
      completeAttempts,
      alternatePlans,
    );
    // When finishing in-request with ranking, winner may replace primary for the response only.
    const responseBase = comparisonFinished && winner.complete ? winner : (primary ?? winner);
    let response = await args.finalize({
      ...responseBase.response,
      datesEvaluated: datesChecked,
      selectionReason:
        comparisonFinished && responseBase.totalMinor === cheapest
          ? selectionReason
          : undefined,
      alternateOptions: comparisonFinished
        ? buildAlternateState(responseBase, completeAttempts, alternatePlans).summaries
        : summaries,
    });
    response = withLiveSearch(response, sessionId, status, datesChecked, []);
    if (sessionId && this.evidence) {
      await this.evidence.updateLiveSearchSession({
        sessionId,
        status,
        datesChecked,
        datesPending: [],
        primaryPlan: response,
        alternateOptions: response.alternateOptions ?? [],
        alternatePlans: plans,
        selectionReason: response.selectionReason ?? null,
        metrics,
      });
    }
    if (sessionId) this.activeContinuations.delete(sessionId);
    return { response, metrics, sessionId };
  }

  async getSession(sessionId: string, userId: string) {
    if (!this.evidence) return null;
    const row = await this.evidence.getLiveSearchSession({ sessionId, userId });
    if (!row) return null;
    if (Date.parse(row.expiresAt) <= Date.now()) {
      await this.evidence.updateLiveSearchSession({ sessionId, status: 'expired' });
      return { ...row, status: 'expired' as const };
    }
    if (row.status === 'comparing') {
      await this.evidence.touchLiveSearchVisibility(sessionId, true);
    }
    return row;
  }

  /**
   * Owner-scoped alternate selection: returns the full validated plan with its own
   * checkout preview credential. Never mutates another traveler's session.
   *
   * Valid stored evidence is reused without provider calls. Expired evidence is
   * refreshed for the selected option only; checkout is enabled only after a
   * complete current quote is issued. Failed/incomplete refresh leaves the
   * accepted primary untouched.
   */
  async selectAlternate(args: {
    sessionId: string;
    userId: string;
    selectionKey: string;
    principal: AuthPrincipal;
    clientRequestKey?: string;
    refreshSelected?: LiveAlternateRefreshFn;
  }): Promise<LiveSearchSelectResult> {
    if (!this.evidence || !this.previewIssuer) {
      throw AppException.conflict('Live search selection is not available');
    }
    const session = await this.evidence.getLiveSearchSession({
      sessionId: args.sessionId,
      userId: args.userId,
    });
    if (!session) throw AppException.notFound('Live search session not found');
    if (Date.parse(session.expiresAt) <= Date.now() || session.status === 'expired') {
      throw AppException.conflict('Live search session expired');
    }
    const plan = session.alternatePlans[args.selectionKey];
    const summary = session.alternateOptions.find((o) => o.selectionKey === args.selectionKey);
    if (!plan || !summary) {
      throw AppException.validation('Unknown live search alternate option');
    }

    const previousSelectedCheckIn = session.primaryPlan?.selectedCheckIn ?? null;
    const previousPrimaryToken = session.primaryPlan?.previewToken ?? null;
    const previousTotalMinor =
      (session.primaryPlan?.estimate as { totals?: { groupTotalMinor?: number } } | null)?.totals
        ?.groupTotalMinor ?? null;
    const request = (session.requestPayload ?? {}) as PlannerGenerateRequest;
    const fingerprint =
      session.inputFingerprint ??
      `live-select:${args.sessionId}:${args.selectionKey}`;

    let nextPlan: PlannerGenerateResponse = {
      ...plan,
      selectionReason: undefined,
      previewToken: undefined,
      previewExpiresAt: undefined,
      liveSearch: {
        sessionId: session.id,
        status: session.status === 'comparing' ? 'comparing' : session.status,
        datesChecked: session.datesChecked,
        datesPending: session.datesPending,
        comparisonVisible: session.comparisonVisible,
      },
      alternateOptions: session.alternateOptions.filter(
        (o) => o.selectionKey !== args.selectionKey,
      ),
    };

    const advertisedTotal = summary.totalMinor;
    let refreshed = false;
    let requiresAcceptance = false;

    if (quoteEvidenceValid(nextPlan)) {
      const nextTotal = planTotalMinor(nextPlan);
      requiresAcceptance = nextTotal != null && advertisedTotal !== nextTotal;
    } else {
      if (!args.refreshSelected) {
        throw AppException.conflict(
          'Live quote for that option expired; refresh is not available right now. Your current plan is unchanged.',
        );
      }
      const deadlineAt = Date.now() + this.deadlineMs;
      const signal = AbortSignal.timeout(this.deadlineMs);
      let refresh: LiveAlternateRefreshResult;
      try {
        refresh = await args.refreshSelected({
          plan: nextPlan,
          request,
          deadlineAt,
          signal,
        });
      } catch {
        throw AppException.conflict(
          'Could not refresh prices for that option. Your current plan is unchanged.',
        );
      }
      if (signal.aborted || Date.now() >= deadlineAt) {
        throw AppException.conflict('Price refresh timed out. Your current plan is unchanged.');
      }
      if (!refresh.complete || refresh.missingRequiredPrice || !quoteEvidenceValid(refresh.plan)) {
        throw AppException.conflict(
          'A required live price is missing after refresh. Your current plan is unchanged.',
        );
      }
      nextPlan = {
        ...refresh.plan,
        selectionReason: undefined,
        previewToken: undefined,
        previewExpiresAt: undefined,
        liveSearch: nextPlan.liveSearch,
        alternateOptions: nextPlan.alternateOptions,
      };
      refreshed = true;
      requiresAcceptance = true;
    }

    const nextTotal = planTotalMinor(nextPlan);
    const priceDifferenceMinor =
      previousTotalMinor != null && nextTotal != null ? nextTotal - previousTotalMinor : null;

    // Never promote an expired/incomplete quote, and never issue a checkout token for one.
    if (!quoteEvidenceValid(nextPlan) || !isCompletePricedPlan(nextPlan)) {
      throw AppException.conflict(
        'Selected option is not a complete current quote. Your current plan is unchanged.',
      );
    }

    const issued = await this.previewIssuer.attachReadyPreview({
      principal: args.principal,
      clientRequestKey: args.clientRequestKey,
      plan: nextPlan,
      request,
      inputFingerprint: fingerprint,
      mode: 'deterministic',
    });
    if (!issued) {
      throw AppException.conflict(
        'Could not issue a checkout credential for that option. Your current plan is unchanged.',
      );
    }
    nextPlan = {
      ...nextPlan,
      previewToken: issued.previewToken,
      previewExpiresAt: issued.previewExpiresAt,
    };

    // Optimistic concurrency: a later accepted selection must not be overwritten.
    const latest = await this.evidence.getLiveSearchSession({
      sessionId: args.sessionId,
      userId: args.userId,
    });
    if (!latest || Date.parse(latest.expiresAt) <= Date.now() || latest.status === 'expired') {
      throw AppException.conflict('Live search session expired');
    }
    const latestToken = latest.primaryPlan?.previewToken ?? null;
    if (latestToken !== previousPrimaryToken) {
      throw AppException.conflict(
        'Another trip option was already accepted. Your current plan is unchanged.',
      );
    }
    if (!latest.alternatePlans[args.selectionKey]) {
      throw AppException.conflict(
        'That trip option is no longer available. Your current plan is unchanged.',
      );
    }

    const remainingPlans = { ...latest.alternatePlans };
    delete remainingPlans[args.selectionKey];
    const priorChanges = Number(
      (latest.metrics as { checkoutPriceChanges?: number } | undefined)?.checkoutPriceChanges ?? 0,
    );
    const checkoutPriceChanges =
      priorChanges + (priceDifferenceMinor != null && priceDifferenceMinor !== 0 ? 1 : 0);
    const promoted = await this.evidence.updateLiveSearchSession({
      sessionId: args.sessionId,
      expectedPrimaryToken: previousPrimaryToken,
      primaryPlan: nextPlan,
      alternateOptions: latest.alternateOptions.filter((o) => o.selectionKey !== args.selectionKey),
      alternatePlans: remainingPlans,
      metrics: {
        ...(latest.metrics ?? {}),
        checkoutPriceChanges,
      },
    });
    if (promoted === false) {
      throw AppException.conflict('Another trip option was already accepted. Your current plan is unchanged.');
    }

    return {
      plan: nextPlan,
      requiresAcceptance,
      previousSelectedCheckIn,
      previousTotalMinor,
      priceDifferenceMinor,
      refreshed,
    };
  }

  async cancelSession(sessionId: string, userId: string): Promise<void> {
    if (!this.evidence) return;
    const row = await this.evidence.getLiveSearchSession({ sessionId, userId });
    if (!row) throw AppException.notFound('Live search session not found');
    if (row.status !== 'comparing') return;
    const ctrl = this.activeContinuations.get(sessionId);
    ctrl?.abort();
    this.activeContinuations.delete(sessionId);
    await this.evidence.updateLiveSearchSession({
      sessionId,
      status: 'cancelled',
      comparisonVisible: false,
      datesPending: [],
      selectionReason: null,
    });
  }

  private async continueComparison(args: {
    sessionId: string;
    remaining: string[];
    evaluateDate: LiveDateEvaluator;
    onProviderCall: LiveDateEvalContext['onProviderCall'];
    quotaLimited: boolean;
    deadlineAt: number;
    abort: AbortController;
    primary: LiveDateAttempt;
    /** Shared with the foreground pump so early-launched siblings land here. */
    completeAttempts: LiveDateAttempt[];
    alternatePlans: Record<string, PlannerGenerateResponse>;
    metrics: LiveSearchMetrics;
    started: number;
    hotelReservationId: string | null;
    flightReservationId: string | null;
    datesChecked: string[];
    waitForInFlight: () => number;
  }): Promise<void> {
    const queue = [...args.remaining];
    const primary = args.primary;
    // Mutate the shared collections — do not copy, or sibling results are lost.
    const completeAttempts = args.completeAttempts;
    const alternatePlans = args.alternatePlans;
    const datesChecked = args.datesChecked;
    const evalCtx: LiveDateEvalContext = {
      signal: args.abort.signal,
      deadlineAt: args.deadlineAt,
      onProviderCall: args.onProviderCall,
    };

    const persistProgress = async (done: boolean): Promise<void> => {
      if (!this.evidence) return;
      args.metrics.datesChecked = [...datesChecked];
      args.metrics.providerCalls.total =
        args.metrics.providerCalls.hotel + args.metrics.providerCalls.flight;
      args.metrics.totalSearchMs = Date.now() - args.started;
      args.metrics.cacheHits.total =
        args.metrics.cacheHits.hotel + args.metrics.cacheHits.flight;

      const comparisonFinished =
        done && !args.metrics.deadlineReached && !args.abort.signal.aborted;
      const cheapest =
        completeAttempts.length > 0
          ? Math.min(...completeAttempts.map((c) => c.totalMinor))
          : null;
      // Reviewed primary + checkout token stay fixed — only alternates/status update.
      // Re-read primary from DB so an explicit traveler selection is preserved.
      const latest = await this.evidence.getLiveSearchSession({
        sessionId: args.sessionId,
      });
      const reviewedPrimary = latest?.primaryPlan ?? primary.response;
      const reviewedCheckIn = reviewedPrimary.selectedCheckIn ?? primary.checkIn;
      const reviewedAttempt =
        completeAttempts.find((c) => c.checkIn === reviewedCheckIn) ?? primary;
      const { summaries, plans } = buildAlternateState(
        reviewedAttempt,
        completeAttempts,
        alternatePlans,
      );
      // Never claim cheapest after the traveler accepted a non-cheapest option.
      const travelerLocked = Boolean(reviewedPrimary.previewToken);
      const selectionReason =
        comparisonFinished &&
        !args.quotaLimited &&
        !travelerLocked &&
        cheapest != null &&
        reviewedAttempt.totalMinor === cheapest
          ? 'Cheapest trip checked.'
          : travelerLocked
            ? null
            : latest?.selectionReason ?? null;
      const keptChanges = Number(
        (latest?.metrics as { checkoutPriceChanges?: number } | undefined)?.checkoutPriceChanges ??
          0,
      );
      args.metrics.checkoutPriceChanges = Math.max(
        args.metrics.checkoutPriceChanges ?? 0,
        keptChanges,
      );

      await this.evidence.updateLiveSearchSession({
        sessionId: args.sessionId,
        expectedPrimaryToken: reviewedPrimary.previewToken ?? null,
        status: done
          ? args.metrics.deadlineReached
            ? 'deadline_reached'
            : args.abort.signal.aborted
              ? 'cancelled'
              : 'complete'
          : 'comparing',
        datesChecked: [...datesChecked],
        datesPending: [...queue],
        alternateOptions: summaries,
        alternatePlans: plans,
        selectionReason,
        metrics: args.metrics,
        comparisonVisible: !done || latest?.comparisonVisible === true,
      });
    };

    try {
      // Let early-launched siblings finish without writing over the reviewed primary.
      while (args.waitForInFlight() > 0 && !args.abort.signal.aborted) {
        if (Date.now() >= args.deadlineAt) {
          args.metrics.deadlineReached = true;
          args.abort.abort();
          break;
        }
        await new Promise((r) => setTimeout(r, 15));
      }

      while (queue.length > 0 && !args.abort.signal.aborted) {
        if (!this.evidence) break;
        const session = await this.evidence.getLiveSearchSession({
          sessionId: args.sessionId,
        });
        if (!session || !session.comparisonVisible || session.status !== 'comparing') {
          args.abort.abort();
          break;
        }
        if (Date.now() >= args.deadlineAt) {
          args.metrics.deadlineReached = true;
          args.abort.abort();
          break;
        }

        const batch = queue.splice(0, this.maxConcurrentDates);
        await Promise.all(
          batch.map(async (checkIn) => {
            if (args.abort.signal.aborted || Date.now() >= args.deadlineAt) return;
            if (datesChecked.includes(checkIn)) return;
            const { attempts } = await args.evaluateDate(checkIn, evalCtx);
            if (args.abort.signal.aborted) return;
            datesChecked.push(checkIn);
            for (const attempt of attempts) {
              if (attempt.complete) {
                completeAttempts.push(attempt);
                alternatePlans[attempt.stableKey] = attempt.response;
              }
            }
          }),
        );

        const done =
          queue.length === 0 || args.metrics.deadlineReached || args.abort.signal.aborted;
        if (done) break;
        await persistProgress(false);
      }
    } catch {
      args.metrics.providerUnavailable = true;
      args.abort.abort();
    } finally {
      if (this.evidence) {
        // Reconcile against calls actually recorded (including siblings + retries).
        if (args.hotelReservationId) {
          await this.evidence.consumeReservation({
            reservationId: args.hotelReservationId,
            usedUnits: args.metrics.providerCalls.hotel,
          });
        }
        if (args.flightReservationId) {
          await this.evidence.consumeReservation({
            reservationId: args.flightReservationId,
            usedUnits: args.metrics.providerCalls.flight,
          });
        }
      }
      this.activeContinuations.delete(args.sessionId);
    }
    // Publish completion after settling usage so the next search sees unused capacity.
    await persistProgress(true);
  }
}

function planTotalMinor(plan: PlannerGenerateResponse): number | null {
  const total =
    (plan.estimate as { totals?: { groupTotalMinor?: number } } | null | undefined)?.totals
      ?.groupTotalMinor ?? null;
  return typeof total === 'number' && Number.isFinite(total) ? total : null;
}

function quoteExpiresAtMs(plan: PlannerGenerateResponse): number | null {
  const estimate = plan.estimate;
  if (!estimate || typeof estimate !== 'object') return null;
  const direct = (estimate as { quoteExpiresAt?: string | null }).quoteExpiresAt;
  if (direct) {
    const ms = Date.parse(direct);
    return Number.isFinite(ms) ? ms : null;
  }
  const evidenceExpires = (
    estimate as {
      selectedInventory?: { providerEvidence?: { expiresAt?: string | null } };
    }
  ).selectedInventory?.providerEvidence?.expiresAt;
  if (!evidenceExpires) return null;
  const ms = Date.parse(evidenceExpires);
  return Number.isFinite(ms) ? ms : null;
}

function quoteEvidenceValid(plan: PlannerGenerateResponse): boolean {
  const expiresMs = quoteExpiresAtMs(plan);
  return expiresMs != null && expiresMs > Date.now();
}

function isCompletePricedPlan(plan: PlannerGenerateResponse): boolean {
  if (plan.outcome !== 'validated_complete' || !plan.selected) return false;
  const estimate = plan.estimate as
    | {
        completeness?: { isComplete?: boolean };
        totals?: { groupTotalMinor?: number };
      }
    | null
    | undefined;
  return (
    estimate?.completeness?.isComplete === true &&
    typeof estimate.totals?.groupTotalMinor === 'number' &&
    Number.isFinite(estimate.totals.groupTotalMinor)
  );
}

function isBetter(candidate: LiveDateAttempt, primary: LiveDateAttempt): boolean {
  if (candidate.totalMinor !== primary.totalMinor) {
    return candidate.totalMinor < primary.totalMinor;
  }
  if (candidate.preferenceScore !== primary.preferenceScore) {
    return candidate.preferenceScore > primary.preferenceScore;
  }
  return candidate.stableKey.localeCompare(primary.stableKey) < 0;
}

function pickWinner(complete: LiveDateAttempt[]): LiveDateAttempt | undefined {
  if (complete.length === 0) return undefined;
  return [...complete].sort((a, b) => {
    if (a.totalMinor !== b.totalMinor) return a.totalMinor - b.totalMinor;
    if (b.preferenceScore !== a.preferenceScore) return b.preferenceScore - a.preferenceScore;
    return a.stableKey.localeCompare(b.stableKey);
  })[0];
}

function hotelLookupFresh(
  key: string,
  legacyKey: string | null | undefined,
  freshKeys: ReadonlySet<string>,
): boolean {
  return freshKeys.has(key) || (legacyKey != null && freshKeys.has(legacyKey));
}

function lookupDemand(args: {
  checkIns: string[];
  plannedLookups?: PlannedDateLookups[];
  freshKeys: ReadonlySet<string>;
  hotelsPerDate: number;
  hotelAttemptsPer: number;
  flightPerSearch: number;
}): { hotelUnits: number; flightUnits: number } {
  if (!args.plannedLookups) {
    return {
      hotelUnits: args.checkIns.length * args.hotelsPerDate * args.hotelAttemptsPer,
      flightUnits: args.checkIns.length * args.flightPerSearch,
    };
  }
  let missingHotels = 0;
  let missingFlights = 0;
  for (const checkIn of args.checkIns) {
    const plan = args.plannedLookups.find((row) => row.checkIn === checkIn);
    if (!plan) {
      missingHotels += args.hotelsPerDate;
      missingFlights += 1;
      continue;
    }
    missingHotels += plan.hotelKeys.filter(
      (key, index) => !hotelLookupFresh(key, plan.hotelLegacyKeys?.[index], args.freshKeys),
    ).length;
    if (plan.flightKey && !args.freshKeys.has(plan.flightKey)) missingFlights += 1;
  }
  return {
    hotelUnits: missingHotels * args.hotelAttemptsPer,
    flightUnits: missingFlights * args.flightPerSearch,
  };
}

function buildAlternateState(
  primary: LiveDateAttempt | undefined,
  complete: LiveDateAttempt[],
  planStore: Record<string, PlannerGenerateResponse>,
): {
  summaries: LiveSearchAlternateOption[];
  plans: Record<string, PlannerGenerateResponse>;
} {
  if (!primary) return { summaries: [], plans: {} };
  const currency =
    (primary.response.estimate as { totals?: { currency?: string } } | null | undefined)?.totals
      ?.currency ?? 'EGP';
  const better = complete
    .filter((c) => c.stableKey !== primary.stableKey && isBetter(c, primary))
    .sort((a, b) => a.totalMinor - b.totalMinor || a.stableKey.localeCompare(b.stableKey));
  const plans: Record<string, PlannerGenerateResponse> = {};
  const summaries: LiveSearchAlternateOption[] = better.map((c) => {
    const plan = planStore[c.stableKey] ?? c.response;
    plans[c.stableKey] = plan;
    return {
      selectedCheckIn: c.checkIn,
      selectedCheckOut: c.checkOut,
      totalMinor: c.totalMinor,
      currency,
      selectionKey: c.stableKey,
      preferenceScore: c.preferenceScore,
    };
  });
  return { summaries, plans };
}

function withLiveSearch(
  response: PlannerGenerateResponse,
  sessionId: string | null,
  status: LiveSearchStatus,
  datesChecked: string[],
  datesPending: string[],
): PlannerGenerateResponse {
  if (!sessionId) return response;
  return {
    ...response,
    liveSearch: {
      sessionId,
      status,
      datesChecked,
      datesPending,
      comparisonVisible: status === 'comparing',
    },
  };
}

function noMatch(args: {
  datesEvaluated: string[];
  limitations: PlannerLimitation[];
  blocking: PlannerLimitation[];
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
      templateVersion: 'phuket-single-base.v1',
      transferMatrixVersion: 'phuket-area-transfer-matrix.v1',
      scoringVersion: 'score-weights-30-25-20-15-10.v1',
    },
    aiProviderCalls: 0,
  };
}
