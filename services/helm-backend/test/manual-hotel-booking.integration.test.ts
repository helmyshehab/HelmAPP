/**
 * Manual hotel booking for a paid Bali mock stay: the stay waits in the Admin queue with the terms the traveler
 * accepted, staff record the reservation they made outside HELM (channel, actual cost, reference, PDF voucher), and
 * confirm it once. A material difference holds the stay until the traveler accepts that exact version, and a traveler
 * price increase blocks confirmation outright. The quote total never changes and travelers never see supplier cost. Disposable Postgres database, mock payments and mock
 * storage, local HTTP only. No supplier call, payment, or refund is made by this workflow.
 * Skips when DATABASE_URL is not set.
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
const OTHER_TRAVELER_ID = '59595959-5959-5959-5959-595959595959';
const CHECK_IN = '2027-03-12';
const CHECK_OUT = '2027-03-15';
const CHECKOUT_NOW = '2026-12-20T02:00:00.000Z';
const HOTEL = 'MOCK Seminyak Garden Hotel';
const MOCK_SOURCE = 'MOCK supplier quote for the manual hotel booking test; not a real rate';
/** The actual supplier cost staff paid; it must never reach a traveler. */
const SUPPLIER_COST = 1_150_000;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n', 'latin1');

type Json = Record<string, any>;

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

function rejectsWith(code: string, message?: RegExp) {
  return (error: unknown) => {
    const e = error as { code?: string; message?: string };
    assert.equal(e.code, code, String(error));
    if (message) assert.match(String(e.message), message);
    return true;
  };
}

