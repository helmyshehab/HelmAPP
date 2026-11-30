import { z } from 'zod';
import { AppException } from '../../../common/errors/app.exception';

export const ubudQuoteRateVersion = 'ubud-demo-v3';
export const thailandQuoteRateVersion = 'thailand-demo-v1';

export type CatalogQuoteRates = {
  flights: ReadonlyMap<string, number>;
  stays: ReadonlyMap<string, { amountEgp: number; name: string; area: string; areaName: string }>;
  activities: ReadonlyMap<string, number>;
};

/**
 * Demo-only airport transfer group total (EGP). Test fixture for simulated
 * checkout — not production pricing inventory.
 */
export const UBUD_DEMO_AIRPORT_TRANSFER_TOTAL_EGP = 1500;

const flightRates = {
  'economy-example': 18500,
  'flexible-example': 26500,
};

/** Flights that also include a domestic-flight checklist line in paid bookings. */
const flightsWithDomestic = new Set<keyof typeof flightRates>(['flexible-example']);

export function ubudFlightIncludesDomestic(flightId: string): boolean {
  return flightsWithDomestic.has(flightId as keyof typeof flightRates);
}

/** Demo per-night lodging rates (EGP). Includes Uluwatu for split-stay fixtures. */
const stayRates: Record<string, number> = {
  'ubud-swasti-eco-cottages': 4500,
  'ubud-village-hotel': 4500,
  'ubud-adiwana-jembawan': 4500,
  'ubud-komaneka-bisma': 9800,
  'ubud-alila-ubud': 9800,
  'ubud-capella-ubud': 9800,
  // Demo fixture rate for Bali split-stay acceptance — not a market/catalog rate.
  'uluwatu-alila-villas': 12000,
};

const stayPropertyNames: Record<string, string> = {
  'ubud-swasti-eco-cottages': 'Swasti Eco Cottages',
  'ubud-village-hotel': 'Ubud Village Hotel',
  'ubud-adiwana-jembawan': 'Adiwana Jembawan',
  'ubud-komaneka-bisma': 'Komaneka at Bisma',
  'ubud-alila-ubud': 'Alila Ubud',
  'ubud-capella-ubud': 'Capella Ubud',
  'uluwatu-alila-villas': 'Alila Villas Uluwatu',
};

const activityRates = {
  'ubud-mount-batur-sunrise-trek': 2200,
  'ubud-atv-quad-bike-adventure': 1800,
  'ubud-ayung-river-rafting': 1500,
  'ubud-balinese-cooking-class': 1200,
  'ubud-sacred-monkey-forest': 350,
  'ubud-campuhan-ridge-walk': 0,
  'ubud-tirta-empul': 400,
};

export function legacyBaliDemoPlaceRate(slug: string, category: string): number | null {
  const rates: Record<string, number> = category === 'accommodation' ? stayRates : activityRates;
  return Object.hasOwn(rates, slug) ? rates[slug]! : null;
}

const overnightStopSchema = z.object({
  id: z.string().min(1).max(64),
  lodgingSlug: z.string().min(1).max(128),
  fromNight: z.number().int().min(1).max(14),
  toNight: z.number().int().min(1).max(14),
  areaLabel: z.string().min(1).max(64).optional(),
});

const draftQuoteInput = z.object({
  kind: z.enum(['ubud_trip_preview', 'trip_preview']),
  version: z.literal(1),
  answers: z.object({
    destination: z.enum(['ubud', 'surprise', 'thailand']),
    travelerCount: z.number().int().min(1).max(20),
    nights: z.number().int().min(1).max(14),
  }),
  selections: z.object({
    flightId: z.string().min(1).max(128),
    hotelSlug: z.string().min(1).max(128),
    includedActivitySlugs: z.array(z.string().min(1).max(128)).max(30),
    overnightStops: z.array(overnightStopSchema).max(2).optional(),
  }),
  itinerary: z.object({
    days: z.array(z.object({
      dayNumber: z.number().int(),
      stopSlugs: z.array(z.string().min(1).max(128)).max(30),
    })).max(14),
  }),
});

export type LodgingLineItem = {
  overnightStopId: string;
  lodgingSlug: string;
  propertyName: string;
  fromNight: number;
  toNight: number;
  nights: number;
  amountEgp: number;
  areaLabel?: string;
};

function nightCount(fromNight: number, toNight: number): number {
  return toNight - fromNight + 1;
}

function validateOvernightCoverage(
  stops: z.infer<typeof overnightStopSchema>[],
  nights: number,
): void {
  if (stops.length === 0) return;
  if (stops.length > 2) {
    throw AppException.validation('Split-stay quotes support at most two overnight stays');
  }
  const sorted = [...stops].sort((a, b) => a.fromNight - b.fromNight);
  if (sorted[0]!.fromNight !== 1) {
    throw AppException.validation('Overnight stays must start on night 1');
  }
  let cursor = 1;
  for (const stop of sorted) {
    if (stop.toNight < stop.fromNight) {
      throw AppException.validation(
        `Overnight stay ${stop.id} has invalid nights ${stop.fromNight}–${stop.toNight}`,
      );
    }
    if (stop.fromNight !== cursor) {
      throw AppException.validation(
        'Overnight stays must cover every night of the trip without gaps or overlaps',
      );
    }
    cursor = stop.toNight + 1;
  }
  if (cursor - 1 !== nights) {
    throw AppException.validation(
      'Overnight stays must cover every night of the trip without gaps or overlaps',
    );
  }
}

