/**
 * Live Bangkok–Phuket checkout must check the supplier fares, hotel offers, transfer rates, and
 * activity rates behind a total before charging it (stubbed search, mock payments, disposable DB).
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
const CUSTOMER_ID = '77777777-7777-7777-7777-777777777777';
const CHECK_IN = '2027-05-10';
const MOVE = '2027-05-12';
const CHECK_OUT = '2027-05-15';
const SEGMENTS = [{ destination: 'bangkok', nights: 2 }, { destination: 'phuket', nights: 3 }];
const LEGS = [
  { from: 'CAI', to: 'BKK', departures: ['2027-05-09', CHECK_IN], arriveOn: CHECK_IN, latestArrivalLocal: '18:00' },
  { from: 'BKK', to: 'HKT', departures: [MOVE], arriveOn: MOVE, nonstop: true, latestArrivalLocal: '18:00' },
  { from: 'HKT', to: 'CAI', departures: [CHECK_OUT] },
];
const FLIGHT_TIMES = [
  ['2027-05-09 22:00', '2027-05-10 11:00', 'MS960'],
  ['2027-05-12 10:00', '2027-05-12 11:25', 'TG201'],
  ['2027-05-15 13:00', '2027-05-15 20:00', 'MS961'],
] as const;

test('Live Thailand combo checkout validates supplier evidence before payment (HTTP, disposable DB)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_qa_combo_quote_${Date.now()}_${randomUUID().slice(0, 8)}`;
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
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'combo-quote@example.test', 'active')
    `;
    const [catalog] = await db<{
      destinationId: string; bangkokHotel: string; phuketHotel: string; venueId: string;
      experienceId: string; offerId: string; rateVersionId: string; settingsId: string;
    }[]>`
      select d.id::text as "destinationId",
        (select id::text from catalog.places where slug = 's-box-sukhumvit-hotel') as "bangkokHotel",
        (select id::text from catalog.places where slug = 'peranakan-boutique-hotel') as "phuketHotel",
        e.venue_place_id::text as "venueId", e.id::text as "experienceId", o.id::text as "offerId",
        r.id::text as "rateVersionId",
        (select id::text from pricing.commercial_settings order by version_no limit 1) as "settingsId"
      from catalog.destinations d
      join catalog.experiences e on e.slug = 'golden-mount-wat-saket'
      join pricing.offers o on o.experience_id = e.id
      join pricing.offer_rate_versions r on r.offer_id = o.id
      where d.slug = 'bangkok'
    `;
    assert.ok(catalog?.bangkokHotel && catalog.phuketHotel && catalog.rateVersionId && catalog.settingsId);
    await db`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US dollar', 'دولار أمريكي', 2) on conflict do nothing
    `;
    const [transfer] = await db<{ id: string }[]>`
      with area as (
        insert into geo.areas (city_id, slug, name_en)
        select id, 'combo-quote-fixture-area', 'Fixture area' from geo.cities where slug = 'bangkok' and country_code = 'TH'
        returning id
      ), observation as (
        insert into planner.airport_transfer_observations (place_id, airport, direction, pickup_at, quoted_adults,
          vehicle, price_basis, total_minor, currency, source, evidence_note)
        values (${catalog.bangkokHotel}::uuid, 'BKK', 'airport_to_hotel', '2027-05-10 12:00+07', 2, 'sedan',
          'per_vehicle_one_way', 3000, 'USD', 'combo-quote-fixture', 'Fixture transfer rate')
        returning id
      )
      insert into planner.airport_area_transfer_rates (area_id, airport, direction, quoted_adults, vehicle,
        total_minor, currency, source_observation_id)
      select area.id, 'BKK', 'airport_to_hotel', 2, 'sedan', 3000, 'USD', observation.id from area, observation
      returning id::text
    `;
    assert.ok(transfer?.id);

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', LOG_LEVEL: 'error', API_VERSION: 'v1',
      SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!',
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: url.toString(), AI_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', STORAGE_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console', PLANNER_DETERMINISTIC_ENABLED: 'true', PLANNER_PERSONALIZATION_ENABLED: 'true',
      PLANNER_THAILAND_LIVE_COMBO_ENABLED: 'true', HOTEL_LIVE_QUOTES_ENABLED: 'true',
      PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
    });
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { PlannerThailandLiveComboService } = await import(
      '../src/modules/planner/application/planner-thailand-live-combo.service.ts');
    const { thailandFlightEvidenceKey } = await import(
      '../src/modules/planner/application/serpapi-thailand-flights.service.ts');
    const { hotelEvidenceKeys } = await import('../src/modules/planner/application/hotel-live-quotes.service.ts');
    const { ThailandComboQuoteValidator } = await import(
      '../src/modules/planner/application/thailand-combo-quote.validator.ts');
    const { PlannerLiveQuoteEvidenceRepository } = await import(
      '../src/modules/planner/infrastructure/planner-live-quote-evidence.repository.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: typeof nestClient }).$client;
    const evidenceRepo = nestApp.get(PlannerLiveQuoteEvidenceRepository);

    const flightKeys = LEGS.map((leg) => thailandFlightEvidenceKey(leg));
    const hotels = [
      { placeId: catalog.bangkokHotel, checkIn: CHECK_IN, checkOut: MOVE, totalMinor: 20_000, token: 'combo-bkk' },
      { placeId: catalog.phuketHotel, checkIn: MOVE, checkOut: CHECK_OUT, totalMinor: 18_000, token: 'combo-hkt' },
    ];
    const hotelKeys = hotels.map((hotel) => hotelEvidenceKeys(hotel.placeId,
      { name: 'Fixture hotel', token: hotel.token, market: 'us', mode: 'hotel' },
      { checkIn: hotel.checkIn, checkOut: hotel.checkOut }, { adults: 2, children: 0 }));
    const flightQuote = (index: number, totalMinor: number, observedAt: string) => ({
      currency: 'USD' as const, totalMinor, seller: 'Fixture airline', baggageEvidence: 'One checked bag per adult',
      durationMinutes: index === 1 ? 85 : 600, observedAt,
      flights: [{ from: LEGS[index]!.from, to: LEGS[index]!.to, departureLocal: FLIGHT_TIMES[index]![0],
        arrivalLocal: FLIGHT_TIMES[index]![1], flightNumber: FLIGHT_TIMES[index]![2] }],
    });
    type FlightQuote = ReturnType<typeof flightQuote>;
    const putFlight = (index: number, totalMinor: number, observedAt = new Date().toISOString(),
      options: (quote: FlightQuote) => FlightQuote[] = (quote) => [quote]) =>
      evidenceRepo.putEvidence({ quoteKey: flightKeys[index]!, provider: 'google_flights', ttlMinutes: 10,
        payload: { checked: options(flightQuote(index, totalMinor, observedAt)), providerAvailable: true } });
    const putHotel = (index: number, totalMinor: number, observedAt = new Date().toISOString(),
      propertyToken = hotels[index]!.token) =>
      evidenceRepo.putEvidence({ quoteKey: hotelKeys[index]![0]!, provider: 'google_hotels', ttlMinutes: 10,
        payload: { placeId: hotels[index]!.placeId, checkIn: hotels[index]!.checkIn, checkOut: hotels[index]!.checkOut,
          status: 'priced', totalMinor, observedAt, hotelName: 'Fixture hotel', propertyToken } });
    const resetSuppliers = async () => {
      for (const index of [0, 1, 2]) await putFlight(index, 40_000);
      await db!`delete from planner.provider_quote_evidence where quote_key = any(${hotelKeys.flatMap((keys) => keys.slice(1))})`;
      for (const index of [0, 1]) await putHotel(index, hotels[index]!.totalMinor);
      await db!`update planner.airport_area_transfer_rates set total_minor = 3000 where id = ${transfer.id}::uuid`;
      await db!`delete from pricing.offer_rate_versions where offer_id = ${catalog.offerId}::uuid and version_no > 1`;
      await db!`update pricing.offer_rate_versions set effective_until = null where id = ${catalog.rateVersionId}::uuid`;
    };
    let omitEvidence = false;

    const combo = nestApp.get(PlannerThailandLiveComboService);
    combo.assemble = async () => {
      const now = new Date();
      const observedAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + 10 * 60_000).toISOString();
      const lines = [
        ...[0, 1, 2].map((index) => ({ key: 'live-flight-' + index, kind: 'transport', label: 'Flight',
          totalMinor: 40_000, currency: 'USD', rateVersionRef: null })),
        { key: 'live-hotel-bangkok', kind: 'accommodation_night', label: 'Bangkok hotel', totalMinor: 20_000,
          currency: 'USD', rateVersionRef: catalog.bangkokHotel },
        { key: 'live-hotel-phuket', kind: 'accommodation_night', label: 'Phuket hotel', totalMinor: 18_000,
          currency: 'USD', rateVersionRef: catalog.phuketHotel },
        { key: 'live-transfer-bangkok-airport_to_hotel', kind: 'transport', label: 'Airport → hotel',
          totalMinor: 3000, currency: 'USD', rateVersionRef: transfer.id },
        { key: 'bangkok-experience.' + catalog.experienceId + '.adult', kind: 'experience', label: 'Golden Mount',
          totalMinor: 600, currency: 'USD', rateVersionRef: catalog.rateVersionId },
      ].map((line) => ({ ...line, currency: 'EGP', totalMinor: line.totalMinor * 50, quantity: 1,
        unitAmountMinor: line.totalMinor * 50, sourceCurrency: 'USD', sourceAmount: null,
        amountKind: 'sampled_estimate', taxInclusion: 'unknown' }));
      const total = lines.reduce((sum, line) => sum + line.totalMinor, 0);
      return {
        outcome: 'validated_complete', destinationScope: 'bangkok', datesEvaluated: [CHECK_IN, MOVE],
        selectedCheckIn: CHECK_IN, selectedCheckOut: CHECK_OUT, nights: 5,
        schedule: [{ dayNumber: 2, role: 'experience', startLocal: '10:00', endLocal: '11:00', durationMinutes: 60,
          placeId: catalog.venueId, experienceId: catalog.experienceId, offerId: catalog.offerId, label: 'Golden Mount' }],
        selected: { destinationId: catalog.destinationId, placeId: catalog.bangkokHotel,
          accommodationUnitId: randomUUID(), experiences: [{ experienceId: catalog.experienceId,
            offerId: catalog.offerId, serviceDate: '2027-05-11', placeId: catalog.venueId }] },
        estimate: {
          calculationVersion: 'thailand-live-combo-v1', commercialSettingsId: catalog.settingsId,
          fxReferenceId: null, displayCurrency: 'EGP', normalizedInputs: {},
          selectedInventory: { stayPlaceIds: hotels.map(({ placeId }) => placeId), synthetic: false,
            ...omitEvidence ? {} : { comboQuoteEvidence: {
              version: 1, expiresAt,
              flights: [0, 1, 2].map((index) => ({ evidenceKey: flightKeys[index],
                ...flightQuote(index, 40_000, observedAt), expiresAt })),
              hotels: hotels.map((hotel, index) => ({ evidenceKeys: hotelKeys[index], placeId: hotel.placeId,
                propertyToken: hotel.token, checkIn: hotel.checkIn, checkOut: hotel.checkOut, adults: 2, children: 0,
                currency: 'USD', totalMinor: hotel.totalMinor, observedAt, expiresAt })),
              transfers: [{ areaRateId: transfer.id, direction: 'airport_to_hotel', currency: 'USD', totalMinor: 3000 }],
              activities: [{ lineKey: lines.at(-1)!.key, rateVersionId: catalog.rateVersionId,
                serviceDate: '2027-05-11', amount: '100', currency: 'THB' }],
            } } },
          rateVersions: { lines: lines.map((line) => line.rateVersionRef) }, lineItems: lines,
          totals: { currency: 'EGP', groupSubtotalMinor: total, groupTotalMinor: total, perPersonMinor: total / 2,
            perPersonTotalMinor: total / 2, marginMinor: 0, taxMinor: 0 },
          completeness: { isComplete: true, hardBudgetEligible: true, missing: [], limitations: [] },
          availability: { overall: 'unknown', items: [] }, quoteExpiresAt: expiresAt,
        },
        hardBudgetFit: true, liveBudgetVerified: true, syntheticPricing: false, supplierConfirmationRequired: true,
        limitations: [], blockingConstraints: [], aiProviderCalls: 0,
        versions: { templateVersion: 'test', transferMatrixVersion: 'test', scoringVersion: 'test' },
        combo: { order: ['bangkok', 'phuket'], domesticLeg: { from: 'BKK', to: 'HKT' },
          domesticQuoteId: 'thailand-live-combo-v1-domestic',
          openJaw: { wired: true, outboundQuoteId: 'outbound', returnQuoteId: 'return' },
          segmentOutcomes: [{ destination: 'bangkok', nights: 2, outcome: 'live_hotel_observed' },
            { destination: 'phuket', nights: 3, outcome: 'live_hotel_observed' }] },
      } as never;
    };

    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, roles: ['customer'] });
    const baseUrl = (await nestApp.getUrl()) + '/v1';
    const post = async (pathName: string, body: object) => {
      const res = await fetch(baseUrl + pathName, {
        method: 'POST', body: JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + customer, 'Content-Type': 'application/json' },
      });
      return { status: res.status, json: await res.json() as Record<string, any> };
    };
    const saveDraft = async () => {
      const plan = await post('/planner/personalize', {
        destination: 'bangkok', dateMode: 'exact', checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2,
        departureAirportCode: 'CAI', budgetCurrency: 'EGP', segments: SEGMENTS, clientRequestKey: randomUUID(),
      });
      assert.equal(plan.status, 200, JSON.stringify(plan.json));
      assert.ok(plan.json.previewToken, JSON.stringify(plan.json));
      const draft = await post('/planner/previews/' + plan.json.previewToken + '/save', { clientRequestKey: randomUUID() });
      assert.equal(draft.status, 200, JSON.stringify(draft.json));
      return String(draft.json.draft.id);
    };
    const prepare = (draftId: string) => post('/planner/checkout/prepare', { draftId, clientRequestKey: randomUUID() });
    const pay = (offer: Record<string, any>, clientRequestKey: string = randomUUID()) => post('/planner/checkout/pay', {
      offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint, clientRequestKey,
    });
    const preparedDraft = async () => {
      const draftId = await saveDraft();
      const offer = await prepare(draftId);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      return { draftId, offer: offer.json };
    };
    const ledger = async (draftId: string) => {
      const [row] = await db!`
        select count(distinct b.id)::int as bookings, count(i.id)::int as intents,
          count(i.id) filter (where i.status = 'succeeded')::int as succeeded
        from bookings.demo_trip_bookings b left join bookings.payment_intents i on i.booking_id = b.id
        where b.draft_id = ${draftId}::uuid
      `;
      return row;
    };
    const assertRejected = async (draftId: string, offer: Record<string, any>, message: RegExp) => {
      const rejected = await pay(offer);
      assert.equal(rejected.status, 409, JSON.stringify(rejected.json));
      assert.match(JSON.stringify(rejected.json), message);
      assert.deepEqual(await ledger(draftId), { bookings: 0, intents: 0, succeeded: 0 });
      const again = await prepare(draftId);
      assert.equal(again.status, 409, JSON.stringify(again.json));
      assert.match(JSON.stringify(again.json), message);
    };

    await resetSuppliers();
    let paid: { offer: Record<string, any>; key: string; result: Record<string, any> } | undefined;

    await t.test('unchanged evidence and rates are accepted and paid once', async () => {
      const { draftId, offer } = await preparedDraft();
      assert.equal(offer.payment.totalMinor, 8_080_000);
      const [snapshot] = await db!`
        select selected_inventory->'comboQuoteEvidence'->'flights'->0->>'totalMinor' as fare
        from pricing.estimate_snapshots s join trips.trip_drafts d on d.estimate_snapshot_id = s.id
        where d.id = ${draftId}::uuid
      `;
      assert.equal(snapshot?.fare, '40000');
      const key = randomUUID();
      const result = await pay(offer, key);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      paid = { offer, key, result: result.json };
    });

    const superseded = /supplier revised a price/i;
    await t.test('a newer observation of the same fares and rooms at the same price still pays once', async () => {
      const { draftId, offer } = await preparedDraft();
      const later = new Date(Date.now() + 1000).toISOString();
      for (const index of [0, 1, 2]) {
        await putFlight(index, 40_000, later, (quote) => [{ ...quote, totalMinor: 39_000, seller: 'Other seller' }, quote]);
      }
      for (const index of [0, 1]) await putHotel(index, hotels[index]!.totalMinor, later);
      const result = await pay(offer);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      await resetSuppliers();
    });

    await t.test('another fare on the same route cannot stand in for the selected fare', async () => {
      const { draftId, offer } = await preparedDraft();
      await putFlight(1, 40_000, undefined, (quote) => [{ ...quote,
        flights: [{ ...quote.flights[0]!, flightNumber: 'TG203' }] }]);
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('the same flight from another seller or with different baggage terms is not the selected fare', async () => {
      const { draftId, offer } = await preparedDraft();
      await putFlight(0, 40_000, undefined, (quote) => [{ ...quote, seller: 'Other seller' }]);
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
      const second = await preparedDraft();
      await putFlight(2, 40_000, undefined, (quote) => [{ ...quote, baggageEvidence: 'Carry-on only' }]);
      await assertRejected(second.draftId, second.offer, superseded);
      await resetSuppliers();
    });

    await t.test('another property at the same price cannot stand in for the selected hotel', async () => {
      const { draftId, offer } = await preparedDraft();
      await putHotel(0, hotels[0]!.totalMinor, undefined, 'other-property');
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('the legacy hotel key validates only evidence that names the selected property', async () => {
      assert.equal(hotelKeys[0]!.length, 2);
      const putLegacy = async (propertyToken: string | undefined) => {
        await db!`delete from planner.provider_quote_evidence where quote_key = any(${hotelKeys[0]!})`;
        await evidenceRepo.putEvidence({ quoteKey: hotelKeys[0]![1]!, provider: 'google_hotels', ttlMinutes: 10,
          payload: { placeId: hotels[0]!.placeId, checkIn: hotels[0]!.checkIn, checkOut: hotels[0]!.checkOut,
            status: 'priced', totalMinor: hotels[0]!.totalMinor, observedAt: new Date().toISOString(),
            hotelName: 'Fixture hotel', ...(propertyToken ? { propertyToken } : {}) } });
      };
      for (const token of ['other-property', undefined]) {
        const { draftId, offer } = await preparedDraft();
        await putLegacy(token);
        await assertRejected(draftId, offer, superseded);
        await resetSuppliers();
      }
      const { draftId, offer } = await preparedDraft();
      await putLegacy(hotels[0]!.token);
      const result = await pay(offer);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      await resetSuppliers();
    });

    await t.test('a superseded flight fare blocks payment with no booking or payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await putFlight(1, 46_000);
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('a superseded hotel offer blocks payment with no booking or payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await putHotel(1, 21_000);
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('a changed transfer rate blocks payment with no booking or payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await db!`update planner.airport_area_transfer_rates set total_minor = 3500 where id = ${transfer.id}::uuid`;
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('a newer activity rate version blocks payment with no booking or payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await db!`update pricing.offer_rate_versions set effective_until = '2027-05-01'
        where id = ${catalog.rateVersionId}::uuid`;
      await db!`
        insert into pricing.offer_rate_versions (offer_id, version_no, price_component, party_basis, occupancy_code,
          price_unit, amount_kind, amount, currency, tax_inclusion, effective_from, verification_status, source_ref)
        select offer_id, 2, price_component, party_basis, occupancy_code, price_unit, amount_kind, 140, currency,
          tax_inclusion, date '2027-05-01', verification_status, 'combo-quote-revision'
        from pricing.offer_rate_versions where id = ${catalog.rateVersionId}::uuid
      `;
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('expired supplier evidence blocks payment with no booking or payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await db!`update planner.provider_quote_evidence
        set fetched_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute'
        where quote_key = ${hotelKeys[0]![0]!}`;
      await assertRejected(draftId, offer, /expired/i);
      await resetSuppliers();
    });

    await t.test('a missing supplier evidence row blocks payment with no booking or payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await db!`delete from planner.provider_quote_evidence where quote_key = ${flightKeys[2]!}`;
      await assertRejected(draftId, offer, /expired/i);
      await resetSuppliers();
    });

    await t.test('an unpaid legacy draft without evidence needs a refresh; the refreshed offer pays once', async () => {
      omitEvidence = true;
      const draftId = await saveDraft().finally(() => { omitEvidence = false; });
      const validator = nestApp.get(ThailandComboQuoteValidator);
      const assertCurrent = validator.assertCurrent;
      validator.assertCurrent = async () => undefined;
      const prepared = await prepare(draftId).finally(() => { validator.assertCurrent = assertCurrent; });
      assert.equal(prepared.status, 200, JSON.stringify(prepared.json));
      await assertRejected(draftId, prepared.json, /no supplier evidence/i);

      const fresh = await preparedDraft();
      const result = await pay(fresh.offer);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      const retry = await pay(fresh.offer);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.paymentAttempt.reused, true);
      assert.deepEqual(await ledger(fresh.draftId), { bookings: 1, intents: 1, succeeded: 1 });
      assert.deepEqual(await ledger(draftId), { bookings: 0, intents: 0, succeeded: 0 });
    });

    await t.test('a retry of a successful payment returns the original result after prices change', async () => {
      assert.ok(paid);
      await putFlight(0, 52_000);
      const retry = await pay(paid.offer, paid.key);
      assert.equal(retry.status, 200, JSON.stringify(retry.json));
      assert.equal(retry.json.bookingId, paid.result.bookingId);
      assert.equal(retry.json.amountPaidMinor, paid.result.amountPaidMinor);
      assert.equal(retry.json.paymentAttempt.reused, true);
      const [row] = await db!`
        select count(*)::int as n from bookings.payment_intents where booking_id = ${paid.result.bookingId}::uuid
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
