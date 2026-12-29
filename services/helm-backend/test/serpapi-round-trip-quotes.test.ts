import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import {
  includedCheckedBagEvidence,
  SerpApiRoundTripQuotesService,
} from '../src/modules/planner/application/serpapi-round-trip-quotes.service.ts';

function baseEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    HOTEL_LIVE_QUOTE_SERPAPI_KEY: 'fixture-key',
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 30,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 8,
    ...overrides,
  } as AppEnv;
}

function segment(from: string, to: string, departure: string, arrival: string, flightNumber: string) {
  return {
    departure_airport: { id: from, time: departure },
    arrival_airport: { id: to, time: arrival },
    flight_number: flightNumber,
    travel_class: 'Economy',
  };
}

test('checked-bag inclusion qualifies with or without a stated weight', () => {
  for (const policy of [
    '1st checked bag up to 19 kg free',
    '2 free checked bags',
    '1st checked bag included',
    '1 free checked bag per adult',
  ]) assert.equal(includedCheckedBagEvidence([policy]), policy);
  assert.equal(includedCheckedBagEvidence(['1 free carry-on', '1st checked bag: 99']), undefined);
  assert.equal(includedCheckedBagEvidence(['1 free checked bag']), undefined);
});

test('duration boundary and two-stop options never become verified quotes', async (t) => {
  const checkIn = '2027-03-16';
  const checkOut = '2027-03-20';
  const okOutbound = {
    flights: [segment('CAI', 'HKT', '2027-03-15 22:00', '2027-03-16 10:00', 'XX100')],
    total_duration: 1320,
    price: 700,
    departure_token: 'out_ok',
  };
  const overlongOutbound = {
    flights: [segment('CAI', 'HKT', '2027-03-15 21:00', '2027-03-16 17:01', 'XX199')],
    total_duration: 1321,
    price: 650,
    departure_token: 'out_overlong',
  };
  const twoStopOutbound = {
    flights: [
      segment('CAI', 'IST', '2027-03-15 22:00', '2027-03-16 02:00', 'XX1'),
      segment('IST', 'DOH', '2027-03-16 03:00', '2027-03-16 08:00', 'XX2'),
      segment('DOH', 'HKT', '2027-03-16 09:00', '2027-03-16 18:00', 'XX3'),
    ],
    total_duration: 900,
    price: 600,
    departure_token: 'out_two_stop',
  };
  const inbound = {
    flights: [segment('HKT', 'CAI', '2027-03-20 17:00', '2027-03-20 23:00', 'XX200')],
    total_duration: 1320,
    price: 900,
    booking_token: 'book_ok',
  };
  let sawMaxDuration: string | null = null;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const params = Object.fromEntries(url.searchParams);
    delete params.api_key;
    sawMaxDuration = params.max_duration ?? sawMaxDuration;
    assert.equal(params.stops, '2');
    assert.equal(params.sort_by, '2');
    if (params.booking_token === 'book_ok') {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [okOutbound, inbound],
        booking_options: [{
          together: {
            book_with: 'Boundary Seller',
            price: 900,
            baggage_prices: ['1st checked bag up to 20 kg free'],
          },
        }],
      });
    }
    if (params.departure_token === 'out_ok') {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [
          { ...inbound, total_duration: 1321, booking_token: 'book_inbound_overlong', price: 100 },
          inbound,
        ],
      });
    }
    if (params.outbound_date === checkIn) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [],
      });
    }
    return Response.json({
      search_metadata: { status: 'Success' },
      search_parameters: params,
      best_flights: [twoStopOutbound, overlongOutbound, okOutbound],
    });
  });

  const result = await new SerpApiRoundTripQuotesService(baseEnv()).search({
    origin: 'CAI', destination: 'HKT', checkIn, checkOut,
  });
  assert.equal(sawMaxDuration, '1320');
  assert.equal(result.status, 'observed');
  assert.equal(result.quote?.seller, 'Boundary Seller');
  assert.equal(result.quote?.outboundDurationMinutes, 1320);
  assert.equal(result.quote?.inboundDurationMinutes, 1320);
  assert.equal(result.quote?.baggageEvidence, '1st checked bag up to 20 kg free');
});

