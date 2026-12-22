/**
 * Verified supplier inventory mappings and exact-unit quotes on a disposable Postgres database: the migration
 * applied over existing catalog, pricing, and quote cache rows, the mapping import rules, the quote recorder, and a
 * full reapply. Synthetic fixtures only; no supplier is called. Skips when DATABASE_URL is not set.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { createDrizzleClient } from '../src/infrastructure/adapters/drizzle/drizzle.client';
import type { AppEnv } from '../src/infrastructure/config/env';
import { ExactUnitQuoteRecorderService } from '../src/modules/planner/application/exact-unit-quote-recorder.service';
import { exactUnitQuoteKey } from '../src/modules/planner/domain/quotes/exact-unit-quote';
import { PlannerLiveQuoteEvidenceRepository } from '../src/modules/planner/infrastructure/planner-live-quote-evidence.repository';
import { PlannerRepository } from '../src/modules/planner/infrastructure/planner.repository';
import { SupplierMappingImportService } from '../src/modules/pricing/application/supplier-mapping-import.service';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const migrationsDir = path.join(repoRoot, 'supabase/migrations');
const MAPPING_MIGRATION = '20261222120000_supplier_inventory_mappings.sql';
const SUPPLIER = 'qa-bedbank';
const CHECK_IN = '2027-03-12';
const CHECK_OUT = '2027-03-15';

const rejectsWith = (pattern: RegExp) => (err: unknown) => {
  const e = err as { message?: string; cause?: { message?: string } };
  assert.match(String(e.cause?.message ?? e.message ?? err), pattern);
  return true;
};

test('supplier inventory mappings upgrade existing data, bind exact units, and record single-stay quotes', { timeout: 300_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const files = listPlainPostgresMigrationFiles(repoRoot);
  assert.ok(files.includes(MAPPING_MIGRATION), `missing ${MAPPING_MIGRATION}`);
  const before = files.filter((f) => f < MAPPING_MIGRATION);
  const seedPath = path.join(repoRoot, 'supabase/seed.sql');
  assert.ok(existsSync(seedPath), 'supabase/seed.sql is required');
  const seed = readFileSync(seedPath, 'utf8');

  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_mappings_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let db: postgres.Sql | undefined;
  let app: ReturnType<typeof createDrizzleClient> | undefined;
  let primaryError: unknown;
  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    db = postgres(url.toString(), { max: 1, onnotice() {} });
    const client = db;
    const apply = async (list: string[]) => {
      for (const f of list) await client.unsafe(readFileSync(path.join(migrationsDir, f), 'utf8'));
    };

    // Existing catalog, manual rate, public observation, and an old evidence-only room quote.
    await apply(before);
    await client.unsafe(seed);
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    await client`insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict (code) do nothing`;
    await client`insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'USD') on conflict (code) do nothing`;
    await client`insert into pricing.suppliers (code, name_en) values (${SUPPLIER}, 'QA bed bank'), ('qa-direct', 'QA direct')`;
    const [dest] = await client<{ id: string }[]>`
      insert into catalog.destinations (slug, name_en, name_ar, country_code, lifecycle_status)
      values ('qa-mapping-city', 'QA Mapping City', 'مدينة', 'TH', 'draft') returning id::text`;
    const place = async (slug: string) => {
      const [row] = await client<{ id: string }[]>`
        insert into catalog.places (destination_id, category, slug, name_en, name_ar, lifecycle_status)
        values (${dest!.id}::uuid, 'accommodation', ${slug}, ${slug}, ${slug}, 'draft') returning id::text`;
      return row!.id;
    };
    const hotel = await place('qa-hotel-one');
    const otherHotel = await place('qa-hotel-two');
    const unit = async (placeId: string, slug: string, verified: boolean) => {
      const [row] = await client<{ id: string }[]>`
        insert into catalog.accommodation_units (place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults)
        values (${placeId}::uuid, ${slug}, ${slug}, ${slug}, 'room', 2, 2) returning id::text`;
      const [evidence] = await client<{ id: string }[]>`
        insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value,
          evidence_state, source_type, source_ref, retrieved_on, verified_at)
        values (${row!.id}::uuid, 'exact_unit_identity', ${client.json({ unitName: slug })},
          ${verified ? 'verified' : 'claimed'}, 'direct_confirmation', 'qa-hotel-letter', '2026-12-20',
          ${verified ? '2026-12-20' : null})
        returning id::text`;
      if (verified) {
        await client`update catalog.accommodation_units set exact_unit_evidence_id = ${evidence!.id}::uuid
          where id = ${row!.id}::uuid`;
      }
      return { id: row!.id, evidenceId: evidence!.id };
    };
    const king = await unit(hotel, 'king', true);
    const twin = await unit(hotel, 'twin', true);
    const suite = await unit(hotel, 'suite', false);
    const other = await unit(otherHotel, 'other-king', true);
    const offer = async (unitId: string, code: string) => {
      const [row] = await client<{ id: string }[]>`
        insert into pricing.offers (subject_kind, accommodation_unit_id, code, name_en, availability_status)
        values ('accommodation_unit', ${unitId}::uuid, ${code}, ${code}, 'available') returning id::text`;
      return row!.id;
    };
    const kingBar = await offer(king.id, 'bar');
    const kingFlex = await offer(king.id, 'flex');
    const twinBar = await offer(twin.id, 'bar');
    const suiteBar = await offer(suite.id, 'bar');
    const otherBar = await offer(other.id, 'bar');
    const [manualRate] = await client<{ id: string }[]>`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${kingBar}::uuid, 1, 'base', 'unit', '2a', 'per_night', 'supplier_provided', 180, 'USD', 'inclusive',
        '2027-03-01', '2027-04-01', 'staff:qa', '2026-12-20', 'manual_verified', 'manual_override', 'Negotiated rate', now()
      ) returning id::text`;
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at, displayed_total
      ) values (
        ${king.id}::uuid, '2026-12-20', '2026-12-01', '2a', 'per_stay', 600, 'USD',
        'inclusive', false, 'research_public_observation', 'https://example.test/king', 'exact_unit_stay', 'Room Only',
        ${CHECK_IN}, ${CHECK_OUT}, 2, 0, '2026-12-20T09:00:00Z', 600
      )`;
    const legacyKey = 'hotel-unit|qa|HOTEL-1|KING-1|BAR|2027-03-12|2027-03-15|a2|c0|u1|USD';
    await client`
      insert into planner.provider_quote_evidence (quote_key, provider, payload, fetched_at, expires_at)
      values (${legacyKey}, 'hotel_unit_rates', ${client.json({
        contract: 'helm.exact-unit-quote.v1', status: 'priced', supplierUnitRef: 'KING-1', supplierRatePlanRef: 'BAR',
        currency: 'USD', totalMinor: 60_000, mandatoryFeeCompleteness: 'unknown',
      })}, now(), now() + interval '1 day')`;

    const legacyState = async () => ({
      ids: [...(await client`
        select
          (select md5(string_agg(id::text, ',' order by id)) from catalog.places) as places,
          (select md5(string_agg(id::text, ',' order by id)) from catalog.accommodation_units) as units,
          (select md5(string_agg(id::text, ',' order by id)) from catalog.accommodation_unit_evidence) as evidence,
          (select md5(string_agg(id::text, ',' order by id)) from pricing.offers) as offers,
          (select md5(string_agg(id::text, ',' order by id)) from pricing.offer_rate_versions) as rate_versions,
          (select md5(string_agg(id::text, ',' order by id)) from pricing.rate_observations) as observations,
          (select md5(string_agg(id::text, ',' order by id)) from pricing.suppliers) as suppliers`)],
      units: [...(await client`select to_jsonb(u) as row from catalog.accommodation_units u order by id`)],
      rates: [...(await client`select to_jsonb(r) as row from pricing.offer_rate_versions r order by id`)],
      observations: [...(await client`select to_jsonb(o) as row from pricing.rate_observations o order by id`)],
      quoteCache: [...(await client`
        select quote_key, provider, payload from planner.provider_quote_evidence order by quote_key`)],
    });
    const beforeUpgrade = await legacyState();

    // Upgrade: the mapping migration over existing rows changes none of them.
    await apply([MAPPING_MIGRATION]);
    assert.deepEqual(await legacyState(), beforeUpgrade, 'existing rows changed during the upgrade');
    const [check] = await client`select convalidated from pg_constraint
      where conname = 'provider_quote_evidence_unit_quote_payable'`;
    assert.equal(check!.convalidated, false, 'old quote cache rows are left alone');

    app = createDrizzleClient(url.toString());
    const planner = new PlannerRepository(app);
    const evidence = new PlannerLiveQuoteEvidenceRepository(app);
    const mappings = new SupplierMappingImportService(app);
    const recorder = new ExactUnitQuoteRecorderService(planner, evidence, { PAYMENT_PROVIDER: 'mock' } as AppEnv);

    // A supplier ID kept only inside quote evidence binds nothing.
    assert.deepEqual(await planner.listExactUnitBindings([king.id, twin.id, other.id]), []);
    assert.equal(await planner.findExactUnitBinding({ supplier: 'qa', supplierPropertyRef: 'HOTEL-1',
      supplierUnitRef: 'KING-1', supplierRatePlanRef: 'BAR' }), null);

    // Mapping import: claimed first, then verified; a repeat is unchanged.
    const source = { type: 'supplier_api' as const, ref: 'qa-bedbank-content-feed', retrievedOn: '2026-12-22' };
    const batch = (status: 'claimed' | 'verified', overrides: { supplier?: string; properties?: unknown[] } = {}) => ({
      supplier: overrides.supplier ?? SUPPLIER, source,
      properties: overrides.properties ?? [{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [
        { externalId: 'KING-1', unitId: king.id, unitEvidenceId: king.evidenceId, status: 'verified', ratePlans: [
          { externalId: 'BAR', offerId: kingBar, status },
          { externalId: 'FLEX', offerId: kingFlex, status },
        ] },
        { externalId: 'TWIN-1', unitId: twin.id, unitEvidenceId: twin.evidenceId, status: 'verified', ratePlans: [
          { externalId: 'BAR', offerId: twinBar, status },
        ] },
      ] }],
    });
    const outcomes = (result: { rows: Array<{ path: string; outcome: string }> }) =>
      Object.fromEntries(result.rows.map((row) => [row.path, row.outcome]));
    const mappingRows = async () => [...(await client`
      select to_jsonb(m) as row from pricing.supplier_inventory_mappings m order by created_at, id`)];

    const dry = await mappings.importMappings(batch('claimed'), { dryRun: true });
    assert.equal(dry.applied, false);
    assert.ok(dry.rows.every((row) => row.outcome === 'inserted'));
    assert.deepEqual(await mappingRows(), []);

    const claimed = await mappings.importMappings(batch('claimed'));
    assert.equal(claimed.applied, true);
    assert.deepEqual(outcomes(claimed), {
      'HOTEL-1': 'inserted', 'HOTEL-1/KING-1': 'inserted', 'HOTEL-1/KING-1/BAR': 'inserted',
      'HOTEL-1/KING-1/FLEX': 'inserted', 'HOTEL-1/TWIN-1': 'inserted', 'HOTEL-1/TWIN-1/BAR': 'inserted',
    });
    assert.deepEqual(await planner.listExactUnitBindings([king.id]), [], 'claimed rate plans do not bind');

    const verified = await mappings.importMappings(batch('verified'));
    assert.deepEqual(outcomes(verified), {
      'HOTEL-1': 'unchanged', 'HOTEL-1/KING-1': 'unchanged', 'HOTEL-1/KING-1/BAR': 'verified',
      'HOTEL-1/KING-1/FLEX': 'verified', 'HOTEL-1/TWIN-1': 'unchanged', 'HOTEL-1/TWIN-1/BAR': 'verified',
    });
    const settled = await mappingRows();
    const repeat = await mappings.importMappings(batch('verified'));
    assert.ok(repeat.rows.every((row) => row.outcome === 'unchanged'));
    assert.deepEqual(await mappingRows(), settled, 'a repeated import changes nothing');
    assert.equal(settled.length, 6);

    const kingBinding = await planner.findExactUnitBinding({ supplier: SUPPLIER, supplierPropertyRef: 'HOTEL-1',
      supplierUnitRef: 'KING-1', supplierRatePlanRef: 'BAR' });
    assert.deepEqual([kingBinding?.placeId, kingBinding?.unitId, kingBinding?.offerId, kingBinding?.unitName],
      [hotel, king.id, kingBar, 'king']);
    assert.deepEqual((await planner.listExactUnitBindings([king.id, twin.id])).map((b) => b.offerId).sort(),
      [kingBar, kingFlex, twinBar].sort());

    // Unit and rate plan IDs are namespaced to their supplier and parent property.
    const namespaced = await mappings.importMappings(batch('verified', { properties: [
      { externalId: 'HOTEL-2', placeId: otherHotel, status: 'verified', units: [
        { externalId: 'KING-1', unitId: other.id, unitEvidenceId: other.evidenceId, status: 'verified', ratePlans: [
          { externalId: 'BAR', offerId: otherBar, status: 'verified' },
        ] },
      ] },
    ] }));
    assert.ok(namespaced.rows.every((row) => row.outcome === 'inserted'));
    const direct = await mappings.importMappings(batch('verified', { supplier: 'qa-direct' }));
    assert.equal(direct.applied, true, 'another supplier may use the same external IDs for the same records');
    const [otherBinding] = await planner.listExactUnitBindings([other.id]);
    assert.deepEqual([otherBinding?.supplierPropertyRef, otherBinding?.supplierUnitRef], ['HOTEL-2', 'KING-1']);

    // Conflicting, wrong-record, and unproven mappings roll back the whole batch.
    const stable = await mappingRows();
    const rejectedBatch = async (properties: unknown[], expected: Record<string, string>) => {
      const result = await mappings.importMappings(batch('verified', { properties }));
      assert.equal(result.applied, false);
      for (const [rowPath, outcome] of Object.entries(expected)) {
        assert.equal(outcomes(result)[rowPath], outcome, `${rowPath}: ${JSON.stringify(result.rows)}`);
      }
      assert.deepEqual(await mappingRows(), stable, 'a rejected batch writes nothing');
    };
    const verifiedUnit = (externalId: string, u: { id: string; evidenceId: string }, ratePlans: unknown[] = []) =>
      ({ externalId, unitId: u.id, unitEvidenceId: u.evidenceId, status: 'verified', ratePlans });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: otherHotel, status: 'verified', units: [] }],
      { 'HOTEL-1': 'conflict' });
    await rejectedBatch([{ externalId: 'HOTEL-1-NEW', placeId: hotel, status: 'verified', units: [] }],
      { 'HOTEL-1-NEW': 'conflict' });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [verifiedUnit('KING-1', twin)] }],
      { 'HOTEL-1': 'unchanged', 'HOTEL-1/KING-1': 'conflict' });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [verifiedUnit('KING-ALT', king)] }],
      { 'HOTEL-1/KING-ALT': 'conflict' });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [
      verifiedUnit('KING-1', king, [{ externalId: 'BAR', offerId: kingFlex, status: 'verified' }]),
    ] }], { 'HOTEL-1/KING-1/BAR': 'conflict' });
    const stray = await unit(otherHotel, 'stray-room', true);
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [
      verifiedUnit('STRAY-1', stray),
    ] }], { 'HOTEL-1/STRAY-1': 'invalid' });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [
      verifiedUnit('KING-1', king, [{ externalId: 'SUITE-BAR', offerId: suiteBar, status: 'verified' }]),
    ] }], { 'HOTEL-1/KING-1/SUITE-BAR': 'invalid' });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [
      verifiedUnit('SUITE-1', suite, [{ externalId: 'BAR', offerId: suiteBar, status: 'verified' }]),
    ] }], { 'HOTEL-1/SUITE-1': 'invalid', 'HOTEL-1/SUITE-1/BAR': 'invalid' });
    await rejectedBatch([{ externalId: 'HOTEL-1', placeId: hotel, status: 'verified', units: [
      { externalId: 'SUITE-1', unitId: suite.id, status: 'verified', ratePlans: [] },
    ] }], { 'HOTEL-1/SUITE-1': 'invalid' });
    const thirdHotel = await place('qa-hotel-three');
    const thirdRoom = await unit(thirdHotel, 'third-room', true);
    await rejectedBatch([{ externalId: 'HOTEL-3', placeId: thirdHotel, status: 'claimed', units: [
      verifiedUnit('ROOM-1', thirdRoom),
    ] }], { 'HOTEL-3': 'inserted', 'HOTEL-3/ROOM-1': 'invalid' });
    const noDate = await mappings.importMappings({ ...batch('verified'), source: { type: 'supplier_api', ref: 'feed' } });
    assert.equal(noDate.applied, false);
    assert.equal(outcomes(noDate)['HOTEL-1'], 'invalid');

    // Mappings are history: identity is immutable, rows are never deleted, and verification only moves forward.
    const [kingPlanRow] = await client<{ id: string }[]>`
      select id::text from pricing.supplier_inventory_mappings
      where offer_id = ${kingBar}::uuid and supplier_id = (select id from pricing.suppliers where code = ${SUPPLIER})`;
    await assert.rejects(() => client`update pricing.supplier_inventory_mappings set external_id = 'BAR-2'
      where id = ${kingPlanRow!.id}::uuid`, rejectsWith(/immutable/));
    await assert.rejects(() => client`update pricing.supplier_inventory_mappings
      set verification_status = 'claimed', verified_at = null where id = ${kingPlanRow!.id}::uuid`,
    rejectsWith(/can only move/));
    await assert.rejects(() => client`delete from pricing.supplier_inventory_mappings where id = ${kingPlanRow!.id}::uuid`,
      rejectsWith(/kept as history/));
    await assert.rejects(() => client`select * from pricing.record_supplier_mapping(
      ${SUPPLIER}, 'property', 'HOTEL-9', null, ${hotel}::uuid, null, null, 'rejected', 'other', null, 'x', null)`,
    rejectsWith(/claimed or verified/));

    // Quote recorder: a valid quote is stored once under its stay key; everything else is refused.
    const now = Date.now();
    let seq = 0;
    const quote = (overrides: Record<string, unknown> = {}) => ({
      contract: 'helm.exact-unit-quote.v2', status: 'priced', quoteSource: 'supplier_rates', supplier: SUPPLIER,
      supplierQuoteRef: 'QA-Q-' + ++seq, supplierPropertyRef: 'HOTEL-1', supplierUnitRef: 'KING-1',
      supplierRatePlanRef: 'BAR', checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2, children: 0, childAges: [], units: 1,
      currency: 'USD', totalMinor: 61_500, mandatoryFeeCompleteness: 'complete',
      terms: { board: 'Breakfast included', cancellation: 'Free cancellation until 2027-03-05', payment: 'Pay now' },
      observedAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 3_600_000).toISOString(),
      ...overrides,
    });
    const pricingCounts = async () => [...(await client`
      select (select count(*)::int from pricing.offer_rate_versions) as rates,
             (select count(*)::int from pricing.rate_observations) as observations,
             (select count(*)::int from pricing.offers) as offers`)];
    const countsBefore = await pricingCounts();
    const rejection = async (raw: unknown, reason: string, rec = recorder) => {
      const result = await rec.record(raw, now);
      assert.equal(result.outcome, 'rejected', JSON.stringify(result));
      assert.equal(result.outcome === 'rejected' && result.reason, reason);
    };
    await rejection(quote({ mandatoryFeeCompleteness: 'unknown' }), 'mandatory_fees_not_complete');
    await rejection(quote({ mandatoryFeeCompleteness: 'incomplete' }), 'mandatory_fees_not_complete');
    await rejection(quote({ observedAt: new Date(now - 7_200_000).toISOString(),
      expiresAt: new Date(now - 1_000).toISOString() }), 'expired');
    await rejection(quote({ observedAt: new Date(now + 60_000).toISOString() }), 'observed_in_future');
    await rejection(quote({ supplierUnitRef: 'SUITE-1' }), 'unmapped_inventory');
    await rejection(quote({ supplierRatePlanRef: 'NRF' }), 'unmapped_inventory');
    await rejection(quote({ supplierPropertyRef: 'HOTEL-2', supplierUnitRef: 'TWIN-1' }), 'unmapped_inventory');
    await rejection(quote({ contract: 'helm.exact-unit-quote.v1' }), 'invalid_quote');
    await rejection(quote({ children: 1, childAges: [] }), 'invalid_quote');
    const liveRecorder = new ExactUnitQuoteRecorderService(planner, evidence,
      { PAYMENT_PROVIDER: 'live' } as unknown as AppEnv);
    await rejection(quote({ supplier: 'mock' }), 'mock_supplier_outside_mock_payments', liveRecorder);

    const supplierQuote = quote();
    const recorded = await recorder.record(supplierQuote, now);
    assert.deepEqual(recorded, { outcome: 'recorded', evidenceKey: exactUnitQuoteKey(supplierQuote),
      unitId: king.id, offerId: kingBar });
    assert.equal((await recorder.record(supplierQuote, now)).outcome, 'unchanged');

    // A written supplier reply covers its own stay until its own expiry, and never becomes a rate.
    const writtenExpiry = new Date(now + 3 * 86_400_000).toISOString();
    const written = quote({ quoteSource: 'written_quote', supplierUnitRef: 'TWIN-1', expiresAt: writtenExpiry });
    const writtenResult = await recorder.record(written, now);
    assert.equal(writtenResult.outcome, 'recorded');
    const [writtenRow] = await client`select expires_at = ${writtenExpiry}::timestamptz as exact
      from planner.provider_quote_evidence where quote_key = ${exactUnitQuoteKey(written)}`;
    assert.equal(writtenRow!.exact, true);
    for (const otherStay of [
      { ...written, checkIn: '2027-03-13' }, { ...written, adults: 1 }, { ...written, supplierRatePlanRef: 'FLEX' },
    ]) {
      assert.equal(await evidence.getFreshEvidence(exactUnitQuoteKey(otherStay)), null);
    }
    assert.deepEqual(await pricingCounts(), countsBefore, 'quotes write no offers, rate versions, or observations');
    const [stored] = await client`select count(*)::int as n from planner.provider_quote_evidence
      where provider = 'hotel_unit_rates' and quote_key like 'hotel-unit|qa-bedbank|%'`;
    assert.equal(stored!.n, 2);

    // The public observation for the same room and dates never stands in for a supplier quote.
    const observedStay = quote({ supplierUnitRef: 'KING-1', supplierRatePlanRef: 'FLEX' });
    assert.equal(await evidence.getFreshEvidence(exactUnitQuoteKey(observedStay)), null);

    // The quote cache refuses payable room quotes that are not v2 or not fee-complete, including the old row.
    const badRow = (payload: Record<string, unknown>) => client`
      insert into planner.provider_quote_evidence (quote_key, provider, payload, fetched_at, expires_at)
      values (${'qa-bad-' + randomUUID()}, 'hotel_unit_rates', ${client.json(payload as never)}, now(), now() + interval '1 hour')`;
    await assert.rejects(() => badRow({ ...supplierQuote, contract: 'helm.exact-unit-quote.v1' }),
      rejectsWith(/provider_quote_evidence_unit_quote_payable/));
    await assert.rejects(() => badRow({ ...supplierQuote, mandatoryFeeCompleteness: 'unknown' }),
      rejectsWith(/provider_quote_evidence_unit_quote_payable/));
    await assert.rejects(() => badRow({ ...supplierQuote, supplierUnitRef: ' ' }),
      rejectsWith(/provider_quote_evidence_unit_quote_payable/));
    await assert.rejects(() => client`update planner.provider_quote_evidence set expires_at = now() + interval '2 days'
      where quote_key = ${legacyKey}`, rejectsWith(/provider_quote_evidence_unit_quote_payable/));

    // A rejected rate plan mapping stops binding; a corrected import is a new mapping record.
    await client`update pricing.supplier_inventory_mappings
      set verification_status = 'rejected', rejected_at = now(), rejection_reason = 'Plan code retired'
      where id = ${kingPlanRow!.id}::uuid`;
    await rejection(quote({ totalMinor: 62_000 }), 'unmapped_inventory');
    await assert.rejects(() => client`update pricing.supplier_inventory_mappings
      set verification_status = 'verified' where id = ${kingPlanRow!.id}::uuid`, rejectsWith(/can only move/));
    const corrected = await mappings.importMappings(batch('verified'));
    assert.equal(outcomes(corrected)['HOTEL-1/KING-1/BAR'], 'inserted');
    const rebound = await planner.findExactUnitBinding(supplierQuote);
    assert.ok(rebound && rebound.mappingIds.ratePlan !== kingPlanRow!.id);

    // Rejecting a property rejects its rooms and plans, so the corrected chain can be imported again.
    const hotelTwoChain = () => client<{ level: string; status: string; reason: string | null }[]>`
      select m.mapping_level as level, m.verification_status as status, m.rejection_reason as reason
      from pricing.supplier_inventory_mappings m
      where m.supplier_id = (select id from pricing.suppliers where code = ${SUPPLIER}) and m.place_id = ${otherHotel}::uuid
      order by array_position(array['property', 'unit', 'rate_plan'], m.mapping_level)`;
    await client`update pricing.supplier_inventory_mappings
      set verification_status = 'rejected', rejected_at = now(), rejection_reason = 'Wrong property'
      where place_id = ${otherHotel}::uuid and mapping_level = 'property'
        and supplier_id = (select id from pricing.suppliers where code = ${SUPPLIER})`;
    assert.deepEqual([...(await hotelTwoChain())].map((row) => ({ ...row })), [
      { level: 'property', status: 'rejected', reason: 'Wrong property' },
      { level: 'unit', status: 'rejected', reason: 'Parent mapping rejected: Wrong property' },
      { level: 'rate_plan', status: 'rejected', reason: 'Parent mapping rejected: Wrong property' },
    ]);
    assert.deepEqual(await planner.listExactUnitBindings([other.id]), []);
    const remapped = await mappings.importMappings(batch('verified', { properties: [
      { externalId: 'HOTEL-2B', placeId: otherHotel, status: 'verified', units: [
        { externalId: 'KING-1', unitId: other.id, unitEvidenceId: other.evidenceId, status: 'verified', ratePlans: [
          { externalId: 'BAR', offerId: otherBar, status: 'verified' },
        ] },
      ] },
    ] }));
    assert.ok(remapped.rows.every((row) => row.outcome === 'inserted'), JSON.stringify(remapped.rows));
    assert.equal((await planner.listExactUnitBindings([other.id]))[0]?.supplierPropertyRef, 'HOTEL-2B');

    // Reapply every migration and the seed: mappings, manual rate, and existing rows stay as they are.
    const fullState = async () => ({ legacy: await legacyState(), mappings: await mappingRows() });
    const beforeReapply = await fullState();
    await apply(files);
    await client.unsafe(seed);
    assert.deepEqual(await fullState(), beforeReapply, 'rows changed when migrations and seed were reapplied');
    const [manual] = await client`select amount::text, verification_status, rate_origin, override_reason
      from pricing.offer_rate_versions where id = ${manualRate!.id}::uuid`;
    assert.deepEqual({ ...manual }, { amount: '180.000000', verification_status: 'manual_verified',
      rate_origin: 'manual_override', override_reason: 'Negotiated rate' });
  } catch (err) {
    primaryError = err;
    throw err;
  } finally {
    try {
      await (app as unknown as { $client?: postgres.Sql } | undefined)?.$client?.end({ timeout: 1 });
      await db?.end({ timeout: 1 });
      await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch (cleanupError) {
      if (!primaryError) throw cleanupError;
    } finally {
      await admin.end({ timeout: 1 });
    }
  }
});
