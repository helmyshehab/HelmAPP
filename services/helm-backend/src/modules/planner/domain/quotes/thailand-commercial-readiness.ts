/**
 * Explicit commercial-source labels for Thailand estimates.
 * Keeps synthetic vs live honesty fail-closed for the BKK↔HKT journey.
 */

export type ThailandCommercialLayer = 'hotels' | 'flights' | 'transfers';

export type ThailandCommercialSource =
  | 'live'
  | 'synthetic_mock'
  | 'planning_rate'
  | 'unavailable';

export type ThailandCommercialReadiness = {
  hotels: ThailandCommercialSource;
  flights: ThailandCommercialSource;
  transfers: ThailandCommercialSource;
  liveBudgetVerified: boolean;
  notes: string[];
};

export function assessThailandCommercialReadiness(input: {
  hotelLiveQuotesEnabled: boolean;
  flightProvider: string;
  hasLiveHotelLine: boolean;
  hasSyntheticFlightLine: boolean;
  hasPlanningTransferLine: boolean;
}): ThailandCommercialReadiness {
  const hotels: ThailandCommercialSource =
    input.hotelLiveQuotesEnabled && input.hasLiveHotelLine
      ? 'live'
      : input.hotelLiveQuotesEnabled
        ? 'unavailable'
        : 'synthetic_mock';

  const flights: ThailandCommercialSource =
    input.flightProvider === 'mock' || input.hasSyntheticFlightLine
      ? 'synthetic_mock'
      : 'unavailable';

  const transfers: ThailandCommercialSource = input.hasPlanningTransferLine
    ? 'planning_rate'
    : 'unavailable';

  const notes: string[] = [];
  if (hotels !== 'live') {
    notes.push('Hotel quotes are seed/synthetic until HOTEL_LIVE_QUOTES_ENABLED maps published stays.');
  }
  if (flights === 'synthetic_mock') {
    notes.push('Open-jaw and domestic flights remain mock-labeled for Thailand combo.');
  }
  if (transfers === 'planning_rate') {
    notes.push('Airport transfers use planning matrices, not supplier observation yet.');
  }

  return {
    hotels,
    flights,
    transfers,
    // Combo flights and transfers have no live quote source yet.
    liveBudgetVerified: false,
    notes,
  };
}