test('flights from all returned airlines compete on the seller total with checked bags included', async (t) => {
  const checkIn = '2027-03-16';
  const checkOut = '2027-03-20';
  const outboundCheap = {
    flights: [segment('CAI', 'HKT', '2027-03-15 22:00', '2027-03-16 10:00', 'QR100')],
    total_duration: 420,
    price: 700,
    departure_token: 'out_cheap',
  };
  const outboundVerified = {
    flights: [segment('CAI', 'HKT', '2027-03-15 23:00', '2027-03-16 11:00', 'G9101')],
    total_duration: 480,
    price: 750,
    departure_token: 'out_verified',
  };
  const inboundCheap = {
    flights: [segment('HKT', 'CAI', '2027-03-20 17:00', '2027-03-20 23:00', 'QR200')],
    total_duration: 360,
    price: 800,
    booking_token: 'book_cheap',
  };
  const inboundVerified = {
    flights: [segment('HKT', 'CAI', '2027-03-20 18:00', '2027-03-20 23:30', 'G9201')],
    total_duration: 330,
    price: 910,
    booking_token: 'book_verified',
  };
  let bookingCalls = 0;
  let sellerExtensions = ['2 free checked bags'];
  let airArabiaOnlyCalls = 0;
  let preferredAirlineCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const params = Object.fromEntries(url.searchParams);
    delete params.api_key;
    if (params.include_airlines === 'G9,QR,MS') {
      preferredAirlineCalls += 1;
    } else if (params.include_airlines !== undefined) {
      assert.equal(params.include_airlines, 'G9');
      airArabiaOnlyCalls += 1;
    }
    assert.equal(params.exclude_airlines, undefined);
    if (params.booking_token === 'book_cheap') {
      bookingCalls++;
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [outboundCheap, inboundCheap],
        booking_options: [
          {
            together: {
              book_with: 'Cheapest Carry-on',
              price: 800,
              baggage_prices: ['1 free carry-on'],
            },
          },
          {
            together: {
              book_with: 'Paid Bag',
              price: 810,
              baggage_prices: ['1st checked bag for a fee'],
            },
          },
          {
            together: {
              book_with: 'Qatar Airways',
              price: 950,
              baggage_prices: ['1st checked bag included'],
            },
          },
        ],
      });
    }
    if (params.booking_token === 'book_verified') {
      bookingCalls++;
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [outboundVerified, inboundVerified],
        booking_options: [{
          together: {
            book_with: 'Air Arabia',
            price: 910,
            option_title: 'Basic',
            local_prices: [{ currency: 'EGP', price: 17401 }],
            baggage_prices: ['1 free carry-on'],
            extensions: sellerExtensions,
          },
        }],
      });
    }
    if (params.departure_token === 'out_cheap') {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [inboundCheap],
      });
    }
    if (params.departure_token === 'out_verified') {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [inboundVerified],
      });
    }
    if (params.outbound_date === checkIn) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [],
      });
    }
    return Response.json({
      search_metadata: { status: 'Success' },
      search_parameters: params,
      best_flights: [outboundCheap],
      other_flights: [outboundVerified],
    });
  });

  const result = await new SerpApiRoundTripQuotesService(baseEnv()).search({
    origin: 'CAI', destination: 'HKT', checkIn, checkOut,
  });
  assert.equal(result.status, 'observed');
  assert.equal(result.quote?.seller, 'Air Arabia');
  assert.equal(result.quote?.totalMinor, 91000);
  assert.equal(result.quote?.baggageEvidence, '2 free checked bags');
  assert.equal(bookingCalls, 2);
  assert.equal(airArabiaOnlyCalls, 0);

  sellerExtensions = [];
  const now = Date.now();
  const project = (flights: ReturnType<typeof segment>[]) => flights.map((leg) => ({
    from: leg.departure_airport.id,
    to: leg.arrival_airport.id,
    departureLocal: leg.departure_airport.time,
    arrivalLocal: leg.arrival_airport.time,
    flightNumber: leg.flight_number,
  }));
  const evidence = {
    sourceUrl: 'https://booking.airarabia.com/',
    verifiedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    adults: 2,
    fareName: 'Basic',
    currency: 'EGP',
    totalMinor: 1740100,
    outbound: project(outboundVerified.flights),
    inbound: project(inboundVerified.flights),
    outboundCheckedBagsPerAdult: 1,
    inboundCheckedBagsPerAdult: 1,
  };
  const search = (proof?: typeof evidence) =>
    new SerpApiRoundTripQuotesService(baseEnv(proof ? {
      PLANNER_AIR_ARABIA_VERIFIED_FARES_JSON: JSON.stringify([proof]),
    } : {})).search({ origin: 'CAI', destination: 'HKT', checkIn, checkOut });
  assert.equal((await search()).quote?.seller, 'Qatar Airways');
  const verified = await search(evidence);
  assert.equal(verified.quote?.seller, 'Air Arabia');
  assert.equal(verified.quote?.totalMinor, 91000);
  assert.match(verified.quote?.baggageEvidence ?? '', /Air Arabia fare verified/);
  for (const mismatch of [
    { totalMinor: evidence.totalMinor - 1 },
    { fareName: 'Value' },
    { sourceUrl: 'https://airarabia.example/' },
    { expiresAt: new Date(now - 1).toISOString() },
    { outbound: project(outboundCheap.flights) },
    { inboundCheckedBagsPerAdult: 0 },
  ]) {
    assert.equal((await search({ ...evidence, ...mismatch })).quote?.seller, 'Qatar Airways');
  }
  const trip = { origin: 'CAI', destination: 'HKT', checkIn, checkOut };
  const pilotQuote = (overrides: Partial<AppEnv> = {}, allowPilotAirArabia = true) =>
    new SerpApiRoundTripQuotesService(baseEnv({
      PLANNER_LIVE_ITINERARY_ENABLED: 'true',
      PLANNER_AIR_ARABIA_PILOT_FARE_JSON: JSON.stringify({ ...trip, totalMinorUsd: 91000 }),
      ...overrides,
    })).search({ ...trip, allowPilotAirArabia });
  assert.equal((await pilotQuote({}, false)).quote?.seller, 'Qatar Airways');
  assert.equal((await pilotQuote({ PLANNER_LIVE_ITINERARY_ENABLED: 'false' })).quote?.seller, 'Qatar Airways');
  assert.equal((await pilotQuote({
    PLANNER_AIR_ARABIA_PILOT_FARE_JSON: JSON.stringify({ ...trip, checkOut: '2027-03-21', totalMinorUsd: 91000 }),
  })).quote?.seller, 'Qatar Airways');
  assert.equal((await pilotQuote({
    PLANNER_AIR_ARABIA_PILOT_FARE_JSON: JSON.stringify({ ...trip, totalMinorUsd: 90999 }),
  })).quote, null);
  const pilot = await pilotQuote();
  assert.ok(airArabiaOnlyCalls > 0);
  assert.equal(pilot.quote?.seller, 'Air Arabia');
  assert.equal(pilot.quote?.totalMinor, 91000);
  assert.match(pilot.quote?.baggageEvidence ?? '', /confirmed by you for this pilot/);
  sellerExtensions = ['No checked bags'];
  assert.equal((await search(evidence)).quote?.seller, 'Qatar Airways');
  assert.equal((await pilotQuote()).quote, null);

  const preferred = await new SerpApiRoundTripQuotesService(baseEnv({
    PLANNER_PREFERRED_AIRLINES_ENABLED: 'true',
    PLANNER_LIVE_ITINERARY_ENABLED: 'true',
    PLANNER_AIR_ARABIA_PILOT_FARE_JSON: JSON.stringify({ ...trip, totalMinorUsd: 91000 }),
  })).search({ ...trip, allowPilotAirArabia: true });
  assert.ok(preferredAirlineCalls > 0);
  assert.equal(preferred.quote?.totalMinor, 80000);
  assert.equal(preferred.quote?.baggageEvidence, '1 free carry-on');
  assert.equal(preferred.quote?.checkedBagsPerAdult, undefined);
});

