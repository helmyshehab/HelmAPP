import { THAILAND_COMBO_DOMESTIC_LEG } from '../../planner/domain/destination-airports';

export const THAILAND_COMBO_FLIGHT_KEYS = {
  outbound: 'combo-flight-outbound',
  domestic: 'combo-flight-domestic',
  return: 'combo-flight-return',
} as const;

export type ThailandComboFlightLeg = {
  key: (typeof THAILAND_COMBO_FLIGHT_KEYS)[keyof typeof THAILAND_COMBO_FLIGHT_KEYS];
  kind: 'flights' | 'domestic_flights';
  label: string;
  departureAirport: string;
  arrivalAirport: string;
};

function iata(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

function nestedAirport(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  return iata(record.departureAirportCode)
    ?? nestedAirport(record.answers)
    ?? nestedAirport(record.request);
}

/** Origin airport saved with the accepted combo itinerary. */
export function thailandComboOriginAirport(itinerary: unknown): string | null {
  return nestedAirport(itinerary);
}

/**
 * Booked combo flight legs derived from accepted inclusions and the saved origin.
 * Stays-only bookings produce no flight rows. Domestic BKK→HKT stays separate
 * from the international open-jaw pair.
 */
export function thailandComboFlightLegs(
  itinerary: unknown,
  inclusions: readonly string[],
): ThailandComboFlightLeg[] {
  if (!inclusions.includes('flights')) return [];
  const origin = thailandComboOriginAirport(itinerary);
  if (!origin) return [];
  return [
    {
      key: THAILAND_COMBO_FLIGHT_KEYS.outbound,
      kind: 'flights',
      label: `Flight · ${origin} → BKK`,
      departureAirport: origin,
      arrivalAirport: 'BKK',
    },
    {
      key: THAILAND_COMBO_FLIGHT_KEYS.domestic,
      kind: 'domestic_flights',
      label: `Domestic flight · ${THAILAND_COMBO_DOMESTIC_LEG.from} → ${THAILAND_COMBO_DOMESTIC_LEG.to}`,
      departureAirport: THAILAND_COMBO_DOMESTIC_LEG.from,
      arrivalAirport: THAILAND_COMBO_DOMESTIC_LEG.to,
    },
    {
      key: THAILAND_COMBO_FLIGHT_KEYS.return,
      kind: 'flights',
      label: `Flight · HKT → ${origin}`,
      departureAirport: 'HKT',
      arrivalAirport: origin,
    },
  ];
}
