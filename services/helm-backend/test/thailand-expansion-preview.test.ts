import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { previewThailandExpansion, priceThailandExpansionDemo, type TransferEstimate } from '../src/modules/planner/domain/thailand-expansion-preview';

const source = JSON.parse(readFileSync(new URL(
  '../../../data/imports/thailand/krabi/thailand-expansion-staging.v1.json', import.meta.url,
), 'utf8')) as { transfers: TransferEstimate[]; places: Array<{ category: string; publish: boolean }> };
const bangkok = { city: 'bangkok', nights: 3, zone: 'Asok', arrivalAirport: 'BKK', departureAirport: 'DMK' } as const;
const phuket = { city: 'phuket', nights: 3, zone: 'Patong Beach', arrivalAirport: 'HKT', departureAirport: 'HKT' } as const;
const krabi = { city: 'krabi', nights: 3, zone: 'Railay', arrivalAirport: 'KBV', departureAirport: 'KBV' } as const;
const base = { checkIn: '2027-03-16', adults: 2 };

test('all seven combinations have consecutive stays and return to Cairo from the last city', () => {
  const combinations = [[bangkok], [krabi], [phuket], [bangkok, krabi], [bangkok, phuket],
    [krabi, phuket], [bangkok, krabi, phuket]];
  for (const segments of combinations) {
    const plan = previewThailandExpansion({ ...base, segments: [...segments].reverse() }, source.transfers);
    assert.deepEqual(plan.stays.map(({ city }) => city), segments.map(({ city }) => city));
    assert.equal(plan.international[0]?.from, 'CAI');
    assert.equal(plan.international[1]?.from, segments.at(-1)?.city);
    assert.equal(plan.international[1]?.to, 'CAI');
    assert.ok(plan.stays.slice(1).every((stay, previous) => stay.checkIn === plan.stays[previous]?.checkOut));
    assert.equal(plan.bookable, false);
  }
});

test('airport legs follow selected airports and leave Railay boat pricing pending', () => {
  const plan = previewThailandExpansion({ ...base, segments: [bangkok, krabi, phuket] }, source.transfers);
  assert.equal(plan.stays.at(-1)?.checkOut, '2027-03-25');
  assert.deepEqual(plan.airportTransfers.map(({ airport }) => airport), ['BKK', 'DMK', 'KBV', 'HKT']);
  assert.equal(plan.airportTransfers[2]?.road.estimateMinor, 70000);
  assert.equal(plan.airportTransfers[2]?.boat?.estimateMinor, null);
  assert.equal(plan.airportTransfers[3]?.road.estimateMinor, 85000);
});

test('booked boat inclusions suppress duplicate pier transfers and bad weather retains Railay access', () => {
  const segments = [krabi, phuket];
  const boat = previewThailandExpansion({
    ...base, segments, boat: { status: 'available', includesPickup: true, includesDropoff: true },
  }, source.transfers);
  assert.equal(boat.legs[0]?.needsSeparatePickup, false);
  assert.equal(boat.legs[0]?.needsSeparateDropoff, false);
  const road = previewThailandExpansion({ ...base, segments, boat: { status: 'unavailable' } }, source.transfers);
  assert.equal(road.legs[0]?.mode, 'private_road_transfer');
  assert.equal(road.legs[0]?.needsRailayBoatAccess, true);
});

test('unknown zones and larger party requirements remain pending, without guessed prices', () => {
  const plan = previewThailandExpansion({
    ...base, adults: 3, segments: [{ ...phuket, zone: 'unknown' }, bangkok],
  }, source.transfers);
  assert.equal(plan.airportTransfers[0]?.road.status, 'capacity_review');
  assert.equal(plan.airportTransfers[2]?.road.status, 'zone_or_airport_review');
  assert.equal(plan.packageTotal, null);
  assert.equal(source.places.filter(({ category }) => category === 'accommodation').length, 26);
  assert.ok(source.places.every(({ publish }) => !publish));
});


test('three-city mock price responds to room upgrades, activities, and night allocation', () => {
  const make = (nights: number) => previewThailandExpansion({
    ...base, segments: [bangkok, { ...krabi, nights }, phuket],
  }, source.transfers);
  const estimate = (nights: number, upgrade = false, includeActivity = true) =>
    priceThailandExpansionDemo(make(nights), 2, { upgrade, includeActivity, budgetEgp: 120000 });
  const standard = estimate(3);
  assert.equal(standard.bookable, false);
  assert.equal(standard.accommodationsConfirmed, false);
  assert.equal(standard.syntheticPricing, true);
  assert.equal(estimate(3, true).packageTotal.totalMinor - standard.packageTotal.totalMinor,
    standard.packageTotal.upgradeDifferenceMinor);
  assert.equal(standard.packageTotal.totalMinor - estimate(3, false, false).packageTotal.totalMinor,
    standard.activity.priceMinor);
  assert.equal(estimate(4).packageTotal.totalMinor - standard.packageTotal.totalMinor, 370000);
});
