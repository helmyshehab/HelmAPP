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
import { canonicalJson, exactUnitQuoteDigest, exactUnitQuoteValidUntil } from '../domain/quotes/exact-unit-quote';
import { ExactUnitQuoteRecorderService } from './exact-unit-quote-recorder.service';
import { THAILAND_LIVE_QUOTE_TTL_MINUTES } from './serpapi-thailand-flights.service';

const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const ADMINS = ['administrator', 'super-administrator'] as const;

export type MappingTarget = { id: string; kind: 'place' | 'unit' | 'offer'; label: string | null; parentId: string | null };

/**
 * Staff intake for supplier inventory mappings and single-stay exact-unit quotes. Every write is previewed first:
 * apply accepts only the payload whose preview digest it is given, and commits with an `ops.audit_events` row.
 * Never calls a supplier and never writes places, units, offers, rate versions, evidence, or observations.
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
      previewDigest: digest(input),
      applicable: result.rows.every(({ outcome }) => outcome !== 'conflict' && outcome !== 'invalid'),
      rows: result.rows,
      targets: await this.targets(input),
    };
  }

  async applyMappings(actor: AuthPrincipal, body: { previewDigest: string; mappings?: unknown }) {
    assertRole(actor, ADMINS);
    const input = parseMappings(body.mappings);
    const previewDigest = digest(input);
    if (previewDigest !== body.previewDigest) {
      throw AppException.conflict('This import differs from the preview; preview it again before applying');
    }
    const importId = randomUUID();
    const result = await this.mappings.importMappings(input, {
      actorId: actor.userId,
      onApplied: (tx, rows) => this.audit.record({
        actorUserId: actor.userId,
        action: 'pricing.supplier_mappings.apply',
        entityType: 'supplier_mapping_import',
        entityId: importId,
        after: { supplier: input.supplier, previewDigest, outcomes: countOutcomes(rows), rows },
      }, tx),
    });
    if (!result.applied) {
      const failed = result.rows.filter(({ outcome }) => outcome === 'conflict' || outcome === 'invalid');
      throw AppException.conflict('Nothing was applied: ' +
        failed.map(({ path, outcome, detail }) => `${path} ${outcome}${detail ? ` (${detail})` : ''}`).join('; '));
    }
    return { importId, previewDigest, rows: result.rows };
  }

  async rejectMapping(actor: AuthPrincipal, mappingId: string, reason: string) {
    assertRole(actor, ADMINS);
    const rejected = await this.mappings.rejectMapping(mappingId, { reason, actorId: actor.userId },
      (tx, rows) => this.audit.record({
        actorUserId: actor.userId,
        action: 'pricing.supplier_mapping.reject',
        entityType: 'supplier_inventory_mapping',
        entityId: mappingId,
        before: { verificationStatus: 'claimed_or_verified' },
        after: { verificationStatus: 'rejected', rejected: rows },
        reason,
      }, tx));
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
      previewDigest: evaluation.quoteSha256,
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
    const evaluation = await this.quotes.evaluate(body.quote);
    if (evaluation.outcome !== 'rejected' && exactUnitQuoteDigest(evaluation.quote) !== body.previewDigest) {
      throw AppException.conflict('This quote differs from the preview; preview it again before applying');
    }
    const result = await this.quotes.record(body.quote, Date.now(), { actorUserId: actor.userId });
    if (result.outcome === 'rejected') {
      throw AppException.validation(`Quote not recorded: ${result.reason}${result.detail ? ` (${result.detail})` : ''}`);
    }
    return result;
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

function countOutcomes(rows: SupplierMappingRowResult[]) {
  return rows.reduce<Record<string, number>>((counts, { outcome }) => ({ ...counts, [outcome]: (counts[outcome] ?? 0) + 1 }), {});
}

function assertRole(actor: AuthPrincipal, roles: readonly string[]) {
  if (actor.rolesSource !== 'database' || !actor.roles.some((role) => roles.includes(role))) {
    throw AppException.forbidden(
      roles.includes('operator') ? 'Staff authorization required' : 'Administrator authorization required',
    );
  }
}
