import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDays,
  THAILAND_COMBO_MOCK_MOVE_LABEL,
  THAILAND_COMBO_MOCK_RETURN_LABEL,
  domesticMoveLimitation,
  segmentToPlannerRequest,
  validateThailandComboSegments,
} from '../src/modules/planner/domain/thailand-combo.ts';
import {
  ALL_IN_DOMESTIC_BKK_HKT,
  lookupOpenJawFlightQuotes,
} from '../src/modules/planner/domain/quotes/mock-all-in-quotes.v1.ts';
import { composeThailandComboAllInEstimate } from '../src/modules/planner/domain/quotes/compose-thailand-combo-estimate.ts';
import { thailandComboTripModeItinerary } from '../src/modules/bookings/domain/thailand-combo-trip-mode.ts';
import { thailandComboFlightLegs } from '../src/modules/bookings/domain/thailand-combo-flight-legs.ts';
import type { PlannerGenerateRequest } from '../src/modules/planner/domain/types.ts';
import type { FxReferenceView } from '../src/modules/pricing/domain/estimate-types.ts';
import {
  PlannerDraftsService,
  type PhuketPlannerConstraintsV1,
} from '../src/modules/planner/application/planner-drafts.service.ts';
import type { PlannerDraftRow } from '../src/modules/planner/infrastructure/planner-drafts.repository.ts';

test('only saved synthetic Thailand combos can omit a quote expiry', async () => {
  const start = '2027-03-16';
  const end = '2027-03-22';
  const draft: PlannerDraftRow = {
    id: 'combo-draft',
    title: 'Thailand trip',
    destinationId: 'phuket',
    constraints: { thailandCombo: { kind: 'thailand_combo_v1' } },
    planVersion: 1,
    plannerSource: 'phuket_deterministic',
    estimateSnapshotId: null,
    selectedCheckIn: start,
    selectedCheckOut: end,
    plannerVersions: null,
    createdAt: start,
    updatedAt: start,
  };
  const content: PhuketPlannerConstraintsV1 = {
    kind: 'phuket_planner_v1',
    version: 1,
    mode: 'deterministic',
    saveFingerprint: 'combo',
    selectedCheckIn: start,
    selectedCheckOut: end,
    nights: 6,
    request: { destination: 'bangkok', adults: 2 },
    schedule: [],
    selected: {
      destinationId: 'phuket',
      placeId: 'phuket-place',
      accommodationUnitId: 'phuket-unit',
      experiences: [],
    },
    limitations: [],
    estimateSummary: { syntheticPricing: true },
    plannerVersions: {},
    answers: {},
  };
  const service = PlannerDraftsService.prototype;
  const withQuoteExpiry = (quoteExpiresAt: string): PlannerDraftRow => ({
    ...draft,
    constraints: { thailandCombo: { kind: 'thailand_combo_v1', quoteExpiresAt } },
  });
  const liveContent = { ...content, estimateSummary: { syntheticPricing: false } };

  assert.equal(await service.computeRefreshNeeded(draft, content), false);
  assert.equal(await service.computeRefreshNeeded(draft, liveContent), true);
  assert.equal(await service.computeRefreshNeeded(withQuoteExpiry('invalid'), content), true);
  assert.equal(await service.computeRefreshNeeded(
    withQuoteExpiry(new Date(Date.now() + 30_000).toISOString()), liveContent,
  ), true);
  assert.equal(await service.computeRefreshNeeded(
    withQuoteExpiry(new Date(Date.now() + 300_000).toISOString()), liveContent,
  ), false);
});

test('flagship flight legs stay separate and follow booked inclusions', () => {
  const itinerary = {
    answers: { departureAirportCode: 'CAI', budgetInclusions: ['stays', 'flights', 'transfers'] },
  };
  assert.deepEqual(
    thailandComboFlightLegs(itinerary, ['stays', 'flights', 'transfers']).map((leg) => [
      leg.key, leg.kind, leg.departureAirport, leg.arrivalAirport,
    ]),
    [
      ['combo-flight-outbound', 'flights', 'CAI', 'BKK'],
      ['combo-flight-domestic', 'domestic_flights', 'BKK', 'HKT'],
      ['combo-flight-return', 'flights', 'HKT', 'CAI'],
    ],
  );
  assert.deepEqual(thailandComboFlightLegs(itinerary, ['stays', 'transfers']), []);
});

