import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fillPhuketSingleBaseTemplate,
  fitExperienceInOpeningWindows,
} from '../src/modules/planner/domain/templates/phuket-single-base.v1.ts';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';
import type { ExperienceCandidate, StayCandidate } from '../src/modules/planner/domain/types.ts';

function stay(overrides: Partial<StayCandidate> = {}): StayCandidate {
  return {
    placeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    unitId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    placeSlug: 'traveler-proof-patong-stay',
    placeNameEn: 'Traveler Proof Patong Stay',
    destinationId: '99999999-9999-9999-9999-999999999999',
    areaId: null,
    areaSlug: 'patong',
    unitSlug: 'deluxe',
    unitKind: 'room',
    offerId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    offerAvailability: 'available',
    tags: [],
    isFeatured: true,
    ratingValue: 4.5,
    checkInTime: '15:00',
    checkOutTime: '11:00',
    maxOccupancy: 3,
    maxAdults: 2,
    maxChildren: 1,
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

function experience(
  overrides: Partial<ExperienceCandidate> & Pick<ExperienceCandidate, 'experienceId' | 'nameEn'>,
): ExperienceCandidate {
  return {
    experienceSlug: overrides.nameEn.toLowerCase().replace(/\s+/g, '-'),
    placeId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
    placeSlug: 'venue',
    areaSlug: 'kathu',
    offerId: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
    offerAvailability: 'available',
    tags: [],
    isFeatured: true,
    ratingValue: 4.5,
    durationMinutes: 180,
    openingWindows: [{ start: '09:00', end: '16:00' }],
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

test('fitExperienceInOpeningWindows clamps after transfer into the published window', () => {
  const placed = fitExperienceInOpeningWindows({
    experience: experience({
      experienceId: '11111111-1111-1111-1111-111111111111',
      nameEn: 'Andamanda Phuket',
      durationMinutes: 360,
      openingWindows: [{ start: '10:00', end: '18:00' }],
      areaSlug: 'kathu',
    }),
    cursor: '08:45',
    lastPlaceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    lastArea: 'patong',
    matrix: PHUKET_AREA_DRIVE_MINUTES,
  });
  assert.ok(placed);
  assert.equal(placed!.start, '10:00');
  assert.equal(placed!.end, '16:00');
});

test('fitExperienceInOpeningWindows rejects arrival-evening slots outside the window', () => {
  const placed = fitExperienceInOpeningWindows({
    experience: experience({
      experienceId: '22222222-2222-2222-2222-222222222222',
      nameEn: 'Phuket Elephant Sanctuary',
      durationMinutes: 180,
      openingWindows: [{ start: '09:00', end: '16:00' }],
      areaSlug: 'paklok',
    }),
    cursor: '16:30',
    lastPlaceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    lastArea: 'patong',
    matrix: PHUKET_AREA_DRIVE_MINUTES,
  });
  assert.equal(placed, null);
});

test('fillPhuketSingleBaseTemplate defers day-1 infeasible paid experiences to later days', () => {
  const andamanda = experience({
    experienceId: '33333333-3333-3333-3333-333333333333',
    nameEn: 'Andamanda Phuket',
    durationMinutes: 360,
    openingWindows: [{ start: '10:00', end: '18:00' }],
    areaSlug: 'kathu',
  });
  const evening = experience({
    experienceId: '44444444-4444-4444-4444-444444444444',
    nameEn: 'Evening Show',
    durationMinutes: 90,
    openingWindows: [{ start: '17:00', end: '22:00' }],
    areaSlug: 'patong',
    placeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  });

  const filled = fillPhuketSingleBaseTemplate({
    checkIn: '2026-08-10',
    nights: 3,
    stay: stay(),
    experiencePicks: [andamanda, evening],
    stopsPerDay: 1,
    transferMatrix: PHUKET_AREA_DRIVE_MINUTES,
  });

  const experienceStops = filled.schedule.filter((stop) => stop.role === 'experience');
  assert.equal(experienceStops.length, 2);
  assert.equal(experienceStops[0]?.dayNumber, 1);
  assert.equal(experienceStops[0]?.experienceId, evening.experienceId);
  assert.equal(experienceStops[1]?.dayNumber, 2);
  assert.equal(experienceStops[1]?.experienceId, andamanda.experienceId);
  assert.ok(experienceStops[1]!.startLocal >= '10:00');
  assert.ok(experienceStops[1]!.endLocal <= '18:00');
  assert.deepEqual(
    filled.experiences.map((item) => item.experienceId),
    [evening.experienceId, andamanda.experienceId],
  );
});

test('fillPhuketSingleBaseTemplate skips picks that never fit instead of forcing them', () => {
  const foreverClosed = experience({
    experienceId: '55555555-5555-5555-5555-555555555555',
    nameEn: 'Closed Attraction',
    durationMinutes: 300,
    openingWindows: [{ start: '09:00', end: '11:00' }],
    areaSlug: 'kathu',
  });

  const filled = fillPhuketSingleBaseTemplate({
    checkIn: '2026-08-10',
    nights: 2,
    stay: stay(),
    experiencePicks: [foreverClosed],
    stopsPerDay: 1,
    transferMatrix: PHUKET_AREA_DRIVE_MINUTES,
  });

  assert.equal(
    filled.schedule.filter((stop) => stop.role === 'experience').length,
    0,
  );
  assert.equal(filled.experiences.length, 0);
});

test('optional experiences without a travel area do not block the rest of the itinerary', () => {
  const unmapped = experience({
    experienceId: '11111111-1111-1111-1111-111111111111',
    nameEn: 'Attraction without a travel area',
    areaSlug: null,
  });
  const mapped = experience({
    experienceId: '22222222-2222-2222-2222-222222222222',
    nameEn: 'Mapped attraction',
  });
  const filled = fillPhuketSingleBaseTemplate({
    checkIn: '2027-03-16',
    nights: 3,
    stay: stay(),
    experiencePicks: [unmapped, mapped],
    stopsPerDay: 1,
    transferMatrix: PHUKET_AREA_DRIVE_MINUTES,
  });

  assert.deepEqual(filled.experiences.map(({ experienceId }) => experienceId), [mapped.experienceId]);
  assert.deepEqual(filled.schedule.filter(({ role }) => role === 'experience')
    .map(({ experienceId }) => experienceId), [mapped.experienceId]);
});
