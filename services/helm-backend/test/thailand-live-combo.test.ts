import { travelerPrices } from '../src/common/http/traveler-trip-pricing.interceptor.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlannerThailandLiveComboService } from '../src/modules/planner/application/planner-thailand-live-combo.service.ts';
import {
  SerpApiThailandFlightsService, THAILAND_LIVE_QUOTE_TTL_MINUTES, type ThailandFlightQuote,
} from '../src/modules/planner/application/serpapi-thailand-flights.service.ts';
import type { PlannerGenerateRequest, StayCandidate } from '../src/modules/planner/domain/types.ts';
import type {
  ExactUnitStayEvidence, ThailandComboQuoteEvidence,
} from '../src/modules/planner/domain/thailand-combo-quote-evidence.ts';
import { exactUnitQuoteDigest, exactUnitQuoteKey } from '../src/modules/planner/domain/quotes/exact-unit-quote.ts';
import { loadEnv } from '../src/infrastructure/config/env.ts';

const raw: PlannerGenerateRequest = {
  destination: 'bangkok', dateMode: 'exact', checkIn: '2027-03-16', checkOut: '2027-03-22',
  departureAirportCode: 'CAI', adults: 2, budgetCurrency: 'USD', budgetKind: 'hard_cap',
  budgetAmountMinor: 100_000, interests: ['food', 'nature'],
  segments: [{ destination: 'bangkok', nights: 2 }, { destination: 'phuket', nights: 4 }],
};

const TRANSFER_IDS: Record<string, string> = {
  airport_to_hotel: '00000000-0000-4000-8000-0000000000a1',
  hotel_to_airport: '00000000-0000-4000-8000-0000000000a2',
};
const RATE_IDS = { tour: '00000000-0000-4000-8000-0000000000b1', museum: '00000000-0000-4000-8000-0000000000b2' };

function staying(id: string, city: string): StayCandidate {
  return {
    placeId: id, placeSlug: id, placeNameEn: id, destinationId: city,
    areaId: city, areaSlug: city, unitId: id, unitSlug: id, unitKind: 'room',
    maxOccupancy: 2, maxAdults: 2, maxChildren: 0, offerId: null, offerAvailability: 'available',
    tags: [], ratingValue: null, isFeatured: false, checkInTime: '15:00', checkOutTime: '11:00',
    dietaryOptions: [], suitableFor: [], accessibilityFacts: [], safetyFacts: [],
    minAgeYears: null, ageFactKnown: false, accessibilityFactKnown: false, safetyFactKnown: false,
    dietaryFactKnown: false,
  };
}

const EXACT_KEY = exactUnitQuoteKey({
  supplier: 'mock', supplierPropertyRef: 'HTL-BKK', supplierUnitRef: 'DLX-KING', supplierRatePlanRef: 'flex-breakfast',
  checkIn: '2027-03-16', checkOut: '2027-03-18', adults: 2, childAges: [],
});
const MAPPING_IDS = {
  property: '00000000-0000-4000-8000-000000000001', unit: '00000000-0000-4000-8000-000000000002',
  ratePlan: '00000000-0000-4000-8000-000000000003',
};
const TERMS = { board: 'breakfast', cancellation: 'free until 2027-03-13', payment: 'pay at booking' };
const exactQuote = (overrides: Record<string, unknown> = {}) => ({
  contract: 'helm.exact-unit-quote.v2', status: 'priced', quoteSource: 'supplier_rates', supplier: 'mock',
  supplierQuoteRef: 'Q-1', supplierPropertyRef: 'HTL-BKK', supplierUnitRef: 'DLX-KING',
  supplierRatePlanRef: 'flex-breakfast', checkIn: '2027-03-16', checkOut: '2027-03-18', adults: 2, children: 0,
  childAges: [], units: 1, currency: 'USD', totalMinor: 21_000, mandatoryFeeCompleteness: 'complete', terms: TERMS,
  observedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(), ...overrides,
});

