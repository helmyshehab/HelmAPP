import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import { postgresErrorFields } from '../../common/errors/postgres-error';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';
import { APP_ENV, type AppEnv } from '../../infrastructure/config/env';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { PAYMENT_PORT, type PaymentPort, type RefundResult } from '../../infrastructure/ports/payment.port';
import { AuditService } from '../audit/audit.service';

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ADMINS = ['administrator', 'super-administrator'] as const;

type Tx = Pick<DrizzleClient, 'execute'>;

export type PaymentRefund = {
  id: string;
  bookingId: string;
  paymentIntentId: string;
  amountMinor: number;
  currency: string;
  clientRequestKey: string;
  provider: string;
  mock: boolean;
  reason: string;
  status: 'requested' | 'succeeded' | 'failed';
  providerRefundRef: string | null;
  succeededAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  requestedAt: string;
  requestedBy: string;
};

const columns = sql`
  id::text, booking_id::text as "bookingId", payment_intent_id::text as "paymentIntentId", amount_minor::float8 as "amountMinor", currency::text,
  client_request_key as "clientRequestKey", provider, mock, reason, status, provider_refund_ref as "providerRefundRef",
  succeeded_at::text as "succeededAt", failed_at::text as "failedAt", failure_reason as "failureReason",
  requested_at::text as "requestedAt", requested_by::text as "requestedBy"
`;

/**
 * Refunds travelers through the payment port. Only administrators request refunds, and only on mock-payment bookings
 * while the mock provider is configured. Each refund is keyed by the client's request key and sent to the provider
 * with a stored key derived from the refund, outside database transactions, so a retry after an unknown answer
 * reaches the same provider refund. Each refund returns part of one succeeded charge of the booking; requested and
 * succeeded refunds together never exceed that charge or the booking's amount paid. Supplier
 * cancellation penalties are not traveler refunds, and no refund is started when a supplier booking is cancelled.
 */