test('validateThailandComboSegments forces bangkok then phuket', () => {
  assert.throws(
    () =>
      validateThailandComboSegments([
        { destination: 'phuket', nights: 2 },
        { destination: 'bangkok', nights: 2 },
      ]),
    (err: unknown) => /bangkok then phuket/i.test(String((err as { detail?: string }).detail ?? err)),
  );

  const ok = validateThailandComboSegments([
    { destination: 'bangkok', nights: 2, stayAreaSlug: 'sukhumvit' },
    { destination: 'phuket', nights: 3, stayAreaSlug: 'patong' },
  ]);
  assert.equal(ok.totalNights, 5);
  assert.equal(ok.segments[0]?.destination, 'bangkok');
  assert.equal(ok.segments[1]?.destination, 'phuket');
  assert.ok(ok.limitations.some((l) => l.code === 'thailand_combo_bkk_then_hkt'));
});

test('segmentToPlannerRequest strips flights/transfers and forces exact dates', () => {
  const raw = {
    destination: 'bangkok',
    dateMode: 'flexible_nights',
    nights: 4,
    adults: 2,
    checkIn: '2026-08-10',
    checkOut: '2026-08-14',
    departureAirportCode: 'CAI',
    budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
    segments: [
      { destination: 'bangkok', nights: 2 },
      { destination: 'phuket', nights: 2 },
    ],
  } as PlannerGenerateRequest;

  const combo = validateThailandComboSegments(raw.segments);
  const bangkok = segmentToPlannerRequest(raw, combo.segments[0]!, '2026-08-10');
  assert.equal(bangkok.destination, 'bangkok');
  assert.equal(bangkok.dateMode, 'exact');
  assert.equal(bangkok.checkIn, '2026-08-10');
  assert.equal(bangkok.checkOut, '2026-08-12');
  assert.equal(bangkok.nights, 2);
  assert.equal(bangkok.segments, undefined);
  assert.deepEqual(bangkok.budgetInclusions, ['stays', 'activities']);
  assert.ok(!bangkok.budgetInclusions?.includes('flights'));
  assert.ok(!bangkok.budgetInclusions?.includes('transfers'));
});

test('addDays and domesticMoveLimitation are stable', () => {
  assert.equal(addDays('2026-08-10', 2), '2026-08-12');
  const lim = domesticMoveLimitation();
  assert.equal(lim.code, 'thailand_combo_domestic_leg');
  assert.match(lim.message, /BKK/);
  assert.equal(ALL_IN_DOMESTIC_BKK_HKT.quoteId, 'flight-bkk-hkt-domestic');
});

test('lookupOpenJawFlightQuotes wires CAI→BKK outbound and HKT→CAI return', () => {
  const quotes = lookupOpenJawFlightQuotes({
    originCode: 'CAI',
    arriveAirport: 'BKK',
    returnAirport: 'HKT',
  });
  assert.ok(quotes);
  assert.equal(quotes!.outbound.quoteId, 'flight-cai-bkk-outbound');
  assert.equal(quotes!.inbound.quoteId, 'flight-hkt-cai-return');
  assert.equal(quotes!.outbound.destinationCode, 'BKK');
  assert.equal(quotes!.inbound.originCode, 'HKT');
});

test('composeThailandComboAllInEstimate includes open-jaw + domestic line items', () => {
  const fxByCurrency = new Map<string, FxReferenceView>();

  const composed = composeThailandComboAllInEstimate({
    originCode: 'CAI',
    displayCurrency: 'EGP',
    adults: 2,
    childCount: 0,
    bangkokNights: 2,
    phuketNights: 2,
    checkIn: '2026-08-10',
    checkOut: '2026-08-14',
    bangkokStay: null,
    phuketStay: null,
    fxByCurrency,
    commercialSettingsId: 'commercial-test',
    includeFlights: true,
    includeStays: false,
    includeTransfers: false,
  });

  assert.equal(composed.openJawWired, true);
  const blob = JSON.stringify(composed.estimate.lineItems);
  assert.ok(blob.includes('flight-cai-bkk-outbound'));
  assert.ok(blob.includes('flight-hkt-cai-return'));
  assert.ok(blob.includes('flight-bkk-hkt-domestic'));
  assert.ok(
    composed.estimate.completeness.limitations.some(
      (l) => l.code === 'thailand_combo_open_jaw_mock' || l.code === 'synthetic_test_pricing',
    ),
  );
});

