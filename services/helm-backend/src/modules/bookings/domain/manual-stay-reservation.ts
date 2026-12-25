import { createHash } from 'node:crypto';
import { z } from 'zod';

/** Booking kinds whose stays Operations books by hand outside HELM. */
export const MANUAL_HOTEL_BOOKING_KINDS = ['bali_stay_mock'] as const;

export const manualBookingChannels = [
  'hotel_direct', 'hotel_extranet', 'bed_bank', 'online_travel_agency', 'travel_agent', 'other',
] as const;

type Json = Record<string, unknown>;

export type UnconfirmedTerm = {
  status: 'never_confirmed' | 'unknown' | 'recorded';
  note: string;
};

/** What the traveler accepted for one stay, read only from the frozen checkout snapshot. */
export type AcceptedStayTerms = {
  propertyName: string;
  placeId: string | null;
  area: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: { adults: number; children: number };
  room: { status: 'not_promised'; note: string };
  meals: UnconfirmedTerm;
  cancellation: UnconfirmedTerm;
  acceptedTotal: { currency: string; totalMinor: number };
  frozenAt: string | null;
};

const asObject = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {});
const asString = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

export function acceptedStayTerms(input: {
  constraints: Json;
  serviceKey: string | null;
  serviceLabel: string | null;
  currency: string;
  totalMinor: number;
}): AcceptedStayTerms {
  const itinerary = asObject(input.constraints.itinerary);
  const answers = asObject(itinerary.answers);
  const schedule = Array.isArray(itinerary.schedule) ? itinerary.schedule.map(asObject) : [];
  const unitId = input.serviceKey?.startsWith('bali-stay-') ? input.serviceKey.slice('bali-stay-'.length) : null;
  const stays = schedule.filter((entry) => entry.role === 'accommodation');
  const stay = stays.find((entry) => unitId && entry.accommodationUnitId === unitId) ?? stays[0] ?? {};
  const checkIn = asString(itinerary.selectedCheckIn);
  const checkOut = asString(itinerary.selectedCheckOut);
  const adults = typeof answers.adults === 'number' ? answers.adults : null;
  const propertyName = asString(stay.label) ?? asString(input.serviceLabel?.split(' · ')[0]);
  if (!checkIn || !checkOut || adults == null || !propertyName) {
    throw new Error('The accepted booking snapshot is missing the stay, dates, or guests');
  }
  const childrenAges = Array.isArray(answers.childrenAges) ? answers.childrenAges : [];
  const children = typeof answers.children === 'number' ? answers.children : childrenAges.length;
  return {
    propertyName,
    placeId: asString(stay.placeId),
    area: asString(stay.areaSlug),
    checkIn,
    checkOut,
    nights: typeof itinerary.nights === 'number' ? itinerary.nights : nightsBetween(checkIn, checkOut),
    guests: { adults, children },
    room: { status: 'not_promised', note: 'Property-level stay: no specific room or villa was promised.' },
    meals: stayTermFromSnapshot(itinerary, 'included', 'The accepted quote did not confirm any meals.',
      'Included meals and extras were not confirmed on this quote.'),
    cancellation: stayTermFromSnapshot(itinerary, 'cancellation',
      'The accepted quote did not confirm cancellation terms.',
      'Cancellation terms were not confirmed on this quote.'),
    acceptedTotal: { currency: input.currency, totalMinor: input.totalMinor },
    frozenAt: asString(input.constraints.frozenAt),
  };
}

function stayTermFromSnapshot(
  itinerary: Json,
  kind: 'included' | 'cancellation',
  neverConfirmed: string,
  unknownNote: string,
): UnconfirmedTerm {
  const unknownKey = kind === 'included' ? 'includedTermsUnknown' : 'cancellationTermsUnknown';
  const termsKey = kind === 'included' ? 'includedTerms' : 'cancellationTerms';
  if (itinerary[unknownKey] === true) return { status: 'unknown', note: unknownNote };
  const recorded = asString(itinerary[termsKey]);
  if (recorded) return { status: 'recorded', note: recorded };
  return { status: 'never_confirmed', note: neverConfirmed };
}

function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
}

const optionalText = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional();
const dateTime = z.string().datetime({ offset: true });

