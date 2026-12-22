export type SupplierBookingRequest = {
  /** The supplier must treat repeated calls with the same key as one booking. */
  idempotencyKey: string;
  supplier: string;
  supplierPropertyRef: string;
  supplierUnitRef: string;
  supplierRatePlanRef: string;
  supplierQuoteRef: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  childAges: number[];
  currency: string;
  totalMinor: number;
};

export type SupplierBookingResult =
  | { status: 'confirmed'; supplierBookingRef: string }
  | { status: 'failed'; reason: string };

export type SupplierCancellationRequest = {
  /** The supplier must treat repeated calls with the same key as one cancellation. */
  idempotencyKey: string;
  supplier: string;
  supplierBookingRef: string;
};

export type SupplierCancellationResult =
  | { status: 'cancelled'; supplierCancellationRef: string; penaltyMinor: number }
  | { status: 'failed'; reason: string };

/** What the supplier holds for an earlier booking request; `not_found` means it never booked that key. */
export type SupplierBookingLookup =
  | { status: 'confirmed'; supplierBookingRef: string }
  | { status: 'failed'; reason: string }
  | { status: 'not_found' };

/**
 * Port for booking and cancelling a stay with its supplier. A thrown error means the outcome is unknown, so the
 * caller keeps the request open and retries with the same idempotency key. Real suppliers require Helmy approval.
 */
export interface SupplierBookingPort {
  readonly mock: boolean;
  book(request: SupplierBookingRequest): Promise<SupplierBookingResult>;
  cancel(request: SupplierCancellationRequest): Promise<SupplierCancellationResult>;
  /** Reads an earlier request's outcome without booking. Optional: not every supplier offers it. */
  lookupBooking?(request: { idempotencyKey: string; supplier: string }): Promise<SupplierBookingLookup>;
}

export const SUPPLIER_BOOKING_PORT = Symbol('SUPPLIER_BOOKING_PORT');
