import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import { postgresErrorFields } from '../../common/errors/postgres-error';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';
import { APP_ENV, type AppEnv } from '../../infrastructure/config/env';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import {
  SUPPLIER_BOOKING_PORT,
  type SupplierBookingPort,
  type SupplierBookingResult,
} from '../../infrastructure/ports/supplier-booking.port';
import { AuditService } from '../audit/audit.service';
import {
  MOCK_UNIT_SUPPLIER,
  exactUnitQuoteDigest,
  exactUnitQuotePayload,
  type ExactUnitQuotePayload,
} from '../planner/domain/quotes/exact-unit-quote';

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ADMINS = ['administrator', 'super-administrator'] as const;
const CANCELLED_STAY_NOTE = 'This stay was cancelled with the hotel. HELM will contact you about next steps.';

type Tx = Pick<DrizzleClient, 'execute'>;

export type SupplierBookingStatus =
  | 'requested' | 'confirmed' | 'failed' | 'cancel_requested' | 'cancelled' | 'cancel_failed';

export type SupplierBooking = {
  id: string;
  bookingId: string;
  serviceId: string;
  attemptNo: number;
  supplier: string;
  agreementId: string;
  ratePlanMappingId: string;
  estimateSnapshotId: string;
  quoteSha256: string;
  supplierQuoteRef: string;
  checkIn: string;
  checkOut: string;
  currency: string;
  totalMinor: number;
  cancellationTerms: string;
  mock: boolean;
  status: SupplierBookingStatus;
  supplierBookingRef: string | null;
  confirmedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  cancelRequestedAt: string | null;
  cancellationReason: string | null;
  supplierCancellationRef: string | null;
  penaltyMinor: number | null;
  cancelledAt: string | null;
  cancelFailedAt: string | null;
  cancelFailureReason: string | null;
  createdAt: string;
  createdBy: string;
};

type Stored = SupplierBooking & {
  supplierId: string; quote: ExactUnitQuotePayload; requestKey: string; cancellationKey: string | null;
};

const columns = sql`
  sb.id::text, sb.booking_id::text as "bookingId", sb.service_id::text as "serviceId", sb.attempt_no as "attemptNo",
  s.code as supplier, sb.agreement_id::text as "agreementId", sb.rate_plan_mapping_id::text as "ratePlanMappingId",
  sb.estimate_snapshot_id::text as "estimateSnapshotId", sb.quote_sha256 as "quoteSha256",
  sb.supplier_quote_ref as "supplierQuoteRef", to_char(sb.check_in, 'YYYY-MM-DD') as "checkIn",
  to_char(sb.check_out, 'YYYY-MM-DD') as "checkOut", sb.currency::text, sb.total_minor::float8 as "totalMinor",
  sb.cancellation_terms as "cancellationTerms", sb.mock, sb.status, sb.supplier_booking_ref as "supplierBookingRef",
  sb.confirmed_at::text as "confirmedAt", sb.failed_at::text as "failedAt", sb.failure_reason as "failureReason",
  sb.cancel_requested_at::text as "cancelRequestedAt", sb.cancellation_reason as "cancellationReason",
  sb.supplier_cancellation_ref as "supplierCancellationRef", sb.penalty_minor::float8 as "penaltyMinor",
  sb.cancelled_at::text as "cancelledAt", sb.cancel_failed_at::text as "cancelFailedAt",
  sb.cancel_failure_reason as "cancelFailureReason", sb.created_at::text as "createdAt", sb.created_by::text as "createdBy",
  sb.supplier_id::text as "supplierId", sb.quote_json as quote, sb.request_idempotency_key as "requestKey",
  sb.cancellation_idempotency_key as "cancellationKey"
`;

/**
 * Books and cancels paid exact-unit stays with their supplier. A request binds one stay service to the booking's
 * frozen exact-unit quote, the verified rate-plan mapping that quote came through, and the verified agreement that
 * covers every night. Supplier calls run outside database transactions with a stored idempotency key, so a retry
 * after a lost answer reaches the same supplier booking or cancellation. Each state change rechecks the actor's role
 * and commits with one `ops.audit_events` row; a retry that changes nothing writes none. Mock supplier only.
 */
