/**
 * Local mock all-in Phuket traveler walkthrough (Prompt 6 verification).
 * Disposable DB only — never writes synthetic FX into the shared catalog DB.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { ALL_IN_QUOTE_VERSION } from '../src/modules/planner/domain/quotes/mock-all-in-quotes.v1.ts';
import { PricingRepository } from '../src/modules/pricing/infrastructure/pricing.repository.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';

/** Traveler reproduction: Phuket March 16–20 2027, CAI, EGP 150k hard cap, all inclusions. */
const WALKTHROUGH_REQUEST = {
  destination: 'phuket',
  dateMode: 'exact',
  checkIn: '2027-03-16',
  checkOut: '2027-03-20',
  nights: 4,
  adults: 2,
  pace: 'relaxed',
  interests: ['nature'],
  budgetCurrency: 'EGP',
  displayCurrency: 'EGP',
  budgetKind: 'hard_cap',
  /** 150,000 EGP hard cap in minor units. */
  budgetAmountMinor: 15_000_000,
  budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
  departureAirportCode: 'CAI',
  asOfDate: '2026-12-05',
  clientRequestKey: 'phuket-walkthrough-march-2027',
} as const;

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

async function httpJson(
  baseUrl: string,
  method: string,
  pathName: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }
  }
  return { status: res.status, json };
}

function lineItems(estimate: unknown): Array<{ key: string; label: string; totalMinor: number }> {
  const lines = (estimate as { lineItems?: unknown })?.lineItems;
  if (!Array.isArray(lines)) return [];
  return lines.map((raw) => {
    const row = raw as { key?: string; label?: string; totalMinor?: number };
    return {
      key: String(row.key ?? ''),
      label: String(row.label ?? ''),
      totalMinor: Number(row.totalMinor ?? 0),
    };
  });
}

