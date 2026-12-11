/**
 * Golden tests: AI personalize may only select published shortlist aliases.
 * Invented place/experience IDs and unknown aliases fail closed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlannerAliases, resolvePlanningSelection } from '../src/modules/planner/domain/aliases.ts';
import type { ExperienceCandidate, StayCandidate } from '../src/modules/planner/domain/types.ts';

function stay(
  partial: Partial<StayCandidate> & Pick<StayCandidate, 'unitId' | 'placeId' | 'offerId'>,
): StayCandidate {
  return {
    placeSlug: 'sukhumvit-planner-stay',
    placeNameEn: 'Sukhumvit Planner Stay',
    destinationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    areaId: null,
    areaSlug: 'sukhumvit',
    unitSlug: 'deluxe',
    unitKind: 'room',
    maxOccupancy: 3,
    maxAdults: 2,
    maxChildren: 1,
    offerAvailability: 'available',
    tags: ['food', 'culture'],
    isFeatured: true,
    ratingValue: 4.5,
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
    experienceSlug: 'wat-pho',
    nameEn: 'Wat Pho',
    placeSlug: 'wat-pho',
    areaSlug: 'old-town',
    offerAvailability: 'available',
    tags: ['culture', 'nature'],
    isFeatured: true,
    ratingValue: 4.7,
    durationMinutes: 120,
    openingWindows: [{ start: '08:00', end: '17:00' }],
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

const PUBLISHED_STAY_PLACE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const PUBLISHED_EXP = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const PUBLISHED_EXP_PLACE = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const PUBLISHED_STAY_OFFER = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const PUBLISHED_EXP_OFFER = 'ffffffff-ffff-4fff-8fff-fffffffffff1';

test('persona shortlist resolves only published aliases', () => {
  const maps = buildPlannerAliases(
    [
      stay({
        unitId: '11111111-1111-4111-8111-111111111111',
        placeId: PUBLISHED_STAY_PLACE,
        offerId: PUBLISHED_STAY_OFFER,
      }),
    ],
    [
      experience({
        experienceId: PUBLISHED_EXP,
        placeId: PUBLISHED_EXP_PLACE,
        offerId: PUBLISHED_EXP_OFFER,
      }),
    ],
  );

  const ok = resolvePlanningSelection(maps, {
    stayAlias: 'S1',
    stayOfferAlias: 'S1o1',
    experienceSlots: [
      { dayNumber: 1, experienceAlias: 'E1', offerAlias: 'E1o1' },
    ],
  });
  assert.equal(ok.limitations.length, 0);
  assert.equal(ok.stay.placeId, PUBLISHED_STAY_PLACE);
  assert.equal(ok.experiences[0]?.experienceId, PUBLISHED_EXP);
});

test('hallucinated stay alias fails closed', () => {
  const maps = buildPlannerAliases(
    [
      stay({
        unitId: '11111111-1111-4111-8111-111111111111',
        placeId: PUBLISHED_STAY_PLACE,
        offerId: PUBLISHED_STAY_OFFER,
      }),
    ],
    [],
  );
  const bad = resolvePlanningSelection(maps, {
    stayAlias: 'S99',
    experienceSlots: [],
  });
  assert.ok(bad.limitations.some((l) => l.code === 'invalid_alias'));
});

test('hallucinated experience alias cannot invent catalog IDs', () => {
  const maps = buildPlannerAliases(
    [
      stay({
        unitId: '11111111-1111-4111-8111-111111111111',
        placeId: PUBLISHED_STAY_PLACE,
        offerId: PUBLISHED_STAY_OFFER,
      }),
    ],
    [
      experience({
        experienceId: PUBLISHED_EXP,
        placeId: PUBLISHED_EXP_PLACE,
        offerId: PUBLISHED_EXP_OFFER,
      }),
    ],
  );
  const bad = resolvePlanningSelection(maps, {
    stayAlias: 'S1',
    experienceSlots: [
      { dayNumber: 1, experienceAlias: 'E9', offerAlias: 'E9o1' },
    ],
  });
  assert.ok(bad.limitations.some((l) => l.code === 'invalid_alias'));
  assert.equal(bad.experiences.length, 0);
});

test('offer ownership mismatch fails closed', () => {
  const maps = buildPlannerAliases(
    [
      stay({
        unitId: '11111111-1111-4111-8111-111111111111',
        placeId: PUBLISHED_STAY_PLACE,
        offerId: PUBLISHED_STAY_OFFER,
      }),
      stay({
        unitId: '22222222-2222-4222-8222-222222222222',
        placeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
        offerId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
        placeSlug: 'patong-planner-stay',
        areaSlug: 'patong',
      }),
    ],
    [
      experience({
        experienceId: PUBLISHED_EXP,
        placeId: PUBLISHED_EXP_PLACE,
        offerId: PUBLISHED_EXP_OFFER,
      }),
      experience({
        experienceId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
        placeId: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
        offerId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
        experienceSlug: 'big-buddha',
        placeSlug: 'big-buddha',
        areaSlug: 'chalong',
      }),
    ],
  );
  const ownership = resolvePlanningSelection(maps, {
    stayAlias: 'S1',
    experienceSlots: [
      {
        dayNumber: 1,
        experienceAlias: 'E1',
        offerAlias: maps.compactExperiences[1]!.offerAliases[0]!,
      },
    ],
  });
  assert.ok(ownership.limitations.some((l) => l.code === 'offer_ownership'));
});
