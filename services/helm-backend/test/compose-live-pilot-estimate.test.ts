import assert from 'node:assert/strict';
import test from 'node:test';
import {
  composeLivePilotEstimate,
  deriveTransferPickup,
} from '../src/modules/planner/domain/quotes/compose-live-pilot-estimate.ts';
import type { NormalizedPlannerRequest, StayCandidate } from '../src/modules/planner/domain/types.ts';
import type { FxReferenceView } from '../src/modules/pricing/domain/estimate-types.ts';

const stay: StayCandidate = {
  placeId: '22222222-2222-4222-8222-222222222222',
  placeSlug: 'syama-mansion',
  placeNameEn: 'Syama Mansion',
  destinationId: '11111111-1111-4111-8111-111111111111',
  areaId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  areaSlug: 'patong',
  unitId: '33333333-3333-4333-8333-333333333333',
  unitSlug: 'superior-room',
  unitKind: 'room',
  maxOccupancy: 2,
  maxAdults: 2,
  maxChildren: 0,
  offerId: '44444444-4444-4444-8444-444444444444',
  offerAvailability: 'available',
  tags: [],
  isFeatured: false,
  ratingValue: null,
  checkInTime: '14:00',
  checkOutTime: '12:00',
  dietaryOptions: [],
  suitableFor: [],
  accessibilityFacts: [],
  safetyFacts: [],
  minAgeYears: null,
  ageFactKnown: false,
  accessibilityFactKnown: false,
  dietaryFactKnown: false,
  safetyFactKnown: false,
};

function normalized(overrides: Partial<NormalizedPlannerRequest> = {}): NormalizedPlannerRequest {
  return {
    destinationScope: 'phuket',
    dateMode: 'exact',
    candidateCheckIns: ['2027-03-16'],
    nights: 4,
    adults: 2,
    childrenAges: [],
    childCount: 0,
    requireWholeUnit: false,
    occupancyCode: 'A2',
    budgetAmountMinor: 200_000_00,
    budgetCurrency: 'EGP',
    budgetKind: 'target',
    budgetInclusions: ['stays', 'activities', 'flights', 'transfers'],
    unsupportedInclusions: [],
    interests: ['nature'],
    interestTags: [],
    pace: 'balanced',
    stopsPerDay: 1,
    restrictions: {
      dietary: [],
      accessibility: [],
      safety: [],
      excludedPlaceIds: [],
      excludedExperienceIds: [],
      excludedTags: [],
      minAgeYears: null,
    },
    marketCode: 'EG_OUTBOUND',
    displayCurrency: 'EGP',
    asOfDate: '2026-12-01',
    limitations: [],
    allInMockBudget: false,
    liveItineraryPilot: true,
    departureAirportCode: 'CAI',
    ...overrides,
  };
}

function fx(id: string, base: string, rate: string): FxReferenceView {
  return {
    id,
    baseCurrency: base,
    quoteCurrency: 'EGP',
    rate,
    effectiveOn: '2026-01-01',
    source: 'staff_approved_sheet',
  };
}

const hotel = {
  placeId: stay.placeId,
  hotelName: 'Syama Mansion Patong',
  checkIn: '2027-03-16',
  checkOut: '2027-03-20',
  totalMinor: 18_600,
  currency: 'USD' as const,
};

/** Observed Air Arabia timings for the CAI↔HKT pilot scenario. */
const flight = {
  currency: 'USD' as const,
  totalMinor: 132_600,
  seller: 'Air Arabia',
  baggageEvidence: '1 free carry-on bag per adult',
  outboundStops: 1 as const,
  inboundStops: 1 as const,
  outboundDurationMinutes: 700,
  inboundDurationMinutes: 800,
  outbound: [
    {
      from: 'CAI',
      to: 'SHJ',
      departureLocal: '2027-03-16 01:00',
      arrivalLocal: '2027-03-16 06:00',
      flightNumber: 'G9123',
    },
    {
      from: 'SHJ',
      to: 'HKT',
      departureLocal: '2027-03-16 12:00',
      arrivalLocal: '2027-03-16 17:20',
      flightNumber: 'G9456',
    },
  ],
  inbound: [
    {
      from: 'HKT',
      to: 'SHJ',
      departureLocal: '2027-03-20 11:05',
      arrivalLocal: '2027-03-20 14:00',
      flightNumber: 'G9789',
    },
  ],
};

