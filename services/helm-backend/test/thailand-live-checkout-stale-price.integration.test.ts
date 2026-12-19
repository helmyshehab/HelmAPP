/**
 * Thailand live checkout must not charge a package snapshot after a supplier revises one of
 * its quotes (mock supplier quotes, stubbed providers, mock payments, disposable DB).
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
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const STAFF_ID = '66666666-6666-6666-6666-666666666666';
const REQUEST = {
  checkIn: '2027-04-06', adults: 2,
  segments: [{ city: 'bangkok', nights: 3 }, { city: 'krabi', nights: 3 }, { city: 'phuket', nights: 3 }],
  mockPricing: { upgrade: false, includeActivity: true, rankedActivities: true,
    phuketHotel: 'peranakan-boutique', budgetEgp: 125000 },
  itinerary: { interests: ['culture'], pace: 'balanced' },
};
const SUPPLIER_QUOTES = [
  ['room:s-box:2027-04-09', '2027-04-06', 600000],
  ['room:seabass:2027-04-12', '2027-04-09', 700000],
  ['room:peranakan-boutique:2027-04-15', '2027-04-12', 650000],
  ['airport:BKK:asok-nana:arrival', '2027-04-06', 90000],
  ['airport:BKK:asok-nana:departure', '2027-04-09', 90000],
  ['airport:KBV:krabi-town:arrival', '2027-04-09', 70000],
  ['airport:HKT:phuket-town:departure', '2027-04-15', 100000],
  ['ferry:krabi-town:phuket-town', '2027-04-12', 280000],
  ['activity:phuket-james-bond:phuket-town', '2027-04-13', 700000],
  ['activity:phuket-phi-phi:phuket-town', '2027-04-14', 900000],
] as const;

test('Thailand live checkout rejects a revised supplier quote before payment (HTTP, disposable DB)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_qa_stale_thailand_${Date.now()}_${randomUUID().slice(0, 8)}`;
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
    await db.unsafe(readFileSync(path.join(repoRoot, 'services/helm-backend/test/support/thailand-expansion-catalog.sql'), 'utf8'));
    await db`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status) values
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'stale-thailand@example.test', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'stale-thailand-staff@example.test', 'active')
    `;
    await db`insert into identity.user_roles (user_id, role) values (${STAFF_ID}::uuid, 'operator'::identity.app_role)`;

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', LOG_LEVEL: 'error', API_VERSION: 'v1',
      SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!',
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: url.toString(), AI_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', STORAGE_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console', PLANNER_DETERMINISTIC_ENABLED: 'true',
      PLANNER_THAILAND_EXPANSION_PREVIEW_ENABLED: 'true', PLANNER_THAILAND_EXPANSION_LIVE_QUOTES_ENABLED: 'true',
      PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
      HOTEL_LIVE_QUOTES_ENABLED: 'true', PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: '6',
    });
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { SerpApiThailandFlightsService } = await import('../src/modules/planner/application/serpapi-thailand-flights.service.ts');
    const { HotelLiveQuotesService } = await import('../src/modules/planner/application/hotel-live-quotes.service.ts');
    const { PricingRepository } = await import('../src/modules/pricing/infrastructure/pricing.repository.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: typeof nestClient }).$client;

    const now = new Date();
    const flights = nestApp.get(SerpApiThailandFlightsService);
    flights.search = async (leg) => ({ providerAvailable: true, checked: [{
      currency: 'USD', totalMinor: 20000, seller: 'Test airline', baggageEvidence: 'One checked bag per adult',
      durationMinutes: 90, observedAt: now.toISOString(), flights: [{ from: leg.from, to: leg.to,
        departureLocal: leg.departures.at(-1)! + ' 09:00', arrivalLocal: (leg.arriveOn ?? leg.departures[0]) + ' 12:00',
        flightNumber: 'TEST100' }],
    }] });
    const hotels = nestApp.get(HotelLiveQuotesService);
    hotels.search = async (dates, placeId) => {
      const quote = { placeId: placeId!, hotelName: 'Mapped test hotel', checkIn: dates.checkIn!, checkOut: dates.checkOut!,
        totalMinor: 10000, observedAt: now.toISOString(), currency: 'USD' as const, status: 'priced' as const,
        supplierConfirmationRequired: true as const };
      return { currency: 'USD', adults: 2, children: 0, nights: 3, possibleCheckInDates: 1, datesChecked: [],
        rangeCoverage: 1, requests: 0, cheapestChecked: quote, selectionReason: 'Cheapest stay checked.',
        quotes: [quote], supplierConfirmationRequired: true, status: 'ok' } as never;
    };
    nestApp.get(PricingRepository).getFxReference = async ({ baseCurrency, quoteCurrency, onDate }) =>
      ({ id: 'stale-price-fixture', baseCurrency, quoteCurrency, rate: '50', effectiveOn: onDate, source: 'test' }) as never;

    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, roles: ['customer'] });
    const staff = await auth.issueAccessToken({ userId: STAFF_ID, roles: ['operator'] });
    const baseUrl = (await nestApp.getUrl()) + '/v1';
    const post = async (pathName: string, body: object, token = customer) => {
      const res = await fetch(baseUrl + pathName, {
        method: 'POST', body: JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      });
      return { status: res.status, json: await res.json() as Record<string, any> };
    };
    const recordQuote = async (serviceKey: string, serviceDate: string, totalMinor: number) => {
      const receipt = await post('/admin/planner/thailand/supplier-quotes', {
        serviceKey, serviceDate, totalMinor, currency: 'EGP', sourceRef: 'mock-supplier-stale-price',
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      }, staff);
      assert.equal(receipt.status, 201, JSON.stringify(receipt.json));
    };
    const preview = async () => {
      const quote = await post('/planner/thailand/route-preview', REQUEST);
      assert.equal(quote.status, 200, JSON.stringify(quote.json));
      assert.equal(quote.json.bookable, true, JSON.stringify(quote.json.missing));
      assert.ok(quote.json.liveQuoteId);
      return quote.json;
    };
    const saveDraft = async (request: object) => {
      const draft = await post('/trips/drafts', { title: 'Thailand stale-price test',
        constraints: { kind: 'thailand_expansion_demo_v1', request } });
      assert.ok(draft.status === 200 || draft.status === 201, JSON.stringify(draft.json));
      return String(draft.json.id);
    };
    const prepare = (draftId: string) => post('/planner/checkout/prepare', { draftId, clientRequestKey: randomUUID() });
    const pay = (offer: Record<string, any>, clientRequestKey: string = randomUUID()) => post('/planner/checkout/pay', {
      offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint, clientRequestKey,
    });
    const makeLegacy = (liveQuoteId: string) => db!`
      update planner.thailand_live_package_quotes set payload = payload - 'supplierQuoteIds'
      where id = ${liveQuoteId}::uuid
    `;
    let paidLegacy: { liveQuoteId: string; offer: Record<string, any>; key: string; result: Record<string, any> } | undefined;
    const ledger = async (draftId: string) => {
      const [row] = await db!`
        select count(distinct b.id)::int as bookings, count(i.id)::int as intents,
          count(i.id) filter (where i.status = 'succeeded')::int as succeeded
        from bookings.demo_trip_bookings b left join bookings.payment_intents i on i.booking_id = b.id
        where b.draft_id = ${draftId}::uuid
      `;
      return row;
    };

    for (const [serviceKey, serviceDate, totalMinor] of SUPPLIER_QUOTES) {
      await recordQuote(serviceKey, serviceDate, totalMinor);
    }

    await t.test('unchanged supplier quotes are accepted', async () => {
      const quote = await preview();
      const draftId = await saveDraft({ ...REQUEST, liveQuoteId: quote.liveQuoteId });
      const offer = await prepare(draftId);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.equal(offer.json.payment.totalMinor, quote.packageTotal.totalMinor);
      const key = randomUUID();
      const paid = await pay(offer.json, key);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.paymentStatus, 'deposit_paid');
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      paidLegacy = { liveQuoteId: quote.liveQuoteId, offer: offer.json, key, result: paid.json };
    });

    const reviewed = await preview();
    const staleDraftId = await saveDraft({ ...REQUEST, liveQuoteId: reviewed.liveQuoteId });
    const staleOffer = await prepare(staleDraftId);
    assert.equal(staleOffer.status, 200, JSON.stringify(staleOffer.json));

    await t.test('a revised ferry quote rejects the stored total with no booking or payment', async () => {
      await recordQuote('ferry:krabi-town:phuket-town', '2027-04-12', 320000);
      const rejected = await pay(staleOffer.json);
      assert.equal(rejected.status, 409, JSON.stringify(rejected.json));
      assert.match(JSON.stringify(rejected.json), /supplier revised a price/i);
      assert.deepEqual(await ledger(staleDraftId), { bookings: 0, intents: 0, succeeded: 0 });
      assert.equal((await prepare(staleDraftId)).status, 409);
    });

    await t.test('the refreshed total needs acceptance, pays once, and retries reuse it', async () => {
      const refreshed = await preview();
      assert.equal(refreshed.packageTotal.totalMinor - reviewed.packageTotal.totalMinor, 40000);
      const draftId = await saveDraft({ ...REQUEST, liveQuoteId: refreshed.liveQuoteId,
        reviewedTotalMinor: reviewed.packageTotal.totalMinor });
      const offer = await prepare(draftId);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.equal(offer.json.requiresAcceptance, true);
      assert.equal(offer.json.previousTotalMinor, reviewed.packageTotal.totalMinor);
      assert.equal(offer.json.payment.totalMinor, refreshed.packageTotal.totalMinor);
      const paid = await pay(offer.json);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.amountPaidMinor, offer.json.payment.dueNowMinor);
      const retry = await pay(offer.json);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.paymentAttempt.reused, true);
      assert.equal((await pay(staleOffer.json)).status, 409);
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      assert.deepEqual(await ledger(staleDraftId), { bookings: 0, intents: 0, succeeded: 0 });
    });

    await t.test('an unpaid legacy snapshot without supplier references needs a fresh quote', async () => {
      const legacy = await preview();
      const legacyDraftId = await saveDraft({ ...REQUEST, liveQuoteId: legacy.liveQuoteId });
      const offer = await prepare(legacyDraftId);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      await makeLegacy(legacy.liveQuoteId);
      const rejected = await pay(offer.json);
      assert.equal(rejected.status, 409, JSON.stringify(rejected.json));
      assert.match(JSON.stringify(rejected.json), /cannot be checked against current supplier prices/i);
      assert.deepEqual(await ledger(legacyDraftId), { bookings: 0, intents: 0, succeeded: 0 });
      assert.equal((await prepare(legacyDraftId)).status, 409);

      const fresh = await preview();
      const draftId = await saveDraft({ ...REQUEST, liveQuoteId: fresh.liveQuoteId,
        reviewedTotalMinor: legacy.packageTotal.totalMinor });
      const freshOffer = await prepare(draftId);
      assert.equal(freshOffer.status, 200, JSON.stringify(freshOffer.json));
      assert.equal(freshOffer.json.payment.totalMinor, fresh.packageTotal.totalMinor);
      const paid = await pay(freshOffer.json);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.amountPaidMinor, freshOffer.json.payment.dueNowMinor);
      const retry = await pay(freshOffer.json);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.paymentAttempt.reused, true);
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      assert.deepEqual(await ledger(legacyDraftId), { bookings: 0, intents: 0, succeeded: 0 });
    });

    await t.test('a retry of a successful payment on a legacy snapshot returns the original result', async () => {
      assert.ok(paidLegacy);
      await makeLegacy(paidLegacy.liveQuoteId);
      const retry = await pay(paidLegacy.offer, paidLegacy.key);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.bookingId, paidLegacy.result.bookingId);
      assert.equal(retry.json.paymentStatus, paidLegacy.result.paymentStatus);
      assert.equal(retry.json.amountPaidMinor, paidLegacy.result.amountPaidMinor);
      assert.equal(retry.json.paymentAttempt.reused, true);
      assert.equal(retry.json.paymentAttempt.amountMinor, paidLegacy.result.paymentAttempt.amountMinor);
      const [row] = await db!`
        select count(*)::int as n from bookings.payment_intents where booking_id = ${paidLegacy.result.bookingId}::uuid
      `;
      assert.equal(row?.n, 1);
    });
  } finally {
    await app?.close().catch(() => undefined);
    await nestClient?.end?.({ timeout: 1 }).catch(() => undefined);
    await db?.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch(() => undefined);
    await adminSql.end({ timeout: 1 });
  }
});
