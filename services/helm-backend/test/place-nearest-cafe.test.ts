import assert from 'node:assert/strict';
import test from 'node:test';
import { applyNearestCafeVisit } from '../src/modules/planner/domain/templates/place-nearest-cafe.ts';
import type { PlannerScheduleStop } from '../src/modules/planner/domain/types.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const hotel = {
  placeId: '11111111-1111-4111-8111-111111111111',
  areaSlug: 'patong',
  latitude: null,
  longitude: null,
};
const cafe = {
  placeId: '22222222-2222-4222-8222-222222222222',
  nameEn: 'Cafe Phuket Viewpoint',
  areaSlug: 'patong',
  latitude: 7.920069,
  longitude: 98.280521,
  opens: '10:30',
  closes: '19:30',
};
const phiPhi = '33333333-3333-4333-8333-333333333333';
const jamesBond = '44444444-4444-4444-8444-444444444444';
const checkIn = '2026-03-02';

function stop(partial: PlannerScheduleStop): PlannerScheduleStop {
  return partial;
}

test('cafe lands on the free Patong day, not a full-day tour', () => {
  const schedule = applyNearestCafeVisit({
    checkIn,
    nights: 4,
    stay: hotel,
    places: [hotel],
    cafes: [cafe],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [
      { experienceId: phiPhi, fixedHotelPickup: { hotelPlaceId: hotel.placeId } },
      { experienceId: jamesBond, fixedHotelPickup: { hotelPlaceId: hotel.placeId } },
    ],
    schedule: [
      stop({
        dayNumber: 1, role: 'accommodation', startLocal: '14:00', endLocal: '15:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 60, label: 'Check-in',
      }),
      stop({
        dayNumber: 2, role: 'rest', startLocal: '06:00', endLocal: '06:45',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 45, label: 'Breakfast / rest window',
      }),
      stop({
        dayNumber: 2, role: 'experience', startLocal: '07:00', endLocal: '15:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 480,
        experienceId: phiPhi, label: 'Phi Phi · Hotel pickup',
      }),
      stop({
        dayNumber: 3, role: 'rest', startLocal: '08:00', endLocal: '08:45',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 45, label: 'Breakfast / rest window',
      }),
      stop({
        dayNumber: 3, role: 'experience', startLocal: '09:00', endLocal: '18:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 540,
        experienceId: jamesBond, label: 'James Bond · Hotel pickup',
      }),
      stop({
        dayNumber: 4, role: 'rest', startLocal: '08:00', endLocal: '08:45',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 45, label: 'Breakfast / rest window',
      }),
    ],
  });
  const visit = schedule.find((item) => item.placeId === cafe.placeId);
  assert.ok(visit);
  assert.equal(visit.dayNumber, 4);
  assert.equal(visit.role, 'meal');
  assert.equal(visit.startLocal, '18:30');
  assert.equal(visit.endLocal, '19:30');
  assert.equal(visit.label, 'Cafe Phuket Viewpoint · Paid locally');
  assert.equal(visit.offerId, undefined);
});

test('a nearer published place beats a free day at the hotel', () => {
  const kamalaPlace = {
    placeId: '55555555-5555-4555-8555-555555555555',
    areaSlug: 'kamala',
    latitude: 7.921,
    longitude: 98.281,
  };
  const hotelWithPin = { ...hotel, latitude: 7.896, longitude: 98.296 };
  const schedule = applyNearestCafeVisit({
    checkIn,
    nights: 2,
    stay: hotelWithPin,
    places: [hotelWithPin, kamalaPlace],
    cafes: [cafe],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [],
    schedule: [
      stop({
        dayNumber: 1, role: 'accommodation', startLocal: '14:00', endLocal: '15:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 60, label: 'Check-in',
      }),
      stop({
        dayNumber: 2, role: 'experience', startLocal: '11:00', endLocal: '13:00',
        placeId: kamalaPlace.placeId, areaSlug: 'kamala', durationMinutes: 120,
        experienceId: '66666666-6666-4666-8666-666666666666', label: 'Kamala walk',
      }),
    ],
  });
  const visit = schedule.find((item) => item.placeId === cafe.placeId);
  assert.equal(visit?.dayNumber, 2);
  assert.equal(visit?.startLocal, '18:30');
});

