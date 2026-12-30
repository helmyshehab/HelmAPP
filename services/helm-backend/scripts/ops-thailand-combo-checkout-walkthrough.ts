/**
 * Combo checkout walkthrough: personalize → save draft → prepare → pay → staff confirm.
 * Requires a migrated disposable Postgres DATABASE_URL with the seed and Thailand fixtures.
 * Asserts booking_kind=thailand_combo and Trip Mode unlock only after all services confirmed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { BANGKOK_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/bangkok-area-drive-minutes.v1.ts';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';
import { THAILAND_COMBO_MOCK_MOVE_LABEL } from '../src/modules/planner/domain/thailand-combo.ts';
import { recommendThailandMultiCity } from '../src/modules/planner/domain/thailand-multi-city-recommend.ts';

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const STAFF_ID = '66666666-6666-6666-6666-666666666666';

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

async function main() {
  const envPath = new URL('../../../.env', import.meta.url);
  const envFile = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  let databaseUrl =
    process.env.DATABASE_URL ??
    envFile.split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length).trim();
  if (!databaseUrl) throw new Error('DATABASE_URL required');
  if (
    (databaseUrl.startsWith('"') && databaseUrl.endsWith('"')) ||
    (databaseUrl.startsWith("'") && databaseUrl.endsWith("'"))
  ) {
    databaseUrl = databaseUrl.slice(1, -1);
  }
  const host = new URL(databaseUrl).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error('refusing non-local database');
  }

  const jwtSecret =
    process.env.SUPABASE_JWT_SECRET ??
    envFile.split(/\r?\n/).find((line) => line.startsWith('SUPABASE_JWT_SECRET='))?.slice('SUPABASE_JWT_SECRET='.length).trim() ??
    'test-only-helm-jwt-secret-min-32-chars!!';

  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    await sql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values
        (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'combo-checkout@test.local', 'active'),
        (${STAFF_ID}::uuid, ${STAFF_ID}, 'combo-staff@test.local', 'active')
      on conflict (id) do nothing
    `;
  } finally {
    await sql.end({ timeout: 1 });
  }

  const rec = recommendThailandMultiCity(6);

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret.replace(/^["']|["']$/g, '');
  process.env.DATABASE_URL = databaseUrl;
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
  process.env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED = 'false';
  process.env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = 'false';
  process.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED = 'false';
  process.env.PLANNER_BALI_STAY_MOCK_ENABLED = 'false';
  delete process.env.SERPAPI_KEY;
  delete process.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;
  process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '40';
  process.env.PLANNER_QUOTA_DAY_REGEN_PER_DAY = '40';
  process.env.PLANNER_BANGKOK_TRANSFER_MINUTES_JSON = JSON.stringify(BANGKOK_AREA_DRIVE_MINUTES);
  process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_AREA_DRIVE_MINUTES);

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
  const { CLOCK_PORT } = await import('../src/infrastructure/ports/clock.port.ts');

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.get(CLOCK_PORT).now = () => new Date('2027-01-10T00:00:00Z');
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
  const auth = nestApp.get(MockAuthAdapter);
  const customerToken = await auth.issueAccessToken({
    userId: CUSTOMER_ID,
    roles: ['customer'],
  });
  const staffToken = await auth.issueAccessToken({
    userId: STAFF_ID,
    roles: ['operator'],
  });
  const baseUrl = await nestApp.getUrl();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== baseUrl) throw new Error('The mock walkthrough only permits requests to its own backend');
    return originalFetch(input, init);
  };
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];

  try {
    const personalize = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      destination: 'bangkok',
      dateMode: 'exact',
      checkIn: '2027-03-16',
      checkOut: '2027-03-22',
      adults: 2,
      interests: ['food', 'nature'],
      asOfDate: '2027-03-01',
      departureAirportCode: 'CAI',
      budgetCurrency: 'EGP',
      displayCurrency: 'EGP',
      budgetAmountMinor: 12_000_000,
      budgetKind: 'target',
      budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
      clientRequestKey: `combo-checkout-${randomUUID()}`,
      segments: rec.segments,
    });
    const previewToken = personalize.json.previewToken as string | undefined;
    const estimate = personalize.json.estimate as { completeness?: { isComplete?: boolean }; totals?: { groupTotalMinor?: number } } | null;
    checks.push({
      name: 'combo personalize complete',
      ok:
        personalize.status === 200 &&
        typeof previewToken === 'string' &&
        estimate?.completeness?.isComplete === true &&
        Number(estimate?.totals?.groupTotalMinor) > 0,
      detail: `status=${personalize.status} complete=${String(estimate?.completeness?.isComplete)} total=${String(estimate?.totals?.groupTotalMinor)}`,
    });

    if (!previewToken) {
      console.log(JSON.stringify({ checks, personalize: personalize.json }, null, 2));
      process.exitCode = 1;
      return;
    }

    const move = (personalize.json.schedule as Array<{ label: string; dayNumber: number }> | undefined)
      ?.filter(({ label }) => label === THAILAND_COMBO_MOCK_MOVE_LABEL);
    const moveDay = rec.segments[0]!.nights + 1;
    checks.push({
      name: 'domestic flight uses the day the traveler changes hotels',
      ok: move?.length === 1 && move[0]?.dayNumber === moveDay,
      detail: 'expected day ' + moveDay + ', got ' + String(move?.[0]?.dayNumber),
    });

    const save = await httpJson(baseUrl, 'POST', `/v1/planner/previews/${previewToken}/save`, customerToken, {
      clientRequestKey: `combo-save-${randomUUID()}`,
      title: 'Bangkok → Phuket checkout walkthrough',
    });
    const draft = save.json.draft as { id?: string } | undefined;
    const draftId = draft?.id ?? (save.json.id as string | undefined);
    const planVersion = Number(save.json.planVersion ?? 1);
    checks.push({
      name: 'save combo draft',
      ok: save.status === 200 || save.status === 201,
      detail: `status=${save.status} draftId=${String(draftId)}`,
    });

    const prepare = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/prepare', customerToken, {
      draftId,
      expectedPlanVersion: planVersion,
      clientRequestKey: `combo-prepare-${randomUUID()}`,
    });
    const offerToken = prepare.json.offerToken as string | undefined;
    const offerFingerprint = prepare.json.offerFingerprint as string | undefined;
    const frozen = prepare.json.frozenPreview as { bookingKind?: string } | undefined;
    checks.push({
      name: 'checkout prepare thailand_combo',
      ok: prepare.status === 200 && typeof offerToken === 'string' && frozen?.bookingKind === 'thailand_combo',
      detail: `status=${prepare.status} bookingKind=${String(frozen?.bookingKind)}`,
    });

    if (!offerToken || !offerFingerprint) {
      console.log(JSON.stringify({ checks, prepare: prepare.json }, null, 2));
      process.exitCode = 1;
      return;
    }

    const pay = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/pay', customerToken, {
      offerToken,
      offerFingerprint,
      clientRequestKey: `combo-pay-${randomUUID()}`,
    });
    const bookingId = (pay.json.bookingId ?? (pay.json as { booking?: { id?: string } }).booking?.id) as
      | string
      | undefined;
    const fulfillmentAfterPay = String(pay.json.fulfillmentStatus ?? '');
    checks.push({
      name: 'pay deposit awaiting ops',
      ok: pay.status === 200 && typeof bookingId === 'string' && fulfillmentAfterPay === 'awaiting_operations',
      detail: `status=${pay.status} bookingId=${String(bookingId)} fulfillment=${fulfillmentAfterPay}`,
    });

    if (!bookingId) {
      console.log(JSON.stringify({ checks, pay: pay.json }, null, 2));
      process.exitCode = 1;
      return;
    }

    const bookingPath = '/v1/trips/demo-bookings/' + bookingId;
    const tripModeChat = (token: string, date: string) =>
      httpJson(baseUrl, 'POST', bookingPath + '/breathtaking/chat', token, { date, question: 'Coffee nearby' });
    const moveDate = '2027-03-19';
    const pendingTripMode = await tripModeChat(customerToken, moveDate);

    const staffList = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${bookingId}`,
      staffToken,
    );
    const staffItems = (staffList.json.items ?? []) as Array<Record<string, unknown>>;
    const staffBooking = staffItems[0];
    const services = (staffBooking?.services ?? []) as Array<{ id: string; kind: string }>;
    checks.push({
      name: 'staff sees thailand_combo booking',
      ok: staffList.status === 200 && staffBooking?.bookingKind === 'thailand_combo',
      detail: `status=${staffList.status} kind=${String(staffBooking?.bookingKind)} services=${services.length}`,
    });

    for (const service of services) {
      let details: Record<string, string>;
      if (service.kind === 'flights' || service.kind === 'domestic_flights') {
        details = {
          airline: 'Mock Air',
          flightNumber: 'MA900',
          departureAt: '2027-03-16T08:00:00+07:00',
          arrivalAt: '2027-03-16T20:00:00+07:00',
          bookingReference: 'FLIGHT-TH-COMBO',
        };
      } else if (service.kind === 'stay') {
        details = {
          property: 'Thailand combo stay',
          room: 'Standard',
          checkInAt: '2027-03-16T15:00:00+07:00',
          checkOutAt: '2027-03-19T11:00:00+07:00',
          reservationReference: 'STAY-TH-COMBO',
        };
      } else if (service.kind === 'activity') {
        details = {
          activityName: 'Curated experience',
          time: '2027-03-17T09:00:00+07:00',
          meetingPoint: 'Lobby',
          provider: 'Mock Experiences',
        };
      } else {
        details = {
          pickup: 'Airport',
          dropoff: 'Hotel',
          pickupAt: '2027-03-16T14:00:00+07:00',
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
      checks.push({
        name: `confirm ${service.kind} ${service.id.slice(0, 8)}`,
        ok: patch.status === 200,
        detail: `status=${patch.status}`,
      });
    }

    const viewAfter = await httpJson(
      baseUrl,
      'GET',
      `/v1/planner/checkout/bookings/${bookingId}`,
      customerToken,
    );
    const fulfillment = String(viewAfter.json.fulfillmentStatus ?? '');
    checks.push({
      name: 'staff confirm unlocks trip-ready',
      ok: viewAfter.status === 200 && fulfillment === 'confirmed',
      detail: `status=${viewAfter.status} fulfillment=${fulfillment}`,
    });
    checks.push({
      name: 'trip mode remains locked until confirmed',
      ok: fulfillmentAfterPay === 'awaiting_operations' && fulfillment === 'confirmed',
      detail: `before=${fulfillmentAfterPay} after=${fulfillment}`,
    });

    const tripMode = await tripModeChat(customerToken, moveDate);
    const outside = await tripModeChat(customerToken, '2027-03-23');
    const otherUser = await tripModeChat(staffToken, moveDate);
    const bookingView = await httpJson(baseUrl, 'GET', bookingPath, customerToken);
    const constraints = bookingView.json.constraints as {
      expansionDemo?: boolean;
      itinerary?: { tripMode?: { days: Array<{ date: string; city: string; stops: Array<{ label: string }> }> } };
    } | undefined;
    const days = constraints?.itinerary?.tripMode?.days ?? [];
    const savedMove = days.find(({ stops }) => stops.some(({ label }) => label === THAILAND_COMBO_MOCK_MOVE_LABEL));
    checks.push({
      name: 'confirmed combo exposes seven Trip Mode days with the domestic move on Phuket arrival',
      ok: constraints?.expansionDemo !== true && days.length === 7 && days[0]?.city === 'bangkok' &&
        days.at(-1)?.date === '2027-03-22' && savedMove?.date === moveDate && savedMove.city === 'phuket',
      detail: 'days=' + days.length + ', move=' + (savedMove?.date ?? 'missing'),
    });
    checks.push({
      name: 'enhanced Trip Mode requires confirmation, correct owner, and a date on the trip',
      ok: pendingTripMode.status === 409 && tripMode.status === 201 && tripMode.json.source === 'catalog' &&
        outside.status === 404 && otherUser.status === 404,
      detail: 'pending=' + pendingTripMode.status + ', confirmed=' + tripMode.status +
        ', outside=' + outside.status + ', other=' + otherUser.status,
    });

    console.log(JSON.stringify({ baseUrl, checks }, null, 2));
    if (checks.some((c) => !c.ok)) process.exitCode = 1;
  } finally {
    globalThis.fetch = originalFetch;
    await nestApp.close();
    if (drizzleClient?.$client?.end) {
      await drizzleClient.$client.end({ timeout: 1 }).catch(() => undefined);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
