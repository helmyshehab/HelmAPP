/** Prompt 5 — deterministic Phuket planner contracts (server boundary). */

export const PLANNER_TEMPLATE_VERSION = 'phuket-single-base.v1';
export const PLANNER_TRANSFER_MATRIX_VERSION = 'phuket-area-transfer-matrix.v1';
export const PLANNER_SCORING_VERSION = 'score-weights-30-25-20-15-10.v1';

export type PlannerDestinationScope = 'phuket' | 'bangkok' | 'chiang-mai';
export type PlannerDestinationChoice = PlannerDestinationScope | 'help_me_choose';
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

export type PlannerTripSegment = {
  destination: PlannerDestinationScope;
  nights: number;
  stayAreaSlug?: string;
};

export type PlannerGenerateRequest = {
  destination: PlannerDestinationChoice;
  dateMode: PlannerDateMode;
  /** Required for exact; optional when nights-only flexible with preferred month. */
  checkIn?: string;
  checkOut?: string;
  nights?: number;
  /**
   * Optional multi-segment Thailand combo. When present with bangkok+phuket,
   * overnight order must be bangkok then phuket (Cairo → Bangkok → Phuket → home).
   */
  segments?: PlannerTripSegment[];
  thailandComboChoice?: 'base' | 'flight_upgrade' | 'hotel_upgrade' | 'activity_add';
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
  /**
   * IATA origin airport when flights are a budget inclusion.
   * Required under PLANNER_ALL_IN_MOCK_BUDGET_ENABLED when flights are included.
   */
  departureAirportCode?: string;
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
  destinationScope: PlannerDestinationScope;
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
  /** Present when PLANNER_ALL_IN_MOCK_BUDGET_ENABLED priced the trip. */
  allInQuoteVersion?: string;
  /** e.g. "Cheapest trip checked." when the winner is also lowest total. */
  selectionReason?: string;
  /** True when synthetic/mock quotes were used for the all-in total. */
  syntheticPricing?: boolean;
  /**
   * False until live flights + transfers + approved FX can verify an all-in total.
   * Synthetic mock amounts must never claim a real trip fits.
   */
  liveBudgetVerified?: boolean | null;
  /** Live hotel stay observation — separate from authoritative estimate line items. */
  hotelObservation?: {
    status: string;
    hotelName: string | null;
    placeId: string | null;
    checkIn: string | null;
    checkOut: string | null;
    amountMinor: number | null;
    currency: 'USD';
    supplierConfirmationRequired: true;
    datesChecked: Array<{ checkIn: string; checkOut: string }>;
    possibleCheckInDates: number;
    rangeCoverage: number;
    selectionReason: 'Cheapest stay checked.' | null;
  };
  /** Live round-trip flight observation for the live itinerary pilot. */
  flightObservation?: {
    status: string;
    requests: number;
    quote: Record<string, unknown> | null;
  } | null;
  /** Staff-approved airport transfer references used in the live pilot total. */
  transferReferences?: Array<{
    direction: string;
    pickupLocal: string | null;
    totalMinor: number;
    currency: string;
    vehicle: string;
    source: string;
    fitAssumption: string;
    areaRateId?: string;
    priceBasis?: string;
    driveMinutes?: number | null;
  }>;
  /** True when pilot transfer refs are treated as fitting without revalidating pickup times. */
  transferFitAssumed?: boolean;
  /** Version label for the live pilot itinerary composer. */
  liveItineraryQuoteVersion?: string;
  /** Owner-scoped expiring preview credential (live generate / personalize). */
  previewToken?: string;
  previewExpiresAt?: string;
  /** Progressive live search status (flexible comparison continues while visible). */
  liveSearch?: {
    sessionId: string;
    status:
      | 'comparing'
      | 'complete'
      | 'expired'
      | 'quota_exhausted'
      | 'deadline_reached'
      | 'cancelled';
    datesChecked: string[];
    datesPending: string[];
    comparisonVisible: boolean;
  };
  /**
   * Better complete trips found after the traveler started reviewing the primary.
   * Selecting one is explicit — the reviewed itinerary stays until chosen.
   */
  alternateOptions?: Array<{
    selectedCheckIn: string;
    selectedCheckOut: string;
    totalMinor: number;
    currency: string;
    previewToken?: string;
    selectionKey: string;
    hotelNames?: string[];
    activityNames?: string[];
    hotels?: Array<{ destination: string; name: string; area: string | null; room: string }>;
  }>;
};

export type StayCandidate = {
  placeId: string;
  placeSlug: string;
  placeNameEn: string;
  destinationId: string;
  areaId: string | null;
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

export type FixedHotelPickup = {
  hotelPlaceId: string;
  start: string;
  end: string;
  serviceFrom: string;
  serviceUntil: string;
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
  fixedHotelPickup?: FixedHotelPickup;
  dietaryOptions: string[];
  suitableFor: string[];
  accessibilityFacts: string[];
  safetyFacts: string[];
  minAgeYears: number | null;
  ageFactKnown: boolean;
  accessibilityFactKnown: boolean;
  dietaryFactKnown: boolean;
  safetyFactKnown: boolean;
  editorialScore?: number | null;
  curationCategories?: string[];
  suitableParties?: string[] | null;
  seasonMonths?: number[] | null;
  isClosed?: boolean | null;
  isUnsafe?: boolean | null;
  /** True when nightlife hours are event-dependent and must not be treated as confirmed. */
  eventDependentHours?: boolean;
};

export type NormalizedPlannerRequest = {
  destinationScope: PlannerDestinationScope;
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
  /** Set when all-in mock budget mode is active for this request. */
  allInMockBudget: boolean;
  /** Set when the live itinerary pilot prices flights/transfers/hotel observations. */
  liveItineraryPilot: boolean;
  departureAirportCode: string | null;
};
