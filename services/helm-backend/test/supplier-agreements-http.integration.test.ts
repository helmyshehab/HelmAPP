/**
 * Verified supplier agreements on disposable Postgres databases: a fresh install, the migration applied over existing
 * suppliers, catalog, mappings, and an approved manual rate, a full reapply, and the staff workflow through real Nest
 * HTTP guards (claim, verify, reject, revoke, supersede, authority lookup) with audit history. Synthetic fixtures
 * only; no supplier is called. Skips when DATABASE_URL is not set.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const migrationsDir = path.join(repoRoot, 'supabase/migrations');
const AGREEMENT_MIGRATION = '20261222150000_supplier_agreements.sql';

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';

type Json = Record<string, any>;

async function httpJson(baseUrl: string, method: string, route: string, token: string | null, body?: unknown) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
}

const rejectsWith = (pattern: RegExp) => (err: unknown) => {
  const e = err as { message?: string; cause?: { message?: string } };
  assert.match(String(e.cause?.message ?? e.message ?? err), pattern);
  return true;
};

test('verified supplier agreements: migrations, staff workflow, authority lookup, and audit history', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const files = listPlainPostgresMigrationFiles(repoRoot);
  assert.ok(files.includes(AGREEMENT_MIGRATION), `missing ${AGREEMENT_MIGRATION}`);
  const seed = readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8');
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const suffix = `${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const disposableDb = `helm_qa_agreements_${suffix}`;
  const freshDb = `helm_qa_agreements_fresh_${suffix}`;
  const urlFor = (name: string) => {
    const url = new URL(databaseUrl);
    url.pathname = `/${name}`;
    return url.toString();
  };
  let db: postgres.Sql | undefined;
  let locker: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await t.test('a fresh install creates the agreement table, overlap constraint, and authority function', async () => {
      await admin.unsafe(`create database "${freshDb}" template template0 encoding 'UTF8'`);
      const fresh = postgres(urlFor(freshDb), { max: 1, onnotice() {} });
      try {
        for (let pass = 0; pass < 2; pass++) {
          for (const f of files) await fresh.unsafe(readFileSync(path.join(migrationsDir, f), 'utf8'));
          await fresh.unsafe(seed);
        }
        const [row] = await fresh`
          select to_regclass('pricing.supplier_agreements')::text as tbl,
            (select count(*)::int from pg_constraint where conname = 'supplier_agreements_no_verified_overlap') as overlap,
            to_regprocedure('pricing.supplier_authority_on(uuid, text, date)')::text as fn,
            (select count(*)::int from pricing.supplier_agreements) as agreements`;
        assert.deepEqual({ ...row }, {
          tbl: 'pricing.supplier_agreements', overlap: 1,
          fn: 'pricing.supplier_authority_on(uuid,text,date)', agreements: 0,
        });
      } finally {
        await fresh.end({ timeout: 1 });
        await admin.unsafe(`drop database if exists "${freshDb}" with (force)`);
      }
    });

    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const disposableUrl = urlFor(disposableDb);
    db = postgres(disposableUrl, { max: 1, onnotice() {} });
    const client = db;
    const apply = async (list: string[]) => {
      for (const f of list) await client.unsafe(readFileSync(path.join(migrationsDir, f), 'utf8'));
    };

    // Existing suppliers, catalog, a verified mapping chain, and an approved manual rate before the migration.
    await apply(files.filter((f) => f < AGREEMENT_MIGRATION));
    await client.unsafe(seed);
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    await client`insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict (code) do nothing`;
    await client`insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'USD') on conflict (code) do nothing`;
    await client`insert into pricing.suppliers (code, name_en, is_active) values
      ('qa-bedbank', 'QA bed bank', true), ('qa-direct', 'QA direct', true), ('qa-dormant', 'QA dormant', false)`;
    const [dest] = await client<{ id: string }[]>`
      insert into catalog.destinations (slug, name_en, name_ar, country_code, lifecycle_status)
      values ('qa-agreement-city', 'QA Agreement City', 'مدينة', 'TH', 'draft') returning id::text`;
    const [hotel] = await client<{ id: string }[]>`
      insert into catalog.places (destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${dest!.id}::uuid, 'accommodation', 'qa-agreement-hotel', 'QA Agreement Hotel', 'فندق', 'draft')
      returning id::text`;
    const [unit] = await client<{ id: string }[]>`
      insert into catalog.accommodation_units (place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults)
      values (${hotel!.id}::uuid, 'king', 'King Room', 'King Room', 'room', 2, 2) returning id::text`;
    const [evidence] = await client<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value,
        evidence_state, source_type, source_ref, retrieved_on, verified_at)
      values (${unit!.id}::uuid, 'exact_unit_identity', ${client.json({ unitName: 'King Room' })},
        'verified', 'direct_confirmation', 'qa-hotel-letter', '2026-12-20', '2026-12-20') returning id::text`;
    await client`update catalog.accommodation_units set exact_unit_evidence_id = ${evidence!.id}::uuid where id = ${unit!.id}::uuid`;
    const [offer] = await client<{ id: string }[]>`
      insert into pricing.offers (subject_kind, accommodation_unit_id, code, name_en, availability_status)
      values ('accommodation_unit', ${unit!.id}::uuid, 'bar', 'Best available', 'available') returning id::text`;
    const [manualRate] = await client<{ id: string }[]>`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${offer!.id}::uuid, 1, 'base', 'unit', '2a', 'per_night', 'supplier_provided', 180, 'USD', 'inclusive',
        '2027-04-01', '2027-05-01', 'staff:qa', '2026-12-20', 'manual_verified', 'manual_override', 'Negotiated rate', now()
      ) returning id::text`;
    const map = async (level: string, externalId: string, parent: string | null, unitId: string | null, offerId: string | null) =>
      (await client<{ id: string }[]>`
        select mapping_id::text as id from pricing.record_supplier_mapping(
          'qa-bedbank', ${level}, ${externalId}, ${parent}::uuid, ${hotel!.id}::uuid, ${unitId}::uuid, ${offerId}::uuid,
          'verified', 'supplier_extranet', null, 'qa-extranet', '2026-12-20'::date,
          ${level === 'unit' ? evidence!.id : null}::uuid, ${ADMIN_ID}::uuid, null)`)[0]!.id;
    const propertyMapping = await map('property', 'HTL-1', null, null, null);
    const unitMapping = await map('unit', 'KING', propertyMapping, unit!.id, null);
    await map('rate_plan', 'BAR', unitMapping, unit!.id, offer!.id);

    // Seed upserts and supplier activation toggles bump updated_at; every other column must stay identical.
    const state = async (strict = false) => {
      const drop = strict ? '' : 'updated_at';
      return [...(await client`
      select
        (select md5(string_agg((to_jsonb(s) - ${drop}::text)::text, ',' order by id)) from pricing.suppliers s) as suppliers,
        (select md5(string_agg((to_jsonb(p) - ${drop}::text)::text, ',' order by id)) from catalog.places p) as places,
        (select md5(string_agg((to_jsonb(u) - ${drop}::text)::text, ',' order by id)) from catalog.accommodation_units u) as units,
        (select md5(string_agg((to_jsonb(e) - ${drop}::text)::text, ',' order by id)) from catalog.accommodation_unit_evidence e) as evidence,
        (select md5(string_agg((to_jsonb(o) - ${drop}::text)::text, ',' order by id)) from pricing.offers o) as offers,
        (select md5(string_agg((to_jsonb(r) - ${drop}::text)::text, ',' order by id)) from pricing.offer_rate_versions r) as rates,
        (select md5(string_agg((to_jsonb(m) - ${drop}::text)::text, ',' order by id)) from pricing.supplier_inventory_mappings m) as mappings`)];
    };
    const before = await state();

    await t.test('the migration upgrades existing data without changing it, and reapplies cleanly', async () => {
      const strictBefore = await state(true);
      await apply([AGREEMENT_MIGRATION]);
      assert.deepEqual(await state(true), strictBefore, 'the agreement migration changes no existing row');
      assert.equal((await client`select count(*)::int as n from pricing.supplier_agreements`)[0]!.n, 0);
      await apply(files);
      await client.unsafe(seed);
      assert.deepEqual(await state(), before, 'after reapplying every migration and the seed');
    });

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated', DATABASE_URL: disposableUrl,
      LOG_LEVEL: 'error', API_VERSION: 'v1', AI_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console',
    });
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { SupplierAgreementService } = await import('../src/modules/pricing/application/supplier-agreement.service.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    assert.notEqual(process.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED, 'true');
    const service = nestApp.get(SupplierAgreementService);
    locker = postgres(disposableUrl, { max: 1, onnotice() {} });

    const baseUrl = (await nestApp.getUrl()) + '/v1/admin/supplier-agreements';
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const administrator = await auth.issueAccessToken({ userId: ADMIN_ID, email: 'demo.admin@helm.local' });
    const post = (route: string, token: string | null, body?: unknown) => httpJson(baseUrl, 'POST', route, token, body);
    const get = (route: string, token: string | null) => httpJson(baseUrl, 'GET', route, token);
    const authority = async (supplier: string, date: string) => {
      const res = await get(`/authority?supplier=${supplier}&date=${date}`, operator);
      assert.equal(res.status, 200, JSON.stringify(res.json));
      return res.json;
    };
    const history = async (entityId: string) => [...(await client<{ action: string; actor: string; after: Json; reason: string | null }[]>`
      select action, actor_user_id::text as actor, after_json as after, after_json->>'reason' as reason
      from ops.audit_events where entity_type = 'supplier_agreement' and entity_id = ${entityId}::uuid
      order by created_at, id`)];
    const stillPending = (pending: Promise<unknown>) =>
      Promise.race([pending.then(() => false, () => false), sleep(500).then(() => true)]);
    const agreement = (overrides: Json = {}) => ({
      supplier: 'qa-bedbank', contractRef: 'QA-BB-2027',
      source: { type: 'signed_contract', ref: 'contracts/qa-bedbank-2027 (stored outside HELM)', retrievedOn: '2026-12-20' },
      merchantOfRecord: 'helm', pricingModel: 'commission', commissionPercent: 15,
      pricingTerms: '15% commission on the room total, paid monthly', bookingChannel: 'extranet',
      effectiveFrom: '2027-01-01', effectiveUntil: '2027-06-30', ...overrides,
    });
    const claim = async (overrides: Json = {}) => {
      const res = await post('', operator, agreement(overrides));
      assert.equal(res.status, 201, JSON.stringify(res.json));
      return res.json;
    };

    let first: Json;
    await t.test('staff roles: operators claim and read; administrators verify, reject, and revoke', async () => {
      assert.equal((await get('?supplier=qa-bedbank', null)).status, 401);
      assert.equal((await get('?supplier=qa-bedbank', customer)).status, 403);
      assert.equal((await post('', customer, agreement())).status, 403);
      assert.equal((await get('/authority?supplier=qa-bedbank&date=2027-01-01', customer)).status, 403);
      first = await claim();
      assert.deepEqual([first.status, first.supplier, first.commissionPercent, first.createdBy],
        ['claimed', 'qa-bedbank', '15.00', OPERATOR_ID]);
      for (const route of ['verify', 'reject', 'revoke']) {
        const res = await post(`/${first.id}/${route}`, operator, route === 'verify' ? {} : { reason: 'Operator attempt' });
        assert.equal(res.status, 403, `operator ${route}`);
      }
      const ungranted = { userId: randomUUID(), email: 'ungranted@helm.local', roles: ['customer', 'administrator'],
        rolesSource: 'database', tokenUse: 'access' } as never;
      const is403 = (err: Json) => err.getStatus?.() === 403;
      await assert.rejects(service.verify(ungranted, first.id), is403);
      await assert.rejects(service.recordClaim(ungranted, agreement()), (err: Json) => err.getStatus?.() === 403);
      assert.equal((await get('?supplier=qa-bedbank', operator)).json.length, 1);
      assert.deepEqual((await authority('qa-bedbank', '2027-03-01')).reason, 'no_verified_agreement',
        'a claimed agreement gives no authority');
      // The database refuses writes from the application's traveler role.
      await assert.rejects(client.begin(async (sql) => {
        await sql`set local role helm_authenticated`;
        await sql`update pricing.supplier_agreements set contract_ref = 'x' where id = ${first.id}::uuid`;
      }), rejectsWith(/permission denied/));
    });

    await t.test('claims are validated, and contract documents and credentials stay out', async () => {
      const count = async () => (await client`select count(*)::int as n from pricing.supplier_agreements`)[0]!.n;
      const n = await count();
      for (const overrides of [
        { pricingModel: 'net' },
        { pricingModel: 'net', commissionPercent: undefined, effectiveUntil: '2026-12-31' },
        { source: { type: 'signed_contract', ref: 'https://user:hunter2@extranet.example/contract' } },
        { pricingTerms: 'api_key = abc123' },
        { effectiveFrom: '2027-02-30' },
        { scope: 'activities' },
        { contractDocument: 'base64…' },
      ]) {
        const res = await post('', operator, agreement(overrides));
        assert.equal(res.status, 400, JSON.stringify(overrides));
      }
      assert.equal((await post('', operator, agreement({ supplier: 'qa-unknown' }))).status, 404);
      assert.equal(await count(), n);
    });

    await t.test('verified authority covers its inclusive dates only', async () => {
      const verified = await post(`/${first.id}/verify`, administrator, {});
      assert.equal(verified.status, 200, JSON.stringify(verified.json));
      assert.deepEqual([verified.json.agreement.status, verified.json.agreement.verifiedBy], ['verified', ADMIN_ID]);
      assert.equal((await post(`/${first.id}/verify`, administrator, {})).status, 409);
      assert.equal((await authority('qa-bedbank', '2026-12-31')).authorized, false);
      const opening = await authority('qa-bedbank', '2027-01-01');
      assert.deepEqual([opening.authorized, opening.agreementId, opening.merchantOfRecord, opening.pricingModel,
        opening.commissionPercent, opening.bookingChannel], [true, first.id, 'helm', 'commission', '15.00', 'extranet']);
      assert.equal((await authority('qa-bedbank', '2027-06-30')).authorized, true);
      const expired = await authority('qa-bedbank', '2027-07-01');
      assert.deepEqual([expired.authorized, expired.reason], [false, 'no_verified_agreement']);
      assert.equal((await authority('qa-unknown', '2027-03-01')).reason, 'unknown_supplier');
      assert.equal((await get('/authority?supplier=qa-bedbank&date=2027-13-01', operator)).status, 400);
    });

    let openEnded: Json;
    await t.test('overlapping verified agreements are refused, including concurrent approvals', async () => {
      const overlapping = await claim({ contractRef: 'QA-BB-2027-H2', effectiveFrom: '2027-06-30', effectiveUntil: '2027-12-31' });
      const refused = await post(`/${overlapping.id}/verify`, administrator, {});
      assert.equal(refused.status, 409);
      assert.match(refused.json.detail, /already covers these dates/);
      const rejected = await post(`/${overlapping.id}/reject`, administrator, { reason: 'Overlaps the current contract' });
      assert.equal(rejected.status, 200);
      assert.equal(rejected.json.status, 'rejected');
      assert.equal((await post(`/${overlapping.id}/reject`, administrator, { reason: 'Again' })).status, 409);
      assert.equal((await post(`/${overlapping.id}/verify`, administrator, {})).status, 409);
      assert.equal((await post(`/${overlapping.id}/revoke`, administrator, { reason: 'Not verified' })).status, 409);

      openEnded = await claim({ contractRef: 'QA-BB-OPEN', pricingModel: 'net', commissionPercent: undefined,
        pricingTerms: 'Net rates; HELM sets the sell price', effectiveFrom: '2027-07-01', effectiveUntil: undefined });
      assert.equal((await post(`/${openEnded.id}/verify`, administrator, {})).status, 200, 'adjacent dates do not overlap');
      const july = await authority('qa-bedbank', '2027-07-01');
      assert.deepEqual([july.agreementId, july.pricingModel, july.commissionPercent], [openEnded.id, 'net', null]);
      assert.equal((await authority('qa-bedbank', '2035-01-01')).agreementId, openEnded.id);

      // A second approval waits for a concurrent one that holds the same dates, then is refused.
      const a = await claim({ supplier: 'qa-direct', contractRef: 'QA-DIRECT-A', effectiveUntil: '2027-12-31' });
      const b = await claim({ supplier: 'qa-direct', contractRef: 'QA-DIRECT-B', effectiveFrom: '2027-06-01', effectiveUntil: '2028-05-31' });
      let pending!: Promise<Awaited<ReturnType<typeof post>>>;
      await locker!.begin(async (sql) => {
        await sql`update pricing.supplier_agreements
          set verification_status = 'verified', verified_at = now(), verified_by = ${ADMIN_ID}::uuid
          where id = ${a.id}::uuid`;
        pending = post(`/${b.id}/verify`, administrator, {});
        assert.equal(await stillPending(pending), true, 'the second approval waits for the first');
      });
      const second = await pending;
      assert.equal(second.status, 409);
      const both = await Promise.all([
        claim({ supplier: 'qa-direct', contractRef: 'QA-DIRECT-C', effectiveFrom: '2028-01-01', effectiveUntil: '2028-12-31' }),
        claim({ supplier: 'qa-direct', contractRef: 'QA-DIRECT-D', effectiveFrom: '2028-06-01', effectiveUntil: '2029-05-31' }),
      ]);
      const raced = await Promise.all(both.map(({ id }) => post(`/${id}/verify`, administrator, {})));
      assert.deepEqual(raced.map(({ status }) => status).sort(), [200, 409]);
      const [{ n }] = await client`select count(*)::int as n from pricing.supplier_agreements a
        join pricing.suppliers s on s.id = a.supplier_id where s.code = 'qa-direct' and a.verification_status = 'verified'`;
      assert.equal(n, 2);
    });

    await t.test('revocation removes authority and keeps the full history', async () => {
      const revoked = await post(`/${first.id}/revoke`, administrator, { reason: 'Supplier terminated the contract' });
      assert.equal(revoked.status, 200, JSON.stringify(revoked.json));
      assert.deepEqual([revoked.json.status, revoked.json.revocationReason, revoked.json.verifiedBy],
        ['revoked', 'Supplier terminated the contract', ADMIN_ID]);
      assert.deepEqual((await authority('qa-bedbank', '2027-03-01')).reason, 'no_verified_agreement');
      assert.equal((await post(`/${first.id}/revoke`, administrator, { reason: 'Again' })).status, 409);
      assert.equal((await post(`/${first.id}/verify`, administrator, {})).status, 409, 'a revoked agreement cannot return');
      const listed = (await get('?supplier=qa-bedbank', operator)).json as Json[];
      assert.deepEqual(listed.map((row) => [row.contractRef, row.status]), [
        ['QA-BB-2027', 'revoked'], ['QA-BB-2027-H2', 'rejected'], ['QA-BB-OPEN', 'verified'],
      ]);
      const events = await history(first.id);
      assert.deepEqual(events.map(({ action, actor }) => [action, actor]), [
        ['pricing.supplier_agreement.claim', OPERATOR_ID],
        ['pricing.supplier_agreement.verify', ADMIN_ID],
        ['pricing.supplier_agreement.revoke', ADMIN_ID],
      ]);
      assert.equal(events[2]!.reason, 'Supplier terminated the contract');
    });

    await t.test('a new version supersedes the verified one in a single approval', async () => {
      const next = await claim({ contractRef: 'QA-BB-OPEN-V2', pricingModel: 'commission', commissionPercent: 12.5,
        pricingTerms: '12.5% commission', effectiveFrom: '2027-07-01', effectiveUntil: undefined,
        supersedesAgreementId: openEnded.id });
      const verified = await post(`/${next.id}/verify`, administrator, {});
      assert.equal(verified.status, 200, JSON.stringify(verified.json));
      assert.deepEqual([verified.json.superseded.id, verified.json.superseded.status], [openEnded.id, 'revoked']);
      assert.match(verified.json.superseded.revocationReason, new RegExp(next.id));
      const now = await authority('qa-bedbank', '2027-08-01');
      assert.deepEqual([now.agreementId, now.commissionPercent], [next.id, '12.50']);
      assert.deepEqual((await history(openEnded.id)).map(({ action }) => action), [
        'pricing.supplier_agreement.claim', 'pricing.supplier_agreement.verify', 'pricing.supplier_agreement.revoke',
      ]);
      const foreign = await post('', operator, agreement({ supplier: 'qa-direct', contractRef: 'QA-X', supersedesAgreementId: next.id }));
      assert.equal(foreign.status, 409, 'a version must supersede an agreement of the same supplier');
    });

    await t.test('a later-starting version takes over on its start date with no gap in authority', async () => {
      const current = await authority('qa-bedbank', '2027-08-01');
      assert.equal(current.authorized, true);
      const future = await claim({ contractRef: 'QA-BB-2027-10', commissionPercent: 10, pricingTerms: '10% commission',
        effectiveFrom: '2027-10-01', effectiveUntil: undefined, supersedesAgreementId: current.agreementId });
      assert.equal((await authority('qa-bedbank', '2027-10-01')).agreementId, current.agreementId, 'claimed only');

      const verified = await post(`/${future.id}/verify`, administrator, {});
      assert.equal(verified.status, 200, JSON.stringify(verified.json));
      assert.deepEqual([verified.json.superseded.id, verified.json.superseded.status, verified.json.superseded.endedOn,
        verified.json.superseded.endedByAgreementId], [current.agreementId, 'verified', '2027-09-30', future.id]);
      const beforeStart = await authority('qa-bedbank', '2027-08-01');
      assert.deepEqual([beforeStart.agreementId, beforeStart.commissionPercent], [current.agreementId, '12.50']);
      const lastDay = await authority('qa-bedbank', '2027-09-30');
      assert.deepEqual([lastDay.agreementId, lastDay.effectiveUntil], [current.agreementId, '2027-09-30']);
      const startDay = await authority('qa-bedbank', '2027-10-01');
      assert.deepEqual([startDay.agreementId, startDay.commissionPercent], [future.id, '10.00']);
      assert.equal((await authority('qa-bedbank', '2030-01-01')).agreementId, future.id);
      const ended = (await history(current.agreementId)).at(-1)!;
      assert.deepEqual([ended.action, ended.actor, ended.after.endedOn], ['pricing.supplier_agreement.end', ADMIN_ID, '2027-09-30']);
      assert.match(String(ended.reason), new RegExp(`${future.id} from 2027-10-01`));

      // Coverage can be ended only by a later version of the agreement, and only shortened.
      await assert.rejects(client`update pricing.supplier_agreements set ended_on = '2027-12-31'
        where id = ${current.agreementId}::uuid`, rejectsWith(/coverage ends only when a later version/));
      await assert.rejects(client`update pricing.supplier_agreements
        set ended_on = '2027-09-01', ended_at = now(), ended_by = ${ADMIN_ID}::uuid, ended_by_agreement_id = ${first.id}::uuid
        where id = ${future.id}::uuid`, rejectsWith(/coverage ends only when a later version/));

      // Two later versions approved at once: one wins and coverage never overlaps.
      const rivals = await Promise.all(['2029-01-01', '2029-06-01'].map((from, i) => claim({
        contractRef: `QA-BB-2029-${i}`, effectiveFrom: from, effectiveUntil: undefined, supersedesAgreementId: future.id,
      })));
      const raced = await Promise.all(rivals.map(({ id }) => post(`/${id}/verify`, administrator, {})));
      assert.deepEqual(raced.map(({ status }) => status).sort(), [200, 409]);
      const [{ overlaps }] = await client`
        select count(*)::int as overlaps from pricing.supplier_agreements a join pricing.supplier_agreements b
          on a.supplier_id = b.supplier_id and a.scope = b.scope and a.id < b.id
        where a.verification_status = 'verified' and b.verification_status = 'verified'
          and daterange(a.effective_from, least(a.effective_until, a.ended_on), '[]')
            && daterange(b.effective_from, least(b.effective_until, b.ended_on), '[]')`;
      assert.equal(overlaps, 0);
      assert.equal((await authority('qa-bedbank', '2028-06-01')).agreementId, future.id);

      // Immediate revocation still removes authority at once.
      const revoked = await post(`/${current.agreementId}/revoke`, administrator, { reason: 'Contract withdrawn early' });
      assert.equal(revoked.status, 200);
      assert.equal((await authority('qa-bedbank', '2027-09-30')).reason, 'no_verified_agreement');
      assert.equal((await authority('qa-bedbank', '2027-10-01')).agreementId, future.id);
    });

    await t.test('inactive suppliers have no authority and cannot be verified', async () => {
      const dormant = await claim({ supplier: 'qa-dormant', contractRef: 'QA-DORMANT' });
      const refused = await post(`/${dormant.id}/verify`, administrator, {});
      assert.equal(refused.status, 409);
      assert.match(refused.json.detail, /not active/);
      assert.equal((await authority('qa-dormant', '2027-03-01')).reason, 'inactive_supplier');
      assert.equal((await authority('qa-direct', '2027-03-01')).authorized, true);
      await client`update pricing.suppliers set is_active = false where code = 'qa-direct'`;
      try {
        assert.equal((await authority('qa-direct', '2027-03-01')).reason, 'inactive_supplier');
      } finally {
        await client`update pricing.suppliers set is_active = true where code = 'qa-direct'`;
      }
      assert.equal((await authority('qa-direct', '2027-03-01')).authorized, true);
    });

    await t.test('terms, provenance, and history cannot be edited or deleted in the database', async () => {
      await assert.rejects(client`update pricing.supplier_agreements set commission_percent = 1 where id = ${first.id}::uuid`,
        rejectsWith(/immutable/));
      await assert.rejects(client`update pricing.supplier_agreements set verification_status = 'verified' where id = ${first.id}::uuid`,
        rejectsWith(/can move only/));
      await assert.rejects(client`delete from pricing.supplier_agreements where id = ${first.id}::uuid`,
        rejectsWith(/kept as history/));
      const [{ id: supplierId }] = await client<{ id: string }[]>`select id::text from pricing.suppliers where code = 'qa-bedbank'`;
      await assert.rejects(client`
        insert into pricing.supplier_agreements (supplier_id, contract_ref, source_type, source_ref, merchant_of_record,
          pricing_model, booking_channel, effective_from, verification_status, verified_at, verified_by, retrieved_on)
        values (${supplierId}::uuid, 'QA-DIRECT-INSERT', 'other', 'ref', 'helm', 'net', 'email', '2030-01-01', 'verified',
          now(), ${ADMIN_ID}::uuid, '2026-12-20')`, rejectsWith(/recorded as claimed/));
      await assert.rejects(client`
        insert into pricing.supplier_agreements (supplier_id, contract_ref, source_type, source_ref, merchant_of_record,
          pricing_model, booking_channel, effective_from, effective_until)
        values (${supplierId}::uuid, 'QA-BAD-DATES', 'other', 'ref', 'helm', 'net', 'email', '2030-01-02', '2030-01-01')`,
        rejectsWith(/supplier_agreements_dates/));
    });

    await t.test('agreements leave catalog IDs, mappings, and the approved manual rate unchanged', async () => {
      assert.deepEqual(await state(), before);
      const [manual] = await client`select amount::text, verification_status, rate_origin from pricing.offer_rate_versions
        where id = ${manualRate!.id}::uuid`;
      assert.deepEqual({ ...manual }, { amount: '180.000000', verification_status: 'manual_verified', rate_origin: 'manual_override' });
    });
  } catch (err) {
    primaryError = err;
    throw err;
  } finally {
    try {
      await app?.close();
      await nestClient?.end({ timeout: 1 }).catch(() => undefined);
      await locker?.end({ timeout: 1 });
      await db?.end({ timeout: 1 });
      await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`);
      await admin.unsafe(`drop database if exists "${freshDb}" with (force)`);
    } catch (cleanupError) {
      if (!primaryError) throw cleanupError;
    } finally {
      await admin.end({ timeout: 1 });
    }
  }
});
