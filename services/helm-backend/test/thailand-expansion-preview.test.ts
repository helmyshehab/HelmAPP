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

test('a cheaper hotel reprices its activity travel and a tight cap omits activities cleanly', () => {
  const mockPricing = { upgrade: false, includeActivity: true, activitySelections: {}, budgetEgp: 120000 };
  const segments = [bangkok, { ...krabi, zone: 'krabi-town' }, phuket];
  const price = (hotel: 'marina-phuket' | 'peranakan-boutique', budgetEgp: number) => {
    const options = { ...mockPricing, phuketHotel: hotel, budgetEgp };
    return priceThailandExpansionDemo(previewThailandExpansion({ ...base, segments, mockPricing: options }, source.transfers),
      2, options);
  };
  const marina = price('marina-phuket', 120000);
  const oldTown = price('peranakan-boutique', 120000);
  assert.equal(oldTown.activities.length, 3);
  assert.equal(new Set(oldTown.activities.map(({ city }) => city)).size, 3);
  assert.equal(oldTown.packageTotal.totalMinor - marina.packageTotal.totalMinor,
    marina.phuketHotelOptions.find(({ id }) => id === 'peranakan-boutique')?.differenceMinor);
  assert.equal(marina.activities.find(({ city }) => city === 'phuket')!.priceMinor -
    oldTown.activities.find(({ city }) => city === 'phuket')!.priceMinor, 100_000);
  const tight = price('peranakan-boutique', 108000);
  assert.equal(tight.activities.length, 2);
  assert.ok(tight.packageTotal.withinBudget);
  const krabiOption = tight.activityOptions.find(({ city }) => city === 'krabi')!;
  assert.equal(krabiOption.selected, false);
  assert.equal(krabiOption.extraBudgetMinor,
    tight.packageTotal.totalMinor + krabiOption.priceMinor - 10_800_000);
  assert.ok(tight.days.every(({ activity }) => activity?.city !== 'krabi'));
});

test('the recommended hotel is affordable and ranked tours take priority over cheaper optional entries', () => {
  const route = { ...base, segments: [bangkok, { ...krabi, zone: 'krabi-town' }, phuket] };
  const make = (budgetEgp: number, selectedActivityIds?: Array<'phuket-james-bond' | 'phuket-phi-phi'>) => {
    const mockPricing = { rankedActivities: true, includeActivity: true, upgrade: false, budgetEgp, selectedActivityIds };
    return priceThailandExpansionDemo(previewThailandExpansion({ ...route, mockPricing }, source.transfers), 2, mockPricing);
  };
  const empty = make(120000, []);
  const recommendation = make(Math.ceil(empty.packageTotal.totalMinor / 100) + 6300);
  assert.equal(recommendation.stays.at(-1)?.hotelId, 'peranakan-boutique');
  assert.equal(recommendation.activities[0]?.tier, 'top_tier');
  assert.equal(recommendation.packageTotal.withinBudget, true);
  const both = make(130000, ['phuket-james-bond', 'phuket-phi-phi']);
  assert.equal(both.activities.length, 2);
  assert.equal(new Set(both.activities.map(({ date }) => date)).size, 2);
  const removed = make(130000, ['phuket-phi-phi']);
  assert.equal(both.packageTotal.totalMinor - removed.packageTotal.totalMinor, 2150 * 160 * 2);
});

test('the optional named hotel can exceed the cap only after acceptance and within the upgrade allowance', () => {
  const route = { ...base, segments: [bangkok, { ...krabi, zone: 'krabi-town' }, phuket] };
  const common = { rankedActivities: true, upgrade: false, includeActivity: true,
    selectedActivityIds: ['emerald-pool' as const] };
  const quote = (mockPricing: typeof common & { budgetEgp?: number; phuketHotel?: 'marina-phuket'; acceptHotelUpgrade?: boolean }) =>
    priceThailandExpansionDemo(previewThailandExpansion({ ...route, mockPricing }, source.transfers), 2, mockPricing);
  const budgetEgp = Math.ceil(quote(common).packageTotal.totalMinor / 100);
  const baseOption = quote({ ...common, budgetEgp });
  assert.ok(baseOption.packageTotal.checkoutAllowed);
  const marina = { ...common, budgetEgp, phuketHotel: 'marina-phuket' as const };
  assert.equal(quote(marina).packageTotal.checkoutAllowed, false);
  const accepted = quote({ ...marina, acceptHotelUpgrade: true });
  assert.equal(accepted.packageTotal.withinBudget, false);
  assert.equal(accepted.packageTotal.checkoutAllowed, true);
  assert.equal(accepted.packageTotal.totalMinor, baseOption.phuketHotelOptions.find(({ upgrade }) => upgrade)?.tripTotalMinor);
  assert.equal(quote({ ...marina, budgetEgp: 85000, acceptHotelUpgrade: true }).packageTotal.checkoutAllowed, false);
});
