import { z } from 'zod';

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'invalid calendar date');

export const decimalAmount = z
  .union([
    z.number().finite().nonnegative().max(1e12),
    z.string().regex(/^\d{1,12}(\.\d{1,6})?$/, 'expected a non-negative decimal'),
  ])
  .transform((value) => (typeof value === 'number' ? String(value) : value));

export const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'expected an ISO 4217 code');

export const unitPriceComponent = z.enum(['base', 'cleaning_fee', 'mandatory_fee']);
export const partyBasis = z.enum(['unit', 'adult', 'child', 'group']);
export const priceUnit = z.enum(['per_night', 'per_person', 'per_group', 'per_stay', 'flat']);
export const taxInclusion = z.enum(['inclusive', 'exclusive', 'unknown']);
export const occupancyCode = z.string().trim().min(1).max(20).default('any');

export const AUTOMATED_UNIT_RATE_ORIGINS = [
  'automated_observation',
  'research_import',
  'estimate',
  'supplier_confirmed',
] as const;

function windowIsNonEmpty(input: { effectiveFrom: string; effectiveUntil?: string | null }) {
  return input.effectiveUntil == null || input.effectiveUntil > input.effectiveFrom;
}

/** Automated or imported price for one exact unit offer. A null amount never clears a price. */
export const unitRateInputSchema = z
  .object({
    accommodationUnitId: z.string().uuid(),
    offerId: z.string().uuid(),
    rateOrigin: z.enum(AUTOMATED_UNIT_RATE_ORIGINS),
    priceComponent: unitPriceComponent,
    partyBasis,
    occupancyCode,
    priceUnit,
    amountKind: z.enum(['supplier_provided', 'sampled_estimate', 'modelled_estimate', 'explicit_free', 'unknown']),
    amount: decimalAmount.nullable(),
    currency: currencyCode,
    taxInclusion,
    effectiveFrom: isoDate,
    effectiveUntil: isoDate.nullable().optional(),
    sourceRef: z.string().trim().min(1).max(500).optional(),
    sourceUrl: z.string().url().max(2000).optional(),
    verifiedAt: isoDate.optional(),
    sourceEvidence: z.record(z.unknown()).optional(),
    createdBy: z.string().uuid().optional(),
  })
  .strict()
  .refine((input) => input.sourceRef != null || input.sourceUrl != null, {
    message: 'sourceRef or sourceUrl is required',
    path: ['sourceRef'],
  })
  .refine(windowIsNonEmpty, { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] })
  .refine((input) => input.rateOrigin !== 'supplier_confirmed' || input.verifiedAt != null, {
    message: 'supplier_confirmed rates need verifiedAt',
    path: ['verifiedAt'],
  });

export type UnitRateInput = z.infer<typeof unitRateInputSchema>;

/** Staff-approved manual price for one exact unit offer. */
export const manualOverrideApprovalSchema = z
  .object({
    priceComponent: unitPriceComponent.default('base'),
    partyBasis: partyBasis.default('unit'),
    occupancyCode,
    priceUnit: priceUnit.default('per_night'),
    amountKind: z.enum(['supplier_provided', 'sampled_estimate', 'modelled_estimate', 'explicit_free']),
    amount: decimalAmount,
    currency: currencyCode,
    taxInclusion,
    effectiveFrom: isoDate,
    effectiveUntil: isoDate.nullable(),
    reason: z.string().trim().min(12).max(1000),
    sourceRef: z.string().trim().min(1).max(500).optional(),
    sourceUrl: z.string().url().max(2000).optional(),
  })
  .strict()
  .refine(windowIsNonEmpty, { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] });

export type ManualOverrideApproval = z.infer<typeof manualOverrideApprovalSchema>;

export const manualOverrideReleaseSchema = z
  .object({ reason: z.string().trim().min(12).max(1000) })
  .strict();
