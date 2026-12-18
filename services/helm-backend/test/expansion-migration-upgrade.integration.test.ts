/**
 * Expansion migrations applied over an existing catalog, then reapplied with the seed,
 * on a disposable Postgres database. Synthetic fixtures only. Skips when DATABASE_URL is not set.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const migrationsDir = path.join(repoRoot, 'supabase/migrations');

const EXPANSION_MIGRATIONS = [
  '20261218120000_accommodation_unit_evidence_pricing.sql',
  '20261218130000_accommodation_unit_admin_workflows.sql',
  '20261218140000_exact_unit_public_rate_observations.sql',
  '20261218150000_public_rate_observation_eligibility.sql',
];

const rejectsWith = (pattern: RegExp) => (err: unknown) => {
  const e = err as { message?: string; cause?: { message?: string } };
  assert.match(String(e.cause?.message ?? e.message ?? err), pattern);
  return true;
};

test('expansion migrations upgrade an existing catalog and reapply without changing prices or profiles', { timeout: 300_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const files = listPlainPostgresMigrationFiles(repoRoot);
  for (const f of EXPANSION_MIGRATIONS) assert.ok(files.includes(f), `missing expansion migration ${f}`);
  const before = files.filter((f) => f < EXPANSION_MIGRATIONS[0]!);
  const seedPath = path.join(repoRoot, 'supabase/seed.sql');
  assert.ok(existsSync(seedPath), 'supabase/seed.sql is required');
  const seed = readFileSync(seedPath, 'utf8');

  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_upgrade_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let db: postgres.Sql | undefined;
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

    // The catalog as it was before the expansion, with legacy rows.
    await apply(before);
    await client.unsafe(seed);
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    await client`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict (code) do nothing
    `;
    await client`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('ID', 'Indonesia', 'إندونيسيا', 'USD') on conflict (code) do nothing
    `;
    const destId = randomUUID();
    const placeId = randomUUID();
    const villaId = randomUUID();
    const roomId = randomUUID();
    const offerId = randomUUID();
    const publish = async (table: 'catalog.places' | 'catalog.destinations', id: string) => {
      for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
        await client.unsafe(
          `update ${table}
           set lifecycle_status = $2::catalog.lifecycle_status,
               published_at = case when $2 = 'published' then now() else published_at end
           where id = $1::uuid`,
          [id, status],
        );
      }
    };
    await client`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, ${'qa-upgrade-' + destId.slice(0, 8)}, 'QA Upgrade', 'ترقية', 'ID', 'draft')
    `;
    await publish('catalog.destinations', destId);
    await client`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${placeId}::uuid, ${destId}::uuid, 'accommodation', ${'qa-upgrade-villa-' + placeId.slice(0, 8)}, 'QA Villa', 'فيلا', 'draft')
    `;
    await publish('catalog.places', placeId);
    await client`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children)
      values
        (${villaId}::uuid, ${placeId}::uuid, 'villa', 'Villa', 'فيلا', 'whole_unit', 4, 4, 2),
        (${roomId}::uuid, ${placeId}::uuid, 'legacy-room', 'Legacy Room', 'غرفة', 'room', 2, 2, 0)
    `;
    await client`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
      values (${offerId}::uuid, 'accommodation_unit', ${villaId}::uuid, 'villa-bar', 'Villa BAR', 'available')
    `;
    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from
      ) values (${offerId}::uuid, 1, 'base', 'unit', '4a', 'per_night', 'supplier_provided', 400, 'USD', 'inclusive', '2027-01-01')
    `;
    await client`
      insert into pricing.rate_observations (accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency, is_comparable)
      values
        (${roomId}::uuid, '2027-03-05', '2027-03-01', '2a', 'per_night', 500, 'USD', true),
        (${roomId}::uuid, '2027-03-20', '2027-03-01', '2a', 'per_night', 700, 'USD', true)
    `;
    const deriveRoomProfile = () => client<{ id: string; version_no: number; sample_count: number; amount_mean: string }[]>`
      select id::text, version_no, sample_count, amount_mean::text
      from pricing.derive_sampled_monthly_profile(${roomId}::uuid, '2027-03-01'::date, '2a', 'USD', 'per_night'::pricing.price_unit)
    `;
    const [legacyProfile] = await deriveRoomProfile();
    assert.deepEqual(
      { sample_count: legacyProfile!.sample_count, amount_mean: Number(legacyProfile!.amount_mean) },
      { sample_count: 2, amount_mean: 600 },
    );

    const idDigest = () => client`
      select
        (select md5(string_agg(id::text, ',' order by id)) from catalog.destinations) as destinations,
        (select md5(string_agg(id::text, ',' order by id)) from catalog.places) as places,
        (select md5(string_agg(id::text, ',' order by id)) from catalog.accommodation_units) as units,
        (select md5(string_agg(id::text, ',' order by id)) from pricing.offers) as offers,
        (select md5(string_agg(id::text, ',' order by id)) from pricing.offer_rate_versions) as rate_versions,
        (select md5(string_agg(id::text, ',' order by id)) from pricing.rate_observations) as observations,
        (select md5(string_agg(id::text, ',' order by id)) from pricing.monthly_accommodation_profiles) as profiles
    `;
    const legacyRows = async () => ({
      ids: [...(await idDigest())],
      rates: [...(await client`
        select id::text, version_no, occupancy_code, amount::text, currency, effective_from::text,
               effective_until::text, verification_status
        from pricing.offer_rate_versions where offer_id = ${offerId}::uuid order by id
      `)],
      observations: [...(await client`
        select id::text, amount::text, is_comparable, year_month::text
        from pricing.rate_observations where accommodation_unit_id = ${roomId}::uuid order by id
      `)],
      profiles: [...(await client`
        select id::text, version_no, sample_count, amount_min::text, amount_mean::text, amount_max::text,
               effective_from::text, effective_until::text
        from pricing.monthly_accommodation_profiles where accommodation_unit_id = ${roomId}::uuid order by id
      `)],
    });
    const beforeUpgrade = await legacyRows();

    // Upgrade: the four expansion migrations over existing data.
    await apply(EXPANSION_MIGRATIONS);
    assert.deepEqual(await legacyRows(), beforeUpgrade, 'existing IDs or legacy rows changed during the upgrade');
    const [legacyRate] = await client`select rate_origin from pricing.offer_rate_versions where offer_id = ${offerId}::uuid`;
    assert.equal(legacyRate!.rate_origin, 'legacy');
    const legacyObservationDefaults = await client`
      select distinct observation_scope, rate_access, rate_restriction_status, is_comparable
      from pricing.rate_observations where accommodation_unit_id = ${roomId}::uuid
    `;
    assert.deepEqual([...legacyObservationDefaults].map((r) => ({ ...r })), [
      { observation_scope: 'legacy', rate_access: 'unknown', rate_restriction_status: 'unverified', is_comparable: true },
    ]);

    // After the upgrade: approved and released overrides and a public observation.
    const [approved] = await client<{ id: string }[]>`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${offerId}::uuid, 1, 'base', 'unit', 'whole', 'per_night', 'supplier_provided', 350, 'USD', 'inclusive',
        '2027-07-01', '2027-08-01', 'staff:qa', '2026-12-18', 'manual_verified', 'manual_override', 'Negotiated villa rate', now()
      ) returning id::text
    `;
    const [released] = await client<{ id: string }[]>`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${offerId}::uuid, 1, 'base', 'unit', 'any', 'per_night', 'supplier_provided', 320, 'USD', 'inclusive',
        '2027-09-01', '2027-10-01', 'staff:qa', '2026-12-18', 'manual_verified', 'manual_override', 'Promotional villa rate', now()
      ) returning id::text
    `;
    await client`
      select * from pricing.release_manual_override(${villaId}::uuid, ${offerId}::uuid, ${released!.id}::uuid, 'Promotion ended', ${randomUUID()}::uuid)
    `;
    await client`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at, displayed_total
      ) values (
        ${villaId}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', 1200, 'USD',
        'inclusive', false, 'research_public_observation', 'https://example.test/villa-rate', 'exact_unit_stay', 'Room Only',
        '2027-03-12', '2027-03-15', 2, 0, '2026-12-18T11:00:00Z', 1200
      )
    `;

    const fullState = async () => ({
      ids: [...(await idDigest())],
      rateHistory: [...(await client`
        select to_jsonb(r) as row from pricing.offer_rate_versions r where r.offer_id = ${offerId}::uuid order by r.id
      `)],
      observations: [...(await client`
        select to_jsonb(o) as row from pricing.rate_observations o
        where o.accommodation_unit_id in (${villaId}::uuid, ${roomId}::uuid) order by o.id
      `)],
      profiles: [...(await client`
        select to_jsonb(p) as row from pricing.monthly_accommodation_profiles p
        where p.accommodation_unit_id in (${villaId}::uuid, ${roomId}::uuid) order by p.id
      `)],
    });
    const beforeReapply = await fullState();
    assert.equal(beforeReapply.rateHistory.length, 3);

    // Reapply every migration and the seed.
    await apply(files);
    await client.unsafe(seed);
    assert.deepEqual(await fullState(), beforeReapply, 'rows changed when migrations and seed were reapplied');

    const [approvedRow] = await client`
      select amount::text, effective_from::text, effective_until::text, verification_status, rate_origin, override_reason
      from pricing.offer_rate_versions where id = ${approved!.id}::uuid
    `;
    assert.deepEqual({ ...approvedRow }, {
      amount: '350.000000', effective_from: '2027-07-01', effective_until: '2027-08-01',
      verification_status: 'manual_verified', rate_origin: 'manual_override', override_reason: 'Negotiated villa rate',
    });
    const [releasedRow] = await client`
      select amount::text, effective_from::text, effective_until::text, verification_status, release_reason,
             released_at is not null as released, approved_at is not null as approved
      from pricing.offer_rate_versions where id = ${released!.id}::uuid
    `;
    assert.deepEqual({ ...releasedRow }, {
      amount: '320.000000', effective_from: '2027-09-01', effective_until: '2027-10-01',
      verification_status: 'rejected', release_reason: 'Promotion ended', released: true, approved: true,
    });

    // Protection still applies after the reapply.
    await assert.rejects(
      () => client`update pricing.offer_rate_versions set effective_until = '2027-07-10' where id = ${approved!.id}::uuid`,
      rejectsWith(/is protected/),
    );
    await assert.rejects(
      () => client`delete from pricing.offer_rate_versions where id = ${released!.id}::uuid`,
      rejectsWith(/cannot be deleted/),
    );
    const [automated] = await client`
      select outcome, rate_version_id::text as id
      from pricing.record_offer_rate(
        ${offerId}::uuid, 'automated_observation', 'base', 'unit'::pricing.party_basis, 'whole',
        'per_night'::pricing.price_unit, 'sampled_estimate'::pricing.rate_amount_kind, 290::numeric, 'USD',
        'inclusive'::pricing.tax_inclusion, '2027-07-10'::date, '2027-07-13'::date, 'qa-feed', null, null, null, null
      )
    `;
    assert.deepEqual({ ...automated }, { outcome: 'preserved_manual_override', id: approved!.id });

    // The legacy monthly profile keeps its ID and values; public observations never feed monthly pricing.
    const [rederived] = await deriveRoomProfile();
    assert.deepEqual({ ...rederived }, { ...legacyProfile });
    for (const [month, priceUnit] of [['2026-12-01', 'per_stay'], ['2027-03-01', 'per_stay'], ['2027-03-01', 'per_night']] as const) {
      await assert.rejects(
        client`select * from pricing.derive_sampled_monthly_profile(${villaId}::uuid, ${month}::date, '2a', 'USD', ${priceUnit}::pricing.price_unit)`,
        (error: unknown) => (error as { code?: string }).code === 'P0002',
      );
    }
    const [villaProfiles] = await client`
      select count(*)::int as n from pricing.monthly_accommodation_profiles where accommodation_unit_id = ${villaId}::uuid
    `;
    assert.equal(villaProfiles!.n, 0);
  } catch (err) {
    primaryError = err;
    throw err;
  } finally {
    try {
      await db?.end({ timeout: 1 });
      await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch (cleanupError) {
      if (!primaryError) throw cleanupError;
    } finally {
      await admin.end({ timeout: 1 });
    }
  }
});
