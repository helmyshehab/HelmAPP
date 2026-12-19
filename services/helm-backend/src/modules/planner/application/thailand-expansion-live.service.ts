import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { convertCurrency } from '../../pricing/domain/estimate-money';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import { addDays } from '../domain/thailand-combo';
import { previewThailandExpansion, thailandCities, type ThailandExpansionRequest } from '../domain/thailand-expansion-preview';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { HotelLiveQuotesService } from './hotel-live-quotes.service';
import { SerpApiThailandFlightsService, THAILAND_LIVE_QUOTE_TTL_MINUTES,
  type ThailandFlightLeg } from './serpapi-thailand-flights.service';
import { buildThailandExpansionItinerary } from './thailand-expansion-itinerary';

const routeKey = 'bkk-kbv-hkt';
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const city = z.enum(thailandCities);
const airport = z.string().regex(/^[A-Z]{3}$/);
const routeSchema = z.object({
  origin: airport, minBangkokArrival: clock, maxThailandArrival: clock,
  maxMinutes: z.number().int().positive().max(1320), fastMinutes: z.number().int().positive().max(1080),
  hotelUpgradePercent: z.number().int().min(0).max(15), fxMaxAgeDays: z.number().int().positive().max(30),
  segments: z.array(z.object({
    city, arrivalAirport: airport, departureAirport: airport,
    hotels: z.array(z.object({ id: z.string(), slug: z.string(), zone: z.string() })).min(1).max(4),
  })).length(3).refine((rows) => new Set(rows.map((row) => row.city)).size === 3),
  intercity: z.object({ from: city, to: city, mode: z.literal('ferry') }),
  activities: z.array(z.object({
    id: z.string(), city, name: z.string(), start: clock, end: clock, rank: z.number().int().positive(),
  }).refine((row) => row.end > row.start)),
});
type Currency = 'EGP' | 'USD' | 'THB';
type Supply = { id: string; serviceKey: string; serviceDate: string; totalMinor: number;
  currency: Currency; expiresAt: string; sourceRef: string };
type Line = { key: string; label: string; kind: 'transport' | 'accommodation_night' | 'experience';
  totalMinor: number; currency: 'EGP'; expiresAt: string; reference: string; supplierQuoteId?: string };
type Storage = Awaited<ReturnType<ThailandExpansionLiveService['assemble']>>['snapshot'];

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  }
  return value;
}

function selectionHash(request: ThailandExpansionRequest) {
  const { liveQuoteId: _id, reviewedTotalMinor: _amount, itinerary, ...trip } = request;
  const { selection: _schedule, ...preferences } = itinerary ?? {};
  return createHash('sha256').update(JSON.stringify(canonical({ ...trip, preferences }))).digest('hex');
}

