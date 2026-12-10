import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterNightlifeByVerifiedAge,
  isHelmNightlifeChargeKind,
  lateNightlifeConflictsWithEarlyNextDay,
  nightlifeAreaProximityScore,
  nightlifeDurationMinutes,
  nightlifeHoursConfirmed,
  nightlifeInterestActive,
} from '../src/modules/planner/domain/nightlife-preferences.ts';
import type { ExperienceCandidate, NormalizedPlannerRequest } from '../src/modules/planner/domain/types.ts';

function baseReq(overrides: Partial<NormalizedPlannerRequest> = {}): NormalizedPlannerRequest {
  return {
    destinationScope: 'phuket',
    dateMode: 'exact',
    candidateCheckIns: ['2026-12-20'],
    nights: 3,
    adults: 2,
    childrenAges: [],
    childCount: 0,
    requireWholeUnit: false,
    occupancyCode: '2a',
    budgetAmountMinor: null,
    budgetCurrency: 'EGP',
    budgetKind: 'hard_cap',
    budgetInclusions: [],
    unsupportedInclusions: [],
    interests: ['nightlife'],
    interestTags: ['nightlife', 'beach_club'],
    pace: 'balanced',
    stopsPerDay: 2,
    restrictions: {
      dietary: [],
      accessibility: [],
      safety: [],
      excludedPlaceIds: [],
      excludedExperienceIds: [],
      excludedTags: [],
      minAgeYears: null,
    },
    marketCode: 'EG',
    displayCurrency: 'EGP',
    asOfDate: '2026-12-10',
    limitations: [],
    allInMockBudget: true,
    liveItineraryPilot: false,
    departureAirportCode: 'CAI',
    ...overrides,
  };
}

function nightlifeCandidate(overrides: Partial<ExperienceCandidate> = {}): ExperienceCandidate {
  return {
    experienceId: 'exp-1',
    experienceSlug: 'illuzion-night',
    nameEn: 'Illuzion',
    placeId: 'place-1',
    placeSlug: 'illuzion-phuket',
    areaSlug: 'patong',
    offerId: 'offer-1',
    offerAvailability: 'available',
    tags: ['nightlife'],
    isFeatured: true,
    ratingValue: null,
    durationMinutes: 210,
    openingWindows: [{ start: '21:00', end: '04:00' }],
    dietaryOptions: [],
    suitableFor: [],
    accessibilityFacts: [],
    safetyFacts: [],
    minAgeYears: 20,
    ageFactKnown: true,
    accessibilityFactKnown: false,
    dietaryFactKnown: false,
    safetyFactKnown: false,
    ...overrides,
  };
}

test('nightlife interest and duration defaults', () => {
  assert.equal(nightlifeInterestActive(baseReq()), true);
  assert.equal(nightlifeInterestActive(baseReq({ interests: ['food'], interestTags: ['thai'] })), false);
  assert.equal(nightlifeDurationMinutes('illuzion-phuket'), 210);
  assert.equal(nightlifeDurationMinutes('unknown-slug', 90), 90);
});

test('verified nightlife age hard-filters; unverified does not', () => {
  const withChild = baseReq({ childrenAges: [16], childCount: 1 });
  const filtered = filterNightlifeByVerifiedAge([nightlifeCandidate()], withChild);
  assert.equal(filtered.accepted.length, 0);
  assert.equal(filtered.limitations[0]?.code, 'age_restriction');

  const unverified = filterNightlifeByVerifiedAge(
    [nightlifeCandidate({ ageFactKnown: false, minAgeYears: null })],
    withChild,
  );
  assert.equal(unverified.accepted.length, 1);
});

test('event-dependent hours are never confirmed', () => {
  assert.equal(
    nightlifeHoursConfirmed({
      eventDependentHours: true,
      openingHours: { daily: { start: '21:00', end: '04:00' } },
    }),
    false,
  );
  assert.equal(
    nightlifeHoursConfirmed({
      eventDependentHours: false,
      openingHours: { daily: { start: '21:00', end: '04:00' } },
    }),
    true,
  );
});

test('area proximity prefers nearby stay areas via drive matrix', () => {
  assert.ok(nightlifeAreaProximityScore('patong', 'patong') > nightlifeAreaProximityScore('patong', 'rawai'));
  assert.equal(nightlifeAreaProximityScore(null, 'patong'), 0.5);
});

test('late nightlife vs early next-day conflict for family/relaxed', () => {
  assert.equal(
    lateNightlifeConflictsWithEarlyNextDay({
      nightlifeEndLocal: '02:00',
      nextDayEarliestStartLocal: '07:30',
      pace: 'relaxed',
      hasChildren: false,
    }),
    true,
  );
  assert.equal(
    lateNightlifeConflictsWithEarlyNextDay({
      nightlifeEndLocal: '02:00',
      nextDayEarliestStartLocal: '11:00',
      pace: 'packed',
      hasChildren: false,
    }),
    false,
  );
});

test('nightlife is never a HELM charge kind', () => {
  assert.equal(isHelmNightlifeChargeKind('experience'), false);
  assert.equal(isHelmNightlifeChargeKind('meal'), false);
  assert.equal(isHelmNightlifeChargeKind('nightlife'), false);
});
