import assert from 'node:assert/strict';
import test from 'node:test';
import { bookingFulfillmentStatus, canOpenTripMode } from '../src/modules/bookings/domain/booking-fulfillment';

const bookedFlight = { status: 'confirmed' };
const pendingTransfer = { status: 'pending' };
const cancelledStay = { status: 'needs_attention', cancelled: true };
const otherAttention = { status: 'needs_attention' };

test('Trip Mode opens for a paid confirmed booking, including a legacy grouped service', () => {
  const services = [bookedFlight];
  const status = bookingFulfillmentStatus(services);
  assert.equal(status, 'confirmed');
  assert.equal(canOpenTripMode('deposit_paid', services, status), true);
  assert.equal(canOpenTripMode('paid_in_full', services, status), true);
  assert.equal(canOpenTripMode('awaiting_payment', services, status), false);
});

test('a supplier cancellation keeps remaining confirmed services accessible', () => {
  const services = [bookedFlight, pendingTransfer, cancelledStay];
  const status = bookingFulfillmentStatus(services);
  assert.equal(status, 'awaiting_operations');
  assert.equal(canOpenTripMode('paid_in_full', services, status), true);
});

test('pending, empty and unrelated attention bookings keep Trip Mode locked', () => {
  for (const services of [
    [],
    [bookedFlight, pendingTransfer],
    [cancelledStay, pendingTransfer],
    [bookedFlight, cancelledStay, otherAttention],
  ]) {
    const status = bookingFulfillmentStatus(services);
    assert.equal(status, 'awaiting_operations');
    assert.equal(canOpenTripMode('paid_in_full', services, status), false);
  }
});
