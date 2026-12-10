import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDailyDiningVisits,
  DEFAULT_MEALS_PER_DAY,
} from '../src/modules/planner/domain/templates/place-nearest-cafe.ts';
import type { PlannerScheduleStop } from '../src/modules/planner/domain/types.ts';
import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture.ts';

const hotel = {
  placeId: '11111111-1111-4111-8111-111111111111',
  areaSlug: 'patong',
  latitude: 7.9,
  longitude: 98.31,
};

function cafe(id: string, name: string): Parameters<typeof applyDailyDiningVisits>[0]['cafes'][number] {
  return {
    placeId: id,
    nameEn: name,
    areaSlug: 'patong',
    latitude: 7.91,
    longitude: 98.32,
    opens: '08:00',
    closes: '22:00',
  };
}

function restWindows(day: number): PlannerScheduleStop[] {
  return [
    {
      dayNumber: day,
      role: 'rest',
      startLocal: '07:00',
      endLocal: '08:30',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      durationMinutes: 90,
      label: 'Morning window',
    },
    {
      dayNumber: day,
      role: 'rest',
      startLocal: '11:30',
      endLocal: '13:00',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      durationMinutes: 90,
      label: 'Midday window',
    },
    {
      dayNumber: day,
      role: 'rest',
      startLocal: '17:00',
      endLocal: '21:00',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      durationMinutes: 240,
      label: 'Evening window',
    },
  ];
}

test('daily dining respects per-day meal cap', () => {
  const schedule = restWindows(1).concat(restWindows(2));
  const cafes = [
    cafe('22222222-2222-4222-8222-222222222222', 'One'),
    cafe('33333333-3333-4333-8333-333333333333', 'Two'),
    cafe('44444444-4444-4444-8444-444444444444', 'Three'),
    cafe('55555555-5555-4555-8555-555555555555', 'Four'),
  ];
  const next = applyDailyDiningVisits({
    schedule,
    checkIn: '2026-03-01',
    nights: 2,
    stay: hotel,
    places: [hotel],
    cafes,
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [],
    maxMealsPerDay: DEFAULT_MEALS_PER_DAY,
  });
  const day1Meals = next.filter((stop) => stop.role === 'meal' && stop.dayNumber === 1);
  const day2Meals = next.filter((stop) => stop.role === 'meal' && stop.dayNumber === 2);
  assert.equal(day1Meals.length, 3);
  assert.equal(day2Meals.length, 3);
  assert.equal(new Set(day1Meals.map((stop) => stop.placeId)).size, 3);
});

test('daily dining can carve into template Free time buffers', () => {
  const experienceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const schedule: PlannerScheduleStop[] = [
    {
      dayNumber: 2,
      role: 'rest',
      startLocal: '08:00',
      endLocal: '08:45',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      durationMinutes: 45,
      label: 'Breakfast / rest window',
    },
    {
      dayNumber: 2,
      role: 'experience',
      startLocal: '09:20',
      endLocal: '12:20',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      experienceId,
      durationMinutes: 180,
      label: 'Morning tour',
    },
    {
      dayNumber: 2,
      role: 'rest',
      startLocal: '12:35',
      endLocal: '13:35',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      durationMinutes: 60,
      label: 'Free time',
    },
    {
      dayNumber: 2,
      role: 'experience',
      startLocal: '15:00',
      endLocal: '16:00',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      experienceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      durationMinutes: 60,
      label: 'Afternoon tour',
    },
    {
      dayNumber: 2,
      role: 'rest',
      startLocal: '16:15',
      endLocal: '17:15',
      placeId: hotel.placeId,
      areaSlug: 'patong',
      durationMinutes: 60,
      label: 'Free time',
    },
  ];
  const cafes = [
    cafe('22222222-2222-4222-8222-222222222222', 'Lunch Spot'),
    cafe('33333333-3333-4333-8333-333333333333', 'Snack Spot'),
    cafe('44444444-4444-4444-8444-444444444444', 'Dinner Spot'),
  ];
  const next = applyDailyDiningVisits({
    schedule,
    checkIn: '2026-03-01',
    nights: 2,
    stay: hotel,
    places: [hotel],
    cafes,
    matrix: PHUKET_TRANSFER_TEST_FIXTURE,
    experiences: [],
    maxMealsPerDay: DEFAULT_MEALS_PER_DAY,
  });
  const day2Meals = next.filter((stop) => stop.role === 'meal' && stop.dayNumber === 2);
  assert.ok(day2Meals.length >= 2, `expected >=2 meals carved into free time, got ${day2Meals.length}`);
  const overlappingFree = next.filter(
    (stop) =>
      stop.role === 'rest' &&
      stop.label === 'Free time' &&
      day2Meals.some(
        (meal) =>
          meal.startLocal < stop.endLocal && meal.endLocal > stop.startLocal,
      ),
  );
  assert.equal(overlappingFree.length, 0);
});