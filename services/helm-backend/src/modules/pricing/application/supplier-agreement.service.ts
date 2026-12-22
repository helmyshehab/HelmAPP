import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { postgresErrorFields } from '../../../common/errors/postgres-error';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AuditService } from '../../audit/audit.service';
import { supplierAgreementInputSchema } from '../domain/supplier-agreement-input';

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ADMINS = ['administrator', 'super-administrator'] as const;

type Tx = Pick<DrizzleClient, 'execute'>;

export type SupplierAgreementStatus = 'claimed' | 'verified' | 'rejected' | 'revoked';

export type SupplierAgreement = {
  id: string;
  supplier: string;
  scope: 'accommodation';
  contractRef: string;
  sourceType: string;
  sourceRef: string;
  retrievedOn: string | null;
  merchantOfRecord: 'helm' | 'supplier';
  pricingModel: 'net' | 'commission';
  commissionPercent: string | null;
  pricingTerms: string | null;
  bookingChannel: 'api' | 'extranet' | 'email';
  effectiveFrom: string;
  effectiveUntil: string | null;
  supersedesAgreementId: string | null;
  status: SupplierAgreementStatus;
  verifiedAt: string | null;
  verifiedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  endedOn: string | null;
  endedByAgreementId: string | null;
  createdAt: string;
  createdBy: string | null;
};

export type SupplierAuthority =
  | {
    authorized: true;
    supplier: string;
    scope: 'accommodation';
    on: string;
    agreementId: string;
    merchantOfRecord: 'helm' | 'supplier';
    pricingModel: 'net' | 'commission';
    commissionPercent: string | null;
    bookingChannel: 'api' | 'extranet' | 'email';
    effectiveFrom: string;
    effectiveUntil: string | null;
  }
  | {
    authorized: false;
    supplier: string;
    scope: 'accommodation';
    on: string;
    reason: 'unknown_supplier' | 'inactive_supplier' | 'no_verified_agreement';
  };

const agreementColumns = sql`
  a.id::text, s.code as supplier, a.scope, a.contract_ref as "contractRef", a.source_type as "sourceType",
  a.source_ref as "sourceRef", to_char(a.retrieved_on, 'YYYY-MM-DD') as "retrievedOn",
  a.merchant_of_record as "merchantOfRecord", a.pricing_model as "pricingModel",
  a.commission_percent::text as "commissionPercent", a.pricing_terms as "pricingTerms",
  a.booking_channel as "bookingChannel", to_char(a.effective_from, 'YYYY-MM-DD') as "effectiveFrom",
  to_char(a.effective_until, 'YYYY-MM-DD') as "effectiveUntil", a.supersedes_agreement_id::text as "supersedesAgreementId",
  a.verification_status as status, a.verified_at::text as "verifiedAt", a.verified_by::text as "verifiedBy",
  a.rejected_at::text as "rejectedAt", a.rejection_reason as "rejectionReason", a.revoked_at::text as "revokedAt",
  a.revocation_reason as "revocationReason", to_char(a.ended_on, 'YYYY-MM-DD') as "endedOn",
  a.ended_by_agreement_id::text as "endedByAgreementId", a.created_at::text as "createdAt",
  a.created_by::text as "createdBy"
`;

/**
 * Verified supplier agreements: staff record what a supplier may sell, on which dates and commercial terms, and
 * administrators verify, reject, or revoke it. Each write rechecks the actor's role and commits with an
 * `ops.audit_events` row. `authorityOn` is the read path later supplier work must consult; nothing in checkout or
 * exact-unit binding calls it yet. Never calls a supplier and holds no credentials or contract documents.
 */
