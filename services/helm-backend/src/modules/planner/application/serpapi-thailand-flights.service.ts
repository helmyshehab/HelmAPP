import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { checkOutFrom } from '../domain/normalize';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';
import { includedCheckedBagEvidence, MAX_LEG_MINUTES } from './serpapi-round-trip-quotes.service';

const timestamp = z.string().regex(/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/);
const airport = z.object({ id: z.string().regex(/^[A-Z]{3}$/), time: timestamp });
const segment = z.object({
  departure_airport: airport,
  arrival_airport: airport,
  flight_number: z.string().min(1).max(30),
});
const option = z.object({
  flights: z.array(segment).min(1).max(2),
  total_duration: z.number().int().positive(),
  price: z.number().positive().max(1_000_000),
  booking_token: z.string().min(1).max(8192).optional(),
});
const providerResponse = z.object({
  search_metadata: z.object({ status: z.literal('Success') }),
  search_parameters: z.object({ currency: z.literal('USD'), adults: z.coerce.number().optional() }),
  best_flights: z.array(z.unknown()).default([]),
  other_flights: z.array(z.unknown()).default([]),
  selected_flights: z.array(z.unknown()).default([]),
  booking_options: z.array(z.unknown()).default([]),
});
const bookingOption = z.object({
  separate_tickets: z.literal(false).optional(),
  together: z.object({
    book_with: z.string().min(1).max(200),
    option_title: z.string().optional(),
    price: z.number().positive().max(1_000_000),
    baggage_prices: z.array(z.string()).default([]),
    extensions: z.array(z.string()).default([]),
  }),
});
const flightQuote = z.object({
  currency: z.literal('USD'),
  totalMinor: z.number().int().positive(),
  seller: z.string(),
  baggageEvidence: z.string().nullable(),
  durationMinutes: z.number().int().positive(),
  observedAt: z.string().datetime(),
  flights: z.array(z.object({
    from: airport.shape.id,
    to: airport.shape.id,
    departureLocal: timestamp,
    arrivalLocal: timestamp,
    flightNumber: z.string(),
  })).min(1).max(2),
});
export type ThailandFlightQuote = z.infer<typeof flightQuote>;

const directAirArabiaFares = z.array(z.object({
  sourceUrl: z.string().url().refine((value) => {
    const source = new URL(value);
    return source.protocol === 'https:' &&
      (source.hostname === 'airarabia.com' || source.hostname.endsWith('.airarabia.com'));
  }),
  observedAt: flightQuote.shape.observedAt,
  adults: z.literal(2),
  currency: flightQuote.shape.currency,
  totalMinor: flightQuote.shape.totalMinor,
  fareName: z.string().trim().min(1).max(60),
  checkedBagsPerAdult: z.number().int().min(1),
  flights: flightQuote.shape.flights,
}).strict()).max(20);

function configuredAirArabiaFares(raw: string | undefined) {
  if (!raw) return [];
  try {
    return directAirArabiaFares.parse(JSON.parse(raw));
  } catch {
    return [];
  }
}


export type ThailandFlightLeg = {
  from: string;
  to: string;
  departures: string[];
  arriveOn?: string;
  nonstop?: boolean;
  earliestArrivalLocal?: string;
  latestArrivalLocal?: string;
};

export const legResult = z.object({
  checked: z.array(flightQuote), providerAvailable: z.boolean(), quotaExhausted: z.boolean().optional(),
});
type LegResult = z.infer<typeof legResult>;

export function thailandFlightEvidenceKey(leg: ThailandFlightLeg): string {
  return 'thailand-oneway-v3|' + JSON.stringify(leg);
}
export const THAILAND_FAST_LEG_MAX_MINUTES = 18 * 60;
export const THAILAND_LEG_MAX_MINUTES = MAX_LEG_MINUTES;
export const THAILAND_LIVE_QUOTE_TTL_MINUTES = 10;
export const THAILAND_LIVE_CHECKOUT_MIN_MS = 60_000;