function fixture({
  missingBag = false, missingBangkok = false, noActivity = false, quotaExhausted = false,
  hotelCap = 8, unschedulable = [] as string[], paidActivityHotel = null as string | null, staleQuote = false, localAi = false, returnMinutes = 720,
  exactUnits = false, unitQuote = null as Record<string, unknown> | null, paymentProvider = 'mock',
} = {}) {
  const requests: string[] = [];
  const places = {
    bangkok: [{ ...staying('bkk-base', 'bangkok'), offerId: 'offer-bkk-base' },
      staying('bkk-upgrade', 'bangkok'), staying('outside', 'bangkok')],
    phuket: [staying('hkt-base', 'phuket')],
  };
  const slots: Record<string, [string, string, number]> = {
    'CAI-BKK': ['2027-03-15 19:00', '2027-03-16 09:00', 1100],
    'BKK-HKT': ['2027-03-18 13:00', '2027-03-18 14:20', 80],
    'HKT-CAI': ['2027-03-22 15:30', '2027-03-22 17:30', returnMinutes],
  };
  const dependencies = [
    {
      generate: async (request: PlannerGenerateRequest, _hooks: unknown, options: {
        comboSegment: { unitId: string; paidActivities: number; experienceId?: string };
      }) => {
        const id = options.comboSegment.unitId;
        const experienceId = options.comboSegment.experienceId ?? request.destination + '-tour';
        const museum = experienceId === 'museum';
        requests.push('plan:' + id);
        if (unschedulable.includes(id)) return { outcome: 'no_match' };
        const activity = Boolean(options.comboSegment.paidActivities) && !noActivity &&
          (paidActivityHotel == null || id === paidActivityHotel);
        return {
          outcome: 'validated_complete',
          selected: { destinationId: request.destination, placeId: id, accommodationUnitId: id,
            experiences: activity ? [{ experienceId, offerId: 'rate',
              placeId: 'tour', serviceDate: request.checkIn }] : [] },
          schedule: activity ? [{ dayNumber: 2, role: 'experience', startLocal: '12:00', endLocal: '14:00',
            durationMinutes: 120, experienceId, offerId: 'rate', label: museum ? 'Bangkok National Museum' : 'Market tour' }] : [],
          estimate: { commercialSettingsId: 'settings',
            normalizedInputs: { stay: {}, nights: [], experiences: [] }, selectedInventory: {},
            lineItems: activity ? [{ key: 'experience.' + experienceId + '.adult', kind: 'experience',
              label: museum ? 'Bangkok National Museum' : 'Market tour', currency: 'USD', sourceCurrency: 'USD',
              sourceAmount: museum ? '20' : '100', rateVersionRef: museum ? RATE_IDS.museum : RATE_IDS.tour,
              totalMinor: museum ? 2000 : 10_000 }] : [],
          },
        };
      },
    },
    {
      resolveDestinationIdBySlug: async (city: string) => city,
      listEligibleStayCandidates: async (city: keyof typeof places) => places[city],
      listEligibleExperienceCandidates: async () => [{ experienceSlug: 'bangkok-national-museum', experienceId: 'museum' }],
      listAirportAreaTransferRates: async () => ['airport_to_hotel', 'hotel_to_airport'].map((direction) => ({
        direction, totalMinor: 3000, currency: 'USD', driveMinutes: 35, areaRateId: TRANSFER_IDS[direction],
      })),
      listExactUnitBindings: async (ids: string[]) => ids.includes('bkk-base') ? [{
        placeId: 'bkk-base', unitId: 'bkk-base', offerId: 'offer-bkk-base', unitName: 'Deluxe King Room',
        supplier: 'mock', supplierPropertyRef: 'HTL-BKK', supplierUnitRef: 'DLX-KING',
        supplierRatePlanRef: 'flex-breakfast', mappingIds: MAPPING_IDS,
      }] : [],
    },
    { getFxReference: async () => localAi ? { rate: '0.03' } : null },
    {
      search: async (leg: { from: string; to: string }) => {
        const key = leg.from + '-' + leg.to;
        requests.push('flight:' + key);
        const [departureLocal, arrivalLocal, durationMinutes] = slots[key]!;
        const observedAt = new Date(Date.now() - (staleQuote ? 9.5 * 60_000 : 0)).toISOString();
        if (quotaExhausted && key === 'BKK-HKT') {
          return { checked: [], providerAvailable: true, quotaExhausted: true };
        }
        const quote: ThailandFlightQuote = {
          currency: 'USD', seller: 'Seller', totalMinor: 10_000, observedAt,
          baggageEvidence: missingBag && leg.from === 'BKK' ? null : '2 free checked bags',
          durationMinutes, flights: [{ ...leg, departureLocal, arrivalLocal, flightNumber: 'XY 123' }],
        };
        return { checked: key === 'CAI-BKK' ? [
          quote, { ...quote, totalMinor: 14_000, durationMinutes: 1000,
            flights: [{ ...quote.flights[0]!, flightNumber: 'XY 456' }] },
        ] : [quote], providerAvailable: true };
      },
    },
    {
      maxHotels: hotelCap,
      loadMappings: async () => Object.fromEntries(
        (missingBangkok ? ['hkt-base'] : ['bkk-base', 'bkk-upgrade', 'hkt-base'])
          .map((id) => [id, { name: id, token: 'token-' + id, market: 'us', mode: 'hotel' }]),
      ),
      isSupportedParty: () => true,
      search: async (dates: { checkIn: string; checkOut: string }, id: string) => {
        requests.push('hotel:' + id + ':' + dates.checkIn + ':' + dates.checkOut);
        const prices: Record<string, number> = { 'bkk-base': 20_000, 'bkk-upgrade': 30_000, 'hkt-base': 18_000 };
        return { cheapestChecked: { ...dates, placeId: id, hotelName: id, totalMinor: prices[id],
          observedAt: new Date().toISOString(),
          currency: 'USD', status: 'priced', supplierConfirmationRequired: true } };
      },
    },
    { PLANNER_LIVE_SEARCH_DEADLINE_MS: 45_000, PLANNER_THAILAND_LOCAL_AI_MODEL: localAi ? 'test-model' : undefined,
      PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: exactUnits ? 'true' : 'false', PAYMENT_PROVIDER: paymentProvider },
    { getFreshEvidence: async (key: string) => key === EXACT_KEY ? unitQuote : null },
  ] as unknown as ConstructorParameters<typeof PlannerThailandLiveComboService>;
  return { service: new PlannerThailandLiveComboService(...dependencies), requests };
}

