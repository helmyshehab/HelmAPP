/**
 * Exact-unit evidence and unit manual-price workflows through real Nest HTTP guards.
 * Disposable Postgres database with synthetic fixtures. Skips when DATABASE_URL is not set.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';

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

async function prepareDatabase(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const client = postgres(targetUrl, { max: 1, onnotice() {} });
  try {
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    await client.unsafe(readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8'));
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

test('unit evidence and manual prices through admin HTTP, guarded writes, and the estimate read path', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_unit_admin_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const disposableUrl = url.toString();
    await prepareDatabase(disposableUrl);

    fixture = postgres(disposableUrl, { max: 1, onnotice() {} });
    await fixture`select set_config('catalog.content_write_helper', '1', false)`;
    await fixture`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2), ('IDR', 'Rupiah', 'روبية', 2)
      on conflict (code) do nothing
    `;
    await fixture`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('ID', 'Indonesia', 'إندونيسيا', 'IDR')
      on conflict (code) do nothing
    `;
    const destId = randomUUID();
    const resortId = randomUUID();
    const otherPlaceId = randomUUID();
    const poolVillaId = randomUUID();
    const roomId = randomUUID();
    const otherVillaId = randomUUID();
    const villaOfferId = randomUUID();
    const roomOfferId = randomUUID();
    await fixture`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, ${'qa-canggu-' + destId.slice(0, 8)}, 'QA Canggu', 'تشانغو', 'ID', 'draft')
    `;
    await publish(fixture, 'catalog.destinations', destId);
    await fixture`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values
        (${resortId}::uuid, ${destId}::uuid, 'accommodation', ${'qa-resort-' + resortId.slice(0, 8)}, 'QA Rice Field Resort', 'منتجع', 'draft'),
        (${otherPlaceId}::uuid, ${destId}::uuid, 'accommodation', ${'qa-other-' + otherPlaceId.slice(0, 8)}, 'QA Other Villas', 'فلل', 'draft')
    `;
    await publish(fixture, 'catalog.places', resortId);
    await publish(fixture, 'catalog.places', otherPlaceId);
    await fixture`
      insert into catalog.accommodation_units (
        id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
      ) values
        (${poolVillaId}::uuid, ${resortId}::uuid, 'pool-villa', 'One-Bedroom Pool Villa', 'فيلا', 'whole_unit', 2, 2, 0),
        (${roomId}::uuid, ${resortId}::uuid, 'deluxe-room', 'Deluxe Room', 'غرفة', 'room', 2, 2, 0),
        (${otherVillaId}::uuid, ${otherPlaceId}::uuid, 'villa', 'Garden Villa', 'فيلا', 'whole_unit', 2, 2, 0)
    `;
    await fixture`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
      values
        (${villaOfferId}::uuid, 'accommodation_unit', ${poolVillaId}::uuid, 'villa-bar', 'Pool Villa BAR', 'available'),
        (${roomOfferId}::uuid, 'accommodation_unit', ${roomId}::uuid, 'room-bar', 'Deluxe BAR', 'available')
    `;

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
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { UnitRateIngestService } = await import('../src/modules/pricing/application/unit-rate-ingest.service.ts');
    const { EstimateService } = await import('../src/modules/pricing/application/estimate.service.ts');
    const { PricingRepository } = await import('../src/modules/pricing/infrastructure/pricing.repository.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;

    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const adminToken = await auth.issueAccessToken({ userId: ADMIN_ID, email: 'demo.admin@helm.local' });
    const ingest = nestApp.get(UnitRateIngestService);
    const estimates = nestApp.get(EstimateService);
    const pricing = nestApp.get(PricingRepository);

    const unitPath = (unitId: string) => `/v1/admin/catalog/accommodation-units/${unitId}`;
    const poolClaim = (state: string, extra: Json = {}) => ({
      fieldKey: 'pool_access',
      claimedValue: { poolAccess: 'private_exclusive' },
      evidenceState: state,
      sourceType: 'official_website',
      sourceUrl: 'https://example.test/resort/villas/one-bedroom',
      retrievedOn: '2026-12-18',
      ...extra,
    });
    const identityClaim = (state: string) => ({
      fieldKey: 'exact_unit_identity',
      claimedValue: { unitName: 'One-Bedroom Pool Villa', supplierUnitRef: 'OBPV' },
      evidenceState: state,
      sourceType: 'direct_confirmation',
      sourceRef: 'email:reservations-2026-12-18',
      retrievedOn: '2026-12-18',
    });
    const evidenceCount = async (unitId: string) => {
      const [row] = await fixture!`select count(*)::int as n from catalog.accommodation_unit_evidence where accommodation_unit_id = ${unitId}::uuid`;
      return row!.n as number;
    };

    // --- Authorization ---------------------------------------------------
    assert.equal((await httpJson(baseUrl, 'GET', `${unitPath(poolVillaId)}/evidence`, null)).status, 401);
    const customerPost = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, customer, poolClaim('claimed'));
    assert.equal(customerPost.status, 403, JSON.stringify(customerPost.json));
    const operatorVerified = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, operator, poolClaim('verified'));
    assert.equal(operatorVerified.status, 403, JSON.stringify(operatorVerified.json));
    assert.equal(operatorVerified.json.code, 'FORBIDDEN');
    assert.equal(await evidenceCount(poolVillaId), 0);

    const operatorClaim = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, operator, poolClaim('claimed'));
    assert.equal(operatorClaim.status, 201, JSON.stringify(operatorClaim.json));
    assert.equal(operatorClaim.json.evidenceState, 'claimed');
    assert.equal(operatorClaim.json.verifiedBy, null);
    assert.equal(operatorClaim.json.createdBy, OPERATOR_ID);
    const replayedClaim = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, operator, poolClaim('claimed'));
    assert.equal(replayedClaim.status, 201, JSON.stringify(replayedClaim.json));
    assert.equal(replayedClaim.json.id, operatorClaim.json.id, 'an identical replay returns the existing claim');
    assert.equal(await evidenceCount(poolVillaId), 1);

    const roomClaim = poolClaim('claimed', { claimedValue: { poolAccess: 'shared_only' }, sourceUrl: 'https://example.test/resort/rooms/deluxe' });
    const concurrent = await Promise.all(
      Array.from({ length: 6 }, () => httpJson(baseUrl, 'POST', `${unitPath(roomId)}/evidence`, operator, roomClaim)),
    );
    assert.ok(concurrent.every((res) => res.status === 201), JSON.stringify(concurrent.map((res) => res.json)));
    assert.equal(new Set(concurrent.map((res) => res.json.id)).size, 1, 'concurrent identical claims share one row');
    assert.equal(await evidenceCount(roomId), 1);
    const changedClaim = await httpJson(baseUrl, 'POST', `${unitPath(roomId)}/evidence`, operator,
      { ...roomClaim, notes: 'Rechecked the room page' });
    assert.equal(changedClaim.status, 201, JSON.stringify(changedClaim.json));
    assert.notEqual(changedClaim.json.id, concurrent[0]!.json.id, 'a changed claim adds a history row');
    assert.equal(await evidenceCount(roomId), 2);

    const operatorLink = await httpJson(baseUrl, 'PUT', `${unitPath(poolVillaId)}/evidence-links`, operator, {
      poolEvidenceId: operatorClaim.json.id,
    });
    assert.equal(operatorLink.status, 403, JSON.stringify(operatorLink.json));

    const manualBody = {
      occupancyCode: 'whole',
      amountKind: 'supplier_provided',
      amount: '350.00',
      currency: 'USD',
      taxInclusion: 'inclusive',
      effectiveFrom: '2027-07-01',
      effectiveUntil: '2027-08-01',
      reason: 'Negotiated July villa rate with the resort',
      sourceRef: 'contract:qa-2027-07',
    };
    const operatorApprove = await httpJson(
      baseUrl, 'POST', `${unitPath(poolVillaId)}/offers/${villaOfferId}/manual-prices`, operator, manualBody,
    );
    assert.equal(operatorApprove.status, 403, JSON.stringify(operatorApprove.json));
    const customerList = await httpJson(baseUrl, 'GET', `${unitPath(poolVillaId)}/manual-prices`, customer);
    assert.equal(customerList.status, 403);

    // --- Evidence ----------------------------------------------------------
    const missingDate = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, adminToken,
      poolClaim('verified', { retrievedOn: undefined }));
    assert.equal(missingDate.status, 400, JSON.stringify(missingDate.json));
    const noSource = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, adminToken,
      poolClaim('claimed', { sourceUrl: undefined }));
    assert.equal(noSource.status, 400, JSON.stringify(noSource.json));
    const unknownUnit = await httpJson(baseUrl, 'POST', `${unitPath(randomUUID())}/evidence`, adminToken, poolClaim('claimed'));
    assert.equal(unknownUnit.status, 404, JSON.stringify(unknownUnit.json));

    const villaPool = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, adminToken, poolClaim('verified'));
    assert.equal(villaPool.status, 201, JSON.stringify(villaPool.json));
    assert.equal(villaPool.json.verifiedBy, ADMIN_ID);
    assert.match(villaPool.json.verifiedAt, /^\d{4}-\d{2}-\d{2}$/);
    const villaIdentity = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, adminToken, identityClaim('verified'));
    assert.equal(villaIdentity.status, 201, JSON.stringify(villaIdentity.json));
    const otherPool = await httpJson(baseUrl, 'POST', `${unitPath(otherVillaId)}/evidence`, adminToken, poolClaim('verified'));
    assert.equal(otherPool.status, 201, JSON.stringify(otherPool.json));

    const wrongUnit = await httpJson(baseUrl, 'PUT', `${unitPath(poolVillaId)}/evidence-links`, adminToken, {
      poolEvidenceId: otherPool.json.id,
      exactUnitEvidenceId: villaIdentity.json.id,
    });
    assert.equal(wrongUnit.status, 400, JSON.stringify(wrongUnit.json));
    assert.match(wrongUnit.json.detail, /different accommodation unit/);
    const unverifiedLink = await httpJson(baseUrl, 'PUT', `${unitPath(poolVillaId)}/evidence-links`, adminToken, {
      poolEvidenceId: operatorClaim.json.id,
    });
    assert.equal(unverifiedLink.status, 400, JSON.stringify(unverifiedLink.json));
    const poolOnly = await httpJson(baseUrl, 'PUT', `${unitPath(poolVillaId)}/evidence-links`, adminToken, {
      poolEvidenceId: villaPool.json.id,
    });
    assert.equal(poolOnly.status, 200, JSON.stringify(poolOnly.json));
    assert.equal(poolOnly.json.poolAccess, 'private_exclusive');
    assert.equal(poolOnly.json.verifiedPrivatePoolVilla, false, 'pool evidence alone does not verify the exact unit');

    const linked = await httpJson(baseUrl, 'PUT', `${unitPath(poolVillaId)}/evidence-links`, adminToken, {
      exactUnitEvidenceId: villaIdentity.json.id,
    });
    assert.equal(linked.status, 200, JSON.stringify(linked.json));
    assert.equal(linked.json.verifiedPrivatePoolVilla, true);

    // A later rejection of the linked identity withdraws the qualification; history stays.
    const rejected = await httpJson(baseUrl, 'POST', `${unitPath(poolVillaId)}/evidence`, adminToken, identityClaim('rejected'));
    assert.equal(rejected.status, 201, JSON.stringify(rejected.json));
    assert.equal((await pricing.getAccommodationUnit(poolVillaId))?.verifiedPrivatePoolVilla, false);
    const relinked = await httpJson(baseUrl, 'PUT', `${unitPath(poolVillaId)}/evidence-links`, adminToken, {
      exactUnitEvidenceId: villaIdentity.json.id,
    });
    assert.equal(relinked.json.verifiedPrivatePoolVilla, true);

    const history = await httpJson(baseUrl, 'GET', `${unitPath(poolVillaId)}/evidence`, operator);
    assert.equal(history.status, 200);
    assert.equal(history.json.evidence.length, 4);
    assert.deepEqual(
      history.json.evidence.map((row: Json) => `${row.fieldKey}:${row.evidenceState}`).sort(),
      ['exact_unit_identity:rejected', 'exact_unit_identity:verified', 'pool_access:claimed', 'pool_access:verified'],
    );
    assert.equal((await pricing.getAccommodationUnit(otherVillaId))?.poolAccess, 'unknown');

    // --- Automated unit rates through the backend boundary ----------------
    const automated = (extra: Json) => ingest.recordUnitRate({
      accommodationUnitId: poolVillaId,
      offerId: villaOfferId,
      rateOrigin: 'automated_observation',
      priceComponent: 'base',
      partyBasis: 'unit',
      occupancyCode: 'whole',
      priceUnit: 'per_night',
      amountKind: 'sampled_estimate',
      amount: 300,
      currency: 'USD',
      taxInclusion: 'inclusive',
      effectiveFrom: '2027-07-01',
      effectiveUntil: null,
      sourceRef: 'qa-feed:villa',
      ...extra,
    });
    const badRequest = (err: Json) => err.getStatus?.() === 400;
    assert.equal((await automated({})).outcome, 'inserted');
    await assert.rejects(() => automated({ offerId: roomOfferId }), badRequest);
    await assert.rejects(() => automated({ accommodationUnitId: undefined }), badRequest);
    await assert.rejects(() => automated({ sourceRef: undefined }), badRequest);
    await assert.rejects(() => automated({ rateOrigin: 'manual_override' }), badRequest);

    // --- Manual override approval -----------------------------------------
    const wrongOffer = await httpJson(
      baseUrl, 'POST', `${unitPath(poolVillaId)}/offers/${roomOfferId}/manual-prices`, adminToken, manualBody,
    );
    assert.equal(wrongOffer.status, 400, JSON.stringify(wrongOffer.json));
    const approved = await httpJson(
      baseUrl, 'POST', `${unitPath(poolVillaId)}/offers/${villaOfferId}/manual-prices`, adminToken, manualBody,
    );
    assert.equal(approved.status, 201, JSON.stringify(approved.json));
    const manualId = approved.json.id as string;
    assert.equal(approved.json.amount, '350.000000');
    assert.equal(approved.json.currency, 'USD');
    assert.equal(approved.json.effectiveFrom, '2027-07-01');
    assert.equal(approved.json.effectiveUntil, '2027-08-01');
    assert.equal(approved.json.approvedBy, ADMIN_ID);
    assert.equal(approved.json.reason, manualBody.reason);
    assert.equal(approved.json.verificationStatus, 'manual_verified');
    assert.equal(approved.json.superseded.length, 1);
    assert.equal(approved.json.superseded[0].rateOrigin, 'automated_observation');

    const overlapping = await httpJson(
      baseUrl, 'POST', `${unitPath(poolVillaId)}/offers/${villaOfferId}/manual-prices`, adminToken,
      { ...manualBody, effectiveFrom: '2027-07-20', effectiveUntil: '2027-08-10' },
    );
    assert.equal(overlapping.status, 409, JSON.stringify(overlapping.json));

    const rateHistory = async () => {
      const [row] = await fixture!`
        select jsonb_agg(to_jsonb(r) order by r.id) as rows
        from pricing.offer_rate_versions r where r.offer_id = ${villaOfferId}::uuid
      `;
      return row!.rows;
    };
    const beforeAutomated = await rateHistory();
    assert.deepEqual(
      await automated({ rateOrigin: 'research_import', amount: null, amountKind: 'unknown', effectiveUntil: '2027-08-01' }),
      { outcome: 'skipped_null_amount', rateVersionId: null },
    );
    assert.deepEqual(
      await automated({ amount: 290, effectiveFrom: '2027-07-10', effectiveUntil: '2027-07-13' }),
      { outcome: 'preserved_manual_override', rateVersionId: manualId },
    );
    assert.deepEqual(await rateHistory(), beforeAutomated);

    const selectedJuly = await pricing.selectOfferRate({ offerId: villaOfferId, onDate: '2027-07-11', occupancyCode: 'whole' });
    assert.equal(selectedJuly?.id, manualId);
    assert.equal(selectedJuly?.rateOrigin, 'manual_override');
    const selectedAugust = await pricing.selectOfferRate({ offerId: villaOfferId, onDate: '2027-08-05', occupancyCode: 'whole' });
    assert.equal(selectedAugust?.amount, 300, 'the automated tail after the override is kept');
    assert.equal(selectedAugust?.rateOrigin, 'automated_observation');

    const estimateRequest = {
      party: { adults: 2, children: 0 },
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
    };
    const manualEstimate = await estimates.calculate(estimateRequest);
    const manualNights = manualEstimate.lineItems.filter((line) => line.kind === 'accommodation_night');
    assert.equal(manualNights.length, 3);
    assert.ok(manualNights.every((line) => line.rateVersionRef === manualId && line.sourceAmount === '350'));

    // --- Release ------------------------------------------------------------
    const releasePath = `${unitPath(poolVillaId)}/offers/${villaOfferId}/manual-prices/${manualId}/release`;
    const operatorRelease = await httpJson(baseUrl, 'POST', releasePath, operator, { reason: 'Resort withdrew the negotiated rate' });
    assert.equal(operatorRelease.status, 403, JSON.stringify(operatorRelease.json));
    const wrongUnitRelease = await httpJson(
      baseUrl, 'POST', `${unitPath(roomId)}/offers/${villaOfferId}/manual-prices/${manualId}/release`, adminToken,
      { reason: 'Resort withdrew the negotiated rate' },
    );
    assert.equal(wrongUnitRelease.status, 404, JSON.stringify(wrongUnitRelease.json));
    const released = await httpJson(baseUrl, 'POST', releasePath, adminToken, { reason: 'Resort withdrew the negotiated rate' });
    assert.equal(released.status, 201, JSON.stringify(released.json));
    assert.equal(released.json.id, manualId);
    assert.equal(released.json.verificationStatus, 'rejected');
    assert.equal(released.json.releasedBy, ADMIN_ID);
    assert.equal(released.json.releaseReason, 'Resort withdrew the negotiated rate');
    assert.equal(released.json.amount, '350.000000');
    assert.equal(released.json.effectiveFrom, '2027-07-01');
    assert.equal(released.json.effectiveUntil, '2027-08-01');
    assert.equal(released.json.approvedBy, ADMIN_ID);
    const releasedAgain = await httpJson(baseUrl, 'POST', releasePath, adminToken, { reason: 'Resort withdrew the negotiated rate' });
    assert.equal(releasedAgain.status, 409, JSON.stringify(releasedAgain.json));

    const listed = await httpJson(baseUrl, 'GET', `${unitPath(poolVillaId)}/manual-prices`, operator);
    assert.equal(listed.status, 200);
    assert.equal(listed.json.items.length, 1);
    assert.equal(listed.json.items[0].id, manualId);
    assert.equal(listed.json.items[0].releaseReason, 'Resort withdrew the negotiated rate');

    // After release the window is open to new automated input; the released row stays.
    assert.equal(await pricing.selectOfferRate({ offerId: villaOfferId, onDate: '2027-07-11', occupancyCode: 'whole' }), null);
    const afterRelease = await automated({ amount: 295, effectiveFrom: '2027-07-10', effectiveUntil: '2027-07-13' });
    assert.equal(afterRelease.outcome, 'inserted');
    const automatedEstimate = await estimates.calculate(estimateRequest);
    const automatedNights = automatedEstimate.lineItems.filter((line) => line.kind === 'accommodation_night');
    assert.ok(automatedNights.every((line) => line.rateVersionRef === afterRelease.rateVersionId && line.sourceAmount === '295'));
    const [kept] = await fixture`
      select amount::text, effective_from::text, effective_until::text, approved_by::text, override_reason
      from pricing.offer_rate_versions where id = ${manualId}::uuid
    `;
    assert.deepEqual({ ...kept }, {
      amount: '350.000000', effective_from: '2027-07-01', effective_until: '2027-08-01',
      approved_by: ADMIN_ID, override_reason: manualBody.reason,
    });

    // --- Audit -------------------------------------------------------------
    const audits = await fixture`
      select action, actor_user_id::text as actor, entity_type, entity_id::text as entity
      from ops.audit_events
      where action like 'catalog.accommodation_unit.%' or action like 'pricing.manual_override.%'
      order by created_at, id
    `;
    const actions = audits.map((row) => `${row.action}:${row.actor}`);
    assert.ok(actions.includes(`catalog.accommodation_unit.evidence_record:${OPERATOR_ID}`));
    assert.ok(actions.includes(`catalog.accommodation_unit.evidence_link:${ADMIN_ID}`));
    assert.ok(actions.includes(`pricing.manual_override.approve:${ADMIN_ID}`));
    assert.ok(actions.includes(`pricing.manual_override.release:${ADMIN_ID}`));
    assert.equal(audits.filter((row) => row.entity === manualId).length, 2);
    assert.ok(!actions.some((action) => action.endsWith(CUSTOMER_ID)), 'forbidden requests leave no audit trail');

    if (nestClient) await nestClient.end({ timeout: 5 });
    nestClient = undefined;
    await nestApp.close();
    app = undefined;
  } catch (err) {
    primaryError = err;
  } finally {
    if (fixture) await fixture.end({ timeout: 1 }).catch(() => undefined);
    if (nestClient) await nestClient.end({ timeout: 5 }).catch(() => undefined);
    if (app) await app.close().catch(() => undefined);
    await admin
      .unsafe(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, [disposableDb])
      .catch(() => undefined);
    await admin.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await admin.end({ timeout: 1 });
  }
  if (primaryError) throw primaryError;
});
