import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AuditService } from '../../audit/audit.service';
import { toPricingWriteException } from '../../pricing/infrastructure/pricing-write-errors';
import type { LinkUnitEvidence, RecordUnitEvidence } from '../domain/accommodation-unit-evidence';

type Executor = Pick<DrizzleClient, 'execute'>;

type UnitState = {
  id: string;
  placeId: string;
  slug: string;
  unitKind: string;
  isActive: boolean;
  poolAccess: string;
  exactUnitEvidenceId: string | null;
  poolEvidenceId: string | null;
  verifiedPrivatePoolVilla: boolean;
};

type EvidenceRow = {
  id: string;
  accommodationUnitId: string;
  fieldKey: string;
  claimedValue: Record<string, unknown> | null;
  evidenceState: string;
  sourceType: string;
  sourceUrl: string | null;
  sourceRef: string | null;
  retrievedOn: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  notes: string | null;
  createdAt: string;
  createdBy: string | null;
};

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ADMINS = ['administrator', 'super-administrator'] as const;

@Injectable()
export class AccommodationUnitEvidenceService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async getUnitEvidence(actor: AuthPrincipal, unitId: string) {
    assertRole(actor, STAFF);
    const unit = await this.unitState(this.db, unitId, false);
    const evidence = await this.db.execute<EvidenceRow>(sql`
      ${evidenceColumns()}
      where e.accommodation_unit_id = ${unitId}::uuid
      order by e.created_at desc, e.id desc
    `);
    return { unit, evidence: [...evidence] };
  }

  async recordEvidence(actor: AuthPrincipal, unitId: string, input: RecordUnitEvidence) {
    assertRole(actor, input.evidenceState === 'claimed' ? STAFF : ADMINS);
    try {
      return await this.db.transaction(async (tx) => {
        const unit = await this.unitState(tx, unitId, true);
        const verified = input.evidenceState === 'verified';
        // A replay of the field's latest claim by the same actor returns that claim unchanged.
        const [replayed] = await tx.execute<EvidenceRow>(sql`
          ${evidenceColumns()}
          where e.id = (
            select latest.id from catalog.accommodation_unit_evidence latest
            where latest.accommodation_unit_id = ${unitId}::uuid and latest.field_key = ${input.fieldKey}
            order by latest.created_at desc, latest.id desc
            limit 1
          )
            and e.claimed_value = ${JSON.stringify(input.claimedValue)}::text::jsonb
            and e.evidence_state = ${input.evidenceState}
            and e.source_type = ${input.sourceType}
            and e.source_url is not distinct from ${input.sourceUrl ?? null}
            and e.source_ref is not distinct from ${input.sourceRef ?? null}
            and e.retrieved_on is not distinct from ${input.retrievedOn ?? null}::date
            and e.notes is not distinct from ${input.notes ?? null}
            and e.created_by = ${actor.userId}::uuid
            and (not ${verified} or e.verified_at = current_date)
        `);
        if (replayed) return replayed;
        const [created] = await tx.execute<{ id: string }>(sql`
          insert into catalog.accommodation_unit_evidence (
            accommodation_unit_id, field_key, claimed_value, evidence_state, source_type,
            source_url, source_ref, retrieved_on, verified_at, verified_by, notes, created_by
          ) values (
            ${unitId}::uuid, ${input.fieldKey}, ${JSON.stringify(input.claimedValue)}::text::jsonb,
            ${input.evidenceState}, ${input.sourceType}, ${input.sourceUrl ?? null},
            ${input.sourceRef ?? null}, ${input.retrievedOn ?? null}::date,
            ${verified ? sql`current_date` : sql`null::date`},
            ${verified ? actor.userId : null}::uuid, ${input.notes ?? null}, ${actor.userId}::uuid
          )
          returning id::text
        `);
        const [row] = await tx.execute<EvidenceRow>(sql`
          ${evidenceColumns()} where e.id = ${created!.id}::uuid
        `);
        // A rejection of the currently linked claim withdraws it from the unit.
        const unlinkPool = input.evidenceState === 'rejected'
          && input.fieldKey === 'pool_access'
          && unit.poolEvidenceId != null
          && input.claimedValue.poolAccess === unit.poolAccess;
        const unlinkExact = input.evidenceState === 'rejected'
          && input.fieldKey === 'exact_unit_identity'
          && unit.exactUnitEvidenceId != null;
        if (unlinkPool || unlinkExact) {
          await tx.execute(sql`
            update catalog.accommodation_units
            set pool_access = ${unlinkPool ? 'unknown' : unit.poolAccess},
                pool_evidence_id = ${unlinkPool ? null : unit.poolEvidenceId}::uuid,
                exact_unit_evidence_id = ${unlinkExact ? null : unit.exactUnitEvidenceId}::uuid
            where id = ${unitId}::uuid
          `);
        }
        await this.audit.record({
          actorUserId: actor.userId,
          action: 'catalog.accommodation_unit.evidence_record',
          entityType: 'accommodation_unit',
          entityId: unitId,
          ...(unlinkPool || unlinkExact
            ? { before: { poolAccess: unit.poolAccess, poolEvidenceId: unit.poolEvidenceId,
                exactUnitEvidenceId: unit.exactUnitEvidenceId } }
            : {}),
          after: {
            unlinkedPoolEvidence: unlinkPool,
            unlinkedExactUnitEvidence: unlinkExact,
            evidenceId: row!.id,
            fieldKey: row!.fieldKey,
            evidenceState: row!.evidenceState,
            claimedValue: row!.claimedValue,
            sourceType: row!.sourceType,
            sourceUrl: row!.sourceUrl,
            sourceRef: row!.sourceRef,
            retrievedOn: row!.retrievedOn,
            verifiedAt: row!.verifiedAt,
          },
        }, tx);
        return row!;
      });
    } catch (err) {
      throw toPricingWriteException(err);
    }
  }

  async linkEvidence(actor: AuthPrincipal, unitId: string, input: LinkUnitEvidence) {
    assertRole(actor, ADMINS);
    try {
      return await this.db.transaction(async (tx) => {
        const before = await this.unitState(tx, unitId, true);
        let poolAccess = before.poolAccess;
        let poolEvidenceId = before.poolEvidenceId;
        let exactUnitEvidenceId = before.exactUnitEvidenceId;

        if (input.poolEvidenceId) {
          const evidence = await this.verifiedEvidenceFor(tx, unitId, input.poolEvidenceId, 'pool_access');
          poolAccess = String(evidence.claimedValue?.poolAccess);
          poolEvidenceId = evidence.id;
        }
        if (input.exactUnitEvidenceId) {
          const evidence = await this.verifiedEvidenceFor(
            tx, unitId, input.exactUnitEvidenceId, 'exact_unit_identity',
          );
          exactUnitEvidenceId = evidence.id;
        }

        await tx.execute(sql`
          update catalog.accommodation_units
          set pool_access = ${poolAccess},
              pool_evidence_id = ${poolEvidenceId}::uuid,
              exact_unit_evidence_id = ${exactUnitEvidenceId}::uuid
          where id = ${unitId}::uuid
        `);
        const after = await this.unitState(tx, unitId, false);
        await this.audit.record({
          actorUserId: actor.userId,
          action: 'catalog.accommodation_unit.evidence_link',
          entityType: 'accommodation_unit',
          entityId: unitId,
          before: {
            poolAccess: before.poolAccess,
            poolEvidenceId: before.poolEvidenceId,
            exactUnitEvidenceId: before.exactUnitEvidenceId,
            verifiedPrivatePoolVilla: before.verifiedPrivatePoolVilla,
          },
          after: {
            poolAccess: after.poolAccess,
            poolEvidenceId: after.poolEvidenceId,
            exactUnitEvidenceId: after.exactUnitEvidenceId,
            verifiedPrivatePoolVilla: after.verifiedPrivatePoolVilla,
          },
        }, tx);
        return after;
      });
    } catch (err) {
      throw toPricingWriteException(err);
    }
  }

  private async verifiedEvidenceFor(
    tx: Executor,
    unitId: string,
    evidenceId: string,
    fieldKey: 'pool_access' | 'exact_unit_identity',
  ): Promise<EvidenceRow> {
    const [evidence] = await tx.execute<EvidenceRow>(sql`
      ${evidenceColumns()} where e.id = ${evidenceId}::uuid
    `);
    if (!evidence) throw AppException.notFound('Evidence not found');
    if (evidence.accommodationUnitId !== unitId) {
      throw AppException.validation('Evidence belongs to a different accommodation unit');
    }
    if (evidence.fieldKey !== fieldKey) {
      throw AppException.validation(`Evidence must be ${fieldKey} evidence`);
    }
    if (evidence.evidenceState !== 'verified') {
      throw AppException.validation('Only verified evidence can be linked to a unit');
    }
    return evidence;
  }

  private async unitState(executor: Executor, unitId: string, lock: boolean): Promise<UnitState> {
    const [unit] = await executor.execute<UnitState>(sql`
      select u.id::text, u.place_id::text as "placeId", u.slug, u.unit_kind::text as "unitKind",
        u.is_active as "isActive", u.pool_access as "poolAccess",
        u.exact_unit_evidence_id::text as "exactUnitEvidenceId",
        u.pool_evidence_id::text as "poolEvidenceId",
        pricing.unit_is_verified_private_pool_villa(u.id) as "verifiedPrivatePoolVilla"
      from catalog.accommodation_units u
      where u.id = ${unitId}::uuid
      ${lock ? sql`for update` : sql``}
    `);
    if (!unit) throw AppException.notFound('Accommodation unit not found');
    return unit;
  }
}

function evidenceColumns() {
  return sql`
    select e.id::text, e.accommodation_unit_id::text as "accommodationUnitId",
      e.field_key as "fieldKey", e.claimed_value as "claimedValue",
      e.evidence_state as "evidenceState", e.source_type as "sourceType",
      e.source_url as "sourceUrl", e.source_ref as "sourceRef",
      e.retrieved_on::text as "retrievedOn", e.verified_at::text as "verifiedAt",
      e.verified_by::text as "verifiedBy", e.notes, e.created_at as "createdAt",
      e.created_by::text as "createdBy"
    from catalog.accommodation_unit_evidence e
  `;
}

function assertRole(actor: AuthPrincipal, roles: readonly string[]) {
  if (actor.rolesSource !== 'database' || !actor.roles.some((role) => roles.includes(role))) {
    throw AppException.forbidden(
      roles.includes('operator') ? 'Staff authorization required' : 'Administrator authorization required',
    );
  }
}