test('live combo prices three flights first, reserves four transfers and a paid activity, and compares the full totals', async () => {
  const { service, requests } = fixture();
  const plan = await service.assemble(raw);
  assert.deepEqual(requests.slice(0, 3), ['flight:CAI-BKK', 'flight:BKK-HKT', 'flight:HKT-CAI']);
  assert.ok(!requests.some((r) => r.startsWith('hotel:outside')));
  assert.ok(requests.includes('hotel:bkk-base:2027-03-16:2027-03-18'));
  assert.ok(requests.includes('hotel:hkt-base:2027-03-18:2027-03-22'));
  assert.equal(plan.outcome, 'validated_complete');
  assert.equal(plan.liveBudgetVerified, true);
  assert.equal(plan.syntheticPricing, false);
  assert.equal((plan.estimate?.totals as { groupTotalMinor: number }).groupTotalMinor, 90_000);
  assert.equal(plan.combo.live?.hotelUpgrade?.differenceMinor, 10_000);
  assert.equal(plan.combo.live?.flightUpgrade?.differenceMinor, 4_000);
  assert.ok(plan.schedule?.some((stop) => stop.dayNumber === 3 && stop.label.includes('Bangkok → Phuket')));
  const lines = plan.estimate?.lineItems as { key: string }[];
  assert.equal(lines.filter((line) => line.key.startsWith('live-transfer')).length, 4);
});

