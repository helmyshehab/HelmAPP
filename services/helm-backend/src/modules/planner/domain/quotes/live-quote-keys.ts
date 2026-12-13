/** Canonical keys for short-lived shared hotel/flight quote evidence. */

export const LIVE_FLIGHT_FILTER_VERSION = 'cai-hkt-1stop-16h-checked-bag.v1';

export type HotelQuoteKeyParts = {
  placeId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  currency: string;
  /** Supplier property identity. Different room mappings must not share a quote. */
  propertyToken?: string;
  providerContext?: string;
};

export type FlightQuoteKeyParts = {
  origin: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  cabin: string;
  currency: string;
  filterVersion?: string;
  /** Prefer-airlines / pilot-fare variant so cache never crosses filter rules. */
  searchVariant?: string;
};

export function hotelQuoteEvidenceKey(parts: HotelQuoteKeyParts): string {
  return [
    'hotel',
    parts.placeId,
    parts.checkIn,
    parts.checkOut,
    `a${parts.adults}`,
    `c${parts.children}`,
    parts.currency.toUpperCase(),
    ...(parts.propertyToken ? [parts.propertyToken] : []),
    ...(parts.providerContext ? [parts.providerContext] : []),
  ].join('|');
}

/** Flight evidence key for the pilot party and fare rules actually sent to the provider. */
export function pilotFlightEvidenceKey(args: {
  origin: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  preferredAirlines: boolean;
  allowPilotAirArabia: boolean;
}): string {
  return flightQuoteEvidenceKey({
    origin: args.origin,
    destination: args.destination,
    checkIn: args.checkIn,
    checkOut: args.checkOut,
    adults: 2,
    children: 0,
    cabin: 'economy',
    currency: 'USD',
    filterVersion: LIVE_FLIGHT_FILTER_VERSION,
    searchVariant: [
      args.preferredAirlines ? 'preferred' : 'open',
      args.allowPilotAirArabia ? 'pilot' : 'no_pilot',
    ].join('+'),
  });
}

export function flightQuoteEvidenceKey(parts: FlightQuoteKeyParts): string {
  return [
    'flight',
    parts.origin.toUpperCase(),
    parts.destination.toUpperCase(),
    parts.checkIn,
    parts.checkOut,
    `a${parts.adults}`,
    `c${parts.children}`,
    parts.cabin.toLowerCase(),
    parts.currency.toUpperCase(),
    parts.filterVersion ?? LIVE_FLIGHT_FILTER_VERSION,
    parts.searchVariant ?? 'default',
  ].join('|');
}
