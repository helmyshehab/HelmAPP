/**
 * Stored public rate observations through the staff HTTP preview, and their exclusion from
 * monthly profiles, stay comparison, and estimates.
 * Disposable Postgres database with fixtures copied from the Uluwatu research ledger.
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

const RMS_SOURCE_URL = 'https://bookings12.rmscloud.com/Rates/Index/14236/173/?A=2027-03-12&Ad=2&D=2027-03-15';
const RMS_RESOLVED_URL = 'https://ibe12.rmscloud.com/14236/173?A=03/12/2027&D=03/15/2027&Ad=2&execute=true';
const USV_TERMS_URL = 'https://uluwatusurfvillas.com/terms-and-conditions/';
const OBSERVED_AT = '2026-12-18T11:05:18Z';

type Json = Record<string, any>;

async function httpJson(baseUrl: string, route: string, token: string | null, body: unknown) {
  const res = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
}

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

async function publish(client: postgres.Sql, id: string) {
  for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
    await client.unsafe(
      `update catalog.places
       set lifecycle_status = $2::catalog.lifecycle_status,
           published_at = case when $2 = 'published' then now() else published_at end
       where id = $1::uuid`,
      [id, status],
    );
  }
}

function rejectsWithConstraint(constraint: string) {
  return (error: unknown) => {
    const e = error as { code?: string; constraint_name?: string };
    assert.equal(e.code, '23514', String(error));
    assert.equal(e.constraint_name, constraint);
    return true;
  };
}

test('public rate observations: staff preview only, never monthly profiles, stay ranking, or estimates', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_public_obs_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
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
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict (code) do nothing
    `;
    const [phuket] = await db<{ id: string }[]>`
      select id::text from catalog.destinations where slug = 'phuket' and catalog.destination_ancestry_is_public(id)
    `;
    assert.ok(phuket, 'seeded destination');

    const placeId = randomUUID();
    const unit = {
      meru: randomUUID(),
      nila: randomUUID(),
      manis: randomUUID(),
      synthetic: randomUUID(),
      legacy: randomUUID(),
    };
    await db`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${placeId}::uuid, ${phuket.id}::uuid, 'accommodation', 'qa-usv-fixture', 'QA USV Fixture', 'فلل', 'draft')
    `;
    await publish(db, placeId);
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children)
      values
        (${unit.meru}::uuid, ${placeId}::uuid, 'cliff-front-1-meru', 'Cliff Front 1 - Meru', 'فيلا', 'whole_unit', 6, 6, 2),
        (${unit.nila}::uuid, ${placeId}::uuid, 'ocean-view-5-nila', 'Ocean View 5 - Nila', 'فيلا', 'whole_unit', 4, 4, 2),
        (${unit.manis}::uuid, ${placeId}::uuid, 'jungle-view-27-manis', 'Jungle View 27 - Manis', 'فيلا', 'whole_unit', 4, 4, 2),
        (${unit.synthetic}::uuid, ${placeId}::uuid, 'synthetic-complete', 'Synthetic Complete-Fee Villa', 'فيلا', 'whole_unit', 4, 4, 2),
        (${unit.legacy}::uuid, ${placeId}::uuid, 'legacy-sampled', 'Legacy Sampled Villa', 'فيلا', 'whole_unit', 4, 4, 2)
    `;

    const terms = JSON.stringify({
      ratePlanCancellation: {
        status: 'confirmed',
        summary: 'If Reservation cancelled less than 30 days prior to arrival payments are non-refundable',
        sourceUrl: RMS_RESOLVED_URL,
        ratePlanName: 'Villa Only',
      },
      propertyGeneralTerms: {
        status: 'conflict',
        summary: 'All payments non-refundable; 50% deposit more than 1 month ahead, balance charged 30 days before check-in',
        sourceUrl: USV_TERMS_URL,
        ratePlanName: null,
      },
    });
    const extras = JSON.stringify([{ label: 'Breakfast and experiences available separately', amount: null, currency: null }]);
    const insertExact = (o: {
      unitId: string; subtotal: string | null; tax: string | null; total: string;
      fees: 'complete' | 'incomplete' | 'unknown'; ratePlan?: string; source?: string;
      termsJson?: string; extrasJson?: string; availability?: string | null;
    }) => db`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at, resolved_source_url,
        displayed_subtotal, tax_and_service_amount, displayed_total, mandatory_fee_completeness,
        availability_shown, optional_extras, terms
      ) values (
        ${o.unitId}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', ${o.total}, 'USD',
        'inclusive', false, 'research_public_observation', ${o.source ?? RMS_SOURCE_URL}, 'exact_unit_stay',
        ${o.ratePlan ?? 'Villa Only'}, '2027-03-12', '2027-03-15', 2, 0, ${OBSERVED_AT}::timestamptz,
        ${o.source ? null : RMS_RESOLVED_URL},
        ${o.subtotal}, ${o.tax}, ${o.total}, ${o.fees}, ${o.availability === undefined ? 'Only 1 left' : o.availability},
        ${o.extrasJson ?? extras}::text::jsonb, ${o.termsJson ?? terms}::text::jsonb
      ) returning id::text
    `;

    // RMS shows "Additional rates and fees may apply": fee completeness is unknown.
    const [meruObs] = await insertExact({ unitId: unit.meru, subtotal: '2775.00', tax: '582.75', total: '3357.75', fees: 'unknown' });
    const [nilaObs] = await insertExact({ unitId: unit.nila, subtotal: '2250.00', tax: '472.50', total: '2722.50', fees: 'unknown' });
    const [manisObs] = await insertExact({ unitId: unit.manis, subtotal: '1875.00', tax: '393.75', total: '2268.75', fees: 'unknown' });
    // Synthetic only: confirmed fee completeness, used to exercise ranking.
    const [syntheticObs] = await insertExact({
      unitId: unit.synthetic, subtotal: null, tax: null, total: '2000.00', fees: 'complete',
      ratePlan: 'Synthetic Room Only', source: 'https://example.test/synthetic', termsJson: '{}', extrasJson: '[]', availability: null,
    });

    // --- Database boundary ---------------------------------------------------------
    const exactBase = {
      unit: unit.meru, total: '3357.75', comparable: false, reason: 'research_public_observation' as string | null,
      checkIn: '2027-03-12' as string | null, adults: 2 as number | null, observedAt: OBSERVED_AT as string | null,
      source: RMS_SOURCE_URL as string | null, displayed: '3357.75' as string | null, priceUnit: 'per_stay',
    };
    const tryExact = (overrides: Partial<typeof exactBase>) => {
      const o = { ...exactBase, ...overrides };
      return db`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          is_comparable, noncomparable_reason, source_url, observation_scope,
          check_in, check_out, adults, children, observed_at, displayed_total
        ) values (
          ${o.unit}::uuid, '2026-12-18', '2026-12-01', '2a', ${o.priceUnit}::pricing.price_unit, ${o.total}, 'USD',
          ${o.comparable}, ${o.reason}, ${o.source}, 'exact_unit_stay',
          ${o.checkIn}::date, ${o.checkIn ? '2027-03-15' : null}::date, ${o.adults}, ${o.adults == null ? null : 0},
          ${o.observedAt}::timestamptz, ${o.displayed}
        )
      `;
    };
    await assert.rejects(tryExact({ comparable: true, reason: null }), rejectsWithConstraint('rate_observations_public_never_comparable'));
    await assert.rejects(tryExact({ checkIn: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ adults: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ observedAt: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ source: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ displayed: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ priceUnit: 'per_night' }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ total: '1.00' }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(
      db`
        insert into pricing.rate_observations (accommodation_unit_id, observed_on, year_month, occupancy_code, amount, currency, observation_scope)
        values (${unit.meru}::uuid, '2027-03-12', '2027-03-01', '2a', 1119.25, 'USD', 'monthly_median')
      `,
      rejectsWithConstraint('rate_observations_public_never_comparable'),
    );

    // Legacy rows keep their default scope and still feed monthly profiles.
    const legacyRows = await db<{ scope: string }[]>`
      insert into pricing.rate_observations (accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency, is_comparable)
      values
        (${unit.legacy}::uuid, '2027-03-05', '2027-03-01', '2a', 'per_night', 500, 'USD', true),
        (${unit.legacy}::uuid, '2027-03-20', '2027-03-01', '2a', 'per_night', 700, 'USD', true)
      returning observation_scope as scope
    `;
    assert.deepEqual(legacyRows.map((r) => r.scope), ['legacy', 'legacy']);
    const [legacyProfile] = await db<{ sample_count: number; amount_mean: string }[]>`
      select sample_count, amount_mean::text from pricing.derive_sampled_monthly_profile(
        ${unit.legacy}::uuid, '2027-03-01'::date, '2a', 'USD', 'per_night'::pricing.price_unit
      )
    `;
    assert.equal(legacyProfile!.sample_count, 2);
    assert.equal(Number(legacyProfile!.amount_mean), 600);

    // Public observations cannot produce a monthly profile in either the observed or the stay month.
    for (const unitId of [unit.meru, unit.nila, unit.manis, unit.synthetic]) {
      for (const [month, priceUnit] of [['2026-12-01', 'per_stay'], ['2027-03-01', 'per_stay'], ['2027-03-01', 'per_night']] as const) {
        await assert.rejects(
          db`select * from pricing.derive_sampled_monthly_profile(${unitId}::uuid, ${month}::date, '2a', 'USD', ${priceUnit}::pricing.price_unit)`,
          (error: unknown) => (error as { code?: string }).code === 'P0002',
        );
      }
    }
    const [profiles] = await db<{ n: number }[]>`
      select count(*)::int as n from pricing.monthly_accommodation_profiles
      where accommodation_unit_id = any(${[unit.meru, unit.nila, unit.manis, unit.synthetic]}::uuid[])
    `;
    assert.equal(profiles!.n, 0);

    // --- Application ---------------------------------------------------------------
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
    process.env.NOTIFY_PROVIDER = 'console';
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'true';
    process.env.PLANNER_STAY_COMPARISON_ENABLED = 'true';
    process.env.HOTEL_LIVE_QUOTES_ENABLED = 'false';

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
    const env = nestApp.get(APP_ENV) as { PLANNER_STAY_COMPARISON_ENABLED: string };
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });

    const route = '/v1/admin/planner/stay-comparison/public-observations';
    const request = { placeId, checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, children: 0 };

    // Same authorization and feature gate as the staff stay comparison.
    assert.equal((await httpJson(baseUrl, route, null, request)).status, 401);
    assert.equal((await httpJson(baseUrl, route, customer, request)).status, 403);
    assert.equal((await httpJson(baseUrl, route, operator, { ...request, checkOut: '2027-03-12' })).status, 400);
    env.PLANNER_STAY_COMPARISON_ENABLED = 'false';
    assert.equal((await httpJson(baseUrl, route, operator, request)).status, 404);
    env.PLANNER_STAY_COMPARISON_ENABLED = 'true';

    const preview = await httpJson(baseUrl, route, operator, request);
    assert.equal(preview.status, 200, JSON.stringify(preview.json));
    assert.equal(preview.json.priceSource, 'public_rate_observations');
    assert.equal(preview.json.researchOnly, true);
    const items = new Map<string, Json>((preview.json.items as Json[]).map((item) => [item.observationId, item]));
    assert.equal(items.size, 4, 'legacy rows are not shown as stay evidence');

    const expected = [
      [meruObs!.id, 'Cliff Front 1 - Meru', '2775.00', '582.75', '3357.75'],
      [nilaObs!.id, 'Ocean View 5 - Nila', '2250.00', '472.50', '2722.50'],
      [manisObs!.id, 'Jungle View 27 - Manis', '1875.00', '393.75', '2268.75'],
    ] as const;
    for (const [id, name, subtotal, tax, total] of expected) {
      const item = items.get(id)!;
      assert.ok(item, `${name} appears in the staff preview`);
      assert.equal(item.unitName, name);
      assert.equal(item.ratePlanName, 'Villa Only');
      assert.equal(item.currency, 'USD');
      assert.equal(item.displayedSubtotal, subtotal);
      assert.equal(item.taxAndServiceAmount, tax);
      assert.equal(item.displayedTotal, total);
      assert.equal(item.availabilityShown, 'Only 1 left');
      assert.equal(item.observedAt, OBSERVED_AT);
      assert.equal(item.sourceUrl, RMS_SOURCE_URL);
      assert.equal(item.resolvedSourceUrl, RMS_RESOLVED_URL);
      assert.equal(item.mandatoryFeeCompleteness, 'unknown');
      assert.equal(item.priceKind, 'public_observation');
      assert.equal(item.supplierConfirmed, false);
      assert.equal(item.bookableAvailability, false);
      assert.equal(item.packageTotalEligible, false);
      assert.equal(item.eligibleForAllInRanking, false);
      assert.deepEqual(item.rankingExclusions, ['mandatory_fees_unknown']);
      assert.equal(item.terms.ratePlanCancellation.status, 'confirmed');
      assert.equal(item.terms.ratePlanCancellation.ratePlanName, 'Villa Only');
      assert.equal(item.terms.propertyGeneralTerms.status, 'conflict');
      assert.equal(item.terms.propertyGeneralTerms.sourceUrl, USV_TERMS_URL);
      for (const key of ['depositSchedule', 'balanceTiming', 'amendment', 'noShow']) {
        assert.equal(item.terms[key].status, 'pending', key);
      }
      assert.equal(item.optionalExtras[0].includedInDisplayedTotal, false);
    }

    const synthetic = items.get(syntheticObs!.id)!;
    assert.equal(synthetic.eligibleForAllInRanking, true);
    assert.equal(synthetic.supplierConfirmed, false);
    assert.equal(synthetic.packageTotalEligible, false);
    assert.deepEqual(preview.json.rankedObservationIds, [syntheticObs!.id]);
    assert.equal(preview.json.cheapestObservationId, syntheticObs!.id);

    // A different party or different dates leave nothing rankable.
    const otherParty = await httpJson(baseUrl, route, operator, { ...request, adults: 4 });
    assert.equal(otherParty.status, 200);
    assert.deepEqual(otherParty.json.rankedObservationIds, []);
    const otherDates = await httpJson(baseUrl, route, operator, { ...request, checkIn: '2027-03-20', checkOut: '2027-03-23' });
    assert.equal(otherDates.status, 200);
    assert.deepEqual(otherDates.json.rankedObservationIds, []);
    assert.ok((otherDates.json.items as Json[]).every((item) => item.rankingExclusions.includes('mismatched_dates')));

    // Stay comparison: no exact-unit offer exists, so no observation is priced or ranked there.
    const stay = await httpJson(baseUrl, '/v1/admin/planner/stay-comparison', operator, {
      destination: 'phuket', checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, placeId,
    });
    assert.equal(stay.status, 200, JSON.stringify(stay.json));
    assert.deepEqual(stay.json.options, []);
    assert.deepEqual(stay.json.ranked, []);
    for (const id of [unit.meru, unit.nila, unit.manis, unit.synthetic]) {
      assert.ok(
        (stay.json.excluded as Json[]).some((e) => e.unitId === id && e.reason === 'no_exact_unit_offer'),
        JSON.stringify(stay.json.excluded),
      );
    }

    // Estimate isolation: with only public observations stored, every night is unpriced.
    // Any thrown error fails the test.
    const estimates = nestApp.get(EstimateService);
    const nights = ['2027-03-12', '2027-03-13', '2027-03-14'];
    for (const unitId of [unit.meru, unit.nila, unit.manis, unit.synthetic]) {
      const estimate = await estimates.calculate({
        party: { adults: 2, children: 0 },
        stay: { checkIn: '2027-03-12', checkOut: '2027-03-15', placeId, accommodationUnitId: unitId, occupancyCode: '2a', currency: 'USD' },
        asOfDate: '2026-12-18',
        displayCurrency: 'USD',
      });
      assert.equal(estimate.completeness.isComplete, false);
      assert.deepEqual(
        estimate.completeness.missing.map((m) => [m.code, m.field]),
        nights.map((night) => ['missing_month_rate', `stay.night.${night}`]),
      );
      assert.deepEqual(
        estimate.lineItems.map((line) => [line.kind, line.totalMinor]),
        nights.map(() => ['accommodation_night', null]),
      );
      assert.equal(estimate.totals.groupSubtotalMinor, null);
      assert.equal(estimate.totals.groupTotalMinor, null);
    }
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    const cleanupErrors: unknown[] = [];
    await app?.close().catch((error) => cleanupErrors.push(error));
    await nestClient?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await fixture?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch((error) => cleanupErrors.push(error));
    await admin.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    if (!primaryError && cleanupErrors.length > 0) throw cleanupErrors[0];
  }
});