test('Phuket all-in mock walkthrough over HTTP (disposable DB)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const hostInfo = await adminSql`
    select current_database() as db,
           inet_server_addr()::text as addr,
           inet_server_port() as port
  `;
  const adminDb = String(hostInfo[0]?.db ?? '');
  const adminAddr = String(hostInfo[0]?.addr ?? '127.0.0.1');
  const adminPort = Number(hostInfo[0]?.port ?? 0);
  assert.ok(adminDb.length > 0, 'admin database name required before writes');
  assert.notEqual(adminDb, '', 'refusing writes without verified database name');
  // Shared local catalog must stay clean of synthetic FX — only create a disposable DB.
  assert.equal(adminDb, 'postgres', `expected admin URL to point at postgres, got ${adminDb}`);

  const disposableDb = `helm_allin_walk_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;
  let generateCalls = 0;
  let enrichCalls = 0;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    fixtureSql = postgres(disposableUrl, { max: 1 });
    const verify = await fixtureSql`
      select current_database() as db
    `;
    assert.equal(String(verify[0]?.db), disposableDb, 'fixture writes must target disposable DB only');
    assert.notEqual(disposableDb, 'postgres');

    await fixtureSql`select set_config('catalog.content_write_helper', '1', false)`;
    const ids = await seedPlannerPhuketFixtures(fixtureSql);
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'all-in-walkthrough@example.test', 'active')
    `;

    const db = drizzle(fixtureSql, { schema });
    const pricingRepo = new PricingRepository(db as never);
    const fx = await pricingRepo.getFxReference({
      baseCurrency: 'THB',
      quoteCurrency: 'EGP',
      onDate: WALKTHROUGH_REQUEST.asOfDate,
    });
    assert.ok(fx, 'pricing repository must select synthetic THB→EGP FX on as-of date');
    assert.equal(fx.baseCurrency, 'THB');
    assert.equal(fx.quoteCurrency, 'EGP');
    assert.ok(Number(fx.rate) > 0);
    assert.match(fx.source, /staff_approved_sheet|test|mock|synthetic/i);

    process.env.NODE_ENV = 'test';
    process.env.AUTH_PROVIDER = 'mock';
    process.env.SUPABASE_JWT_SECRET = jwtSecret;
    process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
    process.env.DATABASE_URL = disposableUrl;
    process.env.LOG_LEVEL = 'error';
    process.env.API_VERSION = 'v1';
    process.env.AI_PROVIDER = 'mock';
    process.env.PAYMENT_PROVIDER = 'mock';
    process.env.FLIGHT_PROVIDER = 'mock';
    process.env.STORAGE_PROVIDER = 'mock';
    process.env.NOTIFY_PROVIDER = 'console';
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'true';
    process.env.PLANNER_PERSONALIZATION_ENABLED = 'true';
    process.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED = 'true';
    process.env.HOTEL_LIVE_QUOTES_ENABLED = 'false';
    process.env.HOTEL_TRAVELER_QUOTES_ENABLED = 'false';
    process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_TRANSFER_TEST_FIXTURE);

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
    );
    const { MockAiAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-ai.adapter.ts'
    );
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { APP_ENV } = await import('../src/infrastructure/config/env.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;

    const drizzleClient = nestApp.get(DRIZZLE) as {
      $client?: { end?: (o?: object) => Promise<void> };
    };
    nestDrizzleClient = drizzleClient?.$client as typeof nestDrizzleClient;

    const auth = nestApp.get(MockAuthAdapter);
    const customerToken = await auth.issueAccessToken({
      userId: CUSTOMER_ID,
      roles: ['customer'],
    });

    const { AI_PORT } = await import('../src/infrastructure/ports/ai.port.ts');
    const ai = nestApp.get(AI_PORT) as InstanceType<typeof MockAiAdapter>;
    const originalGenerate = ai.generate.bind(ai);
    const originalEnrich = ai.enrichCatalog.bind(ai);
    ai.generate = async (input) => {
      generateCalls += 1;
      return originalGenerate(input);
    };
    ai.enrichCatalog = async (input) => {
      enrichCalls += 1;
      return originalEnrich(input);
    };

    const baseUrl = await nestApp.getUrl();
    console.log(
      JSON.stringify({
        walkthroughHost: adminAddr,
        walkthroughAdminDb: adminDb,
        walkthroughAdminPort: adminPort,
        disposableDb,
        baseUrl,
      }),
    );

    await t.test('with FX: complete eligible itinerary under cap', async () => {
      generateCalls = 0;
      enrichCalls = 0;
      const res = await httpJson(
        baseUrl,
        'POST',
        '/v1/planner/generate',
        customerToken,
        WALKTHROUGH_REQUEST,
      );
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.outcome, 'validated_complete', JSON.stringify(res.json));
      assert.equal(res.json.syntheticPricing, true);
      assert.equal(res.json.liveBudgetVerified, false);
      assert.equal(res.json.allInQuoteVersion, ALL_IN_QUOTE_VERSION);
      assert.equal(res.json.hardBudgetFit, true);
      assert.equal(res.json.selectedCheckIn, '2027-03-16');
      assert.equal(res.json.selectedCheckOut, '2027-03-20');
      assert.equal(res.json.nights, 4);
      assert.deepEqual(res.json.datesEvaluated, ['2027-03-16']);
      assert.equal(res.json.selected?.['placeId'], ids.hotelId, 'Kata should win on all-in total');
      assert.equal(generateCalls, 0);
      assert.equal(enrichCalls, 0);
      assert.equal(res.json.aiProviderCalls, 0);

      const schedule = res.json.schedule as Array<Record<string, unknown>>;
      assert.ok(Array.isArray(schedule) && schedule.length > 0);
      assert.ok(schedule.some((s) => String(s.label ?? '').includes('Kata Hotel')));
      assert.ok(schedule.some((s) => s.role === 'experience'));

      const estimate = res.json.estimate as {
        totals: { currency: string; groupTotalMinor: number };
        completeness: { isComplete: boolean; hardBudgetEligible: boolean };
        supplierConfirmationRequired?: boolean;
      };
      assert.equal(estimate.totals.currency, 'EGP');
      assert.equal(estimate.completeness.isComplete, true);
      assert.ok(estimate.totals.groupTotalMinor <= WALKTHROUGH_REQUEST.budgetAmountMinor);

      const lines = lineItems(estimate);
      assert.ok(lines.some((line) => line.key.startsWith('allin-activity')));
      assert.ok(lines.every((line) => line.key.startsWith('allin-activity')));
      assert.ok(lines.reduce((sum, line) => sum + line.totalMinor, 0) < estimate.totals.groupTotalMinor);

      // Surface for hand-back report
      console.log(
        JSON.stringify({
          walkthroughOutcome: res.json.outcome,
          selectionReason: res.json.selectionReason,
          placeId: res.json.selected?.['placeId'],
          groupTotalMinor: estimate.totals.groupTotalMinor,
          lineItems: lines,
          supplierConfirmationRequired: res.json.supplierConfirmationRequired,
        }),
      );
    });

    await t.test('all-in preview saves a snapshot linked to active commercial settings', async () => {
      const preview = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...WALKTHROUGH_REQUEST,
        clientRequestKey: 'all-in-walkthrough-save-preview',
      });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      const token = preview.json.previewToken;
      assert.equal(typeof token, 'string');
      const save = await httpJson(baseUrl, 'POST', `/v1/planner/previews/${token}/save`, customerToken, {
        clientRequestKey: 'all-in-walkthrough-save',
      });
      assert.equal(save.status, 200, JSON.stringify(save.json));
      const draftId = (save.json.draft as { id: string }).id;
      const [snapshot] = await fixtureSql!`
        select totals, line_items as "lineItems"
        from trips.trip_drafts d
        join pricing.estimate_snapshots s on s.id = d.estimate_snapshot_id
        join pricing.commercial_settings c on c.id = s.commercial_settings_id
        where d.id = ${draftId}::uuid
      `;
      assert.ok(snapshot);
      const estimate = preview.json.estimate as { totals: { groupTotalMinor: number } };
      assert.equal(snapshot.totals.groupTotalMinor, estimate.totals.groupTotalMinor);
      const privateLines = lineItems(snapshot);
      for (const component of ['flight', 'stay', 'activity', 'transfer']) {
        assert.ok(privateLines.some((line) => line.key.startsWith('allin-' + component)));
      }
      assert.equal(privateLines.reduce((sum, line) => sum + line.totalMinor, 0), estimate.totals.groupTotalMinor);
    });

    await t.test('without FX: specific missing-FX blocker, no empty itinerary/total', async () => {
      await fixtureSql!`
        update pricing.fx_references
        set is_active = false
        where base_currency = 'THB' and quote_currency = 'EGP'
      `;
      const missingFx = await pricingRepo.getFxReference({
        baseCurrency: 'THB',
        quoteCurrency: 'EGP',
        onDate: WALKTHROUGH_REQUEST.asOfDate,
      });
      assert.equal(missingFx, null);

      const res = await httpJson(
        baseUrl,
        'POST',
        '/v1/planner/generate',
        customerToken,
        {
          ...WALKTHROUGH_REQUEST,
          clientRequestKey: 'phuket-walkthrough-missing-fx',
        },
      );
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.outcome, 'no_match');
      assert.equal(res.json.estimate, null);
      assert.equal(res.json.hardBudgetFit, false);
      assert.equal(res.json.schedule, undefined);
      const blocking = (res.json.blockingConstraints as Array<{ code: string; message: string }>) ?? [];
      assert.ok(
        blocking.some((b) => b.code === 'missing_fx'),
        `expected missing_fx blocker, got ${JSON.stringify(blocking)}`,
      );
      assert.ok(
        blocking.some((b) => /THB.*EGP|FX/i.test(b.message)),
        'missing FX message must name the currency pair',
      );
      assert.ok(
        !blocking.some((b) => b.code === 'hard_budget_exceeded'),
        'missing FX must not be reported as a budget miss',
      );

      console.log(JSON.stringify({ missingFxBlocking: blocking }));
    });

    await t.test('with FX restored + low cap: budget miss distinct from missing pricing', async () => {
      await fixtureSql!`
        update pricing.fx_references
        set is_active = true
        where base_currency = 'THB' and quote_currency = 'EGP'
      `;
      const restored = await pricingRepo.getFxReference({
        baseCurrency: 'THB',
        quoteCurrency: 'EGP',
        onDate: WALKTHROUGH_REQUEST.asOfDate,
      });
      assert.ok(restored);

      const res = await httpJson(
        baseUrl,
        'POST',
        '/v1/planner/generate',
        customerToken,
        {
          ...WALKTHROUGH_REQUEST,
          budgetAmountMinor: 100,
          clientRequestKey: 'phuket-walkthrough-under-cap',
        },
      );
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.outcome, 'no_match');
      assert.equal(res.json.estimate, null);
      assert.equal(res.json.hardBudgetFit, false);
      const blocking = (res.json.blockingConstraints as Array<{ code: string; message: string }>) ?? [];
      assert.ok(
        blocking.some(
          (b) =>
            b.code === 'hard_budget_exceeded' ||
            b.code === 'no_feasible_combination',
        ),
        `expected budget miss blocker, got ${JSON.stringify(blocking)}`,
      );
      assert.ok(
        !blocking.some((b) => b.code === 'missing_fx'),
        'budget miss must not be reported as missing FX',
      );

      console.log(JSON.stringify({ underCapBlocking: blocking }));
    });

    await t.test('flag-off preserves unsupported hard-budget behavior', async () => {
      const env = nestApp.get(APP_ENV) as { PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: boolean };
      const previous = env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED;
      env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED = false;
      try {
        const res = await httpJson(
          baseUrl,
          'POST',
          '/v1/planner/generate',
          customerToken,
          {
            ...WALKTHROUGH_REQUEST,
            clientRequestKey: 'phuket-walkthrough-flag-off',
          },
        );
        assert.equal(res.status, 200, JSON.stringify(res.json));
        assert.equal(res.json.outcome, 'no_match');
        assert.equal(res.json.syntheticPricing, undefined);
        const codes = [
          ...((res.json.blockingConstraints as Array<{ code: string }>) ?? []),
          ...((res.json.limitations as Array<{ code: string }>) ?? []),
        ].map((b) => b.code);
        assert.ok(codes.includes('hard_budget_unsupported_inclusions'));
      } finally {
        env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED = previous;
      }
    });
  } catch (err) {
    primaryError = err;
  } finally {
    if (app) await app.close().catch(() => undefined);
    if (nestDrizzleClient?.end) await nestDrizzleClient.end({ timeout: 1 }).catch(() => undefined);
    if (fixtureSql) await fixtureSql.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 1 }).catch(() => undefined);
    // Restore process DATABASE_URL to the admin URL for subsequent tests in the same process.
    process.env.DATABASE_URL = databaseUrl;
    process.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED = 'false';
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'false';
  }

  if (primaryError) throw primaryError;
});
