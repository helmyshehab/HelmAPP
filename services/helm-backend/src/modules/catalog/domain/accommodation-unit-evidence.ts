import { z } from 'zod';
import { isoDate } from '../../pricing/domain/unit-rate-input';

export const EVIDENCE_STATES = ['claimed', 'verified', 'rejected'] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export const EVIDENCE_SOURCE_TYPES = [
  'official_website',
  'supplier_listing',
  'booking_platform',
  'direct_confirmation',
  'site_inspection',
  'manual_research',
  'other',
] as const;

const claimFields = z.discriminatedUnion('fieldKey', [
  z.object({
    fieldKey: z.literal('exact_unit_identity'),
    claimedValue: z.object({
      unitName: z.string().trim().min(1).max(200),
      supplierUnitRef: z.string().trim().min(1).max(200).optional(),
    }).strict(),
  }),
  z.object({
    fieldKey: z.literal('pool_access'),
    claimedValue: z.object({
      poolAccess: z.enum(['none', 'shared_only', 'private_exclusive']),
    }).strict(),
  }),
  z.object({
    fieldKey: z.literal('bedrooms'),
    claimedValue: z.object({ bedrooms: z.number().int().min(0).max(50) }).strict(),
  }),
  z.object({
    fieldKey: z.literal('bathrooms'),
    claimedValue: z.object({ bathrooms: z.number().min(0).max(50).multipleOf(0.5) }).strict(),
  }),
  z.object({
    fieldKey: z.literal('occupancy'),
    claimedValue: z.object({
      maxAdults: z.number().int().min(1).max(50),
      maxChildren: z.number().int().min(0).max(50),
      maxOccupancy: z.number().int().min(1).max(50),
    }).strict(),
  }),
  z.object({
    fieldKey: z.literal('view_type'),
    claimedValue: z.object({ viewType: z.string().trim().min(1).max(120) }).strict(),
  }),
  z.object({
    fieldKey: z.literal('included_services'),
    claimedValue: z.object({
      includedServices: z.array(z.string().trim().min(1).max(120)).min(1).max(50),
    }).strict(),
  }),
]);

const evidenceSource = z.object({
  evidenceState: z.enum(EVIDENCE_STATES),
  sourceType: z.enum(EVIDENCE_SOURCE_TYPES),
  sourceUrl: z.string().url().max(2000).optional(),
  sourceRef: z.string().trim().min(1).max(500).optional(),
  retrievedOn: isoDate.optional(),
  notes: z.string().trim().min(1).max(2000).optional(),
});

export const recordUnitEvidenceSchema = z
  .intersection(claimFields, evidenceSource)
  .refine((input) => input.sourceUrl != null || input.sourceRef != null, {
    message: 'sourceUrl or sourceRef is required',
    path: ['sourceUrl'],
  })
  .refine((input) => input.evidenceState !== 'verified' || input.retrievedOn != null, {
    message: 'verified evidence needs retrievedOn',
    path: ['retrievedOn'],
  });

export type RecordUnitEvidence = z.infer<typeof recordUnitEvidenceSchema>;

export const linkUnitEvidenceSchema = z
  .object({
    exactUnitEvidenceId: z.string().uuid().optional(),
    poolEvidenceId: z.string().uuid().optional(),
  })
  .strict()
  .refine((input) => input.exactUnitEvidenceId != null || input.poolEvidenceId != null, {
    message: 'exactUnitEvidenceId or poolEvidenceId is required',
  });

export type LinkUnitEvidence = z.infer<typeof linkUnitEvidenceSchema>;