export const recordManualReservationBody = z.object({
  bookingChannel: z.enum(manualBookingChannels),
  supplierCostMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  supplierCurrency: z.string().regex(/^[A-Z]{3}$/),
  confirmationReference: optionalText(120),
  internalNotes: optionalText(4000),
  propertyMatches: z.boolean(),
  bookedPropertyName: z.string().trim().max(200).nullable().optional()
    .transform((value) => (value ? value : null)),
  checkInAt: dateTime,
  checkOutAt: dateTime,
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20).default(0),
  room: optionalText(200),
  meals: optionalText(200),
  cancellationTerms: optionalText(1000),
  travelerPriceIncreaseMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  otherMaterialChange: optionalText(1000),
}).strict().refine((body) => body.checkOutAt.slice(0, 10) > body.checkInAt.slice(0, 10), {
  message: 'checkOutAt must be on a later date than checkInAt',
  path: ['checkOutAt'],
}).refine((body) => body.propertyMatches || Boolean(body.bookedPropertyName), {
  message: 'Name the booked property when it is not the accepted one',
  path: ['bookedPropertyName'],
});

export const cancelManualStayBody = z.object({
  reason: z.string().trim().min(1).max(1000),
}).strict();
export type CancelManualStay = z.infer<typeof cancelManualStayBody>;

/** Traveler-facing note after a confirmed stay is cancelled. The staff reason stays private. */
export const STAY_CANCELLED_NOTE =
  'Your hotel stay was cancelled. HELM is arranging a replacement stay.';
export type RecordManualReservation = z.infer<typeof recordManualReservationBody>;

export type MaterialChange = {
  term: 'property' | 'checkIn' | 'checkOut' | 'guests' | 'travelerPrice' | 'other';
  accepted: string | null;
  booked: string;
};

function moneyLabel(minor: number, currency: string): string {
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code' });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(minor / 10 ** digits).replace(/\u00a0/g, ' ');
}

/** Terms the traveler must accept again. A supplier cost difference alone is never one. */
export function materialChanges(accepted: AcceptedStayTerms, booked: RecordManualReservation): MaterialChange[] {
  const changes: MaterialChange[] = [];
  if (!booked.propertyMatches) {
    changes.push({
      term: 'property',
      accepted: accepted.propertyName,
      booked: booked.bookedPropertyName ?? 'A different property',
    });
  }
  const bookedCheckIn = booked.checkInAt.slice(0, 10);
  const bookedCheckOut = booked.checkOutAt.slice(0, 10);
  if (bookedCheckIn !== accepted.checkIn) changes.push({ term: 'checkIn', accepted: accepted.checkIn, booked: bookedCheckIn });
  if (bookedCheckOut !== accepted.checkOut) changes.push({ term: 'checkOut', accepted: accepted.checkOut, booked: bookedCheckOut });
  if (booked.adults !== accepted.guests.adults || booked.children !== accepted.guests.children) {
    changes.push({
      term: 'guests',
      accepted: guestLabel(accepted.guests.adults, accepted.guests.children),
      booked: guestLabel(booked.adults, booked.children),
    });
  }
  if (booked.travelerPriceIncreaseMinor > 0) {
    changes.push({
      term: 'travelerPrice',
      accepted: moneyLabel(accepted.acceptedTotal.totalMinor, accepted.acceptedTotal.currency),
      booked: moneyLabel(accepted.acceptedTotal.totalMinor + booked.travelerPriceIncreaseMinor, accepted.acceptedTotal.currency),
    });
  }
  if (booked.otherMaterialChange) changes.push({ term: 'other', accepted: null, booked: booked.otherMaterialChange });
  return changes;
}

function guestLabel(adults: number, children: number): string {
  return `${adults} adult${adults === 1 ? '' : 's'}${children ? `, ${children} child${children === 1 ? '' : 'ren'}` : ''}`;
}