function validOptions(rows: unknown[], leg: ThailandFlightLeg, date: string) {
  return rows.flatMap((row) => {
    const parsed = option.safeParse(row);
    if (!parsed.success) return [];
    const value = parsed.data;
    const [first, second] = value.flights;
    const last = value.flights.at(-1)!;
    const arrival = last.arrival_airport.time;
    if (value.total_duration > THAILAND_LEG_MAX_MINUTES ||
        first!.departure_airport.id !== leg.from || last.arrival_airport.id !== leg.to ||
        first!.departure_airport.time.slice(0, 10) !== date ||
        (leg.earliestArrivalLocal != null && arrival.slice(11) < leg.earliestArrivalLocal) ||
        (leg.latestArrivalLocal != null && arrival.slice(11) > leg.latestArrivalLocal) ||
        (leg.arriveOn != null && arrival.slice(0, 10) !== leg.arriveOn) ||
        (leg.nonstop && second) ||
        (second && (first!.arrival_airport.id !== second.departure_airport.id ||
          first!.arrival_airport.time >= second.departure_airport.time))) return [];
    return [value];
  });
}

function segments(flights: z.infer<typeof segment>[]) {
  return flights.map((f) => ({
    from: f.departure_airport.id,
    to: f.arrival_airport.id,
    departureLocal: f.departure_airport.time,
    arrivalLocal: f.arrival_airport.time,
    flightNumber: f.flight_number,
  }));
}

export function thailandRouteLegs(origin: string, bangkok: string, move: string, home: string): ThailandFlightLeg[] {
  return [
    { from: origin, to: 'BKK', departures: [checkOutFrom(bangkok, -1), bangkok], arriveOn: bangkok, latestArrivalLocal: '18:00' },
    { from: 'BKK', to: 'HKT', departures: [move], arriveOn: move, nonstop: true, latestArrivalLocal: '18:00' },
    { from: 'HKT', to: origin, departures: [home] },
  ];
}

export function chooseThailandFlightCards(results: LegResult[]) {
  const eligible = results.map(({ checked }) => checked.filter((quote) => quote.baggageEvidence !== null &&
    quote.durationMinutes <= THAILAND_LEG_MAX_MINUTES)
    .sort((a, b) => a.totalMinor - b.totalMinor || a.durationMinutes - b.durationMinutes));
  const fastestCap = eligible.map((quotes) => quotes.find((quote) => quote.durationMinutes <= THAILAND_FAST_LEG_MAX_MINUTES));
  const base = eligible.every((quotes) => quotes.length) ? eligible.map((quotes) => quotes[0]!) : null;
  const under18 = fastestCap.every((quote) => quote != null) ? fastestCap as ThailandFlightQuote[] : null;
  const upgrade = base && under18 && under18.some((quote, i) => quote !== base[i]) ? under18 : null;
  return { base, upgrade, bestVerified: eligible.map((quotes) => quotes[0] ?? null), observations: results.map(({ checked }) =>
    [...checked].sort((a, b) => a.totalMinor - b.totalMinor)[0] ?? null) };
}

function checkedBagEvidence(offer: z.infer<typeof bookingOption>['together'], flights: ThailandFlightQuote['flights']) {
  const policies = [...offer.baggage_prices, ...offer.extensions];
  const excludesCheckedBag = policies.some((policy) =>
    /\b(?:no checked bag(?:gage|s)?|checked bag(?:gage|s)? not included|checked bag(?:gage|s)? for a fee)\b/i.test(policy) ||
    /^1st checked bag:\s*(?:[A-Z]{3}\s*|[$€£])?[1-9]/i.test(policy.trim()));
  if (excludesCheckedBag) return null;

  const explicit = includedCheckedBagEvidence(policies);
  if (explicit) return explicit;

  const bundle = offer.option_title?.trim();
  const [first, last] = flights;
  const cairoViaSharjah = flights.length === 2 && first!.to === 'SHJ' && last!.from === 'SHJ' &&
    (first!.from === 'CAI' || last!.to === 'CAI') &&
    flights.every(({ flightNumber }) => /^G9\s*\d+$/i.test(flightNumber.trim()));

  // Air Arabia publishes an included allowance for its Cairo fares via Sharjah.
  // Google may omit the bundle name or show only the carry-on field.
  if (offer.book_with.trim().toLowerCase() === 'air arabia' && cairoViaSharjah &&
      (!bundle || /^(Basic|Value|Ultimate)$/i.test(bundle))) {
    return 'Air Arabia' + (bundle ? ' ' + bundle : '') + ' Cairo fare rules: one checked bag per adult included';
  }
  return null;
}

