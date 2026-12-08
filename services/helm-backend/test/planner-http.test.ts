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
import { advanceLifecycle, seedPlannerPhuketFixtures } from './support/planner-phuket-fixtures.ts';
import type { AppEnv } from '../src/infrastructure/config/env';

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
    const pilotFixtures = await seedPlannerPhuketFixtures(fixtureSql);
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'planner-http@example.test', 'active')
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

    await t.test('live quote pilot pairs an overnight flight with the two-adult stay', async (t) => {
      const endpoint = '/v1/planner/live-quote-pilot';
      const year = new Date().getUTCFullYear() + 1;
      const checkIn = `${year}-03-16`;
      const checkOut = `${year}-03-20`;
      const body = { origin: 'CAI', placeId: pilotFixtures.hotelId, checkIn, checkOut, adults: 2 };
      assert.equal((await httpJson(baseUrl, 'POST', endpoint, undefined, body)).status, 401);
      assert.equal((await httpJson(baseUrl, 'POST', endpoint, customerToken, body)).status, 404);
      await fixtureSql!`insert into planner.flight_search_routes values (${pilotFixtures.destId}, 'CAI', 'HKT')`;
      await fixtureSql!`
        insert into planner.airport_transfer_observations
          (place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note)
        values (${pilotFixtures.hotelId}, 'HKT', 'airport_to_hotel', ${checkIn + ' 14:00+07'}::timestamptz,
          2, 'Fixture SUV', 'per_vehicle_one_way', 90000, 'THB', 'Fixture', 'Synthetic transfer reference')
      `;
      const env = nestApp.get<AppEnv>(APP_ENV);
      const previous = { ...env };
      Object.assign(env, {
        PLANNER_DETERMINISTIC_ENABLED: true,
        PLANNER_LIVE_QUOTE_PILOT_ENABLED: 'true',
        HOTEL_LIVE_QUOTES_ENABLED: 'true',
        HOTEL_LIVE_QUOTE_SERPAPI_KEY: 'fixture-key',
        PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
        PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 100,
        HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
          [pilotFixtures.hotelId]: { name: 'Kata Hotel', token: 'fixture_property' },
        }),
      });
      const fetchHttp = globalThis.fetch;
      let providerCalls = 0;
      let checkedBagAvailable = true;
      const aprilStays = new Map<string, string>();
      t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.hostname !== 'serpapi.com') return fetchHttp(input, init);
        providerCalls++;
        const params = Object.fromEntries(url.searchParams);
        assert.equal(params.adults, '2');
        // Echo only fields used by the provider's public result.
        delete params.api_key;
        if (params.engine === 'google_hotels') {
          if (params.check_in_date?.startsWith(`${year}-04-`)) {
            const date = params.check_in_date;
            aprilStays.set(params.check_out_date!, date);
            const day = Number(date.slice(-2));
            return Response.json({
              name: params.q, property_token: params.property_token, search_parameters: params,
              total_rate: day === 1 || day === 5 ? {} : { extracted_after_taxes_fees: 200 - day },
            });
          }
          assert.equal(params.check_in_date, checkIn);
          assert.equal(params.check_out_date, checkOut);
          return Response.json({
            name: params.q, property_token: params.property_token, search_parameters: params,
            total_rate: { extracted_after_taxes_fees: 200 },
          });
        }
        const flight = (from: string, to: string, departure: string, arrival: string) => ({
          departure_airport: { id: from, time: departure },
          arrival_airport: { id: to, time: arrival }, flight_number: 'XX123', travel_class: 'Economy',
        });
        const aprilCheckIn = aprilStays.get(params.return_date!);
        if (aprilCheckIn) {
          const out = {
            flights: [flight('CAI', 'HKT', aprilCheckIn + ' 01:00', aprilCheckIn + ' 10:00')],
            total_duration: 420, price: 700, departure_token: 'april_out',
          };
          const back = {
            flights: [flight('HKT', 'CAI', params.return_date + ' 17:00', params.return_date + ' 23:00')],
            total_duration: 420, price: 850, booking_token: 'april_back',
          };
          const envelope = { search_metadata: { status: 'Success' }, search_parameters: params };
          return Response.json(params.booking_token ? {
            ...envelope, selected_flights: [out, back], booking_options: [{
              together: { book_with: 'Fixture Airline', price: 850, baggage_prices: ['2 free checked bags'] },
            }],
          } : { ...envelope, best_flights: params.departure_token ? [back] :
            params.outbound_date === aprilCheckIn ? [out] : [] });
        }
        const outbound = {
          flights: [flight('CAI', 'HKT', `${year}-03-15 22:00`, checkIn + ' 10:00')],
          total_duration: 420, price: 700, departure_token: 'fixture_outbound',
        };
        const inbound = {
          flights: [flight('HKT', 'CAI', checkOut + ' 17:00', checkOut + ' 23:00')],
          total_duration: 1200, price: 840, booking_token: 'fixture_booking',
        };
        if (params.booking_token) {
          assert.equal(params.booking_token, 'fixture_booking');
          assert.equal(params.departure_id, 'CAI');
          assert.equal(params.arrival_id, 'HKT');
          assert.equal(params.outbound_date, `${year}-03-15`);
          assert.equal(params.return_date, checkOut);
          return Response.json({
            search_metadata: { status: 'Success' }, search_parameters: params,
            selected_flights: [outbound, inbound],
            booking_options: [
              { together: { book_with: 'Fixture Cheapest Without Bag', price: 800, baggage_prices: ['1st checked bag: 99'] } },
              ...(checkedBagAvailable ? [
                { together: { book_with: 'Fixture Lowest With Bag', price: 850, baggage_prices: ['2 free checked bags'] } },
                { together: { book_with: 'Fixture With Bag', price: 900, baggage_prices: ['1st checked bag up to 23 kg free'] } },
              ] : [{ together: { book_with: 'Fixture Carry-on Only', price: 810, baggage_prices: ['1 free carry-on'] } }]),
            ],
          });
        }
        assert.equal(params.stops, '2');
        assert.equal(params.max_duration, '1200');
        assert.equal(params.sort_by, '2');
        const options = params.departure_token ? [{
          ...inbound, price: 100, total_duration: 1201, booking_token: 'fixture_overlong',
        }, inbound] : params.outbound_date === checkIn ? [] : [
          { ...outbound, price: 99, flights: [...outbound.flights, ...outbound.flights, ...outbound.flights] },
          outbound,
        ];
        return Response.json({
          search_metadata: { status: 'Success' }, search_parameters: params, best_flights: options,
        });
      });
      try {
        const badRoute = await httpJson(baseUrl, 'POST', endpoint, customerToken, { ...body, origin: 'CDG' });
        assert.equal(badRoute.status, 404);
        assert.equal(providerCalls, 0);
        const result = await httpJson(baseUrl, 'POST', endpoint, customerToken, body);
        assert.equal(result.status, 200);
        assert.equal((result.json.hotel as { totalMinor: number }).totalMinor, 20000);
        const flight = result.json.flight as {
          quote: {
            totalMinor: number;
            checkedBagsPerAdult: number;
            baggageEvidence: string;
            inboundDurationMinutes: number;
          };
          requests: number;
        };
        assert.equal(flight.quote.totalMinor, 85000);
        assert.equal(flight.quote.checkedBagsPerAdult, 1);
        assert.equal(flight.quote.baggageEvidence, '2 free checked bags');
        assert.equal(flight.quote.inboundDurationMinutes, 1200);
        assert.equal(flight.requests, 4);
        assert.equal(providerCalls, 5);
        assert.equal(result.json.liveBudgetVerified, false);
        assert.equal((result.json.transferReferences as unknown[]).length, 1);
        assert.doesNotMatch(JSON.stringify(result.json), /fixture_key|fixture-key|fixture_booking|fixture_outbound/);
        checkedBagAvailable = false;
        // Drop shared flight evidence so the next search re-hits fixtures (same route key).
        await fixtureSql!`delete from planner.provider_quote_evidence where provider = 'google_flights'`;
        const unverified = await httpJson(baseUrl, 'POST', endpoint, customerToken, body);
        assert.equal(unverified.status, 200);
        assert.deepEqual(unverified.json.flight, { status: 'baggage_unverified', quote: null, requests: 4 });

        checkedBagAvailable = true;
        env.PLANNER_LIVE_ITINERARY_ENABLED = 'true';
        env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON = JSON.stringify({
          [pilotFixtures.patongHotelId]: { name: 'Patong Budget Hotel', token: 'fixture_property' },
          [pilotFixtures.hotelId]: { name: 'Kata Hotel', token: 'fixture_property' },
        });
        await fixtureSql!`
          insert into pricing.currencies (code, name_en, name_ar, minor_units)
          values ('USD', 'US Dollar', 'دولار أمريكي', 2) on conflict do nothing
        `;
        await fixtureSql!`
          insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
          values ('USD', 'EGP', 50, '2026-01-01', 'staff_approved_fixture')
        `;
        // Outside Patong (Kata) stays incomplete without area rates.
        const kataGenerate = {
          destination: 'phuket', departureAirportCode: 'CAI', dateMode: 'exact', checkIn, checkOut,
          adults: 2, budgetKind: 'target', budgetInclusions: ['stays', 'flights', 'transfers'],
          displayCurrency: 'EGP', interests: ['nature'],
          restrictions: { excludedPlaceIds: [pilotFixtures.patongHotelId, pilotFixtures.smallHotelId] },
        };
        const outsidePatong = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, kataGenerate);
        assert.equal(outsidePatong.status, 200);
        assert.equal(outsidePatong.json.outcome, 'validated_incomplete_estimate');
        assert.ok((outsidePatong.json.estimate as {
          completeness: { missing: Array<{ code: string }> };
        }).completeness.missing.some((gap) => gap.code === 'missing_transfer_quote'));

        // Provenance observations + Patong area rates (prices charged from area rates only).
        const [obsOut] = await fixtureSql!`
          insert into planner.airport_transfer_observations
            (place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note, drive_minutes)
          values (${pilotFixtures.patongHotelId}, 'HKT', 'airport_to_hotel', ${checkIn + ' 14:00+07'}::timestamptz,
            2, 'Fixture SUV', 'per_vehicle_one_way', 90000, 'THB', 'Fixture', 'Patong provenance', 75)
          returning id::text as id
        `;
        const [obsRet] = await fixtureSql!`
          insert into planner.airport_transfer_observations
            (place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note, drive_minutes)
          values (${pilotFixtures.patongHotelId}, 'HKT', 'hotel_to_airport', ${checkOut + ' 10:00+07'}::timestamptz,
            2, 'Fixture SUV', 'per_vehicle_one_way', 75000, 'THB', 'Fixture', 'Patong provenance', 75)
          returning id::text as id
        `;
        await fixtureSql!`
          insert into planner.airport_area_transfer_rates
            (area_id, airport, direction, quoted_adults, vehicle, price_basis, total_minor, currency, source_observation_id)
          values
            (${pilotFixtures.areaPatongId}, 'HKT', 'airport_to_hotel', 2, 'Fixture SUV', 'per_vehicle_one_way', 90000, 'THB', ${obsOut!.id}::uuid),
            (${pilotFixtures.areaPatongId}, 'HKT', 'hotel_to_airport', 2, 'Fixture SUV', 'per_vehicle_one_way', 75000, 'THB', ${obsRet!.id}::uuid)
        `;
        const generate = {
          destination: 'phuket', departureAirportCode: 'CAI', dateMode: 'exact', checkIn, checkOut,
          adults: 2, budgetKind: 'target', budgetInclusions: ['stays', 'flights', 'transfers'],
          displayCurrency: 'EGP', interests: ['nature'],
          restrictions: { excludedPlaceIds: [pilotFixtures.hotelId, pilotFixtures.smallHotelId] },
        };
        await t.test('live planner prefers a mapped hotel over a higher-ranked unmapped hotel in the same area', async () => {
          const previousMappings = env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON;
          env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON = JSON.stringify({
            [pilotFixtures.patongHotelId]: { name: 'Patong Budget Hotel', token: 'fixture_property' },
          });
          await fixtureSql!`
            update catalog.places set area_id = ${pilotFixtures.areaPatongId}, rating_value = 4.9
            where id = ${pilotFixtures.hotelId}
          `;
          try {
            const result = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
              ...generate, restrictions: { excludedPlaceIds: [pilotFixtures.smallHotelId] },
            });
            assert.equal(result.status, 200, JSON.stringify(result.json));
            assert.equal(result.json.outcome, 'validated_complete', JSON.stringify(result.json));
            assert.equal((result.json.selected as { placeId: string }).placeId, pilotFixtures.patongHotelId);
          } finally {
            env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON = previousMappings;
            await fixtureSql!`
              update catalog.places set area_id = ${pilotFixtures.areaKataId}, rating_value = 4.6
              where id = ${pilotFixtures.hotelId}
            `;
          }
        });
        const complete = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, generate);
        assert.equal(complete.status, 200, JSON.stringify(complete.json));
        assert.equal(
          complete.json.outcome,
          'validated_complete',
          JSON.stringify({
            outcome: complete.json.outcome,
            missing: (complete.json.estimate as { completeness?: { missing?: unknown } } | null)?.completeness?.missing,
            flight: complete.json.flightObservation,
            limitations: complete.json.limitations,
          }),
        );
        const completeEstimate = complete.json.estimate as {
          totals: { groupTotalMinor: number; currency: string };
          lineItems: Array<{ key: string; pricingBasis?: { areaRateId?: string } }>;
        };
        assert.equal(completeEstimate.totals.groupTotalMinor, 5_497_500);
        assert.equal(completeEstimate.totals.currency, 'EGP');
        assert.equal(complete.json.transferFitAssumed, false);
        assert.ok(typeof complete.json.previewToken === 'string');
        assert.ok((complete.json.previewToken as string).length >= 32);
        assert.equal(
          completeEstimate.lineItems.filter((line) => line.key.startsWith('live-transfer-')).length,
          2,
        );
        assert.ok(completeEstimate.lineItems
          .filter((line) => line.key.startsWith('live-transfer-'))
          .every((line) => line.pricingBasis?.areaRateId));
        const refs = complete.json.transferReferences as Array<{ pickupLocal: string | null }>;
        assert.equal(refs[0]?.pickupLocal, `${checkIn} 11:00`);
        assert.equal(refs[1]?.pickupLocal, `${checkOut} 12:45`);

        const callsBeforeHardCap = providerCalls;
        const hardCap = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
          ...generate, budgetKind: 'hard_cap', budgetCurrency: 'EGP', budgetAmountMinor: 100,
        });
        assert.equal(hardCap.status, 200);
        assert.equal(hardCap.json.outcome, 'no_match');
        assert.equal(hardCap.json.hardBudgetFit, false);
        // Fresh shared quote evidence is reused — no additional SerpApi spend for the hard-cap recheck.
        assert.equal(providerCalls - callsBeforeHardCap, 0);

        await t.test('live April date searches skip missing rates and select a complete later stay', async () => {
          const { checkIn: _from, checkOut: _to, ...pref } = generate;
          for (const [request, samples, firstComplete, cheapest] of [
            // day 1/5 missing hotel totals; later days complete; cheapest is last sample.
            [{ dateMode: 'flexible_month', preferredYear: year, preferredMonth: 4 }, [1, 13, 26], 13, 26],
            [{ dateMode: 'flexible_range', flexibleFrom: `${year}-04-05`, flexibleTo: `${year}-04-22` },
              [5, 11, 18], 11, 18],
          ] as const) {
            const dateInApril = (day: number) => `${year}-04-${String(day).padStart(2, '0')}`;
            const result = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
              ...pref, ...request, nights: 4,
            });
            assert.equal(result.status, 200, JSON.stringify(result.json));
            assert.equal(result.json.outcome, 'validated_complete', JSON.stringify(result.json));
            const selected = result.json.selectedCheckIn as string;
            // Progressive path keeps the first complete; a fast full finish may already
            // rank the cheapest. Either way the missing early dates were skipped.
            assert.ok(
              [dateInApril(firstComplete), dateInApril(cheapest)].includes(selected),
              JSON.stringify(result.json),
            );
            assert.equal(result.json.selectedCheckOut, `${selected.slice(0, 8)}${String(Number(selected.slice(-2)) + 4).padStart(2, '0')}`);
            assert.equal(typeof result.json.previewToken, 'string');

            const sessionId = (result.json.liveSearch as { sessionId?: string } | undefined)?.sessionId;
            assert.ok(sessionId, 'live search session required for flexible comparison');
            let poll = await httpJson(baseUrl, 'GET', `/v1/planner/live-search/${sessionId}`, customerToken);
            for (let i = 0; i < 40 && poll.json.liveSearch &&
              (poll.json.liveSearch as { status?: string }).status === 'comparing'; i += 1) {
              await new Promise((r) => setTimeout(r, 50));
              poll = await httpJson(baseUrl, 'GET', `/v1/planner/live-search/${sessionId}`, customerToken);
            }
            assert.equal(poll.status, 200, JSON.stringify(poll.json));
            const liveSearch = poll.json.liveSearch as {
              status: string;
              datesChecked: string[];
            };
            assert.ok(['complete', 'deadline_reached'].includes(liveSearch.status), JSON.stringify(poll.json));
            // Concurrent workers record datesChecked in completion order, not calendar order.
            assert.deepEqual(
              [...liveSearch.datesChecked].sort(),
              [...samples.map(dateInApril)].sort(),
            );
            const alternates = (poll.json.alternateOptions as Array<{ selectedCheckIn: string }>) ?? [];
            if (selected === dateInApril(firstComplete) && firstComplete !== cheapest) {
              assert.ok(
                alternates.some((alt) => alt.selectedCheckIn === dateInApril(cheapest)),
                JSON.stringify(poll.json),
              );
              assert.notEqual(poll.json.selectionReason, 'Cheapest trip checked.');
            } else if (selected === dateInApril(cheapest)) {
              assert.equal(poll.json.selectionReason ?? result.json.selectionReason, 'Cheapest trip checked.');
            }
          }
        });

        await t.test('two fixed hotel pickups occupy separate full days and price their service dates', async () => {
          const secondExperience = randomUUID();
          const secondOffer = randomUUID();
          await fixtureSql!`
            insert into catalog.experiences (id, venue_place_id, slug, name_en, name_ar)
            values (${secondExperience}, ${pilotFixtures.activityPlaceId}, 'fixture-fixed-tour', 'Second fixture tour', 'جولة')
          `;
          await advanceLifecycle(fixtureSql!, 'catalog.experiences', secondExperience);
          await fixtureSql!`
            insert into pricing.offers (id, subject_kind, experience_id, code, name_en)
            values (${secondOffer}, 'experience', ${secondExperience}, 'fixture-fixed-tour', 'Second fixture tour')
          `;
          await fixtureSql!`
            insert into planner.activity_hotel_pickups values
              (${pilotFixtures.expOfferId}, ${pilotFixtures.patongHotelId}, '07:00', '15:00', ${checkIn}, ${checkOut}),
              (${secondOffer}, ${pilotFixtures.patongHotelId}, '09:00', '18:00', ${checkIn}, ${checkOut})
          `;
          await fixtureSql!`
            update pricing.offers set is_active = false where id = ${pilotFixtures.unknownAvailOfferId}
          `;
          await fixtureSql!`
            insert into pricing.offer_rate_versions
              (offer_id, version_no, party_basis, price_unit, amount_kind, amount, currency, effective_from, effective_until)
            values (${secondOffer}, 1, 'adult', 'per_person', 'sampled_estimate', 2150, 'THB',
              ${year + '-03-17'}, ${checkOut})
          `;
          const planned = await httpJson(baseUrl, 'POST', '/v1/planner/generate', customerToken, {
            ...generate, budgetInclusions: ['stays', 'flights', 'transfers', 'activities'], pace: 'balanced',
          });
          assert.equal(planned.status, 200, JSON.stringify(planned.json));
          assert.equal(planned.json.outcome, 'validated_complete', JSON.stringify(planned.json));
          assert.equal(planned.json.supplierConfirmationRequired, true);
          assert.ok(typeof planned.json.previewToken === 'string');
          const schedule = planned.json.schedule as Array<{ role: string; dayNumber: number; placeId: string; startLocal: string; endLocal: string; offerId: string }>;
          const tours = schedule.filter((item) => item.role === 'experience');
          assert.deepEqual(tours.map((item) => item.dayNumber), [2, 3]);
          assert.deepEqual(tours.map((item) => item.placeId), [pilotFixtures.patongHotelId, pilotFixtures.patongHotelId]);
          assert.deepEqual(tours.map((item) => item.startLocal).sort(), ['07:00', '09:00']);
          const selected = planned.json.selected as {
            experiences: Array<{ offerId: string; serviceDate: string }>;
          };
          for (const tour of tours) {
            assert.equal(selected.experiences.find((item) => item.offerId === tour.offerId)?.serviceDate,
              `${year}-03-${15 + tour.dayNumber}`);
          }
          const estimate = planned.json.estimate as { lineItems: Array<{ kind: string; totalMinor: number }> };
          assert.ok(estimate.lineItems.some((line) => line.kind === 'experience' && line.totalMinor === 645_000));
          await fixtureSql!`
            delete from planner.activity_hotel_pickups where offer_id in (${pilotFixtures.expOfferId}, ${secondOffer})
          `;
          await fixtureSql!`update pricing.offers set is_active = false where id = ${secondOffer}`;
          await fixtureSql!`update pricing.offers set is_active = true where id = ${pilotFixtures.unknownAvailOfferId}`;
        });
      } finally {
        Object.assign(env, previous);
      }
    });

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
