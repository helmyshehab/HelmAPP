/**
 * Phuket booking checkout: deposit → Ops → balance (mock payments, disposable DB).
 * Skips only when DATABASE_URL is unset (CI always sets it).
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import {
  balanceDueDateOneMonthBefore,
  splitDepositBalance,
} from '../src/modules/bookings/domain/phuket-deposit.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OTHER_ID = '66666666-6666-6666-6666-666666666666';
const STAFF_ID = '77777777-7777-7777-7777-777777777777';

const CHECKOUT_REQUEST = {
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
  clientRequestKey: 'phuket-checkout-flow-base',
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

test('odd totals split without remainder loss', () => {
  for (const total of [1, 2, 3, 99, 5_260_001]) {
    const split = splitDepositBalance({
      totalMinor: total,
      tripStartYmd: '2027-06-15',
      checkoutYmd: '2026-12-01',
    });
    assert.equal(split.depositMinor + split.balanceMinor, total);
    assert.equal(split.depositMinor, Math.floor(total / 2));
  }
});

test('month-end balance deadlines and full-upfront window', () => {
  assert.equal(balanceDueDateOneMonthBefore('2027-03-31'), '2027-02-28');
  const onDeadline = splitDepositBalance({
    totalMinor: 1000,
    tripStartYmd: '2027-03-16',
    checkoutYmd: '2027-02-16',
  });
  assert.equal(onDeadline.collectFullUpfront, true);
  assert.equal(onDeadline.depositMinor, 1000);
  assert.equal(onDeadline.balanceMinor, 0);
});

test('Phuket checkout deposit → Ops → balance (HTTP, disposable DB)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_checkout_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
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
    await seedPlannerPhuketFixtures(fixtureSql);
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'checkout-customer@example.test', 'active'),
        (${OTHER_ID}::uuid, ${OTHER_ID}, 'checkout-other@example.test', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'checkout-staff@example.test', 'active')
    `;
    await fixtureSql`
      insert into identity.user_roles (user_id, role)
      values (${STAFF_ID}::uuid, 'operator'::identity.app_role)
    `;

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
    process.env.PHUKET_BOOKING_CHECKOUT_ENABLED = 'true';
    process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '40';
    process.env.PLANNER_QUOTA_DAY_REGEN_PER_DAY = '40';
    process.env.HOTEL_LIVE_QUOTES_ENABLED = 'false';
    process.env.HOTEL_TRAVELER_QUOTES_ENABLED = 'false';
    process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_TRANSFER_TEST_FIXTURE);

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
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
    const otherToken = await auth.issueAccessToken({
      userId: OTHER_ID,
      roles: ['customer'],
    });
    const staffToken = await auth.issueAccessToken({
      userId: STAFF_ID,
      roles: ['operator'],
    });
    const baseUrl = await nestApp.getUrl();

    await t.test('flag off returns 404', async () => {
      const env = nestApp.get(APP_ENV) as { PHUKET_BOOKING_CHECKOUT_ENABLED: boolean };
      env.PHUKET_BOOKING_CHECKOUT_ENABLED = false;
      try {
        const res = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
          clientRequestKey: 'checkout-flag-off-key',
          draftId: randomUUID(),
        });
        assert.equal(res.status, 404);
      } finally {
        env.PHUKET_BOOKING_CHECKOUT_ENABLED = true;
      }
    });

    let draftId = '';
    let planVersion = 1;
    let offerToken = '';
    let offerFingerprint = '';
    let bookingId = '';
    let dueNowMinor = 0;
    let totalMinor = 0;
    let balanceMinor = 0;

    await t.test('save draft then prepare deposit offer', async () => {
      const preview = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...CHECKOUT_REQUEST,
        clientRequestKey: 'checkout-preview-1',
      });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      const token = preview.json.previewToken as string;
      const save = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${token}/save`,
        customerToken,
        { clientRequestKey: 'checkout-save-1' },
      );
      assert.equal(save.status, 200, JSON.stringify(save.json));
      draftId = (save.json.draft as { id: string }).id;
      planVersion = Number((save.json as { planVersion?: number }).planVersion ?? 1);

      const offer = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
        clientRequestKey: 'checkout-prepare-1',
        draftId,
        expectedPlanVersion: planVersion,
      });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      offerToken = String(offer.json.offerToken);
      offerFingerprint = String(offer.json.offerFingerprint);
      const payment = offer.json.payment as Record<string, unknown>;
      assert.equal(payment.mode, 'deposit');
      assert.equal(payment.mockPayment, true);
      dueNowMinor = Number(payment.dueNowMinor);
      totalMinor = Number(payment.totalMinor);
      balanceMinor = Number(payment.balanceMinor);
      assert.equal(dueNowMinor + balanceMinor, totalMinor);
      assert.ok(dueNowMinor > 0);
      assert.ok(balanceMinor > 0);
      assert.equal(payment.balanceDueDate, '2027-05-15');
    });

    await t.test('failed payment leaves amount due unchanged and hides from Admin', async () => {
      const failed = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
        offerToken,
        offerFingerprint,
        clientRequestKey: 'checkout-pay-fail-1',
        simulateFailure: true,
      });
      assert.equal(failed.status, 200, JSON.stringify(failed.json));
      const attempt = failed.json.paymentAttempt as { status: string };
      assert.equal(attempt.status, 'failed');
      assert.equal(failed.json.paymentStatus, 'awaiting_payment');
      assert.equal(failed.json.amountPaidMinor, 0);
      bookingId = String(failed.json.bookingId);
      assert.ok(bookingId);

      const staffBefore = await httpJson(
        baseUrl,
        'GET',
        `/v1/admin/trips/demo-bookings?id=${bookingId}`,
        staffToken,
      );
      assert.equal(staffBefore.status, 200, JSON.stringify(staffBefore.json));
      assert.equal((staffBefore.json.items as unknown[]).length, 0);

      const staffRecent = await httpJson(
        baseUrl,
        'GET',
        '/v1/admin/trips/demo-bookings',
        staffToken,
      );
      assert.equal(staffRecent.status, 200);
      assert.equal(
        (staffRecent.json.items as Array<{ id: string }>).filter((item) => item.id === bookingId)
          .length,
        0,
      );

      const travelerList = await httpJson(baseUrl, 'GET', '/v1/trips/demo-bookings', customerToken);
      assert.equal(travelerList.status, 200);
      assert.equal(
        (travelerList.json.items as Array<{ id: string }>).filter((item) => item.id === bookingId)
          .length,
        0,
      );
    });

    await t.test('successful deposit + idempotent retry admits exactly one Admin booking', async () => {
      const payKey = 'checkout-pay-ok-1';
      const payOnce = () =>
        httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
          offerToken,
          offerFingerprint,
          clientRequestKey: payKey,
        });
      const [paid, concurrent] = await Promise.all([payOnce(), payOnce()]);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(concurrent.status, 200, JSON.stringify(concurrent.json));
      assert.equal(paid.json.paymentStatus, 'deposit_paid');
      assert.equal(concurrent.json.paymentStatus, 'deposit_paid');
      assert.equal(paid.json.amountPaidMinor, dueNowMinor);
      assert.equal(concurrent.json.amountPaidMinor, dueNowMinor);
      assert.equal(paid.json.fulfillmentStatus, 'awaiting_operations');
      assert.equal(paid.json.mockPayment, true);
      bookingId = String(paid.json.bookingId);
      assert.equal(String(concurrent.json.bookingId), bookingId);

      const retry = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
        offerToken,
        offerFingerprint,
        clientRequestKey: payKey,
      });
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.paymentStatus, 'deposit_paid');
      assert.equal(
        (retry.json.paymentAttempt as { amountMinor: number }).amountMinor,
        (paid.json.paymentAttempt as { amountMinor: number }).amountMinor,
      );
      assert.equal(retry.json.amountPaidMinor, dueNowMinor);
      const attempt = retry.json.paymentAttempt as { reused?: boolean };
      assert.equal(attempt.reused, true);

      const intents = await fixtureSql!`
        select count(*)::int as n
        from bookings.payment_intents
        where booking_id = ${bookingId}::uuid and status = 'succeeded'
      `;
      assert.equal(Number(intents[0]?.n), 1);

      const staffAfter = await httpJson(
        baseUrl,
        'GET',
        `/v1/admin/trips/demo-bookings?id=${bookingId}`,
        staffToken,
      );
      assert.equal(staffAfter.status, 200, JSON.stringify(staffAfter.json));
      assert.equal((staffAfter.json.items as unknown[]).length, 1);
      assert.equal((staffAfter.json.items as Array<{ paymentStatus: string }>)[0]!.paymentStatus, 'deposit_paid');

      const staffList = await httpJson(baseUrl, 'GET', '/v1/admin/trips/demo-bookings', staffToken);
      assert.equal(
        (staffList.json.items as Array<{ id: string }>).filter((item) => item.id === bookingId).length,
        1,
      );
    });

    await t.test('cross-user cannot read or pay booking', async () => {
      const get = await httpJson(
        baseUrl,
        'GET',
        `/v1/planner/checkout/bookings/${bookingId}`,
        otherToken,
      );
      assert.equal(get.status, 404);
      const bal = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/checkout/bookings/${bookingId}/pay-balance`,
        otherToken,
        { clientRequestKey: 'other-balance-steal' },
      );
      assert.equal(bal.status, 404);
    });

    await t.test('balance blocked until Operations confirms', async () => {
      const early = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/checkout/bookings/${bookingId}/pay-balance`,
        customerToken,
        { clientRequestKey: 'balance-too-early' },
      );
      assert.equal(early.status, 409);
    });

    await t.test('Operations confirms services then traveler pays balance', async () => {
      const staff = await httpJson(
        baseUrl,
        'GET',
        `/v1/admin/trips/demo-bookings?id=${bookingId}`,
        staffToken,
      );
      assert.equal(staff.status, 200, JSON.stringify(staff.json));
      const items = staff.json.items as Array<Record<string, unknown>>;
      assert.equal(items.length, 1);
      assert.equal(items[0]!.paymentStatus, 'deposit_paid');
      assert.equal(items[0]!.bookingKind, 'phuket_planner');
      const services = items[0]!.services as Array<{ id: string; kind: string }>;
      assert.ok(services.length >= 1);

      for (const service of services) {
        let details: Record<string, string>;
        if (service.kind === 'flights') {
          details = {
            airline: 'Mock Air',
            flightNumber: 'MA100',
            departureAt: '2027-06-15T08:00:00+07:00',
            arrivalAt: '2027-06-15T20:00:00+07:00',
            bookingReference: 'FLIGHT-PHUKET',
          };
        } else if (service.kind === 'stay') {
          details = {
            property: 'Kata Hotel',
            room: 'Garden',
            checkInAt: '2027-06-15T15:00:00+07:00',
            checkOutAt: '2027-06-19T11:00:00+07:00',
            reservationReference: 'STAY-PHUKET',
          };
        } else if (service.kind === 'activity') {
          details = {
            activityName: 'Island tour',
            time: '2027-06-16T09:00:00+07:00',
            meetingPoint: 'Lobby',
            provider: 'Mock Experiences',
          };
        } else {
          details = {
            pickup: 'Airport',
            dropoff: 'Hotel',
            pickupAt: '2027-06-15T14:00:00+07:00',
            providerContact: '+66-000-0000',
            confirmationReference: 'TR-PHUKET',
          };
        }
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
      assert.equal(view.json.canPayBalance, true);
      assert.equal(view.json.fulfillmentStatus, 'confirmed');
      assert.equal(view.json.remainingMinor, balanceMinor);

      const trips = await httpJson(baseUrl, 'GET', '/v1/trips/demo-bookings', customerToken);
      assert.equal(trips.status, 200, JSON.stringify(trips.json));
      const listed = (trips.json.items as Array<Record<string, unknown>>)
        .find((item) => item.id === bookingId);
      assert.ok(listed);
      const quote = listed.quote as Record<string, unknown>;
      for (const field of ['id', 'draftId', 'source', 'currency', 'rateVersion', 'createdAt', 'expiresAt']) {
        assert.equal(typeof quote[field], 'string', field);
      }
      for (const field of ['travelerCount', 'nights', 'flightTotalEgp', 'lodgingTotalEgp',
        'activitiesTotalEgp', 'transferTotalEgp', 'totalEgp']) {
        assert.ok(Number.isInteger(quote[field]), field);
      }

      const payRemaining = () => httpJson(
        baseUrl,
        'POST',
        `/v1/planner/checkout/bookings/${bookingId}/pay-balance`,
        customerToken,
        { clientRequestKey: 'balance-pay-1' },
      );
      const [balance, retry] = await Promise.all([payRemaining(), payRemaining()]);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.amountPaidMinor, totalMinor);
      assert.equal(balance.status, 200, JSON.stringify(balance.json));
      assert.equal(balance.json.paymentStatus, 'paid_in_full');
      assert.equal(balance.json.amountPaidMinor, totalMinor);
      assert.equal(balance.json.remainingMinor, 0);
      assert.equal(balance.json.fulfillmentStatus, 'confirmed');
    });

    await t.test('draft edit after checkout leaves frozen booking snapshot', async () => {
      const bookingBefore = await httpJson(
        baseUrl,
        'GET',
        `/v1/trips/demo-bookings/${bookingId}`,
        customerToken,
      );
      assert.equal(bookingBefore.status, 200);
      const frozen = bookingBefore.json.constraints as Record<string, unknown>;
      assert.equal(frozen.mockPayment, true);
      const priceLines = frozen.priceLines as Array<{ label: string; totalMinor: number | null }>;
      assert.ok(priceLines.length > 0);
      assert.ok(priceLines.every((line) => line.label && Number.isInteger(line.totalMinor)));

      await fixtureSql!`
        update trips.trip_drafts
        set title = 'Edited after booking',
            plan_version = plan_version + 1
        where id = ${draftId}::uuid
      `;
      const bookingAfter = await httpJson(
        baseUrl,
        'GET',
        `/v1/trips/demo-bookings/${bookingId}`,
        customerToken,
      );
      assert.equal(bookingAfter.status, 200);
      assert.deepEqual(bookingAfter.json.constraints, frozen);
      assert.equal(bookingAfter.json.paymentStatus, 'paid_in_full');
      assert.equal(bookingAfter.json.totalMinor, totalMinor);
      assert.notEqual(bookingAfter.json.title, 'Edited after booking');
    });

    await t.test('direct checkout from unsaved preview token', async () => {
      const preview = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...CHECKOUT_REQUEST,
        checkIn: '2027-09-10',
        checkOut: '2027-09-14',
        clientRequestKey: 'checkout-preview-direct',
      });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      const token = String(preview.json.previewToken);
      const offer = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
        clientRequestKey: 'checkout-prepare-direct',
        previewToken: token,
        title: 'Phuket direct checkout',
      });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.equal(typeof offer.json.draftId, 'string');
      const payment = offer.json.payment as { mode: string; dueNowMinor: number; totalMinor: number };
      assert.ok(payment.dueNowMinor > 0);
      const paid = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
        offerToken: offer.json.offerToken,
        offerFingerprint: offer.json.offerFingerprint,
        clientRequestKey: 'checkout-pay-direct',
      });
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.ok(
        paid.json.paymentStatus === 'deposit_paid' || paid.json.paymentStatus === 'paid_in_full',
      );
    });

    await t.test('full upfront inside one-month window', async () => {
      const dateAhead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const nearTrip = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
        ...CHECKOUT_REQUEST,
        checkIn: dateAhead(10),
        checkOut: dateAhead(14),
        clientRequestKey: 'checkout-preview-full',
      });
      assert.equal(nearTrip.status, 200, JSON.stringify(nearTrip.json));
      const offer = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
        clientRequestKey: 'checkout-prepare-full',
        previewToken: nearTrip.json.previewToken,
      });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      const payment = offer.json.payment as {
        mode: string;
        dueNowMinor: number;
        balanceMinor: number;
        totalMinor: number;
      };
      assert.equal(payment.mode, 'full');
      assert.equal(payment.balanceMinor, 0);
      assert.equal(payment.dueNowMinor, payment.totalMinor);
      const paid = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
        offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint,
        clientRequestKey: 'checkout-pay-full',
      });
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.paymentStatus, 'paid_in_full');
      assert.equal(paid.json.remainingMinor, 0);
      assert.equal(paid.json.amountPaidMinor, payment.totalMinor);

      const fullBookingId = String(paid.json.bookingId);
      const staffFull = await httpJson(
        baseUrl,
        'GET',
        `/v1/admin/trips/demo-bookings?id=${fullBookingId}`,
        staffToken,
      );
      assert.equal(staffFull.status, 200, JSON.stringify(staffFull.json));
      assert.equal((staffFull.json.items as unknown[]).length, 1);
      assert.equal(
        (staffFull.json.items as Array<{ paymentStatus: string; amountPaidMinor: number }>)[0]!
          .paymentStatus,
        'paid_in_full',
      );
      assert.equal(
        (staffFull.json.items as Array<{ amountPaidMinor: number }>)[0]!.amountPaidMinor,
        payment.totalMinor,
      );
    });

  } catch (error) {
    primaryError = error;
    throw error;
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
    void primaryError;
  }
});
