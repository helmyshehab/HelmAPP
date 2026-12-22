import { Inject, Injectable, Optional } from '@nestjs/common';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { AuditService } from '../../audit/audit.service';
import {
  EXACT_UNIT_QUOTE_PROVIDER, exactUnitQuoteDigest, exactUnitQuoteKey, exactUnitQuotePayload, MOCK_UNIT_SUPPLIER,
  type ExactUnitBinding, type ExactUnitQuotePayload,
} from '../domain/quotes/exact-unit-quote';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';
import { PlannerRepository } from '../infrastructure/planner.repository';

export type ExactUnitQuoteRejection =
  | 'invalid_quote'
  | 'unmapped_inventory'
  | 'mandatory_fees_not_complete'
  | 'mock_supplier_outside_mock_payments'
  | 'observed_in_future'
  | 'expired';

export type ExactUnitQuoteRecordResult =
  | { outcome: 'recorded' | 'unchanged'; evidenceKey: string; unitId: string; offerId: string }
  | { outcome: 'rejected'; reason: ExactUnitQuoteRejection; detail?: string };

export type ExactUnitQuoteEvaluation =
  | {
    outcome: 'record' | 'unchanged';
    quote: ExactUnitQuotePayload;
    binding: ExactUnitBinding;
    evidenceKey: string;
    quoteSha256: string;
  }
  | { outcome: 'rejected'; reason: ExactUnitQuoteRejection; detail?: string };

/**
 * Stores one supplier quote for one exact room or villa and stay in the shared quote cache, under the key of the
 * stay it names, until the quote's own expiry. It writes no rate versions or observations, so a supplier reply for
 * one stay never becomes a reusable rate. Never calls a supplier.
 */
@Injectable()
export class ExactUnitQuoteRecorderService {
  constructor(
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(PlannerLiveQuoteEvidenceRepository) private readonly evidence: PlannerLiveQuoteEvidenceRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  /** What recording this quote would do, without writing anything. */
  async evaluate(raw: unknown, now = Date.now()): Promise<ExactUnitQuoteEvaluation> {
    const parsed = exactUnitQuotePayload.safeParse(raw);
    if (!parsed.success) {
      return { outcome: 'rejected', reason: 'invalid_quote',
        detail: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'quote'}: ${issue.message}`).join('; ') };
    }
    const quote = parsed.data;
    if (quote.mandatoryFeeCompleteness !== 'complete') {
      return { outcome: 'rejected', reason: 'mandatory_fees_not_complete' };
    }
    if (quote.supplier === MOCK_UNIT_SUPPLIER && this.env.PAYMENT_PROVIDER !== 'mock') {
      return { outcome: 'rejected', reason: 'mock_supplier_outside_mock_payments' };
    }
    if (Date.parse(quote.observedAt) > now) return { outcome: 'rejected', reason: 'observed_in_future' };
    if (Date.parse(quote.expiresAt) <= now) return { outcome: 'rejected', reason: 'expired' };
    const binding = await this.planner.findExactUnitBinding(quote);
    if (!binding) return { outcome: 'rejected', reason: 'unmapped_inventory' };

    const evidenceKey = exactUnitQuoteKey(quote);
    const quoteSha256 = exactUnitQuoteDigest(quote);
    const current = exactUnitQuotePayload.safeParse(await this.evidence.getFreshEvidence(evidenceKey));
    const unchanged = current.success && exactUnitQuoteDigest(current.data) === quoteSha256;
    return { outcome: unchanged ? 'unchanged' : 'record', quote, binding, evidenceKey, quoteSha256 };
  }

  /**
   * Records the quote. With `audit`, the cache write and an `ops.audit_events` row for the staff member commit
   * together, and an unchanged quote is still audited.
   */
  async record(
    raw: unknown, now = Date.now(), audit?: { actorUserId: string },
  ): Promise<ExactUnitQuoteRecordResult> {
    const evaluation = await this.evaluate(raw, now);
    if (evaluation.outcome === 'rejected') return evaluation;
    const { quote, binding, evidenceKey, quoteSha256 } = evaluation;
    const outcome = evaluation.outcome === 'record' ? 'recorded' as const : 'unchanged' as const;
    const put = {
      quoteKey: evidenceKey, provider: EXACT_UNIT_QUOTE_PROVIDER as typeof EXACT_UNIT_QUOTE_PROVIDER, payload: quote,
      expiresAt: quote.expiresAt,
    };
    if (!audit) {
      if (outcome === 'recorded') await this.evidence.putEvidenceUntil(put);
    } else {
      if (!this.db || !this.audit) throw new Error('Audited quote recording needs the database and audit service');
      const auditService = this.audit;
      await this.db.transaction(async (tx) => {
        if (outcome === 'recorded') await this.evidence.putEvidenceUntil(put, tx);
        await auditService.record({
          actorUserId: audit.actorUserId,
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
      });
    }
    return { outcome, evidenceKey, unitId: binding.unitId, offerId: binding.offerId };
  }
}
