/**
 * PR1 provenance HTTP contracts — approve/retry 200; experience create/transition.
 * Single Nest boot per file (AppModule env/DI is not safely reset between tests).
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
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';

type Json = Record<string, unknown>;

async function httpJson(
  baseUrl: string,
  method: string,
  pathName: string,
  token: string,
  body?: unknown,
): Promise<{ status: number; json: Json }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Json = {};
  if (text) {
    try {
      json = JSON.parse(text) as Json;
    } catch {
      json = { raw: text };
    }
  }
  return { status: res.status, json };
}

test('provenance HTTP: approve/retry 200; experience create draft then transition', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_prov_http_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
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
      const u0 = new URL(databaseUrl);
      u0.pathname = `/${disposableDb}`;
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
      const migrateScript = path.join(repoRoot, 'scripts/apply-migrations.sh');
      const migrateEnv = {
        ...process.env,
        DATABASE_URL: u0.toString(),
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
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();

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
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });

    fixtureSql = postgres(disposableUrl, { max: 1 });
    const runId = `http${Date.now()}`;

    const placeId = await fixtureSql.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;
      const dest = await tx`
        insert into catalog.destinations (slug, name_en, name_ar, country_code, lifecycle_status)
        values (${`http-dest-${runId}`}, 'Http Dest', 'وجهة', 'EG', 'draft')
        returning id
      `;
      const destinationId = String(dest[0]?.id);
      const place = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${destinationId}::uuid, 'cafe', 'cafe', ${`http-place-${runId}`},
          'Http Place', 'مكان', 'draft'
        )
        returning id
      `;
      return String(place[0]?.id);
    });

    const created = await httpJson(baseUrl, 'POST', '/v1/admin/catalog/revisions', adminToken, {
      entity: 'place',
      entityId: placeId,
      proposedFields: { 'place.name_en': { value: 'Http Approved' } },
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const revisionId = String(created.json.id);

    const submitted = await httpJson(
      baseUrl,
      'POST',
      `/v1/admin/catalog/revisions/${revisionId}/submit`,
      adminToken,
      {},
    );
    assert.equal(submitted.status, 200, JSON.stringify(submitted.json));

    const approved = await httpJson(
      baseUrl,
      'POST',
      `/v1/admin/catalog/revisions/${revisionId}/approve`,
      adminToken,
      {},
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.json));
    assert.equal(approved.json.idempotent, false);

    const retry = await httpJson(
      baseUrl,
      'POST',
      `/v1/admin/catalog/revisions/${revisionId}/approve`,
      adminToken,
      {},
    );
    assert.equal(retry.status, 200, JSON.stringify(retry.json));
    assert.equal(retry.json.idempotent, true);
    assert.deepEqual(retry.json.appliedResult, approved.json.appliedResult);

    // Experience create → draft RETURNING; transition → GET pending_verification.
    const venuePlaceId = await fixtureSql.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;
      const dest = await tx`
        insert into catalog.destinations (slug, name_en, name_ar, country_code, lifecycle_status)
        values (${`exp-http-dest-${runId}`}, 'Exp Http Dest', 'وجهة', 'EG', 'draft')
        returning id
      `;
      const destinationId = String(dest[0]?.id);
      const place = await tx`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar, lifecycle_status
        ) values (
          ${destinationId}::uuid, 'nightlife', 'club', ${`exp-http-venue-${runId}`},
          'Exp Venue', 'مكان', 'draft'
        )
        returning id
      `;
      return String(place[0]?.id);
    });

    const expCreated = await httpJson(
      baseUrl,
      'POST',
      `/v1/admin/catalog/places/${venuePlaceId}/experiences`,
      adminToken,
      {
        slug: `exp-http-${runId}`,
        nameEn: 'Http Experience',
        nameAr: 'تجربة',
      },
    );
    assert.equal(expCreated.status, 201, JSON.stringify(expCreated.json));
    const experienceId = String(expCreated.json.id);
    assert.ok(experienceId.length > 0, 'create must return experience id');
    assert.equal(expCreated.json.lifecycleStatus, 'draft');

    const transitioned = await httpJson(
      baseUrl,
      'POST',
      `/v1/admin/catalog/experiences/${experienceId}/transition`,
      adminToken,
      { to: 'pending_verification' },
    );
    assert.ok(
      transitioned.status === 200 || transitioned.status === 201,
      JSON.stringify(transitioned.json),
    );
    assert.equal(String(transitioned.json.id), experienceId);
    assert.equal(transitioned.json.lifecycleStatus, 'pending_verification');

    const fetched = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/catalog/experiences/${experienceId}`,
      adminToken,
    );
    assert.equal(fetched.status, 200, JSON.stringify(fetched.json));
    assert.equal(String(fetched.json.id), experienceId);
    assert.equal(fetched.json.lifecycleStatus, 'pending_verification');
  } finally {
    await app?.close().catch(() => undefined);
    await fixtureSql?.end({ timeout: 5 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 5 }).catch(() => undefined);
  }
});
