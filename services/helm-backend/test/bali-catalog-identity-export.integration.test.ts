/**
 * Staff-only Bali catalog identity export against a disposable Postgres database.
 * Single Nest boot per file.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';

type Json = Record<string, unknown>;

async function httpJson(
  baseUrl: string,
  pathName: string,
  token?: string,
): Promise<{ status: number; json: Json; raw: string }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const raw = await res.text();
  let json: Json = {};
  if (raw) {
    try {
      json = JSON.parse(raw) as Json;
    } catch {
      json = { raw };
    }
  }
  return { status: res.status, json, raw };
}

async function advancePlace(
  sql: postgres.TransactionSql,
  id: string,
  target: 'verified' | 'approved' | 'published',
): Promise<void> {
  const path = target === 'verified'
    ? ['pending_verification', 'verified']
    : target === 'approved'
      ? ['pending_verification', 'verified', 'approved']
      : ['pending_verification', 'verified', 'approved', 'published'];
  for (const status of path) {
    await sql`
      update catalog.places
      set lifecycle_status = ${status}::catalog.lifecycle_status,
          published_at = case when ${status} = 'published' then now() else published_at end
      where id = ${id}::uuid
    `;
  }
}

async function catalogSnapshot(sql: ReturnType<typeof postgres>): Promise<string> {
  const rows = await sql<{ snapshot: string }[]>`
    select md5(concat_ws(
      '|',
      (select coalesce(string_agg(id::text || lifecycle_status || coalesce(external_key, ''), ',' order by id), '') from catalog.destinations),
      (select coalesce(string_agg(id::text || lifecycle_status || coalesce(external_key, '') || coalesce(address_text, ''), ',' order by id), '') from catalog.places),
      (select coalesce(string_agg(id::text || mapping_key || approved::text, ',' order by id), '') from catalog.intake_identity_mappings)
    )) as snapshot
  `;
  return String(rows[0]?.snapshot ?? '');
}

test('staff Bali identity export is read-only, scoped, and authz-gated', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_bali_export_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let app: { getUrl(): Promise<string>; close(): Promise<void> } | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;

  try {
    const templateRows = await adminSql.unsafe(`
      select datname from pg_database
      where datname like 'helm_pr1_fresh_%'
      order by datname desc
      limit 1
    `);
    const template = (templateRows as { datname: string }[])[0]?.datname;
    if (template) {
      await adminSql.unsafe(`
        select pg_terminate_backend(pid)
        from pg_stat_activity
        where datname = '${template}' and pid <> pg_backend_pid()
      `);
      await adminSql.unsafe(`create database "${disposableDb}" template "${template}"`);
    } else {
      await adminSql.unsafe(`create database "${disposableDb}"`);
    }

    const disposable = new URL(databaseUrl);
    disposable.pathname = `/${disposableDb}`;
    const disposableUrl = disposable.toString();

    if (!template) {
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
      const migrateScript = path.join(repoRoot, 'scripts/apply-migrations.sh');
      const migrateEnv = {
        ...process.env,
        DATABASE_URL: disposableUrl,
        SEED: 'true',
        MIGRATION_MODE: 'plain-postgres',
      };
      if (process.platform === 'win32') {
        execFileSync('C:\\Program Files\\Git\\bin\\bash.exe', [migrateScript], {
          env: migrateEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } else {
        execFileSync(migrateScript, {
          env: migrateEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      }
    }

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

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
    );

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const staffToken = await auth.issueAccessToken({
      userId: OPERATOR_ID,
      email: 'demo.operator@helm.local',
    });
    const travelerToken = await auth.issueAccessToken({
      userId: CUSTOMER_ID,
      email: 'demo.customer@helm.local',
    });

    fixtureSql = postgres(disposableUrl, { max: 1 });
    const runId = `bali${Date.now()}`;
    const publishedSlug = `canggu-published-${runId}`;
    const draftSlug = `canggu-draft-${runId}`;

    const fixture = await fixtureSql.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;
      await tx`
        insert into geo.countries (code, name_en, name_ar, default_currency, is_active)
        values ('TH', 'Thailand', 'تايلاند', 'THB', true)
        on conflict (code) do update set is_active = true
      `;

      const canggu = await tx`
        insert into catalog.destinations (
          slug, name_en, name_ar, country_code, lifecycle_status, external_key
        ) values (
          'canggu', 'Canggu', 'كانغو', 'ID', 'draft', 'id:canggu'
        )
        on conflict (slug) do update set name_en = excluded.name_en
        returning id
      `;
      const phuket = await tx`
        insert into catalog.destinations (
          slug, name_en, name_ar, country_code, lifecycle_status, external_key
        ) values (
          ${`phuket-${runId}`}, 'Phuket Fixture', 'بوكيت', 'TH', 'draft', ${`th:phuket:${runId}`}
        )
        returning id
      `;
      const cangguId = String(canggu[0]?.id);
      const phuketId = String(phuket[0]?.id);

      const published = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar,
          lifecycle_status, external_key, address_text, latitude, longitude,
          website_url, contact_phone, contact_email
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${publishedSlug},
          'Published Bali Villa', 'فيلا منشورة', 'draft', ${`id:canggu:${publishedSlug}`},
          'Jl. Pantai Batu Bolong No. 1', -8.650001, 115.140001,
          'https://published-bali.example/', '+62000', 'secret@example.test'
        )
        returning id
      `;
      await advancePlace(tx, String(published[0]?.id), 'published');
      const draft = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar,
          lifecycle_status, external_key, address_text, latitude, longitude,
          website_url, contact_phone, rejection_reason
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${draftSlug},
          'Draft Bali Villa', 'فيلا مسودة', 'draft', ${`id:canggu:${draftSlug}`},
          'Jl. Pantai Batu Bolong No. 25A, Canggu 80361', -8.64673, 115.140323,
          'https://www.theannavilla.com/', '+62111', 'internal staff note'
        )
        returning id
      `;
      const pending = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${`canggu-pending-${runId}`},
          'Pending Bali Villa', 'فيلا', 'pending_verification'
        )
        returning id
      `;
      const verified = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${`canggu-verified-${runId}`},
          'Verified Bali Villa', 'فيلا', 'draft'
        )
        returning id
      `;
      await advancePlace(tx, String(verified[0]?.id), 'verified');
      const approved = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${`canggu-approved-${runId}`},
          'Approved Bali Villa', 'فيلا', 'draft'
        )
        returning id
      `;
      await advancePlace(tx, String(approved[0]?.id), 'approved');
      const rejected = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar,
          lifecycle_status, rejection_reason
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${`canggu-rejected-${runId}`},
          'Rejected Bali Villa', 'فيلا', 'rejected', 'do not export this note'
        )
        returning id
      `;
      const archived = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${`canggu-archived-${runId}`},
          'Archived Bali Villa', 'فيلا', 'archived'
        )
        returning id
      `;
      const qualityHold = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${cangguId}::uuid, 'accommodation', 'villa', ${`canggu-hold-${runId}`},
          'Quality Hold Bali Villa', 'فيلا', 'quality_hold'
        )
        returning id
      `;
      const outOfScope = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar,
          lifecycle_status, website_url, contact_email
        ) values (
          ${phuketId}::uuid, 'accommodation', 'hotel', ${`phuket-out-${runId}`},
          'Out of Scope Phuket Hotel', 'فندق', 'draft',
          'https://phuket-out.example/', 'phuket-secret@example.test'
        )
        returning id
      `;

      const draftId = String(draft[0]?.id);
      const source = await tx`
        insert into catalog.sources (source_type, name, url, notes)
        values (
          'booking_platform',
          'Fixture booking engine',
          'https://theannavillaeco.reserve-online.net/',
          'staff source note'
        )
        returning id
      `;
      await tx`
        insert into catalog.entity_sources (entity_type, entity_id, source_id)
        values ('place', ${draftId}::uuid, ${String(source[0]?.id)}::uuid)
      `;
      await tx`
        insert into catalog.intake_identity_mappings (
          mapping_key, place_id, approved, notes
        ) values (
          ${`canggu--draft-bali-villa-${runId}`},
          ${draftId}::uuid,
          true,
          'mapping staff note'
        )
      `;
      await tx`
        insert into catalog.intake_identity_mappings (
          mapping_key, place_id, approved, notes
        ) values (
          ${`phuket--out-of-scope-${runId}`},
          ${String(outOfScope[0]?.id)}::uuid,
          true,
          'out of scope mapping note'
        )
      `;

      return {
        publishedId: String(published[0]?.id),
        draftId,
        pendingId: String(pending[0]?.id),
        verifiedId: String(verified[0]?.id),
        approvedId: String(approved[0]?.id),
        rejectedId: String(rejected[0]?.id),
        archivedId: String(archived[0]?.id),
        qualityHoldId: String(qualityHold[0]?.id),
        outOfScopeId: String(outOfScope[0]?.id),
        phuketId,
        cangguId,
      };
    });

    const before = await catalogSnapshot(fixtureSql);

    const signedOut = await httpJson(baseUrl, '/v1/admin/catalog/exports/bali-identity');
    assert.equal(signedOut.status, 401, signedOut.raw);

    const traveler = await httpJson(
      baseUrl,
      '/v1/admin/catalog/exports/bali-identity',
      travelerToken,
    );
    assert.equal(traveler.status, 403, traveler.raw);

    const staff = await httpJson(
      baseUrl,
      '/v1/admin/catalog/exports/bali-identity',
      staffToken,
    );
    assert.equal(staff.status, 200, staff.raw);
    assert.equal(staff.json.scope, 'bali');
    assert.deepEqual(staff.json.statusesVisible, [
      'draft',
      'pending_verification',
      'quality_hold',
      'verified',
      'approved',
      'published',
      'rejected',
      'archived',
    ]);

    const destinations = staff.json.destinations as Array<Record<string, unknown>>;
    const places = staff.json.places as Array<Record<string, unknown>>;
    const mappings = staff.json.identityMappings as Array<Record<string, unknown>>;
    assert.ok(destinations.some((row) => row.slug === 'canggu' && row.id === fixture.cangguId));
    assert.equal(destinations.some((row) => row.id === fixture.phuketId), false);

    const exportedIds = new Set(places.map((row) => String(row.id)));
    for (const id of [
      fixture.publishedId,
      fixture.draftId,
      fixture.pendingId,
      fixture.verifiedId,
      fixture.approvedId,
      fixture.rejectedId,
      fixture.archivedId,
      fixture.qualityHoldId,
    ]) {
      assert.equal(exportedIds.has(id), true, `missing Bali place ${id}`);
    }
    assert.equal(exportedIds.has(fixture.outOfScopeId), false);

    const statuses = new Set(places.map((row) => String(row.lifecycleStatus)));
    for (const status of [
      'published',
      'draft',
      'pending_verification',
      'quality_hold',
      'verified',
      'approved',
      'rejected',
      'archived',
    ]) {
      assert.equal(statuses.has(status), true, `missing status ${status}`);
    }

    const draftPlace = places.find((row) => row.id === fixture.draftId);
    assert.ok(draftPlace);
    assert.equal(draftPlace.websiteDomain, 'www.theannavilla.com');
    assert.deepEqual(draftPlace.bookingDomains, ['theannavillaeco.reserve-online.net']);
    assert.equal(draftPlace.addressText, 'Jl. Pantai Batu Bolong No. 25A, Canggu 80361');
    assert.equal(Number(draftPlace.latitude), -8.64673);
    assert.equal(Number(draftPlace.longitude), 115.140323);
    assert.ok((draftPlace.mappingKeys as string[]).includes(`canggu--draft-bali-villa-${runId}`));

    assert.equal(
      mappings.some((row) => row.mappingKey === `canggu--draft-bali-villa-${runId}`),
      true,
    );
    assert.equal(
      mappings.some((row) => row.mappingKey === `phuket--out-of-scope-${runId}`),
      false,
    );

    for (const privateField of [
      'contactPhone',
      'contactEmail',
      'contact_phone',
      'contact_email',
      'rejectionReason',
      'rejection_reason',
      'notes',
      'secret@example.test',
      'internal staff note',
      'mapping staff note',
      'staff source note',
      'phuket-secret@example.test',
      'Out of Scope Phuket Hotel',
    ]) {
      assert.equal(staff.raw.includes(privateField), false, `exported private value ${privateField}`);
    }

    const after = await catalogSnapshot(fixtureSql);
    assert.equal(after, before);
  } finally {
    await app?.close().catch(() => undefined);
    await fixtureSql?.end({ timeout: 5 }).catch(() => undefined);
    await adminSql.unsafe(
      `select pg_terminate_backend(pid)
       from pg_stat_activity
       where datname = '${disposableDb}' and pid <> pg_backend_pid()`,
    ).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 5 }).catch(() => undefined);
  }
});
