import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import postgres from 'postgres';

const database = new URL(process.env.DATABASE_URL ?? '');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname), 'Local test database required');
const real = process.argv.includes('--live-providers');
Object.assign(process.env, {
  NODE_ENV: 'test', AUTH_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', LOG_LEVEL: 'error',
  SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET ?? randomUUID() + randomUUID(),
  PLANNER_THAILAND_EXPANSION_PREVIEW_ENABLED: 'true', PLANNER_THAILAND_EXPANSION_LIVE_QUOTES_ENABLED: 'true',
  PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED: 'true', PLANNER_DETERMINISTIC_ENABLED: 'true',
  PHUKET_BOOKING_CHECKOUT_ENABLED: 'true', HOTEL_LIVE_QUOTES_ENABLED: 'true',
  PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: real ? '4' : '6',
});

async function main() {
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module');
  const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter');
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client');
  const { SerpApiThailandFlightsService } = await import('../src/modules/planner/application/serpapi-thailand-flights.service');
  const { HotelLiveQuotesService } = await import('../src/modules/planner/application/hotel-live-quotes.service');
  const { PricingRepository } = await import('../src/modules/pricing/infrastructure/pricing.repository');
  const app = await NestFactory.create(AppModule, { logger: false });
  const db = postgres(database.toString());
  const fixture = 'test-supplier-' + randomUUID();
  try {
    app.setGlobalPrefix('v1');
    await app.listen(0, '127.0.0.1');
    const access = await app.get(MockAuthAdapter).issueAccessToken({
      userId: '55555555-5555-5555-5555-555555555555', roles: ['customer'],
    });
    const operatorId = '66666666-6666-6666-6666-666666666666';
    const staffAccess = await app.get(MockAuthAdapter).issueAccessToken({ userId: operatorId, roles: ['operator'] });
    const prefix = (await app.getUrl()) + '/v1';
    async function post(path: string, body: object, token = access) {
      const response = await fetch(prefix + path, { method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: response.status, data: await response.json() };
    }
    const preview = (body: object) => post('/planner/thailand/route-preview', body);
    const request = {
      checkIn: real ? '2027-03-16' : '2027-04-06', adults: 2,
      segments: [{ city: 'bangkok', nights: 3 }, { city: 'krabi', nights: 3 }, { city: 'phuket', nights: 3 }],
      mockPricing: { upgrade: false, includeActivity: true, rankedActivities: true,
        phuketHotel: 'peranakan-boutique', budgetEgp: 125000 },
      itinerary: { interests: ['culture'], pace: 'balanced' },
    };
    if (real) {
      const quote = await preview(request);
      assert.equal(quote.status, 200, JSON.stringify(quote.data));
      console.log(JSON.stringify({ liveProviders: true, status: quote.data.status, bookable: quote.data.bookable,
        flightsQuoted: quote.data.flights.filter(Boolean).length, missing: quote.data.missing,
        hotels: quote.data.stays.map(({ city, livePriceObserved }: { city: string; livePriceObserved: boolean }) =>
          ({ city, livePriceObserved })), hasPayableQuote: !!quote.data.liveQuoteId }));
      return;
    }

    const rows = [
      ['room:s-box:2027-04-09', '2027-04-06', 600000],
      ['room:seabass:2027-04-12', '2027-04-09', 700000],
      ['room:peranakan-boutique:2027-04-15', '2027-04-12', 650000],
      ['room:marina-phuket:2027-04-15', '2027-04-12', 900000],
      ['airport:BKK:asok-nana:arrival', '2027-04-06', 90000],
      ['airport:BKK:asok-nana:departure', '2027-04-09', 90000],
      ['airport:KBV:krabi-town:arrival', '2027-04-09', 70000],
      ['airport:HKT:phuket-town:departure', '2027-04-15', 100000],
      ['airport:HKT:patong:departure', '2027-04-15', 120000],
      ['ferry:krabi-town:phuket-town', '2027-04-12', 280000],
      ['ferry:krabi-town:patong', '2027-04-12', 290000],
      ['activity:phuket-james-bond:phuket-town', '2027-04-13', 700000],
      ['activity:phuket-phi-phi:phuket-town', '2027-04-14', 900000],
      ['activity:phuket-james-bond:patong', '2027-04-13', 700000],
      ['activity:phuket-phi-phi:patong', '2027-04-14', 900000],
    ] as const;
    const now = new Date();
    const values = rows.map(([serviceKey, serviceDate, totalMinor]) => ({
      serviceKey, serviceDate, totalMinor, currency: 'EGP',
      sourceRef: fixture, expiresAt: new Date(now.getTime() + 480000).toISOString(),
    }));
    const staffPath = '/admin/planner/thailand/supplier-quotes';
    assert.equal((await post(staffPath, values[0]!)).status, 403);
    assert.equal((await post(staffPath, { ...values[0], serviceKey: 'room:unknown:2027-04-09' }, staffAccess)).status, 400);
    assert.equal((await post(staffPath, { ...values[0], expiresAt: now.toISOString() }, staffAccess)).status, 400);
    for (const value of values) {
      const receipt = await post(staffPath, value, staffAccess);
      assert.equal(receipt.status, 201, JSON.stringify(receipt.data));
    }
    const [audit] = await db`select count(*)::int as count from ops.audit_events where actor_user_id = ${operatorId}::uuid
      and action = 'confirm_supplier_quote' and after_json->>'source_ref' = ${fixture}`;
    assert.equal(audit?.count, rows.length);
    const flights = app.get(SerpApiThailandFlightsService);
    flights.search = async (leg) => ({ providerAvailable: true, checked: [{
      currency: 'USD', totalMinor: 20000, seller: 'Test airline', baggageEvidence: 'One checked bag per adult',
      durationMinutes: 90, observedAt: now.toISOString(), flights: [{ from: leg.from, to: leg.to,
        departureLocal: leg.departures.at(-1)! + ' 09:00', arrivalLocal: (leg.arriveOn ?? leg.departures[0]) + ' 12:00',
        flightNumber: 'TEST100' }],
    }] });
    const hotels = app.get(HotelLiveQuotesService);
    hotels.search = async (dates, placeId) => {
      assert.equal(dates.mode, 'fixed');
      assert.ok(placeId);
      const quote = { placeId, hotelName: 'Mapped test hotel', checkIn: dates.checkIn, checkOut: dates.checkOut,
        totalMinor: 10000, observedAt: now.toISOString(), currency: 'USD' as const, status: 'priced' as const,
        supplierConfirmationRequired: true as const };
      return { currency: 'USD', adults: 2, children: 0, nights: 3, possibleCheckInDates: 1, datesChecked: [],
        rangeCoverage: 1, requests: 0, cheapestChecked: quote, selectionReason: 'Cheapest stay checked.',
        quotes: [quote], supplierConfirmationRequired: true, status: 'ok' };
    };
    const prices = app.get(PricingRepository);
    prices.getFxReference = async ({ baseCurrency, quoteCurrency, onDate }) =>
      ({ id: fixture, baseCurrency, quoteCurrency, rate: '50', effectiveOn: onDate, source: 'test' });
    const first = await preview(request);
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal(first.data.bookable, true, JSON.stringify(first.data.missing));
    assert.equal(first.data.activities.length, 2);
    const aboveBudget = await preview({ ...request, mockPricing: { ...request.mockPricing, budgetEgp: 30000 } });
    assert.equal(aboveBudget.data.status, 'live_quote');
    assert.equal(aboveBudget.data.activities.length, 1);
    assert.equal(aboveBudget.data.activities[0].key, 'phuket-james-bond');
    assert.ok(aboveBudget.data.packageTotal.overBudgetMinor > 0);
    assert.equal(aboveBudget.data.bookable, false);
    assert.equal(aboveBudget.data.liveQuoteId, undefined);
    const swap = await preview({ ...request, mockPricing: { ...request.mockPricing, phuketHotel: 'marina-phuket',
      acceptHotelUpgrade: true } });
    assert.equal(swap.data.packageTotal.totalMinor - first.data.packageTotal.totalMinor, 280000);
    const noGate = await preview({ ...request, itinerary: { ...request.itinerary, gateAttractionIds: [] } });
    assert.equal(noGate.data.packageTotal.totalMinor, first.data.packageTotal.totalMinor);
    assert.equal(first.data.itinerary.estimatedSpendingAbroad.totalLowMinor - noGate.data.itinerary.estimatedSpendingAbroad.totalLowMinor, 20000);
    const changed = { ...request, mockPricing: { ...request.mockPricing, selectedActivityIds: ['phuket-phi-phi'] } };
    const oneTour = await preview(changed);
    assert.equal(first.data.packageTotal.totalMinor - oneTour.data.packageTotal.totalMinor, 700000);
    assert.deepEqual(oneTour.data.itinerary.estimatedSpendingAbroad, first.data.itinerary.estimatedSpendingAbroad);
    const save = (body: object) => post('/trips/drafts', { title: 'Live Thailand quote test',
      constraints: { kind: 'thailand_expansion_demo_v1', request: body } });
    const prepare = (draftId: string) => post('/planner/checkout/prepare', { draftId, clientRequestKey: randomUUID() });
    const stale = await save({ ...changed, liveQuoteId: first.data.liveQuoteId });
    assert.equal((await prepare(stale.data.id)).status, 409);
    const draft = await save({ ...changed, liveQuoteId: oneTour.data.liveQuoteId, reviewedTotalMinor: first.data.packageTotal.totalMinor });
    const offer = await prepare(draft.data.id);
    assert.equal(offer.status, 200, JSON.stringify(offer.data));
    assert.equal(offer.data.requiresAcceptance, true);
    assert.equal(offer.data.payment.totalMinor, oneTour.data.packageTotal.totalMinor);
    assert.equal(offer.data.payment.mockPayment, true);
    assert.deepEqual(offer.data.itinerary.estimatedSpendingAbroad, oneTour.data.itinerary.estimatedSpendingAbroad);
    const tokenHash = createHash('sha256').update(offer.data.offerToken).digest('hex');
    await db`update bookings.checkout_offers set expires_at = now() - interval '1 second' where token_hash = ${tokenHash}`;
    const payment = await post('/planner/checkout/pay', { offerToken: offer.data.offerToken,
      offerFingerprint: offer.data.offerFingerprint, clientRequestKey: randomUUID() });
    assert.equal(payment.status, 409);
    await db`update planner.thailand_live_package_quotes set expires_at = now() - interval '1 second'
      where id = ${oneTour.data.liveQuoteId}::uuid`;
    assert.equal((await prepare(draft.data.id)).status, 409);
    await db`update planner.thailand_live_supplier_quotes set expires_at = now() - interval '1 second',
      confirmed_at = now() - interval '2 seconds' where source_ref = ${fixture} and service_key like 'ferry:%'`;
    const incomplete = await preview(request);
    assert.equal(incomplete.data.bookable, false);
    assert.ok(incomplete.data.missing.includes('krabi-phuket-ferry'));
    assert.equal(incomplete.data.liveQuoteId, undefined);
    console.log(JSON.stringify({ fixtureProviders: true, hotelSwapDeltaEgp: 2800, removedTourDeltaEgp: 7000,
      gateDeltaThb: 200, staleSelection: 'blocked', expiredQuote: 'blocked', expiredFerry: 'blocked',
      expiredPaymentOffer: 'blocked', updatedTotalReview: 'passed', staffAuditRecords: audit?.count,
      overBudgetQuote: 'displayed with checkout blocked' }));
  } finally {
    if (!real) {
      await db`delete from ops.audit_events where action = 'confirm_supplier_quote' and after_json->>'source_ref' = ${fixture}`;
      await db`delete from planner.thailand_live_supplier_quotes where source_ref = ${fixture}`;
    }
    await db.end();
    const client = app.get(DRIZZLE);
    await app.close();
    await client.$client.end({ timeout: 1 });
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
