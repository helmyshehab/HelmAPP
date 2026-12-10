/**
 * Mock all-in Phuket budget planner — synthetic quotes, ranking, flag gating.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { AllInBudgetService } from '../src/modules/planner/application/all-in-budget.service.ts';
import { PlannerAssemblyService } from '../src/modules/planner/application/planner-assembly.service.ts';
import { ItineraryScheduleValidator } from '../src/modules/planner/application/itinerary-schedule.validator.ts';
import { HotelLiveQuotesService } from '../src/modules/planner/application/hotel-live-quotes.service.ts';
import { LiveItineraryBudgetService } from '../src/modules/planner/application/live-itinerary-budget.service.ts';
import { LiveItinerarySearchOrchestrator } from '../src/modules/planner/application/live-itinerary-search.orchestrator.ts';
import { PlannerPreviewIssuerService } from '../src/modules/planner/application/planner-preview-issuer.service.ts';
import { PlannerPreviewRepository } from '../src/modules/planner/infrastructure/planner-preview.repository.ts';
import { SerpApiRoundTripQuotesService } from '../src/modules/planner/application/serpapi-round-trip-quotes.service.ts';
import { PlannerGenerateService } from '../src/modules/planner/application/planner-generate.service.ts';
import { validateFlightWindows } from '../src/modules/planner/domain/flight-windows.ts';
import { normalizePlannerRequest } from '../src/modules/planner/domain/normalize.ts';
import { composeAllInEstimate } from '../src/modules/planner/domain/quotes/compose-all-in-estimate.ts';
import {
  ALL_IN_QUOTE_VERSION,
  lookupFlightQuote,
  lookupStayQuote,
  lookupTransferQuote,
} from '../src/modules/planner/domain/quotes/mock-all-in-quotes.v1.ts';
import { PlannerRepository } from '../src/modules/planner/infrastructure/planner.repository.ts';
import { EstimateService } from '../src/modules/pricing/application/estimate.service.ts';
import { PricingRepository } from '../src/modules/pricing/infrastructure/pricing.repository.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const databaseUrl = process.env.DATABASE_URL;

async function applyMigrations(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

function makeEnv(allIn: boolean): AppEnv {
  return { PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: allIn } as AppEnv;
}

test('all-in quote catalog is labeled and versioned', () => {
  const flight = lookupFlightQuote('CAI');
  assert.ok(flight);
  assert.equal(flight.provider, 'mock');
  assert.equal(flight.quoteVersion, ALL_IN_QUOTE_VERSION);
  assert.match(flight.label, /MOCK|test/i);

  const kataStay = lookupStayQuote({ areaSlug: 'kata', placeSlug: 'kata-hotel-abc123' });
  const patongStay = lookupStayQuote({ areaSlug: 'patong', placeSlug: 'patong-hotel-xyz789' });
  assert.ok(kataStay && patongStay);
  assert.ok(Number(kataStay.amount) > Number(patongStay.amount));

  const kataTransfer = lookupTransferQuote('kata');
  const patongTransfer = lookupTransferQuote('patong');
  assert.ok(kataTransfer && patongTransfer);
  assert.ok(Number(patongTransfer.amount) > Number(kataTransfer.amount));
});

test('normalize requires airport when all-in + flights', () => {
  assert.throws(
    () =>
      normalizePlannerRequest(
        {
          destination: 'phuket',
          dateMode: 'exact',
          checkIn: '2026-08-10',
          checkOut: '2026-08-12',
          adults: 2,
          budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
          budgetKind: 'hard_cap',
          budgetAmountMinor: 1_000_000,
        },
        { allInMockBudget: true },
      ),
    (err: unknown) => {
      const detail =
        err instanceof Error
          ? `${err.message} ${(err as { detail?: string }).detail ?? ''}`
          : String(err);
      return /departureAirportCode/.test(detail);
    },
  );

  const ok = normalizePlannerRequest(
    {
      destination: 'phuket',
      dateMode: 'exact',
      checkIn: '2026-08-10',
      checkOut: '2026-08-12',
      adults: 2,
      budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
      budgetKind: 'hard_cap',
      budgetAmountMinor: 1_000_000,
      departureAirportCode: 'cai',
    },
    { allInMockBudget: true },
  );
  assert.equal(ok.departureAirportCode, 'CAI');
  assert.equal(ok.allInMockBudget, true);
  assert.deepEqual(ok.unsupportedInclusions, []);
});

test('flag off still treats flights/transfers as unsupported for hard cap', () => {
  const n = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'exact',
    checkIn: '2026-08-10',
    checkOut: '2026-08-12',
    adults: 2,
    budgetInclusions: ['flights', 'stays', 'transfers'],
    budgetKind: 'hard_cap',
    budgetAmountMinor: 500_000,
  });
  assert.ok(n.unsupportedInclusions.includes('flights'));
  assert.ok(n.unsupportedInclusions.includes('transfers'));
  assert.ok(n.limitations.some((l) => l.code === 'hard_budget_unsupported_inclusions'));
});

test('flight window rejects early day-1 activity', () => {
  const flight = lookupFlightQuote('CAI')!;
  const transfer = lookupTransferQuote('kata')!;
  const result = validateFlightWindows({
    nights: 2,
    flight,
    transfer,
    schedule: [
      {
        dayNumber: 1,
        role: 'experience',
        startLocal: '09:00',
        endLocal: '12:00',
        durationMinutes: 180,
        label: 'Too early',
      },
    ],
  });
  assert.equal(result.ok, false);
  assert.ok(result.limitations.some((l) => l.code === 'arrival_timing_conflict'));
});

test('composeAllInEstimate marks missing FX incomplete', () => {
  const normalized = normalizePlannerRequest(
    {
      destination: 'phuket',
      dateMode: 'exact',
      checkIn: '2026-08-10',
      checkOut: '2026-08-12',
      adults: 2,
      budgetCurrency: 'EGP',
      budgetInclusions: ['stays', 'transfers'],
      departureAirportCode: 'CAI',
    },
    { allInMockBudget: true },
  );
  const composed = composeAllInEstimate({
    normalized,
    checkIn: '2026-08-10',
    checkOut: '2026-08-12',
    stay: {
      placeId: 'p1',
      placeSlug: 'kata-hotel-test',
      placeNameEn: 'Kata Hotel',
      destinationId: 'd1',
      areaId: null,
      areaSlug: 'kata',
      unitId: 'u1',
      unitSlug: 'deluxe',
      unitKind: 'room',
      maxOccupancy: 3,
      maxAdults: 2,
      maxChildren: 1,
      offerId: 'o1',
      offerAvailability: 'available',
      tags: ['beach'],
      isFeatured: true,
      ratingValue: 4.5,
      checkInTime: '15:00',
      checkOutTime: '11:00',
      dietaryOptions: [],
      suitableFor: [],
      accessibilityFacts: [],
      safetyFacts: [],
      minAgeYears: null,
      ageFactKnown: false,
      accessibilityFactKnown: false,
      dietaryFactKnown: false,
      safetyFactKnown: false,
    },
    experiences: [],
    fxByCurrency: new Map(), // missing THB→EGP
    commercialSettingsId: '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(composed.estimate.completeness.hardBudgetEligible, false);
  assert.ok(
    composed.estimate.completeness.missing.some((m) => m.code === 'missing_fx'),
  );
});

test('composeAllInEstimate never HELM-charges nightlife or dining spend', () => {
  const normalized = normalizePlannerRequest(
    {
      destination: 'phuket',
      dateMode: 'exact',
      checkIn: '2026-08-10',
      checkOut: '2026-08-12',
      adults: 2,
      budgetCurrency: 'THB',
      budgetInclusions: ['stays', 'activities', 'transfers', 'flights', 'meals'],
      departureAirportCode: 'CAI',
      interests: ['nightlife', 'food'],
    },
    { allInMockBudget: true },
  );
  const composed = composeAllInEstimate({
    normalized,
    checkIn: '2026-08-10',
    checkOut: '2026-08-12',
    stay: {
      placeId: 'p1',
      placeSlug: 'patong-hotel-test',
      placeNameEn: 'Patong Hotel',
      destinationId: 'd1',
      areaId: null,
      areaSlug: 'patong',
      unitId: 'u1',
      unitSlug: 'deluxe',
      unitKind: 'room',
      maxOccupancy: 3,
      maxAdults: 2,
      maxChildren: 1,
      offerId: 'o1',
      offerAvailability: 'available',
      tags: ['beach'],
      isFeatured: true,
      ratingValue: 4.5,
      checkInTime: '15:00',
      checkOutTime: '11:00',
      dietaryOptions: [],
      suitableFor: [],
      accessibilityFacts: [],
      safetyFacts: [],
      minAgeYears: null,
      ageFactKnown: false,
      accessibilityFactKnown: false,
      dietaryFactKnown: false,
      safetyFactKnown: false,
    },
    experiences: [],
    fxByCurrency: new Map(),
    commercialSettingsId: '11111111-1111-4111-8111-111111111111',
  });
  for (const line of composed.estimate.lineItems ?? []) {
    assert.ok(
      line.kind === 'accommodation_night' ||
        line.kind === 'experience' ||
        line.kind === 'transport' ||
        line.kind === 'margin' ||
        line.kind === 'tax' ||
        line.kind === 'cleaning_fee',
    );
    assert.ok(!/nightlife|dining|\bmeal\b|beach.?club/i.test(`${line.key} ${line.label}`));
  }
});

test('Prompt all-in budget integration', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_allin_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let client: ReturnType<typeof postgres> | undefined;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    const disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    client = postgres(disposableUrl, { max: 1 });
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    const db = drizzle(client, { schema });
    const pricingRepo = new PricingRepository(db as never);
    const estimates = new EstimateService(pricingRepo);
    const plannerRepo = new PlannerRepository(db as never);
    const allInBudget = new AllInBudgetService(pricingRepo);
    const ids = await seedPlannerPhuketFixtures(client);

    const makePlanner = (allIn: boolean) => {
      const env = makeEnv(allIn);
      const validator = new ItineraryScheduleValidator(PHUKET_TRANSFER_TEST_FIXTURE);
      const hotelQuotes = new HotelLiveQuotesService(plannerRepo, env);
      const liveBudget = new LiveItineraryBudgetService(
        plannerRepo, pricingRepo, estimates, hotelQuotes, new SerpApiRoundTripQuotesService(env), env,
      );
      const assembly = new PlannerAssemblyService(
        plannerRepo, pricingRepo, estimates, validator, allInBudget, liveBudget,
      );
      return new PlannerGenerateService(
        plannerRepo,
        pricingRepo,
        estimates,
        validator,
        allInBudget,
        liveBudget,
        hotelQuotes,
        new PlannerPreviewIssuerService(new PlannerPreviewRepository(db), env),
        new LiveItinerarySearchOrchestrator(env),
        assembly,
        env,
      );
    };

    await t.test('cheapest hotel loses to cheaper complete trip', async () => {
      const planner = makePlanner(true);
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        interests: ['nature'],
        pace: 'relaxed',
        budgetKind: 'hard_cap',
        budgetCurrency: 'EGP',
        budgetAmountMinor: 5_000_000_00,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
        departureAirportCode: 'CAI',
        asOfDate: '2026-08-15',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });

      assert.equal(res.outcome, 'validated_complete');
      assert.equal(res.syntheticPricing, true);
      assert.equal(res.liveBudgetVerified, false);
      assert.equal(res.allInQuoteVersion, ALL_IN_QUOTE_VERSION);
      assert.equal(res.selectionReason, 'Cheapest trip checked.');
      assert.equal(res.selected?.placeId, ids.hotelId, 'Kata (pricier stay) should win on all-in total');
      assert.notEqual(res.selected?.placeId, ids.patongHotelId);

      const lines = (res.estimate as { lineItems?: Array<{ key: string; totalMinor: number }> })
        .lineItems;
      assert.ok(lines?.some((l) => l.key.startsWith('allin-flight')));
      assert.ok(lines?.some((l) => l.key.startsWith('allin-stay')));
      assert.ok(lines?.some((l) => l.key.startsWith('allin-activity')));
      assert.ok(lines?.some((l) => l.key.startsWith('allin-transfer')));

      // Prove Patong stay is cheaper but total is higher when priced alone.
      const kataStay = lookupStayQuote({ areaSlug: 'kata', placeSlug: 'kata-hotel-x' })!;
      const patongStay = lookupStayQuote({ areaSlug: 'patong', placeSlug: 'patong-hotel-x' })!;
      assert.ok(Number(patongStay.amount) < Number(kataStay.amount));
    });

    await t.test('flexible dates report datesEvaluated count', async () => {
      const planner = makePlanner(true);
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'flexible_range',
        flexibleFrom: '2026-08-10',
        flexibleTo: '2026-08-16',
        nights: 2,
        adults: 2,
        budgetKind: 'hard_cap',
        budgetCurrency: 'EGP',
        budgetAmountMinor: 5_000_000_00,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
        departureAirportCode: 'CAI',
        asOfDate: '2026-08-15',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.ok(res.datesEvaluated.length >= 3);
      assert.notEqual(res.outcome, 'no_match');
    });

    await t.test('hard budget no-match when cap is too low', async () => {
      const planner = makePlanner(true);
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        budgetKind: 'hard_cap',
        budgetCurrency: 'EGP',
        budgetAmountMinor: 100,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
        departureAirportCode: 'CAI',
        asOfDate: '2026-08-15',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.equal(res.outcome, 'no_match');
      assert.equal(res.estimate, null);
      assert.ok(
        res.blockingConstraints.some(
          (b) =>
            b.code === 'hard_budget_exceeded' ||
            b.code === 'no_feasible_combination' ||
            b.code === 'hard_budget_incomplete_estimate',
        ),
      );
    });

    await t.test('missing flight origin quote blocks hard budget', async () => {
      const planner = makePlanner(true);
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        budgetKind: 'hard_cap',
        budgetCurrency: 'EGP',
        budgetAmountMinor: 5_000_000_00,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
        departureAirportCode: 'XXX',
        asOfDate: '2026-08-15',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.equal(res.outcome, 'no_match');
    });

    await t.test('flag off preserves unsupported hard-budget behavior', async () => {
      const planner = makePlanner(false);
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        budgetKind: 'hard_cap',
        budgetCurrency: 'EGP',
        budgetAmountMinor: 5_000_000_00,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
        departureAirportCode: 'CAI',
        asOfDate: '2026-08-15',
      });
      assert.equal(res.outcome, 'no_match');
      assert.ok(
        res.blockingConstraints.some((b) => b.code === 'hard_budget_unsupported_inclusions') ||
          res.limitations.some((l) => l.code === 'hard_budget_unsupported_inclusions'),
      );
      assert.equal(res.syntheticPricing, undefined);
    });

    await t.test('stable ranking is deterministic across runs', async () => {
      const planner = makePlanner(true);
      const req = {
        destination: 'phuket' as const,
        dateMode: 'exact' as const,
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        interests: ['nature' as const],
        pace: 'relaxed' as const,
        budgetKind: 'hard_cap' as const,
        budgetCurrency: 'EGP',
        budgetAmountMinor: 5_000_000_00,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'] as const,
        departureAirportCode: 'CAI',
        asOfDate: '2026-08-15',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      };
      const a = await planner.generate(req);
      const b = await planner.generate(req);
      assert.equal(a.outcome, 'validated_complete');
      assert.equal(a.selected?.placeId, b.selected?.placeId);
      assert.equal(a.selected?.accommodationUnitId, b.selected?.accommodationUnitId);
      assert.equal(
        (a.estimate as { totals?: { groupTotalMinor?: number } })?.totals?.groupTotalMinor,
        (b.estimate as { totals?: { groupTotalMinor?: number } })?.totals?.groupTotalMinor,
      );
    });

    await t.test('zero live provider calls for all-in path', async () => {
      // All-in uses synthetic quotes + DB FX only; hotel live quotes are a separate service.
      const planner = makePlanner(true);
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        budgetKind: 'target',
        budgetCurrency: 'EGP',
        budgetAmountMinor: 5_000_000_00,
        budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
        departureAirportCode: 'CAI',
        asOfDate: '2026-08-15',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.equal(res.aiProviderCalls, 0);
      assert.equal(res.syntheticPricing, true);
    });
  } finally {
    if (client) await client.end({ timeout: 1 });
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`);
    await adminSql.end({ timeout: 1 });
  }
});
