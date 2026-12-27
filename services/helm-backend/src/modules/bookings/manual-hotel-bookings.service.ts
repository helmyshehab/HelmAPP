import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import { postgresErrorFields } from '../../common/errors/postgres-error';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import {
  BOOKING_DOCUMENTS_BUCKET,
  BOOKING_DOCUMENT_MAX_BYTES,
  STORAGE_PORT,
  type StoragePort,
} from '../../infrastructure/ports/storage.port';
import { AuditService } from '../audit/audit.service';
import { STAFF_ISSUED_STAY_QUOTE_KIND } from './domain/staff-stay-quote';
import {
  MANUAL_HOTEL_BOOKING_KINDS,
  acceptedStayTerms,
  materialChanges,
  scheduleConflicts,
  termsVersion,
  STAY_CANCELLED_NOTE,
  voucherProblem,
  type AcceptedStayTerms,
  type CancelManualStay,
  type MaterialChange,
  type RecordManualReservation,
  type ScheduledService,
} from './domain/manual-stay-reservation';

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ROOM_ASSIGNED_BY_HOTEL = 'Assigned by the hotel';
const PRICE_INCREASE_BLOCKER =
  'This booking would raise the traveler price. It cannot be confirmed until HELM can collect and reconcile the difference';

/** Every manually booked stay kind is in Bali. */
const BALI_TIME = { timeZone: 'Asia/Makassar', label: 'Bali time' };

type Tx = Pick<DrizzleClient, 'execute'>;
type Json = Record<string, unknown>;

export type HotelQueueStatus =
  | 'awaiting_hotel_booking'
  | 'blocked_price_increase'
  | 'awaiting_confirmation_reference'
  | 'awaiting_traveler_acceptance'
  | 'ready_to_confirm';

type StayRow = {
  serviceId: string;
  bookingId: string;
  userId: string;
  title: string | null;
  bookingKind: string;
  paymentStatus: string;
  currency: string;
  totalMinor: number;
  quote: Json;
  constraints: Json;
  serviceKey: string | null;
  serviceStatus: string;
  details: Json;
  documentFileName: string | null;
  documentContentType: string | null;
  documentByteSize: number | null;
  documentBucket: string | null;
  documentPath: string | null;
  bookedAt: string;
};

type ReservationRow = {
  id: string;
  bookingChannel: string;
  supplierCostMinor: number;
  supplierCurrency: string;
  confirmationReference: string | null;
  internalNotes: string | null;
  propertyMatches: boolean;
  checkInAt: string;
  checkOutAt: string;
  adults: number;
  children: number;
  room: string | null;
  meals: string | null;
  cancellationTerms: string | null;
  travelerPriceIncreaseMinor: number;
  otherMaterialChange: string | null;
  materialChanges: MaterialChange[];
  termsVersion: string;
  travelerAcceptedVersion: string | null;
  travelerAcceptedAt: string | null;
  propertyName: string | null;
  replacesReservationId: string | null;
  status: 'open' | 'confirmed' | 'cancelled';
  confirmedAt: string | null;
  confirmedBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  cancelledVoucherFileName: string | null;
  recordedBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};

const stayColumns = sql`
  s.id::text as "serviceId", b.id::text as "bookingId", b.user_id::text as "userId", b.title,
  b.booking_kind as "bookingKind", b.payment_status as "paymentStatus", b.currency::text as currency,
  b.total_minor::float8 as "totalMinor", b.quote_json as quote, b.constraints_json as constraints,
  s.service_key as "serviceKey", s.status as "serviceStatus", s.details,
  s.document_file_name as "documentFileName", s.document_content_type as "documentContentType",
  s.document_byte_size::float8 as "documentByteSize", s.document_bucket as "documentBucket",
  s.document_path as "documentPath",
  to_char(b.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "bookedAt"
`;

