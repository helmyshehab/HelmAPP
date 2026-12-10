/**
 * Deterministic live-search latency baseline vs concurrent orchestrator.
 * Uses labeled fixture delays (no credentials / tokens / PII in metrics).
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import { LiveItinerarySearchOrchestrator } from '../src/modules/planner/application/live-itinerary-search.orchestrator.ts';
import type { LiveDateAttempt, LiveDateEvalContext } from '../src/modules/planner/application/live-itinerary-search.orchestrator.ts';
import type {
  NormalizedPlannerRequest,
  PlannerGenerateResponse,
} from '../src/modules/planner/domain/types.ts';
import { emptyLiveSearchMetrics } from '../src/modules/planner/domain/quotes/live-search-metrics.ts';

const HOTEL_MS = 80;
const FLIGHT_MS = 120;
const SELLER_MS = 60;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function basePlan(checkIn: string, complete: boolean, totalMinor: number): PlannerGenerateResponse {
  return {
    outcome: complete ? 'validated_complete' : 'validated_incomplete_estimate',
    destinationScope: 'phuket',
    datesEvaluated: [checkIn],
    selectedCheckIn: checkIn,
    selectedCheckOut: checkOutFrom(checkIn, 4),
    nights: 4,
    estimate: {
      totals: { groupTotalMinor: totalMinor, currency: 'EGP' },
      completeness: {
        isComplete: complete,
        hardBudgetEligible: complete,
        missing: complete
          ? []
          : [{ code: 'missing_hotel_quote', message: 'Hotel quote missing' }],
      },
    },
    hardBudgetFit: true,
    supplierConfirmationRequired: true,
    limitations: complete
      ? []
      : [{ code: 'missing_hotel_quote', message: 'Hotel quote missing' }],
    blockingConstraints: [],
    versions: {
      templateVersion: 'phuket-single-base.v1',
      transferMatrixVersion: 'phuket-area-transfer-matrix.v1',
      scoringVersion: 'score-weights-30-25-20-15-10.v1',
    },
    aiProviderCalls: 0,
  };
}

function checkOutFrom(checkIn: string, nights: number): string {
  const d = new Date(`${checkIn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + nights);
  return d.toISOString().slice(0, 10);
}

function makeAttempt(
  checkIn: string,
  opts: { complete: boolean; totalMinor: number; hotelFail?: boolean },
): LiveDateAttempt {
  return {
    checkIn,
    checkOut: checkOutFrom(checkIn, 4),
    response: basePlan(checkIn, opts.complete, opts.totalMinor),
    preferenceScore: 10,
    totalMinor: opts.totalMinor,
    stableKey: `${checkIn}|hotel`,
    complete: opts.complete,
    hotelStatus: opts.hotelFail ? 'no_results' : 'ok',
    phaseMs: {
      hotelLookupMs: HOTEL_MS,
      flightDiscoveryMs: opts.complete ? FLIGHT_MS : 0,
      sellerPricingMs: opts.complete ? SELLER_MS : 0,
    },
  };
}

async function evaluateWithFixtures(
  checkIn: string,
  scenario: 'exact' | 'flexible_range' | 'flexible_month' | 'slow_provider',
  onProviderCall: LiveDateEvalContext['onProviderCall'],
): Promise<{ attempts: LiveDateAttempt[]; lastBlocking: [] }> {
  onProviderCall('hotel');
  await sleep(HOTEL_MS);
  if (scenario === 'slow_provider' && checkIn === '2027-03-16') {
    await sleep(200);
    return {
      attempts: [makeAttempt(checkIn, { complete: false, totalMinor: 0, hotelFail: true })],
      lastBlocking: [],
    };
  }
  if (checkIn === '2027-03-16' && scenario !== 'exact') {
    // First flexible sample: no hotel quote — later dates complete.
    return {
      attempts: [makeAttempt(checkIn, { complete: false, totalMinor: 0, hotelFail: true })],
      lastBlocking: [],
    };
  }
  await sleep(FLIGHT_MS);
  await sleep(SELLER_MS);
  for (let i = 0; i < 3; i++) onProviderCall('flight');
  const totals: Record<string, number> = {
    '2027-03-16': 900_000,
    '2027-03-20': 850_000,
    '2027-03-24': 800_000,
    '2027-03-01': 880_000,
    '2027-03-15': 870_000,
    '2027-03-31': 860_000,
  };
  return {
    attempts: [
      makeAttempt(checkIn, {
        complete: true,
        totalMinor: totals[checkIn] ?? 900_000,
      }),
    ],
    lastBlocking: [],
  };
}

function normalized(
  dateMode: NormalizedPlannerRequest['dateMode'],
  candidates: string[],
): NormalizedPlannerRequest {
  return {
    destination: 'phuket',
    dateMode,
    nights: 4,
    adults: 2,
    childrenAges: [],
    childCount: 0,
    occupancyCode: '2A',
    interestTags: ['nature'],
    pace: 'relaxed',
    budgetKind: 'target',
    budgetAmountMinor: 20_000_000,
    budgetCurrency: 'EGP',
    displayCurrency: 'EGP',
    marketCode: 'EG',
    budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
    unsupportedInclusions: [],
    candidateCheckIns: candidates,
    asOfDate: '2026-12-05',
    departureAirportCode: 'CAI',
    limitations: [],
    stopsPerDay: 1,
    requireWholeUnit: false,
  } as NormalizedPlannerRequest;
}

async function runMode(args: {
  label: string;
  dateMode: 'exact' | 'flexible_range' | 'flexible_month';
  candidates: string[];
  concurrent: number;
  scenario?: 'exact' | 'flexible_range' | 'flexible_month' | 'slow_provider';
  awaitFullComparison?: boolean;
}) {
  const env = {
    PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: args.concurrent,
    PLANNER_LIVE_SEARCH_DEADLINE_MS: 60_000,
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 1,
  } as AppEnv;
  const orchestrator = new LiveItinerarySearchOrchestrator(env);
  const scenario = args.scenario ?? args.dateMode;
  const result = await orchestrator.search({
    normalized: normalized(args.dateMode, args.candidates),
    request: {
      destination: 'phuket',
      dateMode: args.dateMode,
      nights: 4,
      adults: 2,
    },
    candidateCheckIns: args.candidates,
    baseLimitations: [],
    awaitFullComparison: args.awaitFullComparison ?? true,
    finalize: async (response) => response,
    evaluateDate: (checkIn, ctx) => evaluateWithFixtures(checkIn, scenario, ctx.onProviderCall),
  });
  return {
    label: args.label,
    dateMode: args.dateMode,
    concurrent: args.concurrent,
    metrics: result.metrics,
    outcome: result.response.outcome,
    selectedCheckIn: result.response.selectedCheckIn,
    selectionReason: result.response.selectionReason,
    datesEvaluated: result.response.datesEvaluated,
  };
}

test('live search baseline vs concurrent fixtures (exact, flexible, month, slow)', async () => {
  const exactSerial = await runMode({
    label: 'baseline-exact-serial',
    dateMode: 'exact',
    candidates: ['2027-03-16'],
    concurrent: 1,
    scenario: 'exact',
  });
  const exactConcurrent = await runMode({
    label: 'updated-exact-concurrent',
    dateMode: 'exact',
    candidates: ['2027-03-16'],
    concurrent: 2,
    scenario: 'exact',
  });

  const flexibleCandidates = ['2027-03-16', '2027-03-20', '2027-03-24'];
  const flexibleSerial = await runMode({
    label: 'baseline-flexible-serial',
    dateMode: 'flexible_range',
    candidates: flexibleCandidates,
    concurrent: 1,
  });
  const flexibleConcurrent = await runMode({
    label: 'updated-flexible-concurrent',
    dateMode: 'flexible_range',
    candidates: flexibleCandidates,
    concurrent: 2,
  });

  const monthCandidates = ['2027-03-01', '2027-03-15', '2027-03-31'];
  const monthSerial = await runMode({
    label: 'baseline-month-serial',
    dateMode: 'flexible_month',
    candidates: monthCandidates,
    concurrent: 1,
  });
  const monthConcurrent = await runMode({
    label: 'updated-month-concurrent',
    dateMode: 'flexible_month',
    candidates: monthCandidates,
    concurrent: 2,
  });

  const slow = await runMode({
    label: 'slow-or-unavailable-provider',
    dateMode: 'flexible_range',
    candidates: flexibleCandidates,
    concurrent: 2,
    scenario: 'slow_provider',
  });

  const measured = [
    { run: exactSerial, dates: ['2027-03-16'], hotelCalls: 1, flightCalls: 3, selectedCheckIn: '2027-03-16' },
    { run: exactConcurrent, dates: ['2027-03-16'], hotelCalls: 1, flightCalls: 3, selectedCheckIn: '2027-03-16' },
    { run: flexibleSerial, dates: flexibleCandidates, hotelCalls: 3, flightCalls: 6, selectedCheckIn: '2027-03-24' },
    { run: flexibleConcurrent, dates: flexibleCandidates, hotelCalls: 3, flightCalls: 6, selectedCheckIn: '2027-03-24' },
    { run: monthSerial, dates: monthCandidates, hotelCalls: 3, flightCalls: 9, selectedCheckIn: '2027-03-31' },
    { run: monthConcurrent, dates: monthCandidates, hotelCalls: 3, flightCalls: 9, selectedCheckIn: '2027-03-31' },
    { run: slow, dates: flexibleCandidates, hotelCalls: 3, flightCalls: 6, selectedCheckIn: '2027-03-24' },
  ];
  for (const expected of measured) {
    assert.equal(expected.run.outcome, 'validated_complete', expected.run.label);
    assert.equal(expected.run.selectedCheckIn, expected.selectedCheckIn, expected.run.label);
    assert.equal(typeof expected.run.metrics.timeToFirstCompleteMs, 'number', expected.run.label);
    assert.ok((expected.run.metrics.timeToFirstCompleteMs ?? -1) >= 0, expected.run.label);
    assert.deepEqual([...expected.run.metrics.datesChecked].sort(), [...expected.dates].sort(), expected.run.label);
    assert.equal(expected.run.metrics.providerCalls.hotel, expected.hotelCalls, expected.run.label);
    assert.equal(expected.run.metrics.providerCalls.flight, expected.flightCalls, expected.run.label);
    assert.equal(
      expected.run.metrics.providerCalls.total,
      expected.hotelCalls + expected.flightCalls,
      expected.run.label,
    );
    assert.deepEqual(expected.run.metrics.cacheHits, { hotel: 0, flight: 0, total: 0 }, expected.run.label);
    assert.equal(expected.run.metrics.checkoutPriceChanges, 0, expected.run.label);
    assert.equal(expected.run.metrics.quotaExhausted, false, expected.run.label);
  }
  // Full comparison ranks complete trips; cheapest checked date wins.
  assert.equal(flexibleConcurrent.selectionReason, 'Cheapest trip checked.');
  assert.ok(
    flexibleConcurrent.metrics.totalSearchMs <= flexibleSerial.metrics.totalSearchMs + 50,
    `concurrent should not be materially slower than serial: ${flexibleConcurrent.metrics.totalSearchMs} vs ${flexibleSerial.metrics.totalSearchMs}`,
  );
  assert.ok(slow.outcome === 'validated_complete');
  assert.equal(slow.selectedCheckIn, '2027-03-24');

  const report = {
    generatedAt: new Date().toISOString(),
    fixtureDelaysMs: {
      hotelLookup: HOTEL_MS,
      flightDiscovery: FLIGHT_MS,
      sellerPricing: SELLER_MS,
    },
    runs: [
      exactSerial,
      exactConcurrent,
      flexibleSerial,
      flexibleConcurrent,
      monthSerial,
      monthConcurrent,
      slow,
    ].map((run) => ({
      label: run.label,
      dateMode: run.dateMode,
      concurrent: run.concurrent,
      outcome: run.outcome,
      selectedCheckIn: run.selectedCheckIn,
      selectionReason: run.selectionReason,
      datesEvaluated: run.datesEvaluated,
      timeToFirstCompleteMs: run.metrics.timeToFirstCompleteMs,
      totalSearchMs: run.metrics.totalSearchMs,
      providerCalls: run.metrics.providerCalls,
      datesChecked: run.metrics.datesChecked,
      cacheHits: run.metrics.cacheHits,
      checkoutPriceChanges: run.metrics.checkoutPriceChanges,
      phases: run.metrics.phases,
    })),
    comparison: {
      flexible_timeToFirstComplete_baseline:
        flexibleSerial.metrics.timeToFirstCompleteMs,
      flexible_timeToFirstComplete_updated:
        flexibleConcurrent.metrics.timeToFirstCompleteMs,
      flexible_totalSearch_baseline: flexibleSerial.metrics.totalSearchMs,
      flexible_totalSearch_updated: flexibleConcurrent.metrics.totalSearchMs,
      flexible_providerCalls_baseline: flexibleSerial.metrics.providerCalls,
      flexible_providerCalls_updated: flexibleConcurrent.metrics.providerCalls,
    },
    emptyTemplate: emptyLiveSearchMetrics('template', 'exact'),
  };

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const outDir = path.join(repoRoot, 'outputs');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, 'live-search-baseline.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  );
});
