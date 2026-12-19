import { z } from 'zod';

export const EXACT_UNIT_QUOTE_PROVIDER = 'hotel_unit_rates';
/** Accepted only while payments are mocked. */
export const MOCK_UNIT_SUPPLIER = 'mock';

/** A catalog unit whose verified exact-unit identity names a supplier room, with one active rate plan. */
export type ExactUnitBinding = {
  placeId: string;
  unitId: string;
  offerId: string;
  ratePlanCode: string;
  supplierUnitRef: string;
  unitName: string;
};

export const exactUnitTerms = z.object({
  board: z.string().min(1).max(100),
  cancellation: z.string().min(1).max(200),
}).strict();

/** Supplier quote for one room or villa and rate plan; stored in provider quote evidence. */
export const exactUnitQuotePayload = z.object({
  status: z.literal('priced'),
  supplier: z.string().min(1).max(100),
  placeId: z.string().min(1),
  supplierUnitRef: z.string().min(1).max(200),
  supplierRatePlanRef: z.string().min(1).max(200),
  checkIn: z.string().date(),
  checkOut: z.string().date(),
  adults: z.number().int().positive(),
  children: z.number().int().nonnegative(),
  currency: z.literal('USD'),
  totalMinor: z.number().int().positive(),
  observedAt: z.string().datetime(),
  terms: exactUnitTerms,
});

export type ExactUnitQuotePayload = z.infer<typeof exactUnitQuotePayload>;

export type ExactUnitStayParts = {
  placeId: string;
  supplierUnitRef: string;
  supplierRatePlanRef: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
};

export function exactUnitQuoteKey(parts: ExactUnitStayParts): string {
  return [
    'hotel-unit',
    parts.placeId,
    encodeURIComponent(parts.supplierUnitRef),
    encodeURIComponent(parts.supplierRatePlanRef),
    parts.checkIn,
    parts.checkOut,
    `a${parts.adults}`,
    `c${parts.children}`,
    'USD',
  ].join('|');
}

/** The quote names this exact room, rate plan, stay, and party. */
export function quotesExactUnitStay(quote: ExactUnitQuotePayload, stay: ExactUnitStayParts): boolean {
  return quote.placeId === stay.placeId && quote.supplierUnitRef === stay.supplierUnitRef &&
    quote.supplierRatePlanRef === stay.supplierRatePlanRef && quote.checkIn === stay.checkIn &&
    quote.checkOut === stay.checkOut && quote.adults === stay.adults && quote.children === stay.children;
}
