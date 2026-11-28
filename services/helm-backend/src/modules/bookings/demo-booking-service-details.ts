import { z } from 'zod';
import { AppException } from '../../common/errors/app.exception';

export const demoBookingServiceKinds = [
  'flights',
  'domestic_flights',
  'stay',
  'activity',
  'transfers',
] as const;

export type DemoBookingServiceKind = (typeof demoBookingServiceKinds)[number];

export const demoBookingServiceStatuses = [
  'pending',
  'confirmed',
  'needs_attention',
] as const;

export type DemoBookingServiceStatus = (typeof demoBookingServiceStatuses)[number];

const nonEmpty = z.string().trim().min(1).max(200);
const dateTime = z.string().datetime({ offset: true });

const flightDetails = z.object({
  airline: nonEmpty,
  flightNumber: nonEmpty,
  departureAt: dateTime,
  arrivalAt: dateTime,
  bookingReference: nonEmpty,
}).strict();

const stayDetails = z.object({
  property: nonEmpty,
  room: nonEmpty,
  checkInAt: dateTime,
  checkOutAt: dateTime,
  reservationReference: nonEmpty,
}).strict();

const activityDetails = z.object({
  activityName: nonEmpty,
  time: nonEmpty,
  meetingPoint: nonEmpty,
  provider: nonEmpty,
}).strict();

const transferDetails = z.object({
  pickup: nonEmpty,
  dropoff: nonEmpty,
  pickupAt: dateTime,
  providerContact: nonEmpty,
  confirmationReference: nonEmpty,
}).strict();

export function parseServiceDetails(
  kind: DemoBookingServiceKind,
  details: unknown,
): Record<string, unknown> {
  const schema =
    kind === 'flights' || kind === 'domestic_flights' ? flightDetails
    : kind === 'stay' ? stayDetails
    : kind === 'activity' ? activityDetails
    : transferDetails;
  const parsed = schema.safeParse(details);
  if (!parsed.success) {
    throw AppException.validation('Service confirmation details are incomplete or invalid');
  }
  return parsed.data;
}
