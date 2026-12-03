import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ItineraryScheduleValidator } from '../src/modules/planner/application/itinerary-schedule.validator.ts';
import { lookupTransferMinutes } from '../src/modules/planner/domain/transfers/phuket-area-transfer-matrix.v1.ts';
import type { PlannerScheduleStop } from '../src/modules/planner/domain/types.ts';

const validator = new ItineraryScheduleValidator(PHUKET_TRANSFER_TEST_FIXTURE);

function baseSchedule(): PlannerScheduleStop[] {
  return [
    {
      dayNumber: 1,
      role: 'accommodation',
      startLocal: '15:00',
      endLocal: '16:00',
      placeId: '11111111-1111-1111-1111-111111111111',
      areaSlug: 'kata',
      durationMinutes: 60,
      label: 'Check-in · Hotel',
    },
    {
      dayNumber: 1,
      role: 'experience',
      startLocal: '16:30',
      endLocal: '19:30',
      experienceId: '22222222-2222-2222-2222-222222222222',
      placeId: '33333333-3333-3333-3333-333333333333',
      areaSlug: 'kata',
      durationMinutes: 180,
      label: 'Sunset',
    },
    {
      dayNumber: 1,
      role: 'meal',
      startLocal: '19:30',
      endLocal: '20:30',
      areaSlug: 'kata',
      placeId: '33333333-3333-3333-3333-333333333333',
      durationMinutes: 60,
      label: 'Meal / rest window',
    },
    {
      dayNumber: 3,
      role: 'accommodation',
      startLocal: '08:00',
      endLocal: '11:00',
      areaSlug: 'kata',
      durationMinutes: 180,
      label: 'Check-out · Hotel',
    },
  ];
}

test('transfer matrix never treats missing edges as zero', () => {
  const missing = lookupTransferMinutes('kata', 'unknown_area', PHUKET_TRANSFER_TEST_FIXTURE);
  assert.equal(missing.minutes, null);
  assert.equal(missing.missing, true);
  const known = lookupTransferMinutes('kata', 'patong', PHUKET_TRANSFER_TEST_FIXTURE);
  assert.equal(known.minutes, 35);
});

test('validator accepts a feasible same-area day', () => {
  const result = validator.validate({
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    nights: 2,
    schedule: baseSchedule(),
    stayAreaSlug: 'kata',
    experienceWindows: new Map([['22222222-2222-2222-2222-222222222222', [{ start: '09:00', end: '21:00' }]]]),
  });
  assert.equal(result.ok, true);
});

test('validator rejects missing transfer duration as infeasible', () => {
  const schedule = baseSchedule();
  schedule[1] = {
    ...schedule[1]!,
    areaSlug: 'not_a_real_area',
    startLocal: '17:00',
    endLocal: '20:00',
  };
  schedule[2] = {
    ...schedule[2]!,
    startLocal: '20:00',
    endLocal: '21:00',
    areaSlug: 'kata',
  };
  const result = validator.validate({
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    nights: 2,
    schedule,
    stayAreaSlug: 'kata',
    minBufferMinutes: 15,
  });
  assert.equal(result.ok, false);
  assert.ok(result.limitations.some((l) => l.code === 'missing_transfer_duration'));
});

test('validator rejects overlaps and duplicates', () => {
  const schedule = baseSchedule();
  schedule.push({
    dayNumber: 1,
    role: 'experience',
    startLocal: '18:00',
    endLocal: '19:00',
    experienceId: '22222222-2222-2222-2222-222222222222',
    areaSlug: 'kata',
    durationMinutes: 60,
    label: 'Dup',
  });
  const result = validator.validate({
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    nights: 2,
    schedule,
    stayAreaSlug: 'kata',
  });
  assert.equal(result.ok, false);
  assert.ok(result.limitations.some((l) => l.code === 'duplicate_stop' || l.code === 'overlap'));
});

test('validator rejects insufficient travel after breakfast, missing area and malformed time', () => {
  const schedule = baseSchedule();
  schedule[1] = { ...schedule[1]!, dayNumber: 2, areaSlug: 'patong', startLocal: '09:00', endLocal: '12:00' };
  schedule[2] = { ...schedule[2]!, dayNumber: 2, areaSlug: 'patong', startLocal: '12:00', endLocal: '13:00' };
  schedule.push({
    dayNumber: 2,
    role: 'rest',
    startLocal: '08:00',
    endLocal: '08:45',
    areaSlug: 'kata',
    durationMinutes: 45,
    label: 'Breakfast at stay',
  });
  const input = {
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    nights: 2,
    schedule,
    stayAreaSlug: 'kata',
    experienceWindows: new Map([['22222222-2222-2222-2222-222222222222', [{ start: '09:00', end: '21:00' }]]]),
  };
  assert.ok(validator.validate(input).limitations.some((item) => item.code === 'infeasible_transfer'));
  schedule[1] = { ...schedule[1]!, areaSlug: undefined };
  assert.ok(validator.validate(input).limitations.some((item) => item.code === 'missing_visit_location'));
  schedule[1] = { ...schedule[1]!, startLocal: 'wrong' };
  assert.ok(validator.validate(input).limitations.some((item) => item.code === 'invalid_time_format'));
});

test('unconfigured runtime matrix cannot validate a distinct-venue transfer', () => {
  const result = new ItineraryScheduleValidator().validate({
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    nights: 2,
    schedule: baseSchedule(),
    stayAreaSlug: 'kata',
    experienceWindows: new Map([['22222222-2222-2222-2222-222222222222', [{ start: '09:00', end: '21:00' }]]]),
  });
  assert.ok(result.limitations.some((item) => item.code === 'missing_transfer_duration'));
});