@Injectable()
export class PaymentRefundsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PAYMENT_PORT) private readonly payments: PaymentPort,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** Records (or returns) the refund for this request key, then asks the provider while it is still open. */
  async request(
    actor: AuthPrincipal,
    input: { bookingId: string; paymentIntentId: string; amountMinor: number; reason: string; clientRequestKey: string },
  ) {
    assertRole(actor, ADMINS);
    const { row, created } = await this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, ADMINS);
      const booking = await this.lockBooking(tx, input.bookingId);
      const [existing] = await tx.execute<PaymentRefund>(sql`
        select ${columns} from bookings.payment_refunds
        where booking_id = ${input.bookingId}::uuid and client_request_key = ${input.clientRequestKey}`);
      if (existing) {
        if (existing.amountMinor !== input.amountMinor || existing.reason !== input.reason
            || existing.paymentIntentId !== input.paymentIntentId) {
          throw AppException.conflict('This refund key was already used for a different refund');
        }
        return { row: existing, created: false };
      }
      const sandbox = this.sandboxRefunds();
      if ((!sandbox && (!booking.mockPayment || this.env.PAYMENT_PROVIDER !== 'mock')) || !this.payments.refund) {
        throw AppException.conflict('Refunds run only on mock-payment bookings with the mock payment provider');
      }
      if (sandbox && booking.mockPayment) {
        throw AppException.conflict('Paymob sandbox refunds run only on sandbox charges');
      }
      const [charge] = await tx.execute<{ amountMinor: number; currency: string; reservedMinor: number; mock: boolean; provider: string }>(sql`
        select pi.amount_minor::float8 as "amountMinor", pi.currency, pi.mock, pi.provider,
          (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
            where r.payment_intent_id = pi.id and r.status <> 'failed')::float8 as "reservedMinor"
        from bookings.payment_intents pi
        where pi.id = ${input.paymentIntentId}::uuid and pi.booking_id = ${input.bookingId}::uuid
          and pi.status = 'succeeded'`);
      if (!charge || (sandbox ? charge.mock || charge.provider !== 'paymob_sandbox' : !charge.mock)) {
        throw AppException.conflict('A refund must return a succeeded mock charge of this booking');
      }
      const available = Math.min(booking.amountPaidMinor - booking.reservedMinor, charge.amountMinor - charge.reservedMinor);
      if (input.amountMinor > available) {
        throw AppException.conflict(available > 0
          ? `This refund is more than the ${available} ${charge.currency} minor units still refundable from this charge`
          : 'Nothing paid by this charge is left to refund');
      }
      const [inserted] = await mapWriteErrors(() => tx.execute<{ id: string }>(sql`
        insert into bookings.payment_refunds (
          booking_id, payment_intent_id, amount_minor, currency, client_request_key, provider, mock, reason, requested_by
        ) values (
          ${input.bookingId}::uuid, ${input.paymentIntentId}::uuid, ${input.amountMinor}, ${charge.currency},
          ${input.clientRequestKey}, ${this.payments.provider ?? 'mock'}, ${!this.sandboxRefunds()}, ${input.reason}, ${actor.userId}::uuid
        )
        returning id::text`));
      const row = (await this.load(tx, inserted!.id))!;
      await this.record(tx, actor, 'request', null, row);
      return { row, created: true };
    });
    const refund = row.status === 'requested' ? await this.send(actor, row) : row;
    return { refund, created };
  }

  /** Retries an open refund with its stored provider key; settled refunds are returned unchanged. */
  async retry(actor: AuthPrincipal, refundId: string) {
    assertRole(actor, ADMINS);
    const row = await this.load(this.db, refundId);
    if (!row) throw AppException.notFound('Refund not found');
    return row.status === 'requested' ? this.send(actor, row) : row;
  }

  async list(actor: AuthPrincipal, bookingId: string) {
    assertRole(actor, STAFF);
    const [booking] = await this.db.execute<{
      currency: string; amountPaidMinor: number; amountRefundedMinor: number; pendingRefundMinor: number;
    }>(sql`
      select b.currency, b.amount_paid_minor::float8 as "amountPaidMinor",
        b.amount_refunded_minor::float8 as "amountRefundedMinor",
        (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
          where r.booking_id = b.id and r.status = 'requested')::float8 as "pendingRefundMinor"
      from bookings.demo_trip_bookings b where b.id = ${bookingId}::uuid`);
    if (!booking) throw AppException.notFound('Booking not found');
    const charges = await this.db.execute<{
      id: string; purpose: string; amountMinor: number; currency: string; refundedMinor: number; pendingRefundMinor: number;
    }>(sql`
      select pi.id::text, pi.purpose, pi.amount_minor::float8 as "amountMinor", pi.currency,
        (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
          where r.payment_intent_id = pi.id and r.status = 'succeeded')::float8 as "refundedMinor",
        (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
          where r.payment_intent_id = pi.id and r.status = 'requested')::float8 as "pendingRefundMinor"
      from bookings.payment_intents pi
      where pi.booking_id = ${bookingId}::uuid and pi.status = 'succeeded' order by pi.created_at, pi.id`);
    const refunds = await this.db.execute<PaymentRefund>(sql`
      select ${columns} from bookings.payment_refunds where booking_id = ${bookingId}::uuid order by requested_at, id`);
    return { ...booking, charges: [...charges], refunds: [...refunds] };
  }

  private sandboxRefunds(): boolean {
    return this.env.NODE_ENV === 'test' && this.env.PAYMENT_PROVIDER === 'paymob_sandbox';
  }

  private async send(actor: AuthPrincipal, open: PaymentRefund): Promise<PaymentRefund> {
    const [charge] = await this.db.execute<{
      sessionId: string | null; transactionId: string | null; merchantReference: string | null;
    }>(sql`
      select provider_session_id as "sessionId", provider_transaction_id as "transactionId",
             merchant_reference as "merchantReference"
      from bookings.payment_intents where id = ${open.paymentIntentId}::uuid`);
    if (this.sandboxRefunds()) {
      const reconciled = await this.reconcileSandboxRefund(open, charge);
      if (reconciled) return this.finishRefund(actor, open, reconciled);
    }
    let outcome: RefundResult;
    try {
      outcome = await this.payments.refund!({
        idempotencyKey: providerKey(open.id), bookingId: open.bookingId, providerSessionId: charge?.sessionId ?? null,
        providerTransactionId: charge?.transactionId ?? null, merchantReference: charge?.merchantReference ?? null,
        amountMinor: open.amountMinor, currency: open.currency,
      });
    } catch {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE, code: 'NOT_READY', title: 'Payment provider unavailable',
        detail: this.sandboxRefunds()
          ? 'The payment provider did not answer. The refund stays open; reconcile it with Paymob before retrying.'
          : 'The payment provider did not answer. The refund stays open and counts against the amount paid; '
            + 'retry it to reach the same provider refund.',
      });
    }
    return this.finishRefund(actor, open, outcome);
  }

  /** Paymob does not document refund retries as idempotent, so an unknown outcome is inquired before another refund call. */
  private async reconcileSandboxRefund(
    open: PaymentRefund,
    charge: { transactionId: string | null; merchantReference: string | null; sessionId: string | null } | undefined,
  ): Promise<RefundResult | null> {
    if (!this.payments.lookupPayment || !charge?.merchantReference) {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE, code: 'NOT_READY', title: 'Payment provider unavailable',
        detail: 'The Paymob refund cannot be reconciled yet. The refund stays open.',
      });
    }
    let snapshot;
    try {
      snapshot = await this.payments.lookupPayment({
        merchantReference: charge.merchantReference,
        providerOrderId: charge.sessionId,
      });
    } catch {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE, code: 'NOT_READY', title: 'Payment provider unavailable',
        detail: 'The Paymob refund outcome is unknown. Reconcile it before retrying.',
      });
    }
    if (!snapshot || snapshot.currency !== open.currency) {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE, code: 'NOT_READY', title: 'Payment provider unavailable',
        detail: 'The Paymob refund outcome is unknown. Reconcile it before retrying.',
      });
    }
    const [prior] = await this.db.execute<{ succeededMinor: number }>(sql`
      select coalesce(sum(amount_minor), 0)::float8 as "succeededMinor"
      from bookings.payment_refunds
      where payment_intent_id = ${open.paymentIntentId}::uuid and status = 'succeeded' and id <> ${open.id}::uuid`);
    const expected = (prior?.succeededMinor ?? 0) + open.amountMinor;
    if (snapshot.refundedAmountMinor >= expected) {
      return { status: 'succeeded', providerRefundRef: `inquiry-${snapshot.transactionId ?? charge.transactionId}-${snapshot.refundedAmountMinor}` };
    }
    if (snapshot.refundedAmountMinor !== (prior?.succeededMinor ?? 0)) {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE, code: 'NOT_READY', title: 'Payment provider unavailable',
        detail: 'The Paymob refunded amount does not match the ledger. Reconcile it before retrying.',
      });
    }
    return null;
  }

  private async finishRefund(actor: AuthPrincipal, open: PaymentRefund, outcome: RefundResult): Promise<PaymentRefund> {
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, ADMINS);
      await this.lockBooking(tx, open.bookingId);
      const row = (await this.load(tx, open.id, true))!;
      if (row.status !== 'requested') {
        if (outcome.status === 'succeeded' && row.providerRefundRef && row.providerRefundRef !== outcome.providerRefundRef) {
          throw AppException.conflict('The payment provider returned a different refund for the same request');
        }
        return row;
      }
      await mapWriteErrors(() => tx.execute(outcome.status === 'succeeded'
        ? sql`update bookings.payment_refunds
            set status = 'succeeded', provider_refund_ref = ${outcome.providerRefundRef}, succeeded_at = now()
            where id = ${row.id}::uuid`
        : sql`update bookings.payment_refunds
            set status = 'failed', failed_at = now(), failure_reason = ${outcome.reason}
            where id = ${row.id}::uuid`));
      const after = (await this.load(tx, row.id))!;
      await this.record(tx, actor, outcome.status === 'succeeded' ? 'succeed' : 'fail', row, after);
      return after;
    });
  }

  /** Locks the booking, the same row refund inserts lock, and reads what is still refundable. */
  private async lockBooking(tx: Tx, bookingId: string) {
    const [booking] = await tx.execute<{
      currency: string; mockPayment: boolean; amountPaidMinor: number; reservedMinor: number;
    }>(sql`
      select b.currency, b.mock_payment as "mockPayment", b.amount_paid_minor::float8 as "amountPaidMinor",
        (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
          where r.booking_id = b.id and r.status <> 'failed')::float8 as "reservedMinor"
      from bookings.demo_trip_bookings b where b.id = ${bookingId}::uuid
      for update of b`);
    if (!booking) throw AppException.notFound('Booking not found');
    return booking;
  }

  private async load(tx: Tx, id: string, lock = false): Promise<PaymentRefund | null> {
    const [row] = await tx.execute<PaymentRefund>(sql`
      select ${columns} from bookings.payment_refunds where id = ${id}::uuid ${lock ? sql`for update` : sql``}`);
    return row ?? null;
  }

  private async record(tx: Tx, actor: AuthPrincipal, action: string, before: PaymentRefund | null, after: PaymentRefund) {
    await this.audit.record({
      actorUserId: actor.userId, action: `bookings.refund.${action}`, entityType: 'payment_refund', entityId: after.id,
      before: before ?? undefined, after, reason: action === 'request' ? after.reason : undefined,
    }, tx);
  }
}

function providerKey(refundId: string) {
  return `helm-rf-${refundId}`;
}

async function mapWriteErrors<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    const fields = postgresErrorFields(err);
    if (fields?.pgCode === '23505' || fields?.pgCode === '23514' || fields?.pgCode === '23503') {
      throw AppException.conflict(`Refund refused: ${fields.pgMessage ?? fields.pgConstraint ?? fields.pgCode}`);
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
