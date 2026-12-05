/**
 * Explicit traveler journeys A/B for payment-as-admission (disposable Postgres).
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
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const STAFF_ID = '77777777-7777-7777-7777-777777777777';

const BASE_REQUEST = {
  destination: 'phuket',
  dateMode: 'exact',
  checkIn: '2027-06-15',
  checkOut: '2027-06-19',
  nights: 4,
  adults: 2,
  pace: 'relaxed',
  interests: ['nature'],
  budgetCurrency: 'EGP',
  displayCurrency: 'EGP',
  budgetKind: 'hard_cap',
  budgetAmountMinor: 15_000_000,
  budgetInclusions: ['flights', 'stays', 'activities', 'transfers'],
  departureAirportCode: 'CAI',
  asOfDate: '2026-12-05',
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

test('walkthrough A+B: draft/deposit ops path and near-window full upfront', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_walk_a_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrations(disposableUrl);
    fixtureSql = postgres(disposableUrl, { max: 1 });
    await fixtureSql`select set_config('catalog.content_write_helper', '1', false)`;
    await seedPlannerPhuketFixtures(fixtureSql);
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'walk-a@example.test', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'walk-a-staff@example.test', 'active')
    `;
    await fixtureSql`
      insert into identity.user_roles (user_id, role)
      values (${STAFF_ID}::uuid, 'operator'::identity.app_role)
    `;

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
    process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '20';
    process.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED = 'true';
    process.env.PHUKET_BOOKING_CHECKOUT_ENABLED = 'true';
    process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_TRANSFER_TEST_FIXTURE);

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
    );
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp as unknown as typeof app;
    const drizzleClient = nestApp.get(DRIZZLE) as {
      $client?: { end?: (o?: object) => Promise<void> };
    };
    nestDrizzleClient = drizzleClient?.$client as typeof nestDrizzleClient;
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customerToken = await auth.issueAccessToken({
      userId: CUSTOMER_ID,
      roles: ['customer'],
    });
    const staffToken = await auth.issueAccessToken({
      userId: STAFF_ID,
      roles: ['operator'],
    });

    const preview = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      ...BASE_REQUEST,
      clientRequestKey: 'walk-a-preview',
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.json));
    const save = await httpJson(
      baseUrl,
      'POST',
      `/v1/planner/previews/${preview.json.previewToken}/save`,
      customerToken,
      { clientRequestKey: 'walk-a-save', title: 'Walkthrough A' },
    );
    assert.equal(save.status, 200, JSON.stringify(save.json));
    const draftId = (save.json.draft as { id: string }).id;
    const planVersion = Number((save.json as { planVersion?: number }).planVersion ?? 1);

    const staffAfterSave = await httpJson(baseUrl, 'GET', '/v1/admin/trips/demo-bookings', staffToken);
    assert.equal(staffAfterSave.status, 200);
    assert.equal((staffAfterSave.json.items as unknown[]).length, 0, 'saved draft must not admit Admin booking');

    const reopen = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, customerToken);
    assert.equal(reopen.status, 200);

    const offer = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      clientRequestKey: 'walk-a-prepare',
      draftId,
      expectedPlanVersion: planVersion,
    });
    assert.equal(offer.status, 200, JSON.stringify(offer.json));
    const payment = offer.json.payment as {
      dueNowMinor: number;
      balanceMinor: number;
      totalMinor: number;
      balanceDueDate: string | null;
    };
    assert.ok(payment.dueNowMinor > 0);
    assert.ok(payment.balanceMinor > 0);
    assert.equal(payment.dueNowMinor + payment.balanceMinor, payment.totalMinor);

    const paid = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken: offer.json.offerToken,
      offerFingerprint: offer.json.offerFingerprint,
      clientRequestKey: 'walk-a-pay',
    });
    assert.equal(paid.status, 200, JSON.stringify(paid.json));
    assert.equal(paid.json.paymentStatus, 'deposit_paid');
    assert.equal(paid.json.amountPaidMinor, payment.dueNowMinor);
    const bookingId = String(paid.json.bookingId);

    const staffAfterPay = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${bookingId}`,
      staffToken,
    );
    assert.equal(staffAfterPay.status, 200);
    assert.equal((staffAfterPay.json.items as unknown[]).length, 1);
    assert.equal(
      (staffAfterPay.json.items as Array<{ totalMinor: number }>)[0]!.totalMinor,
      payment.totalMinor,
    );

    const services = (staffAfterPay.json.items as Array<{ services: Array<{ id: string; kind: string }> }>)[0]!
      .services;
    for (const service of services) {
      const details =
        service.kind === 'flights'
          ? {
              airline: 'Mock Air',
              flightNumber: 'MA1',
              departureAt: '2027-06-15T08:00:00+07:00',
              arrivalAt: '2027-06-15T20:00:00+07:00',
              bookingReference: 'FL-A',
            }
          : service.kind === 'stay'
            ? {
                property: 'Kata',
                room: 'Garden',
                checkInAt: '2027-06-15T15:00:00+07:00',
                checkOutAt: '2027-06-19T11:00:00+07:00',
                reservationReference: 'ST-A',
              }
            : service.kind === 'activity'
              ? {
                  activityName: 'Tour',
                  time: '2027-06-16T09:00:00+07:00',
                  meetingPoint: 'Lobby',
                  provider: 'Mock',
                }
              : {
                  pickup: 'Airport',
                  dropoff: 'Hotel',
                  pickupAt: '2027-06-15T14:00:00+07:00',
                  providerContact: '+66',
                  confirmationReference: 'TR-A',
                };
      const patch = await httpJson(
        baseUrl,
        'PATCH',
        `/v1/admin/trips/demo-bookings/${bookingId}/services/${service.id}`,
        staffToken,
        { status: 'confirmed', details },
      );
      assert.equal(patch.status, 200, JSON.stringify(patch.json));
    }

    const view = await httpJson(
      baseUrl,
      'GET',
      `/v1/planner/checkout/bookings/${bookingId}`,
      customerToken,
    );
    assert.equal(view.status, 200);
    assert.equal(view.json.fulfillmentStatus, 'confirmed');
    assert.equal(view.json.canPayBalance, true);

    const balance = await httpJson(
      baseUrl,
      'POST',
      `/v1/planner/checkout/bookings/${bookingId}/pay-balance`,
      customerToken,
      { clientRequestKey: 'walk-a-balance' },
    );
    assert.equal(balance.status, 200, JSON.stringify(balance.json));
    assert.equal(balance.json.paymentStatus, 'paid_in_full');
    assert.equal(balance.json.remainingMinor, 0);
    assert.equal(balance.json.amountPaidMinor, payment.totalMinor);

    // Walkthrough B — same Nest app/DB to avoid module env reuse across boots.
    const dateAhead = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const previewB = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      ...BASE_REQUEST,
      checkIn: dateAhead(10),
      checkOut: dateAhead(14),
      clientRequestKey: 'walk-b-preview',
    });
    assert.equal(previewB.status, 200, JSON.stringify(previewB.json));

    const offerB = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      clientRequestKey: 'walk-b-prepare',
      previewToken: previewB.json.previewToken,
      title: 'Walkthrough B',
    });
    assert.equal(offerB.status, 200, JSON.stringify(offerB.json));
    const paymentB = offerB.json.payment as {
      mode: string;
      dueNowMinor: number;
      balanceMinor: number;
      totalMinor: number;
    };
    assert.equal(paymentB.mode, 'full');
    assert.equal(paymentB.balanceMinor, 0);
    assert.equal(paymentB.dueNowMinor, paymentB.totalMinor);

    const paidB = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken: offerB.json.offerToken,
      offerFingerprint: offerB.json.offerFingerprint,
      clientRequestKey: 'walk-b-pay',
    });
    assert.equal(paidB.status, 200, JSON.stringify(paidB.json));
    assert.equal(paidB.json.paymentStatus, 'paid_in_full');
    assert.equal(paidB.json.remainingMinor, 0);
    assert.equal(paidB.json.amountPaidMinor, paymentB.totalMinor);
    const bookingIdB = String(paidB.json.bookingId);

    const staffB = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${bookingIdB}`,
      staffToken,
    );
    assert.equal(staffB.status, 200);
    assert.equal((staffB.json.items as unknown[]).length, 1);
    const rowB = (staffB.json.items as Array<{
      paymentStatus: string;
      amountPaidMinor: number;
      totalMinor: number;
    }>)[0]!;
    assert.equal(rowB.paymentStatus, 'paid_in_full');
    assert.equal(rowB.amountPaidMinor, paymentB.totalMinor);
    assert.equal(rowB.totalMinor, paymentB.totalMinor);

    const later = new Date(`${dateAhead(65)}T00:00:00Z`);
    const { checkIn: _checkIn, checkOut: _checkOut, ...flexibleRequest } = BASE_REQUEST;
    for (const selection of [
      { dateMode: 'flexible_range', flexibleFrom: dateAhead(10), flexibleTo: dateAhead(15), expected: 'full' },
      { dateMode: 'flexible_range', flexibleFrom: dateAhead(65), flexibleTo: dateAhead(70), expected: 'deposit' },
      { dateMode: 'flexible_month', preferredYear: later.getUTCFullYear(), preferredMonth: later.getUTCMonth() + 1, expected: 'deposit' },
    ]) {
      const { expected, ...dates } = selection;
      const key = `walk-dates-${dates.dateMode}-${expected}`;
      const preview = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...flexibleRequest, ...dates, clientRequestKey: `${key}-preview`,
      });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      assert.equal(typeof preview.json.previewToken, 'string');
      const checkout = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
        previewToken: preview.json.previewToken, clientRequestKey: `${key}-prepare`,
      });
      assert.equal(checkout.status, 200, JSON.stringify(checkout.json));
      assert.equal(checkout.json.tripStartDate, preview.json.selectedCheckIn);
      const payment = checkout.json.payment as { mode: string; totalMinor: number; dueNowMinor: number; balanceMinor: number };
      assert.equal(payment.mode, expected);
      assert.equal(payment.dueNowMinor, expected === 'full' ? payment.totalMinor : Math.floor(payment.totalMinor / 2));
      assert.equal(payment.dueNowMinor + payment.balanceMinor, payment.totalMinor);
    }
  } finally {
    try {
      if (app) await app.close();
    } catch {
      // ignore
    }
    try {
      if (nestDrizzleClient?.end) await nestDrizzleClient.end({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      if (fixtureSql) await fixtureSql.end({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      process.env.DATABASE_URL = databaseUrl;
      await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch {
      // ignore
    }
    try {
      await adminSql.end({ timeout: 1 });
    } catch {
      // ignore
    }
  }
});
