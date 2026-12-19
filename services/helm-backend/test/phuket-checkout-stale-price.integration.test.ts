/**
 * Phuket checkout must reprice before payment: a supplier rate revised after prepare
 * cannot be charged at the old total (mock payments, disposable DB).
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
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const databaseUrl = process.env.DATABASE_URL;
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const REQUEST = {
  destination: 'phuket', dateMode: 'exact', checkIn: '2027-06-15', checkOut: '2027-06-19', nights: 4,
  adults: 2, pace: 'relaxed', interests: ['nature'], budgetCurrency: 'EGP', displayCurrency: 'EGP',
  budgetKind: 'hard_cap', budgetAmountMinor: 15_000_000,
  budgetInclusions: ['stays', 'activities'], departureAirportCode: 'CAI',
  asOfDate: '2026-12-05',
} as const;

test('Phuket checkout rejects a stale total before payment (HTTP, disposable DB)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_qa_stale_phuket_${Date.now()}_${randomUUID().slice(0, 8)}`;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let db: ReturnType<typeof postgres> | undefined;
  let nestClient: { end?: (o?: object) => Promise<void> } | undefined;
  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    db = postgres(url.toString(), { max: 1 });
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await db.unsafe(readFileSync(path.join(repoRoot, 'supabase/migrations', file), 'utf8'));
    }
    await db`select set_config('catalog.content_write_helper', '1', false)`;
    const ids = await seedPlannerPhuketFixtures(db);
    await db`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'stale-phuket@example.test', 'active')
    `;

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', LOG_LEVEL: 'error', API_VERSION: 'v1',
      SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!',
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: url.toString(), AI_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', STORAGE_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console', PLANNER_DETERMINISTIC_ENABLED: 'true', PLANNER_PERSONALIZATION_ENABLED: 'true',
      PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: 'false', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
      PLANNER_QUOTA_FULL_GENERATE_PER_DAY: '40', HOTEL_LIVE_QUOTES_ENABLED: 'false',
      HOTEL_TRAVELER_QUOTES_ENABLED: 'false',
      PLANNER_PHUKET_TRANSFER_MINUTES_JSON: JSON.stringify(PHUKET_TRANSFER_TEST_FIXTURE),
    });
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: typeof nestClient }).$client;
    const token = await nestApp.get(MockAuthAdapter).issueAccessToken({ userId: CUSTOMER_ID, roles: ['customer'] });
    const baseUrl = (await nestApp.getUrl()) + '/v1';
    const post = async (pathName: string, body: object) => {
      const res = await fetch(baseUrl + pathName, {
        method: 'POST', body: JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      });
      return { status: res.status, json: await res.json() as Record<string, any> };
    };
    const saveDraft = async (checkIn: string, checkOut: string) => {
      const preview = await post('/planner/personalize', { ...REQUEST, checkIn, checkOut, clientRequestKey: randomUUID() });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      const save = await post(`/planner/previews/${preview.json.previewToken}/save`, { clientRequestKey: randomUUID() });
      assert.equal(save.status, 200, JSON.stringify(save.json));
      return String(save.json.draft.id);
    };
    const prepare = async (draftId: string) => {
      const offer = await post('/planner/checkout/prepare', { draftId, clientRequestKey: randomUUID() });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      return offer.json;
    };
    const pay = (offer: Record<string, any>, clientRequestKey: string = randomUUID()) => post('/planner/checkout/pay', {
      offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint, clientRequestKey,
    });
    const ledger = async (draftId: string) => {
      const [row] = await db!`
        select count(distinct b.id)::int as bookings, count(i.id)::int as intents,
          count(i.id) filter (where i.status = 'succeeded')::int as succeeded
        from bookings.demo_trip_bookings b left join bookings.payment_intents i on i.booking_id = b.id
        where b.draft_id = ${draftId}::uuid
      `;
      return row;
    };

    await t.test('unchanged total is accepted', async () => {
      const draftId = await saveDraft('2027-06-15', '2027-06-19');
      const offer = await prepare(draftId);
      const paid = await pay(offer);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.paymentStatus, 'deposit_paid');
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
    });

    const draftId = await saveDraft('2027-06-22', '2027-06-26');
    const stale = await prepare(draftId);
    const staleTotal = Number(stale.payment.totalMinor);

    await t.test('a revised supplier rate rejects the old total with no booking or payment', async () => {
      await db!.begin(async (tx) => {
        const current = await tx`
          update pricing.offer_rate_versions set effective_until = '2027-06-01'
          where offer_id in (${ids.stayOfferId}::uuid, ${ids.patongStayOfferId}::uuid)
            and price_component = 'base' and effective_until is null and effective_from < '2027-06-01'
          returning offer_id, price_component, party_basis, occupancy_code, price_unit, amount_kind, amount,
            currency, tax_inclusion, verification_status
        `;
        assert.ok(current.length > 0);
        for (const rate of current) {
          await tx`
            insert into pricing.offer_rate_versions (
              offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
              amount_kind, amount, currency, tax_inclusion, effective_from, verification_status, source_ref
            ) values (
              ${rate.offer_id}, (select max(version_no) + 1 from pricing.offer_rate_versions where offer_id = ${rate.offer_id}),
              ${rate.price_component}, ${rate.party_basis}, ${rate.occupancy_code}, ${rate.price_unit},
              ${rate.amount_kind}, ${Number(rate.amount) * 1.2}, ${rate.currency}, ${rate.tax_inclusion},
              '2027-06-01', ${rate.verification_status}, 'mock-supplier-revision'
            )
          `;
        }
      });
      const rejected = await pay(stale);
      assert.equal(rejected.status, 409, JSON.stringify(rejected.json));
      assert.match(String(rejected.json.message ?? rejected.json.error?.message ?? JSON.stringify(rejected.json)),
        /prices changed/i);
      assert.deepEqual(await ledger(draftId), { bookings: 0, intents: 0, succeeded: 0 });
    });

    await t.test('the refreshed total needs acceptance, pays once, and retries reuse it', async () => {
      const fresh = await prepare(draftId);
      assert.equal(fresh.requiresAcceptance, true);
      assert.ok(Number(fresh.payment.totalMinor) > staleTotal);
      const paid = await pay(fresh);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.amountPaidMinor, fresh.payment.dueNowMinor);
      const retry = await pay(fresh);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.paymentAttempt.reused, true);
      assert.equal((await pay(stale)).status, 409);
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
    });
  } finally {
    await app?.close().catch(() => undefined);
    await nestClient?.end?.({ timeout: 1 }).catch(() => undefined);
    await db?.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch(() => undefined);
    await adminSql.end({ timeout: 1 });
  }
});
