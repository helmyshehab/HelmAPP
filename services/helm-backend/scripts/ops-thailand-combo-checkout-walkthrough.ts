/**
 * Combo checkout walkthrough: personalize → save draft → prepare → pay → confirm → cancel → refund → rebook.
 * Requires a migrated disposable Postgres DATABASE_URL with the seed and Thailand fixtures.
 * Asserts that confirmation unlocks Trip Mode and remaining confirmed services keep it available after cancellation.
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
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';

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
  const { MockPaymentAdapter } = await import('../src/infrastructure/adapters/mock/mock-payment.adapter.ts');
  const { MockStorageAdapter } = await import('../src/infrastructure/adapters/mock/mock-storage.adapter.ts');
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
  const { CLOCK_PORT } = await import('../src/infrastructure/ports/clock.port.ts');

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.get(CLOCK_PORT).now = () => new Date('2027-01-10T00:00:00Z');
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void>; unsafe?: (query: string, args: string[]) => Promise<unknown> } };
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
    const adminBookingPath = '/v1/admin/trips/demo-bookings/' + bookingId;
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
    const services = (staffBooking?.services ?? []) as Array<{
      id: string;
      kind: string;
      lodgingSlug: string | null;
      serviceKey: string | null;
    }>;
    const flightLegs = services.filter((service) =>
      service.kind === 'flights' || service.kind === 'domestic_flights');
    checks.push({
      name: 'staff sees thailand_combo booking',
      ok: staffList.status === 200 && staffBooking?.bookingKind === 'thailand_combo',
      detail: `status=${staffList.status} kind=${String(staffBooking?.bookingKind)} services=${services.length}`,
    });
    checks.push({
      name: 'staff sees separate CAI-BKK, BKK-HKT, and HKT-CAI flight rows',
      ok: flightLegs.map((service) => service.serviceKey).join(',') ===
        'combo-flight-outbound,combo-flight-domestic,combo-flight-return',
      detail: flightLegs.map((service) => `${service.serviceKey}:${service.kind}`).join(','),
    });

    for (const service of services) {
      let details: Record<string, string>;
      if (service.kind === 'flights' || service.kind === 'domestic_flights') {
        const outbound = service.serviceKey === 'combo-flight-outbound';
        const domestic = service.serviceKey === 'combo-flight-domestic';
        details = {
          airline: 'Mock Air',
          flightNumber: outbound ? 'MS960' : domestic ? 'PG271' : 'MS961',
          departureAirport: outbound ? 'CAI' : domestic ? 'BKK' : 'HKT',
          arrivalAirport: outbound ? 'BKK' : domestic ? 'HKT' : 'CAI',
          departureAt: outbound
            ? '2027-03-16T08:00:00+02:00'
            : domestic
              ? '2027-03-19T09:15:00+07:00'
              : '2027-03-22T18:15:00+07:00',
          arrivalAt: outbound
            ? '2027-03-16T20:30:00+07:00'
            : domestic
              ? '2027-03-19T10:40:00+07:00'
              : '2027-03-23T01:45:00+02:00',
          bookingReference: outbound ? 'FLIGHT-CAI-BKK' : domestic ? 'FLIGHT-BKK-HKT' : 'FLIGHT-HKT-CAI',
        };
      } else if (service.kind === 'stay') {
        const phuket = service.lodgingSlug === rec.segments[1]!.stayAreaSlug;
        details = {
          property: phuket ? 'Mock Phuket hotel' : 'Mock Bangkok hotel',
          room: 'Assigned by the hotel',
          checkInAt: (phuket ? moveDate : '2027-03-16') + 'T15:00:00+07:00',
          checkOutAt: (phuket ? '2027-03-22' : moveDate) + 'T11:00:00+07:00',
          reservationReference: phuket ? 'MOCK-STAY-HKT' : 'MOCK-STAY-BKK',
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

    const staffReload = await httpJson(
      baseUrl,
      'GET',
      `/v1/admin/trips/demo-bookings?id=${bookingId}`,
      staffToken,
    );
    const reloadedFlights = (((staffReload.json.items as Array<{ services?: Array<{ serviceKey: string | null; details: Record<string, unknown> }> }> | undefined)?.[0]?.services) ?? [])
      .filter((service) => service.serviceKey?.startsWith('combo-flight-'));
    checks.push({
      name: 'reloaded staff booking keeps each flight leg independent',
      ok: reloadedFlights.length === 3 &&
        reloadedFlights.find((service) => service.serviceKey === 'combo-flight-outbound')?.details.flightNumber === 'MS960' &&
        reloadedFlights.find((service) => service.serviceKey === 'combo-flight-domestic')?.details.flightNumber === 'PG271' &&
        reloadedFlights.find((service) => service.serviceKey === 'combo-flight-return')?.details.flightNumber === 'MS961',
      detail: reloadedFlights.map((service) => `${service.serviceKey}=${String(service.details.flightNumber)}`).join(','),
    });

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

    const stays = services.filter(({ kind }) => kind === 'stay');
    if (stays.length !== 2) throw new Error('Expected the two property-level stays');
    const cancelledStay = stays.find(({ lodgingSlug }) => lodgingSlug === rec.segments[0]!.stayAreaSlug);
    const remainingStay = stays.find(({ lodgingSlug }) => lodgingSlug === rec.segments[1]!.stayAreaSlug);
    if (!cancelledStay || !remainingStay) throw new Error('Expected Bangkok and Phuket hotel services');
    const stayPath = (service: { id: string }) => '/services/' + service.id;
    const upload = (service: { id: string }, filename = 'mock-voucher.pdf') => {
      const form = new FormData();
      form.append('file', new Blob(['%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n' +
        'trailer << /Root 1 0 R >>\n% ' + filename + '\n%%EOF\n'], { type: 'application/pdf' }), filename);
      return fetch(baseUrl + adminBookingPath + stayPath(service) + '/document', {
        method: 'POST', headers: { Authorization: 'Bearer ' + staffToken }, body: form,
      });
    };
    const document = (service: { id: string }) => httpJson(baseUrl, 'GET', bookingPath + stayPath(service) + '/document', customerToken);
    const uploads = await Promise.all(stays.map((service) => upload(service)));
    const originalDocs = await Promise.all(stays.map(document));
    checks.push({
      name: 'both confirmed hotels have a voucher before cancellation',
      ok: uploads.every(({ status }) => status === 201) && originalDocs.every(({ status }) => status === 200),
      detail: 'upload=' + uploads.map(({ status }) => status).join(',') +
        ', document=' + originalDocs.map(({ status }) => status).join(','),
    });

    const adminToken = await auth.issueAccessToken({ userId: ADMIN_ID });
    const cancellationPath = adminBookingPath + stayPath(cancelledStay) + '/cancel';
    const cancellation = { reason: 'Mock hotel confirmed the cancellation offline', cancellationReference: 'MOCK-CXL-COMBO' };
    const cancel = await httpJson(baseUrl, 'POST', cancellationPath, adminToken, cancellation);
    const cancelReplay = await httpJson(baseUrl, 'POST', cancellationPath, adminToken, cancellation);
    const ledger = () => httpJson(baseUrl, 'GET', '/v1/admin/refunds?bookingId=' + bookingId, adminToken);
    const afterCancel = await httpJson(baseUrl, 'GET', bookingPath, customerToken);
    const afterServices = afterCancel.json.services as Array<{ id: string; status: string; cancelled: boolean; document: { available: boolean } }>;
    const cancelled = afterServices.find(({ id }) => id === cancelledStay.id);
    const stillConfirmed = afterServices.find(({ id }) => id === remainingStay.id);
    const oldVoucher = await document(cancelledStay);
    const keptVoucher = await document(remainingStay);
    const blockedBalance = await httpJson(baseUrl, 'POST', '/v1/planner/checkout/bookings/' + bookingId + '/pay-balance',
      customerToken, { clientRequestKey: 'combo-balance-' + randomUUID() });
    const beforeRefund = await ledger();
    checks.push({
      name: 'replaying hotel cancellation keeps just its voucher locked and puts the balance on hold',
      ok: cancel.status === 200 && cancel.json.reused === false && cancelReplay.status === 200 &&
        cancelReplay.json.reused === true && cancelled?.cancelled === true && cancelled.document.available === false &&
        stillConfirmed?.status === 'confirmed' && keptVoucher.status === 200 && oldVoucher.status === 404 &&
        bookingView.json.canPayBalance === true && afterCancel.json.canPayBalance === false && blockedBalance.status === 409 &&
        Array.isArray(beforeRefund.json.refunds) && beforeRefund.json.refunds.length === 0 &&
        !JSON.stringify(afterCancel.json).includes(cancellation.cancellationReference),
      detail: 'cancel=' + cancel.status + ', replay=' + cancelReplay.status + ', cancelled voucher=' + oldVoucher.status +
        ', other voucher=' + keptVoucher.status + ', balance=' + blockedBalance.status,
    });

    const db = postgres(databaseUrl, { max: 1, onnotice() {} });
    try {
      const charges = () => db<{ id: string; purpose: string; amount: number }[]>`
        select id::text, purpose, amount_minor::int as amount
        from bookings.payment_intents where booking_id = ${bookingId}::uuid and status = 'succeeded' and mock
      `;
      const originalCharges = await charges();
      const [deposit] = originalCharges;
      if (originalCharges.length !== 1 || deposit?.purpose !== 'deposit') {
        throw new Error('Expected exactly one mock deposit before refund: ' + JSON.stringify(originalCharges));
      }
      const refundInput = {
        bookingId, paymentIntentId: deposit.id, amountMinor: 100_000,
        reason: 'Partial refund after mock hotel cancellation', clientRequestKey: 'combo-refund-' + randomUUID(),
      };
      const payments = nestApp.get(MockPaymentAdapter);
      payments.refundScript.push('lost_response');
      const lostRefund = await httpJson(baseUrl, 'POST', '/v1/admin/refunds', adminToken, refundInput);
      const open = (await ledger()).json.refunds as Array<{ id: string; status: string }>;
      if (open.length !== 1 || open[0]?.status !== 'requested') throw new Error('Expected one unresolved refund');
      const refundRetry = await httpJson(baseUrl, 'POST', '/v1/admin/refunds/' + open[0].id + '/retry', adminToken, {});
      const refundReplay = await httpJson(baseUrl, 'POST', '/v1/admin/refunds', adminToken, refundInput);
      const refunds = (await ledger()).json.refunds as Array<{ id: string; status: string }>;
      const travelerAfter = await httpJson(baseUrl, 'GET', bookingPath, customerToken);
      checks.push({
        name: 'a lost mock refund response reconciles one refund and leaves the accepted total intact',
        ok: lostRefund.status === 503 && refundRetry.status === 200 && refundRetry.json.status === 'succeeded' &&
          refundReplay.status === 200 && refundReplay.json.created === false && refunds.length === 1 &&
          refunds[0]?.id === open[0].id && refunds[0]?.status === 'succeeded' && payments.refunds.size === 1 &&
          (await charges()).length === 1 && travelerAfter.json.amountRefundedMinor === refundInput.amountMinor &&
          travelerAfter.json.totalMinor === bookingView.json.totalMinor && travelerAfter.json.canPayBalance === false,
        detail: 'lost=' + lostRefund.status + ', retry=' + refundRetry.status + ', ledger=' + refunds.length +
          ', mock provider=' + payments.refunds.size + ', traveler refunded=' + travelerAfter.json.amountRefundedMinor,
      });
    } finally {
      await db.end({ timeout: 1 });
    }

    const afterCancelChat = await tripModeChat(customerToken, moveDate);
    const afterCancelOtherUser = await tripModeChat(staffToken, moveDate);
    const afterCancelOutside = await tripModeChat(customerToken, '2027-03-23');
    checks.push({
      name: 'Trip Mode continues to serve the remaining confirmed trip after cancellation and refund',
      ok: afterCancelChat.status === 201 && afterCancelChat.json.source === 'catalog' &&
        afterCancelOtherUser.status === 404 && afterCancelOutside.status === 404,
      detail: 'owner=' + afterCancelChat.status + ', other=' + afterCancelOtherUser.status +
        ', outside=' + afterCancelOutside.status,
    });

    const transfer = services.find(({ kind }) => kind === 'transfers');
    if (!transfer) throw new Error('Expected a transfer service');
    const transferPath = adminBookingPath + '/services/' + transfer.id;
    const pendingTransfer = await httpJson(baseUrl, 'PATCH', transferPath, staffToken, { status: 'pending' });
    const chatWithPendingTransfer = await tripModeChat(customerToken, moveDate);
    const attention = await httpJson(baseUrl, 'PATCH', transferPath, staffToken, {
      status: 'needs_attention', attentionNote: 'Mock transfer requires staff follow-up',
    });
    const chatWithAttention = await tripModeChat(customerToken, moveDate);
    checks.push({
      name: 'a pending service may coexist with a cancellation, while other issues still lock Trip Mode',
      ok: pendingTransfer.status === 200 && chatWithPendingTransfer.status === 201 &&
        attention.status === 200 && chatWithAttention.status === 409,
      detail: 'pending=' + pendingTransfer.status + '/' + chatWithPendingTransfer.status +
        ', needs attention=' + attention.status + '/' + chatWithAttention.status,
    });

    const remaining = services.filter(({ id }) => id !== cancelledStay.id);
    for (const service of remaining) {
      const pending = await httpJson(baseUrl, 'PATCH', adminBookingPath + '/services/' + service.id,
        staffToken, { status: 'pending' });
      if (pending.status !== 200) throw new Error('Could not return the remaining service to pending');
    }
    const chatWithNoneConfirmed = await tripModeChat(customerToken, moveDate);
    checks.push({
      name: 'a cancellation alone does not open Trip Mode without a confirmed service',
      ok: chatWithNoneConfirmed.status === 409,
      detail: 'status=' + chatWithNoneConfirmed.status,
    });
    const rebookPath = adminBookingPath + stayPath(cancelledStay) + '/rebook';
    const replacementInput = { reservationReference: 'MOCK-STAY-BKK-REPLACEMENT', sameTermsConfirmed: true };
    const refusedOperator = await httpJson(baseUrl, 'POST', rebookPath, staffToken, replacementInput);
    const refusedTerms = await httpJson(baseUrl, 'POST', rebookPath, adminToken, { ...replacementInput, sameTermsConfirmed: false });
    const refusedReference = await httpJson(baseUrl, 'POST', rebookPath, adminToken, { ...replacementInput, reservationReference: 'MOCK-STAY-BKK' });
    const refusedActive = await httpJson(baseUrl, 'POST', adminBookingPath + stayPath(remainingStay) + '/rebook',
      adminToken, replacementInput);
    checks.push({
      name: 'only an administrator can rebook a cancelled hotel with unchanged terms and a new reference',
      ok: refusedOperator.status === 403 && refusedTerms.status === 400 && refusedReference.status === 409 && refusedActive.status === 409,
      detail: [refusedOperator.status, refusedTerms.status, refusedReference.status, refusedActive.status].join(','),
    });

    const replacements = await Promise.all([1, 2, 3].map(() => httpJson(baseUrl, 'POST', rebookPath, adminToken, replacementInput)));
    const replacement = { id: replacements[0]?.json.replacementServiceId as string | undefined };
    if (!replacement.id) throw new Error('No replacement service: ' + JSON.stringify(replacements));
    const replacementService = { id: replacement.id };
    const different = await httpJson(baseUrl, 'POST', rebookPath, adminToken, { ...replacementInput, reservationReference: 'ANOTHER-REF' });
    const afterRebook = await httpJson(baseUrl, 'GET', bookingPath, customerToken);
    const views = afterRebook.json.services as Array<{
      id: string; status: string; details: Record<string, unknown>; document: { available: boolean };
    }>;
    const current = views.find(({ id }) => id === replacementService.id);
    const oldAtStaff = await httpJson(baseUrl, 'GET', '/v1/admin/trips/demo-bookings?id=' + bookingId, staffToken);
    const staffHistory = (oldAtStaff.json.items as Array<{ services: Array<{ id: string; cancelled: boolean }> }>)[0]?.services;
    checks.push({
      name: 'concurrent rebooking requests create one confirmed replacement with the original dates and keep the cancelled stay in staff history',
      ok: replacements.every(({ status, json }) => status === 200 && json.replacementServiceId === replacementService.id) &&
        replacements.filter(({ json }) => json.reused === false).length === 1 && different.status === 409 &&
        replacementService.id !== cancelledStay.id && current?.status === 'confirmed' &&
        current.details.reservationReference === replacementInput.reservationReference &&
        current.details.checkInAt === '2027-03-16T15:00:00+07:00' && current.details.checkOutAt === '2027-03-19T11:00:00+07:00' &&
        current.details.property === 'Mock Bangkok hotel' && !views.some(({ id }) => id === cancelledStay.id) &&
        staffHistory?.some(({ id, cancelled }) => id === cancelledStay.id && cancelled) === true,
      detail: 'requests=' + replacements.map(({ status }) => status).join(',') + ', conflicting reference=' + different.status,
    });

    const replacementBefore = await document(replacementService);
    const oldStayUpload = await upload(cancelledStay, 'forbidden.pdf');
    const replacementUpload = await upload(replacementService, 'replacement-voucher.pdf');
    const replacementAfter = await document(replacementService);
    const oldAfter = await document(cancelledStay);
    const documentAsOther = await httpJson(baseUrl, 'GET', bookingPath + stayPath(replacementService) + '/document', staffToken);
    const url = typeof replacementAfter.json.url === 'string' ? replacementAfter.json.url : '';
    const signedStoragePath = url ? new URL(url).searchParams.get('path') : null;
    const mockStorage = nestApp.get(MockStorageAdapter);
    const replacementPdf = [...mockStorage.objects.entries()].find(([key]) => key.endsWith(':' + signedStoragePath));
    checks.push({
      name: 'only the owner can access the new replacement PDF and the old voucher remains locked',
      ok: replacementBefore.status === 404 && replacementUpload.status === 201 && replacementAfter.status === 200 &&
        oldAfter.status === 404 && oldStayUpload.status === 409 && documentAsOther.status === 404 &&
        replacementAfter.json.fileName === 'replacement-voucher.pdf' && signedStoragePath?.includes(replacementService.id) === true &&
        replacementPdf?.[1].contentType === 'application/pdf' &&
        Buffer.from(replacementPdf[1].body).toString().includes('% replacement-voucher.pdf'),
      detail: 'before=' + replacementBefore.status + ', upload=' + replacementUpload.status + ', download=' + replacementAfter.status +
        ', old=' + oldAfter.status + ', other traveler=' + documentAsOther.status + ', stored PDF=' + Boolean(replacementPdf),
    });

    for (const service of remaining) {
      const restored = await httpJson(baseUrl, 'PATCH', adminBookingPath + '/services/' + service.id, staffToken, { status: 'confirmed' });
      if (restored.status !== 200) throw new Error('Could not restore the confirmed service: ' + JSON.stringify(restored));
    }
    const afterReplacement = await httpJson(baseUrl, 'GET', bookingPath, customerToken);
    const paymentAfterReplacement = await httpJson(baseUrl, 'GET', '/v1/planner/checkout/bookings/' + bookingId, customerToken);
    const chatAfterReplacement = await tripModeChat(customerToken, moveDate);
    const [ledgerFacts] = await drizzleClient.$client!.unsafe!(`
      select (select count(*)::int from bookings.payment_intents where booking_id = $1::uuid) as charges,
        (select count(*)::int from bookings.payment_refunds where booking_id = $1::uuid) as refunds,
        (select count(*)::int from ops.audit_events where action = 'bookings.thailand_stay.rebooked' and entity_id = $2::uuid) as audits
    `, [bookingId, replacementService.id]) as Array<{ charges: number; refunds: number; audits: number }>;
    const edited = await httpJson(baseUrl, 'PATCH', adminBookingPath + stayPath(replacementService), staffToken, { status: 'pending' });
    checks.push({
      name: 'replacement restores confirmed fulfillment without changing the accepted total or the existing refund hold',
      ok: afterReplacement.json.status === 'confirmed' && paymentAfterReplacement.json.fulfillmentStatus === 'confirmed' &&
        afterReplacement.json.totalMinor === bookingView.json.totalMinor && afterReplacement.json.canPayBalance === false &&
        paymentAfterReplacement.json.canPayBalance === false && afterReplacement.json.amountRefundedMinor === 100_000 &&
        ledgerFacts?.charges === 1 && ledgerFacts.refunds === 1 && ledgerFacts.audits === 1 &&
        chatAfterReplacement.status === 201 && edited.status === 409,
      detail: 'fulfillment=' + paymentAfterReplacement.json.fulfillmentStatus + ', ledger=' + JSON.stringify(ledgerFacts) +
        ', Trip Mode=' + chatAfterReplacement.status + ', generic edit=' + edited.status,
    });

    const cancelReplacement = await httpJson(baseUrl, 'POST', adminBookingPath + stayPath(replacementService) + '/cancel',
      adminToken, { reason: 'Mock hotel cancelled the replacement offline' });
    const replayOriginal = await httpJson(baseUrl, 'POST', rebookPath, adminToken, replacementInput);
    const second = await httpJson(baseUrl, 'POST', adminBookingPath + stayPath(replacementService) + '/rebook',
      adminToken, { ...replacementInput, reservationReference: 'MOCK-STAY-BKK-REPLACEMENT-2' });
    const newest = { id: second.json.replacementServiceId as string };
    const afterSecond = await httpJson(baseUrl, 'GET', bookingPath, customerToken);
    const activeServices = afterSecond.json.services as Array<{ id: string; details: Record<string, unknown> }>;
    checks.push({
      name: 'cancelling a replacement retires its voucher and preserves earlier retry results',
      ok: cancelReplacement.status === 200 && replayOriginal.status === 200 && replayOriginal.json.reused === true &&
        replayOriginal.json.replacementServiceId === replacementService.id && second.status === 200 &&
        newest.id !== replacementService.id && activeServices.some(({ id }) => id === newest.id) &&
        !activeServices.some(({ id }) => id === cancelledStay.id || id === replacementService.id) &&
        (await document(cancelledStay)).status === 404 && (await document(replacementService)).status === 404 &&
        (await document(newest)).status === 404,
      detail: 'cancel=' + cancelReplacement.status + ', replay=' + replayOriginal.status + ', next replacement=' + second.status,
    });

    console.log(JSON.stringify({ baseUrl, checks }, null, 2));
    const failed = checks.filter(({ ok }) => !ok).length;
    console.log('Cairo–Bangkok–Phuket journey: ' + (checks.length - failed) + '/' + checks.length +
      ' passed, ' + failed + ' failed, 0 skipped');
    if (failed) process.exitCode = 1;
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
