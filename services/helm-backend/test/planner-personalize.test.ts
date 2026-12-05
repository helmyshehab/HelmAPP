import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
/**
 * Prompt 6 — personalize service paths (mock AI only).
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
import { PLANNING_CONTRACT_VERSION } from '../src/modules/planner/domain/planning-contract.ts';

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

const plannerRequest = {
  destination: 'phuket',
  dateMode: 'exact',
  checkIn: '2026-08-10',
  checkOut: '2026-08-12',
  adults: 2,
  asOfDate: '2026-08-01',
};

test('planner personalize: fallback paths and mock AI spend', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_planner_p6_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let nestApp:
    | { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T }
    | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    fixtureSql = postgres(disposableUrl, { max: 1 });
    await fixtureSql`select set_config('catalog.content_write_helper', '1', false)`;
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (
        ${CUSTOMER_ID}::uuid,
        ${CUSTOMER_ID},
        'planner-p6@test.local',
        'active'
      )
      on conflict (id) do nothing
    `;
    await seedPlannerPhuketFixtures(fixtureSql);

    process.env.NODE_ENV = 'test';
    process.env.AUTH_PROVIDER = 'mock';
    process.env.SUPABASE_JWT_SECRET = jwtSecret;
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
    process.env.PLANNER_AI_KILL_SWITCH = 'false';
    process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '40';
    process.env.PLANNER_QUOTA_DAY_REGEN_PER_DAY = '40';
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
    const { AI_PORT } = await import('../src/infrastructure/ports/ai.port.ts');

    nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');

    const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
    nestDrizzleClient = drizzleClient?.$client as typeof nestDrizzleClient;

    const auth = nestApp.get(MockAuthAdapter);
    const customerToken = await auth.issueAccessToken({
      userId: CUSTOMER_ID,
      roles: ['customer'],
    });
    const ai = nestApp.get(AI_PORT) as InstanceType<typeof MockAiAdapter>;
    const env = nestApp.get(APP_ENV) as {
      PLANNER_AI_KILL_SWITCH: boolean;
    };
    const baseUrl = await nestApp.getUrl();

    await t.test('invalid AI alias selection falls back to deterministic', async () => {
      const original = ai.planItinerary.bind(ai);
      ai.planItinerary = async () => ({
        provider: 'mock',
        latencyMs: 40,
        mock: true,
        providerSpendUsd: 0,
        promptTokens: 8,
        completionTokens: 4,
        outcome: 'ok',
        result: {
          contractVersion: PLANNING_CONTRACT_VERSION,
          stayAlias: 'S999',
          experienceSlots: [],
          reasonCodes: ['test_invalid_alias'],
        },
      });
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, plannerRequest);
      ai.planItinerary = original;
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.mode, 'deterministic_fallback');
      const estimate = res.json.estimate as Record<string, unknown>;
      assert.ok(estimate?.totals, 'expected a traveler estimate');
      for (const key of ['normalizedInputs', 'rateVersions', 'commercialSettingsId', 'fxReferenceId']) {
        assert.ok(!(key in estimate), `private estimate field: ${key}`);
      }
      assert.equal((res.json.planning as { providerSpendUsd?: number } | undefined)?.providerSpendUsd ?? 0, 0);
    });

    await t.test('kill switch forces deterministic fallback with zero AI calls', async () => {
      env.PLANNER_AI_KILL_SWITCH = true;
      let aiCalls = 0;
      const original = ai.planItinerary.bind(ai);
      ai.planItinerary = async (input) => {
        aiCalls += 1;
        return original(input);
      };
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        clientRequestKey: `kill-switch-${randomUUID()}`,
      });
      ai.planItinerary = original;
      env.PLANNER_AI_KILL_SWITCH = false;
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.mode, 'deterministic_fallback');
      assert.equal(aiCalls, 0);
      const codes = (res.json.limitations as Array<{ code: string }>).map((l) => l.code);
      assert.ok(codes.includes('ai_kill_switch'));
      assert.ok(typeof res.json.previewToken === 'string' && (res.json.previewToken as string).length >= 32);
      const saved = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${res.json.previewToken}/save`,
        customerToken,
        { clientRequestKey: `kill-switch-save-${randomUUID()}` },
      );
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
      assert.ok((saved.json.draft as { id?: string } | undefined)?.id);
    });

    await t.test('identical clientRequestKey replays without burning quota again', async () => {
      const key = `replay-${randomUUID()}`;
      const first = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        clientRequestKey: key,
      });
      assert.equal(first.status, 200, JSON.stringify(first.json));
      const firstToken = first.json.previewToken as string;
      assert.ok(firstToken?.length >= 32);

      let aiCalls = 0;
      const original = ai.planItinerary.bind(ai);
      ai.planItinerary = async (input) => {
        aiCalls += 1;
        return original(input);
      };
      const second = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        clientRequestKey: key,
      });
      ai.planItinerary = original;
      assert.equal(second.status, 200, JSON.stringify(second.json));
      assert.equal(aiCalls, 0);
      const secondToken = second.json.previewToken as string;
      assert.ok(secondToken?.length >= 32);
      assert.notEqual(secondToken, firstToken);

      const conflict = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        adults: 3,
        clientRequestKey: key,
      });
      assert.equal(conflict.status, 409, JSON.stringify(conflict.json));
    });

    await t.test('adapter timeout falls back without provider spend', async () => {
      ai.simulatePlanningOutcome = 'timeout';
      const res = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, plannerRequest);
      ai.simulatePlanningOutcome = 'ok';
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.mode, 'deterministic_fallback');
      assert.equal((res.json.planning as { providerSpendUsd?: number } | undefined)?.providerSpendUsd ?? 0, 0);
    });
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try {
      await nestApp?.close();
    } catch {
      // ignore
    }
    try {
      await nestDrizzleClient?.end({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      await fixtureSql?.end({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch {
      // ignore
    }
    try {
      await adminSql.end({ timeout: 1 });
    } catch {
      // ignore
    }
    if (primaryError) {
      // rethrown above
    }
  }
});