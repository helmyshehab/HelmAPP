import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { postgresErrorFields } from '../../../common/errors/postgres-error';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { supplierMappingImportSchema, type SupplierMappingImport } from '../domain/supplier-mapping-input';

export type SupplierMappingLevel = 'property' | 'unit' | 'rate_plan';
export type SupplierMappingOutcome = 'inserted' | 'unchanged' | 'verified' | 'conflict' | 'invalid';

export type SupplierMappingRowResult = {
  level: SupplierMappingLevel;
  /** Supplier namespace path, for example `HOTEL-9/DLX-KING/BAR`. */
  path: string;
  outcome: SupplierMappingOutcome;
  mappingId: string | null;
  detail?: string;
};

export type SupplierMappingImportResult = {
  applied: boolean;
  dryRun: boolean;
  rows: SupplierMappingRowResult[];
};

export type RejectedMapping = { mappingId: string; level: SupplierMappingLevel; externalId: string; reason: string };

type Source = SupplierMappingImport['source'];
type Tx = Pick<DrizzleClient, 'execute'>;

class RollbackImport extends Error {
  constructor(readonly rows: SupplierMappingRowResult[]) {
    super('supplier mapping import rolled back');
  }
}

/**
 * Records a supplier's verified property, room or villa, and rate plan IDs against existing HELM records.
 * Never creates or changes places, units, offers, rates, or evidence. A batch with any conflicting or invalid
 * row is rolled back as a whole, so repeating a corrected file is safe.
 */
