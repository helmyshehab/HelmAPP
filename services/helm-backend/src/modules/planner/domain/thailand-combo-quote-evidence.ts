import { z } from 'zod';

const timestamp = z.string().datetime();
const date = z.string().date();

/** Supplier quotes a live Bangkok–Phuket total was built from; kept server-side in the estimate snapshot. */
export const thailandComboQuoteEvidence = z.object({
  version: z.literal(1),
  expiresAt: timestamp,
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
  hotels: z.array(z.object({
    evidenceKeys: z.array(z.string().min(1)).min(1),
    placeId: z.string().min(1),
    propertyToken: z.string().min(1),
    checkIn: date,
    checkOut: date,
    adults: z.number().int().positive(),
    children: z.number().int().nonnegative(),
    currency: z.literal('USD'),
    totalMinor: z.number().int().positive(),
    observedAt: timestamp,
    expiresAt: timestamp,
  }).strict()).length(2),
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