const areaTransfers = [
  {
    direction: 'airport_to_hotel',
    totalMinor: 90_000,
    currency: 'THB',
    vehicle: '5-seat SUV',
    source: 'Klook',
    areaRateId: 'rate-out-1',
    priceBasis: 'per_vehicle_one_way',
    driveMinutes: 75,
    sourceObservationId: 'obs-out-1',
  },
  {
    direction: 'hotel_to_airport',
    totalMinor: 75_000,
    currency: 'THB',
    vehicle: '5-seat SUV',
    source: 'Klook',
    areaRateId: 'rate-ret-1',
    priceBasis: 'per_vehicle_one_way',
    driveMinutes: 75,
    sourceObservationId: 'obs-ret-1',
  },
];

const activityLines = [
  {
    key: 'experience.sunset.adult',
    kind: 'experience' as const,
    label: 'Sunset Cruise (adult)',
    quantity: 2,
    unitAmountMinor: 270_000,
    totalMinor: 540_000,
    currency: 'EGP',
    sourceCurrency: 'THB',
    sourceAmount: '1800.00',
    amountKind: 'supplier_provided' as const,
    taxInclusion: 'unknown' as const,
    rateVersionRef: 'rate-1',
  },
];

const fxMap = () =>
  new Map([
    ['USD', fx('fx-usd', 'USD', '50')],
    ['THB', fx('fx-thb', 'THB', '1.5')],
  ]);

test('deriveTransferPickup: Air Arabia windows use buffers and drive duration', () => {
  const outbound = deriveTransferPickup({
    direction: 'airport_to_hotel',
    flight,
    driveMinutes: 75,
  });
  assert.ok(!('gap' in outbound));
  assert.equal(outbound.pickupLocal, '2027-03-16 18:20');

  const inbound = deriveTransferPickup({
    direction: 'hotel_to_airport',
    flight,
    driveMinutes: 75,
  });
  assert.ok(!('gap' in inbound));
  // Arrive HKT by 08:05; hotel pickup 08:05 − 75m = 06:50
  assert.equal(inbound.pickupLocal, '2027-03-20 06:50');
});

test('composeLivePilotEstimate: Patong area rates with flight-derived pickups complete the EGP total', () => {
  const result = composeLivePilotEstimate({
    normalized: normalized(),
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    stay,
    hotel,
    flight,
    flightStatus: 'observed',
    transfers: areaTransfers,
    activityLines,
    activityMissing: [],
    fxByCurrency: fxMap(),
    commercialSettingsId: 'settings-1',
  });

  assert.equal(result.transferFitAssumed, false);
  assert.equal(result.transferReferences.length, 2);
  assert.deepEqual(
    result.transferReferences.map((r) => r.pickupLocal),
    ['2027-03-16 18:20', '2027-03-20 06:50'],
  );
  assert.ok(result.transferReferences.every((r) => r.areaRateId && r.priceBasis === 'per_vehicle_one_way'));
  assert.equal(result.estimate.completeness.isComplete, true);
  // Hotel 18600*50 + flight 132600*50 + transfers (900+750)*1.5*100 + activity 540000
  // = 930000 + 6630000 + 247500 + 540000 = 8347500
  assert.equal(result.estimate.totals.groupTotalMinor, 8_347_500);
  assert.equal(
    result.estimate.lineItems.filter((l) => l.key.startsWith('live-transfer-')).length,
    2,
  );
  assert.ok(result.estimate.lineItems.every((l) =>
    !l.key.startsWith('live-transfer-') ||
    (l.pricingBasis as { areaRateId?: string })?.areaRateId,
  ));
  assert.ok(result.estimate.quoteExpiresAt);
  assert.ok(result.providerEvidence.expiresAt);
});

test('composeLivePilotEstimate: missing drive duration shows transfer prices and blocks checkout', () => {
  const result = composeLivePilotEstimate({
    normalized: normalized(),
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    stay,
    hotel,
    flight,
    flightStatus: 'observed',
    transfers: areaTransfers.map((row) => ({ ...row, driveMinutes: null })),
    activityLines,
    activityMissing: [],
    fxByCurrency: fxMap(),
    commercialSettingsId: 'settings-1',
  });

  assert.equal(result.estimate.completeness.isComplete, false);
  assert.equal(result.estimate.totals.groupTotalMinor, null);
  assert.equal(result.estimate.lineItems.filter((l) => l.key.startsWith('live-transfer-') && l.totalMinor != null).length, 2);
  assert.ok(result.estimate.completeness.missing.every((m) =>
    m.code === 'missing_transfer_drive_duration' || !m.field?.startsWith('transfers.'),
  ));
  assert.ok(result.estimate.completeness.missing.some((m) => m.code === 'missing_transfer_drive_duration'));
  assert.ok(result.transferReferences.every((r) => r.pickupLocal == null));
});

