import { z } from 'zod';

/** Strict planning selection contract (Prompt 6). Tool-free AI output. */
export const PLANNING_CONTRACT_VERSION = 'helm.planner.selection.v1' as const;
export const PLANNING_MOCK_LATENCY_MS = 40;
export const PLANNING_PROVIDER_TIMEOUT_MS = 8_000;
export const PLANNING_MAX_REGENERATIONS = 1;

const aliasSchema = z.string().regex(/^[SE]\d{1,3}(?:o\d{1,2})?$/);
const reasonCodeSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]{0,63}$/);

export const planningResultSchema = z
  .object({
    contractVersion: z.literal(PLANNING_CONTRACT_VERSION),
    stayAlias: z.string().regex(/^S\d{1,3}$/),
    stayOfferAlias: z.string().regex(/^S\d{1,3}o\d{1,2}$/).optional(),
    experienceSlots: z
      .array(
        z.object({
          dayNumber: z.number().int().min(1).max(15),
          experienceAlias: z.string().regex(/^E\d{1,3}$/),
          offerAlias: z.string().regex(/^E\d{1,3}o\d{1,2}$/),
          reasonCode: reasonCodeSchema,
        }),
      )
      .max(24),
    alternatives: z
      .array(
        z.object({
          kind: z.enum(['stay', 'experience']),
          alias: aliasSchema,
          reasonCode: reasonCodeSchema,
        }),
      )
      .max(12)
      .optional(),
    reasonCodes: z.array(reasonCodeSchema).max(20),
  })
  .strict();

export type PlanningResultV1 = z.infer<typeof planningResultSchema>;

export type PlanningCandidateStay = {
  alias: string;
  offerAliases: string[];
  areaSlug: string | null;
  tags: string[];
  unitKind: 'room' | 'whole_unit';
  maxOccupancy: number;
  costBand: 'budget' | 'mid' | 'upscale' | 'unknown';
  restrictionFacts: {
    accessibility: string[];
    dietary: string[];
    safety: string[];
    minAgeYears: number | null;
  };
};

export type PlanningCandidateExperience = {
  alias: string;
  offerAliases: string[];
  areaSlug: string | null;
  tags: string[];
  durationMinutes: number | null;
  openingWindows: Array<{ start: string; end: string }>;
  costBand: 'budget' | 'mid' | 'upscale' | 'unknown';
  restrictionFacts: {
    accessibility: string[];
    dietary: string[];
    safety: string[];
    minAgeYears: number | null;
  };
};

/** Compact, request-scoped AI input — no traveler IDs, payment, or staff notes. */
export type PlanningInput = {
  contractVersion: typeof PLANNING_CONTRACT_VERSION;
  preferences: {
    interests: string[];
    pace: string;
    nights: number;
    adults: number;
    childCount: number;
    budgetKind: string;
    budgetCurrency: string;
    budgetAmountMinor: number | null;
    restrictions: {
      dietary: string[];
      accessibility: string[];
      safety: string[];
      minAgeYears: number | null;
    };
  };
  skeleton: {
    checkInCandidates: string[];
    stopsPerDay: number;
    templateVersion: string;
  };
  candidates: {
    stays: PlanningCandidateStay[];
    experiences: PlanningCandidateExperience[];
  };
};

export type PlanningAdapterResult = {
  provider: string;
  latencyMs: number;
  mock: boolean;
  providerSpendUsd: number;
  promptTokens: number;
  completionTokens: number;
  outcome: 'ok' | 'timeout' | 'refusal' | 'invalid';
  result: PlanningResultV1 | null;
  refusalCode?: string;
};

export function parsePlanningResult(raw: unknown): {
  ok: true;
  value: PlanningResultV1;
} | {
  ok: false;
  message: string;
} {
  const parsed = planningResultSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  return { ok: true, value: parsed.data };
}
