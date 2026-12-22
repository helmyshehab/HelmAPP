import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AuditService } from '../../audit/audit.service';
import {
  SupplierMappingImportService, type SupplierMappingRowResult,
} from '../../pricing/application/supplier-mapping-import.service';
import { supplierMappingImportSchema, type SupplierMappingImport } from '../../pricing/domain/supplier-mapping-input';
import { canonicalJson, exactUnitQuoteValidUntil } from '../domain/quotes/exact-unit-quote';
import { ExactUnitQuoteRecorderService, type ExactUnitQuoteAccepted } from './exact-unit-quote-recorder.service';
import { THAILAND_LIVE_QUOTE_TTL_MINUTES } from './serpapi-thailand-flights.service';

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ADMINS = ['administrator', 'super-administrator'] as const;

type Tx = Pick<DrizzleClient, 'execute'>;

export type MappingTarget = { id: string; kind: 'place' | 'unit' | 'offer'; label: string | null; parentId: string | null };

/**
 * Staff intake for supplier inventory mappings and single-stay exact-unit quotes. Every write is previewed first.
 * The preview digest covers the payload and what applying it would do to the current records, so apply accepts it
 * only while both are unchanged. Apply rechecks the actor's role, mapping state, conflicts, and quote expiry inside
 * its write transaction, and commits an `ops.audit_events` row only with an actual change. Never calls a supplier
 * and never writes places, units, offers, rate versions, evidence, or observations.
 */
