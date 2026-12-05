import type {
  DemoBookingService,
  StaffDemoTripBooking,
  TripDraftQuote,
} from "@helm/api-client-ts";
import {
  resolveDemoFlightLabel,
  resolveDemoPlaceName,
  resolveDemoPropertyName,
} from "./demo-label-maps";

export type SelectionOverviewStatus =
  | DemoBookingService["status"]
  | "not_booked";

export type SelectionOverviewFlight = {
  flightId: string | null;
  label: string;
  /** Demo flight options are illustrative until staff confirms the flights service. */
  illustrative: boolean;
  confirmed: boolean;
  serviceStatus: SelectionOverviewStatus;
  route: string | null;
  schedule: string | null;
};

export type SelectionOverviewStay = {
  serviceId: string | null;
  lodgingSlug: string | null;
  propertyName: string;
  areaLabel: string | null;
  fromNight: number | null;
  toNight: number | null;
  nights: number | null;
  amountEgp: number | null;
  nightRangeLabel: string | null;
  serviceStatus: SelectionOverviewStatus;
};

export type SelectionOverviewActivity = {
  serviceId: string | null;
  slug: string;
  name: string;
  serviceStatus: SelectionOverviewStatus;
};

export type SelectionOverviewItineraryStop = {
  slug: string;
  name: string;
};

export type SelectionOverviewItineraryDay = {
  dayNumber: number;
  title: string;
  isMoveDay: boolean;
  baseAreaLabel: string | null;
  moveNote: string | null;
  stops: SelectionOverviewItineraryStop[];
};

export type SelectionOverviewTransfer = {
  booked: boolean;
  serviceId: string | null;
  serviceStatus: SelectionOverviewStatus;
  amountEgp: number | null;
};

export type BookingSelectionOverview = {
  flight: SelectionOverviewFlight | null;
  stays: SelectionOverviewStay[];
  activities: SelectionOverviewActivity[];
  itinerary: SelectionOverviewItineraryDay[];
  transfer: SelectionOverviewTransfer | null;
};

type OvernightStop = {
  id: string;
  lodgingSlug: string;
  fromNight: number;
  toNight: number;
  areaLabel: string | null;
};

