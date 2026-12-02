/**
 * Prompt 2 review fixes — disposable Postgres, zero skips when DATABASE_URL is set.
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

test('Prompt 2 pricing offers, monthly profiles, and estimate snapshots', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_pricing_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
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
    const repo = new PricingRepository(db as never);
    const estimates = new EstimateService(repo);

    await client`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('THB', 'Thai Baht', 'بات', 2), ('EGP', 'Egyptian Pound', 'جنيه', 2),
             ('JPY', 'Yen', 'ين', 0)
      on conflict (code) do nothing
    `;
    await client`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `;

    const destId = randomUUID();
    const hotelId = randomUUID();
    const otherHotelId = randomUUID();
    const activityPlaceId = randomUUID();
    const draftHotelId = randomUUID();
    const unitId = randomUUID();
    const draftUnitId = randomUUID();
    const experienceId = randomUUID();
    const otherExperienceId = randomUUID();
    const offerId = randomUUID();
    const stayOfferId = randomUUID();
    const unavailableOfferId = randomUUID();
    const freeOfferId = randomUUID();
    const unknownOfferId = randomUUID();
    const supplierId = randomUUID();

    await client`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, ${'phuket-' + destId.slice(0, 8)}, 'Phuket', 'بوكيت', 'TH', 'draft')
    `;
    await advanceLifecycle(client, 'catalog.destinations', destId);

    await client`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values
        (${hotelId}::uuid, ${destId}::uuid, 'accommodation', ${'katathani-' + hotelId.slice(0, 8)}, 'Katathani', 'كاتاثاني', 'draft'),
        (${otherHotelId}::uuid, ${destId}::uuid, 'accommodation', ${'other-' + otherHotelId.slice(0, 8)}, 'Other Hotel', 'آخر', 'draft'),
        (${activityPlaceId}::uuid, ${destId}::uuid, 'activity', ${'boat-' + activityPlaceId.slice(0, 8)}, 'Island Boat', 'قارب', 'draft'),
        (${draftHotelId}::uuid, ${destId}::uuid, 'accommodation', ${'draft-' + draftHotelId.slice(0, 8)}, 'Draft Hotel', 'مسودة', 'draft')
    `;
    await advanceLifecycle(client, 'catalog.places', hotelId);
    await advanceLifecycle(client, 'catalog.places', otherHotelId);
    await advanceLifecycle(client, 'catalog.places', activityPlaceId);
    // draftHotel stays draft

    await client`
      insert into catalog.accommodation_units (
        id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
      ) values
        (${unitId}::uuid, ${hotelId}::uuid, 'deluxe', 'Deluxe Room', 'ديلوكس', 'room', 3, 2, 1),
        (${randomUUID()}::uuid, ${otherHotelId}::uuid, 'suite', 'Suite', 'جناح', 'whole_unit', 4, 4, 0),
        (${draftUnitId}::uuid, ${draftHotelId}::uuid, 'draft-room', 'Draft Room', 'مسودة', 'room', 2, 2, 0)
    `;

    await client`
      insert into catalog.experiences (
        id, venue_place_id, offering_place_id, slug, name_en, name_ar, lifecycle_status
      ) values
        (${experienceId}::uuid, ${activityPlaceId}::uuid, ${activityPlaceId}::uuid, 'sunset-cruise', 'Sunset Cruise', 'غروب', 'draft'),
        (${otherExperienceId}::uuid, ${activityPlaceId}::uuid, null, 'snorkel', 'Snorkel', 'غطس', 'draft')
    `;
    await advanceLifecycle(client, 'catalog.experiences', experienceId);
    await advanceLifecycle(client, 'catalog.experiences', otherExperienceId);

    await client`
      insert into pricing.suppliers (id, code, name_en)
      values (${supplierId}::uuid, 'phuket-boats', 'Phuket Boats Co')
    `;

    await client`
      insert into pricing.offers (
        id, subject_kind, experience_id, accommodation_unit_id, supplier_id, code, name_en, availability_status
      ) values
        (${offerId}::uuid, 'experience', ${experienceId}::uuid, null, ${supplierId}::uuid, 'standard', 'Standard Cruise', 'available'),
        (${unavailableOfferId}::uuid, 'experience', ${experienceId}::uuid, null, ${supplierId}::uuid, 'sold-out', 'Sold Out', 'unavailable'),
        (${freeOfferId}::uuid, 'experience', ${otherExperienceId}::uuid, null, ${supplierId}::uuid, 'beach-walk', 'Beach Walk', 'available'),
        (${unknownOfferId}::uuid, 'experience', ${otherExperienceId}::uuid, null, ${supplierId}::uuid, 'tbd', 'TBD Tour', 'unknown'),
        (${stayOfferId}::uuid, 'accommodation_unit', null, ${unitId}::uuid, ${supplierId}::uuid, 'deluxe-bar', 'Deluxe BAR', 'available')
    `;

    await assert.rejects(
      () => repo.assertOfferBelongsToExperience(offerId, otherExperienceId),
      (err: unknown) => /does not belong/.test(String((err as { detail?: string }).detail ?? err)),
    );
    await assert.rejects(
      () => repo.assertOfferBelongsToUnit(stayOfferId, draftUnitId),
      (err: unknown) => /does not belong/.test(String((err as { detail?: string }).detail ?? err)),
    );

    // Observations + derive (with cleaning on first version)
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit,
        amount, currency, is_comparable, noncomparable_reason
      ) values
        (${unitId}::uuid, '2026-01-05', '2026-01-01', '2a', 'per_night', 2800, 'THB', true, null),
        (${unitId}::uuid, '2026-01-15', '2026-01-01', '2a', 'per_night', 3000, 'THB', true, null),
        (${unitId}::uuid, '2026-01-25', '2026-01-01', '2a', 'per_night', 3200, 'THB', true, null),
        (${unitId}::uuid, '2026-01-20', '2026-01-01', '2a', 'per_night', 9999, 'THB', false, 'package deal not comparable'),
        (${unitId}::uuid, '2026-02-10', '2026-02-01', '2a', 'per_night', 3500, 'THB', true, null),
        (${unitId}::uuid, '2026-02-20', '2026-02-01', '2a', 'per_night', 3700, 'THB', true, null)
    `;

    const jan1 = await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${unitId}::uuid, '2026-01-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit,
        null, 500, 'THB'
      )
    `;
    assert.equal(Number(jan1[0]!.version_no), 1);
    assert.equal(Number(jan1[0]!.amount_mean), 3000);
    assert.equal(Number(jan1[0]!.mandatory_cleaning_fee), 500);

    // Idempotent rebuild (3 times same day)
    const jan2 = await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${unitId}::uuid, '2026-01-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit,
        null, 500, 'THB'
      )
    `;
    const jan3 = await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${unitId}::uuid, '2026-01-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit,
        null, 500, 'THB'
      )
    `;
    assert.equal(jan1[0]!.id, jan2[0]!.id);
    assert.equal(jan2[0]!.id, jan3[0]!.id);
    assert.equal(Number(jan3[0]!.version_no), 1);

    const feb = await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${unitId}::uuid, '2026-02-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit, null, null, null
      )
    `;
    assert.equal(Number(feb[0]!.sample_count), 2);

    // Changed observations → new same-day revision
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit,
        amount, currency, is_comparable
      ) values (${unitId}::uuid, '2026-01-28', '2026-01-01', '2a', 'per_night', 3400, 'THB', true)
    `;
    const janRev = await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${unitId}::uuid, '2026-01-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit,
        null, 500, 'THB'
      )
    `;
    assert.equal(Number(janRev[0]!.version_no), 2);
    assert.notEqual(janRev[0]!.id, jan1[0]!.id);
    assert.equal(Number(janRev[0]!.amount_max), 3400);

    // In-place amount edit forbidden
    await assert.rejects(
      () =>
        client!`
          update pricing.monthly_accommodation_profiles
          set amount_mean = 9999
          where id = ${janRev[0]!.id}::uuid
        `,
      /immutable/,
    );

    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        verification_status, supplier_cost_amount, supplier_cost_currency, source_evidence
      ) values
        (${offerId}::uuid, 1, 'base', 'adult', 'any', 'per_person', 'supplier_provided', 1500, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified', 1200, 'THB', '{"sheet":"v1"}'::jsonb),
        (${offerId}::uuid, 1, 'base', 'child', 'any', 'per_person', 'supplier_provided', 900, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified', 700, 'THB', '{"sheet":"v1"}'::jsonb),
        (${offerId}::uuid, 1, 'transport', 'group', 'any', 'flat', 'supplier_provided', 800, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified', null, null, null),
        (${offerId}::uuid, 1, 'mandatory_fee', 'group', 'any', 'flat', 'supplier_provided', 200, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified', null, null, null),
        (${freeOfferId}::uuid, 1, 'base', 'adult', 'any', 'per_person', 'explicit_free', 0, 'THB', 'inclusive', '2026-01-01', null, 'manual_verified', null, null, null),
        (${freeOfferId}::uuid, 1, 'base', 'child', 'any', 'per_person', 'explicit_free', 0, 'THB', 'inclusive', '2026-01-01', null, 'manual_verified', null, null, null),
        (${unknownOfferId}::uuid, 1, 'base', 'adult', 'any', 'per_person', 'unknown', null, 'THB', 'unknown', '2026-01-01', null, 'unverified', null, null, null),
        (${stayOfferId}::uuid, 1, 'base', 'unit', '2a', 'per_night', 'supplier_provided', 3100, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified', null, null, null),
        (${stayOfferId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay', 'supplier_provided', 450, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified', null, null, null)
    `;

    // Overlapping insert rejected
    await assert.rejects(
      () =>
        client!`
          insert into pricing.offer_rate_versions (
            offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
            amount_kind, amount, currency, effective_from, effective_until, verification_status
          ) values (
            ${offerId}::uuid, 2, 'base', 'adult', 'any', 'per_person',
            'supplier_provided', 1600, 'THB', '2026-01-15', '2026-02-15', 'manual_verified'
          )
        `,
      /overlap|exclude|conflict|violates/i,
    );

    // Adjacent windows OK: close then open at boundary
    await client`
      update pricing.offer_rate_versions
      set effective_until = '2026-03-01'
      where offer_id = ${offerId}::uuid and party_basis = 'adult' and version_no = 1 and price_component = 'base'
    `;
    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, effective_from, effective_until, verification_status
      ) values (
        ${offerId}::uuid, 2, 'base', 'adult', 'any', 'per_person',
        'supplier_provided', 1600, 'THB', '2026-03-01', null, 'manual_verified'
      )
    `;

    await t.test('REPEATABLE READ concurrent overlapping inserts: one commits', async () => {
      const a = postgres(disposableUrl, { max: 1, connection: { statement_timeout: 10000 } });
      const b = postgres(disposableUrl, { max: 1, connection: { statement_timeout: 10000 } });
      try {
        await client!`
          update pricing.offer_rate_versions
          set effective_until = '2026-07-01'
          where offer_id = ${offerId}::uuid and version_no = 2 and party_basis = 'adult'
            and price_component = 'base'
        `;

        await a.unsafe('begin isolation level repeatable read');
        await b.unsafe('begin isolation level repeatable read');
        await a.unsafe("select set_config('lock_timeout', '3000', true)");
        await b.unsafe("select set_config('lock_timeout', '3000', true)");

        // A inserts first (holds EXCLUDE lock until commit).
        await a`
          insert into pricing.offer_rate_versions (
            offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
            amount_kind, amount, currency, effective_from, verification_status
          ) values (
            ${offerId}::uuid, 90, 'base', 'adult', 'any', 'per_person',
            'supplier_provided', 1700, 'THB', '2026-07-01', 'manual_verified'
          )
        `;

        let bErr: string | null = null;
        const bInsert = b`
          insert into pricing.offer_rate_versions (
            offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
            amount_kind, amount, currency, effective_from, verification_status
          ) values (
            ${offerId}::uuid, 91, 'base', 'adult', 'any', 'per_person',
            'supplier_provided', 1710, 'THB', '2026-07-01', 'manual_verified'
          )
        `.then(
          () => null,
          (e: Error) => String(e.message ?? e),
        );

        // Give B time to block on A's uncommitted exclude entry, then commit A.
        await new Promise((r) => setTimeout(r, 200));
        await a.unsafe('commit');
        bErr = await bInsert;
        try {
          if (!bErr) await b.unsafe('commit');
          else await b.unsafe('rollback');
        } catch (e) {
          bErr = String((e as Error).message ?? e);
          await b.unsafe('rollback').catch(() => undefined);
        }

        const rows = await client!`
          select version_no from pricing.offer_rate_versions
          where offer_id = ${offerId}::uuid and party_basis = 'adult'
            and price_component = 'base' and version_no in (90, 91)
        `;
        assert.equal(
          rows.length,
          1,
          `expected exactly one concurrent winner, got ${rows.length}; b=${bErr}`,
        );
        assert.ok(bErr, 'session B must fail on overlap');
      } finally {
        await a.end({ timeout: 1 }).catch(() => undefined);
        await b.end({ timeout: 1 }).catch(() => undefined);
      }
    });

    // Concurrent fixture cleanup: restore open adult v1 so later asOfLatest estimates
    // still resolve the Prompt 2 commercial amounts (1500/900/800/200).
    await client`
      delete from pricing.offer_rate_versions
      where offer_id = ${offerId}::uuid and version_no in (90, 91)
    `;
    await client`
      delete from pricing.offer_rate_versions
      where offer_id = ${offerId}::uuid and version_no = 2 and party_basis = 'adult'
        and price_component = 'base'
    `;
    await client`
      update pricing.offer_rate_versions
      set effective_until = null
      where offer_id = ${offerId}::uuid and version_no = 1 and party_basis = 'adult'
        and price_component = 'base'
    `;

    await client`
      insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
      values ('THB', 'EGP', 1.45, '2026-01-01', 'staff_approved_sheet')
    `;

    // asOf must be on/after same-day profile revisions (effective_from = current_date)
    // so estimates resolve janRev / later feb revisions rather than closed priors.
    const asOfLatest = new Date().toISOString().slice(0, 10);

    // Snapshot via EstimateService — transport + mandatory fee auto-included
    const snap1 = await estimates.createEstimateSnapshot({
      party: { adults: 2, children: 1 },
      stay: {
        checkIn: '2026-01-30',
        checkOut: '2026-02-02',
        placeId: hotelId,
        accommodationUnitId: unitId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      experiences: [{ experienceId, offerId }],
      asOfDate: asOfLatest,
      displayCurrency: 'THB',
      marketCode: 'EG_OUTBOUND',
    });
    assert.equal(snap1.completeness.isComplete, true);
    assert.ok(snap1.lineItems.some((l) => l.key.endsWith('.transport')));
    assert.ok(snap1.lineItems.some((l) => l.key.includes('mandatory_fee')));
    // nights use janRev mean: (2800+3000+3200+3400)/4 = 3100; feb mean 3600
    // 3100+3100+3600 + cleaning 500 + adults 3000 + child 900 + transport 800 + fee 200
    const expected = (3100 + 3100 + 3600 + 500 + 1500 * 2 + 900 + 800 + 200) * 100;
    assert.equal(snap1.totals.groupSubtotalMinor, expected);
    assert.ok(snap1.rateVersions['stay.month.2026-01-01']);
    assert.equal(
      Number((snap1.rateVersions['stay.month.2026-01-01'] as { amountMean?: number }).amountMean),
      3100,
    );

    // Historical asOf still resolves the closed prior (mean 3000), proving windows work
    const historical = await estimates.calculate({
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-01-30',
        checkOut: '2026-01-31',
        placeId: hotelId,
        accommodationUnitId: unitId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-01-20',
      displayCurrency: 'THB',
      marketCode: 'EG_OUTBOUND',
    });
    assert.equal(
      Number(
        (historical.rateVersions['stay.month.2026-01-01'] as { amountMean?: number }).amountMean,
      ),
      3000,
    );

    // Rate change via new derive preserves prior snapshot totals/basis
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit,
        amount, currency, is_comparable
      ) values (${unitId}::uuid, '2026-02-25', '2026-02-01', '2a', 'per_night', 5000, 'THB', true)
    `;
    const feb2 = await client`
      select * from pricing.derive_sampled_monthly_profile(
        ${unitId}::uuid, '2026-02-01'::date, '2a', 'THB', 'per_night'::pricing.price_unit, null, null, null
      )
    `;
    assert.equal(Number(feb2[0]!.version_no), 2);
    const afterEdit = await estimates.createEstimateSnapshot({
      party: { adults: 2, children: 1 },
      stay: {
        checkIn: '2026-01-30',
        checkOut: '2026-02-02',
        placeId: hotelId,
        accommodationUnitId: unitId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      experiences: [{ experienceId, offerId }],
      asOfDate: asOfLatest,
      displayCurrency: 'THB',
    });
    const preserved = await estimates.getSnapshot(snap1.id);
    assert.deepEqual(preserved.totals, snap1.totals);
    assert.deepEqual(
      preserved.rateVersions['stay.month.2026-02-01'],
      snap1.rateVersions['stay.month.2026-02-01'],
    );
    assert.notEqual(afterEdit.totals.groupSubtotalMinor, snap1.totals.groupSubtotalMinor);

    // Stay offer path through EstimateService
    const stayOfferSnap = await estimates.createEstimateSnapshot({
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-02-01',
        checkOut: '2026-02-03',
        placeId: hotelId,
        accommodationUnitId: unitId,
        offerId: stayOfferId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-02-01',
      displayCurrency: 'THB',
    });
    assert.equal(stayOfferSnap.completeness.isComplete, true);
    assert.equal(stayOfferSnap.selectedInventory.accommodationOfferId, stayOfferId);
    assert.ok(stayOfferSnap.lineItems.some((l) => l.kind === 'cleaning_fee'));

    // Unpublished / draft inventory rejected
    await assert.rejects(
      () =>
        estimates.createEstimateSnapshot({
          party: { adults: 1, children: 0 },
          stay: {
            checkIn: '2026-02-01',
            checkOut: '2026-02-02',
            placeId: draftHotelId,
            accommodationUnitId: draftUnitId,
            occupancyCode: '2a',
            currency: 'THB',
          },
          asOfDate: '2026-02-01',
          displayCurrency: 'THB',
        }),
      (err: unknown) => /not publicly published|inactive/i.test(String((err as { detail?: string }).detail ?? err)),
    );

    await assert.rejects(
      () =>
        estimates.createEstimateSnapshot({
          party: { adults: 1, children: 0 },
          stay: {
            checkIn: '2026-02-01',
            checkOut: '2026-02-02',
            placeId: hotelId,
            accommodationUnitId: unitId,
            occupancyCode: '2a',
            currency: 'THB',
          },
          experiences: [{ experienceId, offerId: unavailableOfferId }],
          asOfDate: '2026-02-01',
          displayCurrency: 'THB',
        }),
      (err: unknown) => /unavailable/.test(String((err as { detail?: string }).detail ?? err)),
    );

    const fxSnap = await estimates.createEstimateSnapshot({
      party: { adults: 1, children: 0 },
      stay: {
        checkIn: '2026-02-01',
        checkOut: '2026-02-02',
        placeId: hotelId,
        accommodationUnitId: unitId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-02-01',
      displayCurrency: 'EGP',
    });
    assert.equal(fxSnap.completeness.isComplete, true);
    assert.ok((fxSnap.rateVersions.fxByCurrency as Record<string, unknown>).THB);

    const quoteTable = await client`
      select 1 as ok from information_schema.tables
      where table_schema = 'trips' and table_name = 'trip_draft_quotes'
    `;
    assert.equal(quoteTable.length, 1);
    const demoRates = await client`
      select 1 as ok from information_schema.tables
      where table_schema = 'catalog' and table_name = 'place_demo_rates'
    `;
    assert.equal(demoRates.length, 0);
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
    await adminSql.end({ timeout: 1 });
  }

  if (primaryError) throw primaryError;
});
