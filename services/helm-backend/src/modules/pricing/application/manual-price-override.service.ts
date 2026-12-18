import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AuditService } from '../../audit/audit.service';
import type { ManualOverrideApproval } from '../domain/unit-rate-input';
import { toPricingWriteException } from '../infrastructure/pricing-write-errors';

export type ManualOverrideView = {
  id: string;
  offerId: string;
  accommodationUnitId: string;
  versionNo: number;
  priceComponent: string;
  partyBasis: string;
  occupancyCode: string;
  priceUnit: string;
  amountKind: string;
  amount: string;
  currency: string;
  taxInclusion: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  verificationStatus: string;
  reason: string;
  approvedBy: string | null;
  approvedAt: string;
  releasedBy: string | null;
  releasedAt: string | null;
  releaseReason: string | null;
  sourceRef: string | null;
  sourceUrl: string | null;
};

type Executor = Pick<DrizzleClient, 'execute'>;

@Injectable()
export class ManualPriceOverrideService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(actor: AuthPrincipal, unitId: string): Promise<{ items: ManualOverrideView[] }> {
    assertRole(actor, ['operator', 'administrator', 'super-administrator']);
    const rows = await this.db.execute<ManualOverrideView>(sql`
      ${overrideColumns()}
      where o.accommodation_unit_id = ${unitId}::uuid and r.rate_origin = 'manual_override'
      order by r.approved_at desc, r.id desc
    `);
    return { items: [...rows] };
  }

  async approve(
    actor: AuthPrincipal,
    unitId: string,
    offerId: string,
    input: ManualOverrideApproval,
  ): Promise<ManualOverrideView & { superseded: unknown[] }> {
    assertRole(actor, ['administrator', 'super-administrator']);
    try {
      return await this.db.transaction(async (tx) => {
        const [approved] = await tx.execute<{ id: string; superseded: unknown[] }>(sql`
          select rate_version_id::text as id, superseded
          from pricing.approve_manual_override(
            ${unitId}::uuid, ${offerId}::uuid, ${input.priceComponent},
            ${input.partyBasis}::pricing.party_basis, ${input.occupancyCode},
            ${input.priceUnit}::pricing.price_unit, ${input.amountKind}::pricing.rate_amount_kind,
            ${input.amount}::numeric, ${input.currency}::char(3),
            ${input.taxInclusion}::pricing.tax_inclusion, ${input.effectiveFrom}::date,
            ${input.effectiveUntil}::date, ${input.reason}, ${actor.userId}::uuid,
            ${input.sourceRef ?? null}, ${input.sourceUrl ?? null}
          )
        `);
        const view = await this.load(tx, approved!.id);
        const superseded = approved!.superseded ?? [];
        await this.audit.record({
          actorUserId: actor.userId,
          action: 'pricing.manual_override.approve',
          entityType: 'offer_rate_version',
          entityId: view.id,
          after: { ...auditSnapshot(view), superseded },
          reason: view.reason,
        }, tx);
        return { ...view, superseded };
      });
    } catch (err) {
      throw toPricingWriteException(err);
    }
  }

  async release(
    actor: AuthPrincipal,
    unitId: string,
    offerId: string,
    rateVersionId: string,
    reason: string,
  ): Promise<ManualOverrideView> {
    assertRole(actor, ['administrator', 'super-administrator']);
    try {
      return await this.db.transaction(async (tx) => {
        const [released] = await tx.execute<{ id: string }>(sql`
          select id::text from pricing.release_manual_override(
            ${unitId}::uuid, ${offerId}::uuid, ${rateVersionId}::uuid, ${reason}, ${actor.userId}::uuid
          )
        `);
        const view = await this.load(tx, released!.id);
        await this.audit.record({
          actorUserId: actor.userId,
          action: 'pricing.manual_override.release',
          entityType: 'offer_rate_version',
          entityId: view.id,
          before: { verificationStatus: 'manual_verified', releasedAt: null },
          after: auditSnapshot(view),
          reason: view.releaseReason,
        }, tx);
        return view;
      });
    } catch (err) {
      throw toPricingWriteException(err);
    }
  }

  private async load(executor: Executor, id: string): Promise<ManualOverrideView> {
    const [row] = await executor.execute<ManualOverrideView>(sql`
      ${overrideColumns()} where r.id = ${id}::uuid
    `);
    if (!row) throw AppException.notFound('Manual price not found');
    return { ...row, versionNo: Number(row.versionNo) };
  }
}

function overrideColumns() {
  return sql`
    select r.id::text, r.offer_id::text as "offerId",
      o.accommodation_unit_id::text as "accommodationUnitId", r.version_no as "versionNo",
      r.price_component as "priceComponent", r.party_basis::text as "partyBasis",
      r.occupancy_code as "occupancyCode", r.price_unit::text as "priceUnit",
      r.amount_kind::text as "amountKind", r.amount::text as amount, r.currency::text as currency,
      r.tax_inclusion::text as "taxInclusion", r.effective_from::text as "effectiveFrom",
      r.effective_until::text as "effectiveUntil", r.verification_status as "verificationStatus",
      r.override_reason as reason, r.approved_by::text as "approvedBy",
      r.approved_at as "approvedAt", r.released_by::text as "releasedBy",
      r.released_at as "releasedAt", r.release_reason as "releaseReason",
      r.source_ref as "sourceRef", r.source_url as "sourceUrl"
    from pricing.offer_rate_versions r
    join pricing.offers o on o.id = r.offer_id
  `;
}

function auditSnapshot(view: ManualOverrideView): Record<string, unknown> {
  return {
    accommodationUnitId: view.accommodationUnitId,
    offerId: view.offerId,
    priceComponent: view.priceComponent,
    partyBasis: view.partyBasis,
    occupancyCode: view.occupancyCode,
    priceUnit: view.priceUnit,
    amount: view.amount,
    currency: view.currency,
    taxInclusion: view.taxInclusion,
    effectiveFrom: view.effectiveFrom,
    effectiveUntil: view.effectiveUntil,
    verificationStatus: view.verificationStatus,
    approvedBy: view.approvedBy,
    approvedAt: view.approvedAt,
    releasedBy: view.releasedBy,
    releasedAt: view.releasedAt,
  };
}

function assertRole(actor: AuthPrincipal, roles: readonly string[]) {
  if (actor.rolesSource !== 'database' || !actor.roles.some((role) => roles.includes(role))) {
    throw AppException.forbidden(
      roles.includes('operator') ? 'Staff authorization required' : 'Administrator authorization required',
    );
  }
}
