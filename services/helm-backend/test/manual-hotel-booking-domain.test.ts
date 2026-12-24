import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptedStayTerms,
  documentContentMatches,
  materialChanges,
  recordManualReservationBody,
  termsVersion,
  voucherProblem,
} from '../src/modules/bookings/domain/manual-stay-reservation.ts';

const constraints = {
  frozenAt: '2026-12-20T02:00:00.000Z',
  itinerary: {
    selectedCheckIn: '2027-03-12',
    selectedCheckOut: '2027-03-15',
    nights: 3,
    answers: { adults: 2 },
    schedule: [{
      role: 'accommodation', label: 'MOCK Umalas Pool Villa', placeId: 'place-1',
      accommodationUnitId: 'unit-1', areaSlug: 'umalas',
    }],
  },
};
const accepted = acceptedStayTerms({
  constraints, serviceKey: 'bali-stay-unit-1', serviceLabel: 'MOCK Umalas Pool Villa · umalas',
  currency: 'EGP', totalMinor: 1_800_000,
});
const booked = (overrides: Record<string, unknown> = {}) => recordManualReservationBody.parse({
  bookingChannel: 'hotel_direct', supplierCostMinor: 1_000_000, supplierCurrency: 'EGP', propertyMatches: true,
  checkInAt: '2027-03-12T15:00:00+08:00', checkOutAt: '2027-03-15T11:00:00+08:00', adults: 2,
  ...overrides,
});
const pdf = Buffer.from('%PDF-1.7\nbody\n%%EOF\n', 'latin1');

test('accepted terms come from the frozen snapshot; unpromised and unconfirmed terms are marked', () => {
  assert.deepEqual(accepted, {
    propertyName: 'MOCK Umalas Pool Villa', placeId: 'place-1', area: 'umalas',
    checkIn: '2027-03-12', checkOut: '2027-03-15', nights: 3, guests: { adults: 2, children: 0 },
    room: { status: 'not_promised', note: 'Property-level stay: no specific room or villa was promised.' },
    meals: { status: 'never_confirmed', note: 'The accepted quote did not confirm any meals.' },
    cancellation: { status: 'never_confirmed', note: 'The accepted quote did not confirm cancellation terms.' },
    acceptedTotal: { currency: 'EGP', totalMinor: 1_800_000 }, frozenAt: '2026-12-20T02:00:00.000Z',
  });
  assert.throws(() => acceptedStayTerms({
    constraints: {}, serviceKey: null, serviceLabel: null, currency: 'EGP', totalMinor: 1,
  }), /missing the stay, dates, or guests/);
});

test('only material differences need the traveler; supplier cost never does', () => {
  assert.deepEqual(materialChanges(accepted, booked({ supplierCostMinor: 2_500_000, supplierCurrency: 'USD' })), []);
  assert.deepEqual(materialChanges(accepted, booked({ room: 'Pool villa', meals: 'Breakfast' })), []);
  const changes = materialChanges(accepted, booked({
    propertyMatches: false, checkInAt: '2027-03-13T15:00:00+08:00', adults: 1, children: 1,
    travelerPriceIncreaseMinor: 50_000, otherMaterialChange: 'Non-refundable rate',
  }));
  assert.deepEqual(changes.map(({ term }) => term), ['property', 'checkIn', 'guests', 'travelerPrice', 'other']);
  const price = changes.find(({ term }) => term === 'travelerPrice')!;
  assert.deepEqual([price.accepted, price.booked], ['EGP 18,000.00', 'EGP 18,500.00']);
  assert.equal(changes.find(({ term }) => term === 'guests')!.booked, '1 adult, 1 child');
});

test('the terms version changes with booked terms but not with cost, channel, reference, or notes', () => {
  const base = booked();
  const version = termsVersion(base, materialChanges(accepted, base));
  const internal = booked({
    supplierCostMinor: 9, bookingChannel: 'bed_bank', confirmationReference: 'X-1', internalNotes: 'note',
  });
  assert.equal(termsVersion(internal, materialChanges(accepted, internal)), version);
  const roomChanged = booked({ room: 'Garden room' });
  assert.notEqual(termsVersion(roomChanged, materialChanges(accepted, roomChanged)), version);
  assert.match(version, /^[0-9a-f]{64}$/);
});

test('record input rejects missing cost, lowercase currency, and reversed dates', () => {
  assert.equal(recordManualReservationBody.safeParse({ ...booked(), supplierCostMinor: 0 }).success, false);
  assert.equal(recordManualReservationBody.safeParse({ ...booked(), supplierCurrency: 'egp' }).success, false);
  assert.equal(recordManualReservationBody.safeParse({ ...booked(), checkOutAt: '2027-03-12T20:00:00+08:00' }).success, false);
  assert.equal(recordManualReservationBody.safeParse({ ...booked(), unknown: true }).success, false);
  assert.equal(booked({ confirmationReference: '   ' }).confirmationReference, null);
});

test('vouchers must be complete PDFs; other documents must match their declared type', () => {
  const file = (buffer: Buffer, mimetype = 'application/pdf') => ({ buffer, mimetype, size: buffer.length });
  assert.equal(voucherProblem(file(pdf), 10_000), null);
  assert.equal(voucherProblem(file(pdf, 'image/png'), 10_000), 'Vouchers must be PDF files');
  assert.equal(voucherProblem(file(Buffer.from('hello')), 10_000), 'The voucher is not a valid PDF');
  assert.equal(voucherProblem(file(pdf.subarray(0, 12)), 10_000), 'The voucher PDF is incomplete');
  assert.equal(voucherProblem(file(Buffer.alloc(0)), 10_000), 'The voucher file is empty');
  assert.match(voucherProblem(file(pdf), 5)!, /exceeds maximum size/);
  assert.equal(documentContentMatches(pdf, 'application/pdf'), true);
  assert.equal(documentContentMatches(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'), true);
  assert.equal(documentContentMatches(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'), true);
  assert.equal(documentContentMatches(Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), 'image/webp'), true);
  assert.equal(documentContentMatches(pdf, 'image/png'), false);
});
