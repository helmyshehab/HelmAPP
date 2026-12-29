import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HotelLiveQuotesService,
  hotelQuoteDatesFromNormalized,
  selectQuoteDates,
} from '../src/modules/planner/application/hotel-live-quotes.service.ts';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import type { PlannerRepository } from '../src/modules/planner/infrastructure/planner.repository.ts';

function baseEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    HOTEL_LIVE_QUOTE_SERPAPI_KEY: 'fixture-key',
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 200,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 1,
    HOTEL_LIVE_QUOTE_DATE_SAMPLE_LIMIT: 6,
    HOTEL_LIVE_QUOTE_MAX_HOTELS: 8,
    ...overrides,
  } as AppEnv;
}

test('flexible dates span the window and report the sample count', () => {
  const result = selectQuoteDates({ mode: 'flexible', from: '2027-03-16', through: '2027-03-28', nights: 4 });
  assert.equal(result.possible, 9);
  assert.deepEqual(result.dates.map((date) => date.checkIn), [
    '2027-03-16', '2027-03-17', '2027-03-19', '2027-03-20', '2027-03-22', '2027-03-24',
  ]);
  assert.equal(result.dates.at(-1)?.checkOut, '2027-03-28');
  assert.throws(() => selectQuoteDates({ mode: 'fixed', checkIn: '2027-02-30', checkOut: '2027-03-03' }));
});

test('hotelQuoteDatesFromNormalized maps exact and flexible planner dates', () => {
  const exact = hotelQuoteDatesFromNormalized({
    dateMode: 'exact',
    candidateCheckIns: ['2027-03-16'],
    nights: 4,
  });
  assert.deepEqual(exact, { mode: 'fixed', checkIn: '2027-03-16', checkOut: '2027-03-20' });
  const flexible = hotelQuoteDatesFromNormalized({
    dateMode: 'flexible_range',
    candidateCheckIns: ['2027-03-16', '2027-03-17', '2027-03-18'],
    nights: 4,
  });
  assert.deepEqual(flexible, {
    mode: 'flexible',
    from: '2027-03-16',
    through: '2027-03-22',
    nights: 4,
  });
});

test('only mapped eligible hotels are queried and only verified after-tax totals are ranked', async (t) => {
  const ids = ['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002'];
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    resolveDestinationIdBySlug: async (slug: string) => (slug === 'phuket' ? 'phuket' : null),
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async () => [
      ...ids.map((placeId) => ({
        placeId,
        placeNameEn: placeId.endsWith('1') ? 'Hotel One' : 'Hotel Two',
        maxOccupancy: 2,
        maxAdults: 2,
        offerAvailability: 'available',
      })),
      { placeId: 'unmapped', placeNameEn: 'Unmapped', maxOccupancy: 4, maxAdults: 4, offerAvailability: 'available' },
    ],
  } as unknown as PlannerRepository;
  const environment = baseEnv({
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
      [ids[0]!]: { name: 'Hotel One', token: 'one' },
      [ids[1]!]: { name: 'Hotel Two', token: 'two' },
      'a0000000-0000-4000-8000-000000000003': { name: 'Ineligible', token: 'three' },
    }),
  });
  const adapter = t.mock.method(globalThis, 'fetch', async (input: URL) => {
    const params = input.searchParams;
    assert.ok(['one', 'two'].includes(params.get('property_token')!));
    return Response.json({
      name: params.get('q'),
      property_token: params.get('property_token'),
      search_parameters: Object.fromEntries(params),
      total_rate: params.get('property_token') === 'one'
        ? { extracted_after_taxes_fees: 118, extracted_display_price: 25 }
        : { extracted_display_price: 30 },
    });
  });
  const year = new Date().getUTCFullYear() + 1;
  const service = new HotelLiveQuotesService(planner, environment);
  const result = await service.search({
    mode: 'fixed', checkIn: `${year}-03-16`, checkOut: `${year}-03-20`,
  });
  assert.equal(adapter.mock.callCount(), 2);
  assert.equal(result.cheapestChecked?.totalMinor, 11800);
  assert.equal(result.cheapestChecked?.hotelName, 'Hotel One');
  assert.equal(result.selectionReason, 'Cheapest stay checked.');
  assert.equal(result.rangeCoverage, 1);
  assert.equal(result.quotes.find((q) => q.placeId === ids[1])?.status, 'missing_total');
  assert.equal(result.supplierConfirmationRequired, true);
  assert.ok(!JSON.stringify(result).includes('fixture-key'));
  const dates = result.datesChecked[0]!;
  const selected = await service.search({ mode: 'fixed', ...dates }, ids[0]);
  assert.equal(selected.requests, 1);
  assert.equal(selected.quotes[0]?.placeId, ids[0]);
  const unmapped = await service.search({ mode: 'fixed', ...dates }, 'unmapped');
  assert.equal(unmapped.requests, 0);
  assert.equal(unmapped.status, 'no_results');
  assert.equal(adapter.mock.callCount(), 3);
});

