import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppException } from '../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { AuditService } from '../audit/audit.service';

export const recordThailandStayCancellationBody = z.object({
  reason: z.string().trim().min(1).max(1000),
  cancellationReference: z.string().trim().min(1).max(120).optional(),
}).strict();

export const recordThailandStayReplacementBody = z.object({
  reservationReference: z.string().trim().min(1).max(200),
  sameTermsConfirmed: z.literal(true),
}).strict();

export const supersededThailandStay = sql`exists (
  select 1 from bookings.thailand_stay_cancellations c
  join bookings.demo_booking_services replacement on replacement.replaces_thailand_stay_cancellation_id = c.id
  where c.service_id = demo_booking_services.id
)`;

const administratorRoles = ['administrator', 'super-administrator'];
const travelerNote = 'This stay was cancelled with the hotel. HELM will contact you about next steps.';

type Cancellation = {
  id: string;
  bookingId: string;
  serviceId: string;
  cancelledAt: string;
  cancelledBy: string;
  reason: string;
  cancellationReference: string | null;
};

const cancellationColumns = sql`
  id::text as id, booking_id::text as "bookingId", service_id::text as "serviceId",
  to_char(cancelled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "cancelledAt",
  cancelled_by::text as "cancelledBy", reason,
  cancellation_reference as "cancellationReference"
`;

