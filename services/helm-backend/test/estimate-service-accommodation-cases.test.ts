/**
 * EstimateService regressions: charge-date fees, price units, cleaning FX currency.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { PricingRepository } from '../src/modules/pricing/infrastructure/pricing.repository.ts';
import { EstimateService } from '../src/modules/pricing/application/estimate.service.ts';

const databaseUrl = process.env.DATABASE_URL;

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

async function advanceLifecycle(
  client: postgres.Sql,
  table: 'catalog.places' | 'catalog.experiences' | 'catalog.destinations',
  id: string,
) {
  for (const status of [
    'pending_verification',
    'verified',
    'approved',
    'published',
  ] as const) {
    await client.unsafe(
      `update ${table}
       set lifecycle_status = $2::catalog.lifecycle_status,
           published_at = case when $2 = 'published' then now() else published_at end
       where id = $1::uuid`,
      [id, status],
    );
  }
}

test('EstimateService accommodation charge date, price unit, and cleaning FX', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_est_cases_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let client: ReturnType<typeof postgres> | undefined;
  let primaryError: unknown;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    const disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    client = postgres(disposableUrl, { max: 1 });
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    const db = drizzle(client, { schema });
    const estimates = new EstimateService(new PricingRepository(db as never));

    await client`
      insert into pricing.currencies (code, name_en, minor_units)
      values ('THB', 'Thai Baht', 2), ('USD', 'US Dollar', 2), ('EGP', 'Egyptian Pound', 2)
      on conflict (code) do nothing
    `;
    await client`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `;

    const destId = randomUUID();
    const hotelId = randomUUID();
    const unitId = randomUUID();
    const supplierId = randomUUID();
    const nightlyOfferId = randomUUID();
    const stayOfferId = randomUUID();
    const unsupportedOfferId = randomUUID();
    const fxUnitId = randomUUID();

    await client`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, ${'cases-' + destId.slice(0, 8)}, 'Phuket', 'بوكيت', 'TH', 'draft')
    `;
    await advanceLifecycle(client, 'catalog.destinations', destId);

    await client`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${hotelId}::uuid, ${destId}::uuid, 'accommodation', ${'hotel-' + hotelId.slice(0, 8)}, 'Cases Hotel', 'فندق', 'draft')
    `;
    await advanceLifecycle(client, 'catalog.places', hotelId);

    await client`
      insert into catalog.accommodation_units (
        id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
      ) values
        (${unitId}::uuid, ${hotelId}::uuid, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 2, 2, 0),
        (${fxUnitId}::uuid, ${hotelId}::uuid, 'suite', 'Suite', 'جناح', 'room', 2, 2, 0)
    `;

    await client`
      insert into pricing.suppliers (id, code, name_en)
      values (${supplierId}::uuid, 'cases-supplier', 'Cases Supplier')
    `;

    await client`
      insert into pricing.offers (
        id, subject_kind, accommodation_unit_id, supplier_id, code, name_en, availability_status
      ) values
        (${nightlyOfferId}::uuid, 'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid, 'nightly', 'Nightly', 'available'),
        (${stayOfferId}::uuid, 'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid, 'per-stay', 'Per Stay', 'available'),
        (${unsupportedOfferId}::uuid, 'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid, 'per-person', 'Per Person', 'available')
    `;

    // 1) Nightly 1000 THB + cleaning 500 effective only at check-in (future stay, early asOf)
    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        verification_status
      ) values
        (${nightlyOfferId}::uuid, 1, 'base', 'unit', '2a', 'per_night',
         'supplier_provided', 1000, 'THB', 'exclusive', '2026-08-01', null, 'manual_verified'),
        (${nightlyOfferId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
         'supplier_provided', 500, 'THB', 'exclusive', '2026-08-10', null, 'manual_verified'),
        (${stayOfferId}::uuid, 1, 'base', 'unit', '2a', 'per_stay',
         'supplier_provided', 1000, 'THB', 'exclusive', '2026-08-01', null, 'manual_verified'),
        (${unsupportedOfferId}::uuid, 1, 'base', 'unit', '2a', 'per_person',
         'supplier_provided', 1000, 'THB', 'exclusive', '2026-08-01', null, 'manual_verified')
    `;

    const withCleaning = await estimates.createEstimateSnapshot({
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        placeId: hotelId,
        accommodationUnitId: unitId,
        offerId: nightlyOfferId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-07-01',
      displayCurrency: 'THB',
      marketCode: 'EG_OUTBOUND',
    });
    assert.equal(withCleaning.completeness.isComplete, true);
    assert.ok(withCleaning.lineItems.some((l) => l.kind === 'cleaning_fee'));
    // 1000 + 1000 + 500 cleaning = 2500
    assert.equal(withCleaning.totals.groupSubtotalMinor, 250_000);

    // Unknown required cleaning fee → incomplete
    const unknownCleanOffer = randomUUID();
    await client`
      insert into pricing.offers (
        id, subject_kind, accommodation_unit_id, supplier_id, code, name_en, availability_status
      ) values (
        ${unknownCleanOffer}::uuid, 'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid,
        'unk-clean', 'Unknown cleaning', 'available'
      )
    `;
    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, verification_status
      ) values
        (${unknownCleanOffer}::uuid, 1, 'base', 'unit', '2a', 'per_night',
         'supplier_provided', 1000, 'THB', 'exclusive', '2026-08-01', 'manual_verified'),
        (${unknownCleanOffer}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
         'unknown', null, 'THB', 'unknown', '2026-08-10', 'unverified')
    `;
    const incompleteClean = await estimates.calculate({
      party: { adults: 1, children: 0 },
      stay: {
        checkIn: '2026-08-10',
        checkOut: '2026-08-11',
        placeId: hotelId,
        accommodationUnitId: unitId,
        offerId: unknownCleanOffer,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-07-01',
      displayCurrency: 'THB',
    });
    assert.equal(incompleteClean.completeness.isComplete, false);
    assert.ok(
      incompleteClean.completeness.missing.some((m) => /cleaning/i.test(m.message)),
    );

    // 2) Per-stay 1000 for two nights = 1000 (not 2000); per-night exact 2000
    const perStaySnap = await estimates.createEstimateSnapshot({
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        placeId: hotelId,
        accommodationUnitId: unitId,
        offerId: stayOfferId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-07-01',
      displayCurrency: 'THB',
    });
    assert.equal(perStaySnap.completeness.isComplete, true);
    assert.equal(perStaySnap.totals.groupSubtotalMinor, 100_000);

    const perNightOnly = await estimates.createEstimateSnapshot({
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-08-01',
        checkOut: '2026-08-03',
        placeId: hotelId,
        accommodationUnitId: unitId,
        offerId: nightlyOfferId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      // asOf and stay before cleaning effective_from → nights only
      asOfDate: '2026-07-01',
      displayCurrency: 'THB',
    });
    assert.equal(perNightOnly.totals.groupSubtotalMinor, 200_000);
    assert.ok(!perNightOnly.lineItems.some((l) => l.kind === 'cleaning_fee'));

    await assert.rejects(
      () =>
        estimates.createEstimateSnapshot({
          party: { adults: 2, children: 0 },
          stay: {
            checkIn: '2026-08-10',
            checkOut: '2026-08-11',
            placeId: hotelId,
            accommodationUnitId: unitId,
            offerId: unsupportedOfferId,
            occupancyCode: '2a',
            currency: 'THB',
          },
          asOfDate: '2026-07-01',
          displayCurrency: 'THB',
        }),
      (err: unknown) =>
        /Unsupported accommodation price unit/.test(
          String((err as { detail?: string }).detail ?? err),
        ),
    );

    // 3) THB profile + USD cleaning fee uses approved USD→THB FX
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit,
        amount, currency, is_comparable
      ) values
        (${fxUnitId}::uuid, '2026-09-05', '2026-09-01', '2a', 'per_night', 2000, 'THB', true),
        (${fxUnitId}::uuid, '2026-09-15', '2026-09-01', '2a', 'per_night', 2000, 'THB', true)
    `;
    await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${fxUnitId}::uuid, '2026-09-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit,
        null, 15, 'USD'
      )
    `;
    const fxRows = await client`
      insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
      values ('USD', 'THB', 35, '2026-01-01', 'staff_approved_sheet')
      returning id
    `;
    const fxId = String(fxRows[0]!.id);

    const fxSnap = await estimates.createEstimateSnapshot({
      party: { adults: 1, children: 0 },
      stay: {
        checkIn: '2026-09-10',
        checkOut: '2026-09-11',
        placeId: hotelId,
        accommodationUnitId: fxUnitId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: new Date().toISOString().slice(0, 10),
      displayCurrency: 'THB',
    });
    assert.equal(fxSnap.completeness.isComplete, true);
    // 2000 THB + 15 USD * 35 = 2525
    assert.equal(fxSnap.totals.groupSubtotalMinor, 252_500);
    const fxRecord = fxSnap.rateVersions.fxByCurrency as Record<string, { id?: string }>;
    assert.ok(fxRecord.USD);
    assert.equal(fxRecord.USD.id, fxId);
    assert.equal(fxSnap.fxReferenceId, fxId);
    const cleanLine = fxSnap.lineItems.find((l) => l.kind === 'cleaning_fee');
    assert.ok(cleanLine);
    assert.equal(cleanLine!.sourceCurrency, 'USD');
    assert.equal(cleanLine!.totalMinor, 52_500);
  } catch (err) {
    primaryError = err;
  } finally {
    if (client) await client.end({ timeout: 1 }).catch(() => undefined);
    await adminSql
      .unsafe(
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`,
        [disposableDb],
      )
      .catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 1 }).catch(() => undefined);
  }

  if (primaryError) throw primaryError;
});
