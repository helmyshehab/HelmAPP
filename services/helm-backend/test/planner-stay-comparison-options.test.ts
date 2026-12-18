import assert from 'node:assert/strict';
import test from 'node:test';
import { filterStayCandidates } from '../src/modules/planner/domain/hard-filters.ts';
import { normalizePlannerRequest } from '../src/modules/planner/domain/normalize.ts';
import {
  comparisonOccupancyCode,
  planStayComparison,
} from '../src/modules/planner/domain/stay-comparison-options.ts';
import type { StayCandidate } from '../src/modules/planner/domain/types.ts';

function candidate(overrides: Partial<StayCandidate>): StayCandidate {
  return {
    placeId: 'place-a',
    placeSlug: 'qa-resort',
    placeNameEn: 'QA Resort',
    destinationId: 'dest',
    areaId: null,
    areaSlug: null,
    unitId: 'unit',
    unitSlug: 'unit',
    unitKind: 'room',
    maxOccupancy: 2,
    maxAdults: 2,
    maxChildren: 0,
    offerId: 'offer',
    offerAvailability: 'available',
    tags: [],
    isFeatured: false,
    ratingValue: null,
    checkInTime: null,
    checkOutTime: null,
    dietaryOptions: [],
    suitableFor: [],
    accessibilityFacts: [],
    safetyFacts: [],
    minAgeYears: null,
    ageFactKnown: false,
    accessibilityFactKnown: false,
    dietaryFactKnown: false,
    safetyFactKnown: false,
    ...overrides,
  };
}

const villa = candidate({ unitId: 'villa', unitKind: 'whole_unit', maxOccupancy: 6, maxAdults: 6, maxChildren: 2 });
const room = candidate({ unitId: 'room' });
const familyRoom = candidate({ unitId: 'family', maxOccupancy: 3, maxAdults: 2, maxChildren: 1 });

test('a whole unit is priced at the party code and rooms at the fullest room share', () => {
  assert.equal(comparisonOccupancyCode(villa, { adults: 4, children: 0 }), '4a');
  assert.equal(comparisonOccupancyCode(villa, { adults: 2, children: 1 }), '2a1c');
  assert.equal(comparisonOccupancyCode(room, { adults: 4, children: 0 }), '2a');
  assert.equal(comparisonOccupancyCode(room, { adults: 3, children: 0 }), '2a');
  assert.equal(comparisonOccupancyCode(room, { adults: 1, children: 0 }), '1a');
  assert.equal(comparisonOccupancyCode(familyRoom, { adults: 2, children: 1 }), '2a1c');
  assert.equal(comparisonOccupancyCode(familyRoom, { adults: 4, children: 2 }), '2a1c');
  // Children in a room that takes none cannot be split; the comparison blocks it.
  assert.equal(comparisonOccupancyCode(room, { adults: 2, children: 1 }), '2a1c');
});

test('one exact-unit offer per unit, preferring an available offer; profile-only units are excluded', () => {
  const plan = planStayComparison(
    [
      candidate({ ...villa, offerId: 'b-offer', offerAvailability: 'unknown' }),
      candidate({ ...villa, offerId: 'c-offer', offerAvailability: 'available' }),
      candidate({ ...villa, offerId: 'a-offer', offerAvailability: 'unknown' }),
      room,
      candidate({ unitId: 'profile-only', placeId: 'place-b', offerId: null, offerAvailability: 'unknown' }),
    ],
    { adults: 4, children: 0 },
  );
  assert.deepEqual(plan.refs, [
    { accommodationUnitId: 'villa', offerId: 'c-offer', occupancyCode: '4a' },
    { accommodationUnitId: 'room', offerId: 'offer', occupancyCode: '2a' },
  ]);
  assert.deepEqual(plan.excluded, [{ unitId: 'profile-only', placeId: 'place-b', reason: 'no_exact_unit_offer' }]);
  assert.equal(plan.candidates.get('villa')?.offerId, 'c-offer');
});

test('deferring occupancy keeps undersized rooms for comparison without changing the planner default', () => {
  const normalized = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'exact',
    checkIn: '2027-09-01',
    checkOut: '2027-09-04',
    adults: 4,
    asOfDate: '2026-12-18',
  });
  const planner = filterStayCandidates([villa, room], normalized);
  assert.deepEqual(planner.accepted.map((c) => c.unitId), ['villa']);
  const comparison = filterStayCandidates([villa, room], normalized, { deferOccupancy: true });
  assert.deepEqual(comparison.accepted.map((c) => c.unitId), ['villa', 'room']);

  const excluded = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'exact',
    checkIn: '2027-09-01',
    checkOut: '2027-09-04',
    adults: 4,
    asOfDate: '2026-12-18',
    restrictions: { excludedPlaceIds: ['place-a'] },
  });
  assert.deepEqual(filterStayCandidates([villa, room], excluded, { deferOccupancy: true }).accepted, []);
});
