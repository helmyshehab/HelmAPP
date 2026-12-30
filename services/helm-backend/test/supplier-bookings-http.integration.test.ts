/**
 * Supplier booking and cancellation records on disposable Postgres databases, through real Nest HTTP guards with mock
 * auth, mock payments, and the in-memory mock supplier: a fresh install, the migration over existing bookings, a full
 * reapply, the verified-agreement requirement, binding to the stay service, rate-plan mapping, and frozen quote,
 * confirmation and failure, idempotent retries and cancellations, the stay-confirmation guard, and audit history.
 * Synthetic fixtures only; no supplier, SerpApi, or payment provider is called. Skips when DATABASE_URL is not set.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { exactUnitQuoteDigest, type ExactUnitQuotePayload } from '../src/modules/planner/domain/quotes/exact-unit-quote.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const migrationsDir = path.join(repoRoot, 'supabase/migrations');
const BOOKING_MIGRATION = '20261222170000_supplier_bookings.sql';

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

const quoteFor = (checkIn: string, checkOut: string): ExactUnitQuotePayload => ({
  contract: 'helm.exact-unit-quote.v2', status: 'priced', quoteSource: 'written_quote', supplier: 'mock',
  supplierQuoteRef: `Q-${checkIn}-${randomUUID().slice(0, 8)}`, supplierPropertyRef: 'HTL-1', supplierUnitRef: 'KING',
  supplierRatePlanRef: 'BAR', checkIn, checkOut, adults: 2, children: 0, childAges: [], units: 1, currency: 'USD',
  totalMinor: 42_000, mandatoryFeeCompleteness: 'complete',
  terms: { board: 'Room only', cancellation: 'Free cancellation until 7 days before arrival', payment: 'Pay at booking' },
  observedAt: '2026-12-20T00:00:00.000Z', expiresAt: '2027-01-20T00:00:00.000Z',
});

test('supplier bookings: migrations, agreement and quote binding, idempotent booking and cancellation', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const files = listPlainPostgresMigrationFiles(repoRoot);
  assert.ok(files.includes(BOOKING_MIGRATION), `missing ${BOOKING_MIGRATION}`);
  const seed = readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8');
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const suffix = `${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const disposableDb = `helm_qa_supplier_bookings_${suffix}`;
  const freshDb = `helm_qa_supplier_bookings_fresh_${suffix}`;
  const urlFor = (name: string) => {
    const url = new URL(databaseUrl);
    url.pathname = `/${name}`;
    return url.toString();
  };
  let db: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await t.test('a fresh install creates the supplier booking table and its guards', async () => {
      await admin.unsafe(`create database "${freshDb}" template template0 encoding 'UTF8'`);
      const fresh = postgres(urlFor(freshDb), { max: 1, onnotice() {} });
      try {
        for (let pass = 0; pass < 2; pass++) {
          for (const f of files) await fresh.unsafe(readFileSync(path.join(migrationsDir, f), 'utf8'));
          await fresh.unsafe(seed);
        }
        const [row] = await fresh`
          select to_regclass('bookings.supplier_bookings')::text as tbl,
            (select count(*)::int from pg_trigger where tgname in ('supplier_bookings_enforce',
              'supplier_bookings_no_delete', 'demo_booking_services_supplier_confirmation')) as triggers,
            (select count(*)::int from bookings.supplier_bookings) as rows`;
        assert.deepEqual({ ...row }, { tbl: 'bookings.supplier_bookings', triggers: 3, rows: 0 });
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

    // Existing catalog, mappings, a verified agreement, and paid bookings before the migration.
    await apply(files.filter((f) => f < BOOKING_MIGRATION));
    await client.unsafe(seed);
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    await client`insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2), ('EGP', 'Egyptian Pound', 'جنيه', 2) on conflict (code) do nothing`;
    await client`insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'USD') on conflict (code) do nothing`;
    await client`insert into pricing.suppliers (code, name_en, is_active) values ('mock', 'Mock supplier', true)
      on conflict (code) do nothing`;
    const [dest] = await client<{ id: string }[]>`
      insert into catalog.destinations (slug, name_en, name_ar, country_code, lifecycle_status)
      values ('qa-booking-city', 'QA Booking City', 'مدينة', 'TH', 'draft') returning id::text`;
    const [hotel] = await client<{ id: string }[]>`
      insert into catalog.places (destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${dest!.id}::uuid, 'accommodation', 'qa-booking-hotel', 'QA Booking Hotel', 'فندق', 'draft')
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
    await client`
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, verified_at, verification_status, rate_origin, override_reason, approved_at
      ) values (
        ${offer!.id}::uuid, 1, 'base', 'unit', '2a', 'per_night', 'supplier_provided', 140, 'USD', 'inclusive',
        '2027-01-01', '2028-01-01', 'staff:qa', '2026-12-20', 'manual_verified', 'manual_override', 'Negotiated rate', now()
      )`;
    const map = async (level: string, externalId: string, parent: string | null, unitId: string | null, offerId: string | null) =>
      (await client<{ id: string }[]>`
        select mapping_id::text as id from pricing.record_supplier_mapping(
          'mock', ${level}, ${externalId}, ${parent}::uuid, ${hotel!.id}::uuid, ${unitId}::uuid, ${offerId}::uuid,
          'verified', 'supplier_extranet', null, 'qa-extranet', '2026-12-20'::date,
          ${level === 'unit' ? evidence!.id : null}::uuid, ${ADMIN_ID}::uuid, null)`)[0]!.id;
    const propertyMapping = await map('property', 'HTL-1', null, null, null);
    const unitMapping = await map('unit', 'KING', propertyMapping, unit!.id, null);
    const ratePlanMapping = await map('rate_plan', 'BAR', unitMapping, unit!.id, offer!.id);
    const [{ id: supplierId }] = await client<{ id: string }[]>`select id::text from pricing.suppliers where code = 'mock'`;
    const [agreement] = await client<{ id: string }[]>`
      insert into pricing.supplier_agreements (supplier_id, contract_ref, source_type, source_ref, retrieved_on,
        merchant_of_record, pricing_model, booking_channel, effective_from, effective_until, created_by)
      values (${supplierId}::uuid, 'QA-MOCK-2027', 'signed_contract', 'contracts/qa-mock-2027 (outside HELM)', '2026-12-20',
        'helm', 'net', 'api', '2027-01-01', '2027-12-31', ${OPERATOR_ID}::uuid) returning id::text`;
    await client`update pricing.supplier_agreements set verification_status = 'verified', verified_at = now(),
      verified_by = ${ADMIN_ID}::uuid where id = ${agreement!.id}::uuid`;
    const [{ id: settingsId }] = await client<{ id: string }[]>`
      select id::text from pricing.commercial_settings order by version_no limit 1`;

    type Fixture = { bookingId: string; stayId: string; activityId: string; quote: ExactUnitQuotePayload; sha: string };
    const makeBooking = async (opts: {
      checkIn?: string; checkOut?: string; paymentStatus?: string; mock?: boolean; placeId?: string;
      stayStatus?: string; stayDetails?: Json;
    } = {}): Promise<Fixture> => {
      const quote = quoteFor(opts.checkIn ?? '2027-03-10', opts.checkOut ?? '2027-03-13');
      const sha = exactUnitQuoteDigest(quote);
      const inventory = { comboQuoteEvidence: { version: 1, hotels: [{
        basis: 'exact_unit', evidenceKey: `key-${sha.slice(0, 8)}`, placeId: hotel!.id, unitId: unit!.id, offerId: offer!.id,
        mappingIds: { property: propertyMapping, unit: unitMapping, ratePlan: ratePlanMapping }, quote, quoteSha256: sha,
        expiresAt: quote.expiresAt,
      }] } };
      const [snapshot] = await client<{ id: string }[]>`
        insert into pricing.estimate_snapshots (calculation_version, commercial_settings_id, display_currency,
          normalized_inputs, selected_inventory, rate_versions, line_items, totals, completeness, is_complete,
          hard_budget_eligible)
        values ('qa', ${settingsId}::uuid, 'EGP', '{}', ${client.json(inventory)}, '{}', '[]', '{}', '{}', true, false)
        returning id::text`;
      const [booking] = await client<{ id: string }[]>`
        insert into bookings.demo_trip_bookings (user_id, draft_id, quote_id, title, quote_json, constraints_json,
          booking_kind, payment_status, currency, total_minor, deposit_minor, balance_minor, amount_paid_minor,
          estimate_snapshot_id, mock_payment)
        values (${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, 'QA stay', '{}',
          ${client.json({ itinerary: { nights: 3, answers: { adults: 2 } } })},
          'thailand_combo', ${opts.paymentStatus ?? 'deposit_paid'}, 'EGP', 2000000, 600000, 1400000,
          ${opts.paymentStatus === 'awaiting_payment' ? 0 : 600000}, ${snapshot!.id}::uuid, ${opts.mock ?? true})
        returning id::text`;
      const [stay] = await client<{ id: string }[]>`
        insert into bookings.demo_booking_services (booking_id, kind, lodging_slug, status, details)
        values (${booking!.id}::uuid, 'stay', 'qa-booking-city', ${opts.stayStatus ?? 'pending'},
          ${client.json(opts.stayDetails ?? { label: 'QA Booking Hotel', placeId: opts.placeId ?? hotel!.id })})
        returning id::text`;
      const [activity] = await client<{ id: string }[]>`
        insert into bookings.demo_booking_services (booking_id, kind, activity_slug, status, details)
        values (${booking!.id}::uuid, 'activity', 'qa-activity', 'pending', '{"label":"QA activity"}') returning id::text`;
      return { bookingId: booking!.id, stayId: stay!.id, activityId: activity!.id, quote, sha };
    };
    const stayDetails = (reservationReference: string) => ({
      property: 'QA Booking Hotel', room: 'King Room', checkInAt: '2027-03-10T14:00:00.000Z',
      checkOutAt: '2027-03-13T12:00:00.000Z', reservationReference,
    });
    const existing = await makeBooking({ stayStatus: 'confirmed', stayDetails: stayDetails('HOTEL-LETTER-1') });

    const state = async (strict = false, serviceIds?: string[]) => {
      const drop = strict ? '' : 'updated_at';
      return [...(await client`
      select
        (select md5(string_agg((to_jsonb(b) - ${drop}::text - 'amount_refunded_minor')::text, ',' order by id))
          from bookings.demo_trip_bookings b) as bookings,
        -- The replacement FK is absent before migration and null on every pre-existing service after it.
        (select md5(string_agg((case when to_jsonb(s)->>'replaces_thailand_stay_cancellation_id' is null
          then to_jsonb(s) - 'replaces_thailand_stay_cancellation_id' else to_jsonb(s) end - ${drop}::text)::text,
          ',' order by id)) from bookings.demo_booking_services s
          where ${serviceIds ?? null}::text[] is null or s.id::text = any(${serviceIds ?? null}::text[])) as services,
        (select md5(string_agg((to_jsonb(e) - ${drop}::text)::text, ',' order by id)) from pricing.estimate_snapshots e) as snapshots,
        (select md5(string_agg((to_jsonb(p) - ${drop}::text)::text, ',' order by id)) from catalog.places p) as places,
        (select md5(string_agg((to_jsonb(u) - ${drop}::text)::text, ',' order by id)) from catalog.accommodation_units u) as units,
        (select md5(string_agg((to_jsonb(o) - ${drop}::text)::text, ',' order by id)) from pricing.offers o) as offers,
        (select md5(string_agg((to_jsonb(r) - ${drop}::text)::text, ',' order by id)) from pricing.offer_rate_versions r) as rates,
        (select md5(string_agg((to_jsonb(m) - ${drop}::text)::text, ',' order by id)) from pricing.supplier_inventory_mappings m) as mappings`)];
    };

    await t.test('the migration upgrades existing bookings without changing them, and reapplies cleanly', async () => {
      const strictBefore = await state(true);
      await apply([BOOKING_MIGRATION]);
      assert.deepEqual(await state(true), strictBefore, 'the supplier booking migration changes no existing row');
      const serviceIds = (await client<{ id: string }[]>`select id::text from bookings.demo_booking_services`).map(({ id }) => id);
      const before = await state(false, serviceIds);
      await apply(files);
      await client.unsafe(seed);
      assert.deepEqual(await state(false, serviceIds), before, 'after reapplying every migration and the seed');
      // Reapplying 20261128150000 reruns its legacy backfill, which adds empty pending flights and stay services.
      const added = await client`select kind, status, details, lodging_slug from bookings.demo_booking_services
        where not (id::text = any(${serviceIds}::text[]))`;
      assert.ok(added.every((row) => ['flights', 'stay'].includes(row.kind) && row.status === 'pending'
        && JSON.stringify(row.details) === '{}' && row.lodging_slug === null), JSON.stringify(added));
      // A confirmed property-level stay with no supplier booking can still be edited.
      await client`update bookings.demo_booking_services set details = ${client.json(stayDetails('HOTEL-LETTER-2'))}
        where id = ${existing.stayId}::uuid`;
    });
    const catalogBefore = (await state()).map(({ places, units, offers, rates, mappings }) => ({ places, units, offers, rates, mappings }));

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated', DATABASE_URL: disposableUrl,
      LOG_LEVEL: 'error', API_VERSION: 'v1', AI_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console',
    });
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { MockSupplierBookingAdapter } = await import('../src/infrastructure/adapters/mock/mock-supplier-booking.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { SupplierBookingsService } = await import('../src/modules/bookings/supplier-bookings.service.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    assert.notEqual(process.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED, 'true');
    const service = nestApp.get(SupplierBookingsService);
    const supplier = nestApp.get(MockSupplierBookingAdapter);
    const { MockPaymentAdapter } = await import('../src/infrastructure/adapters/mock/mock-payment.adapter.ts');
    const payments = nestApp.get(MockPaymentAdapter);

    const root = (await nestApp.getUrl()) + '/v1/admin';
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const administrator = await auth.issueAccessToken({ userId: ADMIN_ID, email: 'demo.admin@helm.local' });
    const post = (route: string, token: string | null, body?: unknown) =>
      httpJson(root, 'POST', `/supplier-bookings${route}`, token, body ?? {});
    const requestStay = (fx: Fixture, token = operator) => post('', token, { serviceId: fx.stayId, quoteSha256: fx.sha });
    const cancel = (id: string, reason = 'Traveler changed plans') => post(`/${id}/cancel`, administrator, { reason });
    const confirmStay = (fx: Fixture, reservationReference: string) => httpJson(root, 'PATCH',
      `/trips/demo-bookings/${fx.bookingId}/services/${fx.stayId}`, operator,
      { status: 'confirmed', details: stayDetails(reservationReference) });
    const rowsFor = async (serviceId: string) => [...(await client<Json[]>`
      select attempt_no as "attemptNo", status, supplier_booking_ref as ref, supplier_cancellation_ref as "cancelRef"
      from bookings.supplier_bookings where service_id = ${serviceId}::uuid order by attempt_no`)];
    const history = async (id: string) => [...(await client<{ action: string; actor: string }[]>`
      select action, actor_user_id::text as actor from ops.audit_events
      where entity_type = 'supplier_booking' and entity_id = ${id}::uuid order by created_at, id`)].map(({ action }) =>
      action.replace('bookings.supplier_booking.', ''));
    const callsFor = (key: string) => supplier.calls.filter((call) => call.idempotencyKey === key).length;

    await t.test('staff roles: operators book; administrators cancel; travelers and ungranted roles are refused', async () => {
      const fx = await makeBooking();
      assert.equal((await requestStay(fx, null as never)).status, 401);
      assert.equal((await requestStay(fx, customer)).status, 403);
      assert.equal((await httpJson(root, 'GET', `/supplier-bookings?bookingId=${fx.bookingId}`, customer)).status, 403);
      assert.equal((await post(`/${randomUUID()}/cancel`, operator, { reason: 'x' })).status, 403);
      assert.equal((await httpJson(root, 'GET', `/supplier-bookings?bookingId=${fx.bookingId}`, operator)).status, 200);
      assert.equal((await post(`/${randomUUID()}/cancel`, customer, { reason: 'x' })).status, 403);
      const ungranted = { userId: randomUUID(), email: 'ungranted@helm.local', roles: ['customer', 'administrator'],
        rolesSource: 'database', tokenUse: 'access' } as never;
      await assert.rejects(service.request(ungranted, { serviceId: fx.stayId, quoteSha256: fx.sha }),
        (err: Json) => err.getStatus?.() === 403);
      assert.deepEqual(await rowsFor(fx.stayId), []);
      await assert.rejects(client.begin(async (sql) => {
        await sql`set local role helm_authenticated`;
        await sql`select 1 from bookings.supplier_bookings`;
      }), rejectsWith(/permission denied/));
    });

    await t.test('a booking request needs a verified agreement covering every night', async () => {
      const callsBefore = supplier.calls.length;
      const uncovered = await requestStay(await makeBooking({ checkIn: '2028-02-01', checkOut: '2028-02-03' }));
      assert.equal(uncovered.status, 409);
      assert.match(uncovered.json.detail, /No verified supplier agreement covers the night of 2028-02-01/);
      const spanning = await requestStay(await makeBooking({ checkIn: '2027-12-30', checkOut: '2028-01-02' }));
      assert.equal(spanning.status, 409);
      assert.match(spanning.json.detail, /night of 2028-01-01/);
      await client`insert into pricing.supplier_agreements (supplier_id, contract_ref, source_type, source_ref,
          merchant_of_record, pricing_model, booking_channel, effective_from, created_by)
        values (${supplierId}::uuid, 'QA-MOCK-2028-CLAIM', 'other', 'unverified claim', 'helm', 'net', 'api', '2028-01-01',
          ${OPERATOR_ID}::uuid)`;
      assert.equal((await requestStay(await makeBooking({ checkIn: '2028-02-01', checkOut: '2028-02-03' }))).status, 409,
        'a claimed agreement is not enough');
      assert.equal(supplier.calls.length, callsBefore, 'the supplier is never called');
      assert.equal((await client`select count(*)::int as n from bookings.supplier_bookings`)[0]!.n, 0);
    });

    await t.test('a request binds the stay service, verified mapping, and frozen quote, or writes nothing', async () => {
      const fx = await makeBooking();
      const refusals: Array<[string, Promise<{ status: number; json: Json }>]> = [
        ['unknown digest', post('', operator, { serviceId: fx.stayId, quoteSha256: 'f'.repeat(64) })],
        ['activity service', post('', operator, { serviceId: fx.activityId, quoteSha256: fx.sha })],
        ['unpaid booking', requestStay(await makeBooking({ paymentStatus: 'awaiting_payment' }))],
        ['real payment booking', requestStay(await makeBooking({ mock: false }))],
        ['different property', requestStay(await makeBooking({ placeId: randomUUID() }))],
        ['confirmed stay', requestStay(await makeBooking({ stayStatus: 'confirmed', stayDetails: stayDetails('LETTER') }))],
      ];
      for (const [label, pending] of refusals) assert.equal((await pending).status, 409, label);
      assert.equal((await post('', operator, { serviceId: randomUUID(), quoteSha256: fx.sha })).status, 404);
      assert.equal((await post('', operator, { serviceId: fx.stayId, quoteSha256: 'nope' })).status, 400);
      assert.equal((await client`select count(*)::int as n from bookings.supplier_bookings`)[0]!.n, 0);
    });

    let first: Fixture & { id: string; ref: string };
    await t.test('a stay is confirmed only after the supplier confirms, with the supplier reference', async () => {
      const fx = await makeBooking();
      supplier.bookScript.push('unreachable');
      const unanswered = await requestStay(fx);
      assert.equal(unanswered.status, 503);
      const [open] = await client<Json[]>`
        select id::text, status, agreement_id::text as agreement, rate_plan_mapping_id::text as mapping,
          estimate_snapshot_id = (select estimate_snapshot_id from bookings.demo_trip_bookings where id = ${fx.bookingId}::uuid)
            as "sameSnapshot",
          quote_sha256 as sha, total_minor::int as total, currency::text, attempt_no as attempt, mock
        from bookings.supplier_bookings where service_id = ${fx.stayId}::uuid`;
      assert.deepEqual({ ...open, id: undefined }, { id: undefined, status: 'requested', agreement: agreement!.id,
        mapping: ratePlanMapping, sameSnapshot: true, sha: fx.sha, total: 42_000, currency: 'USD', attempt: 1, mock: true });

      const early = await confirmStay(fx, 'ANY-REF');
      assert.equal(early.status, 409);
      assert.match(early.json.detail, /cannot be confirmed while its supplier booking is requested/);

      const submitted = await post(`/${open!.id}/submit`, operator);
      assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
      assert.equal(submitted.json.status, 'confirmed');
      assert.match(submitted.json.supplierBookingRef, /^MOCK-BK-[0-9A-F]{12}$/);
      const wrongRef = await confirmStay(fx, 'HOTEL-LETTER-9');
      assert.equal(wrongRef.status, 409);
      assert.match(wrongRef.json.detail, /supplier booking reference/);
      const confirmed = await confirmStay(fx, submitted.json.supplierBookingRef);
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
      assert.deepEqual(await history(open!.id), ['request', 'confirm'], 'the unanswered call wrote no audit row');
      first = { ...fx, id: open!.id, ref: submitted.json.supplierBookingRef };
    });

    let replayed: Fixture & { id: string };
    await t.test('retries and concurrent requests never create a second supplier booking', async () => {
      const fx = await makeBooking();
      const concurrent = await Promise.all([0, 1, 2].map(() => requestStay(fx)));
      assert.deepEqual(concurrent.map(({ status }) => status), [200, 200, 200]);
      assert.equal(concurrent.filter(({ json }) => json.created).length, 1);
      assert.equal(new Set(concurrent.map(({ json }) => json.supplierBooking.supplierBookingRef)).size, 1);
      assert.deepEqual((await rowsFor(fx.stayId)).map(({ status }) => status), ['confirmed']);

      const lost = await makeBooking();
      supplier.bookScript.push('lost_response');
      assert.equal((await requestStay(lost)).status, 503);
      const retried = await requestStay(lost);
      assert.equal(retried.status, 200, JSON.stringify(retried.json));
      assert.deepEqual([retried.json.created, retried.json.supplierBooking.status], [false, 'confirmed']);
      const key = `helm-sb-${lost.stayId}-1`;
      assert.equal(callsFor(key), 2, 'the retry reached the supplier with the same key');
      const callsBefore = supplier.calls.length;
      const auditBefore = (await history(retried.json.supplierBooking.id)).length;
      const again = await requestStay(lost);
      assert.equal(again.json.supplierBooking.supplierBookingRef, retried.json.supplierBooking.supplierBookingRef);
      assert.equal(supplier.calls.length, callsBefore, 'a settled booking is not sent again');
      assert.equal((await history(retried.json.supplierBooking.id)).length, auditBefore);
      const differentQuote = await post('', operator, { serviceId: lost.stayId, quoteSha256: fx.sha });
      assert.equal(differentQuote.status, 409);
      replayed = { ...lost, id: retried.json.supplierBooking.id };
    });

    let declined: Fixture & { failedId: string; id: string };
    await t.test('a declined request is recorded as failed and a new attempt can follow', async () => {
      const fx = await makeBooking();
      supplier.bookScript.push('decline');
      const refused = await requestStay(fx);
      assert.equal(refused.status, 200);
      assert.deepEqual([refused.json.supplierBooking.status, refused.json.supplierBooking.failureReason],
        ['failed', 'MOCK: supplier declined the booking']);
      assert.equal((await cancel(refused.json.supplierBooking.id)).status, 409, 'a failed booking cannot be cancelled');
      const second = await requestStay(fx);
      assert.deepEqual([second.json.created, second.json.supplierBooking.attemptNo, second.json.supplierBooking.status],
        [true, 2, 'confirmed']);
      assert.deepEqual(await history(refused.json.supplierBooking.id), ['request', 'fail']);
      declined = { ...fx, failedId: refused.json.supplierBooking.id, id: second.json.supplierBooking.id };
    });

    await t.test('cancellations are idempotent, retried with the same key, and reopen the stay', async () => {
      const done = await cancel(first.id);
      assert.equal(done.status, 200, JSON.stringify(done.json));
      assert.deepEqual([done.json.status, done.json.penaltyMinor, done.json.cancellationReason],
        ['cancelled', 0, 'Traveler changed plans']);
      assert.match(done.json.supplierCancellationRef, /^MOCK-CX-/);
      const [stay] = await client`select status, attention_note as note, confirmed_at from bookings.demo_booking_services
        where id = ${first.stayId}::uuid`;
      assert.deepEqual([stay!.status, stay!.confirmed_at], ['needs_attention', null]);
      assert.match(String(stay!.note), /cancelled with the hotel/);
      const callsBefore = supplier.calls.length;
      const repeat = await cancel(first.id);
      assert.deepEqual([repeat.status, repeat.json.supplierCancellationRef], [200, done.json.supplierCancellationRef]);
      assert.equal(supplier.calls.length, callsBefore);
      assert.deepEqual(await history(first.id), ['request', 'confirm', 'cancel_request', 'cancel']);
      const reconfirm = await confirmStay(first, first.ref);
      assert.equal(reconfirm.status, 409);
      assert.match(reconfirm.json.detail, /supplier booking is cancelled/);

      supplier.cancelScript.push('unreachable');
      assert.equal((await cancel(replayed.id)).status, 503);
      assert.deepEqual((await rowsFor(replayed.stayId)).map(({ status }) => status), ['cancel_requested']);
      const retried = await cancel(replayed.id);
      assert.equal(retried.json.status, 'cancelled');
      assert.equal(callsFor(`helm-sbc-${replayed.id}`), 2);

      supplier.cancelScript.push('decline');
      const refused = await cancel(declined.id);
      assert.deepEqual([refused.status, refused.json.status, refused.json.cancelFailureReason],
        [200, 'cancel_failed', 'MOCK: supplier refused the cancellation']);
      const refusedView = ((await httpJson(root.replace('/admin', ''), 'GET', `/trips/demo-bookings/${declined.bookingId}`,
        customer)).json.services as Json[]).find((s) => s.id === declined.stayId)!;
      assert.equal(refusedView.attentionNote, null, 'a refused cancellation shows the traveler nothing');
      const concurrent = await Promise.all([0, 1, 2].map(() => cancel(declined.id)));
      assert.deepEqual(concurrent.map(({ json }) => json.status), ['cancelled', 'cancelled', 'cancelled']);
      assert.equal(new Set(concurrent.map(({ json }) => json.supplierCancellationRef)).size, 1);
      assert.deepEqual(await history(declined.id), ['request', 'confirm', 'cancel_request', 'cancel_fail', 'cancel_retry', 'cancel']);
      const listed = await httpJson(root, 'GET', `/supplier-bookings?bookingId=${declined.bookingId}`, operator);
      assert.deepEqual(listed.json.map((row: Json) => [row.attemptNo, row.status]), [[1, 'failed'], [2, 'cancelled']]);
      assert.equal(listed.json.some((row: Json) => 'requestKey' in row || 'quote' in row), false);

      // A supplier cancellation and its penalty never start a traveler refund.
      const cancelledBookings = [first.bookingId, replayed.bookingId, declined.bookingId];
      const [money] = await client`
        select (select count(*)::int from bookings.payment_refunds where booking_id::text = any(${cancelledBookings})) as refunds,
          sum(amount_refunded_minor)::int as refunded, sum(amount_paid_minor)::int as paid
        from bookings.demo_trip_bookings where id::text = any(${cancelledBookings})`;
      assert.deepEqual({ ...money }, { refunds: 0, refunded: 0, paid: 3 * 600000 });
      assert.equal(payments.refundCalls.length, 0);
    });

    await t.test('after revocation, lost answers are reconciled by key, unknown ones stay open, and nothing new is booked', async () => {
      const openId = async (fx: Fixture) => (await client<{ id: string }[]>`
        select id::text from bookings.supplier_bookings where service_id = ${fx.stayId}::uuid and status <> 'failed'`)[0]!.id;
      // Accepted by the supplier but the answer was lost; never reached the supplier; accepted with an unreadable lookup.
      const booked = await makeBooking({ checkIn: '2027-11-01', checkOut: '2027-11-03' });
      const unsent = await makeBooking({ checkIn: '2027-11-05', checkOut: '2027-11-07' });
      const unknown = await makeBooking({ checkIn: '2027-11-09', checkOut: '2027-11-11' });
      supplier.bookScript.push('lost_response', 'unreachable', 'lost_response');
      for (const fx of [booked, unsent, unknown]) assert.equal((await requestStay(fx)).status, 503);
      const [bookedId, unsentId, unknownId] = [await openId(booked), await openId(unsent), await openId(unknown)];
      await client`update pricing.supplier_agreements set verification_status = 'revoked', revoked_at = now(),
        revoked_by = ${ADMIN_ID}::uuid, revocation_reason = 'QA: contract withdrawn' where id = ${agreement!.id}::uuid`;
      const bookCalls = () => supplier.calls.filter(({ op }) => op === 'book').length;
      const booksBefore = bookCalls();

      supplier.lookupScript.push('unreachable');
      const undetermined = await post(`/${unknownId}/submit`, operator);
      assert.equal(undetermined.status, 409);
      assert.match(undetermined.json.detail, /left open for staff review/);
      assert.deepEqual((await rowsFor(unknown.stayId)).map(({ status }) => status), ['requested']);
      assert.deepEqual(await history(unknownId), ['request'], 'an undetermined outcome writes no audit row');
      supplier.lookupScript.push('unreachable');
      assert.equal((await requestStay(unknown)).status, 409, 'resubmitting through a new request does not book either');
      assert.deepEqual((await rowsFor(unknown.stayId)).map(({ status }) => status), ['requested']);

      const reconciled = await post(`/${bookedId}/submit`, operator);
      assert.deepEqual([reconciled.status, reconciled.json.status], [200, 'confirmed']);
      assert.equal(callsFor(`helm-sb-${booked.stayId}-1`), 2, 'the original book call and one lookup');
      assert.deepEqual(await history(bookedId), ['request', 'confirm']);
      const notBooked = await post(`/${unsentId}/submit`, operator);
      assert.deepEqual([notBooked.status, notBooked.json.status], [200, 'failed']);
      assert.match(notBooked.json.failureReason, /holds no booking for this request/);
      assert.equal(bookCalls(), booksBefore, 'no booking was sent after revocation');
      assert.equal((await requestStay(unsent)).status, 409, 'no new attempt after revocation');
      assert.equal((await requestStay(await makeBooking())).status, 409, 'no new request without a verified agreement');
      assert.equal(bookCalls(), booksBefore);

      // The reconciled booking can still be cancelled; a lost cancellation answer is reconciled by the same key.
      await client`update bookings.demo_booking_services set status = 'confirmed', confirmed_at = now(),
          details = '{"label":"QA activity","meetingPoint":"Pier 3"}', document_bucket = 'booking-documents',
          document_path = ${`qa/${booked.activityId}.pdf`}, document_file_name = 'ticket.pdf', document_content_type = 'application/pdf',
          document_byte_size = 1024
        where id = ${booked.activityId}::uuid`;
      const tripView = async () => (await httpJson(root.replace('/admin', ''), 'GET', `/trips/demo-bookings/${booked.bookingId}`,
        customer)).json;
      const traveler = async () => ((await tripView()).services as Json[]).find((s) => s.id === booked.stayId)!;
      supplier.cancelScript.push('lost_response');
      assert.equal((await cancel(bookedId)).status, 503);
      assert.deepEqual((await rowsFor(booked.stayId)).map(({ status }) => status), ['cancel_requested']);
      const pendingView = await traveler();
      assert.deepEqual([pendingView.status, pendingView.attentionNote, pendingView.cancelled], ['pending', null, false],
        'no cancellation notice yet');
      const cancelled = await cancel(bookedId);
      assert.deepEqual([cancelled.status, cancelled.json.status], [200, 'cancelled']);
      assert.equal(callsFor(`helm-sbc-${bookedId}`), 2);
      const cancelledView = await traveler();
      assert.equal(cancelledView.status, 'needs_attention');
      assert.match(cancelledView.attentionNote, /cancelled with the hotel/);
      assert.doesNotMatch(cancelledView.attentionNote, /refund|amount|\d|EGP|USD|THB/i);
      assert.deepEqual([cancelledView.cancelled, cancelledView.document.available, cancelledView.details], [true, false, {}]);

      // The cancelled stay leaves the confirmed activity, its details, and its ticket in place, and reveals no supplier data.
      const trip = await tripView();
      const activity = (trip.services as Json[]).find((s) => s.id === booked.activityId)!;
      assert.deepEqual([activity.status, activity.cancelled, activity.document.available, activity.details.meetingPoint],
        ['confirmed', false, true, 'Pier 3']);
      assert.deepEqual([trip.status, trip.canPayBalance], ['pending_confirmation', false]);
      assert.doesNotMatch(JSON.stringify(trip), /MOCK-|penalty|supplierBookingRef|supplierCancellationRef|requestKey/i);
    });

    await t.test('delete restrictions keep supplier booking history and leave unrelated bookings deletable', async () => {
      const count = async () => (await client`select count(*)::int as n from bookings.supplier_bookings`)[0]!.n;
      const n = await count();
      await assert.rejects(client`delete from bookings.demo_trip_bookings where id = ${first.bookingId}::uuid`,
        rejectsWith(/foreign key/));
      await assert.rejects(client`delete from bookings.demo_booking_services where id = ${first.stayId}::uuid`,
        rejectsWith(/foreign key/));
      await assert.rejects(client`delete from identity.user_accounts where id = ${CUSTOMER_ID}::uuid`,
        rejectsWith(/foreign key/));
      assert.equal(await count(), n);
      const unrelated = await makeBooking();
      await client`delete from bookings.demo_trip_bookings where id = ${unrelated.bookingId}::uuid`;
      const [{ left }] = await client`select count(*)::int as left from bookings.demo_booking_services
        where booking_id = ${unrelated.bookingId}::uuid`;
      assert.equal(left, 0, 'a booking without supplier bookings still deletes with its services');
    });

    await t.test('supplier booking records cannot be edited, skipped ahead, or deleted in the database', async () => {
      await assert.rejects(client`update bookings.supplier_bookings set total_minor = 1 where id = ${first.id}::uuid`,
        rejectsWith(/identity and quote are immutable/));
      await assert.rejects(client`update bookings.supplier_bookings set status = 'confirmed' where id = ${first.id}::uuid`,
        rejectsWith(/cannot move from cancelled to confirmed/));
      await assert.rejects(client`update bookings.supplier_bookings set supplier_booking_ref = 'X' where id = ${declined.id}::uuid`,
        rejectsWith(/cannot move from cancelled to cancelled/));
      await assert.rejects(client`delete from bookings.supplier_bookings where id = ${first.id}::uuid`,
        rejectsWith(/kept as history/));
      const fx = await makeBooking();
      await assert.rejects(client`
        insert into bookings.supplier_bookings (booking_id, service_id, attempt_no, supplier_id, agreement_id,
          rate_plan_mapping_id, estimate_snapshot_id, quote_json, quote_sha256, supplier_quote_ref, check_in, check_out,
          currency, total_minor, cancellation_terms, mock, request_idempotency_key, created_by)
        select ${fx.bookingId}::uuid, ${fx.stayId}::uuid, 1, ${supplierId}::uuid, ${agreement!.id}::uuid,
          ${ratePlanMapping}::uuid, estimate_snapshot_id, '{}', ${fx.sha}, 'Q', '2027-03-10', '2027-03-13', 'USD', 1,
          'terms', true, 'qa-direct-insert', ${ADMIN_ID}::uuid
        from bookings.demo_trip_bookings where id = ${fx.bookingId}::uuid`,
        rejectsWith(/verified agreement covering the check-in date/));
    });

    await t.test('supplier bookings leave catalog IDs, mappings, and the approved manual rate unchanged', async () => {
      const after = (await state()).map(({ places, units, offers, rates, mappings }) => ({ places, units, offers, rates, mappings }));
      assert.deepEqual(after, catalogBefore);
      const [manual] = await client`select amount::text, verification_status from pricing.offer_rate_versions
        where offer_id = ${offer!.id}::uuid`;
      assert.deepEqual({ ...manual }, { amount: '140.000000', verification_status: 'manual_verified' });
    });
  } catch (err) {
    primaryError = err;
    throw err;
  } finally {
    try {
      await app?.close();
      await nestClient?.end({ timeout: 1 }).catch(() => undefined);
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
