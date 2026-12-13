/**
 * Live itinerary → preview token → mock checkout → deposit → Admin Bookings
 * on disposable Postgres with fixture SerpApi responses.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { advanceLifecycle, seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const STAFF_ID = '77777777-7777-7777-7777-777777777777';
/** Labeled fixture only — live runs must use the price actually received. */
const AIR_ARABIA_FIXTURE_USD_MINOR = 132_600;

const BASE_REQUEST = {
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
  budgetKind: 'target',
  budgetAmountMinor: 20_000_000,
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

test('live walkthrough: generate preview → mock checkout → deposit → Admin Bookings', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_live_walk_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let fetchMock: { mock?: { restore?: () => void } } | undefined;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrations(disposableUrl);
    fixtureSql = postgres(disposableUrl, { max: 1 });
    await fixtureSql`select set_config('catalog.content_write_helper', '1', false)`;
    const fixtures = await seedPlannerPhuketFixtures(fixtureSql);
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'live-walk@example.test', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'live-walk-staff@example.test', 'active')
    `;
    await fixtureSql`
      insert into identity.user_roles (user_id, role)
      values (${STAFF_ID}::uuid, 'operator'::identity.app_role)
    `;
    await fixtureSql`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict do nothing
    `;
    await fixtureSql`
      insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
      values
        ('USD', 'EGP', 50, '2026-01-01', 'staff_approved_fixture'),
        ('THB', 'EGP', 1.5, '2026-01-01', 'staff_approved_fixture')
    `;
    await fixtureSql`
      insert into planner.flight_search_routes values (${fixtures.destId}, 'CAI', 'HKT')
      on conflict do nothing
    `;

    const [obsOut] = await fixtureSql`
      insert into planner.airport_transfer_observations
        (place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note, drive_minutes)
      values (${fixtures.patongHotelId}, 'HKT', 'airport_to_hotel', '2027-03-16 14:00+07'::timestamptz,
        2, '5-seat SUV', 'per_vehicle_one_way', 90000, 'THB', 'Klook', 'provenance', 75)
      returning id::text as id
    `;
    const [obsRet] = await fixtureSql`
      insert into planner.airport_transfer_observations
        (place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note, drive_minutes)
      values (${fixtures.patongHotelId}, 'HKT', 'hotel_to_airport', '2027-03-20 10:00+07'::timestamptz,
        2, '5-seat SUV', 'per_vehicle_one_way', 75000, 'THB', 'Klook', 'provenance', 75)
      returning id::text as id
    `;
    await fixtureSql`
      insert into planner.airport_area_transfer_rates
        (area_id, airport, direction, quoted_adults, vehicle, price_basis, total_minor, currency, source_observation_id)
      values
        (${fixtures.areaPatongId}, 'HKT', 'airport_to_hotel', 2, '5-seat SUV', 'per_vehicle_one_way', 90000, 'THB', ${obsOut!.id}::uuid),
        (${fixtures.areaPatongId}, 'HKT', 'hotel_to_airport', 2, '5-seat SUV', 'per_vehicle_one_way', 75000, 'THB', ${obsRet!.id}::uuid)
    `;

    // Second Patong hotel shares the same area rates.
    const secondPatong = randomUUID();
    const secondUnit = randomUUID();
    const secondOffer = randomUUID();
    await fixtureSql`
      insert into catalog.places (
        id, destination_id, city_id, area_id, category, slug, name_en, name_ar, lifecycle_status
      ) values (
        ${secondPatong}::uuid, ${fixtures.destId}::uuid, ${fixtures.cityId}::uuid, ${fixtures.areaPatongId}::uuid,
        'accommodation', ${'patong-second-' + secondPatong.slice(0, 6)}, 'Second Patong Hotel', 'باتونغ 2', 'draft'
      )
    `;
    await advanceLifecycle(fixtureSql, 'catalog.places', secondPatong);
    await fixtureSql`
      insert into catalog.place_accommodation_details (place_id, accommodation_type, check_in_time, check_out_time)
      values (${secondPatong}::uuid, 'hotel', '14:00', '12:00')
    `;
    await fixtureSql`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children)
      values (${secondUnit}::uuid, ${secondPatong}::uuid, 'superior', 'Superior', 'سوبيريور', 'room', 2, 2, 0)
    `;
    await fixtureSql`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
      values (${secondOffer}::uuid, 'accommodation_unit', ${secondUnit}::uuid, 'patong-2', 'Superior', 'available')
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
    process.env.PLANNER_PERSONALIZATION_ENABLED = 'false';
    process.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED = 'false';
    process.env.PLANNER_LIVE_ITINERARY_ENABLED = 'true';
    process.env.HOTEL_LIVE_QUOTES_ENABLED = 'true';
    process.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY = 'fixture-key';
    process.env.PLANNER_PREFERRED_AIRLINES_ENABLED = 'false';
    process.env.PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH = '30';
    process.env.PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH = '6';
    process.env.PHUKET_BOOKING_CHECKOUT_ENABLED = 'true';
    process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_TRANSFER_TEST_FIXTURE);
    process.env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON = JSON.stringify({
      [fixtures.patongHotelId]: { name: 'Patong Budget Hotel', token: 'fixture_patong' },
      [secondPatong]: { name: 'Second Patong Hotel', token: 'fixture_patong_2' },
    });

    const fetchHttp = globalThis.fetch;
    fetchMock = t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.hostname !== 'serpapi.com') {
        return fetchHttp(input, init);
      }
      const params = Object.fromEntries(url.searchParams);
      delete params.api_key;
      if (params.engine === 'google_hotels') {
        return Response.json({
          name: 'Patong Budget Hotel',
          property_token: params.q?.includes('second') ? 'fixture_patong_2' : 'fixture_patong',
          search_parameters: params,
          total_rate: { extracted_after_taxes_fees: 186 },
        });
      }
      const flight = (from: string, to: string, departure: string, arrival: string, number: string) => ({
        departure_airport: { id: from, time: departure },
        arrival_airport: { id: to, time: arrival },
        flight_number: number,
        travel_class: 'Economy',
      });
      const outbound = {
        flights: [
          flight('CAI', 'SHJ', '2027-03-16 01:00', '2027-03-16 06:00', 'G9123'),
          flight('SHJ', 'HKT', '2027-03-16 12:00', '2027-03-16 17:20', 'G9456'),
        ],
        total_duration: 700,
        price: 1100,
        departure_token: 'out_live',
      };
      const inbound = {
        flights: [
          flight('HKT', 'SHJ', '2027-03-20 11:05', '2027-03-20 14:00', 'G9789'),
          flight('SHJ', 'CAI', '2027-03-20 18:00', '2027-03-20 22:00', 'G9012'),
        ],
        total_duration: 800,
        price: 226,
        booking_token: 'book_live',
      };
      if (params.booking_token === 'book_live') {
        return Response.json({
          search_metadata: { status: 'Success' },
          search_parameters: params,
          selected_flights: [outbound, inbound],
          booking_options: [{
            together: {
              book_with: 'Air Arabia',
              price: AIR_ARABIA_FIXTURE_USD_MINOR / 100,
              baggage_prices: ['1st checked bag up to 23 kg free'],
              extensions: ['1st checked bag up to 23 kg free'],
            },
          }],
        });
      }
      if (params.departure_token === 'out_live') {
        return Response.json({
          search_metadata: { status: 'Success' },
          search_parameters: params,
          best_flights: [inbound],
        });
      }
      // Same-day shortlist only — avoid inventing a previous-evening option.
      if (params.outbound_date !== BASE_REQUEST.checkIn) {
        return Response.json({
          search_metadata: { status: 'Success' },
          search_parameters: params,
          best_flights: [],
        });
      }
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [outbound],
      });
    });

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
    app = nestApp as unknown as typeof app;
    const drizzleClient = nestApp.get(DRIZZLE) as {
      $client?: { end?: (o?: object) => Promise<void> };
    };
    nestDrizzleClient = drizzleClient?.$client as typeof nestDrizzleClient;
    const env = nestApp.get(APP_ENV) as {
      HOTEL_LIVE_QUOTE_MAPPINGS_JSON?: string;
      PLANNER_LIVE_ITINERARY_ENABLED?: string;
      HOTEL_LIVE_QUOTES_ENABLED?: string;
      HOTEL_LIVE_QUOTE_SERPAPI_KEY?: string;
    };
    env.PLANNER_LIVE_ITINERARY_ENABLED = 'true';
    env.HOTEL_LIVE_QUOTES_ENABLED = 'true';
    env.HOTEL_LIVE_QUOTE_SERPAPI_KEY = 'fixture-key';
    env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON = process.env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON;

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

    const unpaidAdmin = await httpJson(baseUrl, 'GET', '/v1/admin/trips/demo-bookings', staffToken);
    assert.equal(unpaidAdmin.status, 200);
    assert.equal((unpaidAdmin.json.items as unknown[]).length, 0);

    const preview = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
      ...BASE_REQUEST,
      clientRequestKey: 'live-walk-generate',
      restrictions: { excludedPlaceIds: [fixtures.hotelId, fixtures.smallHotelId, secondPatong] },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.json));
    assert.equal(preview.json.outcome, 'validated_complete', JSON.stringify(preview.json));
    assert.ok(typeof preview.json.previewToken === 'string');
    assert.ok((preview.json.previewToken as string).length >= 32);
    assert.equal(preview.json.transferFitAssumed, false);
    const acceptedTotal = (preview.json.estimate as { totals: { groupTotalMinor: number } })
      .totals.groupTotalMinor;
    assert.ok(acceptedTotal > 0);
    const travelerLines = (preview.json.estimate as { lineItems: Array<{ key: string; kind?: string }> }).lineItems;
    assert.ok(travelerLines.length > 0);
    assert.ok(travelerLines.every((line) => line.kind === 'experience'));
    assert.equal((preview.json.flightObservation as { quote: { totalMinor?: number } }).quote.totalMinor, undefined);

    const prepare = (key: string) => httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      clientRequestKey: key,
      previewToken: preview.json.previewToken,
      title: 'Live walkthrough',
    });
    const initialOffer = await prepare('live-walk-expired-prepare');
    assert.equal(initialOffer.status, 200, JSON.stringify(initialOffer.json));
    const evidenceExpiry = (preview.json.estimate as { quoteExpiresAt: string }).quoteExpiresAt;
    assert.ok(Date.parse(String(initialOffer.json.expiresAt)) <= Date.parse(evidenceExpiry));
    const expiredHash = createHash('sha256').update(String(initialOffer.json.offerToken)).digest('hex');
    await fixtureSql`
      update bookings.checkout_offers
      set expires_at = now() - interval '1 second'
      where token_hash = ${expiredHash}
    `;
    const expiredPayment = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken: initialOffer.json.offerToken,
      offerFingerprint: initialOffer.json.offerFingerprint,
      clientRequestKey: 'live-walk-expired-payment',
    });
    assert.equal(expiredPayment.status, 409, JSON.stringify(expiredPayment.json));
    const ledger = await fixtureSql`select count(*)::int as count from bookings.payment_intents`;
    assert.equal(ledger[0]?.count, 0, 'expired offer must not create a payment intent');

    env.PLANNER_LIVE_ITINERARY_ENABLED = 'false';
    try {
      const disabled = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
        clientRequestKey: 'live-walk-disabled-prepare',
        draftId: initialOffer.json.draftId,
        expectedPlanVersion: initialOffer.json.planVersion,
      });
      assert.equal(disabled.status, 409, JSON.stringify(disabled.json));
      assert.match(String(disabled.json.detail), /live pricing is currently unavailable/i);
    } finally {
      env.PLANNER_LIVE_ITINERARY_ENABLED = 'true';
    }

    const offer = await prepare('live-walk-prepare');
    assert.equal(offer.status, 200, JSON.stringify(offer.json));
    const payment = offer.json.payment as {
      dueNowMinor: number;
      balanceMinor: number;
      totalMinor: number;
    };
    assert.equal(payment.totalMinor, acceptedTotal);
    assert.ok(payment.dueNowMinor > 0);
    assert.equal(payment.dueNowMinor + payment.balanceMinor, payment.totalMinor);

    const stillUnpaid = await httpJson(baseUrl, 'GET', '/v1/admin/trips/demo-bookings', staffToken);
    assert.equal((stillUnpaid.json.items as unknown[]).length, 0, 'unpaid offer must not admit Admin booking');

    const paid = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken: offer.json.offerToken,
      offerFingerprint: offer.json.offerFingerprint,
      clientRequestKey: 'live-walk-pay',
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
      acceptedTotal,
    );

    const staffQuote = (staffAfterPay.json.items as Array<{
      quote: { lineItems: Array<{ key: string; totalMinor: number }> };
    }>)[0]!.quote;
    const staffFlight = staffQuote.lineItems.find((line) => line.key.startsWith('live-flight-'));
    assert.ok(staffFlight && staffFlight.totalMinor > 0);
    assert.ok(staffQuote.lineItems.some((line) => line.key.startsWith('live-hotel-')));
    assert.ok(staffQuote.lineItems.some((line) => line.key.startsWith('live-transfer-')));
    const customerBooking = await httpJson(baseUrl, 'GET', '/v1/trips/demo-bookings/' + bookingId, customerToken);
    assert.equal(customerBooking.status, 200);
    const customerQuote = customerBooking.json.quote as { lineItems: Array<{ key: string }> };
    assert.ok(customerQuote.lineItems.every((line) => line.key !== staffFlight.key));

    await fixtureSql`
      update planner.provider_call_counters
      set used_count = 21, reserved_count = 21
      where provider = 'google_flights'
    `;
    await fixtureSql`
      update planner.provider_quote_evidence
      set fetched_at = now() - interval '2 minutes',
          expires_at = now() - interval '1 minute'
      where provider = 'google_flights'
    `;
    const narrowSearch = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
      ...BASE_REQUEST,
      dateMode: 'flexible_range',
      checkIn: undefined,
      checkOut: undefined,
      flexibleFrom: '2027-03-16',
      flexibleTo: '2027-03-28',
      clientRequestKey: 'live-walk-low-quota',
      restrictions: { excludedPlaceIds: [fixtures.hotelId, fixtures.smallHotelId, secondPatong] },
    });
    assert.equal(narrowSearch.status, 200, JSON.stringify(narrowSearch.json));
    assert.equal(narrowSearch.json.outcome, 'validated_complete');
    assert.deepEqual(narrowSearch.json.datesEvaluated, ['2027-03-16']);
    assert.ok((narrowSearch.json.limitations as Array<{ message: string }>)
      .some(({ message }) => message.includes('1 of 3 sampled dates')));
    assert.equal(narrowSearch.json.selectionReason ?? null, null);
    const [flightUsage] = await fixtureSql`
      select used_count, reserved_count from planner.provider_call_counters
      where provider = 'google_flights'
    `;
    assert.ok(Number(flightUsage?.used_count) > 21 && Number(flightUsage?.used_count) <= 27);
    assert.equal(flightUsage?.reserved_count, flightUsage?.used_count);
  } finally {
    fetchMock?.mock?.restore?.();
    if (app) await app.close();
    if (nestDrizzleClient?.end) await nestDrizzleClient.end({ timeout: 1 });
    if (fixtureSql) await fixtureSql.end({ timeout: 1 });
    try {
      await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch {
      /* ignore */
    }
    await adminSql.end({ timeout: 1 });
  }
});