test('the chosen trip keeps supplier evidence for each fare, stay, transfer, and activity rate', async () => {
  const { service } = fixture();
  const plan = await service.assemble(raw);
  const evidence = (plan.estimate?.selectedInventory as { comboQuoteEvidence: ThailandComboQuoteEvidence })
    .comboQuoteEvidence;
  assert.equal(evidence.version, 1);
  assert.equal(evidence.expiresAt, plan.estimate?.quoteExpiresAt);
  assert.deepEqual(evidence.flights.map(({ evidenceKey, totalMinor, seller, baggageEvidence }) =>
    [evidenceKey.split('|')[0], totalMinor, seller, baggageEvidence]), [
    ['thailand-oneway-v3', 10_000, 'Seller', '2 free checked bags'],
    ['thailand-oneway-v3', 10_000, 'Seller', '2 free checked bags'],
    ['thailand-oneway-v3', 10_000, 'Seller', '2 free checked bags'],
  ]);
  assert.equal(JSON.parse(evidence.flights[1]!.evidenceKey.slice('thailand-oneway-v3|'.length)).to, 'HKT');
  assert.deepEqual(evidence.flights[0]!.flights.map(({ flightNumber }) => flightNumber), ['XY 123']);
  assert.deepEqual(evidence.hotels.map(({ placeId, checkIn, checkOut, totalMinor, currency, propertyToken }) =>
    [placeId, checkIn, checkOut, totalMinor, currency, propertyToken]), [
    ['bkk-base', '2027-03-16', '2027-03-18', 20_000, 'USD', 'token-bkk-base'],
    ['hkt-base', '2027-03-18', '2027-03-22', 18_000, 'USD', 'token-hkt-base'],
  ]);
  assert.deepEqual(evidence.hotels[0]!.evidenceKeys, [
    'hotel|bkk-base|2027-03-16|2027-03-18|a2|c0|USD|token-bkk-base', 'hotel|bkk-base|2027-03-16|2027-03-18|a2|c0|USD',
  ]);
  assert.ok(evidence.hotels.every(({ expiresAt }) => Date.parse(expiresAt) > Date.now()));
  assert.deepEqual((plan.estimate as { hotels: Array<{ name: string; room: string }> }).hotels
    .map(({ name, room }) => [name, room]), [['bkk-base', 'Room for 2 adults'], ['hkt-base', 'Room for 2 adults']]);
  assert.deepEqual(evidence.transfers.map(({ areaRateId, totalMinor }) => [areaRateId, totalMinor]), [
    [TRANSFER_IDS.airport_to_hotel, 3000], [TRANSFER_IDS.hotel_to_airport, 3000],
    [TRANSFER_IDS.airport_to_hotel, 3000], [TRANSFER_IDS.hotel_to_airport, 3000],
  ]);
  const lines = plan.estimate?.lineItems as { key: string; rateVersionRef: string | null }[];
  assert.deepEqual(evidence.activities.map(({ lineKey, rateVersionId, amount }) => [lineKey, rateVersionId, amount]),
    lines.filter((line) => line.key.includes('-experience.'))
      .map((line) => [line.key, line.rateVersionRef, '100']));
  assert.ok(evidence.activities.length > 0);
  assert.ok(evidence.activities.every(({ serviceDate }) => /^2027-03-\d\d$/.test(serviceDate)));
});

test('domestic checked baggage is required and observed prices remain diagnostic', async () => {
  const { service } = fixture({ missingBag: true });
  const plan = await service.assemble(raw);
  assert.equal(plan.outcome, 'no_match');
  assert.equal(plan.estimate, null);
  assert.equal(plan.combo.live?.legs[1]?.observed?.totalMinor, 10_000);
  assert.equal(plan.combo.live?.legs[1]?.verified, null);
  assert.ok(plan.combo.live?.legs[0]?.verified);
  const exhausted = await fixture({ quotaExhausted: true }).service.assemble(raw);
  assert.equal(exhausted.blockingConstraints[0]?.code, 'thailand_live_flight_quota_exhausted');
  assert.equal(plan.blockingConstraints[0]?.code, 'thailand_live_flights_unverified');
});

test('budget cannot pass without both mapped city stays and a scheduled paid activity', async () => {
  const { service: missingCity } = fixture({ missingBangkok: true });
  const city = await missingCity.assemble(raw);
  assert.equal(city.outcome, 'no_match');
  assert.ok(city.blockingConstraints.some(({ code }) => code === 'thailand_live_stays_incomplete'));
  const { service: noActivity } = fixture({ noActivity: true });
  const incomplete = await noActivity.assemble(raw);
  assert.equal(incomplete.outcome, 'no_match');
  assert.ok(incomplete.blockingConstraints.some(({ code }) => code === 'thailand_live_costs_incomplete'));
  const { service } = fixture();
  const tooExpensive = await service.assemble({ ...raw, budgetAmountMinor: 89_999 });
  assert.equal(tooExpensive.outcome, 'no_match');
  assert.ok(tooExpensive.blockingConstraints.some(({ code }) => code === 'thailand_live_budget_exceeded'));
});

