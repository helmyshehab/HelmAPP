import type {
  HotelBookingChannel,
  HotelBookingQueueStatus,
  HotelMaterialChange,
  RecordHotelReservationRequest,
} from "@helm/api-client-ts";

export const bookingChannelLabels: Record<HotelBookingChannel, string> = {
  hotel_direct: "Hotel direct",
  hotel_extranet: "Hotel extranet",
  bed_bank: "Bed bank",
  online_travel_agency: "Online travel agency",
  travel_agent: "Travel agent",
  other: "Other",
};

export const queueStatusLabels: Record<HotelBookingQueueStatus, string> = {
  awaiting_hotel_booking: "Awaiting hotel booking",
  blocked_price_increase: "Blocked: traveler price increase",
  awaiting_confirmation_reference: "Awaiting confirmation reference",
  awaiting_traveler_acceptance: "Awaiting traveler acceptance",
  ready_to_confirm: "Ready to confirm",
};

export const changeTermLabels: Record<HotelMaterialChange["term"], string> = {
  property: "Property",
  checkIn: "Check-in",
  checkOut: "Checkout",
  guests: "Guests",
  travelerPrice: "Traveler price",
  other: "Other change",
};

const offsetDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/** Major-unit amount such as `11500` or `11500.50` to minor units; null when blank or invalid. */
export function toMinor(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}

export function formatMinor(totalMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(totalMinor / 100);
  } catch {
    return `${(totalMinor / 100).toFixed(2)} ${currency}`;
  }
}

export type ParsedReservation =
  | { ok: true; body: RecordHotelReservationRequest }
  | { ok: false; error: string };

export function parseReservationForm(form: FormData): ParsedReservation {
  const channel = text(form, "bookingChannel");
  if (!(channel in bookingChannelLabels)) return { ok: false, error: "Choose the booking channel." };
  const supplierCostMinor = toMinor(text(form, "supplierCost"));
  if (!supplierCostMinor) return { ok: false, error: "Enter the actual supplier cost, for example 11500.00." };
  const supplierCurrency = text(form, "supplierCurrency").toUpperCase();
  if (!/^[A-Z]{3}$/.test(supplierCurrency)) return { ok: false, error: "Enter a three-letter currency code, for example EGP." };
  const checkInAt = text(form, "checkInAt");
  const checkOutAt = text(form, "checkOutAt");
  if (!offsetDateTime.test(checkInAt) || !offsetDateTime.test(checkOutAt)) {
    return { ok: false, error: "Dates need a time and offset, for example 2027-03-12T15:00:00+08:00." };
  }
  if (checkOutAt.slice(0, 10) <= checkInAt.slice(0, 10)) {
    return { ok: false, error: "Checkout must be on a later date than check-in." };
  }
  const adults = Number(text(form, "adults"));
  const children = Number(text(form, "children") || "0");
  if (!Number.isInteger(adults) || adults < 1 || adults > 20 || !Number.isInteger(children) || children < 0 || children > 20) {
    return { ok: false, error: "Enter the booked number of adults and children." };
  }
  const increaseText = text(form, "travelerPriceIncrease");
  const travelerPriceIncreaseMinor = increaseText ? toMinor(increaseText) : 0;
  if (travelerPriceIncreaseMinor == null) {
    return { ok: false, error: "Enter the traveler price increase as an amount, or leave it blank." };
  }
  const optional = (key: string) => text(form, key) || null;
  const propertyMatches = form.get("propertyMatches") === "on";
  const bookedPropertyName = optional("bookedPropertyName");
  if (!propertyMatches && !bookedPropertyName) {
    return { ok: false, error: "Name the booked property when it is not the accepted one." };
  }
  return {
    ok: true,
    body: {
      bookingChannel: channel as HotelBookingChannel,
      supplierCostMinor,
      supplierCurrency,
      confirmationReference: optional("confirmationReference"),
      internalNotes: optional("internalNotes"),
      propertyMatches,
      bookedPropertyName: propertyMatches ? null : bookedPropertyName,
      checkInAt,
      checkOutAt,
      adults,
      children,
      room: optional("room"),
      meals: optional("meals"),
      cancellationTerms: optional("cancellationTerms"),
      travelerPriceIncreaseMinor,
      otherMaterialChange: optional("otherMaterialChange"),
    },
  };
}