test('Manual hotel booking: queue, record, confirm once, and traveler view for a Bali mock stay', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_manual_hotel_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let app: { close(): Promise<void> } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let primaryError: unknown;

  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const disposableUrl = url.toString();
    await prepareDatabase(disposableUrl);

    fixture = postgres(disposableUrl, { max: 1, onnotice() {} });
    const db = fixture;
    await db`select set_config('catalog.content_write_helper', '1', false)`;
    await db`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${OTHER_TRAVELER_ID}::uuid, ${OTHER_TRAVELER_ID}, 'other.traveler@helm.local', 'active')
    `;
    await db`insert into identity.user_roles (user_id, role) values (${OTHER_TRAVELER_ID}::uuid, 'customer')`;

    // --- One published MOCK hotel in Seminyak with mock transfers ------------------------
    const cityId = randomUUID();
    const areaId = randomUUID();
    const destId = randomUUID();
    const hotelId = randomUUID();
    const unitId = randomUUID();
    const offerId = randomUUID();
    const supplierId = randomUUID();
    await db`insert into geo.cities (id, country_code, slug, name_en, name_ar) values (${cityId}::uuid, 'ID', 'qa-bali', 'QA Bali', 'بالي')`;
    await db`insert into geo.areas (id, city_id, slug, name_en, name_ar) values (${areaId}::uuid, ${cityId}::uuid, 'seminyak', 'Seminyak', 'سمينياك')`;
    await db`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, 'seminyak', 'Seminyak', 'سمينياك', 'ID', 'draft')
    `;
    await publish(db, 'catalog.destinations', destId);
    await db`
      insert into catalog.places (id, destination_id, city_id, area_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${hotelId}::uuid, ${destId}::uuid, ${cityId}::uuid, ${areaId}::uuid, 'accommodation',
        'qa-mock-seminyak-garden', ${HOTEL}, 'فندق تجريبي', 'draft')
    `;
    await publish(db, 'catalog.places', hotelId);
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children)
      values (${unitId}::uuid, ${hotelId}::uuid, 'mock-deluxe', 'MOCK Deluxe', 'غرفة', 'room', 2, 2, 0)
    `;
    await db`insert into pricing.suppliers (id, code, name_en) values (${supplierId}::uuid, ${'qa-mock-hotel-' + supplierId.slice(0, 6)}, 'MOCK Bali supplier')`;
    await db`
      insert into pricing.offers (id, subject_kind, accommodation_unit_id, supplier_id, code, name_en, availability_status, is_active)
      values (${offerId}::uuid, 'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid, 'MOCK-SMK-GARDEN',
        'MOCK Seminyak Garden room only', 'available', true)
    `;
    await db`
      select * from pricing.record_offer_rate(
        ${offerId}::uuid, 'supplier_confirmed', 'base', 'unit'::pricing.party_basis, '2a',
        'per_night'::pricing.price_unit, 'supplier_provided'::pricing.rate_amount_kind, 4000::numeric,
        'EGP', 'inclusive'::pricing.tax_inclusion, '2027-01-01'::date, '2027-06-01'::date,
        ${MOCK_SOURCE}, null, '2026-12-19'::date, null, null
      )
    `;
    for (const direction of ['airport_to_hotel', 'hotel_to_airport']) {
      const [observation] = await db<{ id: string }[]>`
        insert into planner.airport_transfer_observations (
          place_id, airport, direction, pickup_at, quoted_adults, vehicle, price_basis, total_minor, currency, source, evidence_note
        ) values (
          ${hotelId}::uuid, 'DPS', ${direction}, '2027-03-12T10:00:00+08:00', 2, 'MOCK sedan', 'per_vehicle_one_way',
          90000, 'EGP', 'mock_supplier_quote', ${MOCK_SOURCE}
        ) returning id::text
      `;
      await db`
        insert into planner.airport_area_transfer_rates (
          area_id, airport, direction, quoted_adults, vehicle, price_basis, total_minor, currency, source_observation_id
        ) values (${areaId}::uuid, 'DPS', ${direction}, 2, 'MOCK sedan', 'per_vehicle_one_way', 90000, 'EGP',
          ${observation!.id}::uuid)
      `;
    }

    // --- Application ---------------------------------------------------------------
    for (const key of ['SERPAPI_KEY', 'HOTEL_LIVE_QUOTE_SERPAPI_KEY', 'SERPAPI_API_KEY']) delete process.env[key];
    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
      DATABASE_URL: disposableUrl, LOG_LEVEL: 'error', API_VERSION: 'v1', AI_PROVIDER: 'mock',
      PAYMENT_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock', NOTIFY_PROVIDER: 'console', STORAGE_PROVIDER: 'mock',
      PLANNER_DETERMINISTIC_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
      PLANNER_STAY_COMPARISON_ENABLED: 'true', PLANNER_BALI_STAY_MOCK_ENABLED: 'true',
      HOTEL_LIVE_QUOTES_ENABLED: 'false', PLANNER_LIVE_ITINERARY_ENABLED: 'false',
      PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'false',
    });
    globalThis.fetch = (input, init) => {
      const target = new URL(input instanceof Request ? input.url : input);
      assert.equal(target.hostname, '127.0.0.1', 'The test uses local HTTP only');
      return originalFetch(input, init);
    };

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { CLOCK_PORT } = await import('../src/infrastructure/ports/clock.port.ts');
    const { STORAGE_PORT } = await import('../src/infrastructure/ports/storage.port.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    (nestApp.get(CLOCK_PORT) as { now(): Date }).now = () => new Date(CHECKOUT_NOW);
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    const storage = nestApp.get(STORAGE_PORT) as {
      objects: Map<string, unknown>;
      uploadPrivateObject: (input: unknown) => Promise<void>;
    };
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const otherTraveler = await auth.issueAccessToken({ userId: OTHER_TRAVELER_ID, email: 'other.traveler@helm.local' });
    const call = async (route: string, token: string | null, body?: unknown, method = body ? 'POST' : 'GET') => {
      const res = await fetch(`${baseUrl}/v1${route}`, {
        method,
        headers: {
          Accept: 'application/json', 'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
    };
    const upload = async (route: string, token: string, bytes: Buffer, type: string, name: string) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
      const res = await fetch(`${baseUrl}/v1${route}`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
      });
      const text = await res.text();
      return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
    };

    /** A paid deposit on a fresh draft for the garden hotel: 1,380,000 EGP total. */
    const request = { destination: 'seminyak', checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2 };
    const paidBooking = async (key: string) => {
      const saved = await call('/trips/drafts', customer, {
        title: `Bali ${key}`, constraints: { kind: 'bali_stay_mock_v1', request },
      });
      assert.equal(saved.status, 201, JSON.stringify(saved.json));
      const offer = await call('/planner/checkout/prepare', customer, { draftId: saved.json.id, clientRequestKey: `${key}-offer` });
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      const paid = await call('/planner/checkout/pay', customer, {
        offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint, clientRequestKey: `${key}-pay`,
      });
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      assert.equal(paid.json.totalMinor, 1_380_000);
      const staff = await call(`/admin/trips/demo-bookings?id=${paid.json.bookingId}`, operator);
      const stay = (staff.json.items[0].services as Json[]).find(({ kind }) => kind === 'stay')!;
      return { bookingId: paid.json.bookingId as string, stayId: stay.id as string };
    };
    const snapshot = async (bookingId: string) => {
      const [row] = await db<Json[]>`
        select total_minor::int as "totalMinor", quote_json as quote, constraints_json as constraints
        from bookings.demo_trip_bookings where id = ${bookingId}::uuid
      `;
      return { ...row! };
    };
    const intents = async (bookingId: string) => {
      const [row] = await db<{ n: number }[]>`
        select count(*)::int as n from bookings.payment_intents where booking_id = ${bookingId}::uuid
      `;
      return row!.n;
    };
    const reservationBody = (overrides: Json = {}) => ({
      bookingChannel: 'hotel_extranet', supplierCostMinor: SUPPLIER_COST, supplierCurrency: 'EGP',
      internalNotes: 'MOCK internal note: booked on the hotel extranet', propertyMatches: true,
      checkInAt: `${CHECK_IN}T15:00:00+08:00`, checkOutAt: `${CHECK_OUT}T11:00:00+08:00`, adults: 2, children: 0,
      ...overrides,
    });
    const travelerLeaks = (value: unknown, where: string): void => {
      if (typeof value === 'number') assert.notEqual(value, SUPPLIER_COST, `${where} exposes the supplier cost`);
      if (typeof value === 'string') assert.ok(!/MOCK internal note|hotel_extranet/.test(value), `${where} exposes staff notes`);
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          assert.ok(!/supplierCost|internalNotes|bookingChannel/.test(key), `${where}.${key} is staff-only`);
          travelerLeaks(child, `${where}.${key}`);
        }
      }
    };

    const main = await paidBooking('main');
    const queueRoute = '/admin/hotel-bookings';
    const stayRoute = `${queueRoute}/${main.stayId}`;
    const acceptedSnapshot = await snapshot(main.bookingId);
    const intentsBefore = await intents(main.bookingId);

    await t.test('queue: a paid Bali stay waits with the accepted terms, even after the catalog changes', async () => {
      const queue = await call(queueRoute, operator);
      assert.equal(queue.status, 200, JSON.stringify(queue.json));
      const item = (queue.json.items as Json[]).find(({ serviceId }) => serviceId === main.stayId)!;
      assert.deepEqual(
        [item.bookingId, item.propertyName, item.checkIn, item.checkOut, item.guests, item.queueStatus],
        [main.bookingId, HOTEL, CHECK_IN, CHECK_OUT, { adults: 2, children: 0 }, 'awaiting_hotel_booking'],
      );

      await db`update catalog.places set name_en = 'MOCK renamed hotel' where id = ${hotelId}::uuid`;
      const detail = await call(stayRoute, operator);
      assert.equal(detail.status, 200, JSON.stringify(detail.json));
      const terms = detail.json.acceptedTerms;
      assert.equal(terms.propertyName, HOTEL, 'the accepted name comes from the frozen snapshot');
      assert.equal(terms.placeId, hotelId);
      assert.deepEqual([terms.checkIn, terms.checkOut, terms.nights, terms.guests], [CHECK_IN, CHECK_OUT, 3, { adults: 2, children: 0 }]);
      assert.equal(terms.room.status, 'not_promised');
      assert.equal(terms.meals.status, 'never_confirmed');
      assert.equal(terms.cancellation.status, 'never_confirmed');
      assert.deepEqual(terms.acceptedTotal, { currency: 'EGP', totalMinor: 1_380_000 });
      assert.deepEqual(detail.json.acceptedStayCost, { currency: 'EGP', totalMinor: 1_200_000 });
      assert.equal(detail.json.reservation, null);
      assert.equal(detail.json.canConfirm, false);

      await assert.rejects(
        db`update bookings.demo_trip_bookings set total_minor = total_minor + 1 where id = ${main.bookingId}::uuid`,
        rejectsWith('25006', /accepted booking snapshot is immutable/),
      );
      await assert.rejects(
        db`update bookings.demo_trip_bookings set constraints_json = '{}'::jsonb where id = ${main.bookingId}::uuid`,
        rejectsWith('25006', /accepted booking snapshot is immutable/),
      );
    });

    await t.test('unauthorized: travelers and anonymous callers cannot use the queue; other travelers see nothing', async () => {
      assert.equal((await call(queueRoute, null)).status, 401);
      for (const token of [customer, otherTraveler]) {
        assert.equal((await call(queueRoute, token)).status, 403);
        assert.equal((await call(stayRoute, token)).status, 403);
        assert.equal((await call(`${stayRoute}/reservation`, token, reservationBody(), 'PUT')).status, 403);
        assert.equal((await call(`${stayRoute}/confirm`, token, {})).status, 403);
        assert.equal((await upload(`${stayRoute}/voucher`, token, PDF, 'application/pdf', 'voucher.pdf')).status, 403);
      }
      const change = `/trips/demo-bookings/${main.bookingId}/services/${main.stayId}/hotel-change`;
      assert.equal((await call(change, otherTraveler)).status, 404);
      assert.equal((await call(`${change}/accept`, otherTraveler, { version: 'a'.repeat(64) })).status, 404);

      // The generic staff routes cannot bypass the reservation for a Bali stay.
      const bypass = await call(`/admin/trips/demo-bookings/${main.bookingId}/services/${main.stayId}`, operator, {
        status: 'confirmed',
        details: {
          property: HOTEL, room: 'MOCK room', checkInAt: `${CHECK_IN}T15:00:00+08:00`,
          checkOutAt: `${CHECK_OUT}T11:00:00+08:00`, reservationReference: 'MOCK-BYPASS',
        },
      }, 'PATCH');
      assert.equal(bypass.status, 409, JSON.stringify(bypass.json));
      assert.match(JSON.stringify(bypass.json), /hotel reservation/);
      const genericUpload = await upload(
        `/admin/trips/demo-bookings/${main.bookingId}/services/${main.stayId}/document`, operator, PDF, 'application/pdf', 'v.pdf',
      );
      assert.equal(genericUpload.status, 409, JSON.stringify(genericUpload.json));
    });

    await t.test('record and confirm: cost, reference, and PDF voucher; repeats and concurrent confirms record one confirmation', async () => {
      const noReference = await call(`${stayRoute}/reservation`, operator, reservationBody(), 'PUT');
      assert.equal(noReference.status, 200, JSON.stringify(noReference.json));
      assert.deepEqual(noReference.json.reservation.materialChanges, [], 'a cost difference alone is not a change');
      assert.equal(noReference.json.reservation.internalCostDifferenceMinor, SUPPLIER_COST - 1_200_000);
      assert.equal(noReference.json.queueStatus, 'awaiting_confirmation_reference');
      assert.equal(noReference.json.canConfirm, false);
      const unconfirmable = await call(`${stayRoute}/confirm`, operator, {});
      assert.equal(unconfirmable.status, 409, JSON.stringify(unconfirmable.json));
      assert.match(JSON.stringify(unconfirmable.json), /confirmation reference is required/);
      assert.equal((await call(`${stayRoute}/reservation`, operator, reservationBody({ supplierCostMinor: 0 }), 'PUT')).status, 400);
      assert.equal((await call(`${stayRoute}/reservation`, operator, reservationBody({ supplierCurrency: 'egp' }), 'PUT')).status, 400);

      // Failed voucher uploads leave nothing for the traveler.
      const objectsBefore = storage.objects.size;
      const notPdf = await upload(`${stayRoute}/voucher`, operator, Buffer.from('not a pdf'), 'application/pdf', 'fake.pdf');
      assert.equal(notPdf.status, 400, JSON.stringify(notPdf.json));
      const truncated = await upload(`${stayRoute}/voucher`, operator, PDF.subarray(0, 30), 'application/pdf', 'cut.pdf');
      assert.equal(truncated.status, 400, JSON.stringify(truncated.json));
      const png = await upload(`${stayRoute}/voucher`, operator, PDF, 'image/png', 'voucher.png');
      assert.equal(png.status, 400, JSON.stringify(png.json));
      const realUpload = storage.uploadPrivateObject;
      storage.uploadPrivateObject = async () => { throw new Error('MOCK storage outage'); };
      try {
        const outage = await upload(`${stayRoute}/voucher`, operator, PDF, 'application/pdf', 'voucher.pdf');
        assert.ok(outage.status >= 500, JSON.stringify(outage.json));
      } finally {
        storage.uploadPrivateObject = realUpload;
      }
      assert.equal(storage.objects.size, objectsBefore);
      const afterFailures = await call(stayRoute, operator);
      assert.equal(afterFailures.json.voucher.available, false);

      const ready = await call(`${stayRoute}/reservation`, operator,
        reservationBody({ confirmationReference: 'MOCK-HTL-0001' }), 'PUT');
      assert.equal(ready.status, 200, JSON.stringify(ready.json));
      assert.equal(ready.json.queueStatus, 'ready_to_confirm');
      assert.equal(ready.json.canConfirm, true);

      const attempts = await Promise.all([1, 2, 3, 4].map(() => call(`${stayRoute}/confirm`, operator, {})));
      const outcomes = JSON.stringify(attempts.map(({ status, json }) => [status, json.replayed ?? json.detail]));
      assert.ok(attempts.every(({ status }) => status === 200), outcomes);
      assert.equal(attempts.filter(({ json }) => json.replayed === false).length, 1, outcomes);
      const confirmed = attempts[0]!.json;
      assert.equal(confirmed.reservation.status, 'confirmed');
      assert.equal(confirmed.reservation.confirmedBy, OPERATOR_ID);
      assert.ok(confirmed.reservation.confirmedAt);
      assert.equal(confirmed.serviceStatus, 'confirmed');
      const replay = await call(`${stayRoute}/confirm`, operator, {});
      assert.deepEqual([replay.status, replay.json.replayed], [200, true]);
      const [audit] = await db<{ n: number }[]>`
        select count(*)::int as n from ops.audit_events
        where action = 'bookings.manual_stay_reservation.confirmed' and entity_id = ${confirmed.reservation.id}::uuid
      `;
      assert.equal(audit!.n, 1, 'one confirmation is recorded');
      const [service] = await db<Json[]>`
        select status, details, confirmed_by::text as "confirmedBy" from bookings.demo_booking_services
        where id = ${main.stayId}::uuid
      `;
      assert.equal(service!.status, 'confirmed');
      assert.equal(service!.details.reservationReference, 'MOCK-HTL-0001');
      assert.equal(service!.details.property, HOTEL);
      assert.equal(service!.confirmedBy, OPERATOR_ID);
      const locked = await call(`${stayRoute}/reservation`, operator, reservationBody({ confirmationReference: 'MOCK-HTL-0002' }), 'PUT');
      assert.equal(locked.status, 409, JSON.stringify(locked.json));
      await assert.rejects(
        db`update bookings.manual_stay_reservations set supplier_cost_minor = 1 where service_id = ${main.stayId}::uuid`,
        rejectsWith('25006', /never changed/),
      );
      await assert.rejects(
        db`delete from bookings.manual_stay_reservations where service_id = ${main.stayId}::uuid`,
        rejectsWith('25006'),
      );

      const voucher = await upload(`${stayRoute}/voucher`, operator, PDF, 'application/pdf', 'MOCK-voucher.pdf');
      assert.equal(voucher.status, 200, JSON.stringify(voucher.json));
      assert.deepEqual(
        [voucher.json.voucher.available, voucher.json.voucher.fileName, voucher.json.voucher.contentType],
        [true, 'MOCK-voucher.pdf', 'application/pdf'],
      );
      assert.equal(storage.objects.size, objectsBefore + 1);

      assert.equal(await intents(main.bookingId), intentsBefore, 'confirmation creates no payment');
      assert.deepEqual(await snapshot(main.bookingId), acceptedSnapshot, 'the accepted snapshot and total are unchanged');
      const queue = await call(queueRoute, operator);
      assert.ok(!(queue.json.items as Json[]).some(({ serviceId }) => serviceId === main.stayId));
    });

    await t.test('traveler: sees the confirmed stay, reference, and voucher, never the supplier cost', async () => {
      const booking = await call(`/trips/demo-bookings/${main.bookingId}`, customer);
      assert.equal(booking.status, 200, JSON.stringify(booking.json));
      assert.equal(booking.json.totalMinor, 1_380_000);
      const stay = (booking.json.services as Json[]).find(({ id }) => id === main.stayId)!;
      assert.equal(stay.status, 'confirmed');
      assert.equal(stay.details.reservationReference, 'MOCK-HTL-0001');
      assert.equal(stay.document.available, true);
      const document = await call(`/trips/demo-bookings/${main.bookingId}/services/${main.stayId}/document`, customer);
      assert.equal(document.status, 200, JSON.stringify(document.json));
      assert.match(document.json.url, /^mock:\/\/storage\/signed/);
      assert.equal(document.json.contentType, 'application/pdf');
      const change = await call(`/trips/demo-bookings/${main.bookingId}/services/${main.stayId}/hotel-change`, customer);
      assert.equal(change.json.status, 'none');
      const list = await call('/trips/demo-bookings', customer);
      const checkoutView = await call(`/planner/checkout/bookings/${main.bookingId}`, customer);
      for (const [name, response] of Object.entries({ booking, document, change, list, checkoutView })) {
        travelerLeaks(response.json, name);
      }
    });

    await t.test('price increase: a higher traveler price blocks confirmation even after acceptance; supplier cost alone does not', async () => {
      const other = await paidBooking('increase');
      const route = `${queueRoute}/${other.stayId}`;
      const changeRoute = `/trips/demo-bookings/${other.bookingId}/services/${other.stayId}/hotel-change`;
      const before = await snapshot(other.bookingId);
      const otherIntents = await intents(other.bookingId);

      const costOnly = await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0200', supplierCostMinor: 1_350_000,
      }), 'PUT');
      assert.equal(costOnly.status, 200, JSON.stringify(costOnly.json));
      assert.deepEqual(costOnly.json.reservation.materialChanges, [], 'a higher supplier cost is HELM\'s, not the traveler\'s');
      assert.equal(costOnly.json.reservation.internalCostDifferenceMinor, 150_000);
      assert.deepEqual([costOnly.json.queueStatus, costOnly.json.canConfirm], ['ready_to_confirm', true]);
      assert.equal((await call(changeRoute, customer)).json.status, 'none');
      assert.deepEqual(await snapshot(other.bookingId), before);

      const increased = await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0200', supplierCostMinor: 1_350_000, travelerPriceIncreaseMinor: 100_000,
      }), 'PUT');
      assert.equal(increased.status, 200, JSON.stringify(increased.json));
      assert.deepEqual(increased.json.reservation.materialChanges.map(({ term }: Json) => term), ['travelerPrice']);
      assert.deepEqual([increased.json.queueStatus, increased.json.canConfirm], ['blocked_price_increase', false]);
      assert.match(increased.json.blockers[0], /raise the traveler price/);
      const queued = (await call(queueRoute, operator)).json.items as Json[];
      assert.equal(queued.find(({ serviceId }) => serviceId === other.stayId)!.queueStatus, 'blocked_price_increase');

      const pending = await call(changeRoute, customer);
      assert.deepEqual(pending.json.newTotal, { currency: 'EGP', totalMinor: 1_480_000 });
      const accepted = await call(`${changeRoute}/accept`, customer, { version: pending.json.version });
      assert.deepEqual([accepted.status, accepted.json.status], [200, 'accepted']);
      const blocked = await call(`${route}/confirm`, operator, {});
      assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
      assert.match(JSON.stringify(blocked.json), /raise the traveler price/);
      await assert.rejects(
        db`update bookings.manual_stay_reservations set status = 'confirmed', confirmed_at = now(),
             confirmed_by = ${OPERATOR_ID}::uuid where service_id = ${other.stayId}::uuid`,
        rejectsWith('23514', /traveler price increase cannot be confirmed/),
      );

      assert.deepEqual(await snapshot(other.bookingId), before, 'the quote total stays unchanged');
      assert.equal(await intents(other.bookingId), otherIntents, 'no payment is attempted for the difference');
      const travelerBooking = await call(`/trips/demo-bookings/${other.bookingId}`, customer);
      assert.equal(travelerBooking.json.totalMinor, 1_380_000);
      const stay = (travelerBooking.json.services as Json[]).find(({ id }) => id === other.stayId)!;
      assert.equal(stay.status, 'pending');
      assert.equal(stay.document.available, false);
      travelerLeaks(travelerBooking.json, 'blocked booking');
    });

    await t.test('changed terms: other material changes wait for acceptance, and editing them voids the earlier acceptance', async () => {
      const other = await paidBooking('changed');
      const route = `${queueRoute}/${other.stayId}`;
      const changeRoute = `/trips/demo-bookings/${other.bookingId}/services/${other.stayId}/hotel-change`;
      const before = await snapshot(other.bookingId);
      const otherIntents = await intents(other.bookingId);
      const [departure] = await db<{ id: string }[]>`
        select id::text from bookings.demo_booking_services
        where booking_id = ${other.bookingId}::uuid and service_key like '%hotel_to_airport'
      `;
      const departurePickup = `${CHECK_OUT}T08:00:00+08:00`;
      const transferConfirmed = await call(`/admin/trips/demo-bookings/${other.bookingId}/services/${departure!.id}`, operator, {
        status: 'confirmed',
        details: {
          pickup: 'MOCK Garden Hotel', dropoff: 'Ngurah Rai International Airport (DPS)', pickupAt: departurePickup,
          providerContact: '+62 361 000 000', confirmationReference: 'MOCK-TRF-0100',
        },
      }, 'PATCH');
      assert.equal(transferConfirmed.status, 200, JSON.stringify(transferConfirmed.json));
      const changed = await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0100', checkOutAt: '2027-03-16T11:00:00+08:00', meals: 'Breakfast for two',
      }), 'PUT');
      assert.equal(changed.status, 200, JSON.stringify(changed.json));
      assert.deepEqual(changed.json.reservation.materialChanges.map(({ term }: Json) => term), ['checkOut']);
      const conflict = `The departure transfer is booked for ${CHECK_OUT} 08:00 Bali time, but the hotel checkout is 2027-03-16.`;
      assert.deepEqual(changed.json.scheduleConflicts, [conflict]);
      assert.equal(changed.json.queueStatus, 'awaiting_traveler_acceptance');
      assert.equal(changed.json.canConfirm, false);
      const held = await call(`${route}/confirm`, operator, {});
      assert.equal(held.status, 409, JSON.stringify(held.json));
      assert.match(JSON.stringify(held.json), /traveler must accept/);
      await assert.rejects(
        db`update bookings.manual_stay_reservations set status = 'confirmed', confirmed_at = now(),
             confirmed_by = ${OPERATOR_ID}::uuid where service_id = ${other.stayId}::uuid`,
        rejectsWith('23514', /traveler must accept/),
      );

      const pending = await call(changeRoute, customer);
      assert.equal(pending.status, 200, JSON.stringify(pending.json));
      assert.equal(pending.json.status, 'awaiting_acceptance');
      assert.equal(pending.json.newTotal, null);
      assert.equal(pending.json.bookedTerms.meals, 'Breakfast for two');
      travelerLeaks(pending.json, 'hotel-change');
      const stale = await call(`${changeRoute}/accept`, customer, { version: 'b'.repeat(64) });
      assert.equal(stale.status, 409, JSON.stringify(stale.json));
      assert.equal((await call(changeRoute, otherTraveler)).status, 404);
      assert.equal((await call(`${changeRoute}/accept`, otherTraveler, { version: pending.json.version })).status, 404);
      const acceptedFirst = await call(`${changeRoute}/accept`, customer, { version: pending.json.version });
      assert.deepEqual([acceptedFirst.status, acceptedFirst.json.status], [200, 'accepted']);

      // A retry after a lost response returns the same acceptance and records nothing new.
      const acceptance = async () => {
        const [row] = await db`select traveler_accepted_at::text as at, traveler_accepted_by::text as by
                                 from bookings.manual_stay_reservations where service_id = ${other.stayId}::uuid`;
        const [audit] = await db`select count(*)::int as n from ops.audit_events
                                  where action = 'bookings.manual_stay_reservation.traveler_accepted'
                                    and after_json->>'termsVersion' = ${pending.json.version}`;
        return { ...row, audits: audit.n };
      };
      const firstAcceptance = await acceptance();
      assert.equal(firstAcceptance.audits, 1);
      const retried = await call(`${changeRoute}/accept`, customer, { version: pending.json.version });
      assert.deepEqual([retried.status, retried.json.status, retried.json.version], [200, 'accepted', pending.json.version]);
      assert.deepEqual(await acceptance(), firstAcceptance);

      // Accepting does not confirm the stay or unlock its voucher.
      const afterAccept = await call(`/trips/demo-bookings/${other.bookingId}`, customer);
      const pendingStay = (afterAccept.json.services as Json[]).find(({ id }) => id === other.stayId)!;
      assert.deepEqual([pendingStay.status, pendingStay.document.available], ['pending', false]);
      assert.equal((await call(`/trips/demo-bookings/${other.bookingId}/services/${other.stayId}/document`, customer)).status, 404);
      assert.equal(await intents(other.bookingId), otherIntents, 'accepting takes no payment');

      // Editing the booked terms needs a fresh acceptance; the earlier one does not carry over.
      const edited = await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0100', checkOutAt: '2027-03-16T11:00:00+08:00',
        meals: 'Breakfast for two', room: 'MOCK Garden room',
      }), 'PUT');
      assert.equal(edited.json.queueStatus, 'awaiting_traveler_acceptance');
      assert.equal(edited.json.reservation.travelerAcceptedVersion, null);
      const voided = await call(`${route}/confirm`, operator, {});
      assert.equal(voided.status, 409, JSON.stringify(voided.json));
      assert.match(JSON.stringify(voided.json), /traveler must accept/);
      const staleAcceptance = await call(`${changeRoute}/accept`, customer, { version: pending.json.version });
      assert.equal(staleAcceptance.status, 409, 'the earlier version cannot be accepted again');
      const repeat = await call(changeRoute, customer);
      assert.notEqual(repeat.json.version, pending.json.version);
      const acceptedAgain = await call(`${changeRoute}/accept`, customer, { version: repeat.json.version });
      assert.equal(acceptedAgain.json.status, 'accepted');
      const ok = await call(`${route}/confirm`, operator, {});
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      assert.equal(ok.json.serviceStatus, 'confirmed');
      assert.deepEqual(ok.json.scheduleConflicts, [conflict], 'confirming the stay does not move the transfer');
      const [kept] = await db<{ pickupAt: string }[]>`
        select details->>'pickupAt' as "pickupAt" from bookings.demo_booking_services where id = ${departure!.id}::uuid
      `;
      assert.equal(kept!.pickupAt, departurePickup);

      assert.deepEqual(await snapshot(other.bookingId), before, 'the quote total stays unchanged');
      assert.equal(await intents(other.bookingId), otherIntents, 'no payment is taken for the accepted change');
      const travelerBooking = await call(`/trips/demo-bookings/${other.bookingId}`, customer);
      assert.equal(travelerBooking.json.totalMinor, 1_380_000);
      const stay = (travelerBooking.json.services as Json[]).find(({ id }) => id === other.stayId)!;
      assert.equal(stay.details.reservationReference, 'MOCK-HTL-0100');
      assert.equal(stay.details.room, 'MOCK Garden room');
      travelerLeaks(travelerBooking.json, 'changed booking');
    });

    await t.test('rebooking: a cancelled stay keeps its history, and the replacement follows the same review rules', async () => {
      const stay = await paidBooking('rebook');
      const route = `${queueRoute}/${stay.stayId}`;
      const changeRoute = `/trips/demo-bookings/${stay.bookingId}/services/${stay.stayId}/hotel-change`;
      const documentRoute = `/trips/demo-bookings/${stay.bookingId}/services/${stay.stayId}/document`;
      const before = await snapshot(stay.bookingId);
      const stayIntents = await intents(stay.bookingId);
      const [departure] = await db<{ id: string }[]>`
        select id::text from bookings.demo_booking_services
        where booking_id = ${stay.bookingId}::uuid and service_key like '%hotel_to_airport'
      `;
      const departurePickup = `${CHECK_OUT}T08:00:00+08:00`;
      assert.equal((await call(`/admin/trips/demo-bookings/${stay.bookingId}/services/${departure!.id}`, operator, {
        status: 'confirmed',
        details: {
          pickup: 'MOCK Garden Hotel', dropoff: 'Ngurah Rai International Airport (DPS)', pickupAt: departurePickup,
          providerContact: '+62 361 000 000', confirmationReference: 'MOCK-TRF-0200',
        },
      }, 'PATCH')).status, 200);

      assert.equal((await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0200',
      }), 'PUT')).status, 200);
      assert.equal((await upload(`${route}/voucher`, operator, PDF, 'application/pdf', 'MOCK-original.pdf')).status, 200);
      assert.equal((await call(`${route}/confirm`, operator, {})).status, 200);
      assert.equal((await call(documentRoute, customer)).status, 200);

      const cancelled = await call(`${route}/cancel`, operator, { reason: 'MOCK hotel cancelled the reservation' });
      assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
      assert.equal(cancelled.json.reservation, null);
      assert.equal(cancelled.json.canCancel, false);
      assert.equal(cancelled.json.cancelledReservations.length, 1);
      assert.equal(cancelled.json.cancelledReservations[0].status, 'cancelled');
      assert.equal(cancelled.json.cancelledReservations[0].confirmationReference, 'MOCK-HTL-0200');
      assert.equal(cancelled.json.cancelledReservations[0].cancellationReason, 'MOCK hotel cancelled the reservation');
      assert.equal(cancelled.json.cancelledReservations[0].cancelledVoucherFileName, 'MOCK-original.pdf');
      assert.equal(cancelled.json.voucher.available, false);
      assert.equal((await call(`${route}/cancel`, operator, { reason: 'again' })).status, 409);
      await assert.rejects(
        db`update bookings.manual_stay_reservations set cancellation_reason = 'changed'
           where service_id = ${stay.stayId}::uuid and status = 'cancelled'`,
        rejectsWith('25006', /never changed/),
      );

      const afterCancel = await call(`/trips/demo-bookings/${stay.bookingId}`, customer);
      const cancelledStay = (afterCancel.json.services as Json[]).find(({ id }) => id === stay.stayId)!;
      assert.deepEqual(
        [cancelledStay.status, cancelledStay.cancelled, cancelledStay.document.available, cancelledStay.details],
        ['needs_attention', true, false, {}],
      );
      assert.equal(cancelledStay.attentionNote, 'Your hotel stay was cancelled. HELM is arranging a replacement stay.');
      assert.equal((await call(documentRoute, customer)).status, 404);
      assert.equal((await call(documentRoute, otherTraveler)).status, 404);
      assert.equal((await call(documentRoute, null)).status, 401);
      travelerLeaks(afterCancel.json, 'cancelled booking');
      assert.ok(!JSON.stringify(afterCancel.json).includes('MOCK hotel cancelled'), 'the staff reason stays private');
      const queue = await call(queueRoute, operator);
      assert.ok((queue.json.items as Json[]).some((item) => item.serviceId === stay.stayId));

      const replacement = await call(`${route}/reservation`, operator, reservationBody({
        propertyMatches: false, bookedPropertyName: 'MOCK Replacement Villa',
        confirmationReference: 'MOCK-HTL-0201', checkOutAt: '2027-03-16T11:00:00+08:00',
        supplierCostMinor: 1_250_000,
      }), 'PUT');
      assert.equal(replacement.status, 200, JSON.stringify(replacement.json));
      assert.equal(replacement.json.reservation.replacesReservationId, cancelled.json.cancelledReservations[0].id);
      assert.deepEqual(replacement.json.reservation.materialChanges.map(({ term }: Json) => term), ['property', 'checkOut']);
      assert.equal(replacement.json.reservation.materialChanges[0].booked, 'MOCK Replacement Villa');
      assert.equal(replacement.json.queueStatus, 'awaiting_traveler_acceptance');
      assert.deepEqual(replacement.json.scheduleConflicts, [
        `The departure transfer is booked for ${CHECK_OUT} 08:00 Bali time, but the hotel checkout is 2027-03-16.`,
      ]);
      assert.equal((await upload(`${route}/voucher`, operator, PDF, 'application/pdf', 'MOCK-replacement.pdf')).status, 200);
      assert.equal((await call(documentRoute, customer)).status, 404, 'the new voucher stays locked until confirmation');

      const pending = await call(changeRoute, customer);
      assert.equal(pending.json.status, 'awaiting_acceptance');
      assert.equal(pending.json.changes.find(({ term }: Json) => term === 'property').booked, 'MOCK Replacement Villa');
      travelerLeaks(pending.json, 'replacement review');
      const edited = await call(`${route}/reservation`, operator, reservationBody({
        propertyMatches: false, bookedPropertyName: 'MOCK Replacement Villa',
        confirmationReference: 'MOCK-HTL-0201', checkOutAt: '2027-03-16T11:00:00+08:00',
        meals: 'Breakfast for two', supplierCostMinor: 1_250_000,
      }), 'PUT');
      assert.equal(edited.status, 200, JSON.stringify(edited.json));
      assert.equal((await call(`${changeRoute}/accept`, customer, { version: pending.json.version })).status, 409);
      const latest = await call(changeRoute, customer);
      assert.equal((await call(`${changeRoute}/accept`, customer, { version: latest.json.version })).json.status, 'accepted');
      const acceptedStay = ((await call(`/trips/demo-bookings/${stay.bookingId}`, customer)).json.services as Json[])
        .find(({ id }) => id === stay.stayId)!;
      assert.deepEqual([acceptedStay.status, acceptedStay.document.available], ['needs_attention', false]);

      const confirmed = await call(`${route}/confirm`, operator, {});
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
      const replay = await call(`${route}/confirm`, operator, {});
      assert.deepEqual([replay.status, replay.json.replayed], [200, true]);
      const traveler = await call(`/trips/demo-bookings/${stay.bookingId}`, customer);
      const confirmedStay = (traveler.json.services as Json[]).find(({ id }) => id === stay.stayId)!;
      assert.equal(confirmedStay.status, 'confirmed');
      assert.equal(confirmedStay.cancelled, false);
      assert.equal(confirmedStay.details.property, 'MOCK Replacement Villa');
      assert.equal(confirmedStay.details.checkOutAt, '2027-03-16T11:00:00+08:00');
      assert.equal(confirmedStay.details.reservationReference, 'MOCK-HTL-0201');
      assert.equal(confirmedStay.document.available, true);
      assert.equal(confirmedStay.document.fileName, 'MOCK-replacement.pdf');
      assert.equal((await call(documentRoute, customer)).status, 200);
      assert.equal((await call(documentRoute, otherTraveler)).status, 404);
      travelerLeaks(traveler.json, 'rebooked booking');
      const transfer = (traveler.json.services as Json[]).find(({ id }) => id === departure!.id)!;
      assert.equal(transfer.details.pickupAt, departurePickup);

      const history = await db<{ status: string; reference: string }[]>`
        select status, confirmation_reference as reference from bookings.manual_stay_reservations
        where service_id = ${stay.stayId}::uuid order by created_at
      `;
      assert.deepEqual(history.map((row) => [row.status, row.reference]), [
        ['cancelled', 'MOCK-HTL-0200'], ['confirmed', 'MOCK-HTL-0201'],
      ]);
      assert.deepEqual(await snapshot(stay.bookingId), before);
      assert.equal(await intents(stay.bookingId), stayIntents);
      assert.equal(traveler.json.totalMinor, 1_380_000);
    });

    await t.test('rebooking price increase: a higher traveler price stays blocked on the replacement', async () => {
      const stay = await paidBooking('rebook-price');
      const route = `${queueRoute}/${stay.stayId}`;
      assert.equal((await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0300',
      }), 'PUT')).status, 200);
      assert.equal((await upload(`${route}/voucher`, operator, PDF, 'application/pdf', 'MOCK-price.pdf')).status, 200);
      assert.equal((await call(`${route}/confirm`, operator, {})).status, 200);
      assert.equal((await call(`${route}/cancel`, operator, { reason: 'MOCK cancelled for price test' })).status, 200);
      const recorded = await call(`${route}/reservation`, operator, reservationBody({
        confirmationReference: 'MOCK-HTL-0301', travelerPriceIncreaseMinor: 50_000,
      }), 'PUT');
      assert.equal(recorded.json.queueStatus, 'blocked_price_increase');
      const changeRoute = `/trips/demo-bookings/${stay.bookingId}/services/${stay.stayId}/hotel-change`;
      const change = await call(changeRoute, customer);
      assert.equal((await call(`${changeRoute}/accept`, customer, { version: change.json.version })).status, 200);
      assert.equal((await upload(`${route}/voucher`, operator, PDF, 'application/pdf', 'MOCK-price-2.pdf')).status, 200);
      const blocked = await call(`${route}/confirm`, operator, {});
      assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
      assert.match(JSON.stringify(blocked.json), /raise the traveler price/);
      assert.equal(await intents(stay.bookingId), 1);
    });
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    globalThis.fetch = originalFetch;
    const cleanupErrors: unknown[] = [];
    await app?.close().catch((error) => cleanupErrors.push(error));
    await nestClient?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await fixture?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch((error) => cleanupErrors.push(error));
    await admin.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    process.env = savedEnv;
    if (!primaryError && cleanupErrors.length > 0) throw cleanupErrors[0];
  }
});
