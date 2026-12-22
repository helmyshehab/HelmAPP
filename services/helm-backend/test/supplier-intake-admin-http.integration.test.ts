/**
 * Staff supplier intake through real Nest HTTP guards: preview, explicit apply, role checks, and audit records for
 * supplier mappings and single-stay exact-unit quotes. Disposable Postgres database with synthetic fixtures; no
 * supplier is called. Skips when DATABASE_URL is not set.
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

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';
const SUPPLIER = 'qa-bedbank';
const CHECK_IN = '2027-04-10';
const CHECK_OUT = '2027-04-13';

type Json = Record<string, any>;

async function httpJson(baseUrl: string, route: string, token: string | null, body?: unknown) {
  const res = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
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

test('staff supplier intake previews, applies with an audit record, and enforces roles', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_intake_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let locker: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const disposableUrl = url.toString();
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    fixture = postgres(disposableUrl, { max: 1, onnotice() {} });
    const db = fixture;
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await db.unsafe(readFileSync(path.join(repoRoot, 'supabase/migrations', file), 'utf8'));
    }
    await db.unsafe(readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8'));

    // Existing catalog, evidence, an approved manual rate, and a public observation.
    await db`select set_config('catalog.content_write_helper', '1', false)`;
    await db`insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict (code) do nothing`;
    await db`insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'USD') on conflict (code) do nothing`;
    await db`insert into pricing.suppliers (code, name_en) values (${SUPPLIER}, 'QA bed bank')`;
    const [dest] = await db<{ id: string }[]>`
      insert into catalog.destinations (slug, name_en, name_ar, country_code, lifecycle_status)
      values ('qa-intake-city', 'QA Intake City', 'مدينة', 'TH', 'draft') returning id::text`;
    const [hotel] = await db<{ id: string }[]>`
      insert into catalog.places (destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${dest!.id}::uuid, 'accommodation', 'qa-intake-hotel', 'QA Intake Hotel', 'فندق', 'draft') returning id::text`;
    const unit = async (slug: string, name: string) => {
      const [row] = await db<{ id: string }[]>`
        insert into catalog.accommodation_units (place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults)
        values (${hotel!.id}::uuid, ${slug}, ${name}, ${name}, 'room', 2, 2) returning id::text`;
      const [evidence] = await db<{ id: string }[]>`
        insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value,
          evidence_state, source_type, source_ref, retrieved_on, verified_at)
        values (${row!.id}::uuid, 'exact_unit_identity', ${db.json({ unitName: name })},
          'verified', 'direct_confirmation', 'qa-hotel-letter', '2026-12-20', '2026-12-20')
        returning id::text`;
      await db`update catalog.accommodation_units set exact_unit_evidence_id = ${evidence!.id}::uuid where id = ${row!.id}::uuid`;
      const [offer] = await db<{ id: string }[]>`
        insert into pricing.offers (subject_kind, accommodation_unit_id, code, name_en, availability_status)
        values ('accommodation_unit', ${row!.id}::uuid, 'bar', 'Best available', 'available') returning id::text`;
      return { id: row!.id, evidenceId: evidence!.id, offerId: offer!.id };
    };
    const king = await unit('deluxe-king', 'Deluxe King Room');
    const twin = await unit('deluxe-twin', 'Deluxe Twin Room');
    const [manualRate] = await db<{ id: string }[]>`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${king.offerId}::uuid, 1, 'base', 'unit', '2a', 'per_night', 'supplier_provided', 180, 'USD', 'inclusive',
        '2027-04-01', '2027-05-01', 'staff:qa', '2026-12-20', 'manual_verified', 'manual_override', 'Negotiated rate', now()
      ) returning id::text`;
    await db`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at, displayed_total
      ) values (
        ${king.id}::uuid, '2026-12-20', '2026-12-01', '2a', 'per_stay', 600, 'USD', 'inclusive', false,
        'research_public_observation', 'https://example.test/king', 'exact_unit_stay', 'Room Only',
        ${CHECK_IN}, ${CHECK_OUT}, 2, 0, '2026-12-20T09:00:00Z', 600
      )`;
    const catalogState = async () => [...(await db`
      select
        (select md5(string_agg(to_jsonb(p)::text, ',' order by id)) from catalog.places p) as places,
        (select md5(string_agg(to_jsonb(u)::text, ',' order by id)) from catalog.accommodation_units u) as units,
        (select md5(string_agg(to_jsonb(e)::text, ',' order by id)) from catalog.accommodation_unit_evidence e) as evidence,
        (select md5(string_agg(to_jsonb(o)::text, ',' order by id)) from pricing.offers o) as offers,
        (select md5(string_agg(to_jsonb(r)::text, ',' order by id)) from pricing.offer_rate_versions r) as rates,
        (select md5(string_agg(to_jsonb(o)::text, ',' order by id)) from pricing.rate_observations o) as observations`)];
    const catalogBefore = await catalogState();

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
    const { exactUnitQuoteKey } = await import('../src/modules/planner/domain/quotes/exact-unit-quote.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    assert.notEqual(process.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED, 'true');

    const baseUrl = (await nestApp.getUrl()) + '/v1/admin/supplier-intake';
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const administrator = await auth.issueAccessToken({ userId: ADMIN_ID, email: 'demo.admin@helm.local' });
    const { SupplierIntakeService } = await import('../src/modules/planner/application/supplier-intake.service.ts');
    const intake = nestApp.get(SupplierIntakeService);
    locker = postgres(disposableUrl, { max: 1, onnotice() {} });
    const call = (route: string, token: string | null, body?: unknown) => httpJson(baseUrl, route, token, body);
    const stillPending = (pending: Promise<unknown>) =>
      Promise.race([pending.then(() => false, () => false), sleep(500).then(() => true)]);
    const [{ id: supplierId }] = await db<{ id: string }[]>`select id::text from pricing.suppliers where code = ${SUPPLIER}`;
    const activeMapping = async (level: string, externalId: string) => (await db<{ id: string }[]>`
      select id::text from pricing.supplier_inventory_mappings
      where mapping_level = ${level} and external_id = ${externalId} and verification_status <> 'rejected'
        and (${level} <> 'rate_plan' or accommodation_unit_id = ${king.id}::uuid)`)[0]!.id;
    const rejectInSql = (sql: postgres.Sql, id: string) => sql`
      update pricing.supplier_inventory_mappings
      set verification_status = 'rejected', rejected_at = now(), rejected_by = ${ADMIN_ID}::uuid,
          rejection_reason = 'Concurrent staff rejection'
      where id = ${id}::uuid`;
    const remap = async () => {
      const { json: preview } = await call('/mappings/preview', operator, { mappings });
      const applied = await call('/mappings/apply', administrator, { previewDigest: preview.previewDigest, mappings });
      assert.equal(applied.status, 200, JSON.stringify(applied.json));
    };
    const audits = async (action: string) => [...(await db<{ actor: string; entityId: string; after: Json }[]>`
      select actor_user_id::text as actor, entity_id::text as "entityId", after_json as after
      from ops.audit_events where action = ${action} order by created_at, id`)];
    const mappingCount = async () => Number((await db`select count(*)::int as n from pricing.supplier_inventory_mappings`)[0]!.n);

    const mappings = {
      supplier: SUPPLIER, source: { type: 'supplier_extranet', ref: 'qa-extranet-export-2026-12-22', retrievedOn: '2026-12-22' },
      properties: [{ externalId: 'HTL-1', placeId: hotel!.id, status: 'verified', units: [
        { externalId: 'KING', unitId: king.id, unitEvidenceId: king.evidenceId, status: 'verified',
          ratePlans: [{ externalId: 'BAR', offerId: king.offerId, status: 'verified' }] },
        { externalId: 'TWIN', unitId: twin.id, unitEvidenceId: twin.evidenceId, status: 'verified',
          ratePlans: [{ externalId: 'BAR', offerId: twin.offerId, status: 'verified' }] },
      ] }],
    };

    await t.test('mapping preview is staff-only, writes nothing, and names the HELM records', async () => {
      assert.equal((await call('/mappings/preview', null, { mappings })).status, 401);
      assert.equal((await call('/mappings/preview', customer, { mappings })).status, 403);
      const preview = await call('/mappings/preview', operator, { mappings });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      assert.match(preview.json.previewDigest, /^[0-9a-f]{64}$/);
      assert.equal(preview.json.applicable, true);
      assert.deepEqual(preview.json.rows.map((row: Json) => [row.path, row.outcome]), [
        ['HTL-1', 'inserted'], ['HTL-1/KING', 'inserted'], ['HTL-1/KING/BAR', 'inserted'],
        ['HTL-1/TWIN', 'inserted'], ['HTL-1/TWIN/BAR', 'inserted'],
      ]);
      const labels = Object.fromEntries(preview.json.targets.map((target: Json) => [target.id, target.label]));
      assert.deepEqual([labels[hotel!.id], labels[king.id], labels[twin.offerId]], ['QA Intake Hotel', 'Deluxe King Room', 'bar']);
      assert.equal(await mappingCount(), 0);
      assert.deepEqual(await audits('pricing.supplier_mappings.apply'), []);
      const invalid = await call('/mappings/preview', operator, { mappings: { ...mappings, supplier: '' } });
      assert.equal(invalid.status, 400);
    });

    await t.test('mapping apply needs an administrator and the previewed payload, and is audited', async () => {
      const { json: preview } = await call('/mappings/preview', operator, { mappings });
      assert.equal((await call('/mappings/apply', operator, { previewDigest: preview.previewDigest, mappings })).status, 403);
      assert.equal((await call('/mappings/apply', administrator, { mappings })).status, 400);
      const edited = { ...mappings, source: { ...mappings.source, ref: 'edited-after-preview' } };
      const stale = await call('/mappings/apply', administrator, { previewDigest: preview.previewDigest, mappings: edited });
      assert.equal(stale.status, 409);
      assert.match(stale.json.detail, /changed since the preview/);
      assert.equal(await mappingCount(), 0);

      // A role claimed by the caller but not granted in the database is refused inside the write transaction.
      const ungranted = { userId: randomUUID(), email: 'ungranted@helm.local', roles: ['customer', 'administrator'],
        rolesSource: 'database', tokenUse: 'access' } as never;
      await assert.rejects(intake.applyMappings(ungranted, { previewDigest: preview.previewDigest, mappings }),
        (err: Json) => err.status === 403 || err.getStatus?.() === 403);
      await assert.rejects(intake.applyQuote(ungranted, { previewDigest: 'a'.repeat(64), quote: {} }),
        (err: Json) => err.status === 403 || err.getStatus?.() === 403);
      assert.equal(await mappingCount(), 0);
      assert.deepEqual(await audits('pricing.supplier_mappings.apply'), []);

      const applied = await call('/mappings/apply', administrator, { previewDigest: preview.previewDigest, mappings });
      assert.equal(applied.status, 200, JSON.stringify(applied.json));
      assert.ok(applied.json.rows.every((row: Json) => row.outcome === 'inserted'));
      assert.equal(await mappingCount(), 5);
      const [audit] = await audits('pricing.supplier_mappings.apply');
      assert.deepEqual([audit!.actor, audit!.entityId, audit!.after.supplier, audit!.after.previewDigest, audit!.after.outcomes],
        [ADMIN_ID, applied.json.importId, SUPPLIER, preview.previewDigest, { inserted: 5 }]);

      const replay = await call('/mappings/apply', administrator, { previewDigest: preview.previewDigest, mappings });
      assert.equal(replay.status, 409);
      assert.match(replay.json.detail, /already applied/);
      const { json: unchangedPreview } = await call('/mappings/preview', operator, { mappings });
      assert.ok(unchangedPreview.rows.every((row: Json) => row.outcome === 'unchanged'));
      const noop = await call('/mappings/apply', administrator, { previewDigest: unchangedPreview.previewDigest, mappings });
      assert.equal(noop.status, 200);
      assert.equal(noop.json.importId, null);
      assert.equal(await mappingCount(), 5);
      assert.equal((await audits('pricing.supplier_mappings.apply')).length, 1);
    });

    await t.test('a conflicting import previews as not applicable and applies nothing', async () => {
      const conflicting = { ...mappings, properties: [{ ...mappings.properties[0]!, units: [
        { externalId: 'KING', unitId: twin.id, unitEvidenceId: twin.evidenceId, status: 'verified', ratePlans: [] },
      ] }] };
      const { json: preview } = await call('/mappings/preview', operator, { mappings: conflicting });
      assert.equal(preview.applicable, false);
      assert.equal(preview.rows.find((row: Json) => row.path === 'HTL-1/KING').outcome, 'conflict');
      const auditsBefore = (await audits('pricing.supplier_mappings.apply')).length;
      const refused = await call('/mappings/apply', administrator, { previewDigest: preview.previewDigest, mappings: conflicting });
      assert.equal(refused.status, 409);
      assert.match(refused.json.detail, /Nothing was applied: HTL-1\/KING conflict/);
      assert.equal(await mappingCount(), 5);
      assert.equal((await audits('pricing.supplier_mappings.apply')).length, auditsBefore);
    });

    const now = Date.now();
    let seq = 0;
    const quote = (overrides: Json = {}) => ({
      contract: 'helm.exact-unit-quote.v2', status: 'priced', quoteSource: 'supplier_rates', supplier: SUPPLIER,
      supplierQuoteRef: 'QA-Q-' + ++seq, supplierPropertyRef: 'HTL-1', supplierUnitRef: 'KING', supplierRatePlanRef: 'BAR',
      checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2, children: 0, childAges: [], units: 1, currency: 'USD',
      totalMinor: 61_500, mandatoryFeeCompleteness: 'complete',
      terms: { board: 'Breakfast included', cancellation: 'Free cancellation until 2027-04-03', payment: 'Pay now' },
      observedAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 3_600_000).toISOString(),
      ...overrides,
    });
    const pricingCounts = async () => [...(await db`
      select (select count(*)::int from pricing.offer_rate_versions) as rates,
             (select count(*)::int from pricing.rate_observations) as observations`)];

    await t.test('quote preview shows the bound room and stay; apply records it once with an audit record', async () => {
      const supplierQuote = quote();
      assert.equal((await call('/quotes/preview', customer, { quote: supplierQuote })).status, 403);
      const preview = await call('/quotes/preview', operator, { quote: supplierQuote });
      assert.equal(preview.status, 200, JSON.stringify(preview.json));
      assert.equal(preview.json.outcome, 'record');
      assert.deepEqual(
        [preview.json.stay.unitId, preview.json.stay.offerId, preview.json.stay.unitName, preview.json.stay.totalMinor,
          preview.json.stay.currency, preview.json.stay.quoteSource],
        [king.id, king.offerId, 'Deluxe King Room', 61_500, 'USD', 'supplier_rates']);
      assert.equal(preview.json.stay.payableUntil, new Date(now - 60_000 + 10 * 60_000).toISOString());
      const key = exactUnitQuoteKey(supplierQuote);
      assert.equal((await db`select count(*)::int as n from planner.provider_quote_evidence where quote_key = ${key}`)[0]!.n, 0);

      const stale = await call('/quotes/apply', operator, { previewDigest: preview.json.previewDigest,
        quote: { ...supplierQuote, totalMinor: 61_000 } });
      assert.equal(stale.status, 409);
      assert.equal(await (await call('/quotes/apply', customer, { previewDigest: preview.json.previewDigest, quote: supplierQuote })).status, 403);

      const applied = await call('/quotes/apply', operator, { previewDigest: preview.json.previewDigest, quote: supplierQuote });
      assert.equal(applied.status, 200, JSON.stringify(applied.json));
      assert.deepEqual(applied.json, { outcome: 'recorded', evidenceKey: key, unitId: king.id, offerId: king.offerId });
      const [row] = await db`select expires_at = ${supplierQuote.expiresAt}::timestamptz as "untilQuoteExpiry"
        from planner.provider_quote_evidence where quote_key = ${key}`;
      assert.equal(row!.untilQuoteExpiry, true);
      const [audit] = await audits('planner.exact_unit_quote.record');
      assert.deepEqual([audit!.actor, audit!.entityId, audit!.after.outcome, audit!.after.supplierQuoteRef, audit!.after.totalMinor],
        [OPERATOR_ID, king.offerId, 'recorded', supplierQuote.supplierQuoteRef, 61_500]);

      const replay = await call('/quotes/apply', operator, { previewDigest: preview.json.previewDigest, quote: supplierQuote });
      assert.equal(replay.status, 409);
      const again = await call('/quotes/preview', operator, { quote: supplierQuote });
      assert.equal(again.json.outcome, 'unchanged');
      const unchanged = await call('/quotes/apply', operator, { previewDigest: again.json.previewDigest, quote: supplierQuote });
      assert.equal(unchanged.json.outcome, 'unchanged');
      assert.equal((await db`select count(*)::int as n from planner.provider_quote_evidence where quote_key = ${key}`)[0]!.n, 1);
      assert.equal((await audits('planner.exact_unit_quote.record')).length, 1);
    });

    await t.test('a written supplier reply stays evidence for its own stay and never becomes a rate', async () => {
      const countsBefore = await pricingCounts();
      const written = quote({ quoteSource: 'written_quote', supplierUnitRef: 'TWIN',
        expiresAt: new Date(now + 3 * 86_400_000).toISOString() });
      const { json: preview } = await call('/quotes/preview', operator, { quote: written });
      assert.equal(preview.stay.payableUntil, written.expiresAt);
      const applied = await call('/quotes/apply', operator, { previewDigest: preview.previewDigest, quote: written });
      assert.equal(applied.json.outcome, 'recorded');
      assert.deepEqual(await pricingCounts(), countsBefore);
      for (const otherStay of [{ ...written, checkIn: '2027-04-11' }, { ...written, adults: 1 }]) {
        const [row] = await db`select count(*)::int as n from planner.provider_quote_evidence
          where quote_key = ${exactUnitQuoteKey(otherStay)}`;
        assert.equal(row!.n, 0);
        const other = await call('/quotes/preview', operator, { quote: otherStay });
        assert.equal(other.json.outcome, 'record', 'another stay or party is not covered by this reply');
      }
    });

    await t.test('unmapped, fee-incomplete, and expired quotes are refused without writing', async () => {
      const cacheBefore = (await db`select count(*)::int as n from planner.provider_quote_evidence`)[0]!.n;
      for (const [overrides, reason] of [
        [{ supplierUnitRef: 'SUITE' }, 'unmapped_inventory'],
        [{ mandatoryFeeCompleteness: 'unknown' }, 'mandatory_fees_not_complete'],
        [{ observedAt: new Date(now - 7_200_000).toISOString(), expiresAt: new Date(now - 1_000).toISOString() }, 'expired'],
        [{ contract: 'helm.exact-unit-quote.v1' }, 'invalid_quote'],
      ] as const) {
        const candidate = quote(overrides);
        const { json: preview } = await call('/quotes/preview', operator, { quote: candidate });
        assert.deepEqual([preview.outcome, preview.reason, preview.previewDigest], ['rejected', reason, null]);
        const refused = await call('/quotes/apply', operator, { previewDigest: 'a'.repeat(64), quote: candidate });
        assert.equal(refused.status, 400);
        assert.match(refused.json.detail, new RegExp('Quote not recorded: ' + reason));
      }
      assert.equal((await db`select count(*)::int as n from planner.provider_quote_evidence`)[0]!.n, cacheBefore);
    });

    await t.test('a mapping rejected between preview and apply blocks the whole batch, even concurrently', async () => {
      const applyAudits = (await audits('pricing.supplier_mappings.apply')).length;
      const kingId = await activeMapping('unit', 'KING');
      const { json: preview } = await call('/mappings/preview', operator, { mappings });
      const rejected = await call(`/mappings/${kingId}/reject`, administrator, { reason: 'Room code reassigned by supplier' });
      assert.equal(rejected.status, 200);
      const blocked = await call('/mappings/apply', administrator, { previewDigest: preview.previewDigest, mappings });
      assert.equal(blocked.status, 409, 'apply must not silently recreate a mapping rejected after the preview');
      assert.equal(await mappingCount(), 5);
      assert.equal((await db`select count(*)::int as n from pricing.supplier_inventory_mappings
        where verification_status <> 'rejected'`)[0]!.n, 3);
      assert.equal((await audits('pricing.supplier_mappings.apply')).length, applyAudits);
      await remap();
      assert.equal(await mappingCount(), 7);

      // A rejection committed while the apply waits on the supplier's import lock is seen when the apply proceeds.
      const twinId = await activeMapping('unit', 'TWIN');
      const { json: concurrentPreview } = await call('/mappings/preview', operator, { mappings });
      let pending!: Promise<Awaited<ReturnType<typeof call>>>;
      await locker!.begin(async (sql) => {
        await sql`select pg_advisory_xact_lock(hashtextextended('pricing.supplier_inventory_mappings:' || ${supplierId}, 0))`;
        await rejectInSql(sql, twinId);
        pending = call('/mappings/apply', administrator, { previewDigest: concurrentPreview.previewDigest, mappings });
        assert.equal(await stillPending(pending), true, 'apply waits for the concurrent rejection');
      });
      assert.equal((await pending).status, 409);
      assert.equal(await mappingCount(), 7);
      assert.equal((await audits('pricing.supplier_mappings.apply')).length, applyAudits + 1);
      await remap();
      assert.equal(await mappingCount(), 9);
    });

    await t.test('a quote whose mapping is rejected, remapped, or expires after preview is refused at apply', async () => {
      const cacheRows = async () => [...(await db`select quote_key, payload->>'supplierQuoteRef' as ref
        from planner.provider_quote_evidence order by quote_key`)];
      const quoteAudits = async () => (await audits('planner.exact_unit_quote.record')).length;
      const cacheBefore = await cacheRows();
      const auditsBefore = await quoteAudits();

      const first = quote();
      const { json: preview } = await call('/quotes/preview', operator, { quote: first });
      assert.equal(preview.outcome, 'record');
      await call(`/mappings/${await activeMapping('rate_plan', 'BAR')}/reject`, administrator, { reason: 'Plan withdrawn' });
      const unmapped = await call('/quotes/apply', operator, { previewDigest: preview.previewDigest, quote: first });
      assert.equal(unmapped.status, 400);
      assert.match(unmapped.json.detail, /unmapped_inventory/);
      await remap();
      const remapped = await call('/quotes/apply', operator, { previewDigest: preview.previewDigest, quote: first });
      assert.equal(remapped.status, 409, 'the preview named the rejected rate-plan mapping');
      assert.deepEqual(await cacheRows(), cacheBefore);

      const expiring = quote({ expiresAt: new Date(Date.now() + 1_500).toISOString() });
      const { json: expiringPreview } = await call('/quotes/preview', operator, { quote: expiring });
      assert.equal(expiringPreview.outcome, 'record');
      await sleep(2_000);
      const expired = await call('/quotes/apply', operator, { previewDigest: expiringPreview.previewDigest, quote: expiring });
      assert.equal(expired.status, 400);
      assert.match(expired.json.detail, /expired/);

      // A rejection in progress holds the rate-plan row; apply waits on its share lock and then sees the rejection.
      const concurrent = quote();
      const { json: concurrentPreview } = await call('/quotes/preview', operator, { quote: concurrent });
      const planId = await activeMapping('rate_plan', 'BAR');
      let pending!: Promise<Awaited<ReturnType<typeof call>>>;
      await locker!.begin(async (sql) => {
        await sql`select id from pricing.supplier_inventory_mappings where id = ${planId}::uuid for update`;
        await rejectInSql(sql, planId);
        pending = call('/quotes/apply', operator, { previewDigest: concurrentPreview.previewDigest, quote: concurrent });
        assert.equal(await stillPending(pending), true, 'apply waits for the concurrent rejection');
      });
      const blocked = await pending;
      assert.equal(blocked.status, 400);
      assert.match(blocked.json.detail, /unmapped_inventory/);
      assert.deepEqual(await cacheRows(), cacheBefore);
      assert.equal(await quoteAudits(), auditsBefore);
      await remap();
    });

    await t.test('an administrator rejects a mapping with its children, audited, and quotes stop binding', async () => {
      const [property] = await db<{ id: string }[]>`
        select id::text from pricing.supplier_inventory_mappings
        where mapping_level = 'property' and place_id = ${hotel!.id}::uuid and verification_status = 'verified'`;
      const body = { reason: 'Supplier merged this property into another listing' };
      assert.equal((await call(`/mappings/${property!.id}/reject`, operator, body)).status, 403);
      assert.equal((await call(`/mappings/${property!.id}/reject`, administrator, { reason: ' ' })).status, 400);
      const rejected = await call(`/mappings/${property!.id}/reject`, administrator, body);
      assert.equal(rejected.status, 200, JSON.stringify(rejected.json));
      assert.deepEqual(rejected.json.rejected.map((row: Json) => [row.level, row.externalId]), [
        ['property', 'HTL-1'], ['unit', 'KING'], ['unit', 'TWIN'], ['rate_plan', 'BAR'], ['rate_plan', 'BAR'],
      ]);
      const audit = (await audits('pricing.supplier_mapping.reject')).find(({ entityId }) => entityId === property!.id);
      assert.deepEqual([audit!.actor, audit!.entityId, audit!.after.reason, audit!.after.rejected.length],
        [ADMIN_ID, property!.id, body.reason, 5]);
      assert.equal((await call(`/mappings/${property!.id}/reject`, administrator, body)).status, 409);
      assert.equal((await call(`/mappings/${randomUUID()}/reject`, administrator, body)).status, 404);
      const { json: preview } = await call('/quotes/preview', operator, { quote: quote() });
      assert.deepEqual([preview.outcome, preview.reason], ['rejected', 'unmapped_inventory']);
    });

    await t.test('intake leaves catalog records, evidence, manual rates, and observations unchanged', async () => {
      assert.deepEqual(await catalogState(), catalogBefore);
      const [manual] = await db`select amount::text, verification_status, rate_origin from pricing.offer_rate_versions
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
      await fixture?.end({ timeout: 1 });
      await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch (cleanupError) {
      if (!primaryError) throw cleanupError;
    } finally {
      await admin.end({ timeout: 1 });
    }
  }
});
