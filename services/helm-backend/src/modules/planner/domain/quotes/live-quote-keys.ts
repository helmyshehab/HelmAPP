/** Canonical keys for short-lived shared hotel/flight quote evidence. */

export const LIVE_FLIGHT_FILTER_VERSION = 'cai-hkt-1stop-16h-checked-bag.v1';

export type HotelQuoteKeyParts = {
  placeId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  currency: string;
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
  ].join('|');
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