@Injectable()
export class SupplierBookingsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SUPPLIER_BOOKING_PORT) private readonly supplier: SupplierBookingPort,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** Requests (or returns) the live supplier booking for a stay service, then asks the supplier if still open. */
  async request(actor: AuthPrincipal, input: { serviceId: string; quoteSha256: string }) {
    assertRole(actor, STAFF);
    const { row, created } = await this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const service = await this.lockService(tx, input.serviceId);
      const [manualCancellation] = await tx.execute(sql`
        select 1 from bookings.demo_booking_services s where s.id = ${input.serviceId}::uuid and
          (s.replaces_thailand_stay_cancellation_id is not null or exists (
            select 1 from bookings.thailand_stay_cancellations c where c.service_id = s.id
          ))
      `);
      if (manualCancellation) throw AppException.conflict('Use the manual workflow for this Thailand stay');
      const live = await this.liveFor(tx, input.serviceId);
      if (live) {
        if (live.quoteSha256 !== input.quoteSha256) {
          throw AppException.conflict('This stay already has a supplier booking for a different quote');
        }
        return { row: live, created: false };
      }
      if (service.kind !== 'stay') throw AppException.conflict('Only stay services are booked with a supplier');
      if (service.paymentStatus !== 'deposit_paid' && service.paymentStatus !== 'paid_in_full') {
        throw AppException.conflict('The booking is not paid');
      }
      if (service.status !== 'pending' && service.status !== 'needs_attention') {
        throw AppException.conflict('This stay is already confirmed');
      }
      if (!service.mockPayment || this.env.PAYMENT_PROVIDER !== 'mock' || !this.supplier.mock) {
        throw AppException.conflict('Supplier bookings run only with mock payments and the mock supplier');
      }
      const evidence = await this.frozenQuote(tx, service.estimateSnapshotId, input.quoteSha256);
      if (typeof service.details.placeId === 'string' && service.details.placeId !== evidence.placeId) {
        throw AppException.conflict('The frozen quote is for a different property than this stay');
      }
      const quote = evidence.quote;
      if (quote.supplier !== MOCK_UNIT_SUPPLIER) {
        throw AppException.conflict('Only the mock supplier can be booked until a live supplier adapter is approved');
      }
      const supplierId = await this.verifiedMapping(tx, evidence);
      const agreementId = await this.agreementFor(tx, supplierId, quote.checkIn, quote.checkOut);
      const [attempt] = await tx.execute<{ next: number }>(sql`
        select coalesce(max(attempt_no), 0)::int + 1 as next from bookings.supplier_bookings
        where service_id = ${input.serviceId}::uuid`);
      const next = attempt!.next;
      const [inserted] = await mapWriteErrors(() => tx.execute<{ id: string }>(sql`
        insert into bookings.supplier_bookings (
          booking_id, service_id, attempt_no, supplier_id, agreement_id, rate_plan_mapping_id, estimate_snapshot_id,
          quote_json, quote_sha256, supplier_quote_ref, check_in, check_out, currency, total_minor, cancellation_terms,
          mock, request_idempotency_key, created_by
        ) values (
          ${service.bookingId}::uuid, ${input.serviceId}::uuid, ${next}, ${supplierId}::uuid, ${agreementId}::uuid,
          ${evidence.mappingIds.ratePlan}::uuid, ${service.estimateSnapshotId}::uuid, ${JSON.stringify(quote)}::jsonb,
          ${input.quoteSha256}, ${quote.supplierQuoteRef}, ${quote.checkIn}::date, ${quote.checkOut}::date,
          ${quote.currency}, ${quote.totalMinor}, ${quote.terms.cancellation}, true,
          ${`helm-sb-${input.serviceId}-${next}`}, ${actor.userId}::uuid
        )
        returning id::text`));
      const row = (await this.load(tx, inserted!.id))!;
      await this.record(tx, actor, 'request', null, row);
      return { row, created: true };
    });
    const supplierBooking = row.status === 'requested' ? await this.submitOpen(actor, row) : publicView(row);
    return { supplierBooking, created };
  }

  /** Retries an open request with its stored idempotency key; settled bookings are returned unchanged. */
  async submit(actor: AuthPrincipal, supplierBookingId: string) {
    assertRole(actor, STAFF);
    const row = await this.load(this.db, supplierBookingId);
    if (!row) throw AppException.notFound('Supplier booking not found');
    return row.status === 'requested' ? this.submitOpen(actor, row) : publicView(row);
  }

  /** Cancels a confirmed supplier booking, or retries an open or refused cancellation with the same key. */
  async cancel(actor: AuthPrincipal, supplierBookingId: string, reason: string) {
    assertRole(actor, ADMINS);
    const opened = await this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, ADMINS);
      const row = await this.lockRow(tx, supplierBookingId);
      if (row.status === 'cancelled' || row.status === 'cancel_requested') return row;
      if (row.status === 'confirmed') {
        await tx.execute(sql`
          update bookings.supplier_bookings
          set status = 'cancel_requested', cancellation_idempotency_key = ${`helm-sbc-${row.id}`},
              cancel_requested_at = now(), cancel_requested_by = ${actor.userId}::uuid, cancellation_reason = ${reason}
          where id = ${row.id}::uuid`);
      } else if (row.status === 'cancel_failed') {
        await tx.execute(sql`
          update bookings.supplier_bookings set status = 'cancel_requested' where id = ${row.id}::uuid`);
      } else {
        throw AppException.conflict(`This supplier booking is ${row.status} and cannot be cancelled`);
      }
      const after = (await this.load(tx, row.id))!;
      await this.record(tx, actor, row.status === 'confirmed' ? 'cancel_request' : 'cancel_retry', row, after, reason);
      return after;
    });
    if (opened.status !== 'cancel_requested') return publicView(opened);

    const outcome = await this.callSupplier(() => this.supplier.cancel({
      idempotencyKey: opened.cancellationKey!, supplier: opened.supplier, supplierBookingRef: opened.supplierBookingRef!,
    }));
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, ADMINS);
      const row = await this.lockRow(tx, supplierBookingId);
      if (row.status !== 'cancel_requested') return publicView(row);
      if (outcome.status === 'cancelled') {
        await tx.execute(sql`
          update bookings.supplier_bookings
          set status = 'cancelled', supplier_cancellation_ref = ${outcome.supplierCancellationRef},
              penalty_minor = ${outcome.penaltyMinor}, cancelled_at = now()
          where id = ${row.id}::uuid`);
        await tx.execute(sql`
          update bookings.demo_booking_services
          set status = 'needs_attention', attention_note = ${CANCELLED_STAY_NOTE}, confirmed_at = null,
              confirmed_by = null, updated_at = clock_timestamp()
          where id = ${row.serviceId}::uuid`);
      } else {
        await tx.execute(sql`
          update bookings.supplier_bookings
          set status = 'cancel_failed', cancel_failed_at = now(), cancel_failure_reason = ${outcome.reason}
          where id = ${row.id}::uuid`);
      }
      const after = (await this.load(tx, row.id))!;
      await this.record(tx, actor, outcome.status === 'cancelled' ? 'cancel' : 'cancel_fail', row, after);
      return publicView(after);
    });
  }

  async list(actor: AuthPrincipal, bookingId: string): Promise<SupplierBooking[]> {
    assertRole(actor, STAFF);
    const rows = await this.db.execute<Stored>(sql`
      select ${columns} from bookings.supplier_bookings sb join pricing.suppliers s on s.id = sb.supplier_id
      where sb.booking_id = ${bookingId}::uuid order by sb.created_at, sb.attempt_no`);
    return [...rows].map(publicView);
  }

  private async submitOpen(actor: AuthPrincipal, open: Stored): Promise<SupplierBooking> {
    const quote = open.quote;
    const covered = await this.db.transaction(async (tx) =>
      this.agreementFor(tx, open.supplierId, open.checkIn, open.checkOut).then(() => true, () => false));
    if (!covered) {
      // No new booking is sent, but an earlier call may have booked before its answer was lost.
      const earlier = await this.reconcile(open);
      if (!earlier) {
        throw AppException.conflict('No verified supplier agreement covers this stay any more, and the supplier could '
          + 'not say whether the earlier request was booked. It is left open for staff review; nothing was sent.');
      }
      return this.settleOpen(actor, open.id, earlier);
    }
    const outcome = await this.callSupplier(() => this.supplier.book({
      idempotencyKey: open.requestKey, supplier: open.supplier, supplierPropertyRef: quote.supplierPropertyRef,
      supplierUnitRef: quote.supplierUnitRef, supplierRatePlanRef: quote.supplierRatePlanRef,
      supplierQuoteRef: quote.supplierQuoteRef, checkIn: quote.checkIn, checkOut: quote.checkOut, adults: quote.adults,
      childAges: quote.childAges, currency: quote.currency, totalMinor: quote.totalMinor,
    }));
    return this.settleOpen(actor, open.id, outcome);
  }

  private async settleOpen(actor: AuthPrincipal, id: string, outcome: SupplierBookingResult): Promise<SupplierBooking> {
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const row = await this.lockRow(tx, id);
      if (row.status !== 'requested') {
        if (outcome.status === 'confirmed' && row.supplierBookingRef && row.supplierBookingRef !== outcome.supplierBookingRef) {
          throw AppException.conflict('The supplier returned a different booking reference for the same request');
        }
        return publicView(row);
      }
      await mapWriteErrors(() => tx.execute(outcome.status === 'confirmed'
        ? sql`update bookings.supplier_bookings
            set status = 'confirmed', supplier_booking_ref = ${outcome.supplierBookingRef}, confirmed_at = now()
            where id = ${row.id}::uuid`
        : sql`update bookings.supplier_bookings
            set status = 'failed', failed_at = now(), failure_reason = ${outcome.reason}
            where id = ${row.id}::uuid`));
      const after = (await this.load(tx, row.id))!;
      await this.record(tx, actor, outcome.status === 'confirmed' ? 'confirm' : 'fail', row, after);
      return publicView(after);
    });
  }

  /** The earlier request's outcome by its idempotency key, or null when the supplier cannot tell. */
  private async reconcile(open: Stored): Promise<SupplierBookingResult | null> {
    if (!this.supplier.lookupBooking) return null;
    try {
      const found = await this.supplier.lookupBooking({ idempotencyKey: open.requestKey, supplier: open.supplier });
      if (found.status !== 'not_found') return found;
      return {
        status: 'failed',
        reason: 'No verified supplier agreement covers this stay any more, and the supplier holds no booking for this '
          + 'request; nothing was sent',
      };
    } catch {
      return null;
    }
  }

  private async callSupplier<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE, code: 'NOT_READY', title: 'Supplier unavailable',
        detail: 'The supplier did not answer. The request is still open; retry it to reach the same supplier record.',
      });
    }
  }

  /** Locks the booking and then the service, in the same order as staff service updates. */
  private async lockService(tx: Tx, serviceId: string) {
    const [service] = await tx.execute<{
      bookingId: string; kind: string; status: string; details: Record<string, unknown>; paymentStatus: string;
      mockPayment: boolean; estimateSnapshotId: string | null;
    }>(sql`
      select b.id::text as "bookingId", s.kind, s.status, s.details, b.payment_status as "paymentStatus",
        b.mock_payment as "mockPayment", b.estimate_snapshot_id::text as "estimateSnapshotId"
      from bookings.demo_booking_services s join bookings.demo_trip_bookings b on b.id = s.booking_id
      where s.id = ${serviceId}::uuid
      for update of b, s`);
    if (!service) throw AppException.notFound('Booking service not found');
    return service;
  }

  private async lockRow(tx: Tx, supplierBookingId: string): Promise<Stored> {
    const [ids] = await tx.execute<{ serviceId: string }>(sql`
      select service_id::text as "serviceId" from bookings.supplier_bookings where id = ${supplierBookingId}::uuid`);
    if (!ids) throw AppException.notFound('Supplier booking not found');
    await this.lockService(tx, ids.serviceId);
    return (await this.load(tx, supplierBookingId, true))!;
  }

  private async liveFor(tx: Tx, serviceId: string): Promise<Stored | null> {
    const [row] = await tx.execute<Stored>(sql`
      select ${columns} from bookings.supplier_bookings sb join pricing.suppliers s on s.id = sb.supplier_id
      where sb.service_id = ${serviceId}::uuid and sb.status <> 'failed'`);
    return row ?? null;
  }

  private async load(tx: Tx, id: string, lock = false): Promise<Stored | null> {
    const [row] = await tx.execute<Stored>(sql`
      select ${columns} from bookings.supplier_bookings sb join pricing.suppliers s on s.id = sb.supplier_id
      where sb.id = ${id}::uuid ${lock ? sql`for update of sb` : sql``}`);
    return row ?? null;
  }

  /** The exact-unit stay frozen in the booking's estimate snapshot with this digest, rechecked against its payload. */
  private async frozenQuote(tx: Tx, snapshotId: string | null, quoteSha256: string) {
    if (!snapshotId) throw AppException.conflict('The booking has no frozen quote');
    const [snapshot] = await tx.execute<{ hotels: unknown }>(sql`
      select selected_inventory #> '{comboQuoteEvidence,hotels}' as hotels
      from pricing.estimate_snapshots where id = ${snapshotId}::uuid`);
    const hotels = Array.isArray(snapshot?.hotels) ? snapshot.hotels as Array<Record<string, any>> : [];
    const entry = hotels.find((hotel) => hotel?.basis === 'exact_unit' && hotel.quoteSha256 === quoteSha256);
    const quote = entry ? exactUnitQuotePayload.safeParse(entry.quote) : null;
    if (!entry || !quote?.success || exactUnitQuoteDigest(quote.data) !== quoteSha256
        || typeof entry.placeId !== 'string' || typeof entry.offerId !== 'string'
        || typeof entry.mappingIds?.ratePlan !== 'string') {
      throw AppException.conflict('This booking has no frozen exact-unit quote with that digest');
    }
    return {
      placeId: entry.placeId as string,
      offerId: entry.offerId as string,
      mappingIds: entry.mappingIds as { property: string; unit: string; ratePlan: string },
      quote: quote.data,
    };
  }

  /** The quote's mapping chain must still be verified for the quote's supplier refs; holds it until commit. */
  private async verifiedMapping(tx: Tx, evidence: Awaited<ReturnType<SupplierBookingsService['frozenQuote']>>) {
    const { quote, mappingIds } = evidence;
    const [mapping] = await tx.execute<{ supplierId: string }>(sql`
      select s.id::text as "supplierId"
      from pricing.supplier_inventory_mappings rm
      join pricing.supplier_inventory_mappings um on um.id = rm.parent_mapping_id
      join pricing.supplier_inventory_mappings pm on pm.id = um.parent_mapping_id
      join pricing.suppliers s on s.id = rm.supplier_id
      where rm.id = ${mappingIds.ratePlan}::uuid and um.id = ${mappingIds.unit}::uuid and pm.id = ${mappingIds.property}::uuid
        and rm.mapping_level = 'rate_plan' and um.mapping_level = 'unit' and pm.mapping_level = 'property'
        and rm.verification_status = 'verified' and um.verification_status = 'verified'
        and pm.verification_status = 'verified'
        and rm.offer_id = ${evidence.offerId}::uuid and s.code = ${quote.supplier}
        and pm.external_id = ${quote.supplierPropertyRef} and um.external_id = ${quote.supplierUnitRef}
        and rm.external_id = ${quote.supplierRatePlanRef}
      for share of rm, um, pm, s`);
    if (!mapping) throw AppException.conflict('The quote\'s supplier mapping is no longer verified');
    return mapping.supplierId;
  }

  /** The verified agreement covering check-in; every night must be covered. Holds the agreements until commit. */
  private async agreementFor(tx: Tx, supplierId: string, checkIn: string, checkOut: string) {
    const nights = [...await tx.execute<{ night: string; agreementId: string | null }>(sql`
      select to_char(d, 'YYYY-MM-DD') as night,
        (select a.agreement_id::text from pricing.supplier_authority_on(${supplierId}::uuid, 'accommodation', d::date) a)
          as "agreementId"
      from generate_series(${checkIn}::date, ${checkOut}::date - 1, interval '1 day') d
      order by d`)];
    const uncovered = nights.find((night) => !night.agreementId);
    if (uncovered || nights.length === 0) {
      throw AppException.conflict(`No verified supplier agreement covers the night of ${uncovered?.night ?? checkIn}`);
    }
    const agreementIds = [...new Set(nights.map((night) => night.agreementId!))];
    await tx.execute(sql`
      select 1 from pricing.supplier_agreements
      where id in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(agreementIds)}::jsonb))
      for share`);
    return nights[0]!.agreementId!;
  }

  private async record(
    tx: Tx, actor: AuthPrincipal, action: string, before: Stored | null, after: Stored, reason?: string,
  ) {
    await this.audit.record({
      actorUserId: actor.userId, action: `bookings.supplier_booking.${action}`, entityType: 'supplier_booking',
      entityId: after.id, before: before ? publicView(before) : undefined, after: publicView(after), reason,
    }, tx);
  }
}

function publicView(row: Stored): SupplierBooking {
  const {
    supplierId: _supplierId, quote: _quote, requestKey: _requestKey, cancellationKey: _cancellationKey, ...view
  } = row;
  return view;
}

async function mapWriteErrors<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    const fields = postgresErrorFields(err);
    if (fields?.pgCode === '23505' || fields?.pgCode === '23514' || fields?.pgCode === '23503') {
      throw AppException.conflict(`Supplier booking refused: ${fields.pgMessage ?? fields.pgConstraint ?? fields.pgCode}`);
    }
    throw err;
  }
}

function assertRole(actor: AuthPrincipal, roles: readonly string[]) {
  if (actor.rolesSource !== 'database' || !actor.roles.some((role) => roles.includes(role))) {
    throw forbidden(roles);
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
  if (rows.length === 0) throw forbidden(roles);
}

function forbidden(roles: readonly string[]) {
  return AppException.forbidden(
    roles.includes('operator') ? 'Staff authorization required' : 'Administrator authorization required',
  );
}