@Injectable()
export class SupplierAgreementService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async recordClaim(actor: AuthPrincipal, raw: unknown): Promise<SupplierAgreement> {
    assertRole(actor, STAFF);
    const parsed = supplierAgreementInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppException.validation(
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'agreement'}: ${issue.message}`).join('; '));
    }
    const input = parsed.data;
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const [supplier] = await tx.execute<{ id: string }>(sql`
        select id::text from pricing.suppliers where code = ${input.supplier}`);
      if (!supplier) throw AppException.notFound('Supplier not found');
      const [inserted] = await mapWriteErrors(() => tx.execute<{ id: string }>(sql`
        insert into pricing.supplier_agreements (
          supplier_id, scope, contract_ref, source_type, source_ref, retrieved_on, merchant_of_record, pricing_model,
          commission_percent, pricing_terms, booking_channel, effective_from, effective_until, supersedes_agreement_id,
          notes, created_by
        ) values (
          ${supplier.id}::uuid, ${input.scope}, ${input.contractRef}, ${input.source.type}, ${input.source.ref},
          ${input.source.retrievedOn ?? null}::date, ${input.merchantOfRecord}, ${input.pricingModel},
          ${input.commissionPercent ?? null}::numeric, ${input.pricingTerms ?? null}, ${input.bookingChannel},
          ${input.effectiveFrom}::date, ${input.effectiveUntil ?? null}::date, ${input.supersedesAgreementId ?? null}::uuid,
          ${input.notes ?? null}, ${actor.userId}::uuid
        )
        returning id::text`));
      const agreement = (await this.load(tx, inserted!.id))!;
      await this.audit.record({
        actorUserId: actor.userId, action: 'pricing.supplier_agreement.claim', entityType: 'supplier_agreement',
        entityId: agreement.id, after: agreement,
      }, tx);
      return agreement;
    });
  }

  /**
   * Verifies a claimed agreement in one transaction with the verified version it supersedes. A version starting on
   * or before the prior one replaces it, so the prior is revoked. A later-starting version ends the prior's coverage
   * the day before it starts, so authority has no gap; a prior that already ends earlier is left unchanged.
   */
  async verify(actor: AuthPrincipal, agreementId: string, input: { retrievedOn?: string } = {}) {
    assertRole(actor, ADMINS);
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, ADMINS);
      const before = await this.lockForTransition(tx, agreementId, 'claimed');
      let superseded: SupplierAgreement | null = null;
      if (before.supersedesAgreementId) {
        const prior = await this.load(tx, before.supersedesAgreementId, true);
        const priorLastDay = prior && [prior.effectiveUntil, prior.endedOn].filter((d): d is string => !!d).sort()[0];
        if (prior?.status === 'verified' && prior.effectiveFrom >= before.effectiveFrom) {
          await tx.execute(sql`
            update pricing.supplier_agreements
            set verification_status = 'revoked', revoked_at = now(), revoked_by = ${actor.userId}::uuid,
                revocation_reason = ${'Superseded by agreement ' + agreementId}
            where id = ${prior.id}::uuid`);
          superseded = (await this.load(tx, prior.id))!;
          await this.audit.record({
            actorUserId: actor.userId, action: 'pricing.supplier_agreement.revoke', entityType: 'supplier_agreement',
            entityId: prior.id, before: prior, after: superseded, reason: superseded.revocationReason ?? undefined,
          }, tx);
        } else if (prior?.status === 'verified' && (!priorLastDay || priorLastDay >= before.effectiveFrom)) {
          await tx.execute(sql`
            update pricing.supplier_agreements
            set ended_on = ${before.effectiveFrom}::date - 1, ended_at = now(), ended_by = ${actor.userId}::uuid,
                ended_by_agreement_id = ${agreementId}::uuid
            where id = ${prior.id}::uuid`);
          superseded = (await this.load(tx, prior.id))!;
          await this.audit.record({
            actorUserId: actor.userId, action: 'pricing.supplier_agreement.end', entityType: 'supplier_agreement',
            entityId: prior.id, before: prior, after: superseded,
            reason: `Superseded by agreement ${agreementId} from ${before.effectiveFrom}`,
          }, tx);
        }
      }
      await mapWriteErrors(() => tx.execute(sql`
        update pricing.supplier_agreements
        set verification_status = 'verified', verified_at = now(), verified_by = ${actor.userId}::uuid,
            retrieved_on = coalesce(retrieved_on, ${input.retrievedOn ?? null}::date)
        where id = ${agreementId}::uuid`));
      const after = (await this.load(tx, agreementId))!;
      await this.audit.record({
        actorUserId: actor.userId, action: 'pricing.supplier_agreement.verify', entityType: 'supplier_agreement',
        entityId: agreementId, before, after,
      }, tx);
      return { agreement: after, superseded };
    });
  }

  async reject(actor: AuthPrincipal, agreementId: string, reason: string) {
    return this.close(actor, agreementId, reason, 'claimed', 'rejected');
  }

  async revoke(actor: AuthPrincipal, agreementId: string, reason: string) {
    return this.close(actor, agreementId, reason, 'verified', 'revoked');
  }

  async list(actor: AuthPrincipal, supplierCode: string): Promise<SupplierAgreement[]> {
    assertRole(actor, STAFF);
    const rows = await this.db.execute<SupplierAgreement>(sql`
      select ${agreementColumns}
      from pricing.supplier_agreements a join pricing.suppliers s on s.id = a.supplier_id
      where s.code = ${supplierCode}
      order by a.effective_from, a.created_at, a.id`);
    return [...rows];
  }

  async authorityFor(actor: AuthPrincipal, supplierCode: string, on: string) {
    assertRole(actor, STAFF);
    return this.authorityOn(supplierCode, on);
  }

  /**
   * Whether the supplier has verified accommodation authority on `on` (a booking date, `YYYY-MM-DD`). Missing,
   * claimed, rejected, revoked, expired, and not-yet-effective agreements, and inactive suppliers, give no authority.
   */
  async authorityOn(supplierCode: string, on: string, executor: Tx = this.db): Promise<SupplierAuthority> {
    const base = { supplier: supplierCode, scope: 'accommodation' as const, on };
    const [supplier] = await executor.execute<{ id: string; isActive: boolean }>(sql`
      select id::text, is_active as "isActive" from pricing.suppliers where code = ${supplierCode}`);
    if (!supplier) return { ...base, authorized: false, reason: 'unknown_supplier' };
    if (!supplier.isActive) return { ...base, authorized: false, reason: 'inactive_supplier' };
    const [agreement] = await executor.execute<{
      agreementId: string; merchantOfRecord: 'helm' | 'supplier'; pricingModel: 'net' | 'commission';
      commissionPercent: string | null; bookingChannel: 'api' | 'extranet' | 'email';
      effectiveFrom: string; effectiveUntil: string | null;
    }>(sql`
      select agreement_id::text as "agreementId", merchant_of_record as "merchantOfRecord",
        pricing_model as "pricingModel", commission_percent::text as "commissionPercent",
        booking_channel as "bookingChannel", to_char(effective_from, 'YYYY-MM-DD') as "effectiveFrom",
        to_char(effective_until, 'YYYY-MM-DD') as "effectiveUntil"
      from pricing.supplier_authority_on(${supplier.id}::uuid, 'accommodation', ${on}::date)`);
    if (!agreement) return { ...base, authorized: false, reason: 'no_verified_agreement' };
    return { ...base, authorized: true, ...agreement };
  }

  private async close(
    actor: AuthPrincipal, agreementId: string, reason: string,
    from: 'claimed' | 'verified', to: 'rejected' | 'revoked',
  ) {
    assertRole(actor, ADMINS);
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, ADMINS);
      const before = await this.lockForTransition(tx, agreementId, from);
      await tx.execute(to === 'rejected'
        ? sql`update pricing.supplier_agreements
            set verification_status = 'rejected', rejected_at = now(), rejected_by = ${actor.userId}::uuid,
                rejection_reason = ${reason}
            where id = ${agreementId}::uuid`
        : sql`update pricing.supplier_agreements
            set verification_status = 'revoked', revoked_at = now(), revoked_by = ${actor.userId}::uuid,
                revocation_reason = ${reason}
            where id = ${agreementId}::uuid`);
      const after = (await this.load(tx, agreementId))!;
      await this.audit.record({
        actorUserId: actor.userId, action: `pricing.supplier_agreement.${to === 'rejected' ? 'reject' : 'revoke'}`,
        entityType: 'supplier_agreement', entityId: agreementId, before, after, reason,
      }, tx);
      return after;
    });
  }

  private async lockForTransition(tx: Tx, agreementId: string, expected: SupplierAgreementStatus) {
    const current = await this.load(tx, agreementId, true);
    if (!current) throw AppException.notFound('Supplier agreement not found');
    if (current.status !== expected) {
      throw AppException.conflict(`This supplier agreement is ${current.status}, not ${expected}`);
    }
    return current;
  }

  private async load(tx: Tx, agreementId: string, lock = false): Promise<SupplierAgreement | null> {
    const [row] = await tx.execute<SupplierAgreement>(sql`
      select ${agreementColumns}
      from pricing.supplier_agreements a join pricing.suppliers s on s.id = a.supplier_id
      where a.id = ${agreementId}::uuid
      ${lock ? sql`for update of a` : sql``}`);
    return row ?? null;
  }
}

async function mapWriteErrors<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    const fields = postgresErrorFields(err);
    if (fields?.pgCode === '23P01') {
      throw AppException.conflict('A verified agreement for this supplier and scope already covers these dates');
    }
    if (fields?.pgCode === '23514' || fields?.pgCode === '23503') {
      throw AppException.conflict(`Supplier agreement refused: ${fields.pgMessage ?? fields.pgConstraint ?? fields.pgCode}`);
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
