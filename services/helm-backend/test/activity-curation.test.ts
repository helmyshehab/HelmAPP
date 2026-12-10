import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activitySeedSchema,
  findExistingActivity,
  type ActivityMatchRow,
} from '../src/modules/catalog/domain/activity-seed.ts';
import { filterExperienceCandidates } from '../src/modules/planner/domain/hard-filters.ts';
import {
  preferenceScoreForExperience,
  rankExperienceCandidates,
} from '../src/modules/planner/domain/ranking.ts';
import { applyFreeAttractionVisit } from '../src/modules/planner/domain/templates/place-free-attraction.ts';
import { deriveTravelParties } from '../src/modules/planner/domain/travel-party.ts';
import type { ExperienceCandidate, NormalizedPlannerRequest, PlannerScheduleStop } from '../src/modules/planner/domain/types.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const existing: ActivityMatchRow[] = [
  {
    placeId: 'place-1',
    experienceId: 'exp-1',
    externalKey: 'manual:phuket:big-buddha',
    experienceSlug: 'big-buddha',
    googlePlaceId: 'ChIJ-real',
    destinationId: 'dest',
    cityId: 'city',
    normalizedName: 'big buddha',
  },
];

function candidate(partial: Partial<ExperienceCandidate>): ExperienceCandidate {
  return {
    experienceId: 'exp',
    experienceSlug: 'exp',
    nameEn: 'Exp',
    placeId: 'place',
    placeSlug: 'place',
    areaSlug: 'patong',
    offerId: 'offer',
    offerAvailability: 'available',
    tags: [],
    isFeatured: false,
    ratingValue: null,
    durationMinutes: 60,
    openingWindows: [],
    dietaryOptions: [],
    suitableFor: [],
    accessibilityFacts: [],
    safetyFacts: [],
    minAgeYears: null,
    ageFactKnown: true,
    accessibilityFactKnown: true,
    dietaryFactKnown: true,
    safetyFactKnown: true,
    ...partial,
  };
}

const request = {
  candidateCheckIns: ['2027-03-16'],
  childrenAges: [],
  interests: [],
  interestTags: [],
  restrictions: {
    dietary: [],
    accessibility: [],
    safety: [],
    excludedPlaceIds: [],
    excludedExperienceIds: [],
    excludedTags: [],
    minAgeYears: null,
  },
} as NormalizedPlannerRequest;

test('activity matching prefers google place id, then experience slug on the same venue', () => {
  const byGoogle = findExistingActivity({
    googlePlaceId: 'ChIJ-real',
    externalKey: 'manual:phuket:other',
    experienceSlug: 'other',
    destinationId: 'dest',
    cityId: 'city',
    nameEn: 'Other',
  }, existing);
  assert.equal(byGoogle?.experienceId, 'exp-1');

  const sameVenueNewExperience = findExistingActivity({
    googlePlaceId: null,
    externalKey: 'manual:phuket:big-buddha',
    experienceSlug: 'big-buddha-sunset',
    destinationId: 'dest',
    cityId: 'city',
    nameEn: 'Big Buddha',
  }, existing);
  assert.equal(sameVenueNewExperience?.placeId, 'place-1');
  assert.equal(sameVenueNewExperience?.experienceId, null);
});

