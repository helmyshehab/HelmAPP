import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseNightEdit, type NightVenue } from '../src/modules/bookings/night-edit';

const date = '2027-03-22';
const at = (hm: string) => Date.parse(date + 'T' + hm + ':00+07:00');
const hotel = { latitude: 7.88, longitude: 98.39 };
const dinner: NightVenue = { ...hotel, id: 'fixture-dinner', name: 'Old Town Supper', kind: 'dinner',
  address: 'Mock Old Town address', lowMinor: 32_000, highMinor: 55_000,
  openingHours: { daily: { start: '17:00', end: '22:00' } } };
const lounge: NightVenue = { ...dinner, id: 'fixture-lounge', name: 'Old Town Rooftop', kind: 'nightlife',
  lowMinor: 45_000, highMinor: 75_000 };
const input = { date, now: at('17:00'), hotel, adults: 2, venues: [dinner, lounge], blocked: [] };

test('Night Edit ranks a dinner and a night out with whole-party estimates and return times', () => {
  const choices = chooseNightEdit(input);
  assert.deepEqual(choices.map(({ kind }) => kind), ['dinner', 'nightlife']);
  assert.deepEqual(choices.map(({ lowMinor, highMinor }) => [lowMinor, highMinor]), [[64_000, 110_000], [90_000, 150_000]]);
  assert.deepEqual(choices.map(({ returnLocal }) => returnLocal), ['19:40', '20:40']);
});

test('Night Edit excludes unpriced, closed, distant and conflicting evening options', () => {
  assert.deepEqual(chooseNightEdit({ ...input, blocked: [{ start: at('18:00'), end: at('21:30') }] }), []);
  assert.deepEqual(chooseNightEdit({ ...input, venues: [
    { ...dinner, openingHours: { weekly: { mon: { closed: true } } } },
    { ...lounge, lowMinor: 0 },
    { ...dinner, longitude: hotel.longitude + 0.02 },
  ] }), []);
});
