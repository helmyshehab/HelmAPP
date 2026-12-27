/**
 * Staff-issued property-level quote for an unpublished Theanna draft, traveler acceptance,
 * mock payment, and the existing manual hotel queue. Disposable Postgres, mock payments and
 * storage, local HTTP only. The IDR 5,436,936 research observation never becomes the offer.
 * Skips when DATABASE_URL is not set.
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

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';
const OTHER_TRAVELER_ID = '59595959-5959-5959-5959-595959595959';
const THEANNA_ID = 'adf14c9a-cbdf-4fad-8401-806a8bf98ad6';
const THEANNA_SLUG = 'canggu--theanna-villa-and-spa-canggu';
const THEANNA_NAME = 'Theanna Villa and Spa Canggu';
const CHECK_IN = '2027-03-12';
const CHECK_OUT = '2027-03-15';
const CHECKOUT_NOW = '2026-12-20T02:00:00.000Z';
const MOCK_TOTAL = 1_250_000;
const RESEARCH_IDR = 5_436_936;
const SUPPLIER_COST = 980_000;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n', 'latin1');

type Json = Record<string, any>;

async function prepareDatabase(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const client = postgres(targetUrl, { max: 1, onnotice() {} });
  try {
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    await client.unsafe(readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8'));
  } finally {
    await client.end({ timeout: 1 });
  }
}

test('Staff-issued hotel quote: unpublished Theanna quote reaches the hotel queue once', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_staff_quote_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let app: { close(): Promise<void> } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let primaryError: unknown;

  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const disposableUrl = url.toString();
    await prepareDatabase(disposableUrl);

    fixture = postgres(disposableUrl, { max: 1, onnotice() {} });
    const db = fixture;
    await db`select set_config('catalog.content_write_helper', '1', false)`;
    await db`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${OTHER_TRAVELER_ID}::uuid, ${OTHER_TRAVELER_ID}, 'other.traveler@helm.local', 'active')
    `;
    await db`insert into identity.user_roles (user_id, role) values (${OTHER_TRAVELER_ID}::uuid, 'customer')`;

    const cityId = randomUUID();
    const destId = randomUUID();
    await db`insert into geo.cities (id, country_code, slug, name_en, name_ar) values (${cityId}::uuid, 'ID', 'qa-bali', 'QA Bali', 'بالي')`;
    await db`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, 'canggu', 'Canggu', 'تشانغو', 'ID', 'draft')
    `;
    await db`
      insert into catalog.places (id, destination_id, city_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${THEANNA_ID}::uuid, ${destId}::uuid, ${cityId}::uuid, 'accommodation',
        ${THEANNA_SLUG}, ${THEANNA_NAME}, 'ذيعانا', 'draft')
    `;

    for (const key of ['SERPAPI_KEY', 'HOTEL_LIVE_QUOTE_SERPAPI_KEY', 'SERPAPI_API_KEY']) delete process.env[key];
    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: disposableUrl, LOG_LEVEL: 'error', API_VERSION: 'v1', AI_PROVIDER: 'mock',
      PAYMENT_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', NOTIFY_PROVIDER: 'console', STORAGE_PROVIDER: 'mock',
      PLANNER_DETERMINISTIC_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
      PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED: 'true', PLANNER_BALI_STAY_MOCK_ENABLED: 'false',
      PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'false',
      HOTEL_LIVE_QUOTES_ENABLED: 'false', PLANNER_LIVE_ITINERARY_ENABLED: 'false',
    });
    globalThis.fetch = (input, init) => {
      const target = new URL(input instanceof Request ? input.url : input);
      assert.equal(target.hostname, '127.0.0.1', 'The test uses local HTTP only');
      return originalFetch(input, init);
    };

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { CLOCK_PORT } = await import('../src/infrastructure/ports/clock.port.ts');
    const { APP_ENV } = await import('../src/infrastructure/config/env.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    let checkoutNow = new Date(CHECKOUT_NOW);
    (nestApp.get(CLOCK_PORT) as { now(): Date }).now = () => checkoutNow;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    const env = nestApp.get(APP_ENV) as {
      NODE_ENV: string;
      PAYMENT_PROVIDER: string;
      PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED: string;
    };
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const otherTraveler = await auth.issueAccessToken({ userId: OTHER_TRAVELER_ID, email: 'other.traveler@helm.local' });
    const call = async (route: string, token: string | null, body?: unknown, method = body ? 'POST' : 'GET') => {
      const res = await fetch(`${baseUrl}/v1${route}`, {
        method,
        headers: {
          Accept: 'application/json', 'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
    };
    const upload = async (route: string, token: string, bytes: Buffer, type: string, name: string) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
      const res = await fetch(`${baseUrl}/v1${route}`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
      });
      const text = await res.text();
      return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
    };
    const issueBody = (overrides: Json = {}) => ({
      travelerEmail: 'demo.customer@helm.local',
      placeId: THEANNA_ID,
      checkIn: CHECK_IN,
      checkOut: CHECK_OUT,
      adults: 2,
      children: 0,
      travelerTotalMinor: MOCK_TOTAL,
      currency: 'EGP',
      includedTermsUnknown: true,
      cancellationTermsUnknown: false,
      cancellationTerms: 'MOCK cancellation: free until 7 days before arrival',
      expiresAt: '2027-03-01T00:00:00.000Z',
      internalCostMinor: 900_000,
      internalCostCurrency: 'EGP',
      internalNotes: 'MOCK staff-only note: not a live rate',
      ...overrides,
    });
    const reservationBody = (overrides: Json = {}) => ({
      bookingChannel: 'hotel_direct', supplierCostMinor: SUPPLIER_COST, supplierCurrency: 'EGP',
      internalNotes: 'MOCK internal note: fake external reservation', propertyMatches: true,
      checkInAt: `${CHECK_IN}T15:00:00+08:00`, checkOutAt: `${CHECK_OUT}T11:00:00+08:00`, adults: 2, children: 0,
      confirmationReference: 'MOCK-THEANNA-0001',
      ...overrides,
    });
    const travelerLeaks = (value: unknown, where: string): void => {
      if (typeof value === 'number') {
        assert.notEqual(value, SUPPLIER_COST, `${where} exposes the supplier cost`);
        assert.notEqual(value, 900_000, `${where} exposes the staff internal cost`);
        assert.notEqual(value, RESEARCH_IDR, `${where} exposes the research observation`);
      }
      if (typeof value === 'string') {
        assert.ok(!/MOCK staff-only note|MOCK internal note/.test(value), `${where} exposes staff notes`);
      }
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          assert.ok(!/internalCost|internalNotes|supplierCost/.test(key), `${where}.${key} is staff-only`);
          travelerLeaks(child, `${where}.${key}`);
        }
      }
    };

    let quoteId = '';
    let draftId = '';
    let bookingId = '';
    let stayId = '';

    await t.test('issue: staff quote an unpublished draft with a labeled MOCK total; public search stays empty', async () => {
      const research = await call('/admin/hotel-quotes', operator, issueBody({
        travelerTotalMinor: RESEARCH_IDR, currency: 'IDR',
      }));
      assert.equal(research.status, 400, JSON.stringify(research.json));
      const usd = await call('/admin/hotel-quotes', operator, issueBody({ currency: 'USD' }));
      assert.equal(usd.status, 400, JSON.stringify(usd.json));
      const issued = await call('/admin/hotel-quotes', operator, issueBody());
      assert.equal(issued.status, 201, JSON.stringify(issued.json));
      quoteId = issued.json.id;
      draftId = issued.json.draftId;
      assert.equal(issued.json.propertyName, THEANNA_NAME);
      assert.equal(issued.json.travelerTotal.totalMinor, MOCK_TOTAL);
      assert.equal(issued.json.includedTerms.status, 'unknown');
      assert.equal(issued.json.internalCost.totalMinor, 900_000);
      const [place] = await db<{ lifecycle: string }[]>`
        select lifecycle_status::text as lifecycle from catalog.places where id = ${THEANNA_ID}::uuid
      `;
      assert.equal(place!.lifecycle, 'draft');
      const search = await call(`/catalog/places?q=${encodeURIComponent('Theanna')}`, null);
      assert.equal(search.status, 200, JSON.stringify(search.json));
      const items = (search.json.items ?? search.json) as Json[];
      assert.equal(Array.isArray(items) ? items.some((item) => item.id === THEANNA_ID || item.slug === THEANNA_SLUG) : false, false);
      const travelerView = await call(`/trips/hotel-quotes/${quoteId}`, customer);
      assert.equal(travelerView.status, 200, JSON.stringify(travelerView.json));
      travelerLeaks(travelerView.json, 'traveler quote');
      assert.equal((await call(`/trips/hotel-quotes/${quoteId}`, otherTraveler)).status, 404);
      assert.equal((await call('/admin/hotel-quotes', customer, issueBody())).status, 403);
    });

    await t.test('accept: only the assigned traveler can accept the current unexpired revision', async () => {
      const prepareEarly = await call('/planner/checkout/prepare', customer, {
        draftId, clientRequestKey: 'staff-quote-early',
      });
      assert.equal(prepareEarly.status, 409, JSON.stringify(prepareEarly.json));
      assert.equal((await call(`/trips/hotel-quotes/${quoteId}/accept`, otherTraveler, { revision: 1 })).status, 404);
      const stale = await call(`/trips/hotel-quotes/${quoteId}/accept`, customer, { revision: 2 });
      assert.equal(stale.status, 409, JSON.stringify(stale.json));
      const accepted = await call(`/trips/hotel-quotes/${quoteId}/accept`, customer, { revision: 1 });
      assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
      assert.equal(accepted.json.status, 'accepted');
    });

    await t.test('revise: an edit needs fresh acceptance and a stale checkout offer cannot be paid', async () => {
      const offer = await call('/planner/checkout/prepare', customer, {
        draftId, clientRequestKey: 'staff-quote-before-edit',
      });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.equal(offer.json.payment.totalMinor, MOCK_TOTAL);
      const revised = await call(`/admin/hotel-quotes/${quoteId}`, operator, {
        expectedRevision: 1,
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
        adults: 2,
        children: 0,
        travelerTotalMinor: MOCK_TOTAL,
        currency: 'EGP',
        includedTermsUnknown: true,
        cancellationTermsUnknown: false,
        cancellationTerms: 'MOCK cancellation: free until 7 days before arrival',
        expiresAt: '2027-03-01T00:00:00.000Z',
        internalCostMinor: 900_000,
        internalCostCurrency: 'EGP',
        internalNotes: 'MOCK staff-only note: not a live rate',
      }, 'PATCH');
      assert.equal(revised.status, 200, JSON.stringify(revised.json));
      assert.equal(revised.json.revision, 2);
      assert.equal(revised.json.acceptedRevision, null);
      const stalePay = await call('/planner/checkout/pay', customer, {
        offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint, clientRequestKey: 'staff-quote-stale',
      });
      assert.equal(stalePay.status, 409, JSON.stringify(stalePay.json));
      const oldAccept = await call(`/trips/hotel-quotes/${quoteId}/accept`, customer, { revision: 1 });
      assert.equal(oldAccept.status, 409, JSON.stringify(oldAccept.json));
      const fresh = await call(`/trips/hotel-quotes/${quoteId}/accept`, customer, { revision: 2 });
      assert.equal(fresh.status, 200, JSON.stringify(fresh.json));
    });

    await t.test('pay: mock payment creates one booking and one hotel-queue stay', async () => {
      const offer = await call('/planner/checkout/prepare', customer, {
        draftId, clientRequestKey: 'staff-quote-pay-offer',
      });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.match(JSON.stringify(offer.json.limitations ?? offer.json.frozenPreview?.limitations ?? []), /MOCK/);
      assert.equal(offer.json.payment.totalMinor, MOCK_TOTAL);
      assert.equal(offer.json.payment.dueNowMinor, MOCK_TOTAL);
      assert.equal(offer.json.payment.balanceMinor, 0);
      const paid = await call('/planner/checkout/pay', customer, {
        offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint, clientRequestKey: 'staff-quote-pay',
      });
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.paymentStatus, 'paid_in_full');
      assert.equal(paid.json.amountPaidMinor, MOCK_TOTAL);
      bookingId = paid.json.bookingId;
      const replay = await call('/planner/checkout/pay', customer, {
        offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint, clientRequestKey: 'staff-quote-pay',
      });
      assert.equal(replay.status, 200, JSON.stringify(replay.json));
      assert.equal(replay.json.bookingId, bookingId);
      const [counts] = await db<{ bookings: number; intents: number }[]>`
        select
          (select count(*)::int from bookings.demo_trip_bookings where draft_id = ${draftId}::uuid) as bookings,
          (select count(*)::int from bookings.payment_intents i
            join bookings.demo_trip_bookings b on b.id = i.booking_id
            where b.draft_id = ${draftId}::uuid) as intents
      `;
      assert.deepEqual({ bookings: counts!.bookings, intents: counts!.intents }, { bookings: 1, intents: 1 });
      const queue = await call('/admin/hotel-bookings', operator);
      const matches = (queue.json.items as Json[]).filter((item) => item.bookingId === bookingId);
      assert.equal(matches.length, 1);
      stayId = matches[0]!.serviceId;
      assert.equal(matches[0]!.propertyName, THEANNA_NAME);
      const detail = await call(`/admin/hotel-bookings/${stayId}`, operator);
      assert.equal(detail.json.acceptedTerms.meals.status, 'unknown');
      assert.equal(detail.json.acceptedTerms.cancellation.status, 'recorded');
      assert.deepEqual(detail.json.acceptedStayCost, { currency: 'EGP', totalMinor: 900_000 });
      assert.equal(detail.json.acceptedTerms.acceptedTotal.totalMinor, MOCK_TOTAL);
    });

    await t.test('confirm: fake reservation, voucher, and traveler view; repeats stay one confirmation', async () => {
      const recorded = await call(`/admin/hotel-bookings/${stayId}/reservation`, operator, reservationBody(), 'PUT');
      assert.equal(recorded.status, 200, JSON.stringify(recorded.json));
      const voucher = await upload(`/admin/hotel-bookings/${stayId}/voucher`, operator, PDF, 'application/pdf', 'MOCK-theanna.pdf');
      assert.equal(voucher.status, 200, JSON.stringify(voucher.json));
      const beforeConfirm = await call(`/trips/demo-bookings/${bookingId}`, customer);
      assert.equal(beforeConfirm.status, 200, JSON.stringify(beforeConfirm.json));
      const pendingStay = (beforeConfirm.json.services as Json[]).find(({ kind }) => kind === 'stay')!;
      assert.equal(pendingStay.document.available, false);
      assert.equal((await call(`/trips/demo-bookings/${bookingId}/services/${pendingStay.id}/document`, customer)).status, 404);
      travelerLeaks(beforeConfirm.json, 'unconfirmed traveler booking');
      const confirmed = await call(`/admin/hotel-bookings/${stayId}/confirm`, operator, {});
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
      const again = await call(`/admin/hotel-bookings/${stayId}/confirm`, operator, {});
      assert.equal(again.status, 200, JSON.stringify(again.json));
      assert.equal(again.json.replayed, true);
      const travelerBooking = await call(`/trips/demo-bookings/${bookingId}`, customer);
      assert.equal(travelerBooking.status, 200, JSON.stringify(travelerBooking.json));
      const stay = (travelerBooking.json.services as Json[]).find(({ kind }) => kind === 'stay')!;
      assert.equal(stay.status, 'confirmed');
      assert.equal(stay.details.reservationReference, 'MOCK-THEANNA-0001');
      assert.equal(stay.document.available, true);
      travelerLeaks(travelerBooking.json, 'traveler booking');
      const document = await call(`/trips/demo-bookings/${bookingId}/services/${stay.id}/document`, customer);
      assert.equal(document.status, 200, JSON.stringify(document.json));
      assert.equal((await call(`/trips/demo-bookings/${bookingId}`, otherTraveler)).status, 404);
    });

    await t.test('expired quote, price-increase block, and mock gate stay closed for public checkout', async () => {
      const second = await call('/admin/hotel-quotes', operator, issueBody({
        expiresAt: '2026-12-21T00:00:00.000Z',
        cancellationTermsUnknown: true,
        cancellationTerms: null,
      }));
      assert.equal(second.status, 201, JSON.stringify(second.json));
      checkoutNow = new Date('2026-12-22T00:00:00.000Z');
      try {
        const expiredAccept = await call(`/trips/hotel-quotes/${second.json.id}/accept`, customer, { revision: 1 });
        assert.equal(expiredAccept.status, 409, JSON.stringify(expiredAccept.json));
        assert.match(JSON.stringify(expiredAccept.json), /expired/i);
      } finally {
        checkoutNow = new Date(CHECKOUT_NOW);
      }

      const third = await call('/admin/hotel-quotes', operator, issueBody());
      assert.equal(third.status, 201, JSON.stringify(third.json));
      assert.equal((await call(`/trips/hotel-quotes/${third.json.id}/accept`, customer, { revision: 1 })).status, 200);
      const offer = await call('/planner/checkout/prepare', customer, {
        draftId: third.json.draftId, clientRequestKey: 'staff-quote-increase',
      });
      const paid = await call('/planner/checkout/pay', customer, {
        offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint, clientRequestKey: 'staff-quote-increase-pay',
      });
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      const queue = await call('/admin/hotel-bookings', operator);
      const stay = (queue.json.items as Json[]).find((item) => item.bookingId === paid.json.bookingId)!;
      const increased = await call(`/admin/hotel-bookings/${stay.serviceId}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-THEANNA-0200', travelerPriceIncreaseMinor: 50_000,
      }), 'PUT');
      assert.equal(increased.json.canConfirm, false);
      assert.equal((await call(`/admin/hotel-bookings/${stay.serviceId}/confirm`, operator, {})).status, 409);

      env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = 'false';
      try {
        assert.equal((await call('/admin/hotel-quotes', operator, issueBody())).status, 404);
        assert.equal((await call(`/trips/hotel-quotes/${quoteId}`, customer)).status, 404);
      } finally {
        env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = 'true';
      }
      env.NODE_ENV = 'development';
      try {
        assert.equal((await call('/admin/hotel-quotes', operator, issueBody())).status, 404);
      } finally {
        env.NODE_ENV = 'test';
      }
      env.PAYMENT_PROVIDER = 'live';
      try {
        assert.equal((await call('/admin/hotel-quotes', operator, issueBody())).status, 404);
      } finally {
        env.PAYMENT_PROVIDER = 'mock';
      }
      const search = await call(`/catalog/places?q=${encodeURIComponent(THEANNA_SLUG)}`, null);
      const items = (search.json.items ?? []) as Json[];
      assert.equal(items.some((item) => item.slug === THEANNA_SLUG), false);
    });
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    globalThis.fetch = originalFetch;
    const cleanupErrors: unknown[] = [];
    await app?.close().catch((error) => cleanupErrors.push(error));
    await nestClient?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await fixture?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch((error) => cleanupErrors.push(error));
    await admin.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    process.env = savedEnv;
    if (!primaryError && cleanupErrors.length > 0) throw cleanupErrors[0];
  }
});
