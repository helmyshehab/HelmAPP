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
const useLocalAi = process.argv.includes('--local-ai');
const testChatAi = useLocalAi || process.argv.includes('--breathtaking-ai');

async function main() {
  if (testChatAi) {
    const model = process.env.PLANNER_THAILAND_LOCAL_AI_MODEL;
    assert.ok(model, 'Set PLANNER_THAILAND_LOCAL_AI_MODEL to an installed Ollama model');
    const modelInfo = await fetch('http://127.0.0.1:11434/api/show', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }),
    }).catch(() => null);
    assert.ok(modelInfo?.ok, 'The selected Ollama model must be available locally');
  }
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
      itinerary: { interests: ['culture', 'food'], pace: 'balanced' },
      mockPricing: { upgrade: false, includeActivity: true,
        activitySelections: { bangkok: 'bangkok-museum' }, phuketHotel: 'marina-phuket', budgetEgp: 120000 } };
    const preview = (input: object) => request('/planner/thailand/route-preview', input);
    const ranked = { ...body, mockPricing: {
      ...body.mockPricing, rankedActivities: true, phuketHotel: 'peranakan-boutique', budgetEgp: 125000,
      selectedActivityIds: ['phuket-james-bond', 'phuket-phi-phi'],
    } };
    const rankedQuote = await preview(ranked);
    assert.equal(rankedQuote.status, 200, JSON.stringify(rankedQuote.data));
    assert.equal(rankedQuote.data.hasTopTierActivity, true);
    assert.equal(rankedQuote.data.activities.length, 2);
    assert.deepEqual(rankedQuote.data.activities.map((activity: { priceMinor: number }) => activity.priceMinor),
      [2150 * 160 * 2, 2800 * 160 * 2]);
    assert.notEqual(rankedQuote.data.activities[0].date, rankedQuote.data.activities[1].date);
    const gate = rankedQuote.data.itinerary.gateAttractions.find((visit: { selected: boolean }) => visit.selected);
    assert.ok(gate, 'The Bangkok itinerary must have a dated pay-at-the-gate attraction');
    assert.equal(gate.id, 'golden-mount-wat-saket');
    assert.equal(gate.groupMinor, 20000);
    const estimate = rankedQuote.data.itinerary.estimatedSpendingAbroad;
    assert.equal(estimate.currency, 'THB');
    assert.equal(estimate.lines.find((line: { key: string }) => line.key === 'gate-admissions').lowMinor, 20000);
    const gateRemoved = await preview({ ...ranked, itinerary: { ...ranked.itinerary, gateAttractionIds: [] } });
    assert.equal(gateRemoved.status, 200);
    assert.equal(gateRemoved.data.packageTotal.totalMinor, rankedQuote.data.packageTotal.totalMinor);
    assert.equal(estimate.totalLowMinor - gateRemoved.data.itinerary.estimatedSpendingAbroad.totalLowMinor, 20000);
    assert.equal(estimate.totalHighMinor - gateRemoved.data.itinerary.estimatedSpendingAbroad.totalHighMinor, 20000);
    const withGate = { ...ranked, itinerary: { ...ranked.itinerary, gateAttractionIds: [gate.id] } };
    const reduced = await preview({ ...withGate, mockPricing: { ...ranked.mockPricing, selectedActivityIds: ['phuket-phi-phi'] } });
    assert.equal(reduced.status, 200);
    assert.equal(rankedQuote.data.packageTotal.totalMinor - reduced.data.packageTotal.totalMinor, 2150 * 160 * 2);
    assert.deepEqual(reduced.data.itinerary.estimatedSpendingAbroad, estimate);
    assert.equal(reduced.data.hasTopTierActivity, true);
    const noTours = await preview({ ...withGate, mockPricing: { ...ranked.mockPricing, selectedActivityIds: [] } });
    assert.equal(noTours.data.packageTotal.checkoutAllowed, false);
    assert.deepEqual(noTours.data.itinerary.estimatedSpendingAbroad, estimate);
    const base = await preview(body);
    assert.equal(base.status, 200, JSON.stringify(base.data));
    assert.equal(base.data.stays.at(-1).checkOut, '2027-03-25');
    assert.equal(base.data.syntheticPricing, true);
    assert.equal(base.data.bookable, false);
    assert.equal(base.data.airportTransfers[0].road, undefined);
    assert.equal(base.data.itinerary.days.length, 10);
    assert.equal(base.data.activities.length, 3);
    if (useLocalAi) assert.equal(base.data.itinerary.source, 'ollama', 'Ollama must return an accepted schedule');
    assert.deepEqual([...new Set(base.data.itinerary.days.map((day: { city: string }) => day.city))],
      ['bangkok', 'krabi', 'phuket']);
    assert.ok(base.data.itinerary.days.every((day: { stops: unknown[] }) => day.stops.length > 0));
    const swapped = { ...body, mockPricing: { ...body.mockPricing, phuketHotel: 'peranakan-boutique' } };
    const swappedQuote = await preview(swapped);
    assert.equal(swappedQuote.status, 200, JSON.stringify(swappedQuote.data));
    assert.equal(swappedQuote.data.stays[2].hotelName, 'Peranakan Boutique Hotel');
    assert.equal(swappedQuote.data.airportTransfers.at(-1).zone, 'phuket-town');
    const hotelOption = base.data.phuketHotelOptions.find(({ id }: { id: string }) => id === 'peranakan-boutique');
    assert.equal(swappedQuote.data.packageTotal.totalMinor - base.data.packageTotal.totalMinor, hotelOption.differenceMinor);
    assert.ok(hotelOption.differenceMinor < 0);
    assert.ok(swappedQuote.data.itinerary.days.filter((day: { city: string }) => day.city === 'phuket')
      .every((day: { zone: string }) => day.zone === 'phuket-town'));
    assert.equal(swappedQuote.data.activities.length, 3);
    const tightQuote = await preview({ ...swapped, itinerary: undefined,
      mockPricing: { ...swapped.mockPricing, activitySelections: {}, budgetEgp: 108000 } });
    assert.equal(tightQuote.status, 200, JSON.stringify(tightQuote.data));
    assert.equal(tightQuote.data.packageTotal.withinBudget, true);
    assert.ok(tightQuote.data.activities.length > 0 && tightQuote.data.activities.length < 3);
    assert.ok(tightQuote.data.activityOptions.some((option: { extraBudgetMinor: number }) => option.extraBudgetMinor > 0));
    const removed = await preview({ ...swapped,
      mockPricing: { ...swapped.mockPricing, activitySelections: { bangkok: null } } });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.activities.length, 2);
    assert.equal(swappedQuote.data.packageTotal.totalMinor - removed.data.packageTotal.totalMinor,
      swappedQuote.data.activities.find((item: { city: string }) => item.city === 'bangkok').priceMinor);
    const changed = { ...swapped, mockPricing: { ...swapped.mockPricing, activitySelections: { bangkok: 'museum-siam' } } };
    const alternative = await preview(changed);
    assert.equal(alternative.status, 200, JSON.stringify(alternative.data));
    if (useLocalAi) {
      for (const state of [swappedQuote, removed, alternative]) {
        assert.equal(state.data.itinerary.source, 'ollama', 'Ollama must accept the edited schedule');
      }
    }
    assert.equal(alternative.data.activities.length, 3);
    const museum = alternative.data.activities.find((item: { city: string }) => item.city === 'bangkok');
    assert.equal(museum.date, '2027-03-17');
    assert.equal(alternative.data.packageTotal.totalMinor - removed.data.packageTotal.totalMinor,
      museum.priceMinor);
    assert.ok(alternative.data.itinerary.days.find((day: { date: string }) => day.date === '2027-03-17')
      .stops.some((stop: { label: string }) => stop.label === 'Museum Siam'));
    const priorTotal = alternative.data.packageTotal.totalMinor - 50_000;
    const savedRequest = { ...changed, reviewedTotalMinor: priorTotal,
      itinerary: { ...changed.itinerary, selection: alternative.data.itinerary.selection } };
    for (const pair of [[segments[0]!, segments[1]!], [segments[1]!, segments[2]!]]) {
      for (const nights of [6, 7]) {
        const result = await preview({ ...body, itinerary: undefined,
          mockPricing: { ...body.mockPricing, activitySelections: {} },
          segments: [{ ...pair[0], nights: nights - 3 }, pair[1]] });
        assert.equal(result.status, 200);
        assert.equal(result.data.stays.reduce((sum: number, row: { nights: number }) => sum + row.nights, 0), nights);
      }
    }
    const saved = await request('/trips/drafts', {
      title: 'Thailand sample walkthrough',
      constraints: { kind: 'thailand_expansion_demo_v1', request: savedRequest },
    });
    assert.equal(saved.status, 201, JSON.stringify(saved.data));
    const reopened = await request('/trips/drafts/' + saved.data.id);
    assert.equal(reopened.status, 200);
    assert.deepEqual(reopened.data.constraints.request, savedRequest);
    const reopenedPreview = await preview(reopened.data.constraints.request);
    assert.deepEqual(reopenedPreview.data.itinerary.days, alternative.data.itinerary.days);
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
    const rankedDraft = await request('/trips/drafts', {
      title: 'Ranked sample with personal spending',
      constraints: { kind: 'thailand_expansion_demo_v1', request: {
        ...withGate, mockPricing: { ...ranked.mockPricing, selectedActivityIds: ['phuket-phi-phi'] },
        itinerary: { ...withGate.itinerary, selection: reduced.data.itinerary.selection },
      } },
    });
    assert.equal(rankedDraft.status, 201);
    const rankedOffer = await request('/planner/checkout/prepare', {
      draftId: rankedDraft.data.id, clientRequestKey: 'ranked-personal-spending-test',
    });
    assert.equal(rankedOffer.status, 200, JSON.stringify(rankedOffer.data));
    assert.equal(rankedOffer.data.payment.totalMinor, reduced.data.packageTotal.totalMinor);
    assert.deepEqual(rankedOffer.data.itinerary.estimatedSpendingAbroad, estimate);
    assert.ok(rankedOffer.data.itinerary.schedule.some(({ label }: { label: string }) =>
      label === gate.name + ' (pay at the gate)'));
    const offer = await prepare();
    assert.equal(offer.status, 200, JSON.stringify(offer.data));
    assert.equal(offer.data.payment.mode, 'deposit');
    assert.equal(offer.data.payment.mockPayment, true);
    assert.equal(offer.data.payment.syntheticPricing, true);
    assert.equal(offer.data.payment.totalMinor, alternative.data.packageTotal.totalMinor);
    assert.equal(offer.data.requiresAcceptance, true);
    assert.equal(offer.data.previousTotalMinor, priorTotal);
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
    const tripModePath = '/trips/demo-bookings/' + bookingId + '/breathtaking';
    const lockedTripMode = await request(tripModePath + '/chat', { date: body.checkIn, question: 'Coffee nearby' });
    assert.equal(lockedTripMode.status, 409);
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
    assert.equal(services.filter(({ kind }) => kind === 'activity').length, 3);
    assert.ok(services.some(({ details }) => details.label?.includes('ferry_or_speedboat'.replace(/_/g, ' '))));
    const firstService = services[0]!;
    const forbidden = await request('/admin/trips/demo-bookings/' + bookingId + '/services/' + firstService.id,
      { status: 'confirmed' }, token, 'PATCH');
    assert.equal(forbidden.status, 403);
    const firstDriver = { driverName: 'Mock Driver A', driverPhone: '+1 202-555-0101',
      vehicleDetails: 'White Toyota van', licensePlate: 'TEST-A' };
    for (const [i, service] of services.entries()) {
      const label = service.details.label;
      const stay = base.data.stays.find((item: { city: string }) => label.endsWith(item.city));
      const airportRide = base.data.airportTransfers.find((item: { city: string; direction: string }) =>
        label === 'Airport transfer · ' + item.city + ' · ' + item.direction);
      const waterLeg = base.data.legs.find((item: { mode: string }) =>
        label.startsWith(item.mode.replace(/_/g, ' ') + ' · '));
      const details = service.kind === 'stay' ? {
        property: label, address: 'Mock hotel address · ' + stay.city,
        localAddress: 'ที่พักตัวอย่าง', room: 'Mock room', checkInAt: stay.checkIn + 'T15:00:00+07:00',
        checkOutAt: stay.checkOut + 'T11:00:00+07:00', reservationReference: 'TEST-STAY-' + i,
      } : service.kind === 'activity' ? {
        activityName: label,
        time: alternative.data.activities.find(({ name }: { name: string }) => name === label).date + 'T10:00:00+07:00',
        meetingPoint: 'Sample hotel lobby', meetingAddress: 'Mock tour meeting address', provider: 'Mock tour operator',
      } : service.kind === 'transfers' ? {
        pickup: waterLeg ? 'Krabi Seabass Hotel lobby' : label,
        pickupAddress: waterLeg ? 'Mock Krabi Town pickup address' : 'Mock airport ride pickup address',
        ...(waterLeg ? { pickupLocalAddress: 'จุดรับรถตัวอย่าง กระบี่', ...firstDriver } : {}),
        dropoff: waterLeg ? 'Peranakan Boutique Hotel' : 'Sample drop-off',
        pickupAt: (airportRide?.day ?? waterLeg?.date ?? body.checkIn) + 'T10:00:00+07:00',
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
        assert.equal(itinerary.schedule.at(-1).dayNumber, 10);
        assert.ok(itinerary.schedule.some((stop: { areaSlug: string }) => stop.areaSlug === 'krabi'));
        assert.ok(itinerary.schedule.some((stop: { label: string }) => stop.label === 'Museum Siam'));
        assert.equal(itinerary.tripMode.days.length, 10);
        assert.equal(itinerary.tripMode.days.flatMap((day: { stops: unknown[] }) => day.stops)
          .filter((stop: { prepaid?: boolean }) => stop.prepaid).length, 3);
        assert.ok(owner.data.booking.services.some((item: { details: Record<string, unknown> }) =>
          item.details.pickup === 'Krabi Seabass Hotel lobby' &&
          item.details.pickupAt === '2027-03-22T10:00:00+07:00' &&
          item.details.pickupLocalAddress === 'จุดรับรถตัวอย่าง กระบี่'));
        assert.ok(owner.data.booking.services.some((item: { details: Record<string, unknown> }) =>
          item.details.localAddress === 'ที่พักตัวอย่าง'));
      }
    }
    const ferry = services.find(({ kind, details }) => kind === 'transfers' &&
      details.label?.startsWith('ferry or speedboat'));
    assert.ok(ferry);
    const amended = await request('/admin/trips/demo-bookings/' + bookingId + '/services/' + ferry.id, {
      status: 'confirmed',
      details: { pickup: 'Krabi Seabass side entrance', pickupAddress: 'Mock Krabi Town pickup address',
        pickupLocalAddress: 'จุดรับรถตัวอย่าง กระบี่',
        dropoff: 'Peranakan Boutique Hotel', pickupAt: '2027-03-22T10:15:00+07:00',
        providerContact: 'Test operations', confirmationReference: 'TEST-FERRY-AMENDED', ...firstDriver },
    }, staffToken, 'PATCH');
    assert.equal(amended.status, 200, JSON.stringify(amended.data));
    const refreshed = await request('/trips/demo-bookings/' + bookingId);
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.data.status, 'confirmed');
    const ferryDetails = (response: typeof refreshed) =>
      response.data.services.find((service: {id: string}) => service.id === ferry.id)?.details;
    const beforeDriverChange = ferryDetails(refreshed);
    assert.equal(beforeDriverChange.pickup, 'Krabi Seabass side entrance');
    assert.equal(beforeDriverChange.pickupAt, '2027-03-22T10:15:00+07:00');
    assert.equal(beforeDriverChange.driverName, firstDriver.driverName);
    const newDriver = { driverName: 'Mock Driver B', driverPhone: '+1 202-555-0102',
      vehicleDetails: 'Silver Toyota van', licensePlate: 'TEST-B' };
    const reassigned = await request('/admin/trips/demo-bookings/' + bookingId + '/services/' + ferry.id, {
      status: 'confirmed', details: { ...beforeDriverChange, ...newDriver },
    }, staffToken, 'PATCH');
    assert.equal(reassigned.status, 200, JSON.stringify(reassigned.data));
    const tripWithDriverChange = await request('/trips/demo-bookings/' + bookingId);
    assert.equal(tripWithDriverChange.status, 200);
    assert.equal(tripWithDriverChange.data.status, 'confirmed');
    assert.deepEqual(ferryDetails(tripWithDriverChange), { ...beforeDriverChange, ...newDriver });
    const weather = await request(tripModePath + '/weather/' + body.checkIn);
    assert.equal(weather.status, 200);
    assert.equal(weather.data.status, 'outside_forecast_window');
    const chat = await request(tripModePath + '/chat', { date: body.checkIn, question: 'Coffee nearby' });
    assert.equal(chat.status, 201, JSON.stringify(chat.data));
    assert.ok(chat.data.choices.length > 0);
    if (testChatAi) assert.equal(chat.data.source, 'ollama');
    const wrongTraveler = await request(tripModePath + '/chat', { date: body.checkIn, question: 'Coffee nearby' }, staffToken);
    assert.equal(wrongTraveler.status, 404);
    const rescue = { date: '2027-03-20', mode: 'rescue', mockNow: '2027-03-20T08:50:00+07:00' };
    const noMappedPickup = await request(tripModePath + '/day-detour', rescue);
    assert.equal(noMappedPickup.status, 201, JSON.stringify(noMappedPickup.data));
    assert.equal(noMappedPickup.data.status, 'no_fit');
    assert.equal((await request(tripModePath + '/day-detour', rescue, staffToken)).status, 404);
    const night = await request(tripModePath + '/night-edit/2027-03-22');
    assert.equal(night.status, 200);
    assert.deepEqual(night.data.choices, []);
    assert.equal((await request(tripModePath + '/night-edit/2027-03-22', undefined, staffToken)).status, 404);
    console.log(JSON.stringify({ mockPreview: 'passed', twoCitySplits: 4,
      hotelSwap: 'passed', activityRemoveAndReplace: 'passed', itinerarySource: base.data.itinerary.source,
      paidActivityCities: alternative.data.activities.map(({ city }: { city: string }) => city),
      catalogRankedTours: rankedQuote.data.activities.length,
      gateAttraction: gate.name, gateAdmissionGroupThb: gate.groupMinor / 100,
      spendingAbroadThb: [estimate.totalLowMinor / 100, estimate.totalHighMinor / 100],
      rankedPackageEgp: [rankedQuote.data.packageTotal.totalMinor / 100, reduced.data.packageTotal.totalMinor / 100],
      tightBudgetActivities: tightQuote.data.activities.length, priceChangeReview: 'passed',
      catalogStopsByCity: Object.fromEntries(['bangkok', 'krabi', 'phuket'].map((city) => [city,
        alternative.data.itinerary.days.filter((day: { city: string }) => day.city === city)
          .flatMap((day: { stops: Array<{ placeId?: string }> }) => day.stops.filter(({ placeId }) => placeId)).length])),
      saveAndReopen: 'passed', legacyQuoteBlocked: true,
      mockTotalMinor: offer.data.payment.totalMinor, mockDepositMinor: paid.data.amountPaidMinor,
      depositReplay: 'passed', environmentGate: 'passed', confirmedServices: services.length, tripReady: true,
      breathtaking: { paymentGate: 'passed', ownerScope: 'passed', days: 10, prepaidActivities: 3,
        weather: weather.data.status, chat: chat.data.source, ferryPickupUpdate: 'passed', ferryDriverUpdate: 'passed',
        detourWithoutMappedPickup: 'blocked', nightEditWithoutMappedHotel: 'blocked' }, externalCalls: 0 }));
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
