import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
/**
 * Prompt 5 deterministic benchmark + representative shortlist EXPLAIN.
 * Must not skip when DATABASE_URL is set.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import { AllInBudgetService } from '../src/modules/planner/application/all-in-budget.service.ts';
import { PlannerAssemblyService } from '../src/modules/planner/application/planner-assembly.service.ts';
import { HotelLiveQuotesService } from '../src/modules/planner/application/hotel-live-quotes.service.ts';
import { LiveItineraryBudgetService } from '../src/modules/planner/application/live-itinerary-budget.service.ts';
import { LiveItinerarySearchOrchestrator } from '../src/modules/planner/application/live-itinerary-search.orchestrator.ts';
import { PlannerPreviewIssuerService } from '../src/modules/planner/application/planner-preview-issuer.service.ts';
import { PlannerPreviewRepository } from '../src/modules/planner/infrastructure/planner-preview.repository.ts';
import { SerpApiRoundTripQuotesService } from '../src/modules/planner/application/serpapi-round-trip-quotes.service.ts';
import { PlannerGenerateService } from '../src/modules/planner/application/planner-generate.service.ts';
import { ItineraryScheduleValidator } from '../src/modules/planner/application/itinerary-schedule.validator.ts';
import { PlannerRepository } from '../src/modules/planner/infrastructure/planner.repository.ts';
import { EstimateService } from '../src/modules/pricing/application/estimate.service.ts';
import { PricingRepository } from '../src/modules/pricing/infrastructure/pricing.repository.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';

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

test('Prompt 5 planner benchmark and shortlist EXPLAIN', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_planner_bench_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let client: ReturnType<typeof postgres> | undefined;
  let primaryError: unknown;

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
    const plannerRepo = new PlannerRepository(db as never);
    const env = {
      PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: false,
    } as AppEnv;
    const validator = new ItineraryScheduleValidator(PHUKET_TRANSFER_TEST_FIXTURE);
    const estimates = new EstimateService(pricingRepo);
    const allInBudget = new AllInBudgetService(pricingRepo);
    const hotelQuotes = new HotelLiveQuotesService(plannerRepo, env);
    const liveBudget = new LiveItineraryBudgetService(
      plannerRepo, pricingRepo, estimates, hotelQuotes, new SerpApiRoundTripQuotesService(env), env,
    );
    const assembly = new PlannerAssemblyService(
      plannerRepo, pricingRepo, estimates, validator, allInBudget, liveBudget,
    );
    const planner = new PlannerGenerateService(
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

    await seedPlannerPhuketFixtures(client);
    const destId = await plannerRepo.resolvePhuketDestinationId();
    assert.ok(destId);

    const explain = await plannerRepo.explainStayShortlist(destId);
    console.log('--- Prompt 5 stay shortlist EXPLAIN ---');
    console.log(explain);

    const stayCount = (await plannerRepo.listEligibleStayCandidates(destId)).length;
    const expCount = (await plannerRepo.listEligibleExperienceCandidates(destId)).length;

    const scenarios = [
      {
        name: 'exact-complete',
        body: {
          destination: 'phuket' as const,
          dateMode: 'exact' as const,
          checkIn: '2026-08-10',
          checkOut: '2026-08-12',
          adults: 2,
          pace: 'relaxed' as const,
          asOfDate: '2026-07-01',
          displayCurrency: 'THB',
          restrictions: {
            dietary: ['vegetarian'],
            accessibility: ['wheelchair'],
            safety: ['life_jacket'],
          },
        },
      },
      {
        name: 'flexible-month',
        body: {
          destination: 'help_me_choose' as const,
          dateMode: 'flexible_month' as const,
          preferredMonth: 8,
          preferredYear: 2026,
          nights: 2,
          adults: 2,
          pace: 'relaxed' as const,
          asOfDate: '2026-07-01',
          displayCurrency: 'THB',
          restrictions: {
            dietary: ['vegetarian'],
            accessibility: ['wheelchair'],
            safety: ['life_jacket'],
          },
        },
      },
      {
        name: 'hard-budget-unsupported-flights',
        body: {
          destination: 'phuket' as const,
          dateMode: 'exact' as const,
          checkIn: '2026-08-10',
          checkOut: '2026-08-12',
          adults: 2,
          budgetKind: 'hard_cap' as const,
          budgetAmountMinor: 1000,
          budgetInclusions: ['stays', 'flights'] as const,
          asOfDate: '2026-07-01',
          displayCurrency: 'THB',
        },
      },
    ];

    const summary: Array<{
      name: string;
      outcome: string;
      latencyMs: number;
      aiProviderCalls: number;
    }> = [];

    for (const s of scenarios) {
      const started = Date.now();
      const res = await planner.generate(s.body);
      summary.push({
        name: s.name,
        outcome: res.outcome,
        latencyMs: Date.now() - started,
        aiProviderCalls: res.aiProviderCalls,
      });
      assert.equal(res.aiProviderCalls, 0);
    }

    console.log(
      JSON.stringify(
        {
          labeledFixtures: true,
          stayCandidates: stayCount,
          experienceCandidates: expCount,
          outcomes: summary,
        },
        null,
        2,
      ),
    );

    assert.ok(stayCount >= 1);
    assert.ok(summary.some((s) => s.outcome !== 'no_match'));
    assert.ok(summary.some((s) => s.outcome === 'no_match'));
  } catch (err) {
    primaryError = err;
  } finally {
    if (client) await client.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 1 }).catch(() => undefined);
  }

  if (primaryError) throw primaryError;
});
