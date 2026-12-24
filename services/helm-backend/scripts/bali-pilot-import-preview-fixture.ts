/**
 * Builds the disposable identity fixture for the Bali pilot import preview.
 * Writes only to a loopback helm_qa_ database. An existing database is
 * recreated only when it carries this fixture's ownership marker.
 *
 *   node --import tsx scripts/bali-pilot-import-preview-fixture.ts postgres://postgres:postgres@127.0.0.1:<port>/helm_qa_bali_preview
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from '../test/support/plain-postgres-migrations.ts';

export const ALILA_PLACE_ID = '3c4fd516-6f0e-452d-a40c-c523ca0a0e58';
export const ALILA_EXTERNAL_KEY = 'id:uluwatu:alila-villas';
export const ALILA_SEED_ID = 'uluwatu--alila-villas-uluwatu';
export const ALILA_FIXTURE_UNIT_ID = '3c4fd516-0000-4000-8000-000000000001';
export const ALILA_FIXTURE_OFFER_ID = '3c4fd516-0000-4000-8000-000000000002';
export const FIXTURE_OWNERSHIP_MARKER = 'helm:bali-pilot-import-preview-fixture';
const LOCAL_SUPABASE_DB_PORT = '54322';

export function assertDisposableDatabaseUrl(databaseUrl: string): URL {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/helm_qa_[a-z0-9_]+$/.test(url.pathname) ||
      url.port === LOCAL_SUPABASE_DB_PORT) {
    throw new Error('Refusing: requires a disposable loopback helm_qa_ database outside the local Supabase stack.');
  }
  return url;
}

async function main(): Promise<void> {
  const databaseUrl = process.argv[2] ?? process.env.HELM_EXPANSION_IDENTITY_DATABASE_URL;
  if (!databaseUrl) throw new Error('Pass the disposable database URL.');
  const url = assertDisposableDatabaseUrl(databaseUrl);
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const databaseName = url.pathname.slice(1);

  const maintenanceUrl = new URL(url.href);
  maintenanceUrl.pathname = '/postgres';
  const maintenance = postgres(maintenanceUrl.href, { max: 1, onnotice() {} });
  try {
    const existing = await maintenance<{ marker: string | null }[]>`
      select shobj_description(oid, 'pg_database') as marker from pg_database where datname = ${databaseName}`;
    if (existing.length > 0) {
      if (existing[0]?.marker !== FIXTURE_OWNERSHIP_MARKER) {
        throw new Error(`Refusing: database ${databaseName} exists and is not owned by the Bali preview fixture.`);
      }
      await maintenance.unsafe(`drop database ${databaseName}`);
    }
    await maintenance.unsafe(`create database ${databaseName} template template0 encoding 'UTF8' locale 'C'`);
    await maintenance.unsafe(`comment on database ${databaseName} is '${FIXTURE_OWNERSHIP_MARKER}'`);
  } finally {
    await maintenance.end();
  }

  const db = postgres(url.href, { max: 1, onnotice() {} });
  try {
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await db.unsafe(readFileSync(path.join(repoRoot, 'supabase/migrations', file), 'utf8'));
    }
    await db.unsafe(readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8'));

    const destinations: Record<string, string> = {};
    for (const [slug, name, lat, lng] of [
      ['uluwatu', 'Uluwatu', -8.8291, 115.0849],
      ['canggu', 'Canggu', -8.6478, 115.1385],
      ['ubud', 'Ubud', -8.5069, 115.2625],
      ['seminyak', 'Seminyak', -8.6913, 115.1682],
    ] as const) {
      const [row] = await db<{ id: string }[]>`
        insert into catalog.destinations (slug, name_en, name_ar, country_code, timezone, latitude, longitude, lifecycle_status)
        values (${slug}, ${name}, ${name}, 'ID', 'Asia/Makassar', ${lat}, ${lng}, 'draft')
        returning id::text`;
      if (!row) throw new Error(`destination fixture ${slug} not created`);
      destinations[slug] = row.id;
    }
    const uluwatuId = destinations.uluwatu;
    if (!uluwatuId) throw new Error('uluwatu fixture missing');
    await db`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, external_key, lifecycle_status)
      values (${ALILA_PLACE_ID}::uuid, ${uluwatuId}::uuid, 'accommodation', 'alila-villas-uluwatu',
              'Alila Villas Uluwatu', 'Alila Villas Uluwatu', ${ALILA_EXTERNAL_KEY}, 'draft')`;
    await db`
      insert into catalog.intake_identity_mappings (mapping_key, place_id, approved, approved_at, notes)
      values (${ALILA_SEED_ID}, ${ALILA_PLACE_ID}::uuid, true, now(), 'fixture of the user-confirmed Alila property ID')`;
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children, bedrooms)
      values (${ALILA_FIXTURE_UNIT_ID}::uuid, ${ALILA_PLACE_ID}::uuid, 'one-bedroom-pool-villa', 'One-Bedroom Pool Villa',
              'One-Bedroom Pool Villa', 'whole_unit', 2, 2, 0, 1)`;
    await db`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
      values (${ALILA_FIXTURE_OFFER_ID}::uuid, 'accommodation_unit', ${ALILA_FIXTURE_UNIT_ID}::uuid, 'alila-manual',
              'Alila manual fixture', 'available')`;
    await db`
      select * from pricing.approve_manual_override(
        ${ALILA_FIXTURE_UNIT_ID}::uuid, ${ALILA_FIXTURE_OFFER_ID}::uuid, 'base', 'unit'::pricing.party_basis, 'whole',
        'per_night'::pricing.price_unit, 'supplier_provided'::pricing.rate_amount_kind, 9000000, 'IDR',
        'inclusive'::pricing.tax_inclusion, '2027-03-01'::date, '2027-04-01'::date,
        'Fixture manual rate (preservation probe)', '77777777-7777-7777-7777-777777777777'::uuid,
        'fixture:alila-manual', null)`;
  } finally {
    await db.end();
  }
  console.log(`Disposable fixture ready: ${databaseName}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
