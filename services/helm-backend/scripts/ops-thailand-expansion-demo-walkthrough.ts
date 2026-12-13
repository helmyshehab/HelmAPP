import 'reflect-metadata';
import assert from 'node:assert/strict';
import postgres from 'postgres';

const database = new URL(process.env.DATABASE_URL ?? '');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname), 'Local pilot database required');
Object.assign(process.env, {
  NODE_ENV: 'test', AUTH_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', LOG_LEVEL: 'error',
  PLANNER_THAILAND_EXPANSION_PREVIEW_ENABLED: 'true',
  PLANNER_THAILAND_LIVE_COMBO_ENABLED: 'false', PLANNER_LIVE_ITINERARY_ENABLED: 'false',
  HOTEL_LIVE_QUOTES_ENABLED: 'false',
  PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED: 'true',
  PLANNER_DETERMINISTIC_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
});
delete process.env.SERPAPI_KEY;
delete process.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;

const sampleOperator = 'ecbc86a7-e9eb-4925-9a83-b796c3b03ced';

async function main() {
  const db = postgres(database.toString(), { onnotice() {} });
  try {
    await db.begin(async (tx) => {
      await tx`insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
        values (${sampleOperator}::uuid, ${sampleOperator}, 'thailand-expansion-operator@example.test', 'active')
        on conflict (id) do nothing`;
      await tx`insert into identity.user_roles (user_id, role)
        values (${sampleOperator}::uuid, 'operator'::identity.app_role) on conflict do nothing`;
    });
  } finally {
    await db.end();
  }
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module');
  const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter');
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client');
  const app = await NestFactory.create(AppModule, { logger: false });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    const target = new URL(url instanceof Request ? url.url : url);
    assert.equal(target.hostname, '127.0.0.1', 'Mock walkthrough uses local HTTP only');
    return originalFetch(url, options);
  };
  try {
    app.setGlobalPrefix('v1');
    await app.listen(0, '127.0.0.1');
    const token = await app.get(MockAuthAdapter).issueAccessToken({
      userId: '55555555-5555-5555-5555-555555555555', roles: ['customer'],
    });
    const staffToken = await app.get(MockAuthAdapter).issueAccessToken({
      userId: sampleOperator, roles: ['operator'],
    });
    const server = await app.getUrl();
    async function request(path: string, body?: object, auth = token, method = body ? 'POST' : 'GET') {
      const response = await fetch(server + '/v1' + path, {
        method,
        headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, data: await response.json() };
    }
    const segments = [
      { city: 'bangkok', nights: 3, zone: 'Nana', arrivalAirport: 'BKK', departureAirport: 'DMK' },
      { city: 'krabi', nights: 3, zone: 'Ao Nang', arrivalAirport: 'KBV', departureAirport: 'KBV' },
      { city: 'phuket', nights: 3, zone: 'Patong', arrivalAirport: 'HKT', departureAirport: 'HKT' },
    ];
    const body = { checkIn: '2027-03-16', adults: 2, segments,
      mockPricing: { upgrade: false, includeActivity: true, budgetEgp: 120000 } };
    const preview = (input: object) => request('/planner/thailand/route-preview', input);
    const base = await preview(body);
    assert.equal(base.status, 200, JSON.stringify(base.data));
    assert.equal(base.data.stays.at(-1).checkOut, '2027-03-25');
    assert.equal(base.data.syntheticPricing, true);
    assert.equal(base.data.bookable, false);
    assert.equal(base.data.airportTransfers[0].road, undefined);
    const upgraded = { ...body, mockPricing: { ...body.mockPricing, upgrade: true } };
    const alternative = await preview(upgraded);
    assert.equal(alternative.status, 200);
    assert.equal(alternative.data.packageTotal.totalMinor - base.data.packageTotal.totalMinor,
      base.data.packageTotal.upgradeDifferenceMinor);
    for (const pair of [[segments[0]!, segments[1]!], [segments[1]!, segments[2]!]]) {
      for (const nights of [6, 7]) {
        const result = await preview({ ...body, segments: [{ ...pair[0], nights: nights - 3 }, pair[1]] });
        assert.equal(result.status, 200);
        assert.equal(result.data.stays.reduce((sum: number, row: { nights: number }) => sum + row.nights, 0), nights);
      }
    }
    const saved = await request('/trips/drafts', {
      title: 'Thailand sample walkthrough',
      constraints: { kind: 'thailand_expansion_demo_v1', request: upgraded },
    });
    assert.equal(saved.status, 201, JSON.stringify(saved.data));
    const reopened = await request('/trips/drafts/' + saved.data.id);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.data.constraints.request.mockPricing.upgrade, true);
    const quote = await request('/trips/drafts/' + saved.data.id + '/quote', {});
    assert.equal(quote.status, 409, JSON.stringify(quote.data));
    const prepare = () => request('/planner/checkout/prepare', {
      draftId: saved.data.id, clientRequestKey: 'expansion-demo-prepare',
    });
    const { APP_ENV } = await import('../src/infrastructure/config/env');
    const env = app.get(APP_ENV);
    env.PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED = 'false';
    const disabled = await prepare();
    assert.equal(disabled.status, 404);
    env.PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED = 'true';
    const offer = await prepare();
    assert.equal(offer.status, 200, JSON.stringify(offer.data));
    assert.equal(offer.data.payment.mode, 'deposit');
    assert.equal(offer.data.payment.mockPayment, true);
    assert.equal(offer.data.payment.syntheticPricing, true);
    assert.equal(offer.data.payment.totalMinor, alternative.data.packageTotal.totalMinor);
    assert.equal(offer.data.payment.dueNowMinor * 2, offer.data.payment.totalMinor);
    const paymentBody = {
      offerToken: offer.data.offerToken, offerFingerprint: offer.data.offerFingerprint,
      clientRequestKey: 'expansion-demo-deposit',
    };
    const rejected = await request('/planner/checkout/pay', {
      ...paymentBody, offerFingerprint: 'invalid-but-long-enough-fingerprint',
    });
    assert.equal(rejected.status, 409);
    const firstAttempt = await request('/planner/checkout/pay', {
      ...paymentBody, simulateFailure: true, clientRequestKey: 'expansion-demo-failed-deposit',
    });
    assert.equal(firstAttempt.status, 200, JSON.stringify(firstAttempt.data));
    assert.equal(firstAttempt.data.paymentAttempt.status, 'failed');
    assert.equal(firstAttempt.data.amountPaidMinor, 0);
    const paid = await request('/planner/checkout/pay', paymentBody);
    assert.equal(paid.status, 200, JSON.stringify(paid.data));
    assert.equal(paid.data.paymentStatus, 'deposit_paid');
    assert.equal(paid.data.amountPaidMinor, offer.data.payment.dueNowMinor);
    assert.equal(paid.data.fulfillmentStatus, 'awaiting_operations');
    assert.equal(paid.data.canPayBalance, false);
    const bookingId = paid.data.bookingId as string;
    const replay = await request('/planner/checkout/pay', paymentBody);
    assert.equal(replay.data.bookingId, bookingId);
    assert.equal(replay.data.paymentAttempt.reused, true);
    const staff = await request('/admin/trips/demo-bookings?id=' + bookingId, undefined, staffToken);
    assert.equal(staff.status, 200, JSON.stringify(staff.data));
    const booking = staff.data.items[0];
    assert.equal(booking.bookingKind, 'thailand_combo');
    assert.equal(booking.mockPayment, true);
    const services = booking.services as Array<{id: string; kind: string; details: { label: string }}>;
    assert.equal(services.filter(({ kind }) => kind === 'stay').length, 3);
    assert.equal(services.filter(({ kind }) => kind === 'flights').length, 2);
    assert.equal(services.filter(({ kind }) => kind === 'domestic_flights').length, 1);
    assert.equal(services.filter(({ kind }) => kind === 'transfers').length, 5);
    assert.equal(services.filter(({ kind }) => kind === 'activity').length, 1);
    assert.ok(services.some(({ details }) => details.label?.includes('ferry_or_speedboat'.replace(/_/g, ' '))));
    const firstService = services[0]!;
    const forbidden = await request('/admin/trips/demo-bookings/' + bookingId + '/services/' + firstService.id,
      { status: 'confirmed' }, token, 'PATCH');
    assert.equal(forbidden.status, 403);
    for (const [i, service] of services.entries()) {
      const label = service.details.label;
      const stay = base.data.stays.find((item: { city: string }) => label.endsWith(item.city));
      const details = service.kind === 'stay' ? {
        property: label, room: 'Mock room', checkInAt: stay.checkIn + 'T15:00:00+07:00',
        checkOutAt: stay.checkOut + 'T11:00:00+07:00', reservationReference: 'TEST-STAY-' + i,
      } : service.kind === 'activity' ? {
        activityName: label, time: '2027-03-20T10:00:00+07:00',
        meetingPoint: 'Sample hotel lobby', provider: 'Mock tour operator',
      } : service.kind === 'transfers' ? {
        pickup: label, dropoff: 'Sample drop-off', pickupAt: '2027-03-22T10:00:00+07:00',
        providerContact: 'Test operations', confirmationReference: 'TEST-TRANSFER-' + i,
      } : {
        airline: 'Mock Air', flightNumber: 'TEST' + i, departureAt: '2027-03-16T07:00:00+07:00',
        arrivalAt: '2027-03-16T12:00:00+07:00', bookingReference: 'TEST-FLIGHT-' + i,
      };
      const confirmed = await request('/admin/trips/demo-bookings/' + bookingId + '/services/' + service.id,
        { status: 'confirmed', details }, staffToken, 'PATCH');
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      const owner = await request('/planner/checkout/bookings/' + bookingId);
      assert.equal(owner.status, 200);
      const allConfirmed = i === services.length - 1;
      assert.equal(owner.data.fulfillmentStatus, allConfirmed ? 'confirmed' : 'awaiting_operations');
      assert.equal(owner.data.canPayBalance, allConfirmed);
      if (allConfirmed) {
        const itinerary = owner.data.booking.constraints.itinerary;
        assert.equal(itinerary.nights, 9);
        assert.equal(itinerary.schedule.filter((stop: { areaSlug: string }) => stop.areaSlug === 'krabi').length, 3);
      }
    }
    console.log(JSON.stringify({ mockPreview: 'passed', twoCitySplits: 4,
      customization: 'passed', saveAndReopen: 'passed', legacyQuoteBlocked: true,
      mockTotalMinor: offer.data.payment.totalMinor, mockDepositMinor: paid.data.amountPaidMinor,
      depositReplay: 'passed', environmentGate: 'passed', confirmedServices: services.length, tripReady: true, externalCalls: 0 }));
  } finally {
    globalThis.fetch = originalFetch;
    const client = app.get(DRIZZLE);
    await app.close();
    await client.$client?.end?.({ timeout: 1 });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