/** Identifies the exact booked terms a traveler accepts; any edit to them needs a fresh acceptance. */
export function termsVersion(booked: RecordManualReservation, changes: MaterialChange[]): string {
  const terms = {
    propertyMatches: booked.propertyMatches,
    bookedPropertyName: booked.bookedPropertyName ?? null,
    checkInAt: booked.checkInAt,
    checkOutAt: booked.checkOutAt,
    adults: booked.adults,
    children: booked.children,
    room: booked.room ?? null,
    meals: booked.meals ?? null,
    cancellationTerms: booked.cancellationTerms ?? null,
    travelerPriceIncreaseMinor: booked.travelerPriceIncreaseMinor,
    otherMaterialChange: booked.otherMaterialChange ?? null,
    changes,
  };
  return createHash('sha256').update(JSON.stringify(terms)).digest('hex');
}

/** A confirmed flight, transfer, or activity on the same booking as a manually booked stay. */
export type ScheduledService = { kind: string; serviceKey: string | null; details: Json };

function zoned(iso: string, timeZone: string): { date: string; time: string } | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * Confirmed services whose booked times no longer fit the booked hotel dates, for staff to review. The arrival
 * transfer belongs on the check-in date, the departure transfer on the checkout date, and everything else within
 * the stay. Nothing is moved.
 */
export function scheduleConflicts(
  stay: { checkInAt: string; checkOutAt: string },
  services: ScheduledService[],
  zone: { timeZone: string; label: string },
): string[] {
  const checkIn = zoned(stay.checkInAt, zone.timeZone)?.date;
  const checkOut = zoned(stay.checkOutAt, zone.timeZone)?.date;
  if (!checkIn || !checkOut) return [];
  const conflicts: string[] = [];
  for (const service of services) {
    const key = service.serviceKey ?? '';
    const [label, fields]: [string, string[]] = service.kind === 'transfers'
      ? [key.endsWith('airport_to_hotel') ? 'The arrival transfer' : key.endsWith('hotel_to_airport')
        ? 'The departure transfer' : 'A transfer', ['pickupAt']]
      : service.kind === 'activity'
        ? [typeof service.details.activityName === 'string' ? service.details.activityName : 'An activity', ['time']]
        : service.kind === 'flights' || service.kind === 'domestic_flights'
          ? ['A flight', ['departureAt', 'arrivalAt']]
          : ['A service', []];
    for (const field of fields) {
      const raw = service.details[field];
      const at = typeof raw === 'string' ? zoned(raw, zone.timeZone) : null;
      if (!at) continue;
      const when = `${at.date} ${at.time} ${zone.label}`;
      if (key.endsWith('airport_to_hotel') && at.date !== checkIn) {
        conflicts.push(`${label} is booked for ${when}, but the hotel check-in is ${checkIn}.`);
      } else if (key.endsWith('hotel_to_airport') && at.date !== checkOut) {
        conflicts.push(`${label} is booked for ${when}, but the hotel checkout is ${checkOut}.`);
      } else if (at.date < checkIn || at.date > checkOut) {
        conflicts.push(`${label} is booked for ${when}, outside the hotel stay from ${checkIn} to ${checkOut}.`);
      }
    }
  }
  return conflicts;
}

/** The file's leading bytes match its declared booking-document type. */
export function documentContentMatches(buffer: Buffer, mimetype: string): boolean {
  const head = buffer.subarray(0, 12);
  switch (mimetype) {
    case 'application/pdf': return /^%PDF-/.test(head.toString('latin1'));
    case 'image/jpeg': return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/png': return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp': return head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP';
    default: return false;
  }
}

/** A voucher must be a complete PDF: the declared type, the PDF header, and an end-of-file marker. */
export function voucherProblem(file: { buffer: Buffer; mimetype: string; size: number }, maxBytes: number): string | null {
  if (file.mimetype !== 'application/pdf') return 'Vouchers must be PDF files';
  if (file.size <= 0 || file.buffer.length === 0) return 'The voucher file is empty';
  if (file.size > maxBytes || file.buffer.length > maxBytes) return `Voucher exceeds maximum size of ${maxBytes} bytes`;
  if (!file.buffer.subarray(0, 8).toString('latin1').match(/^%PDF-\d\.\d/)) return 'The voucher is not a valid PDF';
  if (!file.buffer.subarray(Math.max(0, file.buffer.length - 1024)).toString('latin1').includes('%%EOF')) {
    return 'The voucher PDF is incomplete';
  }
  return null;
}
