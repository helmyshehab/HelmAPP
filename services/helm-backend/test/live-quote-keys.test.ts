import assert from 'node:assert/strict';
import test from 'node:test';
import {
  flightQuoteEvidenceKey,
  hotelQuoteEvidenceKey,
  LIVE_FLIGHT_FILTER_VERSION,
} from '../src/modules/planner/domain/quotes/live-quote-keys.ts';

test('hotel quote keys isolate property, stay dates, occupancy, and currency', () => {
  const base = {
    placeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    adults: 2,
    children: 0,
    currency: 'USD',
  };
  const a = hotelQuoteEvidenceKey(base);
  const b = hotelQuoteEvidenceKey({ ...base, checkIn: '2027-03-17' });
  const c = hotelQuoteEvidenceKey({ ...base, adults: 1 });
  const d = hotelQuoteEvidenceKey({ ...base, currency: 'EGP' });
  const e = hotelQuoteEvidenceKey({
    ...base,
    placeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  });
  assert.notEqual(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.notEqual(a, e);
  assert.equal(hotelQuoteEvidenceKey(base), a);
  assert.notEqual(a, hotelQuoteEvidenceKey({ ...base, propertyToken: 'room-a' }));
  assert.notEqual(
    hotelQuoteEvidenceKey({ ...base, propertyToken: 'room-a' }),
    hotelQuoteEvidenceKey({ ...base, propertyToken: 'room-b' }),
  );
});

test('flight quote keys isolate route, dates, party, cabin, currency, filter version', () => {
  const base = {
    origin: 'CAI',
    destination: 'HKT',
    checkIn: '2027-03-16',
    checkOut: '2027-03-20',
    adults: 2,
    children: 0,
    cabin: 'economy',
    currency: 'USD',
  };
  const a = flightQuoteEvidenceKey(base);
  assert.match(a, new RegExp(LIVE_FLIGHT_FILTER_VERSION));
  assert.notEqual(a, flightQuoteEvidenceKey({ ...base, origin: 'SSH' }));
  assert.notEqual(a, flightQuoteEvidenceKey({ ...base, checkOut: '2027-03-21' }));
  assert.notEqual(a, flightQuoteEvidenceKey({ ...base, cabin: 'business' }));
  assert.notEqual(
    a,
    flightQuoteEvidenceKey({ ...base, filterVersion: 'other-filter.v1' }),
  );
});