@Injectable()
export class ThailandStayCancellationService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private assertAdministrator(actor: AuthPrincipal) {
    if (actor.rolesSource !== 'database' || !actor.roles.some((role) => administratorRoles.includes(role))) {
      throw AppException.forbidden('Administrator authorization required');
    }
  }

  private async assertCurrentAdministrator(tx: Pick<DrizzleClient, 'execute'>, userId: string) {
    const [role] = await tx.execute(sql`
      select 1 from identity.user_roles
      where user_id = ${userId}::uuid and revoked_at is null
        and role in ('administrator', 'super-administrator')
      for share
    `);
    if (!role) throw AppException.forbidden('Administrator authorization required');
  }

  async record(actor: AuthPrincipal, bookingId: string, serviceId: string,
    input: z.infer<typeof recordThailandStayCancellationBody>) {
    this.assertAdministrator(actor);
    return this.db.transaction(async (tx) => {
      await this.assertCurrentAdministrator(tx, actor.userId);

      // Payment collection and generic service updates lock the booking first as well.
      const [booking] = await tx.execute<{
        kind: string; payment: string; estimateId: string | null; schedule: unknown;
      }>(sql`
        select booking_kind as kind, payment_status as payment, estimate_snapshot_id::text as "estimateId",
          constraints_json #> '{itinerary,schedule}' as schedule
        from bookings.demo_trip_bookings where id = ${bookingId}::uuid for update
      `);
      const [stay] = await tx.execute<{ kind: string; status: string; area: string | null; snapshot: Record<string, unknown> }>(sql`
        select s.kind, s.status, s.lodging_slug as area, to_jsonb(s) as snapshot
        from bookings.demo_booking_services s
        where s.id = ${serviceId}::uuid and s.booking_id = ${bookingId}::uuid for update
      `);
      if (!booking || !stay) throw AppException.notFound('Booking service not found');
      if (!['thailand_combo', 'phuket_planner'].includes(booking.kind) || stay.kind !== 'stay') {
        throw AppException.conflict('Only Thailand stay services use this cancellation action');
      }
      if (!['deposit_paid', 'paid_in_full'].includes(booking.payment)) {
        throw AppException.conflict('The booking must have a recorded payment');
      }

      const cancellationReference = input.cancellationReference ?? null;
      const [existing] = await tx.execute<Cancellation>(sql`
        select ${cancellationColumns} from bookings.thailand_stay_cancellations
        where service_id = ${serviceId}::uuid
      `);
      if (existing) {
        if (existing.reason !== input.reason || existing.cancellationReference !== cancellationReference) {
          throw AppException.conflict('This cancellation has already been recorded with different details');
        }
        return { cancellation: existing, reused: true };
      }
      if (stay.status !== 'confirmed') throw AppException.conflict('Only a confirmed stay can be cancelled');

      const [supplierBooking] = await tx.execute(sql`
        select 1 from bookings.supplier_bookings where service_id = ${serviceId}::uuid limit 1
      `);
      const [estimate] = await tx.execute<{ hotels: unknown }>(sql`
        select selected_inventory #> '{comboQuoteEvidence,hotels}' as hotels
        from pricing.estimate_snapshots where id = ${booking.estimateId}::uuid
      `);
      if (supplierBooking || hasExactUnitForStay(estimate?.hotels, booking.schedule, stay.area)) {
        throw AppException.conflict('This stay needs the exact-unit supplier cancellation workflow');
      }

      const [cancellation] = await tx.execute<Cancellation>(sql`
        insert into bookings.thailand_stay_cancellations
          (booking_id, service_id, cancelled_by, reason, cancellation_reference, previous_service)
        values (${bookingId}::uuid, ${serviceId}::uuid, ${actor.userId}::uuid, ${input.reason},
          ${cancellationReference}, ${JSON.stringify(stay.snapshot)}::jsonb)
        returning ${cancellationColumns}
      `);
      await tx.execute(sql`
        update bookings.demo_booking_services
        set status = 'needs_attention', attention_note = ${travelerNote}, details = '{}'::jsonb,
          confirmed_at = null, confirmed_by = null, document_bucket = null, document_path = null,
          document_file_name = null, document_content_type = null, document_byte_size = null, updated_at = clock_timestamp()
        where id = ${serviceId}::uuid
      `);
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'bookings.thailand_stay.cancelled',
        entityType: 'thailand_stay_cancellation',
        entityId: cancellation!.id,
        after: { bookingId, serviceId, cancellationReference },
        reason: input.reason,
      }, tx);
      return { cancellation: cancellation!, reused: false };
    });
  }
  async rebook(actor: AuthPrincipal, bookingId: string, serviceId: string,
    input: z.infer<typeof recordThailandStayReplacementBody>) {
    this.assertAdministrator(actor);
    return this.db.transaction(async (tx) => {
      await this.assertCurrentAdministrator(tx, actor.userId);

      const [booking] = await tx.execute<{ payment: string }>(sql`
        select payment_status as payment from bookings.demo_trip_bookings where id = ${bookingId}::uuid for update
      `);
      if (!booking) throw AppException.notFound('Booking service not found');
      const [stay] = await tx.execute<{ status: string; cancellationId: string | null; details: unknown; area: string | null }>(sql`
        select s.status, s.lodging_slug as area, c.id::text as "cancellationId", c.previous_service->'details' as details
        from bookings.demo_booking_services s
        left join bookings.thailand_stay_cancellations c on c.service_id = s.id
        where s.id = ${serviceId}::uuid and s.booking_id = ${bookingId}::uuid
        for update of s
      `);
      if (!stay) throw AppException.notFound('Booking service not found');
      if (!stay.cancellationId || stay.status !== 'needs_attention') {
        throw AppException.conflict('Only a manually cancelled Thailand stay can be rebooked');
      }
      const [existing] = await tx.execute<{ replacementServiceId: string; reservationReference: string }>(sql`
        select id::text as "replacementServiceId",
          coalesce(details->>'reservationReference', (
            select c.previous_service->'details'->>'reservationReference'
            from bookings.thailand_stay_cancellations c where c.service_id = demo_booking_services.id
          )) as "reservationReference"
        from bookings.demo_booking_services
        where replaces_thailand_stay_cancellation_id = ${stay.cancellationId}::uuid
      `);
      if (existing) {
        if (existing.reservationReference !== input.reservationReference) {
          throw AppException.conflict('A replacement is already recorded for this cancellation');
        }
        return { replacementServiceId: existing.replacementServiceId, reused: true };
      }
      if (!['deposit_paid', 'paid_in_full'].includes(booking.payment)) {
        throw AppException.conflict('The booking must have a recorded payment');
      }
      const oldReference = z.object({ reservationReference: z.string().min(1) }).safeParse(stay.details);
      if (!oldReference.success) throw AppException.conflict('The original reservation details are unavailable');
      if (oldReference.data.reservationReference.toLowerCase() === input.reservationReference.toLowerCase()) {
        throw AppException.conflict('Enter the new confirmation reference issued for the replacement');
      }

      const [replacement] = await tx.execute<{ id: string }>(sql`
        insert into bookings.demo_booking_services
          (booking_id, kind, service_key, lodging_slug, replaces_thailand_stay_cancellation_id,
            status, details, confirmed_at, confirmed_by)
        values (${bookingId}::uuid, 'stay', ${'thailand-replacement-' + stay.cancellationId}, ${stay.area},
          ${stay.cancellationId}::uuid, 'confirmed', ${JSON.stringify(stay.details)}::jsonb ||
            jsonb_build_object('reservationReference', ${input.reservationReference}::text),
          clock_timestamp(), ${actor.userId}::uuid)
        returning id::text
      `);
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'bookings.thailand_stay.rebooked',
        entityType: 'demo_booking_service',
        entityId: replacement!.id,
        after: { bookingId, previousServiceId: serviceId, cancellationId: stay.cancellationId },
      }, tx);
      return { replacementServiceId: replacement!.id, reused: false };
    });
  }

}

const hotelEvidence = z.object({ basis: z.string().optional(), placeId: z.string().uuid().optional() });
const stayStop = z.object({ role: z.literal('accommodation'), areaSlug: z.string(), placeId: z.string().uuid() });

function hasExactUnitForStay(hotels: unknown, schedule: unknown, area: string | null): boolean {
  if (!Array.isArray(hotels)) return hotels != null;
  const exactUnits = hotels.filter((hotel) => hotel?.basis === 'exact_unit');
  if (!exactUnits.length) return false;

  // Legacy confirmations do not store a place ID. In a mixed booking, only admit a service
  // whose frozen area identifies one hotel and whose hotel is outside the exact-unit quotes.
  const propertyIds = new Set(Array.isArray(schedule) ? schedule.flatMap((stop) => {
    const candidate = stayStop.safeParse(stop);
    return candidate.success && candidate.data.areaSlug === area ? [candidate.data.placeId] : [];
  }) : []);
  if (propertyIds.size !== 1) return true;
  return exactUnits.some((hotel) => {
    const entry = hotelEvidence.safeParse(hotel);
    return !entry.success || !entry.data.placeId || propertyIds.has(entry.data.placeId);
  });
}