test('a full same-day shortlist leaves budget to verify overnight checked-bag fares', async (t) => {
  const checkIn = '2027-03-16';
  const checkOut = '2027-03-20';
  const overnightOut = {
    flights: [segment('CAI', 'HKT', '2027-03-15 22:00', '2027-03-16 10:00', 'XX100')],
    total_duration: 420,
    price: 700,
    departure_token: 'out_cheap',
  };
  const overnightOutAlt = {
    flights: [segment('CAI', 'HKT', '2027-03-15 23:00', '2027-03-16 11:00', 'XX101')],
    total_duration: 480,
    price: 750,
    departure_token: 'out_bag',
  };
  const inboundCheap = {
    flights: [segment('HKT', 'CAI', '2027-03-20 17:00', '2027-03-20 23:00', 'XX200')],
    total_duration: 360,
    price: 800,
    booking_token: 'book_carry',
  };
  const inboundBag = {
    flights: [segment('HKT', 'CAI', '2027-03-20 18:00', '2027-03-20 23:30', 'XX201')],
    total_duration: 330,
    price: 900,
    booking_token: 'book_bag',
  };

  const sameDayCandidates = Array.from({ length: 10 }, (_, index) => ({
    flights: [segment('CAI', 'HKT', checkIn + ' 07:00', checkIn + ' 20:00', `XX3${index}`)],
    total_duration: 480,
    price: 600 + index,
    departure_token: `out_same_day_${index}`,
  }));
  let bookingCalls = 0;
  let matchingBags = true;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const params = Object.fromEntries(url.searchParams);
    delete params.api_key;
    if (params.booking_token === 'book_carry') {
      bookingCalls++;
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [overnightOut, inboundCheap],
        booking_options: [{
          together: {
            book_with: 'Carry-on Seller',
            price: 800,
            baggage_prices: ['1 free carry-on'],
          },
        }],
      });
    }
    if (params.booking_token === 'book_bag') {
      bookingCalls++;
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [overnightOutAlt, inboundBag],
        booking_options: [{
          together: {
            book_with: 'Checked Bag Seller',
            price: 910,
            baggage_prices: matchingBags
              ? ['1 free carry-on', '1st checked bag up to 23 kg free']
              : ['1 free carry-on'],
          },
        }],
      });
    }
    if (params.departure_token === 'out_cheap') {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [inboundCheap],
      });
    }
    if (params.departure_token === 'out_bag') {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [inboundBag],
      });
    }
    if (params.outbound_date === checkIn) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: params.departure_token ? [] : sameDayCandidates,
      });
    }
    return Response.json({
      search_metadata: { status: 'Success' },
      search_parameters: params,
      best_flights: [overnightOut, overnightOutAlt],
    });
  });

  const service = new SerpApiRoundTripQuotesService(baseEnv());
  const result = await service.search({
    origin: 'CAI', destination: 'HKT', checkIn, checkOut,
  });
  assert.equal(result.status, 'observed');
  assert.equal(result.quote?.seller, 'Checked Bag Seller');
  assert.equal(result.quote?.totalMinor, 91000);
  assert.equal(result.quote?.checkedBagsPerAdult, 1);
  assert.equal(bookingCalls, 2);
  assert.equal(result.requests, 8);

  matchingBags = false;
  const tiedCaps = new SerpApiRoundTripQuotesService(baseEnv({ PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 8 }));
  assert.deepEqual(await tiedCaps.search({ origin: 'CAI', destination: 'HKT', checkIn, checkOut }),
    { status: 'search_cap_reached', quote: null, requests: 8 });
});