const reservationColumns = sql`
  r.id::text, r.booking_channel as "bookingChannel", r.supplier_cost_minor::float8 as "supplierCostMinor",
  r.supplier_currency::text as "supplierCurrency", r.confirmation_reference as "confirmationReference",
  r.internal_notes as "internalNotes",   r.booked_property_matches as "propertyMatches", r.booked_property_name as "propertyName",
  r.replaces_reservation_id::text as "replacesReservationId",
  r.booked_check_in_at as "checkInAt", r.booked_check_out_at as "checkOutAt", r.booked_adults as adults,
  r.booked_children as children, r.booked_room as room, r.booked_meals as meals,
  r.booked_cancellation_terms as "cancellationTerms",
  r.traveler_price_increase_minor::float8 as "travelerPriceIncreaseMinor",
  r.other_material_change as "otherMaterialChange", r.material_changes as "materialChanges",
  r.terms_version as "termsVersion", r.traveler_accepted_version as "travelerAcceptedVersion",
  r.traveler_accepted_at::text as "travelerAcceptedAt", r.status, r.confirmed_at::text as "confirmedAt",
  r.confirmed_by::text as "confirmedBy", r.cancelled_at::text as "cancelledAt", r.cancelled_by::text as "cancelledBy",
  r.cancellation_reason as "cancellationReason", r.cancelled_document_file_name as "cancelledVoucherFileName",
  r.recorded_by::text as "recordedBy", r.updated_by::text as "updatedBy",
  r.created_at::text as "createdAt", r.updated_at::text as "updatedAt"
`;

const liveReservation = sql`r.status in ('open', 'confirmed')`;

const manualKinds = JSON.stringify(MANUAL_HOTEL_BOOKING_KINDS);
const isManualStay = sql`
  s.kind = 'stay'
  and b.booking_kind in (select value from jsonb_array_elements_text(${manualKinds}::jsonb))
  and b.payment_status in ('deposit_paid', 'paid_in_full')
`;

/**
 * Operations books property-level stays outside HELM and records the reservation here: channel, actual supplier
 * cost, confirmation reference, internal notes, what was booked, and a PDF voucher. The traveler's accepted terms come
 * only from the frozen booking snapshot. Material differences hold the stay until the traveler accepts that exact
 * version; a traveler price increase blocks confirmation outright because no workflow collects it yet. Supplier cost
 * never changes the accepted total. Confirmation locks booking, service, then reservation, and
 * a repeat is a no-op. Every staff change rechecks the role and writes one audit row. No supplier call or payment.
 */
