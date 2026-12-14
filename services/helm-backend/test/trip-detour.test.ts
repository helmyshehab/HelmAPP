import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findTripDetour } from '../src/modules/bookings/trip-detour';

const date = '2027-03-20';
const at = (hm: string) => Date.parse(date + 'T' + hm + ':00+07:00');
const anchor = { latitude: 8.066, longitude: 98.916 };
const venue = { id: 'fixture-cafe', name: 'Mock indoor Krabi café', latitude: 8.067, longitude: 98.916,
  openingHours: { daily: { start: '08:00', end: '17:00' } }, lowMinor: 9_000, highMinor: 13_000 };
const input = { date, now: at('08:50'), adults: 2, anchor, venues: [venue],
  fixed: { id: 'pickup', label: 'Emerald Pool tour', at: at('10:00'), pointName: 'Krabi Seabass Hotel lobby' },
};
const outing = { label: 'Riverside walk', starts: at('09:00'), ends: at('09:30'), flexible: true };

test('rain rescue can set aside an overlapping outing and protects the paid pickup', () => {
  const result = findTripDetour({ ...input, mode: 'rescue', blocks: [outing] });
  assert.equal(result?.fixedAt, '2027-03-20T03:00:00.000Z');
  assert.deepEqual(result?.removed, ['Riverside walk']);
  assert.equal(result?.leaveBy, '09:38');
  assert.deepEqual([result?.lowMinor, result?.highMinor], [18_000, 26_000]);
  assert.equal(findTripDetour({ ...input, mode: 'rescue', blocks: [{...outing, flexible: false}] }), null);
});

test('a detour keeps every existing stop and requires an open nearby venue and a safe gap', () => {
  assert.equal(findTripDetour({ ...input, mode: 'detour', blocks: [outing] }), null);
  assert.deepEqual(findTripDetour({ ...input, mode: 'detour', blocks: [] })?.removed, []);
  assert.equal(findTripDetour({ ...input, mode: 'detour', blocks: [], now: at('09:20') }), null);
  assert.equal(findTripDetour({ ...input, mode: 'detour', blocks: [],
    venues: [{ ...venue, openingHours: { weekly: { sat: { closed: true } } } }] }), null);
  assert.equal(findTripDetour({ ...input, mode: 'detour', blocks: [],
    venues: [{ ...venue, longitude: venue.longitude + 0.1 }] }), null);
});
