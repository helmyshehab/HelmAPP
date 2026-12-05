/**
 * Labeled, versioned synthetic quotes for the Phuket all-in mock budget pilot.
 * Test/demo data only — not live supplier prices.
 */

export const ALL_IN_QUOTE_VERSION = 'mock-all-in-quotes.v1';
export const ALL_IN_DESTINATION_AIRPORT = 'HKT';

export type AllInPartyBasis = 'per_person' | 'per_group' | 'per_night';

export type AllInSyntheticQuote = {
  quoteId: string;
  label: string;
  provider: 'mock';
  quoteVersion: typeof ALL_IN_QUOTE_VERSION;
  sourceCurrency: string;
  /** Decimal major units in sourceCurrency. */
  amount: string;
  partyBasis: AllInPartyBasis;
  notes?: string;
};

export type AllInFlightQuote = AllInSyntheticQuote & {
  originCode: string;
  destinationCode: string;
  /** Local arrival time at HKT on check-in day (HH:MM). */
  arriveLocal: string;
  /** Local departure time from HKT on check-out day (HH:MM). */
  departLocal: string;
  /** Minutes reserved after arrival / before departure for airport transfer. */
  transferBufferMinutes: number;
};

export type AllInStayQuote = AllInSyntheticQuote & {
  /** Match StayCandidate.areaSlug when placeSlug is absent. */
  areaSlug: string;
  /** Optional exact placeSlug override (prefix match allowed). */
  placeSlugPrefix?: string;
};

export type AllInActivityQuote = AllInSyntheticQuote & {
  experienceSlug: string;
};

export type AllInTransferQuote = AllInSyntheticQuote & {
  areaSlug: string;
  /** One-way minutes airport ↔ stay area (used for schedule buffers). */
  durationMinutes: number;
};

/** Outbound+return group flight quotes keyed by origin IATA. */
export const ALL_IN_FLIGHT_QUOTES: readonly AllInFlightQuote[] = [
  {
    quoteId: 'flight-cai-hkt-roundtrip',
    label: 'MOCK CAI ↔ HKT round-trip (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    originCode: 'CAI',
    destinationCode: ALL_IN_DESTINATION_AIRPORT,
    sourceCurrency: 'EGP',
    amount: '12500.00',
    partyBasis: 'per_person',
    arriveLocal: '14:00',
    departLocal: '18:00',
    transferBufferMinutes: 60,
    notes: 'Synthetic test quote — not a live airfare',
  },
  {
    quoteId: 'flight-auh-hkt-roundtrip',
    label: 'MOCK AUH ↔ HKT round-trip (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    originCode: 'AUH',
    destinationCode: ALL_IN_DESTINATION_AIRPORT,
    sourceCurrency: 'EGP',
    amount: '9800.00',
    partyBasis: 'per_person',
    arriveLocal: '12:30',
    departLocal: '19:30',
    transferBufferMinutes: 60,
    notes: 'Synthetic test quote — not a live airfare',
  },
];

/**
 * Stay quotes by area. Patong is cheaper per night but pairs with an expensive
 * airport transfer so the cheapest hotel is not the cheapest complete trip.
 */
export const ALL_IN_STAY_QUOTES: readonly AllInStayQuote[] = [
  {
    quoteId: 'stay-kata-night',
    label: 'MOCK Kata stay per night (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    areaSlug: 'kata',
    placeSlugPrefix: 'kata-hotel',
    sourceCurrency: 'THB',
    amount: '3500.00',
    partyBasis: 'per_night',
    notes: 'Synthetic test quote — not a live hotel rate',
  },
  {
    quoteId: 'stay-patong-night',
    label: 'MOCK Patong stay per night (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    areaSlug: 'patong',
    placeSlugPrefix: 'patong-hotel',
    sourceCurrency: 'THB',
    amount: '2000.00',
    partyBasis: 'per_night',
    notes: 'Synthetic test quote — cheaper hotel, expensive transfer',
  },
];

export const ALL_IN_ACTIVITY_QUOTES: readonly AllInActivityQuote[] = [
  {
    quoteId: 'activity-sunset-cruise',
    label: 'MOCK Sunset Cruise (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    experienceSlug: 'sunset-cruise',
    sourceCurrency: 'THB',
    amount: '1800.00',
    partyBasis: 'per_person',
    notes: 'Synthetic test quote — not a live activity rate',
  },
];

/** Round-trip airport ↔ hotel group transfer quotes by stay area. */
export const ALL_IN_TRANSFER_QUOTES: readonly AllInTransferQuote[] = [
  {
    quoteId: 'transfer-hkt-kata-rt',
    label: 'MOCK HKT ↔ Kata airport transfers (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    areaSlug: 'kata',
    sourceCurrency: 'THB',
    amount: '800.00',
    partyBasis: 'per_group',
    durationMinutes: 45,
    notes: 'Synthetic test quote — inbound + outbound',
  },
  {
    quoteId: 'transfer-hkt-patong-rt',
    label: 'MOCK HKT ↔ Patong airport transfers (test data)',
    provider: 'mock',
    quoteVersion: ALL_IN_QUOTE_VERSION,
    areaSlug: 'patong',
    sourceCurrency: 'THB',
    // Deliberately expensive so cheapest stay loses on all-in total.
    amount: '18000.00',
    partyBasis: 'per_group',
    durationMinutes: 55,
    notes: 'Synthetic test quote — expensive transfer outweighs cheap stay',
  },
];

export function lookupFlightQuote(originCode: string): AllInFlightQuote | null {
  const code = originCode.trim().toUpperCase();
  return ALL_IN_FLIGHT_QUOTES.find((q) => q.originCode === code) ?? null;
}

export function lookupStayQuote(args: {
  areaSlug: string | null;
  placeSlug: string;
}): AllInStayQuote | null {
  const byPrefix = ALL_IN_STAY_QUOTES.find(
    (q) => q.placeSlugPrefix && args.placeSlug.startsWith(q.placeSlugPrefix),
  );
  if (byPrefix) return byPrefix;
  if (!args.areaSlug) return null;
  return ALL_IN_STAY_QUOTES.find((q) => q.areaSlug === args.areaSlug) ?? null;
}

export function lookupActivityQuote(experienceSlug: string): AllInActivityQuote | null {
  return ALL_IN_ACTIVITY_QUOTES.find((q) => q.experienceSlug === experienceSlug) ?? null;
}

export function lookupTransferQuote(areaSlug: string | null): AllInTransferQuote | null {
  if (!areaSlug) return null;
  return ALL_IN_TRANSFER_QUOTES.find((q) => q.areaSlug === areaSlug) ?? null;
}
