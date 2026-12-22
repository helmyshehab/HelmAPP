import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  SupplierBookingLookup,
  SupplierBookingPort,
  SupplierBookingRequest,
  SupplierBookingResult,
  SupplierCancellationRequest,
  SupplierCancellationResult,
} from '../../ports/supplier-booking.port';

/**
 * Outcome of the next call that is not a replay. `lost_response` records the outcome at the supplier and then
 * throws, as when the supplier answered but the response never arrived.
 */
export type MockSupplierOutcome = 'accept' | 'decline' | 'unreachable' | 'lost_response';

const MOCK_SUPPLIER = 'mock';

/**
 * MOCK supplier — books and cancels in memory only, for the `mock` supplier only. Repeated calls with the same
 * idempotency key return the first outcome, as a real supplier must. Not for production.
 */
@Injectable()
export class MockSupplierBookingAdapter implements SupplierBookingPort {
  readonly mock = true;
  /** Test seams: outcomes for the next new calls (default accept), and every call received. */
  readonly bookScript: MockSupplierOutcome[] = [];
  readonly cancelScript: MockSupplierOutcome[] = [];
  readonly lookupScript: Array<'answer' | 'unreachable'> = [];
  readonly calls: Array<{ op: 'book' | 'cancel' | 'lookup'; idempotencyKey: string }> = [];
  private readonly bookings = new Map<string, SupplierBookingResult>();
  private readonly cancellations = new Map<string, SupplierCancellationResult>();

  async book(request: SupplierBookingRequest): Promise<SupplierBookingResult> {
    this.calls.push({ op: 'book', idempotencyKey: request.idempotencyKey });
    if (request.supplier !== MOCK_SUPPLIER) throw new Error('MOCK: only the mock supplier can be booked');
    const prior = this.bookings.get(request.idempotencyKey);
    if (prior) return prior;
    const outcome = this.bookScript.shift() ?? 'accept';
    if (outcome === 'unreachable') throw new Error('MOCK: supplier unreachable');
    const result: SupplierBookingResult = outcome === 'decline'
      ? { status: 'failed', reason: 'MOCK: supplier declined the booking' }
      : { status: 'confirmed', supplierBookingRef: `MOCK-BK-${shortHash(request.idempotencyKey)}` };
    this.bookings.set(request.idempotencyKey, result);
    if (outcome === 'lost_response') throw new Error('MOCK: supplier response lost');
    return result;
  }

  async lookupBooking(request: { idempotencyKey: string; supplier: string }): Promise<SupplierBookingLookup> {
    this.calls.push({ op: 'lookup', idempotencyKey: request.idempotencyKey });
    if (request.supplier !== MOCK_SUPPLIER) throw new Error('MOCK: only the mock supplier can be looked up');
    if ((this.lookupScript.shift() ?? 'answer') === 'unreachable') throw new Error('MOCK: supplier unreachable');
    return this.bookings.get(request.idempotencyKey) ?? { status: 'not_found' };
  }

  async cancel(request: SupplierCancellationRequest): Promise<SupplierCancellationResult> {
    this.calls.push({ op: 'cancel', idempotencyKey: request.idempotencyKey });
    if (request.supplier !== MOCK_SUPPLIER) throw new Error('MOCK: only the mock supplier can be cancelled');
    const prior = this.cancellations.get(request.idempotencyKey);
    if (prior) return prior;
    const known = [...this.bookings.values()].some((booking) =>
      booking.status === 'confirmed' && booking.supplierBookingRef === request.supplierBookingRef);
    const outcome = known ? this.cancelScript.shift() ?? 'accept' : 'decline';
    if (outcome === 'unreachable') throw new Error('MOCK: supplier unreachable');
    const result: SupplierCancellationResult = outcome === 'decline'
      ? { status: 'failed', reason: known ? 'MOCK: supplier refused the cancellation' : 'MOCK: unknown supplier booking' }
      : { status: 'cancelled', supplierCancellationRef: `MOCK-CX-${shortHash(request.idempotencyKey)}`, penaltyMinor: 0 };
    // A refusal is not final: a later retry with the same key may be accepted.
    if (result.status === 'cancelled') this.cancellations.set(request.idempotencyKey, result);
    if (outcome === 'lost_response') throw new Error('MOCK: supplier response lost');
    return result;
  }
}

function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12).toUpperCase();
}