@Injectable()
export class ManualHotelBookingsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(STORAGE_PORT) private readonly storage?: StoragePort,
  ) {}

  /** Paid manual stays that are not confirmed and have no confirmed reservation yet. */
  async queue(actor: AuthPrincipal) {
    assertRole(actor, STAFF);
    const rows = await this.db.execute<StayRow & { reservation: ReservationRow | null }>(sql`
      select ${stayColumns},
        (select to_jsonb(x) from (select ${reservationColumns}
           from bookings.manual_stay_reservations r
           where r.service_id = s.id and ${liveReservation}) x) as reservation
      from bookings.demo_booking_services s
      join bookings.demo_trip_bookings b on b.id = s.booking_id
      where ${isManualStay}
        and s.status <> 'confirmed'
        and not exists (
          select 1 from bookings.manual_stay_reservations r
          where r.service_id = s.id and r.status = 'confirmed'
        )
      order by b.created_at, s.id
      limit 100
    `);
    return {
      items: rows.map((row) => {
        const terms = this.terms(row);
        return {
          serviceId: row.serviceId,
          bookingId: row.bookingId,
          title: row.title,
          propertyName: terms.propertyName,
          checkIn: terms.checkIn,
          checkOut: terms.checkOut,
          guests: terms.guests,
          paymentStatus: row.paymentStatus,
          serviceStatus: row.serviceStatus,
          bookedAt: row.bookedAt,
          queueStatus: queueStatus(row.reservation),
        };
      }),
    };
  }

  async detail(actor: AuthPrincipal, serviceId: string) {
    assertRole(actor, STAFF);
    const stay = await this.loadStay(this.db, serviceId);
    const reservation = await this.loadReservation(this.db, serviceId);
    return this.view(this.db, stay, reservation);
  }

  /** Records or updates the reservation staff made outside HELM. A confirmed reservation is never changed. */
  async record(actor: AuthPrincipal, serviceId: string, input: RecordManualReservation) {
    assertRole(actor, STAFF);
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const stay = await this.lockStay(tx, serviceId);
      const before = await this.loadReservation(tx, serviceId, true);
      if (before?.status === 'confirmed') throw AppException.conflict('This hotel reservation is already confirmed');
      if (stay.serviceStatus === 'confirmed') throw AppException.conflict('This stay is already confirmed');
      const replaced = before ? null : await this.latestCancelled(tx, serviceId);
      const terms = this.terms(stay);
      const changes = materialChanges(terms, input);
      const version = termsVersion(input, changes);
      const values = sql`
        ${input.bookingChannel}, ${input.supplierCostMinor}, ${input.supplierCurrency},
        ${input.confirmationReference ?? null}, ${input.internalNotes ?? null}, ${input.propertyMatches},
        ${input.propertyMatches ? null : input.bookedPropertyName ?? null},
        ${input.checkInAt}, ${input.checkOutAt}, ${input.adults}, ${input.children}, ${input.room ?? null},
        ${input.meals ?? null}, ${input.cancellationTerms ?? null}, ${input.travelerPriceIncreaseMinor},
        ${input.otherMaterialChange ?? null}, ${JSON.stringify(changes)}::jsonb, ${version}
      `;
      await mapWriteErrors(() => before
        ? tx.execute(sql`
            update bookings.manual_stay_reservations set
              (booking_channel, supplier_cost_minor, supplier_currency, confirmation_reference, internal_notes,
               booked_property_matches, booked_property_name, booked_check_in_at, booked_check_out_at, booked_adults,
               booked_children, booked_room, booked_meals, booked_cancellation_terms, traveler_price_increase_minor,
               other_material_change, material_changes, terms_version) = (${values}),
              traveler_accepted_version = case when terms_version = ${version} then traveler_accepted_version end,
              traveler_accepted_at = case when terms_version = ${version} then traveler_accepted_at end,
              traveler_accepted_by = case when terms_version = ${version} then traveler_accepted_by end,
              updated_by = ${actor.userId}::uuid, updated_at = clock_timestamp()
            where id = ${before.id}::uuid and status = 'open'`)
        : tx.execute(sql`
            insert into bookings.manual_stay_reservations (
              booking_id, service_id, booking_channel, supplier_cost_minor, supplier_currency, confirmation_reference,
              internal_notes, booked_property_matches, booked_property_name, booked_check_in_at, booked_check_out_at,
              booked_adults, booked_children, booked_room, booked_meals, booked_cancellation_terms,
              traveler_price_increase_minor, other_material_change, material_changes, terms_version,
              replaces_reservation_id, recorded_by, updated_by
            ) values (
              ${stay.bookingId}::uuid, ${serviceId}::uuid, ${values}, ${replaced?.id ?? null}::uuid,
              ${actor.userId}::uuid, ${actor.userId}::uuid
            )`));
      const after = (await this.loadReservation(tx, serviceId))!;
      await this.audit.record({
        actorUserId: actor.userId,
        action: `bookings.manual_stay_reservation.${before ? 'updated' : 'recorded'}`,
        entityType: 'manual_stay_reservation',
        entityId: after.id,
        before: before ?? undefined,
        after,
      }, tx);
      return this.view(tx, stay, after);
    });
  }

  /** Stores a validated PDF voucher privately on the stay. A failed upload leaves the previous voucher in place. */
  async uploadVoucher(
    actor: AuthPrincipal,
    serviceId: string,
    file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  ) {
    assertRole(actor, STAFF);
    const problem = voucherProblem(file, BOOKING_DOCUMENT_MAX_BYTES);
    if (problem) throw AppException.validation(problem);
    const storage = this.storage;
    if (!storage) throw AppException.validation('Bookings storage is not configured');
    const fileName = (file.originalname || 'voucher.pdf').slice(0, 200);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const stay = await this.lockStay(tx, serviceId);
      const reservation = await this.loadReservation(tx, serviceId, true);
      if (!reservation) throw AppException.conflict('Record the hotel reservation before attaching its voucher');
      const path = `${stay.bookingId}/${serviceId}/${randomUUID()}`;
      await storage.uploadPrivateObject({
        bucket: BOOKING_DOCUMENTS_BUCKET, path, body: file.buffer, contentType: 'application/pdf', upsert: false,
      });
      await tx.execute(sql`
        update bookings.demo_booking_services
        set document_bucket = ${BOOKING_DOCUMENTS_BUCKET}, document_path = ${path}, document_file_name = ${fileName},
            document_content_type = 'application/pdf', document_byte_size = ${file.size}, updated_at = clock_timestamp()
        where id = ${serviceId}::uuid
      `);
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'bookings.manual_stay_reservation.voucher_attached',
        entityType: 'manual_stay_reservation',
        entityId: reservation.id,
        before: stay.documentPath ? { fileName: stay.documentFileName, byteSize: stay.documentByteSize } : undefined,
        after: { fileName, byteSize: file.size, sha256 },
      }, tx);
      if (stay.documentBucket && stay.documentPath) {
        await storage.removeObject(stay.documentBucket, stay.documentPath).catch(() => undefined);
      }
      const updated = await this.loadStay(tx, serviceId);
      return this.view(tx, updated, reservation);
    });
  }

  /** Confirms the stay from its recorded reservation. Repeating it after success changes nothing. */
  async confirm(actor: AuthPrincipal, serviceId: string) {
    assertRole(actor, STAFF);
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const stay = await this.lockStay(tx, serviceId);
      const reservation = await this.loadReservation(tx, serviceId, true);
      if (!reservation) throw AppException.conflict('Record the hotel reservation before confirming this stay');
      if (reservation.status === 'confirmed') {
        if (stay.serviceStatus !== 'confirmed') {
          throw AppException.conflict('This hotel reservation was confirmed and the stay changed afterwards');
        }
        return { ...(await this.view(tx, stay, reservation)), replayed: true };
      }
      if (stay.serviceStatus === 'confirmed') throw AppException.conflict('This stay is already confirmed');
      const blockers = confirmBlockers(reservation);
      if (blockers.length > 0) throw AppException.conflict(blockers[0]!);
      const terms = this.terms(stay);
      await mapWriteErrors(async () => {
        await tx.execute(sql`
          update bookings.manual_stay_reservations
          set status = 'confirmed', confirmed_at = clock_timestamp(), confirmed_by = ${actor.userId}::uuid,
              updated_by = ${actor.userId}::uuid, updated_at = clock_timestamp()
          where id = ${reservation.id}::uuid and status = 'open'
        `);
        const details = {
          property: (reservation.propertyMatches ? terms.propertyName : reservation.propertyName ?? terms.propertyName)
            .slice(0, 200),
          room: reservation.room ?? ROOM_ASSIGNED_BY_HOTEL,
          checkInAt: reservation.checkInAt,
          checkOutAt: reservation.checkOutAt,
          reservationReference: reservation.confirmationReference!,
        };
        await tx.execute(sql`
          update bookings.demo_booking_services
          set status = 'confirmed', details = ${JSON.stringify(details)}::jsonb, attention_note = null,
              confirmed_at = clock_timestamp(), confirmed_by = ${actor.userId}::uuid, updated_at = clock_timestamp()
          where id = ${serviceId}::uuid
        `);
      });
      const after = (await this.loadReservation(tx, serviceId))!;
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'bookings.manual_stay_reservation.confirmed',
        entityType: 'manual_stay_reservation',
        entityId: after.id,
        before: reservation,
        after,
      }, tx);
      return { ...(await this.view(tx, await this.loadStay(tx, serviceId), after)), replayed: false };
    });
  }

  /**
   * Cancels a confirmed stay so staff can book a replacement. The confirmed reservation, its voucher, and its history
   * stay intact; the stay returns to the queue and the traveler can no longer open the cancelled voucher.
   */
  async cancel(actor: AuthPrincipal, serviceId: string, input: CancelManualStay) {
    assertRole(actor, STAFF);
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const stay = await this.lockStay(tx, serviceId);
      const reservation = await this.loadReservation(tx, serviceId, true);
      if (reservation?.status !== 'confirmed' || stay.serviceStatus !== 'confirmed') {
        throw AppException.conflict('Only a confirmed hotel stay can be cancelled');
      }
      await mapWriteErrors(async () => {
        await tx.execute(sql`
          update bookings.manual_stay_reservations
          set status = 'cancelled', cancelled_at = clock_timestamp(), cancelled_by = ${actor.userId}::uuid,
              cancellation_reason = ${input.reason},
              cancelled_document_bucket = ${stay.documentBucket}, cancelled_document_path = ${stay.documentPath},
              cancelled_document_file_name = ${stay.documentFileName},
              cancelled_document_content_type = ${stay.documentContentType},
              cancelled_document_byte_size = ${stay.documentByteSize},
              updated_by = ${actor.userId}::uuid, updated_at = clock_timestamp()
          where id = ${reservation.id}::uuid and status = 'confirmed'
        `);
        await tx.execute(sql`
          update bookings.demo_booking_services
          set status = 'needs_attention', details = '{}'::jsonb, attention_note = ${STAY_CANCELLED_NOTE},
              confirmed_at = null, confirmed_by = null,
              document_bucket = null, document_path = null, document_file_name = null,
              document_content_type = null, document_byte_size = null, updated_at = clock_timestamp()
          where id = ${serviceId}::uuid
        `);
      });
      const after = (await this.loadCancelled(tx, reservation.id))!;
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'bookings.manual_stay_reservation.cancelled',
        entityType: 'manual_stay_reservation',
        entityId: reservation.id,
        before: reservation,
        after,
      }, tx);
      return this.view(tx, await this.loadStay(tx, serviceId), null);
    });
  }

  /** What changed from the traveler's accepted stay, without cost, channel, or notes. */
  async travelerChange(userId: string, bookingId: string, serviceId: string) {
    const stay = await this.loadStay(this.db, serviceId);
    if (stay.bookingId !== bookingId || stay.userId !== userId) throw AppException.notFound('Demo booking service not found');
    return travelerChangeView(stay, await this.loadReservation(this.db, serviceId));
  }

  /** Records the traveler's acceptance of one exact version of the changed terms. */
  async acceptTravelerChange(userId: string, bookingId: string, serviceId: string, version: string) {
    return this.db.transaction(async (tx) => {
      const stay = await this.loadStay(tx, serviceId);
      if (stay.bookingId !== bookingId || stay.userId !== userId) {
        throw AppException.notFound('Demo booking service not found');
      }
      const reservation = await this.loadReservation(tx, serviceId, true);
      if (!reservation || reservation.status !== 'open' || reservation.materialChanges.length === 0) {
        throw AppException.conflict('There are no hotel changes waiting for your acceptance');
      }
      if (reservation.termsVersion !== version) {
        throw AppException.conflict('The hotel changes were updated. Review them again before accepting');
      }
      if (reservation.travelerAcceptedVersion !== version) {
        await tx.execute(sql`
          update bookings.manual_stay_reservations
          set traveler_accepted_version = ${version}, traveler_accepted_at = clock_timestamp(),
              traveler_accepted_by = ${userId}::uuid, updated_at = clock_timestamp()
          where id = ${reservation.id}::uuid and status = 'open'
        `);
        await this.audit.record({
          actorUserId: userId,
          action: 'bookings.manual_stay_reservation.traveler_accepted',
          entityType: 'manual_stay_reservation',
          entityId: reservation.id,
          after: { termsVersion: version, materialChanges: reservation.materialChanges },
        }, tx);
      }
      return travelerChangeView(stay, await this.loadReservation(tx, serviceId));
    });
  }

  private terms(stay: StayRow): AcceptedStayTerms {
    return acceptedStayTerms({
      constraints: stay.constraints ?? {},
      serviceKey: stay.serviceKey,
      serviceLabel: typeof stay.details?.label === 'string' ? stay.details.label : null,
      currency: stay.currency,
      totalMinor: stay.totalMinor,
    });
  }

  private async view(tx: Tx, stay: StayRow, reservation: ReservationRow | null) {
    const terms = this.terms(stay);
    const scheduled = reservation
      ? await tx.execute<ScheduledService>(sql`
          select kind, service_key as "serviceKey", details
          from bookings.demo_booking_services
          where booking_id = ${stay.bookingId}::uuid and kind <> 'stay' and status = 'confirmed'
          order by created_at, id
        `)
      : [];
    const acceptedStayCost = await this.acceptedStayCost(tx, stay);
    return {
      serviceId: stay.serviceId,
      bookingId: stay.bookingId,
      title: stay.title,
      bookingKind: stay.bookingKind,
      paymentStatus: stay.paymentStatus,
      serviceStatus: stay.serviceStatus,
      bookedAt: stay.bookedAt,
      acceptedTerms: terms,
      acceptedStayCost,
      reservation: reservation ? this.reservationView(reservation, acceptedStayCost) : null,
      cancelledReservations: (await this.loadCancelledHistory(tx, stay.serviceId))
        .map((row) => this.reservationView(row, acceptedStayCost)),
      canCancel: stay.serviceStatus === 'confirmed' && reservation?.status === 'confirmed',
      voucher: {
        available: Boolean(stay.documentPath),
        fileName: stay.documentFileName,
        contentType: stay.documentContentType,
        byteSize: stay.documentByteSize,
      },
      queueStatus: reservation?.status === 'confirmed' ? null : queueStatus(reservation),
      canConfirm: stay.serviceStatus !== 'confirmed' && reservation?.status === 'open'
        && confirmBlockers(reservation).length === 0,
      blockers: reservation ? (reservation.status === 'open' ? confirmBlockers(reservation) : [])
        : ['Record the hotel reservation before confirming this stay'],
      scheduleConflicts: reservation ? scheduleConflicts(reservation, [...scheduled], BALI_TIME) : [],
    };
  }

  private async lockStay(tx: Tx, serviceId: string): Promise<StayRow> {
    const bookings = await tx.execute<{ bookingId: string }>(sql`
      select b.id::text as "bookingId"
      from bookings.demo_booking_services s
      join bookings.demo_trip_bookings b on b.id = s.booking_id
      where s.id = ${serviceId}::uuid and ${isManualStay}
    `);
    if (!bookings[0]) throw AppException.notFound('Hotel booking not found');
    await tx.execute(sql`
      select 1 from bookings.demo_trip_bookings where id = ${bookings[0].bookingId}::uuid for update
    `);
    const rows = await tx.execute<StayRow>(sql`
      select ${stayColumns}
      from bookings.demo_booking_services s
      join bookings.demo_trip_bookings b on b.id = s.booking_id
      where s.id = ${serviceId}::uuid and ${isManualStay}
      for update of s
    `);
    if (!rows[0]) throw AppException.notFound('Hotel booking not found');
    return rows[0];
  }

  private async loadStay(tx: Tx, serviceId: string): Promise<StayRow> {
    const rows = await tx.execute<StayRow>(sql`
      select ${stayColumns}
      from bookings.demo_booking_services s
      join bookings.demo_trip_bookings b on b.id = s.booking_id
      where s.id = ${serviceId}::uuid and ${isManualStay}
    `);
    if (!rows[0]) throw AppException.notFound('Hotel booking not found');
    return rows[0];
  }

  private async acceptedStayCost(
    tx: Tx,
    stay: StayRow,
  ): Promise<{ currency: string; totalMinor: number } | null> {
    const staffIssued = stay.constraints?.staffIssuedStayQuote === true
      || stay.constraints?.kind === STAFF_ISSUED_STAY_QUOTE_KIND;
    if (staffIssued) {
      const draftId = typeof stay.constraints.draftId === 'string' ? stay.constraints.draftId : null;
      if (!draftId) return null;
      const rows = await tx.execute<{ totalMinor: number | null; currency: string | null }>(sql`
        select internal_cost_minor::float8 as "totalMinor",
          internal_cost_currency::text as currency
        from bookings.staff_stay_quotes
        where draft_id = ${draftId}::uuid
        order by revision desc
        limit 1
      `);
      return typeof rows[0]?.totalMinor === 'number' && typeof rows[0].currency === 'string'
        ? { currency: rows[0].currency, totalMinor: rows[0].totalMinor }
        : null;
    }
    const unitId = stay.serviceKey?.startsWith('bali-stay-') ? stay.serviceKey.slice('bali-stay-'.length) : null;
    const lines = Array.isArray(stay.quote?.lineItems) ? stay.quote.lineItems as Json[] : [];
    const stayLine = lines.find((line) => unitId && line.key === `stay:${unitId}`)
      ?? lines.find((line) => typeof line.key === 'string' && line.key.startsWith('stay:'));
    const quoteCurrency = typeof stay.quote?.currency === 'string' ? stay.quote.currency : stay.currency;
    return typeof stayLine?.totalMinor === 'number'
      ? { currency: quoteCurrency, totalMinor: stayLine.totalMinor }
      : null;
  }

  private reservationView(
    reservation: ReservationRow,
    acceptedStayCost: { currency: string; totalMinor: number } | null,
  ) {
    return {
      ...reservation,
      internalCostDifferenceMinor: acceptedStayCost && acceptedStayCost.currency === reservation.supplierCurrency
        ? reservation.supplierCostMinor - acceptedStayCost.totalMinor
        : null,
    };
  }

  private async loadReservation(tx: Tx, serviceId: string, lock = false): Promise<ReservationRow | null> {
    const rows = await tx.execute<ReservationRow>(sql`
      select ${reservationColumns}
      from bookings.manual_stay_reservations r
      where r.service_id = ${serviceId}::uuid and ${liveReservation}
      ${lock ? sql`for update` : sql``}
    `);
    return rows[0] ?? null;
  }

  private async latestCancelled(tx: Tx, serviceId: string): Promise<{ id: string } | null> {
    const rows = await tx.execute<{ id: string }>(sql`
      select id::text as id from bookings.manual_stay_reservations
      where service_id = ${serviceId}::uuid and status = 'cancelled'
      order by cancelled_at desc, id desc
      limit 1
    `);
    return rows[0] ?? null;
  }

  private async loadCancelled(tx: Tx, id: string): Promise<ReservationRow | null> {
    const rows = await tx.execute<ReservationRow>(sql`
      select ${reservationColumns}
      from bookings.manual_stay_reservations r
      where r.id = ${id}::uuid
    `);
    return rows[0] ?? null;
  }

  private async loadCancelledHistory(tx: Tx, serviceId: string): Promise<ReservationRow[]> {
    return tx.execute<ReservationRow>(sql`
      select ${reservationColumns}
      from bookings.manual_stay_reservations r
      where r.service_id = ${serviceId}::uuid and r.status = 'cancelled'
      order by r.cancelled_at, r.id
    `);
  }
}

