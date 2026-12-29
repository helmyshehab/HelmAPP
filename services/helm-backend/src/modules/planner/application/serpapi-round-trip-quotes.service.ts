import { Inject, Injectable, Optional } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { assertCalendarDate, checkOutFrom } from '../domain/normalize';
import { pilotFlightEvidenceKey } from '../domain/quotes/live-quote-keys';
import { LIVE_PILOT_EVIDENCE_TTL_MINUTES } from '../domain/quotes/compose-live-pilot-estimate';
import type { ProviderSearchOptions } from '../domain/quotes/live-search-metrics';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';

/** Maximum permitted elapsed time, including connections. */
export const MAX_LEG_MINUTES = 22 * 60;
const preferredAirlineCodes = 'G9,QR,MS';
const preferredFlightNumber = /^(G9|QR|MS)\s*\d/i;
const firstIncludedBag =
  /^1st checked bag(?: up to \d+(?:[.,]\d+)?\s*(?:kg|lbs?))? (?:free|included)$/i;
const includedBagPerAdult = /^1 free checked bag per (?:adult|passenger)$/i;
const includedBagsForTwo =
  /^(?:[2-9]|[1-9]\d+) free checked bags(?: up to \d+(?:[.,]\d+)?\s*(?:kg|lbs?)(?: each)?)?$/i;
const excludedCheckedBag =
  /^(?:no checked bags?(?: included)?|(?:1st )?checked bag(?:gage|s)?(?: not included| for a fee|:\s*(?:[A-Z]{3}\s*|[$€£])?\d+(?:[.,]\d+)?))$/i;

export function includedCheckedBagEvidence(policies: string[]): string | undefined {
  return policies.map((policy) => policy.trim()).find((policy) =>
    firstIncludedBag.test(policy) || includedBagPerAdult.test(policy) || includedBagsForTwo.test(policy));
}

const airport = z.object({
  id: z.string().regex(/^[A-Z]{3}$/),
  time: z.string().regex(/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/),
});
const segment = z.object({
  departure_airport: airport,
  arrival_airport: airport,
  flight_number: z.string().min(1).max(30),
  travel_class: z.literal('Economy').optional(),
});
const option = z.object({
  flights: z.array(segment).min(1).max(2),
  total_duration: z.number().int().positive().max(MAX_LEG_MINUTES),
  price: z.number().positive().max(1_000_000).optional(),
  departure_token: z.string().min(1).max(8192).optional(),
  booking_token: z.string().min(1).max(8192).optional(),
});
const matchOption = z.unknown().transform((item) => option.safeParse(item)).array();
const response = z.object({
  search_metadata: z.object({ status: z.literal('Success') }),
  search_parameters: z.object({
    departure_id: z.string(),
    arrival_id: z.string(),
    outbound_date: z.string(),
    return_date: z.string(),
    currency: z.literal('USD'),
    adults: z.coerce.number().pipe(z.literal(2)),
  }),
  best_flights: matchOption.optional(),
  other_flights: matchOption.optional(),
});
const bookingResponse = z.object({
  search_metadata: z.object({ status: z.literal('Success') }),
  search_parameters: z.object({
    currency: z.literal('USD'),
    booking_token: z.string().optional(),
    adults: z.coerce.number().pipe(z.literal(2)).optional(),
  }),
  selected_flights: z.array(option).length(2),
  booking_options: z.array(z.unknown()),
});
const bookingOption = z.object({
  separate_tickets: z.literal(false).optional(),
  together: z.object({
    book_with: z.string().min(1).max(200),
    price: z.number().positive().max(1_000_000),
    option_title: z.string().optional(),
    baggage_prices: z.array(z.string()).default([]),
    extensions: z.array(z.string()).default([]),
    local_prices: z.array(z.object({
      currency: z.string().regex(/^[A-Z]{3}$/),
      price: z.number().positive().max(1_000_000),
    })).default([]),
  }),
});

