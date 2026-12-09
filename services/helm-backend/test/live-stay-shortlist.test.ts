import assert from 'node:assert/strict';
import test from 'node:test';
import { selectLiveQuoteStays } from '../src/modules/planner/domain/ranking.ts';
import type { StayCandidate } from '../src/modules/planner/domain/types.ts';

function stay(placeId: string, areaSlug: string): StayCandidate {
  return {
    placeId,
    placeSlug: areaSlug,
    placeNameEn: areaSlug,
    destinationId: 'dest',
    areaId: areaSlug,
    areaSlug,
    unitId: `unit-${placeId}`,
    unitSlug: 'room',
    unitKind: 'room',
    maxOccupancy: 2,
    maxAdults: 2,
    maxChildren: 0,
    offerId: `offer-${placeId}`,
    offerAvailability: 'available',
    tags: [],
    isFeatured: false,
    ratingValue: 4,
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
}

test('live shortlist spends its slots on the lower transfer cost, not the uncovered cheap room', () => {
  const kata = stay('kata', 'kata');
  const patong = stay('patong', 'patong');
  const uncovered = stay('remote', 'remote');
  const chosen = selectLiveQuoteStays({
    candidates: [patong, uncovered, kata],
    interestTags: [],
    mappedPlaceIds: new Set(['kata', 'patong', 'remote']),
    coveredPlaceIds: new Set(['kata', 'patong']),
    transferRoundTripMinor: new Map([
      ['kata', 80_000],
      ['patong', 1_800_000],
    ]),
    requireTransferCoverage: true,
    limit: 2,
  });
  assert.deepEqual(chosen.map((row) => row.placeId), ['kata', 'patong']);
});

test('a stay without transfer coverage stays out of the live slots when a covered stay exists', () => {
  const covered = stay('kata', 'kata');
  const missing = stay('remote', 'remote');
  const chosen = selectLiveQuoteStays({
    candidates: [missing, covered],
    interestTags: [],
    mappedPlaceIds: new Set(['kata', 'remote']),
    coveredPlaceIds: new Set(['kata']),
    transferRoundTripMinor: new Map([['kata', 80_000]]),
    requireTransferCoverage: true,
    limit: 2,
  });
  assert.deepEqual(chosen.map((row) => row.placeId), ['kata']);
});
