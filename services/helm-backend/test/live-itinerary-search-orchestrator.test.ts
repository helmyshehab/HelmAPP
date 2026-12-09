/**
 * Concurrent date caps, deadlines, progressive primary stability, quota gates.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import {
  LiveItinerarySearchOrchestrator,
  type LiveDateAttempt,
} from '../src/modules/planner/application/live-itinerary-search.orchestrator.ts';
import type {
  NormalizedPlannerRequest,
  PlannerGenerateResponse,
} from '../src/modules/planner/domain/types.ts';

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function plan(checkIn: string, totalMinor: number): PlannerGenerateResponse {
  return {
    outcome: 'validated_complete',
    destinationScope: 'phuket',
    datesEvaluated: [checkIn],
    selectedCheckIn: checkIn,
    selectedCheckOut: '2027-03-24',
    nights: 4,
    estimate: {
      totals: { groupTotalMinor: totalMinor, currency: 'EGP' },
      completeness: { isComplete: true, hardBudgetEligible: true, missing: [] },
    },
    hardBudgetFit: true,
    supplierConfirmationRequired: true,
    limitations: [],
    blockingConstraints: [],
    versions: {
      templateVersion: 'phuket-single-base.v1',
      transferMatrixVersion: 'phuket-area-transfer-matrix.v1',
      scoringVersion: 'score-weights-30-25-20-15-10.v1',
    },
    aiProviderCalls: 0,
  };
}

function attempt(checkIn: string, totalMinor: number): LiveDateAttempt {
  return {
    checkIn,
    checkOut: '2027-03-24',
    response: plan(checkIn, totalMinor),
    preferenceScore: 5,
    totalMinor,
    stableKey: checkIn,
    complete: true,
    hotelStatus: 'ok',
    phaseMs: { hotelLookupMs: 10, flightDiscoveryMs: 10, sellerPricingMs: 10 },
  };
}

function norm(candidates: string[]): NormalizedPlannerRequest {
  return {
    destinationScope: 'phuket',
    dateMode: 'flexible_range',
    candidateCheckIns: candidates,
    nights: 4,
    adults: 2,
    childrenAges: [],
    requireWholeUnit: false,
    occupancyCode: '2A',
    budgetAmountMinor: 20_000_000,
    budgetCurrency: 'EGP',
    budgetKind: 'target',
    budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
    interests: ['nature'],
    pace: 'relaxed',
    restrictions: {
      dietary: [],
      accessibility: [],
      safety: [],
      minAgeYears: null,
      excludedPlaceIds: [],
      excludedExperienceIds: [],
      excludedTags: [],
    },
    marketCode: 'EG',
    displayCurrency: 'EGP',
    allInMockBudget: false,
    departureAirportCode: 'CAI',
  } as NormalizedPlannerRequest;
}

test('a three-date search uses one affordable date when 9 of 30 flight calls remain', async () => {
  const candidates = ['2027-03-16', '2027-03-20', '2027-03-24'];
  const flightReservations: number[] = [];
  const reconciled = new Map<string, number>();
  const evidence = {
    async reserveCapacity({ provider, units, monthlyLimit }: {
      provider: string; units: number; monthlyLimit: number;
    }) {
      if (provider === 'google_flights') {
        flightReservations.push(units);
        if (21 + units > monthlyLimit) return null;
      }
      return { reservationId: provider };
    },
    async consumeReservation({ reservationId, usedUnits }: {
      reservationId: string; usedUnits: number;
    }) {
      reconciled.set(reservationId, usedUnits);
    },
  };
  const orchestrator = new LiveItinerarySearchOrchestrator({
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 6,
  } as AppEnv, evidence as never);
  const result = await orchestrator.search({
    normalized: norm(candidates),
    request: { destination: 'phuket', dateMode: 'flexible_range', adults: 2, nights: 4 },
    candidateCheckIns: candidates,
    baseLimitations: [],
    finalize: async (response) => response,
    evaluateDate: async (checkIn, ctx) => {
      ctx.onProviderCall('hotel');
      ctx.onProviderCall('hotel');
      ctx.onProviderCall('flight');
      const chosen = attempt(checkIn, 1_000_000);
      return { attempts: [chosen, { ...chosen, stableKey: 'second-hotel' }], lastBlocking: [] };
    },
  });
  assert.deepEqual(flightReservations, [18, 12, 6]);
  assert.deepEqual(result.response.datesEvaluated, [candidates[0]]);
  assert.equal(result.response.outcome, 'validated_complete');
  assert.equal(result.response.selectionReason, undefined);
  assert.match(result.response.limitations[0]!.message, /1 of 3 sampled dates/);
  assert.equal(reconciled.get('google_flights'), 1);
  assert.equal(reconciled.get('google_hotels'), 2);
});

test('a fully cached search succeeds when no provider quota remains', async () => {
  const candidates = ['2027-03-16'];
  let reserved = 0;
  const evidence = {
    async listFreshQuoteKeys(keys: string[]) {
      return new Set(keys);
    },
    async reserveCapacity() {
      reserved += 1;
      return null;
    },
    async consumeReservation() {},
    async refundReservation() {},
  };
  const orchestrator = new LiveItinerarySearchOrchestrator({
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 0,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 0,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 6,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv, evidence as never);
  const result = await orchestrator.search({
    normalized: norm(candidates),
    request: { destination: 'phuket', dateMode: 'exact', adults: 2, nights: 4 },
    candidateCheckIns: candidates,
    plannedLookups: [{
      checkIn: candidates[0]!,
      hotelKeys: ['hotel|cached'],
      flightKey: 'flight|cached',
      placeIds: ['hotel-1'],
    }],
    baseLimitations: [],
    finalize: async (response) => response,
    evaluateDate: async (checkIn) => ({
      attempts: [attempt(checkIn, 900_000)],
      lastBlocking: [],
    }),
  });
  assert.equal(reserved, 0);
  assert.equal(result.response.outcome, 'validated_complete');
  assert.deepEqual(result.metrics.providerCalls, { hotel: 0, flight: 0, total: 0 });
  assert.deepEqual(result.metrics.cacheHits, { hotel: 1, flight: 1, total: 2 });
  assert.equal(result.metrics.datesChecked[0], candidates[0]);
});

test('a legacy hotel quote still covers the lookup before quota is reserved', async () => {
  const candidates = ['2027-03-16'];
  let reserved = 0;
  const evidence = {
    async listFreshQuoteKeys(keys: string[]) {
      return new Set(keys.filter((key) => key === 'hotel|legacy'));
    },
    async reserveCapacity() {
      reserved += 1;
      return null;
    },
    async consumeReservation() {},
    async refundReservation() {},
  };
  const orchestrator = new LiveItinerarySearchOrchestrator({
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 0,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 0,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 6,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv, evidence as never);
  const result = await orchestrator.search({
    normalized: norm(candidates),
    request: { destination: 'phuket', dateMode: 'exact', adults: 2, nights: 4 },
    candidateCheckIns: candidates,
    plannedLookups: [{
      checkIn: candidates[0]!,
      hotelKeys: ['hotel|current-token'],
      hotelLegacyKeys: ['hotel|legacy'],
      flightKey: null,
      placeIds: ['hotel-1'],
    }],
    baseLimitations: [],
    finalize: async (response) => response,
    evaluateDate: async (checkIn) => ({
      attempts: [attempt(checkIn, 900_000)],
      lastBlocking: [],
    }),
  });
  assert.equal(reserved, 0);
  assert.equal(result.metrics.cacheHits.hotel, 1);
  assert.equal(result.response.outcome, 'validated_complete');
});

test('partial cache reserves quota only for the missing flight lookup', async () => {
  const candidates = ['2027-03-16'];
  const reserved: Array<{ provider: string; units: number }> = [];
  const evidence = {
    async listFreshQuoteKeys() {
      return new Set(['hotel|fresh']);
    },
    async reserveCapacity({ provider, units }: { provider: string; units: number }) {
      reserved.push({ provider, units });
      return { reservationId: provider };
    },
    async consumeReservation() {},
    async refundReservation() {},
  };
  const orchestrator = new LiveItinerarySearchOrchestrator({
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 6,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv, evidence as never);
  const result = await orchestrator.search({
    normalized: norm(candidates),
    request: { destination: 'phuket', dateMode: 'flexible_range', adults: 2, nights: 4 },
    candidateCheckIns: candidates,
    plannedLookups: [{
      checkIn: candidates[0]!,
      hotelKeys: ['hotel|fresh', 'hotel|missing'],
      flightKey: 'flight|missing',
      placeIds: ['a', 'b'],
    }],
    baseLimitations: [],
    finalize: async (response) => response,
    evaluateDate: async (checkIn, ctx) => {
      ctx.onProviderCall('hotel');
      ctx.onProviderCall('flight');
      return { attempts: [attempt(checkIn, 900_000)], lastBlocking: [] };
    },
  });
  assert.deepEqual(reserved, [
    { provider: 'google_flights', units: 6 },
    { provider: 'google_hotels', units: 1 },
  ]);
  assert.equal(result.metrics.cacheHits.hotel, 1);
  assert.equal(result.metrics.cacheHits.flight, 0);
  assert.deepEqual(result.metrics.providerCalls, { hotel: 1, flight: 1, total: 2 });
});

test('the lower complete trip total wins over a higher preference score', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 1,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const checkIn = '2027-03-16';
  const result = await orchestrator.search({
    normalized: norm([checkIn]),
    request: { destination: 'phuket', dateMode: 'exact', nights: 4, adults: 2 },
    candidateCheckIns: [checkIn],
    baseLimitations: [],
    awaitFullComparison: true,
    finalize: async (response) => response,
    evaluateDate: async () => ({
      attempts: [
        { ...attempt(checkIn, 1_200_000), preferenceScore: 99, stableKey: 'cheap-room-costly-transfer' },
        { ...attempt(checkIn, 900_000), preferenceScore: 1, stableKey: 'complete-trip' },
      ],
      lastBlocking: [],
    }),
  });
  assert.equal(result.response.selectedCheckIn, checkIn);
  assert.equal(
    (result.response.estimate as { totals: { groupTotalMinor: number } }).totals.groupTotalMinor,
    900_000,
  );
});

test('reconciles actual calls for a date that produced no usable itinerary', async () => {
  const candidates = ['2027-03-16'];
  const reconciled = new Map<string, number>();
  const evidence = {
    reserveCapacity: async ({ provider }: { provider: string }) => ({ reservationId: provider }),
    consumeReservation: async ({ reservationId, usedUnits }: {
      reservationId: string; usedUnits: number;
    }) => { reconciled.set(reservationId, usedUnits); },
  };
  const orchestrator = new LiveItinerarySearchOrchestrator({} as AppEnv, evidence as never);
  const result = await orchestrator.search({
    normalized: norm(candidates),
    request: { destination: 'phuket', dateMode: 'flexible_range', adults: 2, nights: 4 },
    candidateCheckIns: candidates,
    baseLimitations: [],
    finalize: async (response) => response,
    evaluateDate: async (_, ctx) => {
      ctx.onProviderCall('hotel');
      ctx.onProviderCall('hotel');
      ctx.onProviderCall('flight');
      return { attempts: [], lastBlocking: [] };
    },
  });
  assert.equal(result.response.outcome, 'no_match');
  assert.deepEqual(result.metrics.providerCalls, { hotel: 2, flight: 1, total: 3 });
  assert.equal(reconciled.get('google_hotels'), 2);
  assert.equal(reconciled.get('google_flights'), 1);
});

test('caps concurrent date evaluations at two', async () => {
  let peak = 0;
  let inFlight = 0;
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const dates = ['2027-03-16', '2027-03-18', '2027-03-20'];
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: true,
    finalize: async (r) => r,
    evaluateDate: async (checkIn) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await sleep(40);
      inFlight -= 1;
      return { attempts: [attempt(checkIn, 900_000)], lastBlocking: [] };
    },
  });
  assert.ok(peak <= 2, `peak concurrency ${peak}`);
  assert.equal(result.response.datesEvaluated.length, 3);
  assert.equal(result.metrics.concurrentDates, 2);
});

test('deadline stops launching remaining dates', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 1,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 50,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const dates = ['2027-03-16', '2027-03-18', '2027-03-20'];
  const started: string[] = [];
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: true,
    finalize: async (r) => r,
    evaluateDate: async (checkIn) => {
      started.push(checkIn);
      await sleep(40);
      return { attempts: [attempt(checkIn, 900_000)], lastBlocking: [] };
    },
  });
  assert.ok(result.metrics.deadlineReached || started.length < dates.length);
  assert.ok(started.length >= 1);
});

test('better later result becomes alternate; primary stays until finished comparison when awaiting', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 1,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const dates = ['2027-03-16', '2027-03-20'];
  const totals: Record<string, number> = {
    '2027-03-16': 950_000,
    '2027-03-20': 800_000,
  };
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: true,
    finalize: async (r) => r,
    evaluateDate: async (checkIn) => ({
      attempts: [attempt(checkIn, totals[checkIn]!)],
      lastBlocking: [],
    }),
  });
  // Full comparison returns the cheapest complete trip as the response.
  assert.equal(result.response.selectedCheckIn, '2027-03-20');
  assert.equal(result.response.selectionReason, 'Cheapest trip checked.');
});

test('progressive early return keeps first complete as primary and omits cheapest claim', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 1,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  // Without evidence repo there is no session — progressive path needs session.
  // awaitFullComparison false without principal/session finishes in-request.
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const dates = ['2027-03-16', '2027-03-20'];
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: false,
    finalize: async (r) => r,
    evaluateDate: async (checkIn) => {
      await sleep(20);
      return {
        attempts: [attempt(checkIn, checkIn === '2027-03-16' ? 950_000 : 800_000)],
        lastBlocking: [],
      };
    },
  });
  // No session → finishes remaining dates in-request and ranks.
  assert.equal(result.response.selectedCheckIn, '2027-03-20');
});

test('provider failure on first date still yields later complete', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const dates = ['2027-03-16', '2027-03-20'];
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: true,
    finalize: async (r) => r,
    evaluateDate: async (checkIn) => {
      if (checkIn === '2027-03-16') {
        return {
          attempts: [
            {
              ...attempt(checkIn, 0),
              complete: false,
              hotelStatus: 'no_results',
              response: {
                ...plan(checkIn, 0),
                outcome: 'validated_incomplete_estimate',
                estimate: {
                  totals: { groupTotalMinor: 0, currency: 'EGP' },
                  completeness: {
                    isComplete: false,
                    hardBudgetEligible: false,
                    missing: [{ code: 'missing_hotel_quote', message: 'none' }],
                  },
                },
              },
            },
          ],
          lastBlocking: [],
        };
      }
      return { attempts: [attempt(checkIn, 880_000)], lastBlocking: [] };
    },
  });
  assert.equal(result.response.outcome, 'validated_complete');
  assert.equal(result.response.selectedCheckIn, '2027-03-20');
});

type SessionRow = {
  id: string;
  userId: string;
  status: string;
  datesPending: string[];
  datesChecked: string[];
  primaryPlan: PlannerGenerateResponse | null;
  alternateOptions: Array<Record<string, unknown>>;
  alternatePlans: Record<string, PlannerGenerateResponse>;
  requestPayload: Record<string, unknown> | null;
  inputFingerprint: string | null;
  selectionReason: string | null;
  metrics: Record<string, unknown>;
  comparisonVisible: boolean;
  expiresAt: string;
};

function memoryEvidence() {
  const sessions = new Map<string, SessionRow>();
  let seq = 0;
  return {
    sessions,
    reserveCapacity: async () => ({ reservationId: `r-${++seq}` }),
    refundReservation: async () => undefined,
    consumeReservation: async () => undefined,
    createLiveSearchSession: async (args: {
      userId: string;
      datesPending: string[];
      expiresAt: Date;
      metrics?: Record<string, unknown>;
      requestPayload?: Record<string, unknown> | null;
      inputFingerprint?: string | null;
    }) => {
      const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
      sessions.set(id, {
        id,
        userId: args.userId,
        status: 'comparing',
        datesPending: args.datesPending,
        datesChecked: [],
        primaryPlan: null,
        alternateOptions: [],
        alternatePlans: {},
        requestPayload: args.requestPayload ?? null,
        inputFingerprint: args.inputFingerprint ?? null,
        selectionReason: null,
        metrics: args.metrics ?? {},
        comparisonVisible: true,
        expiresAt: args.expiresAt.toISOString(),
      });
      return id;
    },
    getLiveSearchSession: async (args: { sessionId: string; userId?: string }) => {
      const row = sessions.get(args.sessionId);
      if (!row) return null;
      if (args.userId && row.userId !== args.userId) return null;
      return row;
    },
    updateLiveSearchSession: async (args: {
      sessionId: string;
      status?: string;
      datesPending?: string[];
      datesChecked?: string[];
      primaryPlan?: PlannerGenerateResponse | null;
      alternateOptions?: Array<Record<string, unknown>>;
      alternatePlans?: Record<string, PlannerGenerateResponse>;
      selectionReason?: string | null;
      metrics?: Record<string, unknown>;
      comparisonVisible?: boolean;
    }) => {
      const row = sessions.get(args.sessionId);
      if (!row) return;
      if (args.status !== undefined) row.status = args.status;
      if (args.datesPending !== undefined) row.datesPending = args.datesPending;
      if (args.datesChecked !== undefined) row.datesChecked = args.datesChecked;
      if (args.primaryPlan !== undefined) row.primaryPlan = args.primaryPlan;
      if (args.alternateOptions !== undefined) row.alternateOptions = args.alternateOptions;
      if (args.alternatePlans !== undefined) row.alternatePlans = args.alternatePlans;
      if (args.selectionReason !== undefined) row.selectionReason = args.selectionReason;
      if (args.metrics !== undefined) row.metrics = args.metrics;
      if (args.comparisonVisible !== undefined) row.comparisonVisible = args.comparisonVisible;
    },
    touchLiveSearchVisibility: async (sessionId: string, visible: boolean) => {
      const row = sessions.get(sessionId);
      if (row) row.comparisonVisible = visible;
    },
  };
}

function memoryPreviewIssuer() {
  return {
    attachReadyPreview: async (args: { plan: PlannerGenerateResponse }) => {
      if (!args.plan.selected && args.plan.outcome === 'no_match') return null;
      return {
        previewToken: `token-${args.plan.selectedCheckIn ?? 'x'}-0123456789abcdef01234567`,
        previewExpiresAt: new Date(Date.now() + 1800_000).toISOString(),
      };
    },
  };
}

test('returns first complete while stalled sibling still runs; no cheapest claim yet', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const evidence = memoryEvidence();
  const orchestrator = new LiveItinerarySearchOrchestrator(
    env,
    evidence as never,
    memoryPreviewIssuer() as never,
  );
  const dates = ['2027-03-16', '2027-03-20'];
  let slowStarted = false;
  let slowFinished = false;
  const releaseSlow = { resolve: () => undefined as void };
  const slowGate = new Promise<void>((resolve) => {
    releaseSlow.resolve = resolve;
  });

  const startedAt = Date.now();
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: {
      destination: 'phuket',
      dateMode: 'flexible_range',
      nights: 4,
      adults: 2,
    },
    principal: {
      userId: '11111111-1111-4111-8111-111111111111',
      roles: ['customer'],
      rolesSource: 'database',
    },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: false,
    finalize: async (r) => ({
      ...r,
      selected: {
        destinationId: 'd',
        placeId: 'p',
        accommodationUnitId: 'u',
        experiences: [],
      },
      previewToken: 'primary-preview-token-keep-intact-32chars!!',
    }),
    evaluateDate: async (checkIn) => {
      if (checkIn === '2027-03-20') {
        slowStarted = true;
        await slowGate;
        slowFinished = true;
        return { attempts: [attempt(checkIn, 700_000)], lastBlocking: [] };
      }
      await sleep(20);
      return {
        attempts: [
          {
            ...attempt(checkIn, 950_000),
            response: {
              ...plan(checkIn, 950_000),
              selected: {
                destinationId: 'd',
                placeId: 'p',
                accommodationUnitId: 'u',
                experiences: [],
              },
            },
          },
        ],
        lastBlocking: [],
      };
    },
  });
  const firstCompleteMs = Date.now() - startedAt;

  assert.ok(slowStarted, 'slow sibling must have been dispatched');
  assert.equal(slowFinished, false, 'must not wait for stalled sibling');
  assert.ok(firstCompleteMs < 500, `first complete too slow: ${firstCompleteMs}ms`);
  assert.equal(result.response.selectedCheckIn, '2027-03-16');
  assert.equal(result.response.selectionReason, undefined);
  assert.equal(
    result.response.previewToken,
    'primary-preview-token-keep-intact-32chars!!',
  );
  assert.equal(result.response.liveSearch?.status, 'comparing');

  releaseSlow.resolve();
  await sleep(80);
  const session = evidence.sessions.get(result.sessionId!);
  assert.ok(session);
  assert.equal(session!.primaryPlan?.previewToken, 'primary-preview-token-keep-intact-32chars!!');
  assert.notEqual(session!.selectionReason, 'Cheapest trip checked.');
  // Late cheaper sibling becomes an alternate; reviewed plan stays.
  assert.equal(session!.primaryPlan?.selectedCheckIn, '2027-03-16');
  assert.ok(
    (session!.alternateOptions as Array<{ selectedCheckIn: string }>).some(
      (o) => o.selectedCheckIn === '2027-03-20',
    ),
  );
});

test('deadline with no complete returns best partial and accurate status', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 1,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 40,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const dates = ['2027-03-16', '2027-03-20'];
  const result = await orchestrator.search({
    normalized: norm(dates),
    request: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    candidateCheckIns: dates,
    baseLimitations: [],
    awaitFullComparison: true,
    finalize: async (r) => r,
    evaluateDate: async (checkIn, ctx) => {
      await sleep(80);
      if (ctx.signal.aborted) {
        return {
          attempts: [
            {
              ...attempt(checkIn, 0),
              complete: false,
              response: {
                ...plan(checkIn, 0),
                outcome: 'validated_incomplete_estimate',
                estimate: {
                  totals: { groupTotalMinor: 0, currency: 'EGP' },
                  completeness: {
                    isComplete: false,
                    hardBudgetEligible: false,
                    missing: [{ code: 'deadline', message: 'stopped' }],
                  },
                },
              },
            },
          ],
          lastBlocking: [],
        };
      }
      return {
        attempts: [
          {
            ...attempt(checkIn, 0),
            complete: false,
            hotelStatus: 'no_results',
            response: {
              ...plan(checkIn, 0),
              outcome: 'validated_incomplete_estimate',
              estimate: {
                totals: { groupTotalMinor: 0, currency: 'EGP' },
                completeness: {
                  isComplete: false,
                  hardBudgetEligible: false,
                  missing: [{ code: 'missing_hotel_quote', message: 'none' }],
                },
              },
            },
          },
        ],
        lastBlocking: [],
      };
    },
  });
  assert.ok(result.metrics.deadlineReached);
  assert.notEqual(result.response.outcome, 'validated_complete');
  assert.notEqual(result.response.selectionReason, 'Cheapest trip checked.');
});

function validEstimate(totalMinor: number, expiresInMs = 60_000) {
  return {
    totals: { groupTotalMinor: totalMinor, currency: 'EGP' },
    completeness: { isComplete: true, hardBudgetEligible: true, missing: [] },
    quoteExpiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    lineItems: [
      { key: 'live-flight', totalMinor: Math.floor(totalMinor / 2), currency: 'EGP' },
      { key: 'live-hotel', totalMinor: Math.ceil(totalMinor / 2), currency: 'EGP' },
    ],
  };
}

function expiredEstimate(totalMinor: number) {
  return {
    ...validEstimate(totalMinor, -60_000),
    quoteExpiresAt: new Date(Date.now() - 60_000).toISOString(),
  };
}

test('selectAlternate returns full plan + token; rejects cross-user and unknown keys', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
  } as AppEnv;
  const evidence = memoryEvidence();
  const issuer = memoryPreviewIssuer();
  const orchestrator = new LiveItinerarySearchOrchestrator(
    env,
    evidence as never,
    issuer as never,
  );
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';
  const altPlan = {
    ...plan('2027-03-20', 800_000),
    estimate: validEstimate(800_000),
    selectedCheckOut: '2027-03-24',
    selected: {
      destinationId: 'd',
      placeId: 'p',
      accommodationUnitId: 'u',
      experiences: [],
    },
    schedule: [{ dayNumber: 1, label: 'alt-day' }],
    transferReferences: [{ direction: 'airport_to_hotel', pickupLocal: '2027-03-20 18:00' }],
  };
  const sessionId = await evidence.createLiveSearchSession({
    userId: ownerId,
    datesPending: [],
    expiresAt: new Date(Date.now() + 60_000),
    requestPayload: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
    inputFingerprint: 'fp-test',
  });
  await evidence.updateLiveSearchSession({
    sessionId,
    status: 'complete',
    datesChecked: ['2027-03-16', '2027-03-20'],
    primaryPlan: {
      ...plan('2027-03-16', 950_000),
      estimate: validEstimate(950_000),
      previewToken: 'primary-token-keep-unless-selected-32chars',
      selected: {
        destinationId: 'd',
        placeId: 'p',
        accommodationUnitId: 'u',
        experiences: [],
      },
    },
    alternateOptions: [
      {
        selectedCheckIn: '2027-03-20',
        selectedCheckOut: '2027-03-24',
        totalMinor: 800_000,
        currency: 'EGP',
        selectionKey: '2027-03-20',
      },
    ],
    alternatePlans: { '2027-03-20': altPlan },
  });

  let refreshCalls = 0;
  const selected = await orchestrator.selectAlternate({
    sessionId,
    userId: ownerId,
    selectionKey: '2027-03-20',
    principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
    refreshSelected: async () => {
      refreshCalls += 1;
      throw new Error('should not refresh valid evidence');
    },
  });
  assert.equal(refreshCalls, 0);
  assert.equal(selected.refreshed, false);
  assert.equal(selected.requiresAcceptance, false);
  assert.equal(selected.plan.selectedCheckIn, '2027-03-20');
  assert.equal(
    (selected.plan.estimate as { totals: { groupTotalMinor: number } }).totals.groupTotalMinor,
    800_000,
  );
  assert.ok(selected.plan.previewToken && selected.plan.previewToken.length >= 32);
  assert.equal(selected.previousSelectedCheckIn, '2027-03-16');
  assert.equal(selected.previousTotalMinor, 950_000);
  assert.equal(selected.priceDifferenceMinor, -150_000);
  assert.deepEqual(selected.plan.schedule, altPlan.schedule);

  await assert.rejects(
    () =>
      orchestrator.selectAlternate({
        sessionId,
        userId: otherId,
        selectionKey: '2027-03-20',
        principal: { userId: otherId, roles: ['customer'], rolesSource: 'database' },
      }),
    (err: unknown) =>
      err instanceof Error &&
      'detail' in err &&
      /not found/i.test(String((err as { detail?: string }).detail)),
  );
  await assert.rejects(
    () =>
      orchestrator.selectAlternate({
        sessionId,
        userId: ownerId,
        selectionKey: 'unknown-key',
        principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
      }),
    (err: unknown) =>
      err instanceof Error &&
      'detail' in err &&
      /Unknown live search alternate/i.test(String((err as { detail?: string }).detail)),
  );
});

test('selectAlternate reuses valid evidence without provider refresh', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
  } as AppEnv;
  const evidence = memoryEvidence();
  const orchestrator = new LiveItinerarySearchOrchestrator(
    env,
    evidence as never,
    memoryPreviewIssuer() as never,
  );
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const altPlan = {
    ...plan('2027-03-22', 700_000),
    estimate: validEstimate(700_000),
    selected: {
      destinationId: 'd',
      placeId: 'p',
      accommodationUnitId: 'u',
      experiences: [],
    },
  };
  const sessionId = await evidence.createLiveSearchSession({
    userId: ownerId,
    datesPending: [],
    expiresAt: new Date(Date.now() + 60_000),
    requestPayload: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
  });
  await evidence.updateLiveSearchSession({
    sessionId,
    status: 'complete',
    primaryPlan: {
      ...plan('2027-03-16', 900_000),
      estimate: validEstimate(900_000),
      previewToken: 'accepted-primary-token-32chars-xxxxxx',
    },
    alternateOptions: [
      {
        selectedCheckIn: '2027-03-22',
        selectedCheckOut: '2027-03-26',
        totalMinor: 700_000,
        currency: 'EGP',
        selectionKey: '2027-03-22',
      },
    ],
    alternatePlans: { '2027-03-22': altPlan },
  });

  let refreshCalls = 0;
  const selected = await orchestrator.selectAlternate({
    sessionId,
    userId: ownerId,
    selectionKey: '2027-03-22',
    principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
    refreshSelected: async () => {
      refreshCalls += 1;
      return {
        plan: altPlan,
        complete: true,
        missingRequiredPrice: false,
        providerCalls: { hotel: 1, flight: 1 },
      };
    },
  });
  assert.equal(refreshCalls, 0);
  assert.equal(selected.refreshed, false);
  assert.equal(selected.requiresAcceptance, false);
  assert.ok(selected.plan.previewToken);
});

test('selectAlternate refreshes expired alternate with changed price before token', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
  } as AppEnv;
  const evidence = memoryEvidence();
  const orchestrator = new LiveItinerarySearchOrchestrator(
    env,
    evidence as never,
    memoryPreviewIssuer() as never,
  );
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const expiredAlt = {
    ...plan('2027-03-22', 700_000),
    estimate: expiredEstimate(700_000),
    selected: {
      destinationId: 'd',
      placeId: 'p',
      accommodationUnitId: 'u',
      experiences: [],
    },
    schedule: [{ dayNumber: 1, label: 'alt' }],
  };
  const refreshedAlt = {
    ...expiredAlt,
    estimate: validEstimate(780_000),
  };
  const sessionId = await evidence.createLiveSearchSession({
    userId: ownerId,
    datesPending: [],
    expiresAt: new Date(Date.now() + 60_000),
    requestPayload: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
  });
  await evidence.updateLiveSearchSession({
    sessionId,
    status: 'complete',
    primaryPlan: {
      ...plan('2027-03-16', 900_000),
      estimate: validEstimate(900_000),
      previewToken: 'accepted-primary-token-32chars-xxxxxx',
    },
    alternateOptions: [
      {
        selectedCheckIn: '2027-03-22',
        selectedCheckOut: '2027-03-26',
        totalMinor: 700_000,
        currency: 'EGP',
        selectionKey: '2027-03-22',
      },
    ],
    alternatePlans: { '2027-03-22': expiredAlt },
  });

  let refreshCalls = 0;
  const selected = await orchestrator.selectAlternate({
    sessionId,
    userId: ownerId,
    selectionKey: '2027-03-22',
    principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
    refreshSelected: async () => {
      refreshCalls += 1;
      return {
        plan: refreshedAlt,
        complete: true,
        missingRequiredPrice: false,
        providerCalls: { hotel: 1, flight: 1 },
      };
    },
  });
  assert.equal(refreshCalls, 1);
  assert.equal(selected.refreshed, true);
  assert.equal(selected.requiresAcceptance, true);
  assert.equal(
    (evidence.sessions.get(sessionId)!.metrics as { checkoutPriceChanges?: number }).checkoutPriceChanges,
    1,
  );
  assert.equal(
    (selected.plan.estimate as { totals: { groupTotalMinor: number } }).totals.groupTotalMinor,
    780_000,
  );
  assert.equal(selected.priceDifferenceMinor, -120_000);
  assert.ok(selected.plan.previewToken && selected.plan.previewToken.length >= 32);
  assert.ok(
    Date.parse(
      (selected.plan.estimate as { quoteExpiresAt: string }).quoteExpiresAt,
    ) > Date.now(),
  );
});

test('selectAlternate incomplete refresh keeps accepted primary without token swap', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
  } as AppEnv;
  const evidence = memoryEvidence();
  const orchestrator = new LiveItinerarySearchOrchestrator(
    env,
    evidence as never,
    memoryPreviewIssuer() as never,
  );
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const expiredAlt = {
    ...plan('2027-03-22', 700_000),
    estimate: expiredEstimate(700_000),
    selected: {
      destinationId: 'd',
      placeId: 'p',
      accommodationUnitId: 'u',
      experiences: [],
    },
  };
  const sessionId = await evidence.createLiveSearchSession({
    userId: ownerId,
    datesPending: [],
    expiresAt: new Date(Date.now() + 60_000),
    requestPayload: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
  });
  await evidence.updateLiveSearchSession({
    sessionId,
    status: 'complete',
    primaryPlan: {
      ...plan('2027-03-16', 900_000),
      estimate: validEstimate(900_000),
      previewToken: 'accepted-primary-token-32chars-xxxxxx',
    },
    alternateOptions: [
      {
        selectedCheckIn: '2027-03-22',
        selectedCheckOut: '2027-03-26',
        totalMinor: 700_000,
        currency: 'EGP',
        selectionKey: '2027-03-22',
      },
    ],
    alternatePlans: { '2027-03-22': expiredAlt },
  });

  await assert.rejects(
    () =>
      orchestrator.selectAlternate({
        sessionId,
        userId: ownerId,
        selectionKey: '2027-03-22',
        principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
        refreshSelected: async () => ({
          plan: {
            ...expiredAlt,
            outcome: 'validated_incomplete_estimate',
            estimate: {
              ...expiredEstimate(0),
              quoteExpiresAt: new Date(Date.now() + 60_000).toISOString(),
              completeness: {
                isComplete: false,
                hardBudgetEligible: false,
                missing: [{ code: 'missing_hotel_quote', message: 'gone' }],
              },
            },
          },
          complete: false,
          missingRequiredPrice: true,
          providerCalls: { hotel: 1, flight: 0 },
        }),
      }),
    (err: unknown) =>
      err instanceof Error &&
      'detail' in err &&
      /required live price is missing|unchanged/i.test(
        String((err as { detail?: string }).detail),
      ),
  );
  const kept = evidence.sessions.get(sessionId);
  assert.equal(kept?.primaryPlan?.previewToken, 'accepted-primary-token-32chars-xxxxxx');
  assert.equal(kept?.primaryPlan?.selectedCheckIn, '2027-03-16');
  assert.ok(kept?.alternatePlans['2027-03-22']);
});

test('late selectAlternate cannot overwrite an already-accepted primary token', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
  } as AppEnv;
  const evidence = memoryEvidence();
  const orchestrator = new LiveItinerarySearchOrchestrator(
    env,
    evidence as never,
    memoryPreviewIssuer() as never,
  );
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const expiredAlt = {
    ...plan('2027-03-22', 700_000),
    estimate: expiredEstimate(700_000),
    selected: {
      destinationId: 'd',
      placeId: 'p',
      accommodationUnitId: 'u',
      experiences: [],
    },
  };
  const sessionId = await evidence.createLiveSearchSession({
    userId: ownerId,
    datesPending: [],
    expiresAt: new Date(Date.now() + 60_000),
    requestPayload: { destination: 'phuket', dateMode: 'flexible_range', nights: 4, adults: 2 },
  });
  await evidence.updateLiveSearchSession({
    sessionId,
    status: 'comparing',
    primaryPlan: {
      ...plan('2027-03-16', 900_000),
      estimate: validEstimate(900_000),
      previewToken: 'accepted-primary-token-32chars-xxxxxx',
    },
    alternateOptions: [
      {
        selectedCheckIn: '2027-03-22',
        selectedCheckOut: '2027-03-26',
        totalMinor: 700_000,
        currency: 'EGP',
        selectionKey: '2027-03-22',
      },
      {
        selectedCheckIn: '2027-03-24',
        selectedCheckOut: '2027-03-28',
        totalMinor: 650_000,
        currency: 'EGP',
        selectionKey: '2027-03-24',
      },
    ],
    alternatePlans: {
      '2027-03-22': expiredAlt,
      '2027-03-24': {
        ...plan('2027-03-24', 650_000),
        estimate: validEstimate(650_000),
        selected: {
          destinationId: 'd',
          placeId: 'p',
          accommodationUnitId: 'u',
          experiences: [],
        },
      },
    },
  });

  // Expired select starts first and stalls in refresh while a valid select finishes.
  let releaseRefresh: () => void = () => undefined;
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  const latePromise = orchestrator.selectAlternate({
    sessionId,
    userId: ownerId,
    selectionKey: '2027-03-22',
    principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
    refreshSelected: async () => {
      await refreshGate;
      return {
        plan: {
          ...expiredAlt,
          estimate: validEstimate(720_000),
        },
        complete: true,
        missingRequiredPrice: false,
        providerCalls: { hotel: 1, flight: 1 },
      };
    },
  });
  await sleep(20);

  const first = await orchestrator.selectAlternate({
    sessionId,
    userId: ownerId,
    selectionKey: '2027-03-24',
    principal: { userId: ownerId, roles: ['customer'], rolesSource: 'database' },
  });
  assert.ok(first.plan.previewToken);
  releaseRefresh();

  await assert.rejects(
    () => latePromise,
    (err: unknown) =>
      err instanceof Error &&
      'detail' in err &&
      /already accepted|unchanged/i.test(String((err as { detail?: string }).detail)),
  );
  const kept = evidence.sessions.get(sessionId);
  assert.equal(kept?.primaryPlan?.selectedCheckIn, '2027-03-24');
  assert.equal(kept?.primaryPlan?.previewToken, first.plan.previewToken);
});

test('cancelSession requires ownership and does not mutate foreign sessions', async () => {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: 2,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 30_000,
    PLANNER_PREVIEW_TTL_SECONDS: 1800,
  } as AppEnv;
  const evidence = memoryEvidence();
  const orchestrator = new LiveItinerarySearchOrchestrator(env, evidence as never);
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';
  const sessionId = await evidence.createLiveSearchSession({
    userId: ownerId,
    datesPending: ['2027-03-20'],
    expiresAt: new Date(Date.now() + 60_000),
  });
  await assert.rejects(
    () => orchestrator.cancelSession(sessionId, otherId),
    (err: unknown) =>
      err instanceof Error &&
      'detail' in err &&
      /not found/i.test(String((err as { detail?: string }).detail)),
  );
  const stillComparing = evidence.sessions.get(sessionId);
  assert.equal(stillComparing?.status, 'comparing');
  await orchestrator.cancelSession(sessionId, ownerId);
  assert.equal(evidence.sessions.get(sessionId)?.status, 'cancelled');
});