function needsAcceptance(reservation: ReservationRow): boolean {
  return reservation.materialChanges.length > 0 && reservation.travelerAcceptedVersion !== reservation.termsVersion;
}

function confirmBlockers(reservation: ReservationRow): string[] {
  const blockers: string[] = [];
  if (reservation.travelerPriceIncreaseMinor > 0) blockers.push(PRICE_INCREASE_BLOCKER);
  if (!reservation.confirmationReference) blockers.push('A confirmation reference is required to confirm this stay');
  if (needsAcceptance(reservation)) {
    blockers.push('The traveler must accept the changed hotel terms before this stay is confirmed');
  }
  return blockers;
}

function queueStatus(reservation: ReservationRow | null): HotelQueueStatus {
  if (!reservation) return 'awaiting_hotel_booking';
  if (reservation.travelerPriceIncreaseMinor > 0) return 'blocked_price_increase';
  if (needsAcceptance(reservation)) return 'awaiting_traveler_acceptance';
  if (!reservation.confirmationReference) return 'awaiting_confirmation_reference';
  return 'ready_to_confirm';
}

function travelerChangeView(stay: StayRow, reservation: ReservationRow | null) {
  if (!reservation || reservation.status !== 'open' || reservation.materialChanges.length === 0) {
    return { status: 'none' as const, version: null, changes: [], bookedTerms: null, newTotal: null };
  }
  return {
    status: needsAcceptance(reservation) ? 'awaiting_acceptance' as const : 'accepted' as const,
    version: reservation.termsVersion,
    changes: reservation.materialChanges,
    bookedTerms: {
      room: reservation.room,
      meals: reservation.meals,
      cancellationTerms: reservation.cancellationTerms,
    },
    newTotal: reservation.travelerPriceIncreaseMinor > 0
      ? { currency: stay.currency, totalMinor: stay.totalMinor + reservation.travelerPriceIncreaseMinor }
      : null,
  };
}

async function mapWriteErrors<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    const fields = postgresErrorFields(err);
    if (fields?.pgCode === '23505' || fields?.pgCode === '23514' || fields?.pgCode === '25006') {
      throw AppException.conflict(`Hotel reservation refused: ${fields.pgMessage ?? fields.pgConstraint ?? fields.pgCode}`);
    }
    throw err;
  }
}

function assertRole(actor: AuthPrincipal, roles: readonly string[]) {
  if (actor.rolesSource !== 'database' || !actor.roles.some((role) => roles.includes(role))) {
    throw forbidden();
  }
}

/** Rechecks an unrevoked role grant inside the write transaction and holds it until commit. */
async function assertCurrentRole(tx: Tx, actor: AuthPrincipal, roles: readonly string[]) {
  const rows = await tx.execute(sql`
    select 1 from identity.user_roles
    where user_id = ${actor.userId}::uuid and revoked_at is null
      and role::text in (select value from jsonb_array_elements_text(${JSON.stringify(roles)}::jsonb))
    for share
  `);
  if (rows.length === 0) throw forbidden();
}

function forbidden() {
  return AppException.forbidden('Staff authorization required');
}
