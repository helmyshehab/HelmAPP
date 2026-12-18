/** Prompt 2 estimate contracts — traveler planning boundary only. */

export const ESTIMATE_CALCULATION_VERSION = 'estimate-calc-v1';

export type RoundingMode = 'half_up' | 'half_even' | 'floor' | 'ceil';

export type RateAmountKind =
  | 'supplier_provided'
  | 'sampled_estimate'
  | 'modelled_estimate'
  | 'explicit_free'
  | 'unknown';

export type AvailabilityStatus = 'unknown' | 'available' | 'unavailable';

export type TaxInclusion = 'inclusive' | 'exclusive' | 'unknown';

export type PriceUnit = 'per_night' | 'per_person' | 'per_group' | 'per_stay' | 'flat';

export type PartyBasis = 'adult' | 'child' | 'group' | 'unit';

export type RateOrigin =
  | 'legacy'
  | 'automated_observation'
  | 'research_import'
  | 'estimate'
  | 'manual_override'
  | 'supplier_confirmed';

export type PoolAccess = 'unknown' | 'none' | 'shared_only' | 'private_exclusive';

export type EstimateParty = {
  adults: number;
  children: number;
};

/** Half-open local stay [checkIn, checkOut). Checkout day is excluded. */
export type EstimateStay = {
  checkIn: string; // YYYY-MM-DD local
  checkOut: string;
  placeId: string;
  accommodationUnitId: string;
  /** Required accommodation offer belonging to the unit when supplier offer pricing is used. */
  offerId?: string;
  occupancyCode: string;
  currency: string;
};

export type ExperienceSelection = {
  experienceId: string;
  offerId: string;
  /**
   * Local service/visit date (YYYY-MM-DD) used to select experience base rates,
   * mandatory fees, and transport. When omitted, falls back to estimate asOfDate
   * so existing Prompt 2 callers keep prior behavior.
   */
  serviceDate?: string;
};

export type EstimateInput = {
  party: EstimateParty;
  stay: EstimateStay;
  experiences?: ExperienceSelection[];
  /**
   * ISO date used for FX, commercial settings, monthly profile revision
   * selection, and rate expiry/stale checks; defaults to today UTC.
   * Experience rate windows use each selection's serviceDate when provided.
   */
  asOfDate?: string;
  displayCurrency?: string;
  marketCode?: string;
};

export type CommercialSettingsView = {
  id: string;
  versionNo: number;
  marketCode: string;
  displayCurrency: string;
  grossMarginRate: string;
  applyMargin: boolean;
  marginSignedOff: boolean;
  taxRate: string;
  applyTax: boolean;
  taxSignedOff: boolean;
  roundingMode: RoundingMode;
  roundingMinorUnits: number;
  calculationVersion: string;
};

export type FxReferenceView = {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  effectiveOn: string;
  source: string;
};

export type MonthlyProfileView = {
  id: string;
  accommodationUnitId: string;
  yearMonth: string;
  occupancyCode: string;
  priceUnit: PriceUnit;
  currency: string;
  profileKind: RateAmountKind;
  versionNo: number;
  amountMin: number | null;
  amountMean: number | null;
  amountMax: number | null;
  sampleCount: number;
  observationFingerprint: string;
  taxInclusion: TaxInclusion;
  mandatoryCleaningFee: number | null;
  cleaningFeeCurrency: string | null;
  effectiveFrom: string;
  effectiveUntil: string | null;
  verificationStatus: string;
};

export type OfferRateView = {
  id: string;
  offerId: string;
  versionNo: number;
  priceComponent: string;
  partyBasis: PartyBasis;
  occupancyCode: string;
  priceUnit: PriceUnit;
  amountKind: RateAmountKind;
  amount: number | null;
  currency: string;
  taxInclusion: TaxInclusion;
  effectiveFrom: string;
  effectiveUntil: string | null;
  verificationStatus: string;
  rateOrigin?: RateOrigin;
};

export type OfferView = {
  id: string;
  experienceId: string | null;
  accommodationUnitId: string | null;
  availabilityStatus: AvailabilityStatus;
  isActive: boolean;
  code: string;
  nameEn: string;
};

export type AccommodationUnitView = {
  id: string;
  placeId: string;
  slug: string;
  nameEn: string;
  unitKind: 'room' | 'whole_unit';
  maxOccupancy: number;
  maxAdults: number;
  maxChildren: number;
  poolAccess?: PoolAccess;
  verifiedPrivatePoolVilla?: boolean;
};

export type EstimateLineItem = {
  key: string;
  kind:
    | 'accommodation_night'
    | 'cleaning_fee'
    | 'experience'
    | 'transport'
    | 'margin'
    | 'tax';
  label: string;
  quantity: number;
  unitAmountMinor: number | null;
  totalMinor: number | null;
  currency: string;
  sourceCurrency: string;
  sourceAmount: string | null;
  amountKind: RateAmountKind;
  taxInclusion: TaxInclusion;
  rateVersionRef: string | null;
  /** Exact rate/profile version metadata copied into the immutable snapshot. */
  pricingBasis?: Record<string, unknown>;
  notes?: string;
};

export type EstimateLimitation = {
  code: string;
  message: string;
  field?: string;
};

export type EstimateCompleteness = {
  isComplete: boolean;
  hardBudgetEligible: boolean;
  missing: EstimateLimitation[];
  limitations: EstimateLimitation[];
};

export type EstimateTotals = {
  currency: string;
  groupSubtotalMinor: number | null;
  perPersonMinor: number | null;
  marginMinor: number | null;
  taxMinor: number | null;
  groupTotalMinor: number | null;
  perPersonTotalMinor: number | null;
};

export type EstimateAvailability = {
  overall: AvailabilityStatus;
  items: Array<{
    key: string;
    status: AvailabilityStatus;
    supplierConfirmationRequired: boolean;
    notes?: string;
  }>;
};

export type EstimateResult = {
  calculationVersion: string;
  commercialSettingsId: string;
  fxReferenceId: string | null;
  displayCurrency: string;
  normalizedInputs: EstimateInput & { nights: string[]; asOfDate: string };
  selectedInventory: Record<string, unknown>;
  rateVersions: Record<string, unknown>;
  lineItems: EstimateLineItem[];
  totals: EstimateTotals;
  completeness: EstimateCompleteness;
  availability: EstimateAvailability;
  quoteExpiresAt: string | null;
};

export type PersistedEstimateSnapshot = EstimateResult & {
  id: string;
  createdAt: string;
};