test('missing transfer duration leaves the schedule unchanged', () => {
  const schedule = [
    stop({
      dayNumber: 1, role: 'accommodation', startLocal: '14:00', endLocal: '15:00',
      placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 60, label: 'Check-in',
    }),
  ];
  const next = applyNearestCafeVisit({
    checkIn,
    nights: 1,
    stay: hotel,
    places: [hotel],
    cafes: [cafe],
    matrix: {},
    experiences: [],
    schedule,
  });
  assert.equal(next, schedule);
});

test('a hard cap skips an unknown or fine-dining price, and a matching tag wins a tie', () => {
  const expensive = {
    ...cafe,
    placeId: '77777777-7777-4777-8777-777777777777',
    nameEn: 'Expensive view',
    priceLevel: 4,
    tags: ['ocean_view'],
  };
  const unknown = {
    ...cafe,
    placeId: '88888888-8888-4888-8888-888888888888',
    nameEn: 'Unknown price',
    priceLevel: null,
    tags: ['ocean_view'],
  };
  const local = {
    ...cafe,
    placeId: '99999999-9999-4999-8999-999999999999',
    nameEn: 'Local cafe',
    priceLevel: 2,
    tags: ['local_food'],
  };
  const sunset = {
    ...cafe,
    placeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    nameEn: 'Sunset cafe',
    priceLevel: 2,
    tags: ['sunset'],
    curationCategories: ['instagrammable_best_views'],
  };
  const base = {
    checkIn,
    nights: 1,
    stay: hotel,
    places: [hotel],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [],
    interestTags: ['sunset'],
    schedule: [
      stop({
        dayNumber: 1, role: 'accommodation', startLocal: '14:00', endLocal: '15:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 60, label: 'Check-in',
      }),
    ],
  };
  const capped = applyNearestCafeVisit({ ...base, budgetKind: 'hard_cap', cafes: [expensive, unknown] });
  assert.equal(capped.find((item) => item.role === 'meal'), undefined);

  const chosen = applyNearestCafeVisit({
    ...base,
    budgetKind: 'target',
    cafes: [local, sunset],
  });
  const visit = chosen.find((item) => item.role === 'meal');
  assert.equal(visit?.placeId, sunset.placeId);
});

test('standard meal estimate is the default, and fine dining uses premium', () => {
  const lowerStandard = {
    ...cafe,
    placeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    nameEn: 'Lower standard',
    standardMealMinor: 40000,
    premiumMealMinor: 90000,
  };
  const lowerPremium = {
    ...cafe,
    placeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    nameEn: 'Lower premium',
    standardMealMinor: 70000,
    premiumMealMinor: 50000,
  };
  const base = {
    checkIn,
    nights: 1,
    stay: hotel,
    places: [hotel],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [],
    cafes: [lowerPremium, lowerStandard],
    schedule: [
      stop({
        dayNumber: 1, role: 'accommodation', startLocal: '14:00', endLocal: '15:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 60, label: 'Check-in',
      }),
    ],
  };
  const standard = applyNearestCafeVisit(base);
  assert.equal(standard.find((item) => item.role === 'meal')?.placeId, lowerStandard.placeId);
  const premium = applyNearestCafeVisit({ ...base, interestTags: ['fine_dining'] });
  assert.equal(premium.find((item) => item.role === 'meal')?.placeId, lowerPremium.placeId);
});

test('a stated dietary conflict is not recommended', () => {
  const notHalal = { ...cafe, halalStatus: 'not_halal' };
  const schedule = applyNearestCafeVisit({
    checkIn,
    nights: 1,
    stay: hotel,
    places: [hotel],
    cafes: [notHalal],
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [],
    interestTags: ['halal'],
    schedule: [
      stop({
        dayNumber: 1, role: 'accommodation', startLocal: '14:00', endLocal: '15:00',
        placeId: hotel.placeId, areaSlug: 'patong', durationMinutes: 60, label: 'Check-in',
      }),
    ],
  });
  assert.equal(schedule.find((item) => item.role === 'meal'), undefined);
});