function priceLodgingLineItems(
  stops: z.infer<typeof overnightStopSchema>[],
  fallbackHotelSlug: string,
  nights: number,
  rates?: CatalogQuoteRates,
  thailand = false,
): LodgingLineItem[] {
  const effective =
    stops.length > 0
      ? [...stops].sort((a, b) => a.fromNight - b.fromNight)
      : [
          {
            id: 'seg-primary',
            lodgingSlug: fallbackHotelSlug,
            fromNight: 1,
            toNight: nights,
          },
        ];

  return effective.map((stop) => {
    const catalogEntry = rates?.stays.get(stop.lodgingSlug);
    const rate = catalogEntry?.amountEgp ?? (thailand || !Object.hasOwn(stayRates, stop.lodgingSlug) ? undefined : stayRates[stop.lodgingSlug]);
    if (rate === undefined) {
      throw AppException.validation(
        `No demo lodging rate for ${stop.lodgingSlug}. Payment stays unavailable until this stay can be priced.`,
      );
    }
    const nightsForStop = nightCount(stop.fromNight, stop.toNight);
    return {
      overnightStopId: stop.id,
      lodgingSlug: stop.lodgingSlug,
      propertyName: catalogEntry?.name ?? stayPropertyNames[stop.lodgingSlug] ?? stop.lodgingSlug,
      fromNight: stop.fromNight,
      toNight: stop.toNight,
      nights: nightsForStop,
      amountEgp: rate * nightsForStop,
      ...(thailand && catalogEntry
        ? { areaLabel: catalogEntry.areaName }
        : stop.areaLabel ? { areaLabel: stop.areaLabel } : {}),
    };
  });
}

export function calculateUbudDraftQuote(constraints: unknown, rates?: CatalogQuoteRates) {
  const parsed = draftQuoteInput.safeParse(constraints);
  if (!parsed.success) {
    throw AppException.validation('The saved draft does not contain supported Ubud pricing selections');
  }

  const { answers, selections, itinerary } = parsed.data;
  const overnightStops = selections.overnightStops ?? [];
  validateOvernightCoverage(overnightStops, answers.nights);
  const thailand = answers.destination === 'thailand';
  if ((parsed.data.kind === 'trip_preview') !== thailand) {
    throw AppException.validation('This draft does not have supported demo pricing selections');
  }
  if (thailand && (overnightStops.length === 0 ||
      overnightStops[0]?.lodgingSlug !== selections.hotelSlug ||
      new Set(overnightStops.map((stop) => stop.id)).size !== overnightStops.length ||
      overnightStops.some((stop) => rates?.stays.get(stop.lodgingSlug)?.area !== stop.id))) {
    throw AppException.validation('Each Thailand stay must have a published property and demo rate');
  }

  if (!thailand && overnightStops.length <= 1) {
    // Single-stop path keeps hotelSlug in the priced table for older drafts.
    if (stayRates[selections.hotelSlug] === undefined) {
      throw AppException.validation(
        `No demo lodging rate for ${selections.hotelSlug}. Payment stays unavailable until this stay can be priced.`,
      );
    }
  } else if (!thailand && stayRates[selections.hotelSlug] === undefined) {
    // Multi-stop: hotelSlug is the primary/first stop for compatibility; when
    // it is not in the rate table, require overnightStops to carry priced slugs.
    const first = overnightStops[0];
    if (!first || stayRates[first.lodgingSlug] === undefined) {
      throw AppException.validation(
        `No demo lodging rate for ${selections.hotelSlug}. Payment stays unavailable until this stay can be priced.`,
      );
    }
  }

  const stops = itinerary.days.flatMap((day) => day.stopSlugs);
  const scheduledStops = new Set(stops);
  const included = selections.includedActivitySlugs;
  if (itinerary.days.length !== answers.nights ||
      itinerary.days.some((day, index) => day.dayNumber !== index + 1) ||
      (!thailand && scheduledStops.size !== stops.length) ||
      new Set(included).size !== included.length ||
      included.some((slug) => !scheduledStops.has(slug))) {
    throw AppException.validation('The saved itinerary does not match the selected activities or number of nights');
  }

  const lodgingLineItems = priceLodgingLineItems(
    overnightStops,
    selections.hotelSlug,
    answers.nights,
    rates,
    thailand,
  );
  const lodgingTotalEgp = lodgingLineItems.reduce((sum, line) => sum + line.amountEgp, 0);
  const unitFlight = rates?.flights.get(selections.flightId) ??
    (thailand ? undefined : Object.hasOwn(flightRates, selections.flightId)
      ? (flightRates as Record<string, number>)[selections.flightId] : undefined);
  if (unitFlight === undefined) throw AppException.validation('No demo rate for the selected flight');
  const flightTotalEgp = unitFlight * answers.travelerCount;
  const activitiesTotalEgp = included.reduce((sum, slug) => {
    const rate = rates?.activities.get(slug) ??
      (thailand ? undefined : Object.hasOwn(activityRates, slug) ? (activityRates as Record<string, number>)[slug] : undefined);
    if (rate === undefined) throw AppException.validation('No demo rate for the selected activity');
    return sum + rate;
  }, 0) * answers.travelerCount;
  const transferTotalEgp = thailand ? 0 : UBUD_DEMO_AIRPORT_TRANSFER_TOTAL_EGP;
  return {
    currency: 'EGP' as const,
    source: 'demo' as const,
    rateVersion: thailand ? thailandQuoteRateVersion : ubudQuoteRateVersion,
    travelerCount: answers.travelerCount,
    nights: answers.nights,
    flightTotalEgp,
    lodgingTotalEgp,
    activitiesTotalEgp,
    transferTotalEgp,
    totalEgp: flightTotalEgp + lodgingTotalEgp + activitiesTotalEgp + transferTotalEgp,
    lodgingLineItems,
  };
}

export type UbudDraftQuotePrice = ReturnType<typeof calculateUbudDraftQuote>;
