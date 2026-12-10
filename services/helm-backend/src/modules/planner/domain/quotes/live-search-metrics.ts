/**
 * Operational search metrics — never include credentials, preview tokens,
 * or traveler PII.
 */
export type LiveSearchPhaseTimings = {
  hotelLookupMs: number;
  flightDiscoveryMs: number;
  sellerPricingMs: number;
  checkoutRefreshMs: number;
};

export type LiveSearchMetrics = {
  label: string;
  dateMode: 'exact' | 'flexible_range' | 'flexible_month';
  timeToFirstCompleteMs: number | null;
  totalSearchMs: number;
  providerCalls: {
    hotel: number;
    flight: number;
    total: number;
  };
  phases: LiveSearchPhaseTimings;
  datesChecked: string[];
  concurrentDates: number;
  deadlineReached: boolean;
  quotaExhausted: boolean;
  providerUnavailable: boolean;
  /** Fresh evidence reused instead of a provider lookup. */
  cacheHits: {
    hotel: number;
    flight: number;
    total: number;
  };
  /** Times the quote accepted for checkout differed from the total already shown. */
  checkoutPriceChanges: number;
};

export function emptyLiveSearchMetrics(
  label: string,
  dateMode: LiveSearchMetrics['dateMode'],
): LiveSearchMetrics {
  return {
    label,
    dateMode,
    timeToFirstCompleteMs: null,
    totalSearchMs: 0,
    providerCalls: { hotel: 0, flight: 0, total: 0 },
    phases: {
      hotelLookupMs: 0,
      flightDiscoveryMs: 0,
      sellerPricingMs: 0,
      checkoutRefreshMs: 0,
    },
    datesChecked: [],
    concurrentDates: 0,
    deadlineReached: false,
    quotaExhausted: false,
    providerUnavailable: false,
    cacheHits: { hotel: 0, flight: 0, total: 0 },
    checkoutPriceChanges: 0,
  };
}
export type ProviderSearchOptions = {
  signal?: AbortSignal;
  deadlineAt?: number;
  onProviderCall?: () => void;
};