@Injectable()
export class ThailandExpansionLiveService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(PricingRepository) private readonly pricing: PricingRepository,
    @Inject(SerpApiThailandFlightsService) private readonly flights: SerpApiThailandFlightsService,
    @Inject(HotelLiveQuotesService) private readonly hotels: HotelLiveQuotesService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async preview(userId: string, request: ThailandExpansionRequest) {
    const { snapshot, response } = await this.assemble(request);
    if (!snapshot || !snapshot.expiresAt) return response;
    const [stored] = await this.db.execute<{ id: string }>(sql`
      insert into planner.thailand_live_package_quotes (user_id, selection_hash, payload, expires_at)
      values (${userId}::uuid, ${selectionHash(request)}, ${JSON.stringify(snapshot)}::jsonb, ${snapshot.expiresAt}::timestamptz)
      returning id::text
    `);
    return { ...response, liveQuoteId: stored!.id };
  }

  async checkoutSnapshot(userId: string, request: ThailandExpansionRequest) {
    if (!request.liveQuoteId) throw AppException.conflict('Refresh the live trip and review the quote before checkout');
    const [stored] = await this.db.execute<{ payload: NonNullable<Storage> }>(sql`
      select payload from planner.thailand_live_package_quotes
      where id = ${request.liveQuoteId}::uuid and user_id = ${userId}::uuid
        and selection_hash = ${selectionHash(request)} and expires_at > now()
    `);
    if (!stored) throw AppException.conflict('The live trip quote expired or the itinerary changed. Refresh and review it');
    const quoteIds = [...new Set(stored.payload.supplierQuoteIds ?? [])];
    if (!quoteIds.length) {
      throw AppException.conflict('This live trip quote cannot be checked against current supplier prices. Refresh and review it');
    }
    const [current] = await this.db.execute<{ n: number }>(sql`
      select count(*)::int as n
      from planner.thailand_live_supplier_quotes q
      where q.id in (${sql.join(quoteIds.map((id) => sql`${id}::uuid`), sql`, `)}) and q.expires_at > now()
        and not exists (
          select 1 from planner.thailand_live_supplier_quotes newer
          where newer.route_key = q.route_key and newer.adults = q.adults
            and newer.service_key = q.service_key and newer.service_date = q.service_date
            and newer.confirmed_at <= now()
            and (newer.confirmed_at > q.confirmed_at or (newer.confirmed_at = q.confirmed_at and newer.id < q.id))
        )
    `);
    if (Number(current?.n) !== quoteIds.length) {
      throw AppException.conflict('A supplier revised a price in this trip. Refresh and review the updated total');
    }
    return stored.payload;
  }

  private async readRules() {
    const [row] = await this.db.execute<{ rules: unknown }>(sql`
      select rules from planner.thailand_live_route_rules where route_key = ${routeKey}
    `);
    const parsed = routeSchema.safeParse(row?.rules);
    if (!parsed.success) throw AppException.conflict('The live Thailand route needs approved booking rules');
    return parsed.data;
  }

  async recordSupplierQuote(staffId: string, input: {
    serviceKey: string; serviceDate: string; totalMinor: number; currency: Currency; sourceRef: string; expiresAt: string;
  }) {
    const rules = await this.readRules();
    const airportKeys = rules.segments.flatMap((segment) => segment.hotels.flatMap(({ zone }) => [
      ...(segment.city !== rules.intercity.to ? ['airport:' + segment.arrivalAirport + ':' + zone + ':arrival'] : []),
      ...(segment.city !== rules.intercity.from ? ['airport:' + segment.departureAirport + ':' + zone + ':departure'] : []),
    ]));
    const krabi = rules.segments.find((segment) => segment.city === rules.intercity.from)!;
    const phuket = rules.segments.find((segment) => segment.city === rules.intercity.to)!;
    const ferryKeys = krabi.hotels.flatMap(({ zone }) => phuket.hotels.map((hotel) => 'ferry:' + zone + ':' + hotel.zone));
    const activityKeys = rules.activities.flatMap((activity) => rules.segments
      .find((segment) => segment.city === activity.city)!.hotels.map(({ zone }) => 'activity:' + activity.id + ':' + zone));
    const room = /^room:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(input.serviceKey);
    const validRoom = room && rules.segments.some(({ hotels }) => hotels.some(({ id }) => id === room[1]))
      && z.string().date().safeParse(room[2]).success && room[2]! > input.serviceDate;
    if (!validRoom && ![...airportKeys, ...ferryKeys, ...activityKeys].includes(input.serviceKey)) {
      throw AppException.validation('Enter a service configured for Bangkok–Krabi–Phuket');
    }
    const [recorded] = await this.db.execute<{ id: string; expiresAt: string }>(sql`
      with confirmed as (
        insert into planner.thailand_live_supplier_quotes
          (route_key, service_key, service_date, adults, total_minor, currency, source_ref, confirmed_at, expires_at)
        select ${routeKey}, ${input.serviceKey}, ${input.serviceDate}::date, 2, ${input.totalMinor}, ${input.currency},
          ${input.sourceRef}, statement_timestamp(), ${input.expiresAt}::timestamptz
        where ${input.expiresAt}::timestamptz > statement_timestamp()
        returning *
      ), audited as (
        insert into ops.audit_events (actor_user_id, action, entity_type, entity_id, after_json)
        select ${staffId}::uuid, 'confirm_supplier_quote', 'thailand_live_supplier_quote', id, to_jsonb(confirmed)
        from confirmed
      )
      select id::text, expires_at::text as "expiresAt" from confirmed
    `);
    if (!recorded) throw AppException.validation('The supplier quote must still be valid');
    return recorded;
  }

  private async assemble(request: ThailandExpansionRequest) {
    const rules = await this.readRules();
    if (request.adults !== 2 || !request.mockPricing ||
        request.segments.length !== rules.segments.length ||
        !rules.segments.every((segment) => request.segments.some(({ city }) => city === segment.city))) {
      throw AppException.validation('Live Thailand pilot supports Bangkok, Krabi and Phuket for two adults');
    }
    const options = request.mockPricing;
    const phuketRule = rules.segments.find(({ city }) => city === 'phuket')!;
    const recommendedHotel = phuketRule.hotels[0]!;
    const currentHotel = options.phuketHotel
      ? phuketRule.hotels.find(({ id }) => id === options.phuketHotel)
      : recommendedHotel;
    if (!currentHotel) throw AppException.validation('This Phuket hotel is no longer offered on the route');
    const routeSegments = rules.segments.map((definition) => ({
      ...definition, nights: request.segments.find(({ city }) => city === definition.city)!.nights,
      zone: (definition.city === 'phuket' ? currentHotel : definition.hotels[0]!).zone,
    }));
    const plan = previewThailandExpansion({ ...request, segments: routeSegments, mockPricing: undefined,
      boat: undefined }, []);
    const [bangkok, krabi, phuket] = rules.segments.map(({ city }) => plan.stays.find((stay) => stay.city === city)!);
    if (!bangkok || !krabi || !phuket || krabi.city !== rules.intercity.from || phuket.city !== rules.intercity.to ||
        !bangkok.arrivalAirport || !bangkok.departureAirport || !krabi.arrivalAirport || !phuket.departureAirport) {
      throw AppException.conflict('The Thailand route does not have a complete transport configuration');
    }
    const legs: ThailandFlightLeg[] = [
      { from: rules.origin, to: bangkok.arrivalAirport, departures: [addDays(bangkok.checkIn, -1), bangkok.checkIn],
        arriveOn: bangkok.checkIn, earliestArrivalLocal: rules.minBangkokArrival, latestArrivalLocal: rules.maxThailandArrival },
      { from: bangkok.departureAirport, to: krabi.arrivalAirport, departures: [krabi.checkIn], arriveOn: krabi.checkIn,
        nonstop: true, latestArrivalLocal: rules.maxThailandArrival },
      { from: phuket.departureAirport, to: rules.origin, departures: [phuket.checkOut] },
    ];
    const deadline = Date.now() + this.env.PLANNER_LIVE_SEARCH_DEADLINE_MS;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric',
      month: '2-digit', day: '2-digit' }).format(new Date());
    const [observedHotels, flightResults, fxRates, supply] = await Promise.all([
      Promise.all(rules.segments.map(async (segment) => {
        const stay = plan.stays.find((item) => item.city === segment.city)!;
        const inventory = await this.db.execute<{ id: string; slug: string; name: string }>(sql`
          select p.id::text, p.slug, p.name_en as name
          from catalog.places p join catalog.destinations d on d.id = p.destination_id
          where d.slug = ${segment.city} and d.country_code = 'TH' and p.category = 'accommodation'
            and p.lifecycle_status = 'published' and catalog.destination_ancestry_is_public(p.destination_id)
        `);
        return Promise.all(segment.hotels.map(async (hotel) => {
          const place = inventory.find(({ slug }) => slug === hotel.slug);
          const result = place ? await this.hotels.search({ mode: 'fixed', checkIn: stay.checkIn, checkOut: stay.checkOut },
            place.id, { adults: request.adults, children: 0 },
            { destinationSlug: segment.city, deadlineAt: deadline, maxEvidenceAgeMinutes: 5 }).catch(() => null) : null;
          const quote = result?.quotes.find((item) => item.placeId === place?.id && item.status === 'priced' &&
            item.checkIn === stay.checkIn && item.checkOut === stay.checkOut);
          return { ...hotel, name: place?.name ?? hotel.slug, city: segment.city, quote };
        }));
      })).then((rows) => rows.flat()),
      Promise.all(legs.map((leg) => this.flights.search(leg, deadline))),
      Promise.all((['USD', 'THB'] as const).map(async (currency) => ({
        currency, reference: await this.pricing.getFxReference({ baseCurrency: currency, quoteCurrency: 'EGP', onDate: today }),
      }))),
      this.db.execute<Supply>(sql`
        select id::text, service_key as "serviceKey", service_date::text as "serviceDate", total_minor as "totalMinor",
          currency, expires_at::text as "expiresAt", source_ref as "sourceRef"
        from (
          select distinct on (service_key, service_date) *
          from planner.thailand_live_supplier_quotes
          where route_key = ${routeKey} and adults = ${request.adults}
            and service_date between ${request.checkIn}::date and ${phuket.checkOut}::date and confirmed_at <= now()
          order by service_key, service_date, confirmed_at desc, id
        ) latest where expires_at > now()
      `),
    ]);
    const now = Date.now();
    const missing: string[] = [];
    const line = (key: string, label: string, kind: Line['kind'], value: number | undefined, currency: Currency,
      expiry: string | undefined, reference: string): Line | null => {
      if (!value || !expiry || !Number.isFinite(Date.parse(expiry)) || Date.parse(expiry) <= now) return null;
      const fx = fxRates.find((rate) => rate.currency === currency)?.reference;
      if (currency !== 'EGP' && (!fx || Date.parse(today) - Date.parse(fx.effectiveOn) > rules.fxMaxAgeDays * 86_400_000)) return null;
      const totalMinor = fx ? Number(convertCurrency(BigInt(value), 2, 2, fx.rate, 'half_up')) : value;
      return { key, label, kind, totalMinor, currency: 'EGP', expiresAt: expiry, reference };
    };
    const required: Line[] = [];
    const requireLine = (key: string, item: Line | null) => { if (item) required.push(item); else missing.push(key); };
    const expires = (at: string | undefined, minutes: number) => {
      const ms = Date.parse(at ?? '') + minutes * 60_000;
      return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
    };
    const flightCards = flightResults.map((result, index) => {
      const eligible = result.checked.filter((q) => q.baggageEvidence && q.durationMinutes <= rules.maxMinutes)
        .sort((a, b) => a.totalMinor - b.totalMinor);
      const flight = eligible[0];
      const key = 'flight:' + index;
      requireLine(key, line(key, legs[index]!.from + ' to ' + legs[index]!.to, 'transport', flight?.totalMinor, 'USD',
        expires(flight?.observedAt, THAILAND_LIVE_QUOTE_TTL_MINUTES), flight?.seller ?? ''));
      return flight ? { flights: flight.flights, durationMinutes: flight.durationMinutes,
        baggageEvidence: flight.baggageEvidence, fasterAvailable: eligible.some((q) => q.durationMinutes <= rules.fastMinutes) } : null;
    });
    const stayObservation = (id: string) => {
      const quote = observedHotels.find((item) => item.id === id)?.quote;
      const expiresAt = expires(quote?.observedAt, 5);
      return quote && expiresAt && Date.parse(expiresAt) > now
        ? { expiresAt, reference: quote.placeId } : null;
    };
    const hotelFor = (city: string) => city === 'phuket' ? currentHotel.id : rules.segments.find((s) => s.city === city)!.hotels[0]!.id;
    const supplierLine = (key: string, date: string, label: string, kind: Line['kind']) => {
      const quote = supply.find((row) => row.serviceKey === key && row.serviceDate === date);
      const priced = quote && line(key, label, kind, quote.totalMinor, quote.currency, quote.expiresAt, quote.sourceRef + '/' + quote.id);
      return priced ? { ...priced, supplierQuoteId: quote!.id } : null;
    };
    const roomLine = (id: string, checkIn: string, checkOut: string) => {
      const observation = stayObservation(id);
      const label = observedHotels.find((hotel) => hotel.id === id)?.name ?? id;
      const confirmed = supplierLine('room:' + id + ':' + checkOut, checkIn, label, 'accommodation_night');
      if (!observation || !confirmed) return null;
      return { ...confirmed, expiresAt: Date.parse(observation.expiresAt) < Date.parse(confirmed.expiresAt)
        ? observation.expiresAt : confirmed.expiresAt, reference: confirmed.reference + '/' + observation.reference };
    };
    const stays = plan.stays.map((stay) => {
      const id = hotelFor(stay.city);
      const observed = stayObservation(id);
      if (!observed) missing.push('stay:' + stay.city);
      else requireLine('room-terms:' + stay.city, roomLine(id, stay.checkIn, stay.checkOut));
      return { ...stay, hotelId: id, hotelName: observedHotels.find((hotel) => hotel.id === id)?.name,
        livePriceObserved: observed != null, rooms: 1, roomLabel: 'Double occupancy' };
    });
    const airportKey = (transfer: typeof plan.airportTransfers[number], zone = transfer.zone) =>
      ['airport', transfer.airport, zone, transfer.direction].join(':');
    for (const transfer of plan.airportTransfers) {
      const key = airportKey(transfer);
      requireLine(key, supplierLine(key, transfer.day, 'Airport transfer · ' + transfer.city, 'transport'));
    }
    const ferryKey = (zone: string) => ['ferry', krabi.zone, zone].join(':');
    requireLine('krabi-phuket-ferry', supplierLine(ferryKey(currentHotel.zone), phuket.checkIn, 'Krabi to Phuket ferry', 'transport'));
    const phuketAirport = plan.airportTransfers.find((item) => item.city === 'phuket' && item.direction === 'departure');
    const phuketCost = (hotel: typeof currentHotel) => {
      const room = roomLine(hotel.id, phuket.checkIn, phuket.checkOut);
      const airport = phuketAirport && supplierLine(airportKey(phuketAirport, hotel.zone), phuketAirport.day, '', 'transport');
      const ferry = supplierLine(ferryKey(hotel.zone), phuket.checkIn, '', 'transport');
      return room && airport && ferry ? room.totalMinor + airport.totalMinor + ferry.totalMinor : null;
    };
    const selectedCost = phuketCost(currentHotel);
    const budget = (options.budgetEgp ?? 0) * 100;
    const acceptedUpgrade = options.acceptHotelUpgrade === true && currentHotel.id !== recommendedHotel.id;
    const recommendedCost = acceptedUpgrade ? phuketCost(recommendedHotel) : null;
    const upgradeAllowance = selectedCost != null && recommendedCost != null
      ? Math.min(Math.floor(budget * rules.hotelUpgradePercent / 100), Math.max(0, selectedCost - recommendedCost)) : 0;
    const cap = budget ? budget + upgradeAllowance : Infinity;
    let running = required.reduce((sum, item) => sum + item.totalMinor, 0);
    const occupied = new Set<string>();
    const requested = options.selectedActivityIds;
    if (requested?.some((id) => !rules.activities.some((activity) => activity.id === id))) {
      throw AppException.validation('The selected activity is outside the live route catalog');
    }
    const activities: Array<{ key: string; id: string; city: typeof thailandCities[number]; name: string;
      date: string; startLocal: string; endLocal: string; priceMinor: number }> = [];
    const offerings = [...rules.activities].sort((a, b) => a.rank - b.rank).map((activity) => {
      const stay = stays.find((item) => item.city === activity.city)!;
      const dates = Array.from({ length: stay.nights - 1 }, (_, index) => addDays(stay.checkIn, index + 1));
      return { activity, candidates: dates.flatMap((date) => {
        const price = supplierLine('activity:' + activity.id + ':' + stay.zone, date, activity.name, 'experience');
        return price ? [{ date, price }] : [];
      }) };
    });
    const selectActivity = (activity: typeof rules.activities[number], candidate: { date: string; price: Line }) => {
      running += candidate.price.totalMinor;
      occupied.add(candidate.date);
      required.push(candidate.price);
      activities.push({ key: activity.id, id: activity.id, city: activity.city, name: activity.name, date: candidate.date,
        startLocal: activity.start, endLocal: activity.end, priceMinor: candidate.price.totalMinor });
    };
    for (const { activity, candidates } of offerings) {
      if (requested && !requested.some((id) => id === activity.id)) continue;
      const candidate = candidates.find(({ date, price }) =>
        !occupied.has(date) && (requested !== undefined || running + price.totalMinor <= cap));
      if (candidate) selectActivity(activity, candidate);
    }
    if (!activities.length && requested === undefined && missing.length === 0) {
      const cheapest = offerings.flatMap(({ activity, candidates }) => candidates.map((candidate) => ({ activity, candidate })))
        .sort((a, b) => a.candidate.price.totalMinor - b.candidate.price.totalMinor)[0];
      if (cheapest) selectActivity(cheapest.activity, cheapest.candidate);
    }
    const activityOptions = offerings.map(({ activity, candidates }) => {
      const selected = activities.find(({ key }) => key === activity.id);
      const display = candidates.find(({ date }) => selected ? date === selected.date : !occupied.has(date));
      return { key: activity.id, city: activity.city, name: activity.name, tier: 'top_tier', selected: !!selected,
        date: display?.date ?? null, priceMinor: display?.price?.totalMinor ?? null,
        extraBudgetMinor: !selected && display?.price ? Math.max(0, running + display.price.totalMinor - cap) : 0,
        availability: display ? 'scheduled' : 'price_unavailable' };
    });
    if (!activities.length) missing.push('top-tier-activity');
    if (requested?.some((id) => !activities.some(({ key }) => key === id))) missing.push('selected-activity');
    const complete = missing.length === 0;
    const checkoutAllowed = complete && running <= cap;
    const expiresAt = checkoutAllowed ? required.map((item) => item.expiresAt)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0]! : null;
    const days = stays.flatMap((stay) => Array.from({ length: stay.nights }, (_, index) => {
      const date = addDays(stay.checkIn, index);
      return { date, city: stay.city, kind: index === 0 ? 'arrival' : 'free_time',
        activity: activities.find((activity) => activity.date === date) ?? null };
    }));
    const itinerary = await buildThailandExpansionItinerary({ stays, days, rankedActivities: true },
      request, this.planner, this.env);
    const phuketHotelOptions = phuketRule.hotels.map((hotel, index) => {
      const alternativeCost = phuketCost(hotel);
      const differenceMinor = selectedCost != null && alternativeCost != null ? alternativeCost - selectedCost : null;
      return { id: hotel.id, name: observedHotels.find((item) => item.id === hotel.id)?.name ?? hotel.slug, zone: hotel.zone,
        differenceMinor, upgrade: index > 0, selectable: alternativeCost != null,
        overBudgetMinor: complete && differenceMinor != null && budget ? Math.max(0, running + differenceMinor - budget) : 0 };
    });
    const response = { ...plan, stays, flights: flightCards, livePricing: true, syntheticPricing: false,
      status: complete ? 'live_quote' : 'live_quote_incomplete', missing, itinerary, activities,
      multiCityActivities: true, rankedActivities: true, selectionComplete: !missing.includes('selected-activity'),
      hasTopTierActivity: activities.length > 0, activityOptions, phuketHotelOptions, bookable: checkoutAllowed,
      packageTotal: complete ? { currency: 'EGP' as const, totalMinor: running, withinBudget: running <= (budget || Infinity),
        checkoutAllowed, hotelUpgradeAccepted: acceptedUpgrade, overBudgetMinor: budget ? Math.max(0, running - budget) : 0 } : null,
      quoteExpiresAt: expiresAt,
    };
    return { response, snapshot: expiresAt ? { stays, activities, days, itinerary, totalMinor: running,
      lines: required.map(({ supplierQuoteId: _id, ...item }) => item),
      supplierQuoteIds: required.flatMap(({ supplierQuoteId }) => supplierQuoteId ? [supplierQuoteId] : []),
      expiresAt, international: plan.international, legs: plan.legs, airportTransfers: plan.airportTransfers } : null };
  }
}