type Option = z.output<typeof option>;
type Segment = z.output<typeof segment>;
type SellerFare = z.output<typeof bookingOption>['together'];
const observedSegment = z.object({
  from: airport.shape.id,
  to: airport.shape.id,
  departureLocal: airport.shape.time,
  arrivalLocal: airport.shape.time,
  flightNumber: segment.shape.flight_number,
}).strict();
const directAirArabiaEvidence = z.array(z.object({
  sourceUrl: z.string().url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'airarabia.com' || url.hostname.endsWith('.airarabia.com'));
  }),
  verifiedAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  adults: z.literal(2),
  fareName: z.string().trim().min(1).max(100),
  currency: z.enum(['USD', 'EGP']),
  totalMinor: z.number().int().positive(),
  outbound: z.array(observedSegment).min(1).max(2),
  inbound: z.array(observedSegment).min(1).max(2),
  outboundCheckedBagsPerAdult: z.number().int().min(1),
  inboundCheckedBagsPerAdult: z.number().int().min(1),
}).strict()).max(20);
type AirArabiaEvidence = z.output<typeof directAirArabiaEvidence>;

function parseAirArabiaEvidence(raw?: string): AirArabiaEvidence {
  if (!raw) return [];
  try {
    return directAirArabiaEvidence.parse(JSON.parse(raw));
  } catch {
    return [];
  }
}

function verifyAirArabiaBaggage(
  fare: SellerFare, entries: AirArabiaEvidence,
  outbound: RoundTripObservation['outbound'], inbound: RoundTripObservation['inbound'],
) {
  const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (normalize(fare.book_with) !== 'air arabia' || !fare.option_title) return undefined;
  const fareName = normalize(fare.option_title);
  const now = Date.now();
  const match = entries.find((entry) => {
    const verifiedAt = Date.parse(entry.verifiedAt);
    const expiresAt = Date.parse(entry.expiresAt);
    const prices = entry.currency === 'USD'
      ? [fare.price] : fare.local_prices.filter((price) => price.currency === entry.currency).map(({ price }) => price);
    return verifiedAt <= now && now < expiresAt && expiresAt - verifiedAt <= 60 * 60 * 1000 &&
      normalize(entry.fareName) === fareName && prices.some((price) => Math.round(price * 100) === entry.totalMinor) &&
      isDeepStrictEqual(entry.outbound, outbound) && isDeepStrictEqual(entry.inbound, inbound);
  });
  return match ? 'Air Arabia fare verified: one included checked bag per adult in both directions' : undefined;
}
export type RoundTripObservation = {
  currency: 'USD';
  totalMinor: number;
  seller: string;
  checkedBagsPerAdult?: 1;
  baggageEvidence: string;
  outboundDurationMinutes: number;
  inboundDurationMinutes: number;
  outboundStops: 0 | 1;
  inboundStops: 0 | 1;
  outbound: Array<{ from: string; to: string; departureLocal: string; arrivalLocal: string; flightNumber: string }>;
  inbound: RoundTripObservation['outbound'];
};
export type RoundTripSearch = {
  origin: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  allowPilotAirArabia?: boolean;
};

const pilotFareConfig = z.object({
  origin: airport.shape.id,
  destination: airport.shape.id,
  checkIn: z.string().date(),
  checkOut: z.string().date(),
  totalMinorUsd: z.number().int().positive().max(100_000_000),
}).strict();

