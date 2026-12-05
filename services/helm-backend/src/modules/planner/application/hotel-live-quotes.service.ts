import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { assertCalendarDate, checkOutFrom } from '../domain/normalize';
import type { NormalizedPlannerRequest } from '../domain/types';
import { PlannerRepository } from '../infrastructure/planner.repository';

const mappingSchema = z.record(z.string().uuid(), z.object({
  name: z.string().min(1).max(200),
  token: z.string().regex(/^[A-Za-z0-9_-]{1,512}$/),
}).strict());
const responseSchema = z.object({
  name: z.string(),
  property_token: z.string(),
  search_parameters: z.object({
    check_in_date: z.string(),
    check_out_date: z.string(),
    adults: z.coerce.number(),
    children: z.coerce.number(),
    currency: z.string(),
  }),
  total_rate: z.object({
    extracted_after_taxes_fees: z.number().positive().max(1_000_000).optional(),
  }).optional(),
});

/** Pilot party supported by the SerpAPI hotel observation path. */
export const HOTEL_QUOTE_SUPPORTED_PARTY = { adults: 2, children: 0 } as const;

export type HotelQuoteDates =
  | { mode: 'fixed'; checkIn: string; checkOut: string }
  | { mode: 'flexible'; from: string; through: string; nights: number };

export type HotelQuoteParty = { adults: number; children: number };

export type HotelQuoteStatus =
  | 'priced'
  | 'missing_total'
  | 'unverified_quote'
  | 'provider_error'
  | 'timeout'
  | 'unsupported_party'
  | 'no_results';

export type HotelLiveQuote = {
  placeId: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  totalMinor: number | null;
  currency: 'USD';
  status: HotelQuoteStatus;
  supplierConfirmationRequired: true;
};

export type HotelLiveSearchResult = {
  currency: 'USD';
  adults: number;
  children: number;
  nights: number;
  possibleCheckInDates: number;
  datesChecked: Array<{ checkIn: string; checkOut: string }>;
  /** Fraction of possible check-in starts that were sampled (0–1). */
  rangeCoverage: number;
  requests: number;
  cheapestChecked: HotelLiveQuote | null;
  /** Present when a priced stay was ranked cheapest among checked options. */
  selectionReason: 'Cheapest stay checked.' | null;
  quotes: HotelLiveQuote[];
  supplierConfirmationRequired: true;
  status: 'ok' | 'unsupported_party' | 'no_results' | 'not_configured';
};

export function selectQuoteDates(input: HotelQuoteDates, limit = 6) {
  const start = input.mode === 'fixed' ? input.checkIn : input.from;
  const end = input.mode === 'fixed' ? input.checkOut : input.through;
  assertCalendarDate(start, 'start');
  assertCalendarDate(end, 'end');
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
  const nights = input.mode === 'fixed' ? days : input.nights;
  const possible = days - nights + 1;
  if (!Number.isInteger(nights) || nights < 1 || nights > 14 || days > 60 || possible < 1) {
    throw AppException.validation('Use 1–14 nights within a date window of at most 60 days');
  }
  const count = Math.min(possible, limit);
  const dates = Array.from({ length: count }, (_, index) => {
    const offset = count === 1 ? 0 : Math.floor(index * (possible - 1) / (count - 1));
    const checkIn = checkOutFrom(start, offset);
    return { checkIn, checkOut: checkOutFrom(checkIn, nights) };
  });
  return { dates, possible, nights };
}

/** Map a normalized planner request into bounded hotel quote dates. */
export function hotelQuoteDatesFromNormalized(
  normalized: Pick<NormalizedPlannerRequest, 'dateMode' | 'candidateCheckIns' | 'nights'>,
): HotelQuoteDates | null {
  const nights = normalized.nights;
  const starts = normalized.candidateCheckIns;
  if (!Number.isInteger(nights) || nights < 1 || starts.length === 0) return null;
  if (normalized.dateMode === 'exact' || starts.length === 1) {
    const checkIn = starts[0]!;
    return { mode: 'fixed', checkIn, checkOut: checkOutFrom(checkIn, nights) };
  }
  const from = starts[0]!;
  const lastStart = starts[starts.length - 1]!;
  return {
    mode: 'flexible',
    from,
    through: checkOutFrom(lastStart, nights),
    nights,
  };
}

function emptyResult(
  party: HotelQuoteParty,
  status: HotelLiveSearchResult['status'],
  extras: Partial<HotelLiveSearchResult> = {},
): HotelLiveSearchResult {
  return {
    currency: 'USD',
    adults: party.adults,
    children: party.children,
    nights: extras.nights ?? 0,
    possibleCheckInDates: extras.possibleCheckInDates ?? 0,
    datesChecked: extras.datesChecked ?? [],
    rangeCoverage: extras.rangeCoverage ?? 0,
    requests: extras.requests ?? 0,
    cheapestChecked: null,
    selectionReason: null,
    quotes: extras.quotes ?? [],
    supplierConfirmationRequired: true,
    status,
  };
}

