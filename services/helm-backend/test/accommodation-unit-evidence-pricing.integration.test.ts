/**
 * Exact-unit evidence and protected unit pricing on a disposable Postgres database.
 * Synthetic fixtures only. Skips when DATABASE_URL is not set.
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
import { EstimateService } from '../src/modules/pricing/application/estimate.service.ts';
import { StayComparisonService } from '../src/modules/pricing/application/stay-comparison.service.ts';
import { PricingRepository } from '../src/modules/pricing/infrastructure/pricing.repository.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;

async function applyMigrations(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const client = postgres(targetUrl, { max: 1, onnotice() {} });
  try {
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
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

const rejectsWith = (pattern: RegExp) => (err: unknown) => {
  const e = err as { message?: string; cause?: { message?: string } };
  assert.match(String(e.cause?.message ?? e.message ?? err), pattern);
  return true;
};

test('exact-unit evidence, private-pool qualification, and manual price protection', { timeout: 300_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_units_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let client: postgres.Sql | undefined;
  let primaryError: unknown;
  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    await applyMigrations(url.toString());

    client = postgres(url.toString(), { max: 1, onnotice() {} });
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    const repo = new PricingRepository(drizzle(client, { schema }) as never);
    const estimates = new EstimateService(repo);
    const comparisons = new StayComparisonService(repo);

    await client`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2), ('IDR', 'Rupiah', 'روبية', 2)
      on conflict (code) do nothing
    `;
    await client`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('ID', 'Indonesia', 'إندونيسيا', 'IDR')
      on conflict (code) do nothing
    `;

    const destId = randomUUID();
    const resortId = randomUUID();
    const sharedHotelId = randomUUID();
    const leadVillaId = randomUUID();
    const standardRoomId = randomUUID();
    const poolVillaId = randomUUID();
    const sharedRoomId = randomUUID();
    const unverifiedVillaId = randomUUID();

    await client`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, ${'qa-uluwatu-' + destId.slice(0, 8)}, 'QA Uluwatu', 'أولواتو', 'ID', 'draft')
    `;
    await publish(client, 'catalog.destinations', destId);
    await client`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values
        (${resortId}::uuid, ${destId}::uuid, 'accommodation', ${'qa-resort-' + resortId.slice(0, 8)}, 'QA Cliff Resort', 'منتجع', 'draft'),
        (${sharedHotelId}::uuid, ${destId}::uuid, 'accommodation', ${'qa-shared-' + sharedHotelId.slice(0, 8)}, 'QA Shared Pool Hotel', 'فندق', 'draft'),
        (${leadVillaId}::uuid, ${destId}::uuid, 'accommodation', ${'qa-lead-' + leadVillaId.slice(0, 8)}, 'QA Villa Lead', 'فيلا', 'draft')
    `;
    for (const id of [resortId, sharedHotelId, leadVillaId]) await publish(client, 'catalog.places', id);

    await client`
      insert into catalog.accommodation_units (
        id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children, bedrooms
      ) values
        (${standardRoomId}::uuid, ${resortId}::uuid, 'deluxe-room', 'Deluxe Room', 'غرفة', 'room', 2, 2, 0, 1),
        (${poolVillaId}::uuid, ${resortId}::uuid, 'two-bed-pool-villa', 'Two-Bedroom Pool Villa', 'فيلا', 'whole_unit', 4, 4, 2, 2),
        (${sharedRoomId}::uuid, ${sharedHotelId}::uuid, 'garden-room', 'Garden Room', 'غرفة', 'room', 2, 2, 0, 1),
        (${unverifiedVillaId}::uuid, ${leadVillaId}::uuid, 'villa', 'Villa (unit unconfirmed)', 'فيلا', 'whole_unit', 4, 4, 0, null)
    `;

    // Unknown is the default and stays unknown without evidence.
    const [defaults] = await client`
      select pool_access, bedrooms, view_type, included_services
      from catalog.accommodation_units where id = ${unverifiedVillaId}::uuid
    `;
    assert.deepEqual({ ...defaults }, { pool_access: 'unknown', bedrooms: null, view_type: null, included_services: null });

    await assert.rejects(
      () => client!`update catalog.accommodation_units set pool_access = 'private_exclusive' where id = ${unverifiedVillaId}::uuid`,
      rejectsWith(/requires verified pool evidence/),
    );
    await assert.rejects(
      () => client!`
        insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url)
        values (${poolVillaId}::uuid, 'pool_access', '{"poolAccess":"private_exclusive"}', 'verified', 'official_website', 'https://example.test/villa')
      `,
      rejectsWith(/verified_dated/),
    );
    await assert.rejects(
      () => client!`
        insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type)
        values (${poolVillaId}::uuid, 'pool_access', '{"poolAccess":"private_exclusive"}', 'claimed', 'manual_research')
      `,
      rejectsWith(/has_source/),
    );

    const [claimed] = await client<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on)
      values (${unverifiedVillaId}::uuid, 'pool_access', '{"poolAccess":"private_exclusive"}', 'claimed', 'booking_platform', 'https://example.test/listing', '2026-12-18')
      returning id::text
    `;
    await assert.rejects(
      () => client!`update catalog.accommodation_units set pool_access = 'private_exclusive', pool_evidence_id = ${claimed!.id}::uuid where id = ${unverifiedVillaId}::uuid`,
      rejectsWith(/must be verified pool_access evidence/),
    );

    const [propertyPool] = await client<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on, verified_at)
      values (${standardRoomId}::uuid, 'pool_access', '{"poolAccess":"shared_only"}', 'verified', 'official_website', 'https://example.test/resort/pools', '2026-12-18', '2026-12-18')
      returning id::text
    `;
    await assert.rejects(
      () => client!`update catalog.accommodation_units set pool_access = 'shared_only', pool_evidence_id = ${propertyPool!.id}::uuid where id = ${poolVillaId}::uuid`,
      rejectsWith(/must be verified pool_access evidence for this unit/),
    );
    await client`update catalog.accommodation_units set pool_access = 'shared_only', pool_evidence_id = ${propertyPool!.id}::uuid where id = ${standardRoomId}::uuid`;

    const [villaIdentity] = await client<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on, verified_at)
      values (${poolVillaId}::uuid, 'exact_unit_identity', '{"unitName":"Two-Bedroom Pool Villa","bedrooms":2}', 'verified', 'official_website', 'https://example.test/resort/villas/two-bedroom', '2026-12-18', '2026-12-18')
      returning id::text
    `;
    const [villaPool] = await client<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on, verified_at)
      values (${poolVillaId}::uuid, 'pool_access', '{"poolAccess":"private_exclusive","poolDimensions":"unknown"}', 'verified', 'direct_confirmation', 'https://example.test/resort/villas/two-bedroom', '2026-12-18', '2026-12-18')
      returning id::text
    `;
    await client`
      update catalog.accommodation_units
      set pool_access = 'private_exclusive', pool_evidence_id = ${villaPool!.id}::uuid,
          exact_unit_evidence_id = ${villaIdentity!.id}::uuid
      where id = ${poolVillaId}::uuid
    `;
    const [sharedPool] = await client<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on, verified_at)
      values (${sharedRoomId}::uuid, 'pool_access', '{"poolAccess":"shared_only"}', 'verified', 'official_website', 'https://example.test/shared/pool', '2026-12-18', '2026-12-18')
      returning id::text
    `;
    await client`update catalog.accommodation_units set pool_access = 'shared_only', pool_evidence_id = ${sharedPool!.id}::uuid where id = ${sharedRoomId}::uuid`;

    await assert.rejects(
      () => client!`update catalog.accommodation_unit_evidence set evidence_state = 'verified' where id = ${claimed!.id}::uuid`,
      rejectsWith(/append-only/),
    );

    const qualifies = await client`
      select u.slug, pricing.unit_is_verified_private_pool_villa(u.id) as ok
      from catalog.accommodation_units u
      where u.id in (${standardRoomId}::uuid, ${poolVillaId}::uuid, ${sharedRoomId}::uuid, ${unverifiedVillaId}::uuid)
      order by u.slug
    `;
    assert.deepEqual(qualifies.map((row) => [row.slug, row.ok]), [
      ['deluxe-room', false],
      ['garden-room', false],
      ['two-bed-pool-villa', true],
      ['villa', false],
    ]);
    const villaView = await repo.getAccommodationUnit(poolVillaId);
    assert.equal(villaView?.verifiedPrivatePoolVilla, true);
    assert.equal(villaView?.placeId, resortId);
    assert.equal((await repo.getAccommodationUnit(standardRoomId))?.placeId, resortId);

    // Offers on each exact unit.
    const villaOfferId = randomUUID();
    const roomOfferId = randomUUID();
    const sharedOfferId = randomUUID();
    const leadOfferId = randomUUID();
    await client`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
      values
        (${villaOfferId}::uuid, 'accommodation_unit', ${poolVillaId}::uuid, 'villa-bar', 'Pool Villa BAR', 'available'),
        (${roomOfferId}::uuid, 'accommodation_unit', ${standardRoomId}::uuid, 'room-bar', 'Deluxe BAR', 'available'),
        (${sharedOfferId}::uuid, 'accommodation_unit', ${sharedRoomId}::uuid, 'garden-bar', 'Garden BAR', 'available'),
        (${leadOfferId}::uuid, 'accommodation_unit', ${unverifiedVillaId}::uuid, 'lead-bar', 'Villa lead', 'unknown')
    `;

    // Approved manual price for the villa, July 2027.
    const [manual] = await client<{ id: string }[]>`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${villaOfferId}::uuid, 1, 'base', 'unit', 'whole', 'per_night',
        'supplier_provided', 350, 'USD', 'inclusive', '2027-07-01', '2027-08-01',
        'staff:qa', '2026-12-18', 'manual_verified', 'manual_override', 'Negotiated villa rate', now()
      ) returning id::text
    `;
    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, rate_origin
      ) values (
        ${villaOfferId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
        'supplier_provided', 60, 'USD', 'inclusive', '2027-01-01', 'legacy'
      )
    `;
    await assert.rejects(
      () => client!`
        insert into pricing.offer_rate_versions (
          offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
          amount_kind, amount, currency, effective_from, rate_origin
        ) values (${villaOfferId}::uuid, 9, 'base', 'unit', 'other', 'per_night', 'supplier_provided', 1, 'USD', '2027-07-01', 'manual_override')
      `,
      rejectsWith(/manual_override_approved/),
    );

    const rateHistory = () => client!`
      select jsonb_agg(to_jsonb(r) order by r.id) as rows
      from pricing.offer_rate_versions r where r.offer_id = ${villaOfferId}::uuid
    `;
    const before = await rateHistory();

    const writeRate = (origin: string, amount: number | null, from: string, until: string | null) => client!`
      select outcome, rate_version_id::text as id
      from pricing.record_offer_rate(
        ${villaOfferId}::uuid, ${origin}, 'base', 'unit'::pricing.party_basis, 'whole',
        'per_night'::pricing.price_unit,
        ${amount == null ? 'unknown' : 'sampled_estimate'}::pricing.rate_amount_kind,
        ${amount}::numeric, 'USD', 'inclusive'::pricing.tax_inclusion,
        ${from}::date, ${until}::date, 'qa-feed', null, null, null, null
      )
    `;
    const [nullSeed] = await writeRate('research_import', null, '2027-07-01', '2027-08-01');
    assert.deepEqual({ ...nullSeed }, { outcome: 'skipped_null_amount', id: null });
    const [observation] = await writeRate('automated_observation', 290, '2027-07-10', '2027-07-13');
    assert.deepEqual({ ...observation }, { outcome: 'preserved_manual_override', id: manual!.id });
    assert.deepEqual(await rateHistory(), before);

    await assert.rejects(
      () => client!`update pricing.offer_rate_versions set effective_until = '2027-07-10' where id = ${manual!.id}::uuid`,
      rejectsWith(/is protected/),
    );
    await assert.rejects(
      () => client!`delete from pricing.offer_rate_versions where id = ${manual!.id}::uuid`,
      rejectsWith(/cannot be deleted/),
    );
    await assert.rejects(
      () => client!`
        insert into pricing.offer_rate_versions (
          offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
          amount_kind, amount, currency, effective_from, effective_until, rate_origin
        ) values (${villaOfferId}::uuid, 2, 'base', 'unit', 'whole', 'per_night', 'sampled_estimate', 280, 'USD', '2027-07-05', '2027-07-06', 'automated_observation')
      `,
      rejectsWith(/no_overlap/),
    );

    // A newer comparable observation and its sampled profile do not displace the manual price.
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency, tax_inclusion, source_ref
      ) values (${poolVillaId}::uuid, '2027-07-11', '2027-07-01', 'whole', 'per_night', 275, 'USD', 'inclusive', 'qa-feed')
    `;
    await client`
      select pricing.derive_sampled_monthly_profile(${poolVillaId}::uuid, '2027-07-01'::date, 'whole', 'USD', 'per_night'::pricing.price_unit)
    `;
    assert.deepEqual(await rateHistory(), before);

    const selected = await repo.selectOfferRate({ offerId: villaOfferId, onDate: '2027-07-11', occupancyCode: 'whole' });
    assert.equal(selected?.id, manual!.id);
    assert.equal(selected?.amount, 350);
    assert.equal(selected?.rateOrigin, 'manual_override');

    const estimate = await estimates.calculate({
      party: { adults: 4, children: 0 },
      stay: {
        checkIn: '2027-07-10',
        checkOut: '2027-07-13',
        placeId: resortId,
        accommodationUnitId: poolVillaId,
        offerId: villaOfferId,
        occupancyCode: 'whole',
        currency: 'USD',
      },
      asOfDate: '2026-12-18',
      displayCurrency: 'USD',
    });
    const nightLines = estimate.lineItems.filter((line) => line.kind === 'accommodation_night');
    assert.equal(nightLines.length, 3);
    assert.ok(nightLines.every((line) => line.rateVersionRef === manual!.id && line.sourceAmount === '350'));
    assert.equal(estimate.lineItems.filter((line) => line.kind === 'cleaning_fee').length, 1);

    // Non-manual dated writes keep history, keep the later tail, and are idempotent.
    const roomRate = (origin: string, amount: number, from: string, until: string | null, verifiedAt: string | null = null) => client!`
      select outcome, rate_version_id::text as id
      from pricing.record_offer_rate(
        ${roomOfferId}::uuid, ${origin}, 'base', 'unit'::pricing.party_basis, 'any',
        'per_night'::pricing.price_unit,
        ${origin === 'supplier_confirmed' ? 'supplier_provided' : 'sampled_estimate'}::pricing.rate_amount_kind,
        ${amount}::numeric, 'USD', 'inclusive'::pricing.tax_inclusion,
        ${from}::date, ${until}::date, 'qa-feed', null, ${verifiedAt}::date, null, null
      )
    `;
    const [open] = await roomRate('automated_observation', 120, '2027-01-01', null);
    assert.equal(open!.outcome, 'inserted');
    const [repeat] = await roomRate('automated_observation', 120, '2027-01-01', null);
    assert.deepEqual({ ...repeat }, { outcome: 'unchanged', id: open!.id });
    const [peak] = await roomRate('automated_observation', 150, '2027-07-12', '2027-07-13');
    assert.equal(peak!.outcome, 'inserted');
    assert.equal((await repo.selectOfferRate({ offerId: roomOfferId, onDate: '2027-07-11' }))?.amount, 120);
    assert.equal((await repo.selectOfferRate({ offerId: roomOfferId, onDate: '2027-07-12' }))?.amount, 150);
    assert.equal((await repo.selectOfferRate({ offerId: roomOfferId, onDate: '2027-07-20' }))?.amount, 120);
    const [{ count: roomRows }] = await client`select count(*)::int as count from pricing.offer_rate_versions where offer_id = ${roomOfferId}::uuid`;
    assert.equal(roomRows, 3);

    await assert.rejects(
      () => roomRate('supplier_confirmed', 110, '2027-09-01', '2027-09-02', null),
      rejectsWith(/supplier_confirmed_sourced/),
    );
    await client`
      select * from pricing.record_offer_rate(
        ${sharedOfferId}::uuid, 'supplier_confirmed', 'base', 'unit'::pricing.party_basis, 'any',
        'per_night'::pricing.price_unit, 'supplier_provided'::pricing.rate_amount_kind, 100::numeric,
        'USD', 'inclusive'::pricing.tax_inclusion, '2027-07-01'::date, '2027-08-01'::date,
        'supplier:qa-confirmation-1', null, '2026-12-18'::date, null, null
      )
    `;
    await client`
      select * from pricing.record_offer_rate(
        ${leadOfferId}::uuid, 'research_import', 'base', 'unit'::pricing.party_basis, 'any',
        'per_night'::pricing.price_unit, 'sampled_estimate'::pricing.rate_amount_kind, 180::numeric,
        'USD', 'inclusive'::pricing.tax_inclusion, '2027-07-01'::date, '2027-08-01'::date,
        'seed:qa', null, null, null, null
      )
    `;

    const options = [
      { accommodationUnitId: poolVillaId, offerId: villaOfferId, occupancyCode: 'whole' },
      { accommodationUnitId: standardRoomId, offerId: roomOfferId, occupancyCode: 'any' },
      { accommodationUnitId: sharedRoomId, offerId: sharedOfferId, occupancyCode: 'any' },
      { accommodationUnitId: unverifiedVillaId, offerId: leadOfferId, occupancyCode: 'any' },
    ];
    const group = await comparisons.compare({
      party: { adults: 4, children: 0 },
      checkIn: '2027-07-10',
      checkOut: '2027-07-13',
      requireVerifiedPrivatePoolVilla: false,
      options,
    });
    const byUnit = new Map(group.results.map((result) => [result.unitId, result]));
    assert.equal(byUnit.get(poolVillaId)?.totalAmount, '1110.00');
    assert.equal(byUnit.get(poolVillaId)?.unitsNeeded, 1);
    assert.equal(byUnit.get(poolVillaId)?.manualOverrideLines, 3);
    assert.equal(byUnit.get(poolVillaId)?.priceKind, 'estimate');
    assert.equal(byUnit.get(poolVillaId)?.reservable, false);
    assert.equal(byUnit.get(standardRoomId)?.unitsNeeded, 2);
    assert.equal(byUnit.get(standardRoomId)?.totalAmount, '780.00');
    assert.equal(byUnit.get(sharedRoomId)?.totalAmount, '600.00');
    assert.equal(byUnit.get(sharedRoomId)?.priceKind, 'supplier_confirmed');
    assert.equal(byUnit.get(sharedRoomId)?.reservable, true);
    assert.equal(byUnit.get(unverifiedVillaId)?.totalAmount, '540.00');
    assert.equal(byUnit.get(unverifiedVillaId)?.reservable, false);
    assert.deepEqual(group.ranked, [unverifiedVillaId, sharedRoomId, standardRoomId, poolVillaId]);

    const villasOnly = await comparisons.compare({
      party: { adults: 4, children: 0 },
      checkIn: '2027-07-10',
      checkOut: '2027-07-13',
      requireVerifiedPrivatePoolVilla: true,
      options,
    });
    assert.deepEqual(villasOnly.ranked, [poolVillaId]);
    const blocked = new Map(villasOnly.results.map((result) => [result.unitId, result.blockers]));
    assert.ok(blocked.get(standardRoomId)?.includes('room_is_not_a_private_pool_villa'));
    assert.ok(blocked.get(sharedRoomId)?.includes('room_is_not_a_private_pool_villa'));
    assert.ok(blocked.get(unverifiedVillaId)?.includes('not_verified_private_pool_villa'));

    // Release goes through the release function; the row keeps its dates and amount.
    const releasedBy = randomUUID();
    await client.begin(async (tx) => {
      await tx`
        select id from pricing.release_manual_override(
          ${poolVillaId}::uuid, ${villaOfferId}::uuid, ${manual!.id}::uuid, 'Negotiated rate withdrawn', ${releasedBy}::uuid
        )
      `;
      const [inTx] = await tx`select coalesce(current_setting('pricing.manual_override_release', true), '') as value`;
      assert.equal(inTx!.value, 'off');
    });
    const [after] = await client`
      select id::text, amount::text, effective_from::text, effective_until::text, verification_status,
        released_by::text, release_reason
      from pricing.offer_rate_versions where id = ${manual!.id}::uuid
    `;
    assert.deepEqual({ ...after }, {
      id: manual!.id, amount: '350.000000', effective_from: '2027-07-01', effective_until: '2027-08-01',
      verification_status: 'rejected', released_by: releasedBy, release_reason: 'Negotiated rate withdrawn',
    });
    await assert.rejects(
      () => client!`delete from pricing.offer_rate_versions where id = ${manual!.id}::uuid`,
      rejectsWith(/cannot be deleted/),
    );
    const [setting] = await client`select coalesce(current_setting('pricing.manual_override_release', true), '') as value`;
    assert.equal(setting!.value, '');
  } catch (err) {
    primaryError = err;
  } finally {
    if (client) await client.end({ timeout: 1 }).catch(() => undefined);
    await admin
      .unsafe(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, [disposableDb])
      .catch(() => undefined);
    await admin.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await admin.end({ timeout: 1 });
  }
  if (primaryError) throw primaryError;
});
