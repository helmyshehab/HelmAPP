import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isOpenAtHm,
  listingHoursSpan,
  planningSpanForTripDay,
  weekdayKeyForTripDay,
  windowsForTripDay,
} from '../src/modules/planner/domain/opening-hours.ts';

const goBenz = {
  daily: { start: '17:00', end: '23:59' },
  weekly: {
    mon: { closed: true },
    tue: { windows: [{ start: '17:00', end: '23:59' }] },
    wed: { windows: [{ start: '17:00', end: '23:59' }] },
  },
};

test('weekly and daily opening hours stay backward compatible', () => {
  assert.deepEqual(listingHoursSpan({ daily: { start: '10:00', end: '21:00' } }), {
    start: '10:00',
    end: '21:00',
  });
  assert.deepEqual(weekdayKeyForTripDay('2026-02-09', 1), 'mon');
  assert.deepEqual(windowsForTripDay(goBenz, '2026-02-09', 1), []);
  assert.equal(planningSpanForTripDay(goBenz, '2026-02-10', 1)?.start, '17:00');
  assert.equal(isOpenAtHm(goBenz, '2026-02-09', 1, '18:00'), false);
  assert.equal(isOpenAtHm(goBenz, '2026-02-10', 1, '18:00'), true);
});