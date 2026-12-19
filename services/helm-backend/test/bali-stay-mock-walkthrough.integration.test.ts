/**
 * Bali stay quote to mock checkout through the planner, pricing, and checkout HTTP paths.
 * Research fixtures (Alaya, Impiana, Alila Seminyak, Villa Berawa) stay unpublished and never
 * price anything. A separate MOCK supplier quote supplies the payable totals.
 * Disposable Postgres database, mock payments, local HTTP only. Skips when DATABASE_URL is not set.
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
const CHECK_IN = '2027-03-12';
const CHECK_OUT = '2027-03-15';
const UBUD_RESEARCH = 'data/research/ubud-pilot-2027-03/proposed-normalized-records.json';
const SEMINYAK_RESEARCH = 'data/research/seminyak-pilot-2027-03/proposed-normalized-records.json';
const HANDOFF = 'data/research/bali-supplier-catalog-handoff-2027-03.json';
const MOCK_SOURCE = 'MOCK supplier quote for the Bali walkthrough; not a real rate';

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

async function publish(client: postgres.Sql, table: 'catalog.places' | 'catalog.destinations', id: string) {
  for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
    await client.unsafe(
      `update ${table}
       set lifecycle_status = $2::catalog.lifecycle_status,
           published_at = case when $2 = 'published' then now() else published_at end
       where id = $1::uuid`,
      [id, status],
    );
  }
}

function rejectsWith(code: string, constraint?: string) {
  return (error: unknown) => {
    const e = error as { code?: string; constraint_name?: string };
    assert.equal(e.code, code, String(error));
    if (constraint) assert.equal(e.constraint_name, constraint);
    return true;
  };
}

test('Bali stay: research stays out of totals; mock quote reaches mock checkout', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_bali_stay_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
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

    // --- Bali geography -------------------------------------------------------------
    const cityId = randomUUID();
    const area = { seminyak: randomUUID(), umalas: randomUUID(), ubud: randomUUID() };
    const dest = { seminyak: randomUUID(), ubud: randomUUID() };
    await db`
      insert into geo.cities (id, country_code, slug, name_en, name_ar)
      values (${cityId}::uuid, 'ID', 'qa-bali', 'QA Bali', 'بالي')
    `;
    await db`
      insert into geo.areas (id, city_id, slug, name_en, name_ar) values
        (${area.seminyak}::uuid, ${cityId}::uuid, 'seminyak', 'Seminyak', 'سمينياك'),
        (${area.umalas}::uuid, ${cityId}::uuid, 'umalas', 'Umalas', 'أومالاس'),
        (${area.ubud}::uuid, ${cityId}::uuid, 'ubud', 'Ubud', 'أوبود')
    `;
    await db`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status) values
        (${dest.seminyak}::uuid, 'seminyak', 'Seminyak', 'سمينياك', 'ID', 'draft'),
        (${dest.ubud}::uuid, 'ubud', 'Ubud', 'أوبود', 'ID', 'draft')
    `;
    await publish(db, 'catalog.destinations', dest.seminyak);
    await publish(db, 'catalog.destinations', dest.ubud);

    // --- Research fixtures: unpublished places, public observations only ----------------
    const research = {
      alaya: randomUUID(), impiana: randomUUID(), alila: randomUUID(),
      alayaDeluxe: randomUUID(), impianaVilla: randomUUID(), alilaTerrace: randomUUID(),
    };
    await db`
      insert into catalog.places (id, destination_id, city_id, area_id, category, slug, name_en, name_ar, lifecycle_status) values
        (${research.alaya}::uuid, ${dest.ubud}::uuid, ${cityId}::uuid, ${area.ubud}::uuid, 'accommodation',
         'qa-research-alaya-resort-ubud', 'Alaya Resort Ubud (research)', 'ألايا', 'draft'),
        (${research.impiana}::uuid, ${dest.seminyak}::uuid, ${cityId}::uuid, ${area.seminyak}::uuid, 'accommodation',
         'qa-research-impiana-seminyak', 'Impiana Private Villas Seminyak (research)', 'إمبيانا', 'draft'),
        (${research.alila}::uuid, ${dest.seminyak}::uuid, ${cityId}::uuid, ${area.seminyak}::uuid, 'accommodation',
         'qa-research-alila-seminyak', 'Alila Seminyak (research)', 'أليلا', 'draft')
    `;
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children) values
        (${research.alayaDeluxe}::uuid, ${research.alaya}::uuid, 'deluxe-room', 'Deluxe Room (King or Twin)', 'غرفة', 'room', 2, 2, 0),
        (${research.impianaVilla}::uuid, ${research.impiana}::uuid, 'one-bedroom-villa', 'One Bedroom Villa', 'فيلا', 'whole_unit', 2, 2, 0),
        (${research.alilaTerrace}::uuid, ${research.alila}::uuid, 'terrace-suite-king', 'Terrace Suite, 1 King Bed', 'جناح', 'room', 2, 2, 0)
    `;
    const insertExactStay = (o: {
      unitId: string; ratePlan: string; subtotal: string; tax: string; total: string; observedAt: string; sourceRef: string;
      restriction?: { status: 'conflict'; statement: string; source: string };
    }) => db<{ id: string }[]>`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_ref, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at,
        displayed_subtotal, tax_and_service_amount, displayed_total, mandatory_fee_completeness,
        rate_restriction_status, rate_restriction_statement, rate_restriction_source_url
      ) values (
        ${o.unitId}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', ${o.total}, 'IDR',
        'inclusive', false, 'research_public_observation', ${o.sourceRef}, 'exact_unit_stay', ${o.ratePlan},
        ${CHECK_IN}, ${CHECK_OUT}, 2, 0, ${o.observedAt}::timestamptz,
        ${o.subtotal}, ${o.tax}, ${o.total}, 'unknown',
        ${o.restriction?.status ?? 'unverified'}, ${o.restriction?.statement ?? null}, ${o.restriction?.source ?? null}
      ) returning id::text
    `;

    // Alaya: two separate plans on the same room stay apart.
    const [alayaP1] = await insertExactStay({
      unitId: research.alayaDeluxe, ratePlan: 'Promotion Rates - Room Only (cancellable, pay later)',
      subtotal: '8155909.09', tax: '1712740.91', total: '9868650', observedAt: '2026-12-18T14:44:00Z',
      sourceRef: `${UBUD_RESEARCH}#AL-L03`,
    });
    const [alayaP2] = await insertExactStay({
      unitId: research.alayaDeluxe, ratePlan: 'Ubud Escape - Room Only (non-cancellable, pay now)',
      subtotal: '6761990.08', tax: '1420017.92', total: '8182008', observedAt: '2026-12-18T14:44:00Z',
      sourceRef: `${UBUD_RESEARCH}#AL-L06`,
    });
    // Impiana: the results page and the cart name different plans for the same price.
    const [impiana] = await insertExactStay({
      unitId: research.impianaVilla, ratePlan: 'Stay minimun 3 nights and enjoy more benefits',
      subtotal: '10242148.76', tax: '2150851.24', total: '12393000', observedAt: '2026-12-18T14:53:00Z',
      sourceRef: `${SEMINYAK_RESEARCH}#IP-L06`,
      restriction: {
        status: 'conflict',
        statement: "Results page plan 'Stay minimun 3 nights and enjoy more benefits'; cart label 'Best Available Rate'",
        source: `${HANDOFF}#impiana-private-villas-seminyak`,
      },
    });

    // Alila: an average nightly price is never an exact stay total.
    await assert.rejects(
      db`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          tax_inclusion, is_comparable, noncomparable_reason, source_ref, observation_scope, rate_plan_name,
          check_in, check_out, adults, children, observed_at, mandatory_fee_completeness
        ) values (
          ${research.alilaTerrace}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_night', 6997320, 'IDR',
          'unknown', false, 'research_public_observation', ${`${SEMINYAK_RESEARCH}#AS-L02`}, 'exact_unit_stay',
          'Standard Rate', ${CHECK_IN}, ${CHECK_OUT}, 2, 0, '2026-12-18T15:12:00Z', 'unknown'
        )
      `,
      rejectsWith('23514', 'rate_observations_exact_stay_complete'),
    );
    const [alilaAverage] = await db<{ id: string }[]>`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_ref, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at, mandatory_fee_completeness
      ) values (
        ${research.alilaTerrace}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_night', 6997320, 'IDR',
        'unknown', false, 'average_nightly_no_stay_total', ${`${SEMINYAK_RESEARCH}#AS-L02`}, 'property_level',
        'Standard Rate', ${CHECK_IN}, ${CHECK_OUT}, 2, 0, '2026-12-18T15:12:00Z', 'unknown'
      ) returning id::text
    `;
    // Villa Berawa: identity unresolved, so no unit and no storable observation.
    await assert.rejects(
      db`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          is_comparable, noncomparable_reason, source_ref, observation_scope
        ) values (
          null, '2026-12-18', '2026-12-01', '2a', 'per_stay', 1, 'IDR',
          false, 'unresolved_property_identity', ${`${HANDOFF}#villa-berawa`}, 'property_level'
        )
      `,
      rejectsWith('23502'),
    );
    const researchUnits = [research.alayaDeluxe, research.impianaVilla, research.alilaTerrace];

    // --- MOCK supplier quote: published mock hotels with supplier-confirmed EGP rates -------
    const mock = {
      garden: randomUUID(), villa: randomUUID(), expired: randomUUID(),
      gardenUnit: randomUUID(), villaUnit: randomUUID(), expiredUnit: randomUUID(),
      gardenOffer: randomUUID(), villaOffer: randomUUID(), expiredOffer: randomUUID(), supplier: randomUUID(),
    };
    await db`
      insert into catalog.places (id, destination_id, city_id, area_id, category, slug, name_en, name_ar, lifecycle_status) values
        (${mock.garden}::uuid, ${dest.seminyak}::uuid, ${cityId}::uuid, ${area.seminyak}::uuid, 'accommodation',
         'qa-mock-seminyak-garden', 'MOCK Seminyak Garden Hotel', 'فندق تجريبي', 'draft'),
        (${mock.villa}::uuid, ${dest.seminyak}::uuid, ${cityId}::uuid, ${area.umalas}::uuid, 'accommodation',
         'qa-mock-umalas-pool-villa', 'MOCK Umalas Pool Villa', 'فيلا تجريبية', 'draft'),
        (${mock.expired}::uuid, ${dest.seminyak}::uuid, ${cityId}::uuid, ${area.seminyak}::uuid, 'accommodation',
         'qa-mock-seminyak-expired', 'MOCK Seminyak Expired Quote Hotel', 'فندق تجريبي', 'draft')
    `;
    for (const id of [mock.garden, mock.villa, mock.expired]) await publish(db, 'catalog.places', id);
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children) values
        (${mock.gardenUnit}::uuid, ${mock.garden}::uuid, 'mock-deluxe', 'MOCK Deluxe', 'غرفة', 'room', 2, 2, 0),
        (${mock.villaUnit}::uuid, ${mock.villa}::uuid, 'mock-pool-villa', 'MOCK Pool Villa', 'فيلا', 'whole_unit', 2, 2, 0),
        (${mock.expiredUnit}::uuid, ${mock.expired}::uuid, 'mock-room', 'MOCK Room', 'غرفة', 'room', 2, 2, 0)
    `;
    await db`
      insert into pricing.suppliers (id, code, name_en)
      values (${mock.supplier}::uuid, ${'qa-mock-bali-' + mock.supplier.slice(0, 6)}, 'MOCK Bali supplier')
    `;
    await db`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, supplier_id, code, name_en, availability_status, is_active) values
        (${mock.gardenOffer}::uuid, 'accommodation_unit', ${mock.gardenUnit}::uuid, ${mock.supplier}::uuid,
         'MOCK-SMK-GARDEN', 'MOCK Seminyak Garden room only', 'available', true),
        (${mock.villaOffer}::uuid, 'accommodation_unit', ${mock.villaUnit}::uuid, ${mock.supplier}::uuid,
         'MOCK-UML-VILLA', 'MOCK Umalas villa room only', 'available', true),
        (${mock.expiredOffer}::uuid, 'accommodation_unit', ${mock.expiredUnit}::uuid, ${mock.supplier}::uuid,
         'MOCK-SMK-EXPIRED', 'MOCK quote that ends before check-out', 'available', true)
    `;
    const mockRate = (offerId: string, amount: number, until: string, sourceRef = MOCK_SOURCE) => db`
      select * from pricing.record_offer_rate(
        ${offerId}::uuid, 'supplier_confirmed', 'base', 'unit'::pricing.party_basis, '2a',
        'per_night'::pricing.price_unit, 'supplier_provided'::pricing.rate_amount_kind, ${amount}::numeric,
        'EGP', 'inclusive'::pricing.tax_inclusion, '2027-01-01'::date, ${until}::date,
        ${sourceRef}, null, '2026-12-19'::date, null, null
      )
    `;
    await mockRate(mock.gardenOffer, 4000, '2027-06-01');
    await mockRate(mock.villaOffer, 5000, '2027-06-01');
    // The supplier quote for this hotel ends after the first night.
    await mockRate(mock.expiredOffer, 3000, '2027-03-13');

    const transferObservation = async (placeId: string, direction: string, totalMinor: number) => {
      const [row] = await db<{ id: string }[]>`
        insert into planner.airport_transfer_observations (
          place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note
        ) values (
          ${placeId}::uuid, 'DPS', ${direction}, '2027-03-12T10:00:00+08:00', 2, 'MOCK sedan', 'per_vehicle_one_way',
          ${totalMinor}, 'EGP', 'mock_supplier_quote', ${MOCK_SOURCE}
        ) returning id::text
      `;
      return row!.id;
    };
    const transferRate = async (areaId: string, placeId: string, totalMinor: number) => {
      for (const direction of ['airport_to_hotel', 'hotel_to_airport']) {
        const observationId = await transferObservation(placeId, direction, totalMinor);
        await db`
          insert into planner.airport_area_transfer_rates (
            area_id, airport, direction, quoted_adults, vehicle, price_basis, total_minor, currency, source_observation_id
          ) values (${areaId}::uuid, 'DPS', ${direction}, 2, 'MOCK sedan', 'per_vehicle_one_way', ${totalMinor}, 'EGP',
            ${observationId}::uuid)
        `;
      }
    };
    await transferRate(area.seminyak, mock.garden, 90_000);
    await transferRate(area.umalas, mock.villa, 120_000);

    // --- Application ---------------------------------------------------------------
    for (const key of ['SERPAPI_KEY', 'HOTEL_LIVE_QUOTE_SERPAPI_KEY', 'SERPAPI_API_KEY']) delete process.env[key];
    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: disposableUrl, LOG_LEVEL: 'error', API_VERSION: 'v1', AI_PROVIDER: 'mock',
      PAYMENT_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', NOTIFY_PROVIDER: 'console',
      PLANNER_DETERMINISTIC_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
      PLANNER_STAY_COMPARISON_ENABLED: 'true', PLANNER_BALI_STAY_MOCK_ENABLED: 'true',
      HOTEL_LIVE_QUOTES_ENABLED: 'false', PLANNER_LIVE_ITINERARY_ENABLED: 'false',
    });
    globalThis.fetch = (input, init) => {
      const target = new URL(input instanceof Request ? input.url : input);
      assert.equal(target.hostname, '127.0.0.1', 'The walkthrough uses local HTTP only');
      return originalFetch(input, init);
    };

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { APP_ENV } = await import('../src/infrastructure/config/env.ts');
    const { EstimateService } = await import('../src/modules/pricing/application/estimate.service.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    const env = nestApp.get(APP_ENV) as { PLANNER_BALI_STAY_MOCK_ENABLED: string };
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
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

    // Research observations: staff-visible, never eligible for a package total.
    const previewRoute = '/admin/planner/stay-comparison/public-observations';
    const party = { checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2, children: 0 };
    const alayaPreview = await call(previewRoute, operator, { ...party, placeId: research.alaya });
    assert.equal(alayaPreview.status, 200, JSON.stringify(alayaPreview.json));
    const alayaItems = new Map<string, Json>((alayaPreview.json.items as Json[]).map((item) => [item.observationId, item]));
    assert.equal(alayaItems.size, 2, 'both Alaya plans stay separate');
    assert.equal(alayaItems.get(alayaP1!.id)!.ratePlanName, 'Promotion Rates - Room Only (cancellable, pay later)');
    assert.equal(Number(alayaItems.get(alayaP1!.id)!.displayedTotal), 9868650);
    assert.equal(alayaItems.get(alayaP2!.id)!.ratePlanName, 'Ubud Escape - Room Only (non-cancellable, pay now)');
    assert.equal(Number(alayaItems.get(alayaP2!.id)!.displayedTotal), 8182008);
    const impianaPreview = await call(previewRoute, operator, { ...party, placeId: research.impiana });
    assert.equal(impianaPreview.status, 200);
    const impianaItem = (impianaPreview.json.items as Json[]).find((item) => item.observationId === impiana!.id)!;
    assert.equal(impianaItem.rateRestrictions.status, 'conflict');
    assert.match(impianaItem.rateRestrictions.statement, /Best Available Rate/);
    assert.ok(impianaItem.rankingExclusions.includes('rate_restrictions_conflict'));
    const alilaPreview = await call(previewRoute, operator, { ...party, placeId: research.alila });
    assert.equal(alilaPreview.status, 200);
    assert.deepEqual(alilaPreview.json.items, [], 'an average nightly price has no stay total to preview');
    assert.ok(alilaAverage);
    for (const item of [...alayaItems.values(), impianaItem]) {
      assert.ok(item.rankingExclusions.includes('mandatory_fees_unknown'));
      assert.equal(item.priceKind, 'public_observation');
      assert.equal(item.supplierConfirmed, false);
      assert.equal(item.bookableAvailability, false);
      assert.equal(item.packageTotalEligible, false);
      assert.equal(item.eligibleForAllInRanking, false);
    }
    const estimates = nestApp.get(EstimateService);
    for (const unitId of researchUnits) {
      await assert.rejects(estimates.calculate({
        party: { adults: 2, children: 0 },
        stay: { checkIn: CHECK_IN, checkOut: CHECK_OUT, placeId: research.alaya, accommodationUnitId: unitId, occupancyCode: '2a', currency: 'IDR' },
        asOfDate: '2026-12-19',
        displayCurrency: 'IDR',
      }));
    }

    // 1. Recommended hotel: lowest complete package of mock stay plus that area's transfers.
    const quoteRoute = '/planner/bali/stay-quote';
    const staffQuoteRoute = '/admin/planner/bali/stay-quote';
    const baseRequest = { destination: 'seminyak', checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2 };
    assert.equal((await call(quoteRoute, null, baseRequest)).status, 401);
    assert.equal((await call(staffQuoteRoute, customer, baseRequest)).status, 403);
    assert.equal((await call(quoteRoute, customer, { ...baseRequest, adults: 3 })).status, 400);
    const recommended = await call(quoteRoute, customer, baseRequest);
    assert.equal(recommended.status, 200, JSON.stringify(recommended.json));
    const traveler = recommended.json;
    assert.equal(traveler.priceSource, 'mock_supplier_quote');
    assert.equal(traveler.mockSupplierQuote, true);
    assert.equal(traveler.publicObservationsIncluded, false);
    assert.equal(traveler.recommendedUnitId, mock.gardenUnit);
    assert.equal(traveler.selectedUnitId, mock.gardenUnit);
    assert.deepEqual(traveler.packageTotal, {
      currency: 'EGP', totalMinor: 1_380_000, upgradeDeltaMinor: 0,
      upgradeAccepted: false, upgradeAcceptanceRequired: false, checkoutAllowed: true,
    });
    assert.equal(traveler.lines, undefined, 'travelers never see cost lines');
    assert.equal(traveler.optionCosts, undefined);
    const options = new Map<string, Json>((traveler.hotelOptions as Json[]).map((option) => [option.unitId, option]));
    assert.deepEqual([...options.keys()].sort(), [mock.gardenUnit, mock.villaUnit, mock.expiredUnit].sort());
    for (const unitId of researchUnits) {
      assert.ok(!options.has(unitId), 'unpublished research never reaches a quote');
      assert.ok(!(traveler.excluded as Json[]).some((row) => row.unitId === unitId));
    }

    // 2. Upgrade delta, and the expired supplier quote stays unselectable.
    assert.equal(options.get(mock.villaUnit)!.upgradeDeltaMinor, 360_000);
    assert.equal(options.get(mock.villaUnit)!.selectable, true);
    assert.equal(options.get(mock.expiredUnit)!.selectable, false);
    assert.equal(options.get(mock.expiredUnit)!.upgradeDeltaMinor, null);

    // Staff see each cost line; the lines sum to the traveler's package total.
    const staffQuote = await call(staffQuoteRoute, operator, baseRequest);
    assert.equal(staffQuote.status, 200, JSON.stringify(staffQuote.json));
    assert.deepEqual(
      (staffQuote.json.lines as Json[]).map(({ key, kind, totalMinor }) => [key, kind, totalMinor]),
      [
        [`stay:${mock.gardenUnit}`, 'accommodation_night', 1_200_000],
        ['transfer:DPS:airport_to_hotel', 'transport', 90_000],
        ['transfer:DPS:hotel_to_airport', 'transport', 90_000],
      ],
    );
    const expiredCost = (staffQuote.json.optionCosts as Json[]).find((row) => row.unitId === mock.expiredUnit)!;
    assert.equal(expiredCost.totalMinor, null);
    assert.ok(expiredCost.missing.includes('stay:missing_rate:2027-03-13'), JSON.stringify(expiredCost));

    // 3. Swap to the Umalas villa: stay and both airport transfers are repriced.
    const swapRequest = { ...baseRequest, selectedUnitId: mock.villaUnit };
    const swapped = await call(quoteRoute, customer, swapRequest);
    assert.equal(swapped.status, 200);
    assert.deepEqual(swapped.json.packageTotal, {
      currency: 'EGP', totalMinor: 1_740_000, upgradeDeltaMinor: 360_000,
      upgradeAccepted: false, upgradeAcceptanceRequired: true, checkoutAllowed: false,
    });
    const staffSwap = await call(staffQuoteRoute, operator, swapRequest);
    const swapLines = staffSwap.json.lines as Json[];
    assert.deepEqual(swapLines.map(({ totalMinor }) => totalMinor), [1_500_000, 120_000, 120_000]);
    assert.ok(swapLines.every((line, i) => i === 0 || line.label.endsWith('umalas')));
    assert.notEqual(swapLines[1]!.reference, (staffQuote.json.lines as Json[])[1]!.reference);
    const accepted = await call(quoteRoute, customer, { ...swapRequest, acceptUpgrade: true });
    assert.equal(accepted.json.packageTotal.checkoutAllowed, true);
    assert.equal(accepted.json.packageTotal.upgradeAccepted, true);

    // 4. Checkout gates: unaccepted upgrade and the expired supplier quote cannot be prepared.
    const saveDraft = async (title: string, request: Json) => {
      const saved = await call('/trips/drafts', customer, { title, constraints: { kind: 'bali_stay_mock_v1', request } });
      assert.equal(saved.status, 201, JSON.stringify(saved.json));
      return saved.json.id as string;
    };
    const prepare = (draftId: string, key: string) =>
      call('/planner/checkout/prepare', customer, { draftId, clientRequestKey: key });
    const unaccepted = await prepare(await saveDraft('Bali unaccepted upgrade', swapRequest), 'bali-unaccepted');
    assert.equal(unaccepted.status, 409, JSON.stringify(unaccepted.json));
    assert.match(JSON.stringify(unaccepted.json), /Accept the hotel upgrade/);
    const expiredDraft = await saveDraft('Bali expired quote', { ...baseRequest, selectedUnitId: mock.expiredUnit });
    const expiredPrepare = await prepare(expiredDraft, 'bali-expired-quote');
    assert.equal(expiredPrepare.status, 409, JSON.stringify(expiredPrepare.json));
    assert.match(JSON.stringify(expiredPrepare.json), /incomplete: .*missing_rate:2027-03-13/);
    assert.equal((await call(`/trips/drafts/${expiredDraft}/quote`, customer, {})).status, 409, 'legacy quote path stays blocked');

    // 5. Save the accepted upgrade with the total the traveler reviewed.
    const draftId = await saveDraft('Bali MOCK villa stay', { ...swapRequest, acceptUpgrade: true, reviewedTotalMinor: 1_740_000 });
    const first = await prepare(draftId, 'bali-first');
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.requiresAcceptance, false);
    assert.equal(first.json.payment.totalMinor, 1_740_000);
    assert.equal(first.json.payment.currency, 'EGP');
    assert.equal(first.json.payment.mockPayment, true);
    assert.equal(first.json.payment.syntheticPricing, true);
    assert.deepEqual(first.json.frozenPreview.priceLines, [], 'traveler checkout hides stay and transfer lines');

    // 6. Quote expiry: an expired checkout offer cannot be paid.
    await db`update bookings.checkout_offers set expires_at = now() - interval '1 minute' where status = 'open'`;
    const expiredPay = await call('/planner/checkout/pay', customer, {
      offerToken: first.json.offerToken, offerFingerprint: first.json.offerFingerprint, clientRequestKey: 'bali-expired-pay',
    });
    assert.equal(expiredPay.status, 409, JSON.stringify(expiredPay.json));
    assert.match(JSON.stringify(expiredPay.json), /expired/i);

    // 7. The supplier changes the villa rate after an offer was prepared: the old offer cannot be paid.
    const second = await prepare(draftId, 'bali-second');
    assert.equal(second.status, 200);
    await mockRate(mock.villaOffer, 5200, '2027-06-01', 'MOCK supplier quote v2 for the Bali walkthrough; not a real rate');
    const stalePay = await call('/planner/checkout/pay', customer, {
      offerToken: second.json.offerToken, offerFingerprint: second.json.offerFingerprint, clientRequestKey: 'bali-stale-pay',
    });
    assert.equal(stalePay.status, 409, JSON.stringify(stalePay.json));
    assert.match(JSON.stringify(stalePay.json), /Supplier prices changed/);
    const ledger = async () => {
      const [row] = await db<{ bookings: number; intents: number; succeeded: number; paid: number }[]>`
        select
          (select count(*)::int from bookings.demo_trip_bookings where draft_id = ${draftId}::uuid) as bookings,
          (select count(*)::int from bookings.payment_intents i join bookings.demo_trip_bookings b on b.id = i.booking_id
            where b.draft_id = ${draftId}::uuid) as intents,
          (select count(*)::int from bookings.payment_intents i join bookings.demo_trip_bookings b on b.id = i.booking_id
            where b.draft_id = ${draftId}::uuid and i.status = 'succeeded') as succeeded,
          (select coalesce(sum(amount_paid_minor), 0)::int from bookings.demo_trip_bookings where draft_id = ${draftId}::uuid) as paid
      `;
      return row!;
    };
    assert.deepEqual(await ledger(), { bookings: 0, intents: 0, succeeded: 0, paid: 0 }, 'a stale price creates no booking or payment');

    // 8. The fresh offer shows the changed total and needs the traveler's acceptance.
    const third = await prepare(draftId, 'bali-third');
    assert.equal(third.status, 200, JSON.stringify(third.json));
    assert.equal(third.json.requiresAcceptance, true);
    assert.equal(third.json.previousTotalMinor, 1_740_000);
    assert.equal(third.json.payment.totalMinor, 1_800_000);
    assert.notEqual(third.json.offerFingerprint, second.json.offerFingerprint);
    const payBody = {
      offerToken: third.json.offerToken, offerFingerprint: third.json.offerFingerprint, clientRequestKey: 'bali-deposit',
    };
    const wrongFingerprint = await call('/planner/checkout/pay', customer, { ...payBody, offerFingerprint: second.json.offerFingerprint });
    assert.equal(wrongFingerprint.status, 409);
    assert.match(JSON.stringify(wrongFingerprint.json), /accept the updated totals/);

    // 9. Accepting the changed total pays the mock deposit.
    const paid = await call('/planner/checkout/pay', customer, payBody);
    assert.equal(paid.status, 200, JSON.stringify(paid.json));
    assert.equal(paid.json.paymentAttempt.status, 'succeeded');
    assert.equal(paid.json.totalMinor, 1_800_000);
    assert.equal(paid.json.amountPaidMinor, third.json.payment.dueNowMinor);
    assert.ok(['deposit_paid', 'paid_in_full'].includes(paid.json.paymentStatus));
    assert.equal(paid.json.canPayBalance, false);
    const bookingId = paid.json.bookingId as string;
    const replay = await call('/planner/checkout/pay', customer, payBody);
    assert.equal(replay.json.bookingId, bookingId);
    assert.equal(replay.json.paymentAttempt.reused, true);
    const sameOfferNewKey = await call('/planner/checkout/pay', customer, { ...payBody, clientRequestKey: 'bali-deposit-retry' });
    assert.equal(sameOfferNewKey.status, 200);
    assert.equal(sameOfferNewKey.json.paymentAttempt.reused, true);
    const fourth = await prepare(draftId, 'bali-fourth');
    assert.equal(fourth.status, 200, JSON.stringify(fourth.json));
    const secondDeposit = await call('/planner/checkout/pay', customer, {
      offerToken: fourth.json.offerToken, offerFingerprint: fourth.json.offerFingerprint, clientRequestKey: 'bali-second-deposit',
    });
    assert.equal(secondDeposit.status, 409, JSON.stringify(secondDeposit.json));
    assert.match(JSON.stringify(secondDeposit.json), /already received its initial payment/);
    assert.deepEqual(await ledger(), { bookings: 1, intents: 1, succeeded: 1, paid: third.json.payment.dueNowMinor },
      'retries never create a second deposit');

    // 10. Travelers see the package total; staff see each cost line.
    const travelerBooking = await call(`/trips/demo-bookings/${bookingId}`, customer);
    assert.equal(travelerBooking.status, 200, JSON.stringify(travelerBooking.json));
    assert.equal(travelerBooking.json.totalMinor, 1_800_000);
    assert.deepEqual(travelerBooking.json.quote.lineItems, []);
    const travelerCheckoutBooking = await call(`/planner/checkout/bookings/${bookingId}`, customer);
    assert.equal(travelerCheckoutBooking.status, 200);
    // Stay and transfer cost amounts that only staff may see, before and after the supplier change.
    const internalAmounts = new Set([1_200_000, 1_500_000, 1_560_000, 90_000, 120_000]);
    const scan = (value: unknown, where: string): void => {
      if (typeof value === 'number') assert.ok(!internalAmounts.has(value), `${where} exposes a cost line amount`);
      if (typeof value === 'string') assert.ok(!/^(stay:|transfer:DPS)/.test(value), `${where} exposes a cost line key`);
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) scan(child, `${where}.${key}`);
      }
    };
    const travelerResponses = {
      recommended, swapped, accepted, first, second, third, fourth, paid, replay, travelerBooking, travelerCheckoutBooking,
    };
    for (const [name, response] of Object.entries(travelerResponses)) scan(response.json, name);
    const staffBooking = await call(`/admin/trips/demo-bookings?id=${bookingId}`, operator);
    assert.equal(staffBooking.status, 200, JSON.stringify(staffBooking.json));
    const booking = staffBooking.json.items[0];
    assert.equal(booking.bookingKind, 'bali_stay_mock');
    assert.equal(booking.mockPayment, true);
    assert.equal(booking.syntheticPricing, true);
    const staffLines = booking.quote.lineItems as Json[];
    assert.deepEqual(staffLines.map(({ key, totalMinor }) => [key, totalMinor]), [
      [`stay:${mock.villaUnit}`, 1_560_000],
      ['transfer:DPS:airport_to_hotel', 120_000],
      ['transfer:DPS:hotel_to_airport', 120_000],
    ]);
    assert.equal(staffLines.reduce((sum, line) => sum + line.totalMinor, 0), booking.totalMinor);
    const services = booking.services as Json[];
    assert.deepEqual(services.map(({ kind }) => kind).sort(), ['stay', 'transfers', 'transfers']);
    assert.ok(services.some(({ details }) => details.label === 'MOCK Umalas Pool Villa · umalas'));

    // No research observation became comparable or priced along the way.
    const [leaked] = await db<{ n: number }[]>`
      select count(*)::int as n from pricing.rate_observations
      where accommodation_unit_id = any(${researchUnits}::uuid[]) and is_comparable
    `;
    assert.equal(leaked!.n, 0);
    const [researchRates] = await db<{ n: number }[]>`
      select count(*)::int as n from pricing.offers where accommodation_unit_id = any(${researchUnits}::uuid[])
    `;
    assert.equal(researchRates!.n, 0);
    const [researchPublished] = await db<{ n: number }[]>`
      select count(*)::int as n from catalog.places
      where id = any(${[research.alaya, research.impiana, research.alila]}::uuid[]) and lifecycle_status <> 'draft'
    `;
    assert.equal(researchPublished!.n, 0);

    // 11. Each gate on its own closes every Bali route and booking creation.
    const balance = () => call(`/planner/checkout/bookings/${bookingId}/pay-balance`, customer, { clientRequestKey: 'bali-balance' });
    assert.equal((await balance()).status, 409, 'balance payment is not offered for Bali bookings');
    const gardenDraft = await saveDraft('Bali gate check', baseRequest);
    const gateOffer = await prepare(gardenDraft, 'bali-gate-offer');
    assert.equal(gateOffer.status, 200, JSON.stringify(gateOffer.json));
    const gateEnv = env as unknown as { PLANNER_BALI_STAY_MOCK_ENABLED: string; NODE_ENV: string; PAYMENT_PROVIDER: string };
    const gates: Array<[keyof typeof gateEnv, string]> = [
      ['PLANNER_BALI_STAY_MOCK_ENABLED', 'false'], ['NODE_ENV', 'production'], ['PAYMENT_PROVIDER', 'paymob'],
    ];
    for (const [name, closed] of gates) {
      const open = gateEnv[name];
      gateEnv[name] = closed;
      try {
        assert.equal((await call(quoteRoute, customer, baseRequest)).status, 404, name);
        assert.equal((await call(staffQuoteRoute, operator, baseRequest)).status, 404, name);
        assert.equal((await prepare(gardenDraft, 'bali-gate-prepare')).status, 404, name);
        assert.equal((await call('/planner/checkout/pay', customer, {
          offerToken: gateOffer.json.offerToken, offerFingerprint: gateOffer.json.offerFingerprint,
          clientRequestKey: 'bali-gate-pay-' + name.toLowerCase(),
        })).status, 404, name);
        assert.equal((await balance()).status, 404, name);
      } finally {
        gateEnv[name] = open;
      }
    }
    const [gateBookings] = await db<{ n: number }[]>`
      select count(*)::int as n from bookings.demo_trip_bookings where draft_id = ${gardenDraft}::uuid
    `;
    assert.equal(gateBookings!.n, 0, 'no booking is created while any gate is closed');
    assert.equal(env.PLANNER_BALI_STAY_MOCK_ENABLED, 'true');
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
