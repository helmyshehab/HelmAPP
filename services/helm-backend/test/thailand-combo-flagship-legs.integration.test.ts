/**
 * Flagship Cairo → Bangkok → Phuket checkout with per-leg flight confirmation.
 * Skips only when DATABASE_URL is unset (CI always sets it).
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { BANGKOK_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/bangkok-area-drive-minutes.v1.ts';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';
import { THAILAND_COMBO_MOCK_MOVE_LABEL } from '../src/modules/planner/domain/thailand-combo.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-4555-8555-555555555501';
const STAFF_ID = '66666666-6666-4666-8666-666666666601';

const CHECK_IN = '2027-04-10';
const MOVE_DATE = '2027-04-13';
const CHECK_OUT = '2027-04-16';

const FLIGHTS = {
  outbound: {
    airline: 'Mock Air',
    flightNumber: 'MS960',
    departureAirport: 'CAI',
    arrivalAirport: 'BKK',
    departureAt: '2027-04-10T08:00:00+02:00',
    arrivalAt: '2027-04-10T20:30:00+07:00',
    bookingReference: 'QA-CAI-BKK',
  },
  domestic: {
    airline: 'Mock Air',
    flightNumber: 'PG271',
    departureAirport: 'BKK',
    arrivalAirport: 'HKT',
    departureAt: '2027-04-13T09:15:00+07:00',
    arrivalAt: '2027-04-13T10:40:00+07:00',
    bookingReference: 'QA-BKK-HKT',
  },
  returning: {
    airline: 'Mock Air',
    flightNumber: 'MS961',
    departureAirport: 'HKT',
    arrivalAirport: 'CAI',
    departureAt: '2027-04-16T18:15:00+07:00',
    arrivalAt: '2027-04-17T01:45:00+02:00',
    bookingReference: 'QA-HKT-CAI',
  },
} as const;

type Service = {
  id: string;
  kind: string;
  serviceKey: string | null;
  status: string;
  details: Record<string, unknown>;
  lodgingSlug: string | null;
};

async function applyMigrations(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    await client.unsafe(readFileSync(
      path.join(repoRoot, 'services/helm-backend/test/support/thailand-expansion-catalog.sql'),
      'utf8',
    ));
  } finally {
    await client.end({ timeout: 1 });
  }
}

async function httpJson(
  baseUrl: string,
  method: string,
  pathName: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }
  }
  return { status: res.status, json };
}

function comboRequest(inclusions: string[], key: string) {
  return {
    destination: 'bangkok',
    dateMode: 'exact',
    checkIn: CHECK_IN,
    checkOut: CHECK_OUT,
    adults: 2,
    interests: ['food', 'nature'],
    asOfDate: '2027-03-01',
    departureAirportCode: 'CAI',
    budgetCurrency: 'EGP',
    displayCurrency: 'EGP',
    budgetAmountMinor: 12_000_000,
    budgetKind: 'target',
    budgetInclusions: inclusions,
    clientRequestKey: key,
    segments: [
      { destination: 'bangkok', nights: 3, stayAreaSlug: 'sukhumvit' },
      { destination: 'phuket', nights: 3, stayAreaSlug: 'patong' },
    ],
  };
}

async function confirmService(
  baseUrl: string,
  staffToken: string,
  bookingId: string,
  service: Service,
) {
  let details: Record<string, string>;
  if (service.serviceKey === 'combo-flight-outbound') details = { ...FLIGHTS.outbound };
  else if (service.serviceKey === 'combo-flight-domestic') details = { ...FLIGHTS.domestic };
  else if (service.serviceKey === 'combo-flight-return') details = { ...FLIGHTS.returning };
  else if (service.kind === 'flights' || service.kind === 'domestic_flights') {
    details = { ...FLIGHTS.outbound };
  } else if (service.kind === 'stay') {
    const phuket = service.lodgingSlug === 'patong';
    details = {
      property: phuket ? 'Mock Phuket hotel' : 'Mock Bangkok hotel',
      room: 'Assigned by the hotel',
      checkInAt: (phuket ? MOVE_DATE : CHECK_IN) + 'T15:00:00+07:00',
      checkOutAt: (phuket ? CHECK_OUT : MOVE_DATE) + 'T11:00:00+07:00',
      reservationReference: phuket ? 'MOCK-STAY-HKT' : 'MOCK-STAY-BKK',
    };
  } else if (service.kind === 'activity') {
    details = {
      activityName: 'Curated experience',
      time: '2027-04-11T09:00:00+07:00',
      meetingPoint: 'Lobby',
      provider: 'Mock Experiences',
    };
  } else {
    details = {
      pickup: 'Airport',
      dropoff: 'Hotel',
      pickupAt: '2027-04-10T21:00:00+07:00',
      providerContact: '+66-000-0000',
      confirmationReference: 'TR-TH-COMBO',
    };
  }
  const patch = await httpJson(
    baseUrl,
    'PATCH',
    `/v1/admin/trips/demo-bookings/${bookingId}/services/${service.id}`,
    staffToken,
    { status: 'confirmed', details },
  );
  assert.equal(patch.status, 200, JSON.stringify(patch.json));
}

test('flagship combo books three independent flight legs and keeps mock checkout idempotent', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const host = new URL(databaseUrl).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error('refusing non-local database');
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_flagship_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestApp: { close(): Promise<void>; getUrl(): Promise<string>; get<T>(token: unknown): T } | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const disposable = new URL(databaseUrl);
    disposable.pathname = `/${disposableDb}`;
    const disposableUrl = disposable.toString();
    await applyMigrations(disposableUrl);

    fixtureSql = postgres(disposableUrl, { max: 1 });
    await fixtureSql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'flagship-customer@example.test', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'flagship-staff@example.test', 'active')
    `;
    await fixtureSql`
      insert into identity.user_roles (user_id, role)
      values (${STAFF_ID}::uuid, 'operator'::identity.app_role)
    `;

    process.env.NODE_ENV = 'test';
    process.env.AUTH_PROVIDER = 'mock';
    process.env.SUPABASE_JWT_SECRET = jwtSecret;
    process.env.DATABASE_URL = disposableUrl;
    process.env.LOG_LEVEL = 'error';
    process.env.API_VERSION = 'v1';
    process.env.AI_PROVIDER = 'mock';
    process.env.PAYMENT_PROVIDER = 'mock';
    process.env.FLIGHT_PROVIDER = 'mock';
    process.env.STORAGE_PROVIDER = 'mock';
    process.env.NOTIFY_PROVIDER = 'console';
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'true';
    process.env.PLANNER_PERSONALIZATION_ENABLED = 'true';
    process.env.PLANNER_AI_KILL_SWITCH = 'true';
    process.env.PHUKET_BOOKING_CHECKOUT_ENABLED = 'true';
    process.env.PLANNER_THAILAND_LIVE_COMBO_ENABLED = 'false';
    process.env.PLANNER_LIVE_ITINERARY_ENABLED = 'false';
    process.env.HOTEL_LIVE_QUOTES_ENABLED = 'false';
    process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '40';
    process.env.PLANNER_BANGKOK_TRANSFER_MINUTES_JSON = JSON.stringify(BANGKOK_AREA_DRIVE_MINUTES);
    process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_AREA_DRIVE_MINUTES);

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { CLOCK_PORT } = await import('../src/infrastructure/ports/clock.port.ts');

    nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.get<{ now: () => Date }>(CLOCK_PORT).now = () => new Date('2027-01-10T00:00:00Z');
    (nestApp as { setGlobalPrefix(prefix: string): void }).setGlobalPrefix('v1');
    await (nestApp as { listen(port: number, host: string): Promise<void> }).listen(0, '127.0.0.1');
    nestDrizzleClient = (nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } }).$client as typeof nestDrizzleClient;

    const auth = nestApp.get<InstanceType<typeof MockAuthAdapter>>(MockAuthAdapter);
    const customerToken = await auth.issueAccessToken({ userId: CUSTOMER_ID, roles: ['customer'] });
    const staffToken = await auth.issueAccessToken({ userId: STAFF_ID, roles: ['operator'] });
    const baseUrl = await nestApp.getUrl();

    const personalize = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      ...comboRequest(['stays', 'flights', 'transfers', 'activities'], `flagship-preview-${randomUUID()}`),
    });
    assert.equal(personalize.status, 200, JSON.stringify(personalize.json));
    const previewToken = String(personalize.json.previewToken);
    const quotedTotal = Number(
      (personalize.json.estimate as { totals?: { groupTotalMinor?: number } } | undefined)?.totals?.groupTotalMinor,
    );
    assert.ok(quotedTotal > 0);
    const move = ((personalize.json.schedule as Array<{ label: string; dayNumber: number }>) ?? [])
      .filter(({ label }) => label === THAILAND_COMBO_MOCK_MOVE_LABEL);
    assert.equal(move[0]?.dayNumber, 4);

    const save = await httpJson(baseUrl, 'POST', `/v1/planner/previews/${previewToken}/save`, customerToken, {
      clientRequestKey: `flagship-save-${randomUUID()}`,
      title: 'QA flagship Cairo Bangkok Phuket',
    });
    assert.ok(save.status === 200 || save.status === 201, JSON.stringify(save.json));
    assert.equal(save.json.refreshNeeded, false, 'A new demo draft has no live quote to refresh');
    const draftId = String((save.json.draft as { id?: string } | undefined)?.id ?? save.json.id);
    const planVersion = Number(save.json.planVersion ?? 1);

    const reopen = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, customerToken);
    assert.equal(reopen.status, 200, JSON.stringify(reopen.json));
    assert.equal(reopen.json.refreshNeeded, false, 'Reopening a demo draft does not mark it stale');
    const reopened = reopen.json.draft as { id?: string; constraints?: { itinerary?: { nights?: number } } } | undefined;
    assert.equal(reopened?.id ?? reopen.json.id, draftId);

    const prepare = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      draftId,
      expectedPlanVersion: planVersion,
      clientRequestKey: `flagship-prepare-${randomUUID()}`,
    });
    assert.equal(prepare.status, 200, JSON.stringify(prepare.json));
    const payment = prepare.json.payment as { mockPayment?: boolean; totalMinor?: number };
    assert.equal(payment.mockPayment, true);
    assert.equal(payment.totalMinor, quotedTotal);
    const frozen = prepare.json.frozenPreview as { bookingKind?: string; syntheticPricing?: boolean };
    assert.equal(frozen.bookingKind, 'thailand_combo');
    const offerToken = String(prepare.json.offerToken);
    const offerFingerprint = String(prepare.json.offerFingerprint);

    const payKey = `flagship-pay-${randomUUID()}`;
    const pay = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken,
      offerFingerprint,
      clientRequestKey: payKey,
    });
    assert.equal(pay.status, 200, JSON.stringify(pay.json));
    const bookingId = String(pay.json.bookingId);
    assert.equal(pay.json.mockPayment, true);
    assert.equal(pay.json.totalMinor, quotedTotal);

    const retry = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken,
      offerFingerprint,
      clientRequestKey: payKey,
    });
    assert.equal(retry.status, 200, JSON.stringify(retry.json));
    assert.equal(retry.json.bookingId, bookingId);
    assert.equal((retry.json.paymentAttempt as { reused?: boolean }).reused, true);

    const staffView = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${bookingId}`,
      staffToken,
    );
    assert.equal(staffView.status, 200, JSON.stringify(staffView.json));
    const staffBooking = ((staffView.json.items as Array<{ id: string; services: Service[] }>) ?? [])
      .find((item) => item.id === bookingId);
    assert.ok(staffBooking);
    const flightRows = staffBooking.services.filter((service) =>
      service.kind === 'flights' || service.kind === 'domestic_flights');
    assert.deepEqual(
      flightRows.map((service) => [service.serviceKey, service.kind, service.details.departureAirport, service.details.arrivalAirport]),
      [
        ['combo-flight-outbound', 'flights', 'CAI', 'BKK'],
        ['combo-flight-domestic', 'domestic_flights', 'BKK', 'HKT'],
        ['combo-flight-return', 'flights', 'HKT', 'CAI'],
      ],
    );
    const serviceIds = staffBooking.services.map((service) => service.id).sort();

    const retryServices = await fixtureSql`
      select id::text as id from bookings.demo_booking_services where booking_id = ${bookingId}::uuid order by id
    `;
    assert.deepEqual(retryServices.map((row) => row.id).sort(), serviceIds);

    for (const service of staffBooking.services) {
      await confirmService(baseUrl, staffToken, bookingId, service);
    }

    const returnService = flightRows.find((service) => service.serviceKey === 'combo-flight-return')!;
    const inbound = flightRows.find((service) => service.serviceKey === 'combo-flight-outbound')!;
    const editedReturn = await httpJson(
      baseUrl,
      'PATCH',
      `/v1/admin/trips/demo-bookings/${bookingId}/services/${returnService.id}`,
      staffToken,
      {
        status: 'confirmed',
        details: { ...FLIGHTS.returning, flightNumber: 'MS963', bookingReference: 'QA-HKT-CAI-EDIT' },
      },
    );
    assert.equal(editedReturn.status, 200, JSON.stringify(editedReturn.json));

    const staffReload = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${bookingId}`,
      staffToken,
    );
    const reloaded = ((staffReload.json.items as Array<{ id: string; services: Service[] }>) ?? [])
      .find((item) => item.id === bookingId)!;
    const reloadedFlights = reloaded.services.filter((service) =>
      service.kind === 'flights' || service.kind === 'domestic_flights');
    assert.equal(reloadedFlights.length, 3);
    assert.equal(reloadedFlights.find((service) => service.id === inbound.id)?.details.flightNumber, 'MS960');
    assert.equal(reloadedFlights.find((service) => service.id === inbound.id)?.details.bookingReference, 'QA-CAI-BKK');
    assert.equal(reloadedFlights.find((service) => service.serviceKey === 'combo-flight-domestic')?.details.flightNumber, 'PG271');
    assert.equal(reloadedFlights.find((service) => service.id === returnService.id)?.details.flightNumber, 'MS963');
    assert.equal(reloadedFlights.find((service) => service.id === returnService.id)?.details.departureAt, FLIGHTS.returning.departureAt);

    const traveler = await httpJson(baseUrl, 'GET', `/v1/trips/demo-bookings/${bookingId}`, customerToken);
    assert.equal(traveler.status, 200, JSON.stringify(traveler.json));
    assert.equal(traveler.json.status, 'confirmed');
    const travelerFlights = ((traveler.json.services as Service[]) ?? []).filter((service) =>
      service.kind === 'flights' || service.kind === 'domestic_flights');
    assert.equal(travelerFlights.length, 3);
    assert.equal(travelerFlights[0]?.details.departureAirport, 'CAI');
    assert.equal(travelerFlights[2]?.details.departureAirport, 'HKT');
    const itinerary = (traveler.json.constraints as { itinerary?: { tripMode?: { days?: Array<{ dayNumber: number; stops: Array<{ label: string }> }> } } }).itinerary;
    assert.equal(itinerary?.tripMode?.days?.length, 7);
    assert.ok(itinerary?.tripMode?.days?.[3]?.stops.some((stop) => stop.label === THAILAND_COMBO_MOCK_MOVE_LABEL));

    const staysOnlyPersonalize = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      ...comboRequest(['stays', 'transfers'], `flagship-stays-${randomUUID()}`),
    });
    assert.equal(staysOnlyPersonalize.status, 200, JSON.stringify(staysOnlyPersonalize.json));
    const staysSave = await httpJson(
      baseUrl,
      'POST',
      `/v1/planner/previews/${String(staysOnlyPersonalize.json.previewToken)}/save`,
      customerToken,
      { clientRequestKey: `flagship-stays-save-${randomUUID()}`, title: 'QA flagship stays only' },
    );
    const staysDraftId = String((staysSave.json.draft as { id?: string } | undefined)?.id ?? staysSave.json.id);
    const staysPrepare = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      draftId: staysDraftId,
      expectedPlanVersion: Number(staysSave.json.planVersion ?? 1),
      clientRequestKey: `flagship-stays-prepare-${randomUUID()}`,
    });
    assert.equal(staysPrepare.status, 200, JSON.stringify(staysPrepare.json));
    const staysPay = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken: staysPrepare.json.offerToken,
      offerFingerprint: staysPrepare.json.offerFingerprint,
      clientRequestKey: `flagship-stays-pay-${randomUUID()}`,
    });
    assert.equal(staysPay.status, 200, JSON.stringify(staysPay.json));
    const staysBookingId = String(staysPay.json.bookingId);
    const staysStaff = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${staysBookingId}`,
      staffToken,
    );
    const staysServices = ((staysStaff.json.items as Array<{ services: Service[] }>) ?? [])[0]?.services ?? [];
    assert.equal(staysServices.filter((service) => service.kind === 'flights' || service.kind === 'domestic_flights').length, 0);
    const staysTraveler = await httpJson(baseUrl, 'GET', `/v1/trips/demo-bookings/${staysBookingId}`, customerToken);
    assert.equal(
      ((staysTraveler.json.services as Service[]) ?? [])
        .filter((service) => service.kind === 'flights' || service.kind === 'domestic_flights').length,
      0,
    );

    const [legacyRow] = await fixtureSql<Array<{ id: string }>>`
      insert into bookings.demo_booking_services (booking_id, kind, status, details)
      values (${staysBookingId}::uuid, 'flights', 'pending', '{}'::jsonb)
      returning id::text as id
    `;
    const legacyConfirm = await httpJson(
      baseUrl,
      'PATCH',
      `/v1/admin/trips/demo-bookings/${staysBookingId}/services/${legacyRow!.id}`,
      staffToken,
      {
        status: 'confirmed',
        details: {
          airline: 'Mock Air',
          flightNumber: 'MS960',
          departureAirport: 'CAI',
          arrivalAirport: 'BKK',
          departureAt: FLIGHTS.outbound.departureAt,
          arrivalAt: FLIGHTS.outbound.arrivalAt,
          bookingReference: 'LEGACY-GROUPED',
        },
      },
    );
    assert.equal(legacyConfirm.status, 200, JSON.stringify(legacyConfirm.json));
    const legacy = await httpJson(baseUrl, 'GET', `/v1/trips/demo-bookings/${staysBookingId}`, customerToken);
    const legacyFlight = ((legacy.json.services as Service[]) ?? []).find((service) => service.kind === 'flights');
    assert.equal(legacyFlight?.serviceKey, null);
    assert.equal(legacyFlight?.details.bookingReference, 'LEGACY-GROUPED');
    assert.equal(legacyFlight?.details.flightNumber, 'MS960');
  } finally {
    await nestApp?.close();
    await nestDrizzleClient?.end({ timeout: 1 }).catch(() => undefined);
    await fixtureSql?.end({ timeout: 1 });
    await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch(() => undefined);
    await adminSql.end({ timeout: 1 });
  }
});
