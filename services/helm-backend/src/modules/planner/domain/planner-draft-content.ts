import { z } from 'zod';
import { AppException } from '../../../common/errors/app.exception';

export const PHUKET_PLANNER_DRAFT_KIND = 'phuket_planner_v1' as const;
export const PHUKET_PLANNER_REQUEST_KIND = 'phuket_planner_request_v1' as const;

const limitationSchema = z.object({
  code: z.string(),
  message: z.string(),
  field: z.string().optional(),
});

const scheduleStopSchema = z.object({
  dayNumber: z.number().int(),
  role: z.enum(['accommodation', 'experience', 'meal', 'rest', 'transfer']),
  startLocal: z.string(),
  endLocal: z.string(),
  placeId: z.string().uuid().optional(),
  experienceId: z.string().uuid().optional(),
  offerId: z.string().uuid().optional(),
  accommodationUnitId: z.string().uuid().optional(),
  areaSlug: z.string().optional(),
  durationMinutes: z.number().int(),
  label: z.string(),
});

export const plannerEstimateLineSchema = z.object({
  key: z.string(),
  kind: z.string().optional(),
  label: z.string(),
  currency: z.string().length(3),
  totalMinor: z.number().int().nullable(),
});

/** Traveler-visible estimate summary — no private rate version rows. */
export const plannerEstimateSummarySchema = z.object({
  currency: z.string().min(3).max(3),
  groupTotalMinor: z.number().int().nullable(),
  groupSubtotalMinor: z.number().int().nullable(),
  isComplete: z.boolean(),
  hardBudgetEligible: z.boolean(),
  hardBudgetFit: z.boolean().nullable(),
  supplierConfirmationRequired: z.boolean(),
  missingCodes: z.array(z.string()).default([]),
  inclusionNotes: z.array(z.string()).default([]),
  lineItems: z.array(plannerEstimateLineSchema).optional(),
  hotels: z.array(z.object({ destination: z.string(), name: z.string(), area: z.string().nullable(), room: z.string() })).optional(),
  /** True when labeled synthetic/mock quotes priced the trip. */
  syntheticPricing: z.boolean().optional(),
  /** False until live flights + transfers can verify an all-in total. */
  liveBudgetVerified: z.boolean().nullable().optional(),
  allInQuoteVersion: z.string().optional(),
});

export const phuketPlannerDraftContentSchema = z
  .object({
    kind: z.literal(PHUKET_PLANNER_DRAFT_KIND),
    version: z.literal(1),
    mode: z.enum(['personalized', 'deterministic_fallback', 'deterministic']),
    selectedCheckIn: z.string(),
    selectedCheckOut: z.string(),
    nights: z.number().int().min(1).max(14),
    schedule: z.array(scheduleStopSchema).min(1),
    selected: z.object({
      destinationId: z.string().uuid(),
      placeId: z.string().uuid(),
      accommodationUnitId: z.string().uuid(),
      stayOfferId: z.string().uuid().optional(),
      experiences: z.array(
        z.object({
          experienceId: z.string().uuid(),
          offerId: z.string().uuid(),
          serviceDate: z.string(),
          placeId: z.string().uuid(),
        }),
      ),
    }),
    estimateSummary: plannerEstimateSummarySchema,
    limitations: z.array(limitationSchema),
    plannerVersions: z.object({
      templateVersion: z.string(),
      transferMatrixVersion: z.string(),
      scoringVersion: z.string(),
      calculationVersion: z.string().optional(),
      planningContractVersion: z.string().optional(),
    }),
    answers: z
      .object({
        destination: z.literal('phuket'),
        adults: z.number().int().min(1),
        childrenAges: z.array(z.number().int()).optional(),
        interests: z.array(z.string()).optional(),
        pace: z.string().optional(),
        budgetCurrency: z.string().optional(),
        budgetAmountMinor: z.number().int().nullable().optional(),
        budgetKind: z.string().optional(),
        budgetInclusions: z.array(z.string()).optional(),
      })
      .passthrough(),
  })
  .passthrough();

export type PhuketPlannerDraftContent = z.infer<typeof phuketPlannerDraftContentSchema>;

export const phuketPlannerRequestSnapshotSchema = z
  .object({
    kind: z.literal(PHUKET_PLANNER_REQUEST_KIND),
    version: z.literal(1),
    frozenAt: z.string(),
    planVersion: z.number().int().min(1),
    draftId: z.string().uuid(),
    estimateSnapshotId: z.string().uuid().nullable(),
    itinerary: phuketPlannerDraftContentSchema,
    inclusions: z.array(z.string()),
    missingCosts: z.array(z.string()),
    supplierConfirmationRequired: z.boolean(),
    limitations: z.array(limitationSchema),
  })
  .strict();

export type PhuketPlannerRequestSnapshot = z.infer<
  typeof phuketPlannerRequestSnapshotSchema
>;

export function parsePhuketPlannerDraftContent(raw: unknown): PhuketPlannerDraftContent {
  const parsed = phuketPlannerDraftContentSchema.safeParse(raw);
  if (!parsed.success) {
    throw AppException.validation('Draft is not a valid Phuket planner draft snapshot');
  }
  return parsed.data;
}

export function isPhuketPlannerDraftContent(raw: unknown): boolean {
  return extractPhuketPlannerDraftContent(raw) != null;
}

/** Draft constraints may nest traveler content under `phuket`. */
export function extractPhuketPlannerDraftContent(
  constraints: unknown,
): PhuketPlannerDraftContent | null {
  if (!constraints || typeof constraints !== 'object' || Array.isArray(constraints)) {
    return null;
  }
  const root = constraints as Record<string, unknown>;
  const candidate =
    root.kind === PHUKET_PLANNER_DRAFT_KIND
      ? root
      : root.phuket && typeof root.phuket === 'object' && !Array.isArray(root.phuket)
        ? (root.phuket as Record<string, unknown>)
        : null;
  if (!candidate) return null;
  const parsed = phuketPlannerDraftContentSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function parsePhuketPlannerRequestSnapshot(
  raw: unknown,
): PhuketPlannerRequestSnapshot {
  const parsed = phuketPlannerRequestSnapshotSchema.safeParse(raw);
  if (!parsed.success) {
    throw AppException.validation('Trip request is not a Phuket planner frozen snapshot');
  }
  return parsed.data;
}

export function isPhuketPlannerRequestSnapshot(raw: unknown): boolean {
  return (
    !!raw &&
    typeof raw === 'object' &&
    (raw as { kind?: unknown }).kind === PHUKET_PLANNER_REQUEST_KIND
  );
}
