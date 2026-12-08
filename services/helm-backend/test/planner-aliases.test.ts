import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlannerAliases, resolvePlanningSelection } from '../src/modules/planner/domain/aliases.ts';
import type { ExperienceCandidate, StayCandidate } from '../src/modules/planner/domain/types.ts';

function stay(partial: Partial<StayCandidate> & Pick<StayCandidate, 'unitId' | 'placeId' | 'offerId'>): StayCandidate {
  return {
    placeSlug: 'kata-hotel',
    placeNameEn: 'Kata Hotel',
    destinationId: '11111111-1111-4111-8111-111111111111',
    areaId: null,
    areaSlug: 'kata',
    unitSlug: 'deluxe',
    unitKind: 'room',
    maxOccupancy: 3,
    maxAdults: 2,
    maxChildren: 1,
    offerAvailability: 'available',
    tags: ['beach'],
    isFeatured: true,
    ratingValue: 4.6,
    checkInTime: '15:00',
    checkOutTime: '11:00',
    dietaryOptions: [],
    suitableFor: [],
    accessibilityFacts: [],
    safetyFacts: [],
    minAgeYears: null,
    ageFactKnown: false,
    accessibilityFactKnown: false,
    dietaryFactKnown: false,
    safetyFactKnown: false,
    ...partial,
  };
}

function experience(
  partial: Partial<ExperienceCandidate> &
    Pick<ExperienceCandidate, 'experienceId' | 'placeId' | 'offerId'>,
): ExperienceCandidate {
  return {
    experienceSlug: 'cruise',
    nameEn: 'Cruise',
    placeSlug: 'pier',
    areaSlug: 'kata',
    offerAvailability: 'available',
    tags: ['beach'],
    isFeatured: true,
    ratingValue: 4.5,
    durationMinutes: 180,
    openingWindows: [{ start: '09:00', end: '21:00' }],
    dietaryOptions: ['vegetarian'],
    suitableFor: [],
    accessibilityFacts: [],
    safetyFacts: [],
    minAgeYears: null,
    ageFactKnown: false,
    accessibilityFactKnown: false,
    dietaryFactKnown: true,
    safetyFactKnown: false,
    ...partial,
  };
}

test('aliases reject unknown and mismatched offer relationships', () => {
  const stays = [
    stay({
      unitId: '22222222-2222-4222-8222-222222222221',
      placeId: '33333333-3333-4333-8333-333333333331',
      offerId: '44444444-4444-4444-8444-444444444441',
    }),
  ];
  const experiences = [
    experience({
      experienceId: '55555555-5555-4555-8555-555555555551',
      placeId: '66666666-6666-4666-8666-666666666661',
      offerId: '77777777-7777-4777-8777-777777777771',
    }),
    experience({
      experienceId: '55555555-5555-4555-8555-555555555552',
      placeId: '66666666-6666-4666-8666-666666666662',
      offerId: '77777777-7777-4777-8777-777777777772',
    }),
  ];
  const maps = buildPlannerAliases(stays, experiences);
  const badAlias = resolvePlanningSelection(maps, {
    stayAlias: 'S99',
    experienceSlots: [],
  });
  assert.ok(badAlias.limitations.some((l) => l.code === 'invalid_alias'));

  const expAlias = maps.compactExperiences[0]!.alias;
  const otherOffer = maps.compactExperiences[1]!.offerAliases[0]!;
  const ownership = resolvePlanningSelection(maps, {
    stayAlias: maps.compactStays[0]!.alias,
    experienceSlots: [
      {
        dayNumber: 1,
        experienceAlias: expAlias,
        offerAlias: otherOffer,
      },
    ],
  });
  assert.ok(ownership.limitations.some((l) => l.code === 'offer_ownership'));
});
