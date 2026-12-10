import { z } from 'zod';

export const CURATED_ITINERARY_FORMAT = 'helm.curated-itinerary.v1' as const;

const moneyRangeSchema = z.object({
  currency: z.literal('THB'),
  minMinor: z.number().int().nonnegative(),
  maxMinor: z.number().int().nonnegative(),
});

const catalogLinkSchema = z.object({
  linkKind: z.enum(['experience', 'place', 'dining', 'intake_offer']),
  experienceSlug: z.string().optional(),
  placeSlug: z.string().optional(),
  externalKey: z.string().optional(),
  intakeSourceRef: z.string().optional(),
});

const stopSchema = z.object({
  stopId: z.string().min(1),
  dayNumber: z.number().int().min(1),
  role: z.enum([
    'stay',
    'meal',
    'experience',
    'free_visit',
    'optional_local',
    'transfer_note',
    'note',
  ]),
  labelEn: z.string().min(1),
  mealSlot: z.enum(['breakfast', 'lunch', 'dinner']).optional(),
  catalogLink: catalogLinkSchema.optional(),
  demoOnly: z.boolean().default(false),
  areaSlug: z.string().optional(),
  durationMinutesMin: z.number().int().positive().optional(),
  durationMinutesMax: z.number().int().positive().optional(),
  timeHint: z.string().optional(),
  planningEstimatePerPerson: moneyRangeSchema.optional(),
  editorialNote: z.string().optional(),
  seasonNote: z.string().optional(),
  closedNote: z.string().optional(),
});

const transportNoteSchema = z.object({
  fromAreaSlug: z.string().optional(),
  toLabel: z.string(),
  minutesMin: z.number().int().positive(),
  minutesMax: z.number().int().positive(),
  editorialNote: z.string(),
});

const alternativeSchema = z.object({
  id: z.string(),
  kind: z.enum(['activity_swap', 'dining_swap', 'optional_add_on']),
  labelEn: z.string(),
  catalogLink: catalogLinkSchema.optional(),
  demoOnly: z.boolean(),
  editorialNote: z.string().optional(),
  seasonNote: z.string().optional(),
  closedNote: z.string().optional(),
  replacesDefaultStopIds: z.array(z.string()).optional(),
});

export const curatedItinerarySeedSchema = z.object({
  formatVersion: z.literal(CURATED_ITINERARY_FORMAT),
  destinationSlug: z.string().min(1),
  slug: z.string().min(1),
  titleEn: z.string().min(1),
  persona: z.string().optional(),
  isDemo: z.boolean().default(true),
  planningBudgetPerPerson: moneyRangeSchema.optional(),
  excludedFromPlanning: z.array(z.string()).optional(),
  pricingDisclaimerEn: z.string().optional(),
  helmBillableKinds: z.array(z.string()).optional(),
  paidLocallyKinds: z.array(z.string()).optional(),
  maxMealsPerDay: z.number().int().min(1).max(3).default(3),
  segments: z.array(
    z.object({
      destinationSlug: z.string(),
      destinationId: z.string().uuid().optional(),
      checkIn: z.string().optional(),
      nights: z.number().int().min(1),
      stayAreaSlug: z.string().optional(),
      stayAreaAlternatives: z.array(z.string()).optional(),
    }),
  ).min(1),
  transportNotes: z.array(transportNoteSchema).optional(),
  dayPlanningEstimates: z.array(
    z.object({
      dayNumber: z.number().int().min(1),
      planningEstimatePerPerson: moneyRangeSchema,
    }),
  ).optional(),
  stops: z.array(stopSchema).min(1),
  alternativesCatalog: z.array(alternativeSchema).default([]),
  customizationRulesEn: z.array(z.string()).default([]),
});

export type CuratedItinerarySeed = z.infer<typeof curatedItinerarySeedSchema>;

export function parseCuratedItinerarySeed(raw: unknown): CuratedItinerarySeed {
  return curatedItinerarySeedSchema.parse(raw);
}

export function mealStopsForDay(stops: readonly CuratedItinerarySeed['stops'][number][], dayNumber: number): number {
  return stops.filter(
    (stop) => stop.dayNumber === dayNumber && stop.role === 'meal' && stop.mealSlot,
  ).length;
}