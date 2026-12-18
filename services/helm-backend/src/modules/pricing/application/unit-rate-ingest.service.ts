import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { unitRateInputSchema } from '../domain/unit-rate-input';
import { toPricingWriteException } from '../infrastructure/pricing-write-errors';

export type UnitRateOutcome = 'inserted' | 'unchanged' | 'skipped_null_amount' | 'preserved_manual_override';

/**
 * Backend boundary for automated, imported, estimated or supplier-confirmed prices of one
 * exact accommodation unit. Property-level quotes (for example SerpApi property tokens)
 * do not carry a unit and cannot enter here.
 */
@Injectable()
export class UnitRateIngestService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async recordUnitRate(raw: unknown): Promise<{ outcome: UnitRateOutcome; rateVersionId: string | null }> {
    const parsed = unitRateInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppException.validation(
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '),
      );
    }
    const input = parsed.data;
    try {
      return await this.db.transaction(async (tx) => {
        const [offer] = await tx.execute<{ ok: number }>(sql`
          select 1 as ok from pricing.offers
          where id = ${input.offerId}::uuid
            and subject_kind = 'accommodation_unit'
            and accommodation_unit_id = ${input.accommodationUnitId}::uuid
          for update
        `);
        if (!offer) throw AppException.validation('offer does not belong to accommodation unit');
        const [result] = await tx.execute<{ outcome: UnitRateOutcome; rateVersionId: string | null }>(sql`
          select outcome, rate_version_id::text as "rateVersionId"
          from pricing.record_offer_rate(
            ${input.offerId}::uuid, ${input.rateOrigin}, ${input.priceComponent},
            ${input.partyBasis}::pricing.party_basis, ${input.occupancyCode},
            ${input.priceUnit}::pricing.price_unit, ${input.amountKind}::pricing.rate_amount_kind,
            ${input.amount}::numeric, ${input.currency}::char(3),
            ${input.taxInclusion}::pricing.tax_inclusion, ${input.effectiveFrom}::date,
            ${input.effectiveUntil ?? null}::date, ${input.sourceRef ?? null}, ${input.sourceUrl ?? null},
            ${input.verifiedAt ?? null}::date,
            ${input.sourceEvidence ? JSON.stringify(input.sourceEvidence) : null}::text::jsonb,
            ${input.createdBy ?? null}::uuid
          )
        `);
        return { outcome: result!.outcome, rateVersionId: result!.rateVersionId };
      });
    } catch (err) {
      throw toPricingWriteException(err);
    }
  }
}
