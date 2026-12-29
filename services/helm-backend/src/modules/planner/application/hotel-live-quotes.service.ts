import { Inject, Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { assertCalendarDate, checkOutFrom } from '../domain/normalize';
import { hotelQuoteEvidenceKey } from '../domain/quotes/live-quote-keys';
import type { ProviderSearchOptions } from '../domain/quotes/live-search-metrics';
import { LIVE_PILOT_EVIDENCE_TTL_MINUTES } from '../domain/quotes/compose-live-pilot-estimate';
import type { NormalizedPlannerRequest } from '../domain/types';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { providerToken } from '../../catalog/domain/accommodation-enrichment';

const mappingSchema = z.record(z.string().uuid(), z.object({
  name: z.string().min(1).max(200),
  token: z.string().regex(/^[A-Za-z0-9_-]{1,512}$/),
}).strict());
const providerMapping = z.object({
  name: z.string().min(1).max(200), token: providerToken,
  market: z.string().regex(/^[a-z]{2}$/), mode: z.enum(['hotel', 'vacation_rental']),
});
export type LiveHotelMapping = z.infer<typeof providerMapping>;
export function hotelProviderContext(mapping: LiveHotelMapping): string | undefined {
  return mapping.market === 'us' && mapping.mode === 'hotel' ? undefined : mapping.market + ':' + mapping.mode;
}

/** Evidence keys a priced stay is read from, in lookup order; the first is the one written. */
export function hotelEvidenceKeys(
  placeId: string,
  mapping: LiveHotelMapping,
  dates: { checkIn: string; checkOut: string },
  party: { adults: number; children: number },
): string[] {
  const parts = { placeId, ...dates, ...party, currency: 'USD' };
  const providerContext = hotelProviderContext(mapping);
  return [
    hotelQuoteEvidenceKey({ ...parts, propertyToken: mapping.token, providerContext }),
    ...(providerContext == null ? [hotelQuoteEvidenceKey(parts)] : []),
  ];
}

const responseSchema = z.object({
  name: z.string(),
  property_token: z.string(),
  search_parameters: z.object({
    check_in_date: z.string(),
    check_out_date: z.string(),
    adults: z.coerce.number(),
    children: z.coerce.number(),
    currency: z.string(),
    gl: z.string().optional(),
    vacation_rentals: z.coerce.string().optional(),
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
  observedAt?: string;
  /** Google Hotels quotes are USD; an exact-unit supplier quote keeps its original currency. */
  currency: string;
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
    @Optional()
    @Inject(PlannerLiveQuoteEvidenceRepository)
    private readonly evidence?: PlannerLiveQuoteEvidenceRepository,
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

  async loadMappings(destinationId: string): Promise<Record<string, LiveHotelMapping>> {
    const mappings: Record<string, LiveHotelMapping> = {};
    if (!this.env.SERPAPI_KEY && !this.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY) return mappings;
    for (const [id, entry] of Object.entries(this.readMapping() ?? {})) {
      mappings[id] = { ...entry, market: 'us', mode: 'hotel' };
    }
    const prefix = 'serpapi:google_hotels:';
    const linked = new Set<string>();
    for (const row of await this.planner.listApprovedAccommodationMappings(destinationId)) {
      if (linked.has(row.placeId) || !row.mappingKey.startsWith(prefix)) continue;
      const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      const parsed = providerMapping.safeParse({ ...metadata, token: row.mappingKey.slice(prefix.length) });
      if (!parsed.success) continue;
      mappings[row.placeId] = parsed.data;
      linked.add(row.placeId);
    }
    return mappings;
  }

  private readMapping() {
    const configured = this.env.HOTEL_LIVE_QUOTE_MAPPINGS_JSON;
    if (!configured) return null;
    let raw: unknown;
    try {
      raw = JSON.parse(configured);
    } catch {
      throw AppException.conflict('Hotel quote mapping is invalid');
    }
    const mapping = mappingSchema.safeParse(raw);
    if (!mapping.success) throw AppException.conflict('Hotel quote mapping is invalid');
    return mapping.data;
  }

  async search(
    input: HotelQuoteDates,
    selectedPlaceId?: string,
    party: HotelQuoteParty = HOTEL_QUOTE_SUPPORTED_PARTY,
    opts?: ProviderSearchOptions & {
      /** Planner destination scope/slug. Defaults to phuket for legacy pilot callers. */
      destinationSlug?: string;
      maxEvidenceAgeMinutes?: number;
    },
  ): Promise<HotelLiveSearchResult> {
    if (opts?.signal?.aborted || (opts?.deadlineAt != null && Date.now() >= opts.deadlineAt)) {
      return emptyResult(party, 'no_results');
    }
    if (!this.isSupportedParty(party)) {
      return emptyResult(party, 'unsupported_party');
    }

    const key = this.env.SERPAPI_KEY ?? this.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;
    if (!key) {
      return emptyResult(party, 'not_configured');
    }

    const destinationSlug = (opts?.destinationSlug ?? 'phuket').trim().toLowerCase() || 'phuket';
    const destination =
      destinationSlug === 'phuket'
        ? await this.planner.resolvePhuketDestinationId()
        : await this.planner.resolveDestinationIdBySlug(destinationSlug);
    if (!destination) return emptyResult(party, 'no_results');
    const mapping = await this.loadMappings(destination);
    if (!Object.keys(mapping).length) return emptyResult(party, 'not_configured');
    const candidates = await this.planner.listEligibleStayCandidates(destination);
    const eligibleMapped = [...new Set(candidates
      .filter((stay) =>
        stay.maxOccupancy >= party.adults + party.children &&
        stay.maxAdults >= party.adults &&
        stay.offerAvailability !== 'unavailable',
      )
      .map((stay) => stay.placeId))]
      .filter((id) =>
        (selectedPlaceId == null || id === selectedPlaceId) &&
        Object.hasOwn(mapping, id),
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
      throw AppException.validation('Check-in must be today or later in Thailand');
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
      ids: eligibleMapped.map((id) => [id, mapping[id]]),
      party,
      selectedPlaceId: selectedPlaceId ?? null,
      maxEvidenceAgeMinutes: opts?.maxEvidenceAgeMinutes ?? null,
    });
    const existing = this.inFlight.get(dedupeKey);
    if (existing) return existing.then((result) => ({ ...result, requests: 0 }));

    const run = this.executeSearch({
      key,
      mapping,
      ids: eligibleMapped,
      nameByPlace,
      dates,
      possible,
      nights,
      party,
      now,
      signal: opts?.signal,
      deadlineAt: opts?.deadlineAt,
      onProviderCall: opts?.onProviderCall,
      maxEvidenceAgeMinutes: opts?.maxEvidenceAgeMinutes,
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
      return await this.search(dates, args.selectedPlaceId, party, {
        destinationSlug: args.normalized.destinationScope,
      });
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
    mapping: Record<string, LiveHotelMapping>;
    ids: string[];
    nameByPlace: Map<string, string>;
    dates: Array<{ checkIn: string; checkOut: string }>;
    possible: number;
    nights: number;
    party: HotelQuoteParty;
    now: Date;
    signal?: AbortSignal;
    deadlineAt?: number;
    onProviderCall?: () => void;
    maxEvidenceAgeMinutes?: number;
  }): Promise<HotelLiveSearchResult> {
    const attemptsPerSlot = 1 + this.maxRetries;
    const plannedAttempts = args.ids.length * args.dates.length * attemptsPerSlot;
    // Reserve worst-case attempts up front; unused retries are refunded per slot.
    this.reserve(plannedAttempts, args.now);

    let requests = 0;
    const onProviderCall = () => {
      requests++;
      args.onProviderCall?.();
    };
    const quotes = await Promise.all(args.dates.flatMap((date) => args.ids.map(async (placeId) => {
      if (args.signal?.aborted || (args.deadlineAt != null && Date.now() >= args.deadlineAt)) {
        this.refund(attemptsPerSlot);
        return {
          placeId,
          hotelName: args.nameByPlace.get(placeId) ?? args.mapping[placeId]!.name,
          ...date,
          totalMinor: null,
          currency: 'USD' as const,
          status: 'timeout' as const,
          supplierConfirmationRequired: true as const,
        };
      }
      const hotel = args.mapping[placeId]!;
      const hotelName = args.nameByPlace.get(placeId) ?? hotel.name;
      const quote = await this.quoteWithRetries(
        placeId,
        hotel,
        date,
        args.key,
        args.party,
        { ...args, onProviderCall },
      );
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
      requests,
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
    hotel: LiveHotelMapping,
    dates: { checkIn: string; checkOut: string },
    key: string,
    party: HotelQuoteParty,
    opts: ProviderSearchOptions & { maxEvidenceAgeMinutes?: number },
  ): Promise<Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'>> {
    const maxAttempts = 1 + this.maxRetries;
    let last: Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'> | null = null;
    let calls = 0;
    const onProviderCall = () => {
      calls++;
      opts.onProviderCall?.();
    };
    try {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const { doNotRetry, ...quote } = await this.quoteOnce(placeId, hotel, dates, key, party, { ...opts, onProviderCall });
        last = quote;
        // Only retry a transient failure while time and allowance remain.
        if (doNotRetry || opts.signal?.aborted || (opts.deadlineAt != null && Date.now() >= opts.deadlineAt) ||
            (last.status !== 'provider_error' && last.status !== 'timeout')) {
          break;
        }
      }
      return last!;
    } finally {
      this.refund(maxAttempts - calls);
    }
  }

  private async quoteOnce(
    placeId: string,
    hotel: LiveHotelMapping,
    dates: { checkIn: string; checkOut: string },
    key: string,
    party: HotelQuoteParty,
    { signal, deadlineAt, onProviderCall, maxEvidenceAgeMinutes }:
      ProviderSearchOptions & { maxEvidenceAgeMinutes?: number },
  ): Promise<Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'> & { doNotRetry?: true }> {
    const unavailable = (
      status: HotelQuoteStatus,
    ): Omit<HotelLiveQuote, 'hotelName' | 'currency' | 'supplierConfirmationRequired'> => ({
      placeId, ...dates, status, totalMinor: null,
    });
    const [quoteKey, legacyKey] = hotelEvidenceKeys(placeId, hotel, dates, party);
    if (this.evidence) {
      const cached =
        (await this.evidence.getFreshEvidence(quoteKey!)) ??
        (legacyKey != null ? await this.evidence.getFreshEvidence(legacyKey) : null);
      const sameRoom =
        cached?.propertyToken == null || cached.propertyToken === hotel.token;
      const sameStay =
        (cached?.placeId == null || cached.placeId === placeId) &&
        (cached?.checkIn == null || cached.checkIn === dates.checkIn) &&
        (cached?.checkOut == null || cached.checkOut === dates.checkOut);
      const observedAt = typeof cached?.observedAt === 'string' ? cached.observedAt : undefined;
      const fresh = maxEvidenceAgeMinutes == null || Boolean(observedAt &&
        Date.parse(observedAt) <= Date.now() && Date.parse(observedAt) + maxEvidenceAgeMinutes * 60_000 > Date.now());
      if (
        cached && fresh &&
        sameRoom &&
        sameStay &&
        typeof cached.totalMinor === 'number' &&
        cached.status === 'priced'
      ) {
        return {
          placeId,
          ...dates,
          status: 'priced',
          totalMinor: cached.totalMinor as number,
          ...(observedAt ? { observedAt } : {}),
        };
      }
    }
    if (signal?.aborted || (deadlineAt != null && Date.now() >= deadlineAt)) {
      return unavailable('timeout');
    }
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
      gl: hotel.market,
      hl: 'en',
      ...(hotel.mode === 'vacation_rental' ? { vacation_rentals: 'true' } : {}),
      ...(maxEvidenceAgeMinutes == null ? {} : { no_cache: 'true' }),
      api_key: key,
    }).toString();
    try {
      const timeout = AbortSignal.timeout(
        deadlineAt != null ? Math.max(1, Math.min(8_000, deadlineAt - Date.now())) : 8_000,
      );
      const fetchSignal =
        signal && typeof AbortSignal.any === 'function'
          ? AbortSignal.any([timeout, signal])
          : timeout;
      onProviderCall?.();
      const response = await fetch(url, { signal: fetchSignal, redirect: 'error' });
      if ([400, 401, 403, 429].includes(response.status)) {
        return { ...unavailable('provider_error'), doNotRetry: true };
      }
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
        params.currency !== 'USD' ||
        (params.gl != null && params.gl !== hotel.market) ||
        (hotel.mode === 'vacation_rental' && params.vacation_rentals !== 'true')
      ) {
        return unavailable('unverified_quote');
      }
      const total = actual.total_rate?.extracted_after_taxes_fees;
      if (total == null) return unavailable('missing_total');
      const priced = {
        placeId,
        ...dates,
        status: 'priced' as const,
        totalMinor: Math.round(total * 100),
        observedAt: new Date().toISOString(),
      };
      if (this.evidence) {
        const ttlMinutes = Math.max(
          1,
          Math.floor((this.env.PLANNER_PREVIEW_TTL_SECONDS ?? LIVE_PILOT_EVIDENCE_TTL_MINUTES * 60) / 60),
        );
        await this.evidence.putEvidence({
          quoteKey: quoteKey!,
          provider: 'google_hotels',
          payload: { ...priced, hotelName: hotel.name, propertyToken: hotel.token },
          ttlMinutes,
        });
      }
      return priced;
    } catch (error) {
      const timedOut =
        error instanceof Error &&
        (error.name === 'TimeoutError' || /aborted|timeout/i.test(error.message));
      return unavailable(timedOut ? 'timeout' : 'provider_error');
    }
  }
}
