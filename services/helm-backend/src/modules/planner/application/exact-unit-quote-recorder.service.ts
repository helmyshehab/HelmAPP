import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import {
  EXACT_UNIT_QUOTE_PROVIDER, exactUnitQuoteDigest, exactUnitQuoteKey, exactUnitQuotePayload, MOCK_UNIT_SUPPLIER,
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

  async record(raw: unknown, now = Date.now()): Promise<ExactUnitQuoteRecordResult> {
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
    const current = exactUnitQuotePayload.safeParse(await this.evidence.getFreshEvidence(evidenceKey));
    const result = { evidenceKey, unitId: binding.unitId, offerId: binding.offerId };
    if (current.success && exactUnitQuoteDigest(current.data) === exactUnitQuoteDigest(quote)) {
      return { outcome: 'unchanged', ...result };
    }
    await this.evidence.putEvidenceUntil({
      quoteKey: evidenceKey, provider: EXACT_UNIT_QUOTE_PROVIDER, payload: quote, expiresAt: quote.expiresAt,
    });
    return { outcome: 'recorded', ...result };
  }
}