export function pilotAirArabiaFareForTrip(
  env: Pick<AppEnv, 'PLANNER_LIVE_ITINERARY_ENABLED' | 'PLANNER_AIR_ARABIA_PILOT_FARE_JSON'>,
  trip: RoundTripSearch,
): number | undefined {
  if (env.PLANNER_LIVE_ITINERARY_ENABLED !== 'true' || !env.PLANNER_AIR_ARABIA_PILOT_FARE_JSON) return;
  try {
    const fare = pilotFareConfig.parse(JSON.parse(env.PLANNER_AIR_ARABIA_PILOT_FARE_JSON));
    if (fare.origin === trip.origin && fare.destination === trip.destination &&
        fare.checkIn === trip.checkIn && fare.checkOut === trip.checkOut) return fare.totalMinorUsd;
  } catch {
    // An invalid staff configuration never approves a fare.
  }
}
export type RoundTripSearchResult = {
  status:
    | 'observed'
    | 'no_results'
    | 'baggage_unverified'
    | 'search_cap_reached'
    | 'quota_exhausted'
    | 'provider_unavailable';
  quote: RoundTripObservation | null;
  requests: number;
};
const providerTimeoutMs = 16_000;

function validLeg(flights: Segment[], from: string, to: string, departDate: string, arriveDate?: string) {
  if (flights.length > 2) return false;
  if (flights[0]!.departure_airport.id !== from || flights.at(-1)!.arrival_airport.id !== to ||
      !flights[0]!.departure_airport.time.startsWith(departDate) ||
      (arriveDate && !flights.at(-1)!.arrival_airport.time.startsWith(arriveDate))) return false;
  try {
    for (const flight of flights) {
      assertCalendarDate(flight.departure_airport.time.slice(0, 10), 'departure');
      assertCalendarDate(flight.arrival_airport.time.slice(0, 10), 'arrival');
    }
  } catch {
    return false;
  }
  const [first, second] = flights;
  return !second || (first!.arrival_airport.id === second.departure_airport.id &&
    first!.arrival_airport.time < second.departure_airport.time);
}

function project(flights: Segment[]): RoundTripObservation['outbound'] {
  return flights.map((flight) => ({
    from: flight.departure_airport.id,
    to: flight.arrival_airport.id,
    departureLocal: flight.departure_airport.time,
    arrivalLocal: flight.arrival_airport.time,
    flightNumber: flight.flight_number,
  }));
}

function stopsFor(flights: Segment[]): 0 | 1 {
  return flights.length === 1 ? 0 : 1;
}