@Injectable()
export class HotelLiveQuotesService {
  private currentMonth = '';
  private used = 0;
  private readonly inFlight = new Map<string, Promise<HotelLiveSearchResult>>();

  constructor(
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** Monthly provider-call budget (attempts, including retries). */
  get maxCallsPerMonth(): number {
    return this.env.HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH ?? 200;
  }

  get maxRetries(): number {
    return this.env.HOTEL_LIVE_QUOTE_MAX_RETRIES ?? 1;
  }

  get dateSampleLimit(): number {
    return this.env.HOTEL_LIVE_QUOTE_DATE_SAMPLE_LIMIT ?? 6;
  }

  get maxHotels(): number {
    return this.env.HOTEL_LIVE_QUOTE_MAX_HOTELS ?? 8;
  }

  /** Test/reset seam for monthly quota accounting. */
  resetQuotaForTests(): void {
    this.currentMonth = '';
    this.used = 0;
    this.inFlight.clear();
  }

  getUsedCallsForTests(): number {
    return this.used;
  }

  isSupportedParty(party: HotelQuoteParty): boolean {
    return (
      party.adults === HOTEL_QUOTE_SUPPORTED_PARTY.adults &&
      party.children === HOTEL_QUOTE_SUPPORTED_PARTY.children
    );
  }

  async search(
    input: HotelQuoteDates,
    selectedPlaceId?: string,
    party: HotelQuoteParty = HOTEL_QUOTE_SUPPORTED_PARTY,
  ): Promise<HotelLiveSearchResult> {
    if (!this.isSupportedParty(party)) {
      return emptyResult(party, 'unsupported_party');
    }

    const key = this.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;
    const configured = this.env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON;
    if (!key || !configured) {
      return emptyResult(party, 'not_configured');
    }
    let raw: unknown;
    try {
      raw = JSON.parse(configured);
    } catch {
      throw AppException.conflict('Hotel quote mapping is invalid');
    }
    const mapping = mappingSchema.safeParse(raw);
    if (!mapping.success) throw AppException.conflict('Hotel quote mapping is invalid');

    const destination = await this.planner.resolvePhuketDestinationId();
    const candidates = destination ? await this.planner.listEligibleStayCandidates(destination) : [];
    const eligibleMapped = [...new Set(candidates
      .filter((stay) =>
        stay.maxOccupancy >= party.adults + party.children &&
        stay.maxAdults >= party.adults &&
        stay.offerAvailability !== 'unavailable',
      )
      .map((stay) => stay.placeId))]
      .filter((id) =>
        (selectedPlaceId == null || id === selectedPlaceId) &&
        Object.hasOwn(mapping.data, id),
      )
      .sort()
      .slice(0, this.maxHotels);

    const nameByPlace = new Map(candidates.map((stay) => [stay.placeId, stay.placeNameEn]));
    const { dates, possible, nights } = selectQuoteDates(input, this.dateSampleLimit);
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
    if (dates[0]!.checkIn < today) {
      throw AppException.validation('Check-in must be today or later in Phuket');
    }

    if (eligibleMapped.length === 0) {
      return emptyResult(party, 'no_results', {
        nights,
        possibleCheckInDates: possible,
        datesChecked: [],
        rangeCoverage: 0,
      });
    }

    const dedupeKey = JSON.stringify({
      dates,
      ids: eligibleMapped,
      party,
      selectedPlaceId: selectedPlaceId ?? null,
    });
    const existing = this.inFlight.get(dedupeKey);
    if (existing) return existing;

    const run = this.executeSearch({
      key,
      mapping: mapping.data,
      ids: eligibleMapped,
      nameByPlace,
      dates,
      possible,
      nights,
      party,
      now,
    }).finally(() => {
      this.inFlight.delete(dedupeKey);
    });
    this.inFlight.set(dedupeKey, run);
    return run;
  }

  /**
   * Automatic bounded observation for a planner request.
   * Never throws for unsupported/not-configured — returns a status result.
   */
  async observeForPlanner(args: {
    normalized: NormalizedPlannerRequest;
    selectedPlaceId?: string;
  }): Promise<HotelLiveSearchResult> {
    const party = {
      adults: args.normalized.adults,
      children: args.normalized.childrenAges.length,
    };
    if (!this.isSupportedParty(party)) {
      return emptyResult(party, 'unsupported_party');
    }
    const dates = hotelQuoteDatesFromNormalized(args.normalized);
    if (!dates) return emptyResult(party, 'no_results');
    try {
      return await this.search(dates, args.selectedPlaceId, party);
    } catch (error) {
      if (error instanceof AppException && error.code === 'CONFLICT') {
        // Quota or mapping conflict — surface as no priced observation.
        return emptyResult(party, 'no_results', {
          nights: args.normalized.nights,
        });
      }
      throw error;
    }
  }

  private async executeSearch(args: {
    key: string;
    mapping: Record<string, { name: string; token: string }>;
    ids: string[];
    nameByPlace: Map<string, string>;
    dates: Array<{ checkIn: string; checkOut: string }>;
    possible: number;
    nights: number;
    party: HotelQuoteParty;
    now: Date;
  }): Promise<HotelLiveSearchResult> {
    const attemptsPerSlot = 1 + this.maxRetries;
    const plannedAttempts = args.ids.length * args.dates.length * attemptsPerSlot;
    // Reserve worst-case attempts up front; unused retries are refunded per slot.
    this.reserve(plannedAttempts, args.now);

    const quotes = await Promise.all(args.dates.flatMap((date) => args.ids.map(async (placeId) => {
      const hotel = args.mapping[placeId]!;
      const hotelName = args.nameByPlace.get(placeId) ?? hotel.name;
      const quote = await this.quoteWithRetries(placeId, hotel, date, args.key, args.party);
      return { ...quote, hotelName, currency: 'USD' as const, supplierConfirmationRequired: true as const };
    })));

    const priced = quotes
      .filter((quote) => quote.totalMinor != null)
      .sort((a, b) =>
        a.totalMinor! - b.totalMinor! ||
        a.checkIn.localeCompare(b.checkIn) ||
        a.placeId.localeCompare(b.placeId),
      );
    const cheapestChecked = priced[0] ?? null;
    const status: HotelLiveSearchResult['status'] =
      quotes.length === 0 || priced.length === 0 ? 'no_results' : 'ok';

    return {
      currency: 'USD',
      adults: args.party.adults,
      children: args.party.children,
      nights: args.nights,
      possibleCheckInDates: args.possible,
      datesChecked: args.dates,
      rangeCoverage: args.possible <= 0 ? 0 : args.dates.length / args.possible,
      requests: args.ids.length * args.dates.length,
      cheapestChecked,
      selectionReason: cheapestChecked ? 'Cheapest stay checked.' : null,
      quotes,
      supplierConfirmationRequired: true,
      status,
    };
  }

  private reserve(count: number, now: Date) {
    const month = now.toISOString().slice(0, 7);
    if (month !== this.currentMonth) {
      this.currentMonth = month;
      this.used = 0;
    }
    if (this.used + count > this.maxCallsPerMonth) {
      throw AppException.conflict('Hotel quote pilot quota reached');
    }
    // Capacity gate only — actual usage is recorded per provider attempt.
    this.used += count;
  }

  private refund(count: number) {
    this.used = Math.max(0, this.used - count);
  }

  private async quoteWithRetries(
    placeId: string,
    hotel: { name: string; token: string },
    dates: { checkIn: string; checkOut: string },
    key: string,
    party: HotelQuoteParty,
  ): Promise<Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'>> {
    const maxAttempts = 1 + this.maxRetries;
    let last: Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'> | null = null;
    let attempts = 0;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      attempts += 1;
      last = await this.quoteOnce(placeId, hotel, dates, key, party);
      if (last.status === 'priced' || last.status === 'missing_total' || last.status === 'unverified_quote') {
        break;
      }
      // Retry only transient provider failures / timeouts.
      if (last.status !== 'provider_error' && last.status !== 'timeout') break;
    }
    // We reserved worst-case attemptsPerSlot; refund unused attempts for this slot.
    this.refund(maxAttempts - attempts);
    return last!;
  }

  private async quoteOnce(
    placeId: string,
    hotel: { name: string; token: string },
    dates: { checkIn: string; checkOut: string },
    key: string,
    party: HotelQuoteParty,
  ): Promise<Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'>> {
    const unavailable = (
      status: HotelQuoteStatus,
    ): Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'> => ({
      placeId, ...dates, status, totalMinor: null,
    });
    const url = new URL('https://serpapi.com/search.json');
    url.search = new URLSearchParams({
      engine: 'google_hotels',
      q: hotel.name,
      property_token: hotel.token,
      check_in_date: dates.checkIn,
      check_out_date: dates.checkOut,
      adults: String(party.adults),
      children: String(party.children),
      currency: 'USD',
      gl: 'us',
      hl: 'en',
      api_key: key,
    }).toString();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000), redirect: 'error' });
      if (!response.ok) return unavailable('provider_error');
      const json = await response.json();
      if (json && typeof json === 'object' && 'error' in json) return unavailable('provider_error');
      const received = responseSchema.safeParse(json);
      if (!received.success) return unavailable('unverified_quote');
      const actual = received.data;
      const params = actual.search_parameters;
      if (
        actual.name !== hotel.name ||
        actual.property_token !== hotel.token ||
        params.check_in_date !== dates.checkIn ||
        params.check_out_date !== dates.checkOut ||
        params.adults !== party.adults ||
        params.children !== party.children ||
        params.currency !== 'USD'
      ) {
        return unavailable('unverified_quote');
      }
      const total = actual.total_rate?.extracted_after_taxes_fees;
      if (total == null) return unavailable('missing_total');
      return { placeId, ...dates, status: 'priced', totalMinor: Math.round(total * 100) };
    } catch (error) {
      const timedOut =
        error instanceof Error &&
        (error.name === 'TimeoutError' || /aborted|timeout/i.test(error.message));
      return unavailable(timedOut ? 'timeout' : 'provider_error');
    }
  }
}
