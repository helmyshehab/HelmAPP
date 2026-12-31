import assert from 'node:assert/strict';
import test from 'node:test';
import { AppException } from '../src/common/errors/app.exception.ts';
import { parseServiceDetails } from '../src/modules/bookings/demo-booking-service-details.ts';

const flight = {
  airline: 'Mock Air',
  flightNumber: 'MS960',
  departureAt: '2027-03-16T08:00:00+02:00',
  arrivalAt: '2027-03-16T20:30:00+07:00',
  bookingReference: 'CAIBKK',
};

test('flight confirmation still accepts the original required fields', () => {
  assert.deepEqual(parseServiceDetails('flights', flight), flight);
});

test('flight confirmation stores optional IATA airport codes in uppercase', () => {
  assert.deepEqual(
    parseServiceDetails('domestic_flights', {
      ...flight,
      flightNumber: 'DD123',
      departureAirport: 'bkk',
      arrivalAirport: 'hkt',
    }),
    {
      ...flight,
      flightNumber: 'DD123',
      departureAirport: 'BKK',
      arrivalAirport: 'HKT',
    },
  );
});

test('flight confirmation rejects invalid airport codes and unknown fields', () => {
  assert.throws(
    () => parseServiceDetails('flights', { ...flight, departureAirport: 'Cairo' }),
    (error: unknown) =>
      error instanceof AppException &&
      error.detail === 'Service confirmation details are incomplete or invalid',
  );
  assert.throws(
    () => parseServiceDetails('flights', { ...flight, gate: 'A1' }),
    (error: unknown) =>
      error instanceof AppException &&
      error.detail === 'Service confirmation details are incomplete or invalid',
  );
});