@Injectable()
export class SerpApiRoundTripQuotesService {
  private month = '';
  private calls = 0;
  private readonly inFlight = new Map<string, Promise<RoundTripSearchResult>>();

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Optional()
    @Inject(PlannerLiveQuoteEvidenceRepository)
    private readonly evidence?: PlannerLiveQuoteEvidenceRepository,
  ) {}

  /** Test/reset seam for monthly quota accounting. */
  resetMonthlyQuotaForTests() {
    this.month = '';
    this.calls = 0;
  }

  search(
    input: RoundTripSearch,
    opts?: ProviderSearchOptions,
  ): Promise<RoundTripSearchResult> {
    if (opts?.signal?.aborted || (opts?.deadlineAt != null && Date.now() >= opts.deadlineAt)) {
      return Promise.resolve({ status: 'provider_unavailable', quote: null, requests: 0 });
    }
    const id = JSON.stringify(input);
    const existing = this.inFlight.get(id);
    if (existing) return existing;
    const result = this.searchOnce(input, opts).finally(() => this.inFlight.delete(id));
    this.inFlight.set(id, result);
    return result;
  }

  private flightEvidenceKey(input: RoundTripSearch): string {
    return pilotFlightEvidenceKey({
      origin: input.origin,
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      preferredAirlines: this.env.PLANNER_PREFERRED_AIRLINES_ENABLED === 'true',
      allowPilotAirArabia: input.allowPilotAirArabia === true,
    });
  }

  private async searchOnce(
    input: RoundTripSearch,
    opts?: ProviderSearchOptions,
  ): Promise<RoundTripSearchResult> {
    const evidenceKey = this.flightEvidenceKey(input);
    if (this.evidence) {
      const cached = await this.evidence.getFreshEvidence(evidenceKey);
      if (cached && cached.quote && typeof cached.status === 'string') {
        return {
          status: cached.status as RoundTripSearchResult['status'],
          quote: cached.quote as RoundTripSearchResult['quote'],
          requests: 0,
        };
      }
    }
    if (opts?.signal?.aborted || (opts?.deadlineAt != null && Date.now() >= opts.deadlineAt)) {
      return { status: 'provider_unavailable', quote: null, requests: 0 };
    }
    const key = this.env.SERPAPI_KEY ?? this.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;
    if (!key) return { status: 'provider_unavailable', quote: null, requests: 0 };
    const searchCap = this.env.PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH;
    const preferredAirlines = this.env.PLANNER_PREFERRED_AIRLINES_ENABLED === 'true';
    const pilotFare = input.allowPilotAirArabia && !preferredAirlines
      ? pilotAirArabiaFareForTrip(this.env, input) : undefined;
    const acceptsCarriers = (flights: Segment[]) =>
      !preferredAirlines || flights.every((flight) => preferredFlightNumber.test(flight.flight_number));
    let requests = 0;
    let quotaExhausted = false;
    let searchCapReached = false;
    let providerUnavailable = false;
    let providerRejected = false;
    const fetchQuote = async (params: Record<string, string>): Promise<unknown> => {
      if (providerRejected || quotaExhausted) return undefined;
      if (opts?.signal?.aborted || (opts?.deadlineAt != null && Date.now() >= opts.deadlineAt)) {
        providerUnavailable = true;
        return undefined;
      }
      if (requests >= searchCap) {
        searchCapReached = true;
        return undefined;
      }
      const month = new Date().toISOString().slice(0, 7);
      if (month !== this.month) {
        this.month = month;
        this.calls = 0;
      }
      if (this.calls >= this.env.PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH) {
        quotaExhausted = true;
        return undefined;
      }
      this.calls++;
      requests++;
      const url = new URL('https://serpapi.com/search.json');
      url.search = new URLSearchParams({
        engine: 'google_flights', api_key: key, currency: 'USD', hl: 'en', gl: 'us', adults: '2',
        ...params,
      }).toString();
      try {
        const remaining =
          opts?.deadlineAt != null
            ? Math.max(1, Math.min(providerTimeoutMs, opts.deadlineAt - Date.now()))
            : providerTimeoutMs;
        const timeout = AbortSignal.timeout(remaining);
        const fetchSignal =
          opts?.signal && typeof AbortSignal.any === 'function'
            ? AbortSignal.any([timeout, opts.signal])
            : timeout;
        opts?.onProviderCall?.();
        const fetched = await fetch(url, { signal: fetchSignal, redirect: 'error' });
        if (fetched.ok) return await fetched.json();
        if (fetched.status === 429) quotaExhausted = true;
        if (fetched.status === 401 || fetched.status === 403) providerRejected = true;
      } catch {
        // Provider exceptions can contain request URLs and credentials.
      }
      providerUnavailable = true;
      return undefined;
    };

    const routeParameters = (outboundDate: string) => ({
      departure_id: input.origin,
      arrival_id: input.destination, outbound_date: outboundDate, return_date: input.checkOut,
      type: '1', travel_class: '1', stops: '2', max_duration: String(MAX_LEG_MINUTES), sort_by: '2',
      ...(preferredAirlines ? { include_airlines: preferredAirlineCodes }
        : pilotFare === undefined ? {} : { include_airlines: 'G9' }),
    });
    const searchLeg = async (outboundDate: string, token?: string): Promise<Option[]> => {
      const payload = await fetchQuote({
        ...routeParameters(outboundDate),
        ...(token ? { departure_token: token } : {}),
      });
      if (payload === undefined) return [];
      const parsed = response.safeParse(payload);
      if (parsed.success) {
        const p = parsed.data.search_parameters;
        if (p.departure_id === input.origin && p.arrival_id === input.destination &&
            p.outbound_date === outboundDate && p.return_date === input.checkOut) {
          return [...(parsed.data.best_flights ?? []), ...(parsed.data.other_flights ?? [])]
            .flatMap((item) => item.success ? [item.data] : []);
        }
      }
      providerUnavailable = true;
      return [];
    };

    type Pair = {
      outboundDate: string;
      outbound: Option;
      inbound: Option;
      token: string;
      price: number;
    };
    const pairs = new Map<string, Pair>();
    const departures: Array<{ date: string; options: Option[] }> = [];
    // Search both dates before expanding any return combinations.
    for (const date of [input.checkIn, checkOutFrom(input.checkIn, -1)]) {
      const outbounds = (await searchLeg(date))
        .filter((item) => item.departure_token &&
          acceptsCarriers(item.flights) &&
          validLeg(item.flights, input.origin, input.destination, date, input.checkIn))
        .sort((a, b) => (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER));
      if (searchCapReached || quotaExhausted || providerRejected) break;
      departures.push({ date, options: outbounds });
    }

    const seenOutboundTokens = new Set<string>();
    const maxOptions = Math.max(0, ...departures.map(({ options }) => options.length));
    let returnSearchTruncated = false;
    const sellerLookupTarget = Math.max(1, Math.floor((searchCap - departures.length) / 2));
    // Alternate dates and preserve enough quota to check discovered fares with sellers.
    returnSearch:
    for (let index = 0; index < maxOptions; index++) {
      for (const { date, options } of departures) {
        const outbound = options[index];
        const token = outbound?.departure_token;
        if (!outbound || !token || seenOutboundTokens.has(token)) continue;
        const searchRemaining = searchCap - requests;
        const monthlyRemaining = this.env.PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH - this.calls;
        const remaining = Math.min(searchRemaining, monthlyRemaining);
        if (remaining <= Math.min(pairs.size, sellerLookupTarget)) {
          returnSearchTruncated = true;
          break returnSearch;
        }
        seenOutboundTokens.add(token);
        const returns = await searchLeg(date, token);
        if (searchCapReached || quotaExhausted || providerRejected) break returnSearch;
        for (const inbound of returns) {
          if (!inbound.booking_token || inbound.price == null || pairs.has(inbound.booking_token) ||
              !acceptsCarriers(inbound.flights) ||
              !validLeg(inbound.flights, input.destination, input.origin, input.checkOut)) continue;
          pairs.set(inbound.booking_token, {
            outboundDate: date, outbound, inbound, token: inbound.booking_token, price: inbound.price,
          });
        }
      }
    }

    const quotes: RoundTripObservation[] = [];
    const airlineEvidence = parseAirArabiaEvidence(this.env.PLANNER_AIR_ARABIA_VERIFIED_FARES_JSON);
    const rankedPairs = [...pairs.values()].sort((a, b) => a.price - b.price);
    const legCarriers = (leg: Option) => [...new Set(leg.flights.map((flight) =>
      flight.flight_number.trim().toUpperCase().match(/^[A-Z0-9]{2}(?=\s*\d)/)?.[0] ?? '',
    ))].join(',');
    const seenCarrierCombinations = new Set<string>();
    const firstByCarrier: Pair[] = [];
    const repeatCarriers: Pair[] = [];
    for (const pair of rankedPairs) {
      const key = [legCarriers(pair.outbound), legCarriers(pair.inbound)].join('/');
      if (seenCarrierCombinations.has(key)) {
        repeatCarriers.push(pair);
      } else {
        firstByCarrier.push(pair);
        seenCarrierCombinations.add(key);
      }
    }
    // Check a different carrier combination before variants of the same cheap itinerary.
    for (const { outboundDate, outbound, inbound, token } of [...firstByCarrier, ...repeatCarriers]) {
      const payload = await fetchQuote({ ...routeParameters(outboundDate), booking_token: token });
      if (quotaExhausted || searchCapReached || providerRejected) break;
      if (payload === undefined) continue;
      const checked = bookingResponse.safeParse(payload);
      if (!checked.success || (checked.data.search_parameters.booking_token != null &&
          checked.data.search_parameters.booking_token !== token)) {
        providerUnavailable = true;
        continue;
      }
      const [selectedOutbound, selectedInbound] = checked.data.selected_flights;
      if (!validLeg(selectedOutbound!.flights, input.origin, input.destination, outboundDate, input.checkIn) ||
          !validLeg(selectedInbound!.flights, input.destination, input.origin, input.checkOut) ||
          selectedOutbound!.total_duration > MAX_LEG_MINUTES ||
          selectedInbound!.total_duration > MAX_LEG_MINUTES) continue;
      const outboundSegments = project(outbound.flights);
      const inboundSegments = project(inbound.flights);
      if (!isDeepStrictEqual(project(selectedOutbound!.flights), outboundSegments) ||
          !isDeepStrictEqual(project(selectedInbound!.flights), inboundSegments)) continue;
      for (const item of checked.data.booking_options) {
        const offer = bookingOption.safeParse(item);
        if (!offer.success) continue;
        const fare = offer.data.together;
        const totalMinor = Math.round(fare.price * 100);
        if (pilotFare !== undefined &&
            (fare.book_with.trim().toLowerCase() !== 'air arabia' || totalMinor !== pilotFare)) continue;
        const policies = [...fare.baggage_prices, ...fare.extensions];
        const excludesCheckedBag = policies.some((policy) => excludedCheckedBag.test(policy.trim()));
        if (!preferredAirlines && excludesCheckedBag) continue;
        const includedBags = excludesCheckedBag ? undefined : includedCheckedBagEvidence(policies);
        const baggageEvidence = preferredAirlines
          ? (policies.map((policy) => policy.trim()).filter((policy) =>
              policy.length <= 120 && /checked|carry.on|hand baggage/i.test(policy) && !policy.includes('://'))
                .slice(0, 4).join(' · ') || 'Baggage allowance unavailable from seller')
          : includedBags ??
          verifyAirArabiaBaggage(fare, airlineEvidence, outboundSegments, inboundSegments) ??
          (pilotFare === undefined ? undefined :
            'Checked baggage confirmed by you for this pilot. Recheck both directions with the airline before payment.');
        if (!baggageEvidence) continue;
        quotes.push({
          currency: 'USD',
          totalMinor,
          seller: fare.book_with,
          ...(!preferredAirlines || includedBags ? { checkedBagsPerAdult: 1 as const } : {}),
          baggageEvidence,
          outboundDurationMinutes: selectedOutbound!.total_duration,
          inboundDurationMinutes: selectedInbound!.total_duration,
          outboundStops: stopsFor(selectedOutbound!.flights),
          inboundStops: stopsFor(selectedInbound!.flights),
          outbound: outboundSegments,
          inbound: inboundSegments,
        });
      }
    }
    quotes.sort((a, b) => a.totalMinor - b.totalMinor);
    const quote = quotes[0] ?? null;
    if (returnSearchTruncated) {
      if (requests < searchCap && this.calls >= this.env.PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH) quotaExhausted = true;
      else searchCapReached = true;
    }
    const status = quote ? 'observed'
      : quotaExhausted ? 'quota_exhausted'
      : searchCapReached ? 'search_cap_reached'
      : providerUnavailable ? 'provider_unavailable'
      : pairs.size && !preferredAirlines ? 'baggage_unverified'
      : 'no_results';
    const result: RoundTripSearchResult = { status, quote, requests };
    if (this.evidence && quote) {
      const ttlMinutes = Math.max(
        1,
        Math.floor((this.env.PLANNER_PREVIEW_TTL_SECONDS ?? LIVE_PILOT_EVIDENCE_TTL_MINUTES * 60) / 60),
      );
      await this.evidence.putEvidence({
        quoteKey: evidenceKey,
        provider: 'google_flights',
        payload: { status, quote },
        ttlMinutes,
      });
    }
    return result;
  }
}