test('bangkok destinationSlug queries bangkok mapped stays', async (t) => {
  const bangkokId = 'b0000000-0000-4000-8000-000000000001';
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    resolveDestinationIdBySlug: async (slug: string) => (slug === 'bangkok' ? 'bangkok-dest' : null),
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async (destinationId: string) => {
      assert.equal(destinationId, 'bangkok-dest');
      return [
        {
          placeId: bangkokId,
          placeNameEn: 'Sukhumvit Planner Stay',
          maxOccupancy: 2,
          maxAdults: 2,
          offerAvailability: 'available',
        },
      ];
    },
  } as unknown as PlannerRepository;
  const environment = baseEnv({
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
      [bangkokId]: { name: 'Sukhumvit Planner Stay', token: 'bkk-token' },
    }),
  });
  const adapter = t.mock.method(globalThis, 'fetch', async (input: URL) => {
    assert.equal(input.searchParams.get('property_token'), 'bkk-token');
    return Response.json({
      name: 'Sukhumvit Planner Stay',
      property_token: 'bkk-token',
      search_parameters: Object.fromEntries(input.searchParams),
      total_rate: { extracted_after_taxes_fees: 210 },
    });
  });
  const year = new Date().getUTCFullYear() + 1;
  const service = new HotelLiveQuotesService(planner, environment);
  const result = await service.search(
    { mode: 'fixed', checkIn: `${year}-09-10`, checkOut: `${year}-09-13` },
    undefined,
    undefined,
    { destinationSlug: 'bangkok' },
  );
  assert.equal(adapter.mock.callCount(), 1);
  assert.equal(result.cheapestChecked?.placeId, bangkokId);
  assert.equal(result.cheapestChecked?.totalMinor, 21000);
  assert.equal(result.supplierConfirmationRequired, true);
});

test('unsupported parties spend no provider quota', async (t) => {
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    resolveDestinationIdBySlug: async () => 'phuket',
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async () => [],
  } as unknown as PlannerRepository;
  const environment = baseEnv({
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
      'a0000000-0000-4000-8000-000000000001': { name: 'Hotel One', token: 'one' },
    }),
  });
  const adapter = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('should not call provider');
  });
  const service = new HotelLiveQuotesService(planner, environment);
  const result = await service.search(
    { mode: 'fixed', checkIn: '2027-03-16', checkOut: '2027-03-20' },
    undefined,
    { adults: 3, children: 1 },
  );
  assert.equal(result.status, 'unsupported_party');
  assert.equal(result.requests, 0);
  assert.equal(adapter.mock.callCount(), 0);
  assert.equal(service.getUsedCallsForTests(), 0);
});

test('retries count toward the configurable call cap', async (t) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    resolveDestinationIdBySlug: async (slug: string) => (slug === 'phuket' ? 'phuket' : null),
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async () => [{
      placeId: id, placeNameEn: 'Hotel One', maxOccupancy: 2, maxAdults: 2, offerAvailability: 'available',
    }],
  } as unknown as PlannerRepository;
  const environment = baseEnv({
    HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: 2,
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 1,
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
      [id]: { name: 'Hotel One', token: 'one' },
    }),
  });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return new Response('{}', { status: 500 });
  });
  const year = new Date().getUTCFullYear() + 1;
  const service = new HotelLiveQuotesService(planner, environment);
  const first = await service.search({
    mode: 'fixed', checkIn: `${year}-03-16`, checkOut: `${year}-03-20`,
  });
  assert.equal(first.quotes[0]?.status, 'provider_error');
  assert.equal(first.requests, 2);
  assert.equal(calls, 2);
  assert.equal(service.getUsedCallsForTests(), 2);
  await assert.rejects(
    () => service.search({ mode: 'fixed', checkIn: `${year}-04-01`, checkOut: `${year}-04-05` }),
    (error: unknown) => {
      const text = error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error);
      return /quota/i.test(text);
    },
  );
});

test('duplicate in-flight searches share one provider spend', async (t) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    resolveDestinationIdBySlug: async (slug: string) => (slug === 'phuket' ? 'phuket' : null),
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async () => [{
      placeId: id, placeNameEn: 'Hotel One', maxOccupancy: 2, maxAdults: 2, offerAvailability: 'available',
    }],
  } as unknown as PlannerRepository;
  const environment = baseEnv({
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
      [id]: { name: 'Hotel One', token: 'one' },
    }),
  });
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.mock.method(globalThis, 'fetch', async (input: URL) => {
    calls += 1;
    await gate;
    const params = input.searchParams;
    return Response.json({
      name: params.get('q'),
      property_token: params.get('property_token'),
      search_parameters: Object.fromEntries(params),
      total_rate: { extracted_after_taxes_fees: 99 },
    });
  });
  const year = new Date().getUTCFullYear() + 1;
  const service = new HotelLiveQuotesService(planner, environment);
  const dates = { mode: 'fixed' as const, checkIn: `${year}-03-16`, checkOut: `${year}-03-20` };
  const pending = Promise.all([service.search(dates), service.search(dates)]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls, 1);
  release();
  const [a, b] = await pending;
  assert.equal(a.cheapestChecked?.totalMinor, 9900);
  assert.equal(b.cheapestChecked?.totalMinor, 9900);
  assert.equal(a.requests + b.requests, 1);
  assert.equal(calls, 1);
  assert.equal(service.getUsedCallsForTests(), 1);
});

