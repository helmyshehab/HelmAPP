/** Prompt 5 — deterministic Phuket planner contracts (server boundary). */

export const PLANNER_TEMPLATE_VERSION = 'phuket-single-base.v1';
export const PLANNER_TRANSFER_MATRIX_VERSION = 'phuket-area-transfer-matrix.v1';
export const PLANNER_SCORING_VERSION = 'score-weights-30-25-20-15-10.v1';

export type PlannerDestinationChoice = 'phuket' | 'help_me_choose';
export type PlannerDateMode = 'exact' | 'flexible_month' | 'flexible_range';
export type PlannerBudgetKind = 'target' | 'hard_cap';
export type PlannerBudgetInclusion =
  | 'stays'
  | 'activities'
  | 'flights'
  | 'transfers'
  | 'meals'
  | 'other';
export type PlannerInterest =
  | 'culture'
  | 'adventure'
  | 'food'
  | 'nature'
  | 'nightlife';
export type PlannerPace = 'relaxed' | 'balanced' | 'packed';

export type PlannerChildAgeBand = {
  ageYears: number;
};

export type PlannerMandatoryRestrictions = {
  dietary?: string[];
  accessibility?: string[];
  minAgeYears?: number;
  safety?: string[];
  excludedPlaceIds?: string[];
  excludedExperienceIds?: string[];
  excludedTags?: string[];
};

export type PlannerGenerateRequest = {
  destination: PlannerDestinationChoice;
  dateMode: PlannerDateMode;
  /** Required for exact; optional when nights-only flexible with preferred month. */
  checkIn?: string;
  checkOut?: string;
  nights?: number;
  /** 1–12 when dateMode is flexible_month */
  preferredMonth?: number;
  preferredYear?: number;
  /** Inclusive flexible window start/end for flexible_range */
  flexibleFrom?: string;
  flexibleTo?: string;
  adults: number;
  childrenAges?: number[];
  /** Prefer whole_unit when true and capacity needs it. */
  requireWholeUnit?: boolean;
  occupancyCode?: string;
  budgetAmountMinor?: number;
  budgetCurrency?: string;
  budgetKind?: PlannerBudgetKind;
  budgetInclusions?: PlannerBudgetInclusion[];
  interests?: PlannerInterest[];
  pace?: PlannerPace;
  restrictions?: PlannerMandatoryRestrictions;
  marketCode?: string;
  displayCurrency?: string;
  /** Override estimate as-of (tests). */
  asOfDate?: string;
};

export type PlannerLimitation = {
  code: string;
  message: string;
  field?: string;
};

export type PlannerScheduleStop = {
  dayNumber: number;
  role: 'accommodation' | 'experience' | 'meal' | 'rest' | 'transfer';
  startLocal: string; // HH:MM
  endLocal: string;
  placeId?: string;
  experienceId?: string;
  offerId?: string;
  accommodationUnitId?: string;
  areaSlug?: string;
  durationMinutes: number;
  label: string;
};

export type PlannerSelectedInventory = {
  destinationId: string;
  placeId: string;
  accommodationUnitId: string;
  stayOfferId?: string;
  experiences: Array<{
    experienceId: string;
    offerId: string;
    serviceDate: string;
    placeId: string;
  }>;
};

export type PlannerOutcomeKind =
  | 'validated_complete'
  | 'validated_incomplete_estimate'
  | 'no_match';

export type PlannerGenerateResponse = {
  outcome: PlannerOutcomeKind;
  destinationScope: 'phuket';
  datesEvaluated: string[];
  selectedCheckIn?: string;
  selectedCheckOut?: string;
  nights?: number;
  schedule?: PlannerScheduleStop[];
  selected?: PlannerSelectedInventory;
  estimate?: Record<string, unknown> | null;
  hardBudgetFit: boolean | null;
  supplierConfirmationRequired: boolean;
  limitations: PlannerLimitation[];
  blockingConstraints: PlannerLimitation[];
  versions: {
    templateVersion: string;
    transferMatrixVersion: string;
    scoringVersion: string;
    calculationVersion?: string;
  };
  aiProviderCalls: number;
};

export type StayCandidate = {
  placeId: string;
  placeSlug: string;
  placeNameEn: string;
  destinationId: string;
  areaSlug: string | null;
  unitId: string;
  unitSlug: string;
  unitKind: 'room' | 'whole_unit';
  maxOccupancy: number;
  maxAdults: number;
  maxChildren: number;
  offerId: string | null;
  offerAvailability: 'unknown' | 'available' | 'unavailable';
  tags: string[];
  isFeatured: boolean;
  ratingValue: number | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  dietaryOptions: string[];
  suitableFor: string[];
  accessibilityFacts: string[];
  safetyFacts: string[];
  minAgeYears: number | null;
  ageFactKnown: boolean;
  accessibilityFactKnown: boolean;
  dietaryFactKnown: boolean;
  safetyFactKnown: boolean;
};

export type ExperienceCandidate = {
  experienceId: string;
  experienceSlug: string;
  nameEn: string;
  placeId: string;
  placeSlug: string;
  areaSlug: string | null;
  offerId: string;
  offerAvailability: 'unknown' | 'available' | 'unavailable';
  tags: string[];
  isFeatured: boolean;
  ratingValue: number | null;
  durationMinutes: number | null;
  openingWindows: Array<{ start: string; end: string }>;
  dietaryOptions: string[];
  suitableFor: string[];
  accessibilityFacts: string[];
  safetyFacts: string[];
  minAgeYears: number | null;
  ageFactKnown: boolean;
  accessibilityFactKnown: boolean;
  dietaryFactKnown: boolean;
  safetyFactKnown: boolean;
};

export type NormalizedPlannerRequest = {
  destinationScope: 'phuket';
  dateMode: PlannerDateMode;
  candidateCheckIns: string[];
  nights: number;
  adults: number;
  childrenAges: number[];
  childCount: number;
  requireWholeUnit: boolean;
  occupancyCode: string;
  budgetAmountMinor: number | null;
  budgetCurrency: string;
  budgetKind: PlannerBudgetKind;
  budgetInclusions: PlannerBudgetInclusion[];
  unsupportedInclusions: PlannerBudgetInclusion[];
  interests: PlannerInterest[];
  interestTags: string[];
  pace: PlannerPace;
  stopsPerDay: number;
  restrictions: Required<
    Pick<
      PlannerMandatoryRestrictions,
      'dietary' | 'accessibility' | 'safety' | 'excludedPlaceIds' | 'excludedExperienceIds' | 'excludedTags'
    >
  > & { minAgeYears: number | null };
  marketCode: string;
  displayCurrency: string;
  asOfDate: string;
  limitations: PlannerLimitation[];
};