type LodgingLine = {
  overnightStopId: string | null;
  lodgingSlug: string;
  propertyName: string | null;
  fromNight: number | null;
  toNight: number | null;
  nights: number | null;
  amountEgp: number | null;
  areaLabel: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function detailString(
  details: Record<string, unknown> | undefined,
  key: string,
): string | null {
  if (!details) return null;
  return asString(details[key]);
}

function detailNumber(
  details: Record<string, unknown> | undefined,
  key: string,
): number | null {
  if (!details) return null;
  return asNumber(details[key]);
}

function statusLabelFallback(
  status: DemoBookingService["status"] | undefined,
): SelectionOverviewStatus {
  return status ?? "not_booked";
}

function nightRangeLabel(
  fromNight: number | null,
  toNight: number | null,
): string | null {
  if (fromNight != null && toNight != null) {
    return fromNight === toNight
      ? `Night ${fromNight}`
      : `Nights ${fromNight}–${toNight}`;
  }
  if (fromNight != null) return `From night ${fromNight}`;
  if (toNight != null) return `Through night ${toNight}`;
  return null;
}

function parseOvernightStops(
  selections: Record<string, unknown> | undefined,
): OvernightStop[] {
  const raw = selections?.overnightStops;
  if (!Array.isArray(raw)) return [];
  const stops: OvernightStop[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = asString(item.id);
    const lodgingSlug = asString(item.lodgingSlug);
    const fromNight = asNumber(item.fromNight);
    const toNight = asNumber(item.toNight);
    if (!id || !lodgingSlug || fromNight == null || toNight == null) continue;
    stops.push({
      id,
      lodgingSlug,
      fromNight,
      toNight,
      areaLabel: asString(item.areaLabel),
    });
  }
  return stops;
}

function overnightStopForDay(
  stops: OvernightStop[],
  dayNumber: number,
): OvernightStop | null {
  for (const stop of stops) {
    if (dayNumber >= stop.fromNight && dayNumber <= stop.toNight) return stop;
  }
  return null;
}

function isMoveDay(stops: OvernightStop[], dayNumber: number): boolean {
  if (stops.length < 2) return false;
  for (let i = 1; i < stops.length; i += 1) {
    if (stops[i].fromNight === dayNumber) return true;
  }
  return false;
}

function itineraryDayTitle(
  dayNumber: number,
  stops: OvernightStop[],
): { title: string; isMove: boolean; base: string | null; moveNote: string | null } {
  const stop = overnightStopForDay(stops, dayNumber);
  const base = stop?.areaLabel ?? null;
  const move = isMoveDay(stops, dayNumber);
  if (move) {
    const label = base && base.length > 0 ? base : "next stay";
    return {
      title: `Day ${dayNumber} · Move to ${label}`,
      isMove: true,
      base,
      moveNote:
        base && base.length > 0
          ? `Change of overnight base to ${base}.`
          : "Change of overnight base.",
    };
  }
  return {
    title: base ? `Day ${dayNumber} · Base: ${base}` : `Day ${dayNumber}`,
    isMove: false,
    base,
    moveNote: null,
  };
}

function parseLodgingLines(quote: TripDraftQuote): LodgingLine[] {
  const raw = quote.lodgingLineItems;
  if (!Array.isArray(raw)) return [];
  return raw.map((line) => ({
    overnightStopId: asString(line.overnightStopId),
    lodgingSlug: asString(line.lodgingSlug) ?? "",
    propertyName: asString(line.propertyName),
    fromNight: asNumber(line.fromNight),
    toNight: asNumber(line.toNight),
    nights: asNumber(line.nights),
    amountEgp: asNumber(line.amountEgp),
    areaLabel: asString(line.areaLabel),
  }));
}

function stayServices(services: DemoBookingService[]): DemoBookingService[] {
  return services.filter((service) => service.kind === "stay");
}

function matchStayService(
  services: DemoBookingService[],
  lodgingSlug: string | null,
  overnightStopId: string | null,
): DemoBookingService | null {
  if (lodgingSlug) {
    const bySlug = services.find(
      (service) =>
        service.kind === "stay" && service.lodgingSlug === lodgingSlug,
    );
    if (bySlug) return bySlug;
  }
  if (overnightStopId) {
    const byStop = services.find(
      (service) =>
        service.kind === "stay" &&
        detailString(service.details, "overnightStopId") === overnightStopId,
    );
    if (byStop) return byStop;
  }
  return null;
}

function buildStays(
  quote: TripDraftQuote,
  constraints: Record<string, unknown>,
  services: DemoBookingService[],
): SelectionOverviewStay[] {
  const selections = isRecord(constraints.selections)
    ? constraints.selections
    : undefined;
  const overnightStops = parseOvernightStops(selections);
  const lines = parseLodgingLines(quote);
  const stays = stayServices(services);

  if (lines.length > 0) {
    return lines.map((line) => {
      const service = matchStayService(
        stays,
        line.lodgingSlug || null,
        line.overnightStopId,
      );
      const details = service?.details;
      const lodgingSlug =
        line.lodgingSlug ||
        service?.lodgingSlug ||
        detailString(details, "lodgingSlug");
      const propertyName =
        detailString(details, "property") ||
        detailString(details, "propertyName") ||
        line.propertyName ||
        resolveDemoPropertyName(lodgingSlug) ||
        lodgingSlug ||
        "Accommodation (name unavailable)";
      const areaLabel =
        detailString(details, "areaLabel") ||
        line.areaLabel ||
        overnightStops.find((stop) => stop.lodgingSlug === lodgingSlug)
          ?.areaLabel ||
        null;
      const fromNight =
        detailNumber(details, "fromNight") ?? line.fromNight;
      const toNight = detailNumber(details, "toNight") ?? line.toNight;
      const nights = detailNumber(details, "nights") ?? line.nights;
      const amountEgp =
        detailNumber(details, "amountEgp") ?? line.amountEgp;
      return {
        serviceId: service?.id ?? null,
        lodgingSlug,
        propertyName,
        areaLabel,
        fromNight,
        toNight,
        nights,
        amountEgp,
        nightRangeLabel: nightRangeLabel(fromNight, toNight),
        serviceStatus: statusLabelFallback(service?.status),
      };
    });
  }

  if (stays.length > 0) {
    return stays.map((service) => {
      const lodgingSlug =
        service.lodgingSlug || detailString(service.details, "lodgingSlug");
      const propertyName =
        detailString(service.details, "property") ||
        detailString(service.details, "propertyName") ||
        resolveDemoPropertyName(lodgingSlug) ||
        lodgingSlug ||
        "Accommodation (name unavailable)";
      const fromNight = detailNumber(service.details, "fromNight");
      const toNight = detailNumber(service.details, "toNight");
      return {
        serviceId: service.id,
        lodgingSlug,
        propertyName,
        areaLabel: detailString(service.details, "areaLabel"),
        fromNight,
        toNight,
        nights: detailNumber(service.details, "nights"),
        amountEgp: detailNumber(service.details, "amountEgp"),
        nightRangeLabel: nightRangeLabel(fromNight, toNight),
        serviceStatus: service.status,
      };
    });
  }

  const hotelSlug = asString(selections?.hotelSlug);
  if (hotelSlug) {
    return [
      {
        serviceId: null,
        lodgingSlug: hotelSlug,
        propertyName:
          resolveDemoPropertyName(hotelSlug) ||
          hotelSlug ||
          "Accommodation (name unavailable)",
        areaLabel: overnightStops[0]?.areaLabel ?? null,
        fromNight: overnightStops[0]?.fromNight ?? null,
        toNight: overnightStops[0]?.toNight ?? null,
        nights: null,
        amountEgp: null,
        nightRangeLabel: nightRangeLabel(
          overnightStops[0]?.fromNight ?? null,
          overnightStops[0]?.toNight ?? null,
        ),
        serviceStatus: "not_booked",
      },
    ];
  }

  return [];
}

function buildFlight(
  constraints: Record<string, unknown>,
  services: DemoBookingService[],
): SelectionOverviewFlight | null {
  const selections = isRecord(constraints.selections)
    ? constraints.selections
    : undefined;
  const flightId = asString(selections?.flightId);
  const flightService = services.find((service) => service.kind === "flights");
  if (!flightId && !flightService) return null;

  const resolvedLabel = resolveDemoFlightLabel(flightId);
  const label =
    resolvedLabel ||
    (flightId ? `Flight option · ${flightId}` : "Flight selection unavailable");

  return {
    flightId,
    label,
    illustrative: true,
    confirmed: flightService?.status === "confirmed",
    serviceStatus: statusLabelFallback(flightService?.status),
    // Demo checkout snapshots store flight option IDs only — no route/schedule.
    route: null,
    schedule: null,
  };
}

function buildActivities(
  constraints: Record<string, unknown>,
  services: DemoBookingService[],
): SelectionOverviewActivity[] {
  const selections = isRecord(constraints.selections)
    ? constraints.selections
    : undefined;
  const slugs = Array.isArray(selections?.includedActivitySlugs)
    ? selections.includedActivitySlugs.filter(
        (slug): slug is string => typeof slug === "string" && slug.length > 0,
      )
    : [];

  const activityServices = services.filter(
    (service) => service.kind === "activity",
  );

  if (slugs.length > 0) {
    return slugs.map((slug) => {
      const service = activityServices.find(
        (item) => item.activitySlug === slug,
      );
      const detailName = detailString(service?.details, "activityName");
      const name =
        (detailName && detailName !== slug
          ? detailName
          : null) ||
        resolveDemoPlaceName(slug) ||
        detailName ||
        slug;
      return {
        serviceId: service?.id ?? null,
        slug,
        name,
        serviceStatus: statusLabelFallback(service?.status),
      };
    });
  }

  return activityServices.map((service) => {
    const slug = service.activitySlug ?? "activity";
    const detailName = detailString(service.details, "activityName");
    return {
      serviceId: service.id,
      slug,
      name:
        (detailName && detailName !== slug ? detailName : null) ||
        resolveDemoPlaceName(slug) ||
        detailName ||
        slug,
      serviceStatus: service.status,
    };
  });
}

function buildItinerary(
  constraints: Record<string, unknown>,
): SelectionOverviewItineraryDay[] {
  const selections = isRecord(constraints.selections)
    ? constraints.selections
    : undefined;
  const overnightStops = parseOvernightStops(selections);
  const itinerary = isRecord(constraints.itinerary)
    ? constraints.itinerary
    : undefined;
  const days = Array.isArray(itinerary?.days) ? itinerary.days : [];

  return days
    .map((day) => {
      if (!isRecord(day)) return null;
      const dayNumber = asNumber(day.dayNumber);
      if (dayNumber == null) return null;
      const stopSlugs = Array.isArray(day.stopSlugs)
        ? day.stopSlugs.filter(
            (slug): slug is string =>
              typeof slug === "string" && slug.length > 0,
          )
        : [];
      const meta = itineraryDayTitle(dayNumber, overnightStops);
      return {
        dayNumber,
        title: meta.title,
        isMoveDay: meta.isMove,
        baseAreaLabel: meta.base,
        moveNote: meta.moveNote,
        stops: stopSlugs.map((slug) => ({
          slug,
          name: resolveDemoPlaceName(slug) || slug,
        })),
      } satisfies SelectionOverviewItineraryDay;
    })
    .filter((day): day is SelectionOverviewItineraryDay => day != null)
    .sort((a, b) => a.dayNumber - b.dayNumber);
}

function buildTransfer(
  quote: TripDraftQuote,
  services: DemoBookingService[],
): SelectionOverviewTransfer | null {
  const transferService = services.find(
    (service) => service.kind === "transfers",
  );
  const amount =
    typeof quote.transferTotalEgp === "number" ? quote.transferTotalEgp : null;
  const booked = Boolean(transferService) || (amount != null && amount > 0);
  if (!booked) return null;
  return {
    booked: true,
    serviceId: transferService?.id ?? null,
    serviceStatus: statusLabelFallback(transferService?.status),
    amountEgp: amount,
  };
}

/**
 * Read-only staff view of what the traveler chose at checkout.
 *
 * Source of truth for selections: saved checkout snapshot (`constraints`) and
 * accepted quote. Confirmation status comes from booking service records.
 */
export function buildBookingSelectionOverview(
  booking: Pick<StaffDemoTripBooking, "quote" | "constraints" | "services">,
): BookingSelectionOverview {
  const constraints = isRecord(booking.constraints) ? booking.constraints : {};
  if (constraints.kind === "phuket_planner_request_v1" && isRecord(constraints.itinerary)) {
    const itinerary = constraints.itinerary;
    const answers = isRecord(itinerary.answers) ? itinerary.answers : {};
    const origin = asString(answers.departureAirportCode);
    const lines = Array.isArray(constraints.priceLines) ? constraints.priceLines.filter(isRecord) : [];
    const flightLine = lines.find((line) => asString(line.key)?.startsWith("allin-flight-"));
    const transferLine = lines.find((line) => asString(line.key)?.startsWith("allin-transfer-"));
    const transferAmount = transferLine?.currency === "EGP" ? asNumber(transferLine.totalMinor) : null;
    const flight = buildFlight(constraints, booking.services);
    const transfer = buildTransfer(booking.quote, booking.services);
    const days = new Map<number, SelectionOverviewItineraryDay>();
    const schedule = Array.isArray(itinerary.schedule) ? itinerary.schedule.filter(isRecord) : [];
    for (const stop of schedule) {
      const dayNumber = asNumber(stop.dayNumber);
      const name = asString(stop.label);
      if (dayNumber == null || !name) continue;
      const day = days.get(dayNumber) ?? {
        dayNumber, title: `Day ${dayNumber}`, isMoveDay: false,
        baseAreaLabel: null, moveNote: null, stops: [],
      };
      const time = [asString(stop.startLocal), asString(stop.endLocal)].filter(Boolean).join("–");
      day.stops.push({ slug: `Stop ${day.stops.length + 1}`, name: time ? `${time} · ${name}` : name });
      days.set(dayNumber, day);
    }
    const checkIn = schedule.find((stop) => stop.role === "accommodation");
    const stayName = asString(checkIn?.label)?.replace(/^Check-in · /, "");
    return {
      flight: flight && {
        ...flight,
        label: asString(flightLine?.label) ?? (origin ? `${origin} ↔ HKT` : flight.label),
      },
      stays: buildStays(booking.quote, constraints, booking.services).map((stay) => ({
        ...stay, propertyName: stayName ?? stay.propertyName,
      })),
      activities: buildActivities(constraints, booking.services),
      itinerary: [...days.values()].sort((a, b) => a.dayNumber - b.dayNumber),
      transfer: transfer && { ...transfer, amountEgp: transferAmount == null ? null : transferAmount / 100 },
    };
  }
  return {
    flight: buildFlight(constraints, booking.services),
    stays: buildStays(booking.quote, constraints, booking.services),
    activities: buildActivities(constraints, booking.services),
    itinerary: buildItinerary(constraints),
    transfer: buildTransfer(booking.quote, booking.services),
  };
}

export function formatOverviewStatus(status: SelectionOverviewStatus): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "needs_attention":
      return "Needs attention";
    case "pending":
      return "Pending confirmation";
    case "not_booked":
      return "Not booked as a service";
    default:
      return status;
  }
}
