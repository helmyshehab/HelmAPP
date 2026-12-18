import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { fromMinorUnits, minorUnitsForCurrency, toMinorUnits } from '../domain/estimate-money';
import {
  buildStaffPublicObservationPreview,
  parseStoredBundledServices,
  parseStoredFeeStatements,
  parseStoredOptionalExtras,
  parseStoredRefundableDeposits,
  parseStoredTerms,
  type DateWindow,
  type MandatoryFeeCompleteness,
  type ObservationScope,
  type PublicRateObservation,
  type RateAccess,
  type RateRestrictionStatus,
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
  rateAccess: RateAccess;
  rateAccessStatement: string | null;
  rateAccessSourceUrl: string | null;
  displayedGuestCount: number | null;
  feeStatements: unknown;
  restrictionStatus: RateRestrictionStatus;
  restrictionStatement: string | null;
  restrictionSourceUrl: string | null;
  minStayNights: number | null;
  bookingWindowStart: string | null;
  bookingWindowEnd: string | null;
  bookingWindowTimezone: string | null;
  travelWindowStart: string | null;
  travelWindowEnd: string | null;
  offerExpiresAt: string | null;
  bundledServices: unknown;
  isPackage: boolean;
};

const dateWindow = (start: string | null, end: string | null): DateWindow | null =>
  start == null && end == null ? null : { start, end };

/**
 * Read-only staff view of stored public rate observations for one place.
 * Never writes, never prices a booking, and never reads offer rates or monthly profiles.
 */
@Injectable()
export class PublicRateObservationPreviewService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async preview(input: StaffPreviewQuery & { placeId: string }, evaluatedAt: string = new Date().toISOString()) {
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
        o.terms,
        o.rate_access as "rateAccess", o.rate_access_statement as "rateAccessStatement",
        o.rate_access_source_url as "rateAccessSourceUrl",
        o.displayed_guest_count as "displayedGuestCount", o.fee_statements as "feeStatements",
        o.rate_restriction_status as "restrictionStatus",
        o.rate_restriction_statement as "restrictionStatement",
        o.rate_restriction_source_url as "restrictionSourceUrl",
        o.min_stay_nights as "minStayNights",
        o.booking_window_start::text as "bookingWindowStart", o.booking_window_end::text as "bookingWindowEnd",
        o.booking_window_timezone as "bookingWindowTimezone",
        o.travel_window_start::text as "travelWindowStart", o.travel_window_end::text as "travelWindowEnd",
        to_char(o.offer_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "offerExpiresAt",
        o.bundled_services as "bundledServices", o.is_package as "isPackage"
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
      rateAccess: {
        access: row.rateAccess,
        statement: row.rateAccessStatement,
        sourceUrl: row.rateAccessSourceUrl,
      },
      displayedGuestCount: row.displayedGuestCount,
      feeStatements: parseStoredFeeStatements(row.feeStatements),
      rateRestrictions: {
        status: row.restrictionStatus,
        statement: row.restrictionStatement,
        sourceUrl: row.restrictionSourceUrl,
        minStayNights: row.minStayNights,
        bookingWindow: dateWindow(row.bookingWindowStart, row.bookingWindowEnd),
        bookingWindowTimezone: row.bookingWindowTimezone,
        travelWindow: dateWindow(row.travelWindowStart, row.travelWindowEnd),
        expiresAt: row.offerExpiresAt,
        bundledServices: parseStoredBundledServices(row.bundledServices),
        isPackage: row.isPackage,
      },
    }));

    const { placeId: _placeId, ...query } = input;
    return {
      placeId: input.placeId,
      priceSource: 'public_rate_observations' as const,
      researchOnly: true as const,
      ...buildStaffPublicObservationPreview(query, observations, evaluatedAt),
    };
  }
}
