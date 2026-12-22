import { z } from 'zod';
import { exactUnitQuotePayload } from './quotes/exact-unit-quote';

const timestamp = z.string().datetime();
const date = z.string().date();

const stayQuote = {
  placeId: z.string().min(1),
  checkIn: date,
  checkOut: date,
  adults: z.number().int().positive(),
  children: z.number().int().nonnegative(),
  currency: z.literal('USD'),
  totalMinor: z.number().int().positive(),
  observedAt: timestamp,
  expiresAt: timestamp,
};

/** A Google Hotels total for the mapped property; no room or rate identity. */
const propertyStay = z.object({
  evidenceKeys: z.array(z.string().min(1)).min(1),
  propertyToken: z.string().min(1),
  ...stayQuote,
}).strict();

/**
 * A supplier quote for one catalog unit and rate plan, reached through verified supplier mappings.
 * The full payload checkout validated is kept here, so the estimate snapshot stays the audit record
 * after the shared quote cache is refreshed or expires.
 */
const exactUnitStay = z.object({
  basis: z.literal('exact_unit'),
  evidenceKey: z.string().min(1),
  placeId: z.string().min(1),
  unitId: z.string().min(1),
  offerId: z.string().min(1),
  mappingIds: z.object({ property: z.string().uuid(), unit: z.string().uuid(), ratePlan: z.string().uuid() }).strict(),
  quote: exactUnitQuotePayload,
  quoteSha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** When this stay stops being payable: the supplier expiry, and for live rates also the live quote window. */
  expiresAt: timestamp,
}).strict();

/** Supplier quotes a live Bangkok–Phuket total was built from; kept server-side in the estimate snapshot. */
export const thailandComboQuoteEvidence = z.object({
  version: z.literal(1),
  expiresAt: timestamp,
  /** The traveler total this evidence priced; required when any stay is an exact unit. */
  payable: z.object({ currency: z.string().length(3), totalMinor: z.number().int().positive() }).strict().optional(),
  flights: z.array(z.object({
    evidenceKey: z.string().min(1),
    seller: z.string(),
    currency: z.literal('USD'),
    totalMinor: z.number().int().positive(),
    baggageEvidence: z.string().nullable(),
    durationMinutes: z.number().int().positive(),
    flights: z.array(z.object({
      from: z.string(), to: z.string(), departureLocal: z.string(), arrivalLocal: z.string(), flightNumber: z.string(),
    }).strict()).min(1),
    observedAt: timestamp,
    expiresAt: timestamp,
  }).strict()).length(3),
  hotels: z.array(z.union([exactUnitStay, propertyStay])).length(2),
  transfers: z.array(z.object({
    areaRateId: z.string().uuid(),
    direction: z.string(),
    currency: z.string().length(3),
    totalMinor: z.number().int().positive(),
  }).strict()).min(1),
  activities: z.array(z.object({
    lineKey: z.string().min(1),
    rateVersionId: z.string().uuid(),
    serviceDate: date,
    amount: z.string().regex(/^\d+(\.\d+)?$/),
    currency: z.string().length(3),
  }).strict()),
}).strict();

export type ThailandComboQuoteEvidence = z.infer<typeof thailandComboQuoteEvidence>;
export type ExactUnitStayEvidence = z.infer<typeof exactUnitStay>;