@Injectable()
export class SupplierMappingImportService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  /**
   * `beforeApply` runs first inside the import transaction. `onApplied` runs in it after every row succeeded, so an
   * audit record commits or rolls back with the mappings it describes; throwing from either rolls the batch back.
   */
  async importMappings(
    raw: unknown,
    options: {
      actorId?: string; dryRun?: boolean;
      beforeApply?: (tx: Tx) => Promise<void>;
      onApplied?: (tx: Tx, rows: SupplierMappingRowResult[]) => Promise<void>;
    } = {},
  ): Promise<SupplierMappingImportResult> {
    const parsed = supplierMappingImportSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppException.validation(
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '),
      );
    }
    const input = parsed.data;
    const dryRun = options.dryRun === true;
    try {
      const rows = await this.db.transaction(async (tx) => {
        await options.beforeApply?.(tx);
        const results = await this.apply(tx, input, options.actorId ?? null);
        if (dryRun || results.some(({ outcome }) => outcome === 'conflict' || outcome === 'invalid')) {
          throw new RollbackImport(results);
        }
        await options.onApplied?.(tx, results);
        return results;
      });
      return { applied: true, dryRun, rows };
    } catch (err) {
      if (err instanceof RollbackImport) return { applied: false, dryRun, rows: err.rows };
      throw err;
    }
  }

  /**
   * Rejects one mapping; the database rejects every mapping under it. Returns the rejected chain. `beforeReject` and
   * `onRejected` run in the same transaction. Takes the supplier's import lock first, as imports do, so a rejection
   * and an import of the same supplier never interleave.
   */
  async rejectMapping(
    mappingId: string,
    input: { reason: string; actorId: string },
    onRejected?: (tx: Tx, rows: RejectedMapping[]) => Promise<void>,
    beforeReject?: (tx: Tx) => Promise<void>,
  ): Promise<RejectedMapping[]> {
    return this.db.transaction(async (tx) => {
      await beforeReject?.(tx);
      const [mapping] = await tx.execute<{ supplierId: string }>(sql`
        select supplier_id::text as "supplierId" from pricing.supplier_inventory_mappings where id = ${mappingId}::uuid
      `);
      if (!mapping) throw AppException.notFound('Supplier mapping not found');
      await tx.execute(sql`
        select pg_advisory_xact_lock(hashtextextended('pricing.supplier_inventory_mappings:' || ${mapping.supplierId}, 0))
      `);
      const [current] = await tx.execute<{ status: string }>(sql`
        select verification_status as status from pricing.supplier_inventory_mappings
        where id = ${mappingId}::uuid for update
      `);
      if (!current) throw AppException.notFound('Supplier mapping not found');
      if (current.status === 'rejected') throw AppException.conflict('This supplier mapping is already rejected');
      await tx.execute(sql`
        update pricing.supplier_inventory_mappings
        set verification_status = 'rejected', rejected_at = now(), rejected_by = ${input.actorId}::uuid,
            rejection_reason = ${input.reason}
        where id = ${mappingId}::uuid
      `);
      const rows = [...await tx.execute<RejectedMapping>(sql`
        with recursive chain as (
          select m.* from pricing.supplier_inventory_mappings m where m.id = ${mappingId}::uuid
          union all
          select c.* from pricing.supplier_inventory_mappings c join chain p on c.parent_mapping_id = p.id
        )
        select id::text as "mappingId", mapping_level as level, external_id as "externalId",
          rejection_reason as reason
        from chain
        where verification_status = 'rejected' and rejected_at = now()
        order by array_position(array['property', 'unit', 'rate_plan'], mapping_level), external_id
      `)];
      await onRejected?.(tx, rows);
      return rows;
    });
  }

  private async apply(tx: Tx, input: SupplierMappingImport, actorId: string | null) {
    const rows: SupplierMappingRowResult[] = [];
    let index = 0;
    const record = async (args: {
      level: SupplierMappingLevel; path: string; externalId: string; parentId: string | null;
      placeId: string; unitId: string | null; offerId: string | null; status: 'claimed' | 'verified';
      source: Source; unitEvidenceId: string | null;
    }): Promise<string | null> => {
      if (args.status === 'verified' && !args.source.retrievedOn) {
        rows.push({ level: args.level, path: args.path, outcome: 'invalid', mappingId: null,
          detail: 'verified mappings need source.retrievedOn' });
        return null;
      }
      // Each row runs in its own savepoint so one rejected row does not hide the outcome of the rest.
      const savepoint = sql.raw(`supplier_mapping_${index++}`);
      await tx.execute(sql`savepoint ${savepoint}`);
      try {
        const [result] = await tx.execute<{ outcome: 'inserted' | 'unchanged' | 'verified'; mappingId: string }>(sql`
          select outcome, mapping_id::text as "mappingId"
          from pricing.record_supplier_mapping(
            ${input.supplier}, ${args.level}, ${args.externalId}, ${args.parentId}::uuid,
            ${args.placeId}::uuid, ${args.unitId}::uuid, ${args.offerId}::uuid, ${args.status},
            ${args.source.type}, ${args.source.url ?? null}, ${args.source.ref ?? null},
            ${args.source.retrievedOn ?? null}::date, ${args.unitEvidenceId}::uuid, ${actorId}::uuid, null
          )
        `);
        await tx.execute(sql`release savepoint ${savepoint}`);
        rows.push({ level: args.level, path: args.path, outcome: result!.outcome, mappingId: result!.mappingId });
        return result!.mappingId;
      } catch (err) {
        const fields = postgresErrorFields(err);
        if (!fields) throw err;
        await tx.execute(sql`rollback to savepoint ${savepoint}`);
        rows.push({
          level: args.level, path: args.path, mappingId: null,
          outcome: fields.pgCode === '23505' ? 'conflict' : 'invalid',
          detail: fields.pgMessage ?? fields.pgCode,
        });
        return null;
      }
    };

    for (const property of input.properties) {
      const propertyPath = property.externalId;
      const propertyId = await record({
        level: 'property', path: propertyPath, externalId: property.externalId, parentId: null,
        placeId: property.placeId, unitId: null, offerId: null, status: property.status,
        source: property.source ?? input.source, unitEvidenceId: null,
      });
      for (const unit of property.units) {
        const unitPath = propertyPath + '/' + unit.externalId;
        const unitId = propertyId && await record({
          level: 'unit', path: unitPath, externalId: unit.externalId, parentId: propertyId,
          placeId: property.placeId, unitId: unit.unitId, offerId: null, status: unit.status,
          source: unit.source ?? input.source, unitEvidenceId: unit.unitEvidenceId ?? null,
        });
        if (!propertyId) rows.push({ level: 'unit', path: unitPath, outcome: 'invalid', mappingId: null,
          detail: 'parent property mapping was not recorded' });
        for (const plan of unit.ratePlans) {
          const planPath = unitPath + '/' + plan.externalId;
          if (!unitId) {
            rows.push({ level: 'rate_plan', path: planPath, outcome: 'invalid', mappingId: null,
              detail: 'parent unit mapping was not recorded' });
            continue;
          }
          await record({
            level: 'rate_plan', path: planPath, externalId: plan.externalId, parentId: unitId,
            placeId: property.placeId, unitId: unit.unitId, offerId: plan.offerId, status: plan.status,
            source: plan.source ?? input.source, unitEvidenceId: null,
          });
        }
      }
    }
    return rows;
  }
}