test('the quote cap skips unschedulable stays and keeps a hotel with a priced activity', async () => {
  const skipped = fixture({ hotelCap: 1, unschedulable: ['bkk-base'] });
  const plan = await skipped.service.assemble(raw);
  assert.equal(plan.outcome, 'validated_complete');
  assert.ok(!skipped.requests.some((request) => request.startsWith('hotel:bkk-base:')));
  assert.ok(skipped.requests.some((request) => request.startsWith('hotel:bkk-upgrade:')));

  const withActivity = fixture({ hotelCap: 1, paidActivityHotel: 'bkk-upgrade' });
  const paid = await withActivity.service.assemble(raw);
  assert.equal(paid.outcome, 'validated_complete');
  assert.equal(paid.selected?.placeId, 'bkk-upgrade');
  assert.ok(!withActivity.requests.some((request) => request.startsWith('hotel:bkk-base:')));
});

test('a live quote about to expire cannot be used to prepare checkout', async () => {
  const { service } = fixture({ staleQuote: true });
  const plan = await service.assemble(raw);
  assert.equal(plan.outcome, 'no_match');
  assert.equal(plan.combo.live?.status, 'incomplete');
  assert.equal(plan.estimate, null);
  assert.ok(plan.blockingConstraints.some(({ code }) => code === 'thailand_live_quote_expired'));
});

test('selected hotel and flight upgrades reassemble a complete trip and enforce the same cap', async () => {
  const { service } = fixture();
  const hotel = await service.assemble({ ...raw, thailandComboChoice: 'hotel_upgrade' });
  assert.equal(hotel.selected?.placeId, 'bkk-upgrade');
  assert.equal((hotel.estimate?.totals as { groupTotalMinor: number }).groupTotalMinor, 100_000);
  const flights = await service.assemble({ ...raw, thailandComboChoice: 'flight_upgrade' });
  assert.equal((flights.estimate?.totals as { groupTotalMinor: number }).groupTotalMinor, 94_000);
  assert.ok(flights.alternateOptions?.some((option) => option.selectionKey === 'thailand:base'));
  assert.equal(flights.combo.live?.legs[0]?.verified?.flights[0]?.flightNumber, 'XY 456');
  assert.equal(flights.combo.live?.legs[0]?.verified?.totalMinor, 14_000);
  const noFastUpgrade = await service.assemble({ ...raw, budgetAmountMinor: 93_999 });
  assert.equal(noFastUpgrade.outcome, 'validated_complete');
  assert.equal(noFastUpgrade.combo.live?.flightUpgrade, null);
  assert.ok(noFastUpgrade.limitations.some(({ code }) => code === 'thailand_flight_upgrade_unavailable'));
  await assert.rejects(
    service.assemble({ ...raw, budgetAmountMinor: 99_999, thailandComboChoice: 'hotel_upgrade' }),
    { code: 'CONFLICT', detail: /no longer available/ },
  );
});

test('local AI suggests the museum from priced, scheduled, baggage-verified options and excludes personal transport from the booked total', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    const body = JSON.parse(String(init.body));
    assert.equal(body.think, false);
    assert.deepEqual(body.options, { temperature: 0, num_predict: 32 });
    const input = JSON.parse(body.messages[1].content);
    assert.ok(input.candidates.every((candidate: { totalMinor: number }) => candidate.totalMinor <= 100_000));
    assert.ok(input.candidates[0].activities.includes('Bangkok National Museum'));
    return new Response(JSON.stringify({ message: { content: '{"candidateIndex":0}' } }), { status: 200 });
  });
  const plan = await fixture({ localAi: true }).service.assemble(raw);
  assert.equal(plan.outcome, 'validated_complete');
  assert.equal(plan.aiProviderCalls, 1);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(plan.selectionReason?.includes('National Museum saves USD 80.00'));
  const lines = plan.estimate?.lineItems as { key: string; totalMinor: number }[];
  assert.ok(!lines.some((line) => line.key === 'live-activity-transport-bangkok-museum'));
  assert.ok(plan.combo.live?.legs.every(({ verified }) => verified && verified.durationMinutes <= 1320));
});

test('invalid model output leaves the same deterministic museum option and total intact', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ message: { content: '{"candidateIndex":999,"totalMinor":1}' } })));
  const plan = await fixture({ localAi: true }).service.assemble(raw);
  assert.equal(plan.outcome, 'validated_complete');
  assert.equal(plan.aiProviderCalls, 1);
  assert.ok(plan.selectionReason?.startsWith('Lowest total within budget'));
  assert.equal((plan.estimate?.totals as { groupTotalMinor: number }).groupTotalMinor, 82_000);
});


