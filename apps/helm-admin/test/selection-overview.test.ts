import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DemoBookingService,
  StaffDemoTripBooking,
  TripDraftQuote,
} from "@helm/api-client-ts";
import { buildBookingSelectionOverview } from "../lib/bookings/selection-overview.ts";

function quote(partial: Partial<TripDraftQuote> = {}): TripDraftQuote {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    draftId: "22222222-2222-2222-2222-222222222222",
    currency: "EGP",
    source: "demo",
    rateVersion: "ubud-demo-v3",
    travelerCount: 2,
    nights: 6,
    flightTotalEgp: 37000,
    lodgingTotalEgp: 49500,
    activitiesTotalEgp: 700,
    transferTotalEgp: 1500,
    totalEgp: 88700,
    createdAt: "2026-11-30T15:29:09.661Z",
    expiresAt: "2026-11-30T15:59:09.661Z",
    ...partial,
  };
}

function service(
  partial: Partial<DemoBookingService> &
    Pick<DemoBookingService, "id" | "kind">,
): DemoBookingService {
  return {
    activitySlug: null,
    lodgingSlug: null,
    status: "pending",
    details: {},
    attentionNote: null,
    document: { available: false, fileName: null, contentType: null },
    confirmedAt: null,
    ...partial,
  };
}

function booking(
  partial: Partial<StaffDemoTripBooking> = {},
): Pick<StaffDemoTripBooking, "quote" | "constraints" | "services"> {
  return {
    quote: quote(),
    constraints: {},
    services: [],
    ...partial,
  };
}

const splitStayConstraints = {
  kind: "ubud_trip_preview",
  version: 1,
  selections: {
    flightId: "economy-example",
    hotelSlug: "ubud-village-hotel",
    includedActivitySlugs: ["ubud-sacred-monkey-forest"],
    overnightStops: [
      {
        id: "seg-ubud",
        toNight: 3,
        areaLabel: "Ubud",
        fromNight: 1,
        lodgingSlug: "ubud-village-hotel",
      },
      {
        id: "seg-uluwatu",
        toNight: 6,
        areaLabel: "Uluwatu",
        fromNight: 4,
        lodgingSlug: "uluwatu-alila-villas",
      },
    ],
  },
  itinerary: {
    days: [
      { dayNumber: 1, stopSlugs: [] },
      { dayNumber: 2, stopSlugs: ["ubud-sacred-monkey-forest"] },
      { dayNumber: 3, stopSlugs: ["ubud-moksa"] },
      { dayNumber: 4, stopSlugs: [] },
      { dayNumber: 5, stopSlugs: [] },
      { dayNumber: 6, stopSlugs: [] },
    ],
  },
};

