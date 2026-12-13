/**
 * Owner-scoped live-search alternate select → mock deposit → Admin Bookings,
 * plus cross-user rejection, on disposable Postgres with fixture SerpApi.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { PlannerGenerateResponse } from '../src/modules/planner/domain/types.ts';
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
const OTHER_CUSTOMER_ID = '66666666-6666-6666-6666-666666666666';
const STAFF_ID = '77777777-7777-7777-7777-777777777777';
const AIR_ARABIA_FIXTURE_USD_MINOR = 132_600;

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

function baseRequest(checkIn: string, checkOut: string) {
  return {
    destination: 'phuket',
    dateMode: 'exact',
    checkIn,
    checkOut,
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
}

test('live select walkthrough: alternate → save → deposit → Operations → balance', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_live_sel_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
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
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'live-sel@example.test', 'active'),
        (${OTHER_CUSTOMER_ID}::uuid, ${OTHER_CUSTOMER_ID}, 'live-sel-other@example.test', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'live-sel-staff@example.test', 'active')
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
    // Second-week observations reuse the same area rates (lookup is area-scoped).
    await fixtureSql`
      insert into planner.airport_transfer_observations
        (place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note, drive_minutes)
      values
        (${fixtures.patongHotelId}, 'HKT', 'airport_to_hotel', '2027-03-20 14:00+07'::timestamptz,
          2, '5-seat SUV', 'per_vehicle_one_way', 90000, 'THB', 'Klook', 'provenance', 75),
        (${fixtures.patongHotelId}, 'HKT', 'hotel_to_airport', '2027-03-24 10:00+07'::timestamptz,
          2, '5-seat SUV', 'per_vehicle_one_way', 75000, 'THB', 'Klook', 'provenance', 75)
    `;

    const secondPatong = randomUUID();
    const secondUnit = randomUUID();
    const secondOffer = randomUUID();
    await fixtureSql`
      insert into catalog.places (
        id, destination_id, city_id, area_id, category, slug, name_en, name_ar, lifecycle_status
      ) values (
        ${secondPatong}::uuid, ${fixtures.destId}::uuid, ${fixtures.cityId}::uuid, ${fixtures.areaPatongId}::uuid,
        'accommodation', ${'patong-sel-' + secondPatong.slice(0, 6)}, 'Second Patong Hotel', 'باتونغ 2', 'draft'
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
      values (${secondOffer}::uuid, 'accommodation_unit', ${secondUnit}::uuid, 'patong-sel-2', 'Superior', 'available')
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
        const cheaper = params.check_in_date === '2027-03-20';
        return Response.json({
          name: 'Patong Budget Hotel',
          property_token: 'fixture_patong',
          search_parameters: params,
          // Alternate week priced lower so select changes the total.
          total_rate: { extracted_after_taxes_fees: cheaper ? 140 : 186 },
        });
      }
      const checkIn = params.outbound_date ?? '2027-03-16';
      const checkOut = params.return_date ?? '2027-03-20';
      const flight = (from: string, to: string, departure: string, arrival: string, number: string) => ({
        departure_airport: { id: from, time: departure },
        arrival_airport: { id: to, time: arrival },
        flight_number: number,
        travel_class: 'Economy',
      });
      const outbound = {
        flights: [
          flight('CAI', 'SHJ', `${checkIn} 01:00`, `${checkIn} 06:00`, 'G9123'),
          flight('SHJ', 'HKT', `${checkIn} 12:00`, `${checkIn} 17:20`, 'G9456'),
        ],
        total_duration: 700,
        price: 1100,
        departure_token: `out_${checkIn}`,
      };
      const inbound = {
        flights: [
          flight('HKT', 'SHJ', `${checkOut} 11:05`, `${checkOut} 14:00`, 'G9789'),
          flight('SHJ', 'CAI', `${checkOut} 18:00`, `${checkOut} 22:00`, 'G9012'),
        ],
        total_duration: 800,
        price: 226,
        booking_token: `book_${checkIn}`,
      };
      if (params.booking_token?.startsWith('book_')) {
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
      if (params.departure_token?.startsWith('out_')) {
        return Response.json({
          search_metadata: { status: 'Success' },
          search_parameters: params,
          best_flights: [inbound],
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
    const { PlannerLiveQuoteEvidenceRepository } = await import(
      '../src/modules/planner/infrastructure/planner-live-quote-evidence.repository.ts'
    );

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
    const otherToken = await auth.issueAccessToken({
      userId: OTHER_CUSTOMER_ID,
      roles: ['customer'],
    });
    const staffToken = await auth.issueAccessToken({
      userId: STAFF_ID,
      roles: ['operator'],
    });

    const excluded = {
      restrictions: { excludedPlaceIds: [fixtures.hotelId, fixtures.smallHotelId, secondPatong] },
    };

    const primaryGen = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
      ...baseRequest('2027-03-16', '2027-03-20'),
      clientRequestKey: 'live-sel-primary',
      ...excluded,
    });
    assert.equal(primaryGen.status, 200, JSON.stringify(primaryGen.json));
    assert.equal(primaryGen.json.outcome, 'validated_complete');
    const primaryTotal = (primaryGen.json.estimate as { totals: { groupTotalMinor: number } })
      .totals.groupTotalMinor;

    const alternateGen = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
      ...baseRequest('2027-03-20', '2027-03-24'),
      clientRequestKey: 'live-sel-alternate',
      ...excluded,
    });
    assert.equal(alternateGen.status, 200, JSON.stringify(alternateGen.json));
    assert.equal(alternateGen.json.outcome, 'validated_complete');
    const alternateTotal = (alternateGen.json.estimate as { totals: { groupTotalMinor: number } })
      .totals.groupTotalMinor;
    assert.notEqual(alternateTotal, primaryTotal, 'fixture must yield different totals');

    const evidence = nestApp.get(PlannerLiveQuoteEvidenceRepository);
    const { PlannerPreviewRepository } = await import('../src/modules/planner/infrastructure/planner-preview.repository.ts');
    const previews = nestApp.get(PlannerPreviewRepository);
    async function readStoredPlan(response: Record<string, unknown>): Promise<PlannerGenerateResponse> {
      const previewToken = String(response.previewToken);
      const tokenHash = createHash('sha256').update(previewToken).digest('hex');
      const session = await previews.getValidForOwner(CUSTOMER_ID, tokenHash);
      assert.ok(session?.payload.plan, 'Expected a private provider-backed preview');
      return { ...(session.payload.plan as PlannerGenerateResponse), previewToken };
    }
    const [primaryPlan, alternatePlan] = await Promise.all([
      readStoredPlan(primaryGen.json), readStoredPlan(alternateGen.json),
    ]);
    const sessionId = await evidence.createLiveSearchSession({
      userId: CUSTOMER_ID,
      datesPending: [],
      expiresAt: new Date(Date.now() + 30 * 60_000),
      requestPayload: {
        ...baseRequest('2027-03-16', '2027-03-20'),
        dateMode: 'flexible_range',
        flexibleFrom: '2027-03-16',
        flexibleTo: '2027-03-28',
      },
      inputFingerprint: 'live-sel-walkthrough',
    });
    const selectionKey = '2027-03-20';
    await evidence.updateLiveSearchSession({
      sessionId,
      status: 'complete',
      datesChecked: ['2027-03-16', '2027-03-20'],
      primaryPlan,
      alternateOptions: [
        {
          selectedCheckIn: '2027-03-20',
          selectedCheckOut: '2027-03-24',
          totalMinor: alternateTotal,
          currency: 'EGP',
          selectionKey,
        },
      ],
      alternatePlans: {
        [selectionKey]: alternatePlan,
      },
      comparisonVisible: true,
    });

    const crossUser = await httpJson(
      baseUrl,
      'POST',
      `/v1/planner/live-search/${sessionId}/select`,
      otherToken,
      { selectionKey },
    );
    assert.equal(crossUser.status, 404, JSON.stringify(crossUser.json));

    const selected = await httpJson(
      baseUrl,
      'POST',
      `/v1/planner/live-search/${sessionId}/select`,
      customerToken,
      { selectionKey, clientRequestKey: 'live-sel-choose' },
    );
    assert.equal(selected.status, 200, JSON.stringify(selected.json));
    const selectedPlan = selected.json.plan as {
      selectedCheckIn: string;
      selectedCheckOut: string;
      previewToken: string;
      estimate: {
        totals: { groupTotalMinor: number };
        lineItems: Array<{ key: string; kind: string; label: string; totalMinor: number; currency: string }>;
      };
    };
    assert.equal(selectedPlan.selectedCheckIn, '2027-03-20');
    assert.equal(selectedPlan.selectedCheckOut, '2027-03-24');
    assert.equal(selectedPlan.estimate.totals.groupTotalMinor, alternateTotal);
    assert.ok(selectedPlan.previewToken.length >= 32);
    assert.notEqual(selectedPlan.previewToken, primaryGen.json.previewToken);
    const staleWrite = await evidence.updateLiveSearchSession({
      sessionId,
      expectedPrimaryToken: String(primaryGen.json.previewToken),
      primaryPlan,
    });
    assert.equal(staleWrite, false);
    const current = await evidence.getLiveSearchSession({ sessionId, userId: CUSTOMER_ID });
    assert.equal(current?.primaryPlan?.previewToken, selectedPlan.previewToken);

    const saved = await httpJson(
      baseUrl,
      'POST',
      `/v1/planner/previews/${selectedPlan.previewToken}/save`,
      customerToken,
      { clientRequestKey: 'live-sel-save', title: 'Live select walkthrough' },
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const draftId = String((saved.json.draft as { id: string }).id);
    const reopened = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, customerToken);
    assert.equal(reopened.status, 200, JSON.stringify(reopened.json));
    const summary = reopened.json.estimateSummary as {
      groupTotalMinor: number;
      lineItems: typeof selectedPlan.estimate.lineItems;
    };
    assert.equal(summary.groupTotalMinor, alternateTotal);
    assert.ok(summary.lineItems.every(({ kind }) => kind === 'experience'));
    assert.ok((alternatePlan.estimate as { lineItems: Array<{ kind: string }> }).lineItems
      .some(({ kind }) => kind === 'transport'));
    assert.deepEqual(
      summary.lineItems,
      selectedPlan.estimate.lineItems.map(({ key, kind, label, totalMinor, currency }) => ({
        key, kind, label, totalMinor, currency,
      })),
    );
    assert.equal((reopened.json.content as { selectedCheckIn: string }).selectedCheckIn, '2027-03-20');

    const offer = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      clientRequestKey: 'live-sel-prepare',
      draftId,
      expectedPlanVersion: reopened.json.planVersion,
    });
    assert.equal(offer.status, 200, JSON.stringify(offer.json));
    const payment = offer.json.payment as {
      dueNowMinor: number;
      balanceMinor: number;
      totalMinor: number;
    };
    assert.equal(payment.totalMinor, alternateTotal);
    assert.equal(payment.dueNowMinor + payment.balanceMinor, alternateTotal);

    const unpaid = await httpJson(baseUrl, 'GET', '/v1/admin/trips/demo-bookings', staffToken);
    assert.equal(unpaid.status, 200);
    assert.deepEqual(unpaid.json.items, []);

    const paid = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken: offer.json.offerToken,
      offerFingerprint: offer.json.offerFingerprint,
      clientRequestKey: 'live-sel-pay',
    });
    assert.equal(paid.status, 200, JSON.stringify(paid.json));
    assert.equal(paid.json.paymentStatus, 'deposit_paid');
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
      alternateTotal,
    );
    const services = (staffAfterPay.json.items as Array<{
      services: Array<{ id: string; kind: string }>;
    }>)[0]!.services;
    assert.ok(services.length >= 4);
    const confirmations: Record<string, Record<string, string>> = {
      flights: {
        airline: 'Fixture Air', flightNumber: 'FX100', bookingReference: 'LIVE-FLIGHT',
        departureAt: '2027-03-20T05:00:00+02:00', arrivalAt: '2027-03-20T16:00:00+07:00',
      },
      stay: {
        property: 'Fixture Hotel', room: 'Double', reservationReference: 'LIVE-STAY',
        checkInAt: '2027-03-20T17:00:00+07:00', checkOutAt: '2027-03-24T11:00:00+07:00',
      },
      activity: {
        activityName: 'Fixture tour', time: '2027-03-21T09:00:00+07:00',
        meetingPoint: 'Hotel lobby', provider: 'Fixture provider',
      },
    };
    for (const service of services) {
      const details = confirmations[service.kind] ?? {
        pickup: 'Airport', dropoff: 'Hotel', pickupAt: '2027-03-20T17:00:00+07:00',
        providerContact: '+66-000-0000', confirmationReference: 'LIVE-TRANSFER',
      };
      const confirmed = await httpJson(
        baseUrl, 'PATCH', `/v1/admin/trips/demo-bookings/${bookingId}/services/${service.id}`,
        staffToken, { status: 'confirmed', details },
      );
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
    }
    const ready = await httpJson(
      baseUrl, 'GET', `/v1/planner/checkout/bookings/${bookingId}`, customerToken,
    );
    assert.equal(ready.status, 200);
    assert.equal(ready.json.fulfillmentStatus, 'confirmed');
    assert.equal(ready.json.remainingMinor, payment.balanceMinor);
    const balance = await httpJson(
      baseUrl, 'POST', `/v1/planner/checkout/bookings/${bookingId}/pay-balance`,
      customerToken, { clientRequestKey: 'live-sel-balance' },
    );
    assert.equal(balance.status, 200, JSON.stringify(balance.json));
    assert.equal(balance.json.paymentStatus, 'paid_in_full');
    assert.equal(balance.json.amountPaidMinor, alternateTotal);
    assert.equal(balance.json.remainingMinor, 0);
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