test('Trip Mode uses the Bangkok checkout day for the domestic move without editing a legacy snapshot', () => {
  const flight = { dayNumber: 3, role: 'transfer', startLocal: '10:00', endLocal: '13:00',
    label: THAILAND_COMBO_MOCK_MOVE_LABEL, durationMinutes: 180 };
  const schedule = [
    { dayNumber: 1, role: 'accommodation', areaSlug: 'sukhumvit',
      startLocal: '15:00', endLocal: '16:00', label: 'Bangkok check-in' },
    flight,
    { dayNumber: 4, role: 'accommodation', areaSlug: 'sukhumvit',
      startLocal: '08:00', endLocal: '11:00', label: 'Bangkok check-out' },
    { dayNumber: 4, role: 'accommodation', areaSlug: 'patong',
      startLocal: '15:00', endLocal: '16:00', label: 'Phuket check-in' },
  ];
  const snapshot = {
    selectedCheckIn: '2027-03-16', selectedCheckOut: '2027-03-22',
    request: { segments: [{ destination: 'bangkok', nights: 3 }, { destination: 'phuket', nights: 3 }] },
    schedule,
  };
  const projected = thailandComboTripModeItinerary(snapshot, true);
  assert.ok(projected);
  assert.equal(flight.dayNumber, 3);
  assert.equal(projected.schedule.find(({ label }) => label === flight.label)?.dayNumber, 4);
  assert.deepEqual(projected.tripMode.days.map(({ date, city, zone }) => [date, city, zone]), [
    ['2027-03-16', 'bangkok', 'sukhumvit'], ['2027-03-17', 'bangkok', 'sukhumvit'],
    ['2027-03-18', 'bangkok', 'sukhumvit'], ['2027-03-19', 'phuket', 'patong'],
    ['2027-03-20', 'phuket', 'patong'], ['2027-03-21', 'phuket', 'patong'],
    ['2027-03-22', 'phuket', 'patong'],
  ]);
  assert.deepEqual(projected.tripMode.days[3]?.stops.map(({ label }) => label),
    ['Bangkok check-out', flight.label, 'Phuket check-in']);

  const observedFlight = { ...flight, dayNumber: 4, label: 'Flight Bangkok → Phuket · XY 123',
    startLocal: '14:00', endLocal: '15:20' };
  const observed = thailandComboTripModeItinerary({
    ...snapshot,
    schedule: [...schedule.filter((stop) => stop !== flight), observedFlight],
  }, true);
  assert.deepEqual(observed?.schedule.find(({ label }) => label === observedFlight.label), observedFlight);
  assert.deepEqual(projected.tripMode.days[6]?.stops, []);
  const sampleReturn = {
    ...flight,
    dayNumber: 7,
    label: THAILAND_COMBO_MOCK_RETURN_LABEL,
    startLocal: '18:00',
    endLocal: '00:00',
  };
  const withSample = { ...snapshot, schedule: [...schedule, sampleReturn] };
  const staysOnly = thailandComboTripModeItinerary(withSample, false);
  assert.ok(staysOnly);
  assert.deepEqual(staysOnly.tripMode.days[6]?.stops, []);
  assert.ok(staysOnly.tripMode.days[3]?.stops.some(({ label }) => label === flight.label));

  const withFlights = thailandComboTripModeItinerary(withSample, true);
  assert.equal(withFlights?.tripMode.days[6]?.stops[0]?.label, sampleReturn.label);
  assert.equal(thailandComboTripModeItinerary({ ...snapshot, selectedCheckOut: '2027-03-21' }, true), null);
});
