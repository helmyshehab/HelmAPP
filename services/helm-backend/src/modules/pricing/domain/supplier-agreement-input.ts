import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'invalid date');

/** Agreement fields hold references, never contract documents or connection credentials. */
const looksLikeCredential = (value: string) =>
  /:\/\/[^/\s]*:[^/\s]*@/.test(value) || /\b(password|passwd|secret|token|api[-_ ]?key)\s*[:=]/i.test(value);

const reference = (max: number) => z.string().trim().min(1).max(max)
  .refine((value) => !/[\r\n]/.test(value), 'must be a single line')
  .refine((value) => !looksLikeCredential(value), 'must not contain credentials');

export const supplierAgreementInputSchema = z.object({
  supplier: z.string().trim().min(1).max(100),
  scope: z.literal('accommodation').default('accommodation'),
  contractRef: reference(200),
  source: z.object({
    type: z.enum(['signed_contract', 'supplier_extranet', 'supplier_api_terms', 'direct_confirmation', 'other']),
    ref: reference(500),
    retrievedOn: isoDate.optional(),
  }).strict(),
  merchantOfRecord: z.enum(['helm', 'supplier']),
  pricingModel: z.enum(['net', 'commission']),
  commissionPercent: z.number().gt(0).lte(100).multipleOf(0.01).optional(),
  pricingTerms: z.string().trim().min(1).max(500)
    .refine((value) => !looksLikeCredential(value), 'must not contain credentials').optional(),
  bookingChannel: z.enum(['api', 'extranet', 'email']),
  effectiveFrom: isoDate,
  effectiveUntil: isoDate.optional(),
  supersedesAgreementId: z.string().uuid().optional(),
  notes: z.string().trim().min(1).max(500)
    .refine((value) => !looksLikeCredential(value), 'must not contain credentials').optional(),
}).strict()
  .refine((input) => (input.pricingModel === 'commission') === (input.commissionPercent !== undefined), {
    message: 'commissionPercent is required for commission pricing and not allowed for net pricing',
    path: ['commissionPercent'],
  })
  .refine((input) => !input.effectiveUntil || input.effectiveUntil >= input.effectiveFrom, {
    message: 'effectiveUntil must not be before effectiveFrom',
    path: ['effectiveUntil'],
  });

export type SupplierAgreementInput = z.infer<typeof supplierAgreementInputSchema>;

export const isoDateSchema = isoDate;