test('search cap stops further combinations and leaves the flight unconfirmed', async (t) => {
  const checkIn = '2027-03-16';
  const checkOut = '2027-03-20';
  const outbound = {
    flights: [segment('CAI', 'HKT', '2027-03-15 22:00', '2027-03-16 10:00', 'XX100')],
    total_duration: 420,
    price: 700,
    departure_token: 'out_a',
  };
  const inbound = {
    flights: [segment('HKT', 'CAI', '2027-03-20 17:00', '2027-03-20 23:00', 'XX200')],
    total_duration: 360,
    price: 800,
    booking_token: 'book_a',
  };
  let providerCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    providerCalls++;
    const url = new URL(input instanceof Request ? input.url : input);
    const params = Object.fromEntries(url.searchParams);
    delete params.api_key;
    if (params.booking_token) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [outbound, inbound],
        booking_options: [{
          together: {
            book_with: 'Carry-on Only',
            price: 800,
            baggage_prices: ['1 free carry-on'],
          },
        }],
      });
    }
    if (params.departure_token) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [inbound],
      });
    }
    if (params.outbound_date === checkIn) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [],
      });
    }
    return Response.json({
      search_metadata: { status: 'Success' },
      search_parameters: params,
      best_flights: [outbound],
    });
  });

  const service = new SerpApiRoundTripQuotesService(baseEnv({
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 3,
  }));
  const result = await service.search({
    origin: 'CAI', destination: 'HKT', checkIn, checkOut,
  });
  assert.equal(result.status, 'search_cap_reached');
  assert.equal(result.quote, null);
  assert.equal(result.requests, 3);
  assert.equal(providerCalls, 3);
});