test('composeLivePilotEstimate: prices exactly one quote per direction and requires both legs', () => {
  const result = composeLivePilotEstimate({
    normalized: normalized(),
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    stay,
    hotel,
    flight,
    flightStatus: 'observed',
    transfers: [areaTransfers[0]!],
    activityLines,
    activityMissing: [],
    fxByCurrency: fxMap(),
    commercialSettingsId: 'settings-1',
  });
  assert.equal(result.estimate.totals.groupTotalMinor, null);
  assert.equal(result.transferReferences.length, 1);
  assert.equal(result.estimate.lineItems.filter((line) => line.key.startsWith('live-transfer-')).length, 1);
  assert.ok(result.estimate.completeness.missing.some((gap) =>
    gap.code === 'missing_transfer_quote' && gap.field === 'transfers.hotel_to_airport'));
});

test('composeLivePilotEstimate: hotel outside Patong with no area rates is incomplete', () => {
  const result = composeLivePilotEstimate({
    normalized: normalized(),
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    stay: { ...stay, areaSlug: 'kata', areaId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
    hotel,
    flight,
    flightStatus: 'observed',
    transfers: [],
    activityLines,
    activityMissing: [],
    fxByCurrency: fxMap(),
    commercialSettingsId: 'settings-1',
  });
  assert.equal(result.estimate.completeness.isComplete, false);
  assert.equal(result.estimate.lineItems.filter((l) => l.key.startsWith('live-transfer-')).length, 0);
  assert.deepEqual(
    result.estimate.completeness.missing.filter((m) => m.code === 'missing_transfer_quote').map((m) => m.field),
    ['transfers.airport_to_hotel', 'transfers.hotel_to_airport'],
  );
});

test('composeLivePilotEstimate: missing FX keeps priced lines and withholds complete total', () => {
  const result = composeLivePilotEstimate({
    normalized: normalized(),
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    stay,
    hotel,
    flight,
    flightStatus: 'observed',
    transfers: areaTransfers,
    activityLines,
    activityMissing: [],
    fxByCurrency: new Map([['THB', fx('fx-thb', 'THB', '1.5')]]),
    commercialSettingsId: 'settings-1',
  });

  assert.equal(result.estimate.completeness.isComplete, false);
  assert.equal(result.estimate.totals.groupTotalMinor, null);
  assert.ok(
    result.estimate.completeness.missing.some(
      (m) => m.code === 'missing_fx' && /USD/.test(m.message),
    ),
  );
  const priced = result.estimate.lineItems.filter((l) => l.totalMinor != null);
  assert.ok(priced.length >= 2, 'THB transfer and activity lines remain priced');
});

test('composeLivePilotEstimate: missing activity rate shows priced items and specific gap', () => {
  const result = composeLivePilotEstimate({
    normalized: normalized(),
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    stay,
    hotel,
    flight,
    flightStatus: 'observed',
    transfers: areaTransfers,
    activityLines: [
      {
        ...activityLines[0]!,
        totalMinor: null,
        unitAmountMinor: null,
        amountKind: 'unknown',
      },
    ],
    activityMissing: [
      {
        code: 'unknown_price',
        message: 'Sunset Cruise (adult) price is unknown (distinct from free admission)',
        field: 'experience.sunset.adult',
      },
    ],
    fxByCurrency: fxMap(),
    commercialSettingsId: 'settings-1',
  });

  assert.equal(result.estimate.completeness.isComplete, false);
  assert.equal(result.estimate.totals.groupTotalMinor, null);
  assert.ok(result.estimate.completeness.missing.some((m) => m.code === 'missing_activity_rate'));
  assert.ok(result.estimate.lineItems.some((l) => l.key.startsWith('live-hotel') && l.totalMinor != null));
  assert.ok(result.estimate.lineItems.some((l) => l.key.startsWith('live-transfer') && l.totalMinor != null));
});