test('the live combo accepts a 22-hour leg and excludes longer legs', async () => {
  const eligible = await fixture({ returnMinutes: 1320 }).service.assemble(raw);
  assert.equal(eligible.liveBudgetVerified, true);
  assert.equal(eligible.combo.live?.legs[2]?.verified?.durationMinutes, 1320);
  const tooLong = await fixture({ returnMinutes: 1321 }).service.assemble(raw);
  assert.equal(tooLong.outcome, 'no_match');
  assert.equal(tooLong.combo.live?.legs[2]?.verified, null);
});

test('Cairo via Sharjah applies Air Arabia’s allowance to direct seller fares without conflicting baggage terms', async (t) => {
  const legs = [
    { departure_airport: { id: 'HKT', time: '2027-03-22 08:00' },
      arrival_airport: { id: 'SHJ', time: '2027-03-22 11:30' }, flight_number: 'G9 700' },
    { departure_airport: { id: 'SHJ', time: '2027-03-22 13:00' },
      arrival_airport: { id: 'CAI', time: '2027-03-22 22:05' }, flight_number: 'G9 620' },
  ];
  const selected = { flights: legs, total_duration: 720, price: 530, booking_token: 'air-arabia' };
  const direct = { book_with: 'Air Arabia', option_title: 'Basic', price: 540 };
  t.mock.method(globalThis, 'fetch', async (url: URL) => Response.json({
    search_metadata: { status: 'Success' },
    search_parameters: { currency: 'USD', adults: 2 },
    best_flights: url.searchParams.has('booking_token') ? [] : [selected],
    selected_flights: [selected],
    booking_options: [
      direct,
      { ...direct, option_title: 'Value', price: 570 },
      { ...direct, book_with: 'Online agent', price: 500 },
      { ...direct, option_title: undefined, price: 510, baggage_prices: ['1 free carry-on'] },
      { ...direct, price: 520, baggage_prices: ['1st checked bag: $40'] },
      { ...direct, price: 525, baggage_prices: ['No checked baggage'] },
    ].map((together) => ({ together })),
  }));
  const directQuote = {
    sourceUrl: 'https://reservations.airarabia.com/service-app/ibe/reservation.html',
    observedAt: new Date().toISOString(), adults: 2, currency: 'USD', totalMinor: 53_000,
    fareName: 'Basic + two checked bags', checkedBagsPerAdult: 1,
    flights: legs.map((segment) => ({
      from: segment.departure_airport.id, to: segment.arrival_airport.id,
      departureLocal: segment.departure_airport.time, arrivalLocal: segment.arrival_airport.time,
      flightNumber: segment.flight_number,
    })),
  };
  const deps = [
    { SERPAPI_KEY: 'fixture', PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 2,
      PLANNER_AIR_ARABIA_VERIFIED_ONE_WAY_FARES_JSON: JSON.stringify([
        directQuote,
        { ...directQuote, totalMinor: 40_000, observedAt: '2020-01-01T00:00:00.000Z' },
        { ...directQuote, totalMinor: 42_000, flights: [{ ...directQuote.flights[0]!, flightNumber: 'G9 701' }, directQuote.flights[1]!] },
      ]) },

    { getFreshEvidence: async () => null, reserveCapacity: async () => ({}),
      consumeReservation: async () => {}, putEvidence: async () => {} },
  ] as unknown as ConstructorParameters<typeof SerpApiThailandFlightsService>;
  const result = await new SerpApiThailandFlightsService(...deps).search(
    { from: 'HKT', to: 'CAI', departures: ['2027-03-22'] }, Date.now() + 10_000,
  );
  assert.deepEqual(result.checked.filter(({ baggageEvidence }) => baggageEvidence).map(({ totalMinor }) => totalMinor),
    [53_000, 54_000, 57_000, 51_000]);
  assert.match(result.checked[0]?.baggageEvidence ?? '', /booking quote/);
  assert.match(result.checked[1]?.baggageEvidence ?? '', /Basic.*one checked bag per adult/);
});