test('timeouts are distinct from generic provider errors', async (t) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    resolveDestinationIdBySlug: async (slug: string) => (slug === 'phuket' ? 'phuket' : null),
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async () => [{
      placeId: id, placeNameEn: 'Hotel One', maxOccupancy: 2, maxAdults: 2, offerAvailability: 'available',
    }],
  } as unknown as PlannerRepository;
  const environment = baseEnv({
    HOTEL_LIVE_QUOTE_MAX_RETRIES: 0,
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
      [id]: { name: 'Hotel One', token: 'one' },
    }),
  });
  t.mock.method(globalThis, 'fetch', async () => {
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    throw err;
  });
  const year = new Date().getUTCFullYear() + 1;
  const service = new HotelLiveQuotesService(planner, environment);
  const result = await service.search({
    mode: 'fixed', checkIn: `${year}-03-16`, checkOut: `${year}-03-20`,
  });
  assert.equal(result.quotes[0]?.status, 'timeout');
  assert.equal(result.status, 'no_results');
});

test('the approved catalog mapping controls the live property and market for an eligible stay', async (t) => {
  const place = 'a0000000-0000-4000-8000-000000000001';
  const ineligible = 'a0000000-0000-4000-8000-000000000002';
  const planner = {
    resolveDestinationIdBySlug: async () => 'bangkok',
    listApprovedAccommodationMappings: async () => [
      { placeId: place, mappingKey: 'serpapi:google_hotels:approved',
        metadata: { name: 'Mapped Residence', market: 'eg', mode: 'vacation_rental' } },
      { placeId: ineligible, mappingKey: 'serpapi:google_hotels:ineligible',
        metadata: { name: 'Unavailable Residence', market: 'eg', mode: 'hotel' } },
    ],
    listEligibleStayCandidates: async () => [
      { placeId: place, placeNameEn: 'Mapped Residence', maxOccupancy: 2, maxAdults: 2, offerAvailability: 'available' },
    ],
  } as unknown as PlannerRepository;
  const env = baseEnv({ SERPAPI_KEY: 'fixture-key', HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({
    [place]: { name: 'Legacy Name', token: 'legacy' },
  }) });
  const supplier = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const params = url.searchParams;
    assert.equal(params.get('property_token'), 'approved');
    assert.equal(params.get('q'), 'Mapped Residence');
    assert.equal(params.get('gl'), 'eg');
    assert.equal(params.get('vacation_rentals'), 'true');
    return Response.json({
      name: 'Mapped Residence', property_token: 'approved', search_parameters: Object.fromEntries(params),
      total_rate: { extracted_after_taxes_fees: 165 },
    });
  });
  const year = new Date().getUTCFullYear() + 1;
  const result = await new HotelLiveQuotesService(planner, env).search({
    mode: 'fixed', checkIn: year + '-03-16', checkOut: year + '-03-19',
  }, undefined, undefined, { destinationSlug: 'bangkok' });
  assert.equal(supplier.mock.callCount(), 1);
  assert.equal(result.cheapestChecked?.placeId, place);
  assert.equal(result.cheapestChecked?.totalMinor, 16500);
});

test('hotel search does not retry a provider rejection or a 429', async (t) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const planner = {
    resolvePhuketDestinationId: async () => 'phuket',
    listApprovedAccommodationMappings: async () => [],
    listEligibleStayCandidates: async () => [{
      placeId: id, placeNameEn: 'Hotel One', maxOccupancy: 2, maxAdults: 2, offerAvailability: 'available',
    }],
  } as unknown as PlannerRepository;
  const service = new HotelLiveQuotesService(planner, baseEnv({
    HOTEL_LIVE_QUOTE_MAPPINGS_JSON: JSON.stringify({ [id]: { name: 'Hotel One', token: 'one' } }),
  }));
  const year = new Date().getUTCFullYear() + 1;
  const dates = { mode: 'fixed' as const, checkIn: year + '-03-16', checkOut: year + '-03-20' };
  let status = 400;
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status }));

  for (status of [400, 401, 403, 429]) {
    fetchMock.mock.resetCalls();
    const result = await service.search(dates);
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.equal(result.requests, 1);
    assert.equal(result.quotes[0]?.status, 'provider_error');
    assert.equal(result.cheapestChecked, null);
  }
});
