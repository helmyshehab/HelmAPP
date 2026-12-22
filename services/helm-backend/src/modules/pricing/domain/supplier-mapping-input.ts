import { z } from 'zod';
import { isoDate } from './unit-rate-input';

export const SUPPLIER_MAPPING_SOURCE_TYPES = [
  'supplier_api', 'supplier_extranet', 'direct_confirmation', 'official_website', 'manual_research', 'other',
] as const;

const externalId = z.string().max(200).refine((value) => /\S/.test(value) && value === value.trim(), {
  message: 'external IDs must be non-blank and carry no surrounding whitespace',
});

const source = z.object({
  type: z.enum(SUPPLIER_MAPPING_SOURCE_TYPES),
  url: z.string().url().max(2000).optional(),
  ref: z.string().trim().min(1).max(500).optional(),
  retrievedOn: isoDate.optional(),
}).strict().refine((value) => value.url != null || value.ref != null, {
  message: 'source url or ref is required',
  path: ['ref'],
});

const status = z.enum(['claimed', 'verified']);

const ratePlan = z.object({
  externalId,
  offerId: z.string().uuid(),
  status,
  source: source.optional(),
}).strict();

const unit = z.object({
  externalId,
  unitId: z.string().uuid(),
  status,
  /** Verified exact_unit_identity evidence for this unit; required to verify the unit mapping. */
  unitEvidenceId: z.string().uuid().optional(),
  source: source.optional(),
  ratePlans: z.array(ratePlan).max(50).default([]),
}).strict();

const property = z.object({
  externalId,
  placeId: z.string().uuid(),
  status,
  source: source.optional(),
  units: z.array(unit).max(200).default([]),
}).strict();

/**
 * One supplier's property → room or villa → rate plan IDs, nested so each external ID is read in its
 * supplier and parent namespace. A row's source overrides the batch source.
 */
export const supplierMappingImportSchema = z.object({
  supplier: z.string().trim().min(1).max(100),
  source,
  properties: z.array(property).min(1).max(500),
}).strict();

export type SupplierMappingImport = z.infer<typeof supplierMappingImportSchema>;