describe("buildBookingSelectionOverview", () => {
  it("renders a split stay with named properties, flight, activities, and day-4 move", () => {
    const overview = buildBookingSelectionOverview(
      booking({
        quote: quote({
          lodgingLineItems: [
            {
              overnightStopId: "seg-ubud",
              lodgingSlug: "ubud-village-hotel",
              propertyName: "Ubud Village Hotel",
              fromNight: 1,
              toNight: 3,
              nights: 3,
              amountEgp: 13500,
              areaLabel: "Ubud",
            },
            {
              overnightStopId: "seg-uluwatu",
              lodgingSlug: "uluwatu-alila-villas",
              propertyName: "Alila Villas Uluwatu",
              fromNight: 4,
              toNight: 6,
              nights: 3,
              amountEgp: 36000,
              areaLabel: "Uluwatu",
            },
          ],
        }),
        constraints: splitStayConstraints,
        services: [
          service({ id: "flight-1", kind: "flights" }),
          service({
            id: "stay-ubud",
            kind: "stay",
            lodgingSlug: "ubud-village-hotel",
            status: "pending",
            details: {
              propertyName: "Ubud Village Hotel",
              areaLabel: "Ubud",
              nights: 3,
              amountEgp: 13500,
              fromNight: 1,
              toNight: 3,
            },
          }),
          service({
            id: "stay-uluwatu",
            kind: "stay",
            lodgingSlug: "uluwatu-alila-villas",
            status: "pending",
            details: {
              propertyName: "Alila Villas Uluwatu",
              areaLabel: "Uluwatu",
              nights: 3,
              amountEgp: 36000,
              fromNight: 4,
              toNight: 6,
            },
          }),
          service({
            id: "activity-1",
            kind: "activity",
            activitySlug: "ubud-sacred-monkey-forest",
            details: { activityName: "ubud-sacred-monkey-forest" },
          }),
          service({ id: "transfer-1", kind: "transfers" }),
        ],
      }),
    );

    assert.equal(overview.flight?.label, "Example economy round-trip");
    assert.equal(overview.flight?.illustrative, true);
    assert.equal(overview.flight?.confirmed, false);
    assert.equal(overview.flight?.route, null);
    assert.equal(overview.flight?.schedule, null);

    assert.equal(overview.stays.length, 2);
    assert.equal(overview.stays[0].propertyName, "Ubud Village Hotel");
    assert.equal(overview.stays[0].areaLabel, "Ubud");
    assert.equal(overview.stays[0].nights, 3);
    assert.equal(overview.stays[0].amountEgp, 13500);
    assert.equal(overview.stays[0].serviceId, "stay-ubud");
    assert.equal(overview.stays[0].serviceStatus, "pending");
    assert.equal(overview.stays[1].propertyName, "Alila Villas Uluwatu");
    assert.equal(overview.stays[1].areaLabel, "Uluwatu");
    assert.equal(overview.stays[1].serviceId, "stay-uluwatu");

    assert.equal(overview.activities.length, 1);
    assert.equal(
      overview.activities[0].name,
      "Sacred Monkey Forest Sanctuary",
    );

    assert.equal(overview.itinerary.length, 6);
    assert.equal(overview.itinerary[3].dayNumber, 4);
    assert.equal(overview.itinerary[3].isMoveDay, true);
    assert.match(overview.itinerary[3].title, /Move to Uluwatu/);
    assert.equal(
      overview.itinerary[1].stops[0]?.name,
      "Sacred Monkey Forest Sanctuary",
    );
    assert.equal(overview.itinerary[2].stops[0]?.name, "Moksa Ubud");

    assert.equal(overview.transfer?.booked, true);
    assert.equal(overview.transfer?.amountEgp, 1500);
  });

  it("keeps each stay status independent when one stay is confirmed", () => {
    const overview = buildBookingSelectionOverview(
      booking({
        quote: quote({
          lodgingLineItems: [
            {
              overnightStopId: "seg-ubud",
              lodgingSlug: "ubud-village-hotel",
              propertyName: "Ubud Village Hotel",
              fromNight: 1,
              toNight: 3,
              nights: 3,
              amountEgp: 13500,
              areaLabel: "Ubud",
            },
            {
              overnightStopId: "seg-uluwatu",
              lodgingSlug: "uluwatu-alila-villas",
              propertyName: "Alila Villas Uluwatu",
              fromNight: 4,
              toNight: 6,
              nights: 3,
              amountEgp: 36000,
              areaLabel: "Uluwatu",
            },
          ],
        }),
        constraints: splitStayConstraints,
        services: [
          service({
            id: "stay-ubud",
            kind: "stay",
            lodgingSlug: "ubud-village-hotel",
            status: "confirmed",
            details: { propertyName: "Ubud Village Hotel", areaLabel: "Ubud" },
          }),
          service({
            id: "stay-uluwatu",
            kind: "stay",
            lodgingSlug: "uluwatu-alila-villas",
            status: "pending",
            details: {
              propertyName: "Alila Villas Uluwatu",
              areaLabel: "Uluwatu",
            },
          }),
        ],
      }),
    );

    assert.equal(overview.stays[0].serviceStatus, "confirmed");
    assert.equal(overview.stays[1].serviceStatus, "pending");
  });

  it("renders older bookings with missing snapshot fields using clear fallbacks", () => {
    const overview = buildBookingSelectionOverview(
      booking({
        quote: quote({
          nights: 3,
          lodgingTotalEgp: 13500,
          activitiesTotalEgp: 0,
          transferTotalEgp: 0,
          totalEgp: 50500,
          lodgingLineItems: undefined,
        }),
        constraints: {
          selections: {
            flightId: "unknown-flight-id",
            hotelSlug: "mystery-hotel",
            includedActivitySlugs: ["mystery-activity"],
          },
          itinerary: {
            days: [{ dayNumber: 1, stopSlugs: ["mystery-stop"] }],
          },
        },
        services: [
          service({ id: "flight-old", kind: "flights" }),
          service({
            id: "stay-old",
            kind: "stay",
            lodgingSlug: "mystery-hotel",
            details: {},
          }),
          service({
            id: "activity-old",
            kind: "activity",
            activitySlug: "mystery-activity",
            details: { activityName: "mystery-activity" },
          }),
        ],
      }),
    );

    assert.equal(overview.flight?.label, "Flight option · unknown-flight-id");
    assert.equal(overview.flight?.illustrative, true);
    assert.equal(overview.stays[0].propertyName, "mystery-hotel");
    assert.equal(overview.stays[0].areaLabel, null);
    assert.equal(overview.stays[0].amountEgp, null);
    assert.equal(overview.activities[0].name, "mystery-activity");
    assert.equal(overview.itinerary[0].stops[0]?.name, "mystery-stop");
    assert.equal(overview.itinerary[0].isMoveDay, false);
    assert.equal(overview.transfer, null);
  });

  it("omits transfer when it was not booked", () => {
    const overview = buildBookingSelectionOverview(
      booking({
        quote: quote({ transferTotalEgp: 0 }),
        constraints: {
          selections: { flightId: "economy-example", hotelSlug: "ubud-village-hotel" },
        },
        services: [service({ id: "flight-1", kind: "flights" })],
      }),
    );
    assert.equal(overview.transfer, null);
  });
});
