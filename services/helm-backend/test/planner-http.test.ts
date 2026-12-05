import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
/**
 * Prompt 5 planner HTTP — auth, flag gate, AI-off path. Must not skip when DATABASE_URL set.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';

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

test('planner HTTP: flag, auth, generate with zero AI provider calls', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_planner_http_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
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
    await fixtureSql`select set_config('catalog.content_write_helper', '1', false)`;
    await seedPlannerPhuketFixtures(fixtureSql);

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
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'false';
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

    const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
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

    await t.test('selected traveler quote requires authentication and both quote flags', async () => {
      const path = '/v1/planner/selected-hotel-quote';
      const body = {
        placeId: '22222222-2222-4222-8222-222222222222',
        checkIn: '2027-03-16', checkOut: '2027-03-17', adults: 2, children: 0,
      };
      assert.equal((await httpJson(baseUrl, 'POST', path, undefined, body)).status, 401);
      const env = nestApp.get(APP_ENV) as {
        PLANNER_DETERMINISTIC_ENABLED: boolean;
        HOTEL_LIVE_QUOTES_ENABLED: string;
        HOTEL_TRAVELER_QUOTES_ENABLED: string;
      };
      const previous = env.PLANNER_DETERMINISTIC_ENABLED;
      env.PLANNER_DETERMINISTIC_ENABLED = true;
      env.HOTEL_LIVE_QUOTES_ENABLED = 'true';
      try {
        assert.equal((await httpJson(baseUrl, 'POST', path, customerToken, body)).status, 404);
        env.HOTEL_TRAVELER_QUOTES_ENABLED = 'true';
        assert.equal((await httpJson(baseUrl, 'POST', path, customerToken, { ...body, adults: 3 })).status, 400);
      } finally {
        env.PLANNER_DETERMINISTIC_ENABLED = previous;
        env.HOTEL_LIVE_QUOTES_ENABLED = 'false';
        env.HOTEL_TRAVELER_QUOTES_ENABLED = 'false';
      }
    });

    await t.test('flag off → 404', async () => {
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
      });
      assert.equal(res.status, 404);
    });

    await t.test('missing bearer → 401 when enabled', async () => {
      const env = nestApp.get(APP_ENV) as { PLANNER_DETERMINISTIC_ENABLED: boolean };
      (env as { PLANNER_DETERMINISTIC_ENABLED: boolean }).PLANNER_DETERMINISTIC_ENABLED = true;
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/generate', undefined, {
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
      });
      assert.equal(res.status, 401);
    });

    await t.test('impossible calendar dates return HTTP 400', async () => {
      const env = nestApp.get(APP_ENV) as { PLANNER_DETERMINISTIC_ENABLED: boolean };
      env.PLANNER_DETERMINISTIC_ENABLED = true;
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2027-02-30',
        checkOut: '2027-03-03',
        adults: 2,
      });
      assert.equal(res.status, 400, JSON.stringify(res.json));
    });

    await t.test('hard budgets require priced inclusions and compare in the budget currency', async () => {
      const env = nestApp.get(APP_ENV) as { PLANNER_DETERMINISTIC_ENABLED: boolean };
      env.PLANNER_DETERMINISTIC_ENABLED = true;
      const request = {
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        budgetKind: 'hard_cap',
        budgetAmountMinor: 2000000,
        budgetCurrency: 'EGP',
        displayCurrency: 'THB',
        asOfDate: '2026-08-15',
        restrictions: { accessibility: ['wheelchair'] },
      };
      const quote = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, request);
      assert.equal(quote.status, 200, JSON.stringify(quote.json));
      assert.equal(quote.json.hardBudgetFit, true, JSON.stringify(quote.json));
      assert.equal((quote.json.estimate as { totals: { currency: string } }).totals.currency, 'EGP');
      const overCap = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
        ...request,
        budgetAmountMinor: 1000000,
      });
      assert.equal(overCap.status, 200);
      assert.equal(overCap.json.outcome, 'no_match');
      assert.equal(overCap.json.hardBudgetFit, false);
      const unpriced = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
        ...request,
        budgetInclusions: ['stays', 'meals', 'transfers'],
      });
      assert.equal(unpriced.status, 200);
      assert.equal(unpriced.json.outcome, 'no_match');
      assert.equal(unpriced.json.hardBudgetFit, false);
      const target = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
        ...request,
        budgetKind: 'target',
        budgetInclusions: ['stays', 'meals'],
      });
      assert.equal(target.status, 200);
      assert.equal(target.json.outcome, 'validated_incomplete_estimate');
      assert.equal((target.json.estimate as { completeness: { isComplete: boolean } }).completeness.isComplete, false);
    });

    await t.test('authenticated generate succeeds with aiProviderCalls=0', async () => {
      const env = nestApp.get(APP_ENV) as { PLANNER_DETERMINISTIC_ENABLED: boolean };
      env.PLANNER_DETERMINISTIC_ENABLED = true;
      generateCalls = 0;
      enrichCalls = 0;
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        childrenAges: [8],
        interests: ['nature', 'culture'],
        pace: 'relaxed',
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.aiProviderCalls, 0);
      assert.equal(generateCalls, 0);
      assert.equal(enrichCalls, 0);
      assert.ok(
        ['validated_complete', 'validated_incomplete_estimate', 'no_match'].includes(
          String(res.json.outcome),
        ),
      );
    });
  } catch (err) {
    primaryError = err;
  } finally {
    if (app) await app.close().catch(() => undefined);
    if (nestDrizzleClient?.end) await nestDrizzleClient.end({ timeout: 1 }).catch(() => undefined);
    if (fixtureSql) await fixtureSql.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 1 }).catch(() => undefined);
  }

  if (primaryError) throw primaryError;
});