test('paid activity add and removal keep the same two hotels and enforce the trip cap', async () => {
  const { service } = fixture();
  const base = await service.assemble(raw);
  const add = base.alternateOptions?.find(({ selectionKey }) => selectionKey === 'thailand:activity_add');
  assert.equal(add?.totalMinor, 100_000);
  const updated = await service.assemble({ ...raw, thailandComboChoice: 'activity_add' });
  assert.deepEqual(updated.estimate?.hotels, base.estimate?.hotels);
  assert.equal(updated.selected?.experiences.length, 2);
  const remove = updated.alternateOptions?.find(({ selectionKey }) => selectionKey === 'thailand:base');
  assert.equal(remove?.totalMinor, 90_000);
  assert.deepEqual((await service.assemble({ ...raw, thailandComboChoice: 'base' })).selected,
    base.selected);
  await assert.rejects(service.assemble({
    ...raw, budgetAmountMinor: 99_999, thailandComboChoice: 'activity_add',
  }), { code: 'CONFLICT' });
});

type Hotels = Array<{ name: string; room: string }>;
const evidenceOf = (plan: Awaited<ReturnType<PlannerThailandLiveComboService['assemble']>>) =>
  (plan.estimate?.selectedInventory as { comboQuoteEvidence: ThailandComboQuoteEvidence }).comboQuoteEvidence;

test('exact room stays are off unless explicitly enabled', () => {
  const env = loadEnv({ NODE_ENV: 'test', SUPABASE_JWT_SECRET: 'test-only-helm-jwt-secret-min-32-chars!!' });
  assert.equal(env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED, 'false');
});

test('a stored exact room quote prices the stay, names the unit, and binds it to the trip evidence', async () => {
  const { service, requests } = fixture({ exactUnits: true, unitQuote: exactQuote() });
  const plan = await service.assemble(raw);
  assert.equal(plan.outcome, 'validated_complete');
  assert.ok(!requests.some((request) => request.startsWith('hotel:bkk-base')));
  assert.equal((plan.estimate?.totals as { groupTotalMinor: number }).groupTotalMinor, 91_000);
  assert.deepEqual((plan.estimate as unknown as { hotels: Hotels }).hotels.map(({ name, room }) => [name, room]),
    [['bkk-base', 'Deluxe King Room'], ['hkt-base', 'Room for 2 adults']]);
  const evidence = evidenceOf(plan);
  assert.deepEqual(evidence.payable, { currency: 'USD', totalMinor: 91_000 });
  const stored = evidence.hotels[0] as ExactUnitStayEvidence;
  assert.deepEqual(stored, {
    basis: 'exact_unit', evidenceKey: EXACT_KEY, placeId: 'bkk-base', unitId: 'bkk-base', offerId: 'offer-bkk-base',
    mappingIds: MAPPING_IDS, quote: { ...exactQuote(), observedAt: stored.quote.observedAt, expiresAt: stored.quote.expiresAt },
    quoteSha256: exactUnitQuoteDigest(stored.quote), expiresAt: stored.expiresAt,
  });
  // A live supplier rate is payable for the live quote window, even when the supplier allows longer.
  assert.equal(Date.parse(stored.expiresAt), Date.parse(stored.quote.observedAt) + THAILAND_LIVE_QUOTE_TTL_MINUTES * 60_000);
  assert.equal((evidence.hotels[1] as { propertyToken: string }).propertyToken, 'token-hkt-base');
  const hotelLine = (plan.estimate?.lineItems as Array<{ key: string; label: string }>)
    .find(({ key }) => key === 'live-hotel-bangkok');
  assert.equal(hotelLine?.label, 'bkk-base · Deluxe King Room');
});

test('a written supplier quote for this stay is payable until its own expiry, not a live observation window', async () => {
  const expiresAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const { service, requests } = fixture({ exactUnits: true, unitQuote: exactQuote({
    quoteSource: 'written_quote', supplierQuoteRef: 'email-2027-03-01',
    observedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), expiresAt,
  }) });
  const plan = await service.assemble(raw);
  assert.equal(plan.outcome, 'validated_complete');
  assert.ok(!requests.some((request) => request.startsWith('hotel:bkk-base')));
  const stored = evidenceOf(plan).hotels[0] as ExactUnitStayEvidence;
  assert.equal(stored.quote.quoteSource, 'written_quote');
  assert.equal(stored.expiresAt, expiresAt);
  // The trip itself still expires with its live flight fares.
  assert.ok(Date.parse(evidenceOf(plan).expiresAt) < Date.parse(expiresAt));
});

