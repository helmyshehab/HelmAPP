import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
/**
 * Prompt 6 — concurrent personalize/save hardening (mock AI only).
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
import { seedPlannerPhuketFixtures, type PlannerFixtureIds } from './support/planner-phuket-fixtures.ts';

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

test('planner concurrency: identical personalize key and consumed saves', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_planner_p6_conc_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let nestApp:
    | { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T }
    | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let fixtureIds: PlannerFixtureIds | undefined;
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
        'planner-p6-conc@test.local',
        'active'
      )
      on conflict (id) do nothing
    `;
    fixtureIds = await seedPlannerPhuketFixtures(fixtureSql);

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
    const baseUrl = await nestApp.getUrl();

    await t.test('simultaneous identical personalize burns one AI call and one quota unit', async () => {
      const clientKey = `conc-personalize-${randomUUID()}`;
      let aiCalls = 0;
      const original = ai.planItinerary.bind(ai);
      ai.planItinerary = async (input) => {
        aiCalls += 1;
        await new Promise((r) => setTimeout(r, 120));
        return original(input);
      };

      const [first, second] = await Promise.all([
        httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
          ...plannerRequest,
          clientRequestKey: clientKey,
        }),
        httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
          ...plannerRequest,
          clientRequestKey: clientKey,
        }),
      ]);
      ai.planItinerary = original;

      assert.equal(first.status, 200, JSON.stringify(first.json));
      assert.equal(second.status, 200, JSON.stringify(second.json));
      const tokenA = first.json.previewToken as string;
      const tokenB = second.json.previewToken as string;
      assert.ok(tokenA?.length >= 32);
      assert.ok(tokenB?.length >= 32);
      assert.notEqual(tokenA, tokenB);
      assert.equal(aiCalls, 1);

      const usageRows = await fixtureSql!`
        select count(*)::int as n
        from planner.usage_reservations
        where user_id = ${CUSTOMER_ID}::uuid
          and operation = 'full_generate'::planner.usage_operation
      `;
      assert.equal(Number(usageRows[0]?.n ?? 0), 1);

      const counterRows = await fixtureSql!`
        select reserved_count::int as reserved_count
        from planner.usage_counters
        where user_id = ${CUSTOMER_ID}::uuid
          and operation = 'full_generate'::planner.usage_operation
      `;
      assert.ok(Number(counterRows[0]?.reserved_count ?? 0) >= 1);

      const saveA = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${tokenA}/save`,
        customerToken,
        { clientRequestKey: `conc-save-a-${randomUUID()}`, title: 'Concurrent A' },
      );
      assert.equal(saveA.status, 200, JSON.stringify(saveA.json));
      const draftId = (saveA.json.draft as { id: string }).id;

      const saveB = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${tokenB}/save`,
        customerToken,
        { clientRequestKey: `conc-save-b-${randomUUID()}`, title: 'Concurrent B' },
      );
      assert.equal(saveB.status, 200, JSON.stringify(saveB.json));
      assert.equal((saveB.json.draft as { id: string }).id, draftId);

      const draftCount = await fixtureSql!`
        select count(*)::int as n
        from trips.trip_drafts
        where user_id = ${CUSTOMER_ID}::uuid
          and planner_source is not null
          and deleted_at is null
      `;
      assert.equal(Number(draftCount[0]?.n ?? 0), 1);
    });

    await t.test('same clientRequestKey with different adults returns 409', async () => {
      const key = `conc-conflict-adults-${randomUUID()}`;
      const ok = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        clientRequestKey: key,
      });
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      const conflict = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        adults: 3,
        clientRequestKey: key,
      });
      assert.equal(conflict.status, 409, JSON.stringify(conflict.json));
    });

    await t.test('consumed preview save replays same draft after inventory drift', async () => {
      const key = `conc-consumed-${randomUUID()}`;
      const personalized = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...plannerRequest,
        clientRequestKey: key,
      });
      assert.equal(personalized.status, 200, JSON.stringify(personalized.json));
      const previewToken = personalized.json.previewToken as string;

      const saved = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${previewToken}/save`,
        customerToken,
        { clientRequestKey: `conc-consumed-save-${randomUUID()}` },
      );
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
      const draftId = (saved.json.draft as { id: string }).id;

      await fixtureSql!`
        update pricing.offers
        set is_active = false
        where id = ${fixtureIds!.stayOfferId}::uuid
      `;

      const replay = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${previewToken}/save`,
        customerToken,
        { clientRequestKey: `conc-consumed-replay-${randomUUID()}` },
      );
      assert.equal(replay.status, 200, JSON.stringify(replay.json));
      assert.equal((replay.json.draft as { id: string }).id, draftId);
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