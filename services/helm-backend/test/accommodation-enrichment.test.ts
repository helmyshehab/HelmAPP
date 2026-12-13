import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accommodationWindows, parseAccommodationCandidates, readAccommodationPrice,
  resolveAccommodationProperty, summarizePrices, verifyAccommodationDetail,
} from '../src/modules/catalog/domain/accommodation-enrichment.ts';

const candidate = parseAccommodationCandidates({ records: [{
  id: 'HLM-BKK-APT-001', name: 'Bangkok Example Suites', country: 'Thailand', city: 'Bangkok',
  candidate_type: 'managed_apartment_candidate', target_tier: 'core', target_nightly_usd: [60, 70],
  is_published: false, verified_data: {},
}] })[0]!;

const property = {
  name: candidate.name, property_token: 'one', address: 'Bangkok, Thailand',
  gps_coordinates: { latitude: 13.730, longitude: 100.560 },
};

test('import preserves the HELM identity and rejects duplicated or pre-published records', () => {
  assert.equal(candidate.id, 'HLM-BKK-APT-001');
  assert.throws(() => parseAccommodationCandidates({ records: [candidate, candidate] }), /duplicate/);
  assert.throws(() => parseAccommodationCandidates({ records: [{ ...candidate, is_published: true }] }));
});

test('matching verifies exact name, city, token and a stable details location', () => {
  assert.deepEqual(resolveAccommodationProperty(candidate, {
    properties: [{ ...property, name: candidate.name + ' Riverside' }, property, property],
  }), { property });
  assert.deepEqual(resolveAccommodationProperty(candidate, {
    properties: [property, { ...property, property_token: 'two' }],
  }), { reason: 'multiple_exact_properties' });
  assert.deepEqual(resolveAccommodationProperty(candidate, {
    properties: [{ ...property, gps_coordinates: { latitude: 7.9, longitude: 98.33 } }],
  }), { reason: 'no_exact_name_and_location' });
  assert.equal(verifyAccommodationDetail(candidate, property, { ...property, property_token: 'two' }), null);
  assert.equal(verifyAccommodationDetail(candidate, property, {
    ...property, gps_coordinates: { ...property.gps_coordinates, latitude: 13.755 },
  }), null);
  assert.deepEqual(verifyAccommodationDetail(candidate, property, property), property);
});

test('a corroborated official alias still requires the provider coordinates to agree', () => {
  const official = {
    canonicalName: 'Bangkok Example Suites Resort', address: 'Bangkok, Thailand',
    coordinates: property.gps_coordinates, sourceUrl: 'https://example.test/hotel', verifiedOn: '2026-12-13',
  };
  const alias = { ...property, name: official.canonicalName };
  assert.deepEqual(resolveAccommodationProperty(candidate, { properties: [alias] }, official), { property: alias });
  assert.deepEqual(resolveAccommodationProperty(candidate, { properties: [{
    ...alias, gps_coordinates: { latitude: 13.755, longitude: 100.560 },
  }] }, official), { reason: 'no_exact_name_and_location' });
});

test('price observation requires explicit taxes and the requested property, market and stay', () => {
  const window = { checkIn: '2027-01-04', checkOut: '2027-01-07' };
  const params = { gl: 'us', currency: 'USD', check_in_date: window.checkIn, check_out_date: window.checkOut,
    adults: '2', children: 0 };
  const response = {
    ...property, search_parameters: params, search_metadata: { id: 'search-123', status: 'Success' },
    total_rate: { extracted_before_taxes_fees: 90, extracted_after_taxes_fees: 113.9 },
  };
  assert.deepEqual(readAccommodationPrice(response, window, 'us', 'one'),
    { searchId: 'search-123', totalMinor: 11390, beforeTaxesMinor: 9000 });
  assert.equal(readAccommodationPrice(response, window, 'eg', 'one'), null);
  assert.equal(readAccommodationPrice(response, window, 'us', 'two'), null);
  assert.equal(readAccommodationPrice(response, { ...window, checkOut: '2027-01-08' }, 'us', 'one'), null);
  assert.equal(readAccommodationPrice({
    ...response, search_parameters: { ...params, adults: 1 },
  }, window, 'us', 'one'), null);
  assert.equal(readAccommodationPrice({
    ...response, total_rate: { extracted_display_price: 113.9 },
  }, window, 'us', 'one'), null);
});

test('forward pricing uses three-night stays and reports sample size and limited confidence', () => {
  const now = new Date('2026-12-13T00:00:00Z');
  const windows = accommodationWindows(now, 12, true);
  assert.equal(windows.length, 24);
  assert.deepEqual(windows.slice(0, 2), [
    { checkIn: '2027-01-04', checkOut: '2027-01-07' },
    { checkIn: '2027-01-01', checkOut: '2027-01-04' },
  ]);
  assert.equal(windows.at(-1)?.checkIn.slice(0, 7), '2027-12');
  assert.equal(summarizePrices([]), null);
  assert.equal(summarizePrices([100])?.confidence, 'insufficient');
  assert.deepEqual(summarizePrices([200, 100]),
    { count: 2, min: 100, max: 200, average: 150, median: 150, confidence: 'limited' });
});

test('Krabi requires a nonconflicting address and keeps hotel and vacation-rental listings distinct', () => {
  const krabi = parseAccommodationCandidates({ records: [{
    ...candidate, id: 'krabi_example', city: 'Krabi', name: 'Example Resort',
    target_tier: undefined, target_nightly_usd: undefined,
  }] })[0]!;
  const official = {
    canonicalName: krabi.name, address: '39 Moo 2, Railay Beach, Krabi 81000',
    sourceUrl: 'https://www.example.test/contact', verifiedOn: '2026-12-13',
  };
  const hotel = {
    name: krabi.name, property_token: 'resort', link: 'https://example.test/',
    gps_coordinates: { latitude: 8.01, longitude: 98.84 },
  };
  const selected = resolveAccommodationProperty(krabi, { properties: [
    { ...hotel, type: 'hotel' },
    { ...hotel, property_token: 'villa', type: 'vacation rental' },
  ] }, official, 'hotel');
  assert.deepEqual(selected, { property: hotel });
  const detail = { ...hotel, address: '39 Ao Nang, Krabi 81180' };
  assert.deepEqual(verifyAccommodationDetail(krabi, hotel, detail, official), detail);
  assert.equal(verifyAccommodationDetail(krabi, hotel, { ...detail, link: 'https://example.org/' }, official), null);
  assert.equal(verifyAccommodationDetail(krabi, hotel, { ...detail, address: '139 Ao Nang, Krabi 81180' }, official), null);
});