@Injectable()
export class SupplierIntakeService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(SupplierMappingImportService) private readonly mappings: SupplierMappingImportService,
    @Inject(ExactUnitQuoteRecorderService) private readonly quotes: ExactUnitQuoteRecorderService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async previewMappings(actor: AuthPrincipal, raw: unknown) {
    assertRole(actor, STAFF);
    const input = parseMappings(raw);
    const result = await this.mappings.importMappings(input, { dryRun: true });
    return {
      previewDigest: mappingPlanDigest(input, result.rows),
      applicable: result.rows.every(({ outcome }) => outcome !== 'conflict' && outcome !== 'invalid'),
      rows: result.rows,
      targets: await this.targets(input),
    };
  }

  async applyMappings(actor: AuthPrincipal, body: { previewDigest: string; mappings?: unknown }) {
    assertRole(actor, ADMINS);
    const input = parseMappings(body.mappings);
    const importId = randomUUID();
    let changed = false;
    const result = await this.mappings.importMappings(input, {
      actorId: actor.userId,
      beforeApply: (tx) => assertCurrentRole(tx, actor, ADMINS),
      onApplied: async (tx, rows) => {
        if (mappingPlanDigest(input, rows) !== body.previewDigest) throw mappingsChanged();
        changed = rows.some(({ outcome }) => outcome !== 'unchanged');
        if (!changed) return;
        await this.audit.record({
          actorUserId: actor.userId,
          action: 'pricing.supplier_mappings.apply',
          entityType: 'supplier_mapping_import',
          entityId: importId,
          after: { supplier: input.supplier, previewDigest: body.previewDigest, outcomes: countOutcomes(rows), rows },
        }, tx);
      },
    });
    if (!result.applied) {
      const failed = result.rows.filter(({ outcome }) => outcome === 'conflict' || outcome === 'invalid');
      throw AppException.conflict('Nothing was applied: ' +
        failed.map(({ path, outcome, detail }) => `${path} ${outcome}${detail ? ` (${detail})` : ''}`).join('; '));
    }
    return { importId: changed ? importId : null, previewDigest: body.previewDigest, rows: result.rows };
  }

  async rejectMapping(actor: AuthPrincipal, mappingId: string, reason: string) {
    assertRole(actor, ADMINS);
    const rejected = await this.mappings.rejectMapping(mappingId, { reason, actorId: actor.userId },
      (tx, rows) => this.audit.record({
        actorUserId: actor.userId,
        action: 'pricing.supplier_mapping.reject',
        entityType: 'supplier_inventory_mapping',
        entityId: mappingId,
        after: { verificationStatus: 'rejected', rejected: rows },
        reason,
      }, tx),
      (tx) => assertCurrentRole(tx, actor, ADMINS));
    return { rejected };
  }

  async previewQuote(actor: AuthPrincipal, raw: unknown) {
    assertRole(actor, STAFF);
    const evaluation = await this.quotes.evaluate(raw);
    if (evaluation.outcome === 'rejected') {
      return { previewDigest: null, outcome: 'rejected' as const, reason: evaluation.reason, detail: evaluation.detail };
    }
    const { quote, binding } = evaluation;
    return {
      previewDigest: quotePlanDigest(evaluation),
      outcome: evaluation.outcome,
      stay: {
        placeId: binding.placeId, unitId: binding.unitId, offerId: binding.offerId, unitName: binding.unitName,
        quoteSource: quote.quoteSource, checkIn: quote.checkIn, checkOut: quote.checkOut,
        adults: quote.adults, childAges: quote.childAges, currency: quote.currency, totalMinor: quote.totalMinor,
        mandatoryFeeCompleteness: quote.mandatoryFeeCompleteness, terms: quote.terms,
        payableUntil: new Date(exactUnitQuoteValidUntil(quote, THAILAND_LIVE_QUOTE_TTL_MINUTES)).toISOString(),
      },
    };
  }

  async applyQuote(actor: AuthPrincipal, body: { previewDigest: string; quote?: unknown }) {
    assertRole(actor, STAFF);
    return this.db.transaction(async (tx) => {
      await assertCurrentRole(tx, actor, STAFF);
      const evaluation = await this.quotes.evaluate(body.quote, undefined, tx);
      if (evaluation.outcome === 'rejected') {
        throw AppException.validation(
          `Quote not recorded: ${evaluation.reason}${evaluation.detail ? ` (${evaluation.detail})` : ''}`);
      }
      if (quotePlanDigest(evaluation) !== body.previewDigest) {
        throw AppException.conflict(
          'This quote or its room mapping changed since the preview, or it was already recorded; preview it again');
      }
      const { quote, binding, evidenceKey, quoteSha256 } = evaluation;
      const outcome = await this.quotes.store(evaluation, tx);
      if (outcome === 'recorded') {
        await this.audit.record({
          actorUserId: actor.userId,
          action: 'planner.exact_unit_quote.record',
          entityType: 'pricing_offer',
          entityId: binding.offerId,
          after: {
            outcome, evidenceKey, quoteSha256, quoteSource: quote.quoteSource, supplier: quote.supplier,
            supplierQuoteRef: quote.supplierQuoteRef, placeId: binding.placeId, unitId: binding.unitId,
            mappingIds: binding.mappingIds, checkIn: quote.checkIn, checkOut: quote.checkOut, adults: quote.adults,
            childAges: quote.childAges, currency: quote.currency, totalMinor: quote.totalMinor,
            observedAt: quote.observedAt, expiresAt: quote.expiresAt,
          },
        }, tx);
      }
      return { outcome, evidenceKey, unitId: binding.unitId, offerId: binding.offerId };
    });
  }

  private async targets(input: SupplierMappingImport): Promise<MappingTarget[]> {
    const placeIds = input.properties.map(({ placeId }) => placeId);
    const unitIds = input.properties.flatMap(({ units }) => units.map(({ unitId }) => unitId));
    const offerIds = input.properties.flatMap(({ units }) => units.flatMap(({ ratePlans }) => ratePlans.map(({ offerId }) => offerId)));
    const ids = (values: string[]) => sql`(select value::uuid from jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))`;
    const rows = await this.db.execute<MappingTarget>(sql`
      select id::text, 'place' as kind, name_en as label, null::text as "parentId"
      from catalog.places where id in ${ids(placeIds)}
      union all
      select id::text, 'unit', name_en, place_id::text from catalog.accommodation_units where id in ${ids(unitIds)}
      union all
      select id::text, 'offer', coalesce(code, name_en), accommodation_unit_id::text
      from pricing.offers where id in ${ids(offerIds)}
    `);
    return [...rows];
  }
}

function parseMappings(raw: unknown): SupplierMappingImport {
  const parsed = supplierMappingImportSchema.safeParse(raw);
  if (!parsed.success) {
    throw AppException.validation(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || 'mappings'}: ${issue.message}`).join('; '),
    );
  }
  return parsed.data;
}

function digest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

/** IDs of rows a dry run would insert are discarded with its rollback, so only existing mapping IDs are compared. */
function mappingPlanDigest(input: SupplierMappingImport, rows: SupplierMappingRowResult[]): string {
  return digest({
    mappings: input,
    plan: rows.map(({ path, level, outcome, mappingId }) => ({
      path, level, outcome, mappingId: outcome === 'inserted' ? null : mappingId,
    })),
  });
}

function quotePlanDigest({ quoteSha256, outcome, evidenceKey, binding }: ExactUnitQuoteAccepted): string {
  return digest({ quoteSha256, outcome, evidenceKey, mappingIds: binding.mappingIds, offerId: binding.offerId });
}

function mappingsChanged() {
  return AppException.conflict(
    'These supplier mappings changed since the preview, or were already applied; preview them again before applying');
}

function countOutcomes(rows: SupplierMappingRowResult[]) {
  return rows.reduce<Record<string, number>>((counts, { outcome }) => ({ ...counts, [outcome]: (counts[outcome] ?? 0) + 1 }), {});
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