test('an activity seed keeps estimates separate from confirmed supplier prices', () => {
  const empty = activitySeedSchema.safeParse({
    formatVersion: 'helm.activity.seed.v1',
    activities: [],
  });
  assert.equal(empty.success, true);

  const partialEstimate = activitySeedSchema.safeParse({
    formatVersion: 'helm.activity.seed.v1',
    activities: [{
      externalKey: 'manual:phuket:example',
      destinationSlug: 'phuket',
      countryCode: 'TH',
      citySlug: 'phuket',
      placeCategory: 'attraction',
      placeSlug: 'example',
      experienceSlug: 'example',
      nameEn: 'Example',
      nameAr: 'مثال',
      estimatedPriceMinMinor: 100,
    }],
  });
  assert.equal(partialEstimate.success, false);

  const unsourcedOffer = activitySeedSchema.safeParse({
    formatVersion: 'helm.activity.seed.v1',
    activities: [{
      externalKey: 'manual:phuket:example',
      destinationSlug: 'phuket',
      countryCode: 'TH',
      citySlug: 'phuket',
      placeCategory: 'activity',
      placeSlug: 'example',
      experienceSlug: 'example',
      nameEn: 'Example',
      nameAr: 'مثال',
      offers: [{
        supplierCode: 'example',
        supplierNameEn: 'Example',
        code: 'adult',
        nameEn: 'Adult',
        priceUnit: 'per_person',
        partyBasis: 'adult',
        amountKind: 'supplier_provided',
        amount: null,
        currency: 'THB',
        sourceUrl: 'https://example.com/rate',
        effectiveFrom: '2026-12-10',
      }],
    }],
  });
  assert.equal(unsourcedOffer.success, false);
});

test('closed and out-of-season activities are not recommended', () => {
  const closed = filterExperienceCandidates([
    candidate({ experienceId: 'closed', experienceSlug: 'closed', isClosed: true }),
    candidate({ experienceId: 'open', experienceSlug: 'open', offerId: 'offer-open' }),
  ], request);
  assert.deepEqual(closed.accepted.map((item) => item.experienceId), ['open']);

  const seasonal = filterExperienceCandidates([
    candidate({ experienceId: 'rain', experienceSlug: 'rain', seasonMonths: [6, 7] }),
  ], request);
  assert.equal(seasonal.accepted.length, 0);
});

test('a stored editorial score and a matching party outrank an otherwise equal activity', () => {
  const plain = candidate({ experienceId: 'b-plain', experienceSlug: 'plain', isFeatured: true, ratingValue: 5 });
  const curated = candidate({ experienceId: 'a-curated', experienceSlug: 'curated', editorialScore: 100 });
  assert.ok(preferenceScoreForExperience(curated, []) > preferenceScoreForExperience(plain, []));

  const ranked = rankExperienceCandidates([
    candidate({ experienceId: 'family', experienceSlug: 'family', suitableParties: ['family'] }),
    candidate({ experienceId: 'couple', experienceSlug: 'couple', suitableParties: ['couple'] }),
  ], [], 'patong', { parties: deriveTravelParties(2, 0, []) });
  assert.equal(ranked[0]?.experienceId, 'couple');
});

test('a free attraction lands in an open gap and is not sold', () => {
  const hotel = { placeId: '11111111-1111-4111-8111-111111111111', areaSlug: 'patong', latitude: null, longitude: null };
  const schedule: PlannerScheduleStop[] = [{
    dayNumber: 1,
    role: 'accommodation',
    startLocal: '14:00',
    endLocal: '15:00',
    placeId: hotel.placeId,
    areaSlug: 'patong',
    durationMinutes: 60,
    label: 'Check-in',
  }];
  const same = applyFreeAttractionVisit({
    schedule,
    nights: 1,
    stay: hotel,
    experiences: [],
    attractions: [],
    places: [hotel],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
  });
  assert.equal(same, schedule);

  const next = applyFreeAttractionVisit({
    schedule,
    nights: 1,
    stay: hotel,
    experiences: [],
    attractions: [{
      experienceId: 'free-1',
      placeId: '22222222-2222-4222-8222-222222222222',
      nameEn: 'Viewpoint',
      areaSlug: 'patong',
      latitude: 7.9,
      longitude: 98.3,
      opens: '08:00',
      closes: '18:00',
      durationMinutes: 60,
    }],
    places: [hotel],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
  });
  const visit = next.find((stop) => stop.placeId === '22222222-2222-4222-8222-222222222222');
  assert.equal(visit?.role, 'rest');
  assert.equal(visit?.label, 'Viewpoint · Free');
  assert.equal(visit?.offerId, undefined);
  assert.equal(visit?.startLocal, '17:00');
});
