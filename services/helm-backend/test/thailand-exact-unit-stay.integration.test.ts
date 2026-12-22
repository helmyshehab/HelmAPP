/**
 * A live Bangkok–Phuket trip can sell one exact room from a stored supplier quote, reached through verified
 * supplier mappings, while the Phuket stay stays property-level (real assembly, mock unit supplier evidence,
 * no SerpApi, mock payments, disposable DB).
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
const CUSTOMER_ID = '88888888-8888-8888-8888-888888888888';
const CHECK_IN = '2027-05-10';
const MOVE = '2027-05-12';
const CHECK_OUT = '2027-05-15';
const SEGMENTS = [{ destination: 'bangkok', nights: 2 }, { destination: 'phuket', nights: 3 }];
const FLIGHT_TIMES = [
  ['2027-05-09 22:00', '2027-05-10 11:00', 'MS960', 600],
  ['2027-05-12 10:00', '2027-05-12 11:25', 'TG201', 85],
  ['2027-05-15 13:00', '2027-05-15 20:00', 'MS961', 600],
] as const;
const RATE_PLAN = 'flex-breakfast';
const PROPERTY_REF = 'MOCK-HTL-BKK';
const TERMS = { board: 'breakfast', cancellation: 'free until 2027-05-07', payment: 'pay at booking' };

test('Live Thailand combo sells one exact room from a stored supplier quote (HTTP, disposable DB)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_qa_exact_unit_${Date.now()}_${randomUUID().slice(0, 8)}`;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let db: ReturnType<typeof postgres> | undefined;
  let nestClient: { end?: (o?: object) => Promise<void> } | undefined;
  const realFetch = globalThis.fetch;
  let serpApiCalls = 0;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (/serpapi\.com/i.test(target)) {
      serpApiCalls++;
      throw new Error('Live SerpApi calls are not allowed in this test');
    }
    return realFetch(input, init);
  }) as typeof fetch;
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
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'exact-unit@example.test', 'active')
    `;
    await db`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US dollar', 'دولار أمريكي', 2), ('EGP', 'Egyptian pound', 'جنيه مصري', 2) on conflict do nothing
    `;
    await db`
      insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
      values ('USD', 'EGP', 50, '2026-01-01', 'exact-unit-fixture'), ('THB', 'EGP', 1.5, '2026-01-01', 'exact-unit-fixture')
    `;
    await db`insert into pricing.suppliers (code, name_en) values ('mock', 'Mock unit supplier')`;

    // Synthetic disposable-database catalog: two rooms with verified supplier identities at the Bangkok hotel,
    // and a Phuket hotel with no unit identity, so it can only be priced at property level.
    const fixture = await db.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;
      const [ids] = await tx<{
        bangkok: string; phuket: string; bangkokDestination: string; phuketDestination: string; settingsId: string;
        goldenExperience: string; goldenOffer: string; goldenRate: string; goldenVenue: string;
      }[]>`
        select
          (select id::text from catalog.places where slug = 's-box-sukhumvit-hotel') as bangkok,
          (select id::text from catalog.places where slug = 'peranakan-boutique-hotel') as phuket,
          (select id::text from catalog.destinations where slug = 'bangkok') as "bangkokDestination",
          (select id::text from catalog.destinations where slug = 'phuket') as "phuketDestination",
          (select id::text from pricing.commercial_settings order by version_no limit 1) as "settingsId",
          e.id::text as "goldenExperience", o.id::text as "goldenOffer", r.id::text as "goldenRate",
          e.venue_place_id::text as "goldenVenue"
        from catalog.experiences e
        join pricing.offers o on o.experience_id = e.id
        join pricing.offer_rate_versions r on r.offer_id = o.id
        where e.slug = 'golden-mount-wat-saket'
      `;
      assert.ok(ids?.bangkok && ids.phuket && ids.settingsId && ids.goldenRate);
      for (const [place, city, airport, slug] of [
        [ids.bangkok, 'bangkok', 'BKK', 'exact-unit-bangkok-area'],
        [ids.phuket, 'phuket', 'HKT', 'exact-unit-phuket-area'],
      ] as const) {
        const [area] = await tx<{ id: string }[]>`
          insert into geo.areas (city_id, slug, name_en)
          select id, ${slug}, ${slug} from geo.cities where slug = ${city} and country_code = 'TH'
          returning id::text
        `;
        await tx`update catalog.places set area_id = ${area!.id}::uuid where id = ${place}::uuid`;
        for (const direction of ['airport_to_hotel', 'hotel_to_airport']) {
          await tx`
            with observation as (
              insert into planner.airport_transfer_observations (place_id, airport, direction, pickup_at, quoted_adults,
                vehicle, price_basis, total_minor, currency, source, evidence_note, drive_minutes)
              values (${place}::uuid, ${airport}, ${direction}, '2027-05-10 12:00+07', 2, 'sedan',
                'per_vehicle_one_way', 3000, 'USD', 'exact-unit-fixture', 'Fixture transfer rate', 40)
              returning id
            )
            insert into planner.airport_area_transfer_rates (area_id, airport, direction, quoted_adults, vehicle,
              total_minor, currency, source_observation_id)
            select ${area!.id}::uuid, ${airport}, ${direction}, 2, 'sedan', 3000, 'USD', observation.id from observation
          `;
        }
      }
      const units: Record<string, { unitId: string; offerId: string; evidenceId?: string }> = {};
      for (const [place, slug, name, ref] of [
        [ids.bangkok, 'deluxe-king', 'Deluxe King Room', 'DLX-KING'],
        [ids.bangkok, 'deluxe-twin', 'Deluxe Twin Room', 'DLX-TWIN'],
        [ids.phuket, 'standard-double', 'Standard Double Room', null],
      ] as const) {
        const [unit] = await tx<{ id: string }[]>`
          insert into catalog.accommodation_units (place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults)
          values (${place}::uuid, ${slug}, ${name}, ${name}, 'room', 2, 2)
          returning id::text
        `;
        const [offer] = await tx<{ id: string }[]>`
          insert into pricing.offers (subject_kind, accommodation_unit_id, code, name_en, availability_status)
          values ('accommodation_unit', ${unit!.id}::uuid, ${RATE_PLAN}, 'Flexible with breakfast', 'available')
          returning id::text
        `;
        let evidenceId: string | undefined;
        if (ref) {
          const [evidence] = await tx<{ id: string }[]>`
            insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value,
              evidence_state, source_type, source_ref, retrieved_on, verified_at)
            values (${unit!.id}::uuid, 'exact_unit_identity', ${tx.json({ unitName: name })},
              'verified', 'direct_confirmation', 'mock-unit-supplier', '2026-12-19', '2026-12-19')
            returning id::text
          `;
          await tx`update catalog.accommodation_units set exact_unit_evidence_id = ${evidence!.id}::uuid
            where id = ${unit!.id}::uuid`;
          evidenceId = evidence!.id;
        }
        units[slug] = { unitId: unit!.id, offerId: offer!.id, evidenceId };
      }
      return { ...ids, units };
    });

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', LOG_LEVEL: 'error', API_VERSION: 'v1',
      SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!',
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: url.toString(), AI_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', STORAGE_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console', PLANNER_DETERMINISTIC_ENABLED: 'true', PLANNER_PERSONALIZATION_ENABLED: 'true',
      PLANNER_THAILAND_LIVE_COMBO_ENABLED: 'true', HOTEL_LIVE_QUOTES_ENABLED: 'true',
      PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
    });
    for (const key of ['SERPAPI_KEY', 'HOTEL_LIVE_QUOTE_SERPAPI_KEY', 'HOTEL_LIVE_QUOTE_MAPPINGS_JSON',
      'PLANNER_THAILAND_LOCAL_AI_MODEL']) delete process.env[key];
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { APP_ENV } = await import('../src/infrastructure/config/env.ts');
    const { PlannerGenerateService } = await import('../src/modules/planner/application/planner-generate.service.ts');
    const { thailandFlightEvidenceKey, thailandRouteLegs } = await import(
      '../src/modules/planner/application/serpapi-thailand-flights.service.ts');
    const { HotelLiveQuotesService, hotelEvidenceKeys } = await import(
      '../src/modules/planner/application/hotel-live-quotes.service.ts');
    const { ThailandComboQuoteValidator } = await import(
      '../src/modules/planner/application/thailand-combo-quote.validator.ts');
    const { PlannerLiveQuoteEvidenceRepository } = await import(
      '../src/modules/planner/infrastructure/planner-live-quote-evidence.repository.ts');
    const { exactUnitQuoteDigest, exactUnitQuoteKey } = await import(
      '../src/modules/planner/domain/quotes/exact-unit-quote.ts');
    const { ExactUnitQuoteRecorderService } = await import(
      '../src/modules/planner/application/exact-unit-quote-recorder.service.ts');
    const { SupplierMappingImportService } = await import(
      '../src/modules/pricing/application/supplier-mapping-import.service.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: typeof nestClient }).$client;
    const evidenceRepo = nestApp.get(PlannerLiveQuoteEvidenceRepository);

    // The deterministic day planner is outside this change; it returns one priced Bangkok activity.
    nestApp.get(PlannerGenerateService).generate = (async (request: { destination: string }, _hooks: unknown,
      options: { comboSegment: { unitId: string; paidActivities: number } }) => {
      const bangkok = request.destination === 'bangkok';
      const paid = bangkok && options.comboSegment.paidActivities === 1;
      return {
        outcome: 'validated_complete',
        selected: {
          destinationId: bangkok ? fixture.bangkokDestination : fixture.phuketDestination,
          placeId: bangkok ? fixture.bangkok : fixture.phuket, accommodationUnitId: options.comboSegment.unitId,
          experiences: paid ? [{ experienceId: fixture.goldenExperience, offerId: fixture.goldenOffer,
            serviceDate: '2027-05-11', placeId: fixture.goldenVenue }] : [],
        },
        schedule: paid ? [{ dayNumber: 2, role: 'experience', startLocal: '10:00', endLocal: '11:00',
          durationMinutes: 60, placeId: fixture.goldenVenue, experienceId: fixture.goldenExperience,
          offerId: fixture.goldenOffer, label: 'Golden Mount' }] : [],
        estimate: {
          commercialSettingsId: fixture.settingsId, displayCurrency: 'EGP',
          normalizedInputs: { stay: {}, nights: [], experiences: [] }, selectedInventory: {},
          lineItems: paid ? [{ key: 'experience.' + fixture.goldenExperience + '.adult', kind: 'experience',
            label: 'Golden Mount', quantity: 2, unitAmountMinor: 15_000, totalMinor: 30_000, currency: 'EGP',
            sourceCurrency: 'THB', sourceAmount: '100', amountKind: 'supplier_provided', taxInclusion: 'inclusive',
            rateVersionRef: fixture.goldenRate }] : [],
        },
      };
    }) as never;

    // Both hotels also have a property-level Google Hotels mapping; Phuket has no unit identity, so it always
    // uses the existing property-level path from stored evidence.
    const properties = {
      [fixture.bangkok]: { destination: fixture.bangkokDestination, checkIn: CHECK_IN, checkOut: MOVE, totalMinor: 20_000,
        mapping: { name: 'Fixture Bangkok hotel', token: 'exact-unit-bkk', market: 'us', mode: 'hotel' } as const },
      [fixture.phuket]: { destination: fixture.phuketDestination, checkIn: MOVE, checkOut: CHECK_OUT, totalMinor: 18_000,
        mapping: { name: 'Fixture Phuket Town hotel', token: 'exact-unit-hkt', market: 'us', mode: 'hotel' } as const },
    };
    const propertyKey = (placeId: string) => hotelEvidenceKeys(placeId, properties[placeId]!.mapping,
      properties[placeId]!, { adults: 2, children: 0 })[0]!;
    const hotelSearches: string[] = [];
    const hotels = nestApp.get(HotelLiveQuotesService);
    hotels.loadMappings = async (destinationId) => Object.fromEntries(Object.entries(properties)
      .filter(([, property]) => property.destination === destinationId).map(([id, { mapping }]) => [id, mapping]));
    hotels.search = async (dates, placeId) => {
      hotelSearches.push(placeId!);
      const stored = await evidenceRepo.getFreshEvidence(propertyKey(placeId!));
      const quote = stored ? {
        placeId: placeId!, hotelName: properties[placeId!]!.mapping.name, checkIn: dates.checkIn!, checkOut: dates.checkOut!,
        totalMinor: stored.totalMinor as number, observedAt: stored.observedAt as string, currency: 'USD' as const,
        status: 'priced' as const, supplierConfirmationRequired: true as const,
      } : null;
      return { currency: 'USD', adults: 2, children: 0, nights: 3, possibleCheckInDates: 1, datesChecked: [],
        rangeCoverage: 1, requests: 0, cheapestChecked: quote, selectionReason: null, quotes: quote ? [quote] : [],
        supplierConfirmationRequired: true, status: quote ? 'ok' : 'no_results' } as never;
    };

    const legs = thailandRouteLegs('CAI', CHECK_IN, MOVE, CHECK_OUT);
    const putFlights = async () => {
      for (const [index, leg] of legs.entries()) {
        const [departureLocal, arrivalLocal, flightNumber, durationMinutes] = FLIGHT_TIMES[index]!;
        await evidenceRepo.putEvidence({ quoteKey: thailandFlightEvidenceKey(leg), provider: 'google_flights',
          ttlMinutes: 10, payload: { providerAvailable: true, checked: [{ currency: 'USD', totalMinor: 40_000,
            seller: 'Fixture airline', baggageEvidence: 'One checked bag per adult', durationMinutes,
            observedAt: new Date().toISOString(),
            flights: [{ from: leg.from, to: leg.to, departureLocal, arrivalLocal, flightNumber }] }] } });
      }
    };
    const unitKey = (supplierUnitRef: string) => exactUnitQuoteKey({ supplier: 'mock', supplierPropertyRef: PROPERTY_REF,
      supplierUnitRef, supplierRatePlanRef: RATE_PLAN, checkIn: CHECK_IN, checkOut: MOVE, adults: 2, childAges: [] });
    let quoteSeq = 0;
    const unitQuote = (supplierUnitRef: string, overrides: Record<string, unknown> = {}) => ({
      contract: 'helm.exact-unit-quote.v2', status: 'priced', quoteSource: 'supplier_rates', supplier: 'mock',
      supplierQuoteRef: 'MOCK-Q-' + ++quoteSeq, supplierPropertyRef: PROPERTY_REF, supplierUnitRef,
      supplierRatePlanRef: RATE_PLAN, checkIn: CHECK_IN, checkOut: MOVE, adults: 2, children: 0, childAges: [], units: 1,
      currency: 'USD', totalMinor: 21_000, mandatoryFeeCompleteness: 'complete', terms: TERMS,
      observedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), ...overrides,
    });
    /** Mock unit supplier writing straight to the cache, under the key for `keyRef`. */
    const putUnitQuote = (supplierUnitRef: string, overrides: Record<string, unknown> = {}, keyRef = supplierUnitRef) =>
      evidenceRepo.putEvidence({ quoteKey: unitKey(keyRef), provider: 'hotel_unit_rates', ttlMinutes: 10,
        payload: unitQuote(supplierUnitRef, overrides) });
    const mappings = nestApp.get(SupplierMappingImportService);
    const recorder = nestApp.get(ExactUnitQuoteRecorderService);
    const king = fixture.units['deluxe-king']!;
    const twin = fixture.units['deluxe-twin']!;
    const importMappings = async () => {
      const result = await mappings.importMappings({
        supplier: 'mock', source: { type: 'supplier_api', ref: 'mock-unit-supplier', retrievedOn: '2026-12-22' },
        properties: [{ externalId: PROPERTY_REF, placeId: fixture.bangkok, status: 'verified', units: [
          { externalId: 'DLX-KING', unitId: king.unitId, unitEvidenceId: king.evidenceId, status: 'verified',
            ratePlans: [{ externalId: RATE_PLAN, offerId: king.offerId, status: 'verified' }] },
          { externalId: 'DLX-TWIN', unitId: twin.unitId, unitEvidenceId: twin.evidenceId, status: 'verified',
            ratePlans: [{ externalId: RATE_PLAN, offerId: twin.offerId, status: 'verified' }] },
        ] }],
      });
      assert.equal(result.applied, true, JSON.stringify(result));
    };
    const putProperty = (placeId: string, totalMinor = properties[placeId]!.totalMinor) => evidenceRepo.putEvidence({
      quoteKey: propertyKey(placeId), provider: 'google_hotels', ttlMinutes: 10, payload: {
        placeId, checkIn: properties[placeId]!.checkIn, checkOut: properties[placeId]!.checkOut, status: 'priced',
        totalMinor, observedAt: new Date().toISOString(), hotelName: properties[placeId]!.mapping.name,
        propertyToken: properties[placeId]!.mapping.token } });
    const putPhuket = (totalMinor?: number) => putProperty(fixture.phuket, totalMinor);
    const resetSuppliers = async () => {
      await putFlights();
      await db!`update pricing.suppliers set is_active = true where code = 'mock'`;
      await db!`update pricing.offers set is_active = true
        where id = ${fixture.units['deluxe-king']!.offerId}::uuid`;
      await db!`delete from planner.provider_quote_evidence where provider = 'hotel_unit_rates'`;
      await importMappings();
      const recorded = await recorder.record(unitQuote('DLX-KING'));
      assert.equal(recorded.outcome, 'recorded', JSON.stringify(recorded));
      await putProperty(fixture.bangkok);
      await putPhuket();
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
    const get = async (pathName: string) => {
      const res = await fetch(baseUrl + pathName, { headers: { Authorization: 'Bearer ' + customer } });
      return { status: res.status, json: await res.json() as Record<string, any> };
    };
    const internal = /DLX-KING|DLX-TWIN|MOCK-HTL-BKK|MOCK-Q-|PHK-STD|supplierUnitRef|supplierRatePlanRef|supplierPropertyRef|supplierQuoteRef|quoteSource|written_quote|supplier_rates|hotel-unit\||mappingIds|quoteSha256|comboQuoteEvidence|selectedInventory|selected_inventory|sourceAmount|exact-unit-(?:bkk|hkt)\b/;
    const plan = async () => {
      const result = await post('/planner/personalize', {
        destination: 'bangkok', dateMode: 'exact', checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2,
        departureAirportCode: 'CAI', budgetCurrency: 'EGP', segments: SEGMENTS, clientRequestKey: randomUUID(),
      });
      assert.equal(result.status, 200, JSON.stringify(result.json));
      assert.ok(result.json.previewToken, JSON.stringify(result.json));
      return result.json;
    };
    const save = async (preview: Record<string, any>) => {
      const draft = await post('/planner/previews/' + preview.previewToken + '/save', { clientRequestKey: randomUUID() });
      assert.equal(draft.status, 200, JSON.stringify(draft.json));
      assert.doesNotMatch(JSON.stringify(draft.json), internal);
      return String(draft.json.draft.id);
    };
    const prepare = (draftId: string) => post('/planner/checkout/prepare', { draftId, clientRequestKey: randomUUID() });
    const pay = (offer: Record<string, any>, clientRequestKey: string = randomUUID()) => post('/planner/checkout/pay', {
      offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint, clientRequestKey,
    });
    const preparedDraft = async () => {
      const draftId = await save(await plan());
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
    const snapshotEvidence = async (draftId: string) => {
      const [row] = await db!<{ evidence: Record<string, any> }[]>`
        select s.selected_inventory->'comboQuoteEvidence' as evidence
        from pricing.estimate_snapshots s join trips.trip_drafts d on d.estimate_snapshot_id = s.id
        where d.id = ${draftId}::uuid
      `;
      return row!.evidence;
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
    const travelerLines = (lines: Array<{ key: string; kind?: string }>) => lines.map(({ key, kind }) => [key, kind]);
    const unitChanged = /room or rate plan selected in this trip changed/i;
    const superseded = /supplier revised a price/i;

    await resetSuppliers();
    let paid: { offer: Record<string, any>; key: string; result: Record<string, any> } | undefined;

    await t.test('the traveler sees the exact room, then prepares and pays once at the quoted total', async () => {
      hotelSearches.length = 0;
      const preview = await plan();
      const body = JSON.stringify(preview);
      assert.deepEqual(preview.estimate.hotels, [
        { destination: 'Bangkok', name: 'Fixture Bangkok hotel', area: 'exact-unit-bangkok-area', room: 'Deluxe King Room' },
        { destination: 'Phuket', name: 'Fixture Phuket Town hotel', area: 'exact-unit-phuket-area', room: 'Room for 2 adults' },
      ]);
      assert.deepEqual(hotelSearches, [fixture.phuket]);
      assert.doesNotMatch(body, internal);
      assert.deepEqual(travelerLines(preview.estimate.lineItems),
        [['bangkok-experience.' + fixture.goldenExperience + '.adult', 'experience']]);
      // EGP 85,800.00: US$1,710.00 of fares, rooms, and transfers at 50, plus EGP 300.00 for Golden Mount.
      assert.equal(preview.estimate.totals.groupTotalMinor, 8_580_000);

      const draftId = await save(preview);
      const evidence = await snapshotEvidence(draftId);
      assert.deepEqual(evidence.payable, { currency: 'EGP', totalMinor: 8_580_000 });
      const stay = evidence.hotels[0];
      const [chain] = await db!<{ property: string; unit: string; ratePlan: string }[]>`
        select pm.id::text as property, um.id::text as unit, rm.id::text as "ratePlan"
        from pricing.supplier_inventory_mappings rm
        join pricing.supplier_inventory_mappings um on um.id = rm.parent_mapping_id
        join pricing.supplier_inventory_mappings pm on pm.id = um.parent_mapping_id
        where rm.offer_id = ${king.offerId}::uuid and rm.verification_status = 'verified'
      `;
      assert.deepEqual([stay.basis, stay.unitId, stay.offerId, stay.placeId, stay.mappingIds],
        ['exact_unit', king.unitId, king.offerId, fixture.bangkok, { ...chain }]);
      assert.deepEqual(
        [stay.quote.supplier, stay.quote.supplierPropertyRef, stay.quote.supplierUnitRef, stay.quote.supplierRatePlanRef,
          stay.quote.currency, stay.quote.totalMinor, stay.quote.mandatoryFeeCompleteness, stay.quote.quoteSource],
        ['mock', PROPERTY_REF, 'DLX-KING', RATE_PLAN, 'USD', 21_000, 'complete', 'supplier_rates']);
      assert.deepEqual(stay.quote.terms, TERMS);
      assert.equal(stay.quoteSha256, exactUnitQuoteDigest(stay.quote));
      assert.equal(evidence.hotels[1].basis, undefined);
      assert.equal(evidence.hotels[1].propertyToken, 'exact-unit-hkt');

      const offer = await prepare(draftId);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.equal(offer.json.payment.totalMinor, 8_580_000);
      assert.match(JSON.stringify(offer.json), /Deluxe King Room/);
      assert.doesNotMatch(JSON.stringify(offer.json), internal);
      assert.deepEqual(travelerLines(offer.json.priceLines ?? []).filter(([, kind]) => kind !== 'experience'), []);
      const key = randomUUID();
      const result = await pay(offer.json, key);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      assert.doesNotMatch(JSON.stringify(result.json), internal);
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      const [booking] = await db!<{ quote: string; snapshotMatches: boolean }[]>`
        select b.quote_json::text as quote, b.estimate_snapshot_id = d.estimate_snapshot_id as "snapshotMatches"
        from bookings.demo_trip_bookings b join trips.trip_drafts d on d.id = b.draft_id
        where b.id = ${result.json.bookingId}::uuid
      `;
      assert.match(booking!.quote, /Deluxe King Room/);
      assert.equal(booking!.snapshotMatches, true);
      for (const pathName of ['/planner/drafts/' + draftId, '/planner/checkout/bookings/' + result.json.bookingId,
        '/trips/demo-bookings', '/trips/demo-bookings/' + result.json.bookingId]) {
        const read = await get(pathName);
        assert.equal(read.status, 200, pathName + ' ' + JSON.stringify(read.json));
        assert.doesNotMatch(JSON.stringify(read.json), internal, pathName);
      }
      paid = { offer: offer.json, key, result: result.json };
    });

    await t.test('the paid room quote stays on record after the quote cache is refreshed and expires', async () => {
      assert.ok(paid);
      const paidQuote = async () => {
        const [row] = await db!<{ snapshotId: string; stay: Record<string, any> }[]>`
          select s.id::text as "snapshotId", s.selected_inventory #> '{comboQuoteEvidence,hotels,0}' as stay
          from bookings.demo_trip_bookings b join pricing.estimate_snapshots s on s.id = b.estimate_snapshot_id
          where b.id = ${paid!.result.bookingId}::uuid
        `;
        return row!;
      };
      const before = await paidQuote();
      assert.equal(before.stay.quoteSha256, exactUnitQuoteDigest(before.stay.quote));

      await putUnitQuote('DLX-KING', { totalMinor: 24_000 });
      await db!`update planner.provider_quote_evidence
        set fetched_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
        where quote_key = ${unitKey('DLX-KING')}`;
      await db!`delete from planner.provider_quote_evidence where expires_at <= now()`;
      const [cached] = await db!`select count(*)::int as n from planner.provider_quote_evidence
        where quote_key = ${unitKey('DLX-KING')}`;
      assert.equal(cached!.n, 0);

      const after = await paidQuote();
      assert.deepEqual(after, before);
      assert.equal(after.stay.quote.totalMinor, 21_000);
      await assert.rejects(db!`update pricing.estimate_snapshots set selected_inventory = '{}'::jsonb
        where id = ${after.snapshotId}::uuid`, /immutable/);
      await resetSuppliers();
    });

    await t.test('with the flag off, new trips are property-level and a saved exact room needs a refresh', async () => {
      const env = nestApp.get<Record<string, unknown>>(APP_ENV);
      const { draftId, offer } = await preparedDraft();
      env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED = 'false';
      try {
        await assertRejected(draftId, offer, /can no longer be booked as quoted/i);
        hotelSearches.length = 0;
        const preview = await plan();
        assert.deepEqual(preview.estimate.hotels.map(({ room }: { room: string }) => room),
          ['Room for 2 adults', 'Room for 2 adults']);
        assert.ok(hotelSearches.includes(fixture.bangkok));
        assert.doesNotMatch(JSON.stringify(preview), /Deluxe King Room|Deluxe Twin Room/);
      } finally {
        env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED = 'true';
      }
    });

    await t.test('a different room at the same hotel and price cannot replace the selected room', async () => {
      const { draftId, offer } = await preparedDraft();
      await db!`delete from planner.provider_quote_evidence where quote_key = ${unitKey('DLX-KING')}`;
      await putUnitQuote('DLX-TWIN');
      await assertRejected(draftId, offer, /expired/i);
      await resetSuppliers();

      const second = await preparedDraft();
      await putUnitQuote('DLX-TWIN', {}, 'DLX-KING');
      await assertRejected(second.draftId, second.offer, unitChanged);
      await resetSuppliers();
    });

    await t.test('a changed rate plan needs a refresh before payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await putUnitQuote('DLX-KING', { terms: { ...TERMS, cancellation: 'non-refundable' } });
      await assertRejected(draftId, offer, unitChanged);
      await resetSuppliers();

      const second = await preparedDraft();
      await putUnitQuote('DLX-KING', { terms: { ...TERMS, board: 'room only' } });
      await assertRejected(second.draftId, second.offer, unitChanged);
      await resetSuppliers();

      const third = await preparedDraft();
      await db!`update pricing.offers set is_active = false where id = ${fixture.units['deluxe-king']!.offerId}::uuid`;
      await assertRejected(third.draftId, third.offer, unitChanged);
      await resetSuppliers();

      // Staff reject the rate plan mapping; a later corrected mapping is a different record, so the saved trip
      // still needs a refresh.
      const fourth = await preparedDraft();
      await db!`update pricing.supplier_inventory_mappings
        set verification_status = 'rejected', rejected_at = now(), rejection_reason = 'Supplier retired the plan code'
        where offer_id = ${king.offerId}::uuid and verification_status = 'verified'`;
      await assertRejected(fourth.draftId, fourth.offer, unitChanged);
      await importMappings();
      await assertRejected(fourth.draftId, fourth.offer, unitChanged);
      await resetSuppliers();
    });

    await t.test('revoking the property or room mapping, or the supplier, blocks unpaid checkout', async () => {
      const reject = (level: 'property' | 'unit', reason: string) => db!`
        update pricing.supplier_inventory_mappings
        set verification_status = 'rejected', rejected_at = now(), rejection_reason = ${reason}
        where verification_status = 'verified' and mapping_level = ${level}
          and ${level === 'property' ? db!`place_id = ${fixture.bangkok}::uuid` : db!`accommodation_unit_id = ${king.unitId}::uuid`}`;
      for (const [level, reason] of [['property', 'Supplier merged the property'], ['unit', 'Room code reassigned']] as const) {
        const { draftId, offer } = await preparedDraft();
        await reject(level, reason);
        const [open] = await db!`select count(*)::int as n from pricing.supplier_inventory_mappings
          where accommodation_unit_id = ${king.unitId}::uuid and verification_status <> 'rejected'`;
        assert.equal(open!.n, 0, `rejecting the ${level} mapping rejects the room and plan mappings under it`);
        await assertRejected(draftId, offer, unitChanged);
        await resetSuppliers();
      }

      const { draftId, offer } = await preparedDraft();
      await db!`update pricing.suppliers set is_active = false where code = 'mock'`;
      await assertRejected(draftId, offer, unitChanged);
      await resetSuppliers();
    });

    await t.test('a revised room price or an expired room quote needs a refresh before payment', async () => {
      const { draftId, offer } = await preparedDraft();
      await putUnitQuote('DLX-KING', { totalMinor: 23_000 });
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();

      const second = await preparedDraft();
      await db!`update planner.provider_quote_evidence
        set fetched_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute'
        where quote_key = ${unitKey('DLX-KING')}`;
      await assertRejected(second.draftId, second.offer, /expired/i);
      await resetSuppliers();

      // The cache row is fresh but the supplier's own quote validity has passed.
      const third = await preparedDraft();
      await putUnitQuote('DLX-KING', { observedAt: new Date(Date.now() - 120_000).toISOString(),
        expiresAt: new Date(Date.now() - 1_000).toISOString() });
      await assertRejected(third.draftId, third.offer, /expired/i);
      await resetSuppliers();
    });

    await t.test('the property-level Phuket stay is still checked in the same trip', async () => {
      const { draftId, offer } = await preparedDraft();
      await putPhuket(19_000);
      await assertRejected(draftId, offer, superseded);
      await resetSuppliers();
    });

    await t.test('the checked total must equal the payable total the room quote priced', async () => {
      const { draftId } = await preparedDraft();
      const validator = nestApp.get(ThailandComboQuoteValidator);
      const evidence = await snapshotEvidence(draftId);
      const detail = (pattern: RegExp) => (error: { detail?: string }) => pattern.test(error.detail ?? '');
      await validator.assertCurrent(evidence, undefined, { currency: 'EGP', totalMinor: 8_580_000 });
      await assert.rejects(validator.assertCurrent(evidence, undefined, { currency: 'EGP', totalMinor: 8_579_999 }),
        detail(superseded));
      await assert.rejects(validator.assertCurrent({ ...evidence, payable: undefined }),
        detail(/no supplier evidence/i));
    });

    await t.test('without a room quote the stay is property-level, names no catalog room, and still pays', async () => {
      await db!`delete from planner.provider_quote_evidence where provider = 'hotel_unit_rates'`;
      // Public observations of the exact rooms and dates, and a written price for a room with no verified
      // supplier mapping, are evidence only: neither makes a stay bookable as an exact room.
      for (const [unitId, checkIn, checkOut] of [[king.unitId, CHECK_IN, MOVE],
        [fixture.units['deluxe-twin']!.unitId, CHECK_IN, MOVE], [fixture.units['standard-double']!.unitId, MOVE, CHECK_OUT]]) {
        await db!`
          insert into pricing.rate_observations (
            accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
            tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
            check_in, check_out, adults, children, observed_at, displayed_total, mandatory_fee_completeness
          ) values (
            ${unitId}::uuid, current_date, date_trunc('month', current_date)::date, '2a', 'per_stay', 150, 'USD',
            'inclusive', false, 'research_public_observation', 'https://example.test/public-rate', 'exact_unit_stay',
            'Room Only', ${checkIn}, ${checkOut}, 2, 0, now(), 150, 'complete'
          )`;
      }
      const written = unitQuote('PHK-STD', { quoteSource: 'written_quote', supplierPropertyRef: 'MOCK-HTL-HKT',
        checkIn: MOVE, checkOut: CHECK_OUT, totalMinor: 9_000,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
      assert.deepEqual(await recorder.record(written), { outcome: 'rejected', reason: 'unmapped_inventory' });
      await db!`insert into planner.provider_quote_evidence (quote_key, provider, payload, fetched_at, expires_at)
        values (${exactUnitQuoteKey(written)}, 'hotel_unit_rates', ${db!.json(written)}, now(), now() + interval '1 day')`;
      hotelSearches.length = 0;
      const preview = await plan();
      assert.deepEqual(preview.estimate.hotels.map(({ room }: { room: string }) => room),
        ['Room for 2 adults', 'Room for 2 adults']);
      assert.doesNotMatch(JSON.stringify(preview), /Deluxe King Room|Deluxe Twin Room/);
      assert.deepEqual(hotelSearches.sort(), [fixture.bangkok, fixture.phuket].sort());
      assert.equal(preview.estimate.totals.groupTotalMinor, 8_530_000);
      const draftId = await save(preview);
      const evidence = await snapshotEvidence(draftId);
      assert.deepEqual(evidence.hotels.map((hotel: { basis?: string; propertyToken?: string }) =>
        [hotel.basis, hotel.propertyToken]), [[undefined, 'exact-unit-bkk'], [undefined, 'exact-unit-hkt']]);
      const offer = await prepare(draftId);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      const result = await pay(offer.json);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      assert.deepEqual(await ledger(draftId), { bookings: 1, intents: 1, succeeded: 1 });
      await resetSuppliers();
    });

    await t.test('a refreshed trip pays once and a successful payment retry returns its original result', async () => {
      const fresh = await preparedDraft();
      const result = await pay(fresh.offer);
      assert.equal(result.status, 200, JSON.stringify(result.json));
      const reused = await pay(fresh.offer);
      assert.equal(reused.status, 200, JSON.stringify(reused.json));
      assert.equal(reused.json.paymentAttempt.reused, true);
      assert.deepEqual(await ledger(fresh.draftId), { bookings: 1, intents: 1, succeeded: 1 });

      // A paid trip keeps its result even after the price moves and every supplier mapping behind it is revoked.
      assert.ok(paid);
      await putUnitQuote('DLX-KING', { totalMinor: 25_000 });
      await db!`update pricing.supplier_inventory_mappings
        set verification_status = 'rejected', rejected_at = now(), rejection_reason = 'Supplier contract ended'
        where place_id = ${fixture.bangkok}::uuid and mapping_level = 'property' and verification_status = 'verified'`;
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

    assert.equal(serpApiCalls, 0);
  } finally {
    globalThis.fetch = realFetch;
    await app?.close().catch(() => undefined);
    await nestClient?.end?.({ timeout: 1 }).catch(() => undefined);
    await db?.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch(() => undefined);
    await adminSql.end({ timeout: 1 });
  }
});