test('seller terms without an included checked bag stay baggage_unverified', async (t) => {
  const checkIn = '2027-03-16';
  const checkOut = '2027-03-20';
  const outbound = {
    flights: [segment('CAI', 'HKT', '2027-03-15 22:00', '2027-03-16 10:00', 'XX100')],
    total_duration: 420,
    price: 700,
    departure_token: 'out_only',
  };
  const inboundA = {
    flights: [segment('HKT', 'CAI', '2027-03-20 17:00', '2027-03-20 23:00', 'XX200')],
    total_duration: 360,
    price: 810,
    booking_token: 'book_a',
  };
  const inboundB = {
    flights: [segment('HKT', 'CAI', '2027-03-20 18:00', '2027-03-20 23:30', 'XX201')],
    total_duration: 330,
    price: 820,
    booking_token: 'book_b',
  };
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const params = Object.fromEntries(url.searchParams);
    delete params.api_key;
    if (params.booking_token) {
      const inbound = params.booking_token === 'book_a' ? inboundA : inboundB;
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        selected_flights: [outbound, inbound],
        booking_options: [{
          together: {
            book_with: `Seller ${params.booking_token}`,
            price: inbound.price,
            baggage_prices: params.booking_token === 'book_a'
              ? ['1 free carry-on']
              : ['1st checked bag for a fee'],
          },
        }],
      });
    }
    if (params.departure_token) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [inboundA, inboundB],
      });
    }
    if (params.outbound_date === checkIn) {
      return Response.json({
        search_metadata: { status: 'Success' },
        search_parameters: params,
        best_flights: [],
      });
    }
    return Response.json({
      search_metadata: { status: 'Success' },
      search_parameters: params,
      best_flights: [outbound],
    });
  });

  const service = new SerpApiRoundTripQuotesService(baseEnv());
  const result = await service.search({
    origin: 'CAI', destination: 'HKT', checkIn, checkOut,
  });
  assert.equal(result.status, 'baggage_unverified');
  assert.equal(result.quote, null);
  assert.equal(result.requests, 5);
});

test('round-trip search stops after provider authorization or quota rejection', async (t) => {
  let status = 401;
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status }));
  const service = new SerpApiRoundTripQuotesService(baseEnv());
  const dates = { origin: 'CAI', destination: 'HKT', checkIn: '2027-03-16', checkOut: '2027-03-20' };
  for (status of [401, 403, 429]) {
    fetchMock.mock.resetCalls();
    const result = await service.search(dates);
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.equal(result.requests, 1);
    assert.equal(result.status, status === 429 ? 'quota_exhausted' : 'provider_unavailable');
  }
});

test('seller checks cover different carriers before repeating the cheapest carrier at the cap', async (t) => {
  const checkIn = '2027-03-16';
  const checkOut = '2027-03-20';
  const outbound = (date: string, carrier: string) => ({
    flights: [segment('CAI', 'HKT', date + ' 06:00', checkIn + ' 16:00', carrier + '100')],
    total_duration: 600,
    price: 800,
    departure_token: carrier,
  });
  const inbound = (carrier: string, variant: number, price: number) => ({
    flights: [segment('HKT', 'CAI', checkOut + ' 09:00', checkOut + ' 19:00', carrier + (200 + variant))],
    total_duration: 600,
    price,
    booking_token: carrier + variant,
  });
  const cheapOut = outbound(checkIn, 'G9');
  const alternativeOut = outbound('2027-03-15', 'KU');
  const firstCheap = inbound('G9', 1, 800);
  const secondCheap = inbound('G9', 2, 801);
  const alternative = inbound('KU', 1, 850);
  const sellerChecks: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const params = Object.fromEntries(url.searchParams);
    delete params.api_key;
    const metadata = { search_metadata: { status: 'Success' }, search_parameters: params };
    if (params.booking_token) {
      sellerChecks.push(params.booking_token);
      const hasBaggage = params.booking_token === 'KU1';
      const selected = hasBaggage ? alternative : params.booking_token === 'G91' ? firstCheap : secondCheap;
      return Response.json({
        ...metadata,
        selected_flights: [hasBaggage ? alternativeOut : cheapOut, selected],
        booking_options: [{ together: {
          book_with: hasBaggage ? 'Checked Bag Seller' : 'Carry-on Seller',
          price: selected.price,
          baggage_prices: hasBaggage ? ['1st checked bag up to 23 kg free'] : ['1 free carry-on'],
        } }],
      });
    }
    const options = params.departure_token === 'G9' ? [firstCheap, secondCheap]
      : params.departure_token === 'KU' ? [alternative]
      : params.outbound_date === checkIn ? [cheapOut] : [alternativeOut];
    return Response.json({ ...metadata, best_flights: options });
  });

  const service = new SerpApiRoundTripQuotesService(baseEnv({ PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 6 }));
  const result = await service.search({ origin: 'CAI', destination: 'HKT', checkIn, checkOut });
  assert.equal(result.requests, 6);
  assert.deepEqual(sellerChecks, ['G91', 'KU1']);
  assert.equal(result.status, 'observed');
  assert.equal(result.quote?.checkedBagsPerAdult, 1);
  assert.equal(result.quote?.totalMinor, 85000);
});