test('without a matching exact quote the stay stays property-level and never names a catalog room', async () => {
  const variants: Array<[string, Parameters<typeof fixture>[0]]> = [
    ['flag off', { exactUnits: false, unitQuote: exactQuote() }],
    ['property-level evidence only', { exactUnits: true, unitQuote: null }],
    ['another room at the same price', { exactUnits: true, unitQuote: exactQuote({ supplierUnitRef: 'DLX-TWIN' }) }],
    ['another rate plan', { exactUnits: true, unitQuote: exactQuote({ supplierRatePlanRef: 'non-refundable' }) }],
    ['other dates', { exactUnits: true, unitQuote: exactQuote({ checkOut: '2027-03-19' }) }],
    ['stale quote', { exactUnits: true, unitQuote: exactQuote({ observedAt: new Date(Date.now() - 20 * 60_000).toISOString() }) }],
    ['mock supplier without mock payments', { exactUnits: true, unitQuote: exactQuote(), paymentProvider: 'live' }],
    ['unknown mandatory fees', { exactUnits: true, unitQuote: exactQuote({ mandatoryFeeCompleteness: 'unknown' }) }],
    ['incomplete mandatory fees', { exactUnits: true, unitQuote: exactQuote({ mandatoryFeeCompleteness: 'incomplete' }) }],
    ['supplier quote expiring before checkout', { exactUnits: true,
      unitQuote: exactQuote({ expiresAt: new Date(Date.now() + 60_000).toISOString() }) }],
    ['written quote past its own expiry', { exactUnits: true, unitQuote: exactQuote({ quoteSource: 'written_quote',
      observedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), expiresAt: new Date(Date.now() - 60_000).toISOString() }) }],
    ['a currency the trip cannot convert', { exactUnits: true, unitQuote: exactQuote({ currency: 'IDR', totalMinor: 3_000_000 }) }],
    ['a quote for another party', { exactUnits: true, unitQuote: exactQuote({ children: 1, childAges: [8] }) }],
    ['the earlier contract without fees or expiry', { exactUnits: true, unitQuote: {
      status: 'priced', supplier: 'mock', placeId: 'bkk-base', supplierUnitRef: 'DLX-KING',
      supplierRatePlanRef: 'flex-breakfast', checkIn: '2027-03-16', checkOut: '2027-03-18', adults: 2, children: 0,
      currency: 'USD', totalMinor: 21_000, observedAt: new Date().toISOString(), terms: TERMS } }],
  ];
  for (const [name, options] of variants) {
    const { service, requests } = fixture(options);
    const plan = await service.assemble(raw);
    assert.ok(requests.includes('hotel:bkk-base:2027-03-16:2027-03-18'), name);
    assert.deepEqual((plan.estimate as unknown as { hotels: Hotels }).hotels.map(({ room }) => room),
      ['Room for 2 adults', 'Room for 2 adults'], name);
    assert.ok(evidenceOf(plan).hotels.every((hotel) => !('basis' in hotel)), name);
    assert.equal((plan.estimate?.totals as { groupTotalMinor: number }).groupTotalMinor, 90_000, name);
  }
});

test('traveler price projection keeps totals and activity prices while preserving staff costs', () => {
  const lineItems = [
    { key: 'live-flight-0', kind: 'transport', totalMinor: 123, currency: 'EGP' },
    { key: 'experience.museum', kind: 'experience', totalMinor: 555, currency: 'EGP' },
    { key: 'live-hotel-bangkok', kind: 'accommodation_night', totalMinor: 456, currency: 'EGP' },
  ];
  const response = {
    estimate: { lineItems, totals: { groupTotalMinor: 1134 } },
    hotelObservation: { hotelName: 'Hotel', amountMinor: 456 },
    flightObservation: { quote: { seller: 'Air Arabia', totalMinor: 123 } },
    transferReferences: [{ totalMinor: 200, direction: 'airport_to_hotel' }],
    frozenPreview: { priceLines: lineItems },
  };
  assert.deepEqual(travelerPrices(response), {
    estimate: { lineItems: [lineItems[1]], totals: { groupTotalMinor: 1134 } },
    hotelObservation: { hotelName: 'Hotel' },
    flightObservation: { quote: { seller: 'Air Arabia' } },
    transferReferences: [{ direction: 'airport_to_hotel' }],
    frozenPreview: { priceLines: [lineItems[1]] },
  });
  assert.equal(response.frozenPreview.priceLines.length, 3);
});
