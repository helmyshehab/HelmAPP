import { Inject, Injectable } from '@nestjs/common';
import type { DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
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

export type ExactUnitQuoteAccepted = {
  outcome: 'record' | 'unchanged';
  quote: ExactUnitQuotePayload;
  binding: ExactUnitBinding;
  evidenceKey: string;
  quoteSha256: string;
};

export type ExactUnitQuoteEvaluation =
  | ExactUnitQuoteAccepted
  | { outcome: 'rejected'; reason: ExactUnitQuoteRejection; detail?: string };

type Executor = Pick<DrizzleClient, 'execute'>;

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
  ) {}

  /**
   * What recording this quote would do, without writing anything. Given a transaction, the binding rows stay
   * share-locked until it ends and expiry is checked again after the locks are held.
   */
  async evaluate(raw: unknown, now?: number, tx?: Executor): Promise<ExactUnitQuoteEvaluation> {
    const clock = () => now ?? Date.now();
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
    if (Date.parse(quote.observedAt) > clock()) return { outcome: 'rejected', reason: 'observed_in_future' };
    if (Date.parse(quote.expiresAt) <= clock()) return { outcome: 'rejected', reason: 'expired' };
    const binding = await this.planner.findExactUnitBinding(quote, { executor: tx, lock: tx !== undefined });
    if (!binding) return { outcome: 'rejected', reason: 'unmapped_inventory' };
    if (Date.parse(quote.expiresAt) <= clock()) return { outcome: 'rejected', reason: 'expired' };

    const evidenceKey = exactUnitQuoteKey(quote);
    const quoteSha256 = exactUnitQuoteDigest(quote);
    const current = exactUnitQuotePayload.safeParse(await this.evidence.getFreshEvidence(evidenceKey, tx));
    const unchanged = current.success && exactUnitQuoteDigest(current.data) === quoteSha256;
    return { outcome: unchanged ? 'unchanged' : 'record', quote, binding, evidenceKey, quoteSha256 };
  }

  /** Writes an accepted evaluation to the quote cache until the quote's expiry. An unchanged quote writes nothing. */
  async store(evaluation: ExactUnitQuoteAccepted, tx?: Executor): Promise<'recorded' | 'unchanged'> {
    if (evaluation.outcome === 'unchanged') return 'unchanged';
    await this.evidence.putEvidenceUntil({
      quoteKey: evaluation.evidenceKey, provider: EXACT_UNIT_QUOTE_PROVIDER as typeof EXACT_UNIT_QUOTE_PROVIDER,
      payload: evaluation.quote, expiresAt: evaluation.quote.expiresAt,
    }, tx);
    return 'recorded';
  }

  async record(raw: unknown, now = Date.now()): Promise<ExactUnitQuoteRecordResult> {
    const evaluation = await this.evaluate(raw, now);
    if (evaluation.outcome === 'rejected') return evaluation;
    const outcome = await this.store(evaluation);
    return { outcome, evidenceKey: evaluation.evidenceKey, unitId: evaluation.binding.unitId, offerId: evaluation.binding.offerId };
  }
}