@Injectable()
export class SerpApiThailandFlightsService {
  private readonly pending = new Map<string, Promise<LegResult>>();

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Inject(PlannerLiveQuoteEvidenceRepository) private readonly evidence: PlannerLiveQuoteEvidenceRepository,
  ) {}

  search(leg: ThailandFlightLeg, deadline: number): Promise<LegResult> {
    const key = thailandFlightEvidenceKey(leg);
    const pending = this.pending.get(key);
    if (pending) return pending;
    const result = this.searchOnce(leg, key, deadline).finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }

  private async searchOnce(leg: ThailandFlightLeg, key: string, deadline: number): Promise<LegResult> {
    const cached = legResult.safeParse(await this.evidence.getFreshEvidence(key));
    const freshThrough = Math.max(Date.now(), deadline) + THAILAND_LIVE_CHECKOUT_MIN_MS;
    if (cached.success && cached.data.checked.length > 0 && cached.data.checked.every((quote) =>
      Date.parse(quote.observedAt) + THAILAND_LIVE_QUOTE_TTL_MINUTES * 60_000 > freshThrough)) {
      return cached.data;
    }
    const apiKey = this.env.SERPAPI_KEY ?? this.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;
    if (!apiKey) return { checked: [], providerAvailable: false };
    let requests = 0;
    let providerAvailable = false;
    let quotaExhausted = false;
    const limit = this.env.PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH;
    const request = async (date: string, bookingToken?: string, airline?: string) => {
      if (quotaExhausted || Date.now() >= deadline || requests >= limit) return null;
      const capacity = await this.evidence.reserveCapacity({
        provider: 'google_flights', units: 1, monthlyLimit: this.env.PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH,
      });
      if (!capacity) {
        quotaExhausted = true;
        return null;
      }
      if (Date.now() >= deadline) {
        await this.evidence.consumeReservation({ ...capacity, usedUnits: 0 });
        return null;
      }
      requests++;
      const url = new URL('https://serpapi.com/search.json');
      url.search = new URLSearchParams({
        engine: 'google_flights', api_key: apiKey, currency: 'USD', hl: 'en', gl: 'us',
        adults: '2', type: '2', travel_class: '1', sort_by: '2', no_cache: 'true',
        max_duration: String(THAILAND_LEG_MAX_MINUTES),
        ...(leg.latestArrivalLocal === '18:00' ? {
          outbound_times: '0,23,' + (leg.earliestArrivalLocal?.slice(0, 2) ?? '0') + ',18',
        } : {}),
        ...(airline ? { include_airlines: airline, show_hidden: 'true' } : {}),
        departure_id: leg.from, arrival_id: leg.to, outbound_date: date, stops: leg.nonstop ? '1' : '2',
        ...(bookingToken ? { booking_token: bookingToken } : {}),
      }).toString();
      try {
        const response = await fetch(url, {
          redirect: 'error',
          signal: AbortSignal.timeout(Math.max(1, Math.min(16_000, deadline - Date.now()))),
        });
        if (response.status === 429) quotaExhausted = true;
        if (!response.ok) return null;
        const parsed = providerResponse.safeParse(await response.json());
        if (!parsed.success || (parsed.data.search_parameters.adults ?? 2) !== 2) return null;
        providerAvailable = true;
        return parsed.data;
      } catch {
        // Do not log provider URLs, which include the key.
        return null;
      } finally {
        await this.evidence.consumeReservation({ ...capacity, usedUnits: 1 });
      }
    };

    const discovered = [];
    for (const date of leg.departures) {
      const response = await request(date);
      if (!response) continue;
      for (const candidate of validOptions([...response.best_flights, ...response.other_flights], leg, date)) {
        discovered.push({ date, candidate });
      }
    }
    const cairoInternational = !leg.nonstop && (leg.from === 'CAI' || leg.to === 'CAI');
    if (cairoInternational && requests + 1 < limit && !discovered.some(({ candidate }) =>
      candidate.booking_token && candidate.flights.every(({ flight_number }) => /^G9\s*\d+$/i.test(flight_number)))) {
      const date = leg.departures[0]!;
      const response = await request(date, undefined, 'G9');
      if (response) {
        for (const candidate of validOptions([...response.best_flights, ...response.other_flights], leg, date)) {
          discovered.push({ date, candidate });
        }
      }
    }
    const found = discovered.filter(({ candidate }) => candidate.booking_token);
    found.sort((a, b) => a.candidate.price - b.candidate.price ||
      a.candidate.total_duration - b.candidate.total_duration);
    const seen = new Set<string>();
    const checked: ThailandFlightQuote[] = [];
    const directFares = configuredAirArabiaFares(this.env.PLANNER_AIR_ARABIA_VERIFIED_ONE_WAY_FARES_JSON);
    for (const fare of directFares) {
      const observedAt = Date.parse(fare.observedAt);
      if (observedAt > Date.now() || observedAt + THAILAND_LIVE_QUOTE_TTL_MINUTES * 60_000 <= freshThrough ||
          !fare.flights.every(({ flightNumber }) => /^G9\s*\d+$/i.test(flightNumber.trim()))) continue;
      const match = discovered.find(({ candidate }) => isDeepStrictEqual(segments(candidate.flights), fare.flights));
      if (!match) continue;
      checked.push({
        currency: fare.currency, totalMinor: fare.totalMinor, observedAt: fare.observedAt,
        flights: fare.flights, durationMinutes: match.candidate.total_duration, seller: 'Air Arabia',
        baggageEvidence: 'Air Arabia ' + fare.fareName + ' booking quote: one checked bag per adult covered',
      });
    }
    // Check the cheapest offer of each carrier before spending the remaining calls on duplicates.
    const byCarrier = new Map<string, (typeof found)[number]>();
    for (const entry of found) {
      const carrier = entry.candidate.flights[0]!.flight_number.slice(0, 2).toUpperCase();
      if (!byCarrier.has(carrier)) byCarrier.set(carrier, entry);
    }
    const directAirArabiaCandidate = cairoInternational ? byCarrier.get('G9') : undefined;
    const shortlist = [...new Set([
      ...(directAirArabiaCandidate ? [directAirArabiaCandidate] : []),
      ...byCarrier.values(), ...found.filter(({ candidate }) => candidate.total_duration <= THAILAND_FAST_LEG_MAX_MINUTES),
      ...found,
    ])];
    for (const { date, candidate } of shortlist) {
      if (quotaExhausted || requests >= limit || Date.now() >= deadline) break;
      const token = candidate.booking_token!;
      if (seen.has(token)) continue;
      seen.add(token);
      const response = await request(date, token);
      if (!response) continue;
      const selected = validOptions(response.selected_flights.map((row) => ({
        ...(typeof row === 'object' && row !== null ? row : {}), price: candidate.price,
      })), leg, date);
      if (selected.length !== 1 ||
          JSON.stringify(segments(selected[0]!.flights)) !== JSON.stringify(segments(candidate.flights))) continue;
      for (const raw of response.booking_options) {
        const parsed = bookingOption.safeParse(raw);
        if (!parsed.success) continue;
        const offer = parsed.data.together;
        const flights = segments(selected[0]!.flights);
        checked.push({
          currency: 'USD',
          totalMinor: Math.round(offer.price * 100),
          seller: offer.book_with,
          baggageEvidence: checkedBagEvidence(offer, flights),
          durationMinutes: selected[0]!.total_duration,
          observedAt: new Date().toISOString(),
          flights,
        });
      }
    }
    const result = { checked, providerAvailable, quotaExhausted };
    if (checked.some((quote) => quote.baggageEvidence !== null)) {
      await this.evidence.putEvidence({
        quoteKey: key, provider: 'google_flights', payload: result,
        ttlMinutes: THAILAND_LIVE_QUOTE_TTL_MINUTES,
      });
    }
    return result;
  }
}
