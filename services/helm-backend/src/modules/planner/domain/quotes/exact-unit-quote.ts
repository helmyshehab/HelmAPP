import { createHash } from 'node:crypto';
import { z } from 'zod';

export const EXACT_UNIT_QUOTE_PROVIDER = 'hotel_unit_rates';
export const EXACT_UNIT_QUOTE_CONTRACT = 'helm.exact-unit-quote.v2';
/** Accepted only while payments are mocked. */
export const MOCK_UNIT_SUPPLIER = 'mock';

/**
 * A catalog unit and rate plan reached through one supplier's verified property → unit → rate plan mappings,
 * where the unit also has verified exact-unit identity evidence.
 */
export type ExactUnitBinding = {
  placeId: string;
  unitId: string;
  offerId: string;
  unitName: string;
  supplier: string;
  supplierPropertyRef: string;
  supplierUnitRef: string;
  supplierRatePlanRef: string;
  mappingIds: { property: string; unit: string; ratePlan: string };
};

export const exactUnitTerms = z.object({
  board: z.string().min(1).max(100),
  cancellation: z.string().min(1).max(200),
  payment: z.string().min(1).max(200),
}).strict();

const supplierRef = z.string().min(1).max(200);

/**
 * One supplier's quote for one room or villa, rate plan, stay, and party. `totalMinor` is the final payable
 * amount in the supplier's original currency with every mandatory tax and fee included. A `written_quote` is a
 * supplier reply for this stay only: it is valid until its own expiry and never becomes a reusable rate.
 */
export const exactUnitQuotePayload = z.object({
  contract: z.literal(EXACT_UNIT_QUOTE_CONTRACT),
  status: z.literal('priced'),
  quoteSource: z.enum(['supplier_rates', 'written_quote']),
  supplier: z.string().min(1).max(100),
  supplierQuoteRef: z.string().min(1).max(200),
  supplierPropertyRef: supplierRef,
  supplierUnitRef: supplierRef,
  supplierRatePlanRef: supplierRef,
  checkIn: z.string().date(),
  checkOut: z.string().date(),
  adults: z.number().int().positive(),
  children: z.number().int().nonnegative(),
  childAges: z.array(z.number().int().min(0).max(17)),
  units: z.literal(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  totalMinor: z.number().int().positive(),
  mandatoryFeeCompleteness: z.enum(['complete', 'incomplete', 'unknown']),
  terms: exactUnitTerms,
  observedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
}).strict()
  .refine((quote) => quote.checkOut > quote.checkIn, { message: 'checkOut must be after checkIn', path: ['checkOut'] })
  .refine((quote) => quote.childAges.length === quote.children, {
    message: 'childAges must list every child', path: ['childAges'],
  })
  .refine((quote) => Date.parse(quote.expiresAt) > Date.parse(quote.observedAt), {
    message: 'expiresAt must be after observedAt', path: ['expiresAt'],
  });

export type ExactUnitQuotePayload = z.infer<typeof exactUnitQuotePayload>;

export type ExactUnitStayParts = {
  supplier: string;
  supplierPropertyRef: string;
  supplierUnitRef: string;
  supplierRatePlanRef: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  childAges: number[];
};

/** Cache key for one supplier inventory item and stay; the currency is the supplier's, so it is not part of it. */
export function exactUnitQuoteKey(parts: ExactUnitStayParts): string {
  return [
    'hotel-unit',
    encodeURIComponent(parts.supplier),
    encodeURIComponent(parts.supplierPropertyRef),
    encodeURIComponent(parts.supplierUnitRef),
    encodeURIComponent(parts.supplierRatePlanRef),
    parts.checkIn,
    parts.checkOut,
    `a${parts.adults}`,
    `c${parts.childAges.length}` + (parts.childAges.length ? ':' + [...parts.childAges].sort((a, b) => a - b).join('.') : ''),
    'u1',
  ].join('|');
}

/** The quote names this supplier inventory item, stay, and party. */
export function quotesExactUnitStay(quote: ExactUnitQuotePayload, stay: ExactUnitStayParts): boolean {
  const ages = (values: number[]) => [...values].sort((a, b) => a - b).join('.');
  return quote.supplier === stay.supplier && quote.supplierPropertyRef === stay.supplierPropertyRef &&
    quote.supplierUnitRef === stay.supplierUnitRef && quote.supplierRatePlanRef === stay.supplierRatePlanRef &&
    quote.checkIn === stay.checkIn && quote.checkOut === stay.checkOut && quote.adults === stay.adults &&
    quote.children === stay.childAges.length && ages(quote.childAges) === ages(stay.childAges);
}

/** Fields that change what the traveler buys; a refresh that only moves observation time, expiry, or quote ID keeps them. */
export function materialQuoteTerms(quote: ExactUnitQuotePayload) {
  const { observedAt: _observedAt, expiresAt: _expiresAt, supplierQuoteRef: _ref, totalMinor: _total, ...material } = quote;
  return canonicalJson(material);
}

/** Until when this quote may be offered: its own expiry, and for live supplier rates also the live quote window. */
export function exactUnitQuoteValidUntil(quote: ExactUnitQuotePayload, liveWindowMinutes: number): number {
  const expires = Date.parse(quote.expiresAt);
  return quote.quoteSource === 'supplier_rates'
    ? Math.min(expires, Date.parse(quote.observedAt) + liveWindowMinutes * 60_000)
    : expires;
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function exactUnitQuoteDigest(quote: ExactUnitQuotePayload): string {
  return createHash('sha256').update(canonicalJson(quote)).digest('hex');
}
