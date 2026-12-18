import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { fromMinorUnits, minorUnitsForCurrency, toMinorUnits } from '../domain/estimate-money';
import {
  buildStaffPublicObservationPreview,
  parseStoredOptionalExtras,
  parseStoredRefundableDeposits,
  parseStoredTerms,
  type MandatoryFeeCompleteness,
  type ObservationScope,
  type PublicRateObservation,
  type StaffPreviewQuery,
} from '../domain/public-rate-observation';

type ObservationRow = {
  id: string;
  unitId: string;
  unitName: string;
  ratePlanName: string | null;
  scope: ObservationScope;
  checkIn: string | null;
  checkOut: string | null;
  adults: number | null;
  children: number | null;
  observedAt: string;
  sourceUrl: string | null;
  sourceRef: string | null;
  resolvedSourceUrl: string | null;
  currency: string;
  displayedSubtotal: string | null;
  taxAndService: string | null;
  displayedTotal: string;
  feeCompleteness: MandatoryFeeCompleteness;
  availabilityShown: string | null;
  optionalExtras: unknown;
  refundableDeposits: unknown;
  terms: unknown;
};

/**
 * Read-only staff view of stored public rate observations for one place.
 * Never writes, never prices a booking, and never reads offer rates or monthly profiles.
 */
@Injectable()
export class PublicRateObservationPreviewService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async preview(input: StaffPreviewQuery & { placeId: string }) {
    const [place] = await this.db.execute<{ id: string }>(sql`
      select id::text from catalog.places where id = ${input.placeId}::uuid and category = 'accommodation'
    `);
    if (!place) throw AppException.notFound('Accommodation place not found');

    const rows = await this.db.execute<ObservationRow>(sql`
      select o.id::text as id, u.id::text as "unitId", u.name_en as "unitName",
        o.rate_plan_name as "ratePlanName", o.observation_scope as scope,
        o.check_in::text as "checkIn", o.check_out::text as "checkOut",
        o.adults, o.children,
        to_char(o.observed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "observedAt",
        o.source_url as "sourceUrl", o.source_ref as "sourceRef",
        o.resolved_source_url as "resolvedSourceUrl", o.currency::text as currency,
        o.displayed_subtotal::text as "displayedSubtotal",
        o.tax_and_service_amount::text as "taxAndService",
        o.displayed_total::text as "displayedTotal",
        o.mandatory_fee_completeness as "feeCompleteness",
        o.availability_shown as "availabilityShown",
        o.optional_extras as "optionalExtras", o.refundable_deposits as "refundableDeposits",
        o.terms
      from pricing.rate_observations o
      join catalog.accommodation_units u on u.id = o.accommodation_unit_id
      where u.place_id = ${input.placeId}::uuid
        and o.observation_scope <> 'legacy'
        and o.displayed_total is not null
        and o.observed_at is not null
      order by o.observed_at desc, o.id
    `);

    const money = (value: string | null, currency: string) => {
      if (value == null) return null;
      const units = minorUnitsForCurrency(currency);
      return fromMinorUnits(toMinorUnits(value, units), units);
    };

    const observations: PublicRateObservation[] = rows.map((row) => ({
      id: row.id,
      accommodationUnitId: row.unitId,
      unitName: row.unitName,
      ratePlanName: row.ratePlanName,
      observationScope: row.scope,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      adults: row.adults,
      children: row.children,
      observedAt: row.observedAt,
      sourceUrl: row.sourceUrl ?? row.sourceRef ?? '',
      resolvedSourceUrl: row.resolvedSourceUrl ?? undefined,
      currency: row.currency,
      displayedSubtotal: money(row.displayedSubtotal, row.currency),
      taxAndServiceAmount: money(row.taxAndService, row.currency),
      displayedTotal: money(row.displayedTotal, row.currency)!,
      mandatoryFeeCompleteness: row.feeCompleteness,
      availabilityShown: row.availabilityShown,
      terms: parseStoredTerms(row.terms, row.ratePlanName),
      optionalExtras: parseStoredOptionalExtras(row.optionalExtras),
      refundableDeposits: parseStoredRefundableDeposits(row.refundableDeposits),
    }));

    const { placeId: _placeId, ...query } = input;
    return {
      placeId: input.placeId,
      priceSource: 'public_rate_observations' as const,
      researchOnly: true as const,
      ...buildStaffPublicObservationPreview(query, observations),
    };
  }
}
