import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type {
  AccommodationUnitView,
  AvailabilityStatus,
  CommercialSettingsView,
  EstimateResult,
  FxReferenceView,
  MonthlyProfileView,
  OfferRateView,
  OfferView,
  PartyBasis,
  PersistedEstimateSnapshot,
  PoolAccess,
  PriceUnit,
  RateAmountKind,
  RateOrigin,
  RoundingMode,
  TaxInclusion,
} from '../domain/estimate-types';

function asRecord(row: unknown): Record<string, unknown> {
  return (row ?? {}) as Record<string, unknown>;
}

function pgMessage(err: unknown): string {
  const e = err as { cause?: { message?: string }; message?: string };
  return String(e?.cause?.message ?? e?.message ?? '');
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  return Number(v);
}

function str(v: unknown): string {
  return String(v);
}

@Injectable()
export class PricingRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async getActiveCommercialSettings(
    marketCode = 'EG_OUTBOUND',
    asOfDate?: string,
  ): Promise<CommercialSettingsView | null> {
    const onTs = asOfDate ? `${asOfDate}T23:59:59.999Z` : new Date().toISOString();
    const rows = await this.db.execute(sql`
      select id, version_no, market_code, display_currency, gross_margin_rate, apply_margin,
             margin_signed_off, tax_rate, apply_tax, tax_signed_off,
             rounding_mode, rounding_minor_units, calculation_version
      from pricing.commercial_settings
      where market_code = ${marketCode}
        and effective_from <= ${onTs}::timestamptz
        and (effective_until is null or effective_until > ${onTs}::timestamptz)
      order by version_no desc
      limit 1
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return {
      id: str(row.id),
      versionNo: Number(row.version_no),
      marketCode: str(row.market_code),
      displayCurrency: str(row.display_currency),
      grossMarginRate: str(row.gross_margin_rate),
      applyMargin: Boolean(row.apply_margin),
      marginSignedOff: Boolean(row.margin_signed_off),
      taxRate: str(row.tax_rate),
      applyTax: Boolean(row.apply_tax),
      taxSignedOff: Boolean(row.tax_signed_off),
      roundingMode: str(row.rounding_mode) as RoundingMode,
      roundingMinorUnits: Number(row.rounding_minor_units),
      calculationVersion: str(row.calculation_version),
    };
  }

  async getFxReference(args: {
    baseCurrency: string;
    quoteCurrency: string;
    onDate: string;
  }): Promise<FxReferenceView | null> {
    if (args.baseCurrency === args.quoteCurrency) return null;
    const rows = await this.db.execute(sql`
      select id, base_currency, quote_currency, rate::text as rate, effective_on, source
      from pricing.fx_references
      where base_currency = ${args.baseCurrency}
        and quote_currency = ${args.quoteCurrency}
        and effective_on <= ${args.onDate}::date
        and is_active = true
      order by effective_on desc, approved_at desc
      limit 1
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return {
      id: str(row.id),
      baseCurrency: str(row.base_currency),
      quoteCurrency: str(row.quote_currency),
      rate: str(row.rate),
      effectiveOn: str(row.effective_on).slice(0, 10),
      source: str(row.source),
    };
  }

  async assertOfferBelongsToUnit(offerId: string, unitId: string): Promise<void> {
    const rows = await this.db.execute(sql`
      select 1 as ok from pricing.offers
      where id = ${offerId}::uuid
        and subject_kind = 'accommodation_unit'
        and accommodation_unit_id = ${unitId}::uuid
    `);
    if (!asRecord((rows as unknown[])[0]).ok) {
      throw AppException.validation('offer does not belong to accommodation unit');
    }
  }

  async isUnitMarketEligible(unitId: string): Promise<boolean> {
    const rows = await this.db.execute(sql`
      select 1 as ok
      from catalog.accommodation_units u
      join catalog.places p on p.id = u.place_id
      where u.id = ${unitId}::uuid
        and u.is_active = true
        and p.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(p.destination_id)
    `);
    return Boolean(asRecord((rows as unknown[])[0]).ok);
  }

  async isExperienceMarketEligible(experienceId: string): Promise<boolean> {
    const rows = await this.db.execute(sql`
      select 1 as ok
      from catalog.experiences e
      join catalog.places v on v.id = e.venue_place_id
      where e.id = ${experienceId}::uuid
        and e.lifecycle_status = 'published'
        and v.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(v.destination_id)
        and (
          e.offering_place_id is null
          or exists (
            select 1 from catalog.places o
            where o.id = e.offering_place_id and o.lifecycle_status = 'published'
          )
        )
    `);
    return Boolean(asRecord((rows as unknown[])[0]).ok);
  }

  async isOfferMarketEligible(offerId: string): Promise<boolean> {
    const offer = await this.getOffer(offerId);
    if (!offer || !offer.isActive) return false;
    if (offer.experienceId) return this.isExperienceMarketEligible(offer.experienceId);
    if (offer.accommodationUnitId) return this.isUnitMarketEligible(offer.accommodationUnitId);
    return false;
  }

  async listOfferRatesByComponent(args: {
    offerId: string;
    onDate: string;
    priceComponent: string;
  }): Promise<OfferRateView[]> {
    // Distinct party_basis rows for the component that are effective onDate.
    const bases = ['unit', 'adult', 'child', 'group'] as const;
    const out: OfferRateView[] = [];
    for (const partyBasis of bases) {
      const rate = await this.selectOfferRate({
        offerId: args.offerId,
        onDate: args.onDate,
        priceComponent: args.priceComponent,
        partyBasis,
      });
      if (rate) out.push(rate);
    }
    return out;
  }

  async getAccommodationUnit(unitId: string): Promise<AccommodationUnitView | null> {
    const rows = await this.db.execute(sql`
      select id, place_id, slug, name_en, unit_kind, max_occupancy, max_adults, max_children,
             pool_access,
             pricing.unit_is_verified_private_pool_villa(id) as verified_private_pool_villa
      from catalog.accommodation_units
      where id = ${unitId}::uuid
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return {
      id: str(row.id),
      placeId: str(row.place_id),
      slug: str(row.slug),
      nameEn: str(row.name_en),
      unitKind: str(row.unit_kind) as 'room' | 'whole_unit',
      maxOccupancy: Number(row.max_occupancy),
      maxAdults: Number(row.max_adults),
      maxChildren: Number(row.max_children),
      poolAccess: str(row.pool_access) as PoolAccess,
      verifiedPrivatePoolVilla: Boolean(row.verified_private_pool_villa),
    };
  }

  async assertUnitBelongsToPlace(unitId: string, placeId: string): Promise<void> {
    try {
      await this.db.execute(sql`
        select pricing.assert_unit_belongs_to_place(${unitId}::uuid, ${placeId}::uuid)
      `);
    } catch (err) {
      throw AppException.validation(pgMessage(err) || 'room/unit does not belong to property');
    }
  }

  async assertOfferBelongsToExperience(
    offerId: string,
    experienceId: string,
  ): Promise<void> {
    try {
      await this.db.execute(sql`
        select pricing.assert_offer_belongs_to_experience(${offerId}::uuid, ${experienceId}::uuid)
      `);
    } catch (err) {
      throw AppException.validation(pgMessage(err) || 'offer does not belong to experience');
    }
  }

  async validateOccupancy(
    unitId: string,
    adults: number,
    children: number,
  ): Promise<void> {
    try {
      await this.db.execute(sql`
        select pricing.validate_unit_occupancy(${unitId}::uuid, ${adults}, ${children})
      `);
    } catch (err) {
      throw AppException.validation(pgMessage(err) || 'occupancy validation failed');
    }
  }

  async getOffer(offerId: string): Promise<OfferView | null> {
    const rows = await this.db.execute(sql`
      select id, experience_id, accommodation_unit_id, availability_status, is_active, code, name_en
      from pricing.offers
      where id = ${offerId}::uuid
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return {
      id: str(row.id),
      experienceId: row.experience_id ? str(row.experience_id) : null,
      accommodationUnitId: row.accommodation_unit_id
        ? str(row.accommodation_unit_id)
        : null,
      availabilityStatus: str(row.availability_status) as AvailabilityStatus,
      isActive: Boolean(row.is_active),
      code: str(row.code),
      nameEn: str(row.name_en),
    };
  }

  async selectOfferRate(args: {
    offerId: string;
    onDate: string;
    priceComponent?: string;
    partyBasis?: PartyBasis;
    occupancyCode?: string;
  }): Promise<OfferRateView | null> {
    const rows = await this.db.execute(sql`
      select
        id, offer_id, version_no, price_component, party_basis, occupancy_code,
        price_unit, amount_kind, amount, currency, tax_inclusion,
        effective_from, effective_until, verification_status, rate_origin
      from pricing.select_offer_rate(
        ${args.offerId}::uuid,
        ${args.onDate}::date,
        ${args.priceComponent ?? 'base'},
        ${(args.partyBasis ?? 'unit')}::pricing.party_basis,
        ${args.occupancyCode ?? 'any'}
      )
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return mapOfferRate(row);
  }

  async selectMonthlyProfile(args: {
    unitId: string;
    yearMonth: string;
    occupancyCode: string;
    currency: string;
    onDate: string;
    priceUnit?: PriceUnit;
    preferKind?: RateAmountKind | null;
  }): Promise<MonthlyProfileView | null> {
    const prefer =
      args.preferKind == null
        ? sql`null::pricing.rate_amount_kind`
        : sql`${args.preferKind}::pricing.rate_amount_kind`;
    const rows = await this.db.execute(sql`
      select
        id, accommodation_unit_id, year_month, occupancy_code, price_unit, currency,
        profile_kind, version_no, amount_min, amount_mean, amount_max, sample_count,
        observation_fingerprint, tax_inclusion, mandatory_cleaning_fee, cleaning_fee_currency,
        effective_from, effective_until, verification_status
      from pricing.select_monthly_profile(
        ${args.unitId}::uuid,
        ${args.yearMonth}::date,
        ${args.occupancyCode},
        ${args.currency}::char(3),
        ${args.onDate}::date,
        ${(args.priceUnit ?? 'per_night')}::pricing.price_unit,
        ${prefer}
      )
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return mapMonthlyProfile(row);
  }

  async insertEstimateSnapshot(
    estimate: EstimateResult,
    createdBy?: string | null,
  ): Promise<PersistedEstimateSnapshot> {
    const fxSql =
      estimate.fxReferenceId == null
        ? sql`null::uuid`
        : sql`${estimate.fxReferenceId}::uuid`;
    const createdBySql =
      createdBy == null ? sql`null::uuid` : sql`${createdBy}::uuid`;
    const expiresSql =
      estimate.quoteExpiresAt == null
        ? sql`null::timestamptz`
        : sql`${estimate.quoteExpiresAt}::timestamptz`;

    const rows = await this.db.execute(sql`
      insert into pricing.estimate_snapshots (
        calculation_version, commercial_settings_id, fx_reference_id, display_currency,
        normalized_inputs, selected_inventory, rate_versions, line_items, totals,
        completeness, availability, quote_expires_at, is_complete, hard_budget_eligible,
        created_by
      ) values (
        ${estimate.calculationVersion},
        ${estimate.commercialSettingsId}::uuid,
        ${fxSql},
        ${estimate.displayCurrency},
        ${JSON.stringify(estimate.normalizedInputs)}::jsonb,
        ${JSON.stringify(estimate.selectedInventory)}::jsonb,
        ${JSON.stringify(estimate.rateVersions)}::jsonb,
        ${JSON.stringify(estimate.lineItems)}::jsonb,
        ${JSON.stringify(estimate.totals)}::jsonb,
        ${JSON.stringify(estimate.completeness)}::jsonb,
        ${JSON.stringify(estimate.availability)}::jsonb,
        ${expiresSql},
        ${estimate.completeness.isComplete},
        ${estimate.completeness.hardBudgetEligible},
        ${createdBySql}
      )
      returning id, created_at
    `);
    const row = asRecord((rows as unknown[])[0]);
    return {
      ...estimate,
      id: str(row.id),
      createdAt: str(row.created_at),
    };
  }

  async getEstimateSnapshot(id: string): Promise<PersistedEstimateSnapshot | null> {
    const rows = await this.db.execute(sql`
      select *
      from pricing.estimate_snapshots
      where id = ${id}::uuid
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return {
      id: str(row.id),
      createdAt: str(row.created_at),
      calculationVersion: str(row.calculation_version),
      commercialSettingsId: str(row.commercial_settings_id),
      fxReferenceId: row.fx_reference_id ? str(row.fx_reference_id) : null,
      displayCurrency: str(row.display_currency),
      normalizedInputs: row.normalized_inputs as PersistedEstimateSnapshot['normalizedInputs'],
      selectedInventory: row.selected_inventory as Record<string, unknown>,
      rateVersions: row.rate_versions as Record<string, unknown>,
      lineItems: row.line_items as PersistedEstimateSnapshot['lineItems'],
      totals: row.totals as PersistedEstimateSnapshot['totals'],
      completeness: row.completeness as PersistedEstimateSnapshot['completeness'],
      availability: row.availability as PersistedEstimateSnapshot['availability'],
      quoteExpiresAt: row.quote_expires_at ? str(row.quote_expires_at) : null,
    };
  }
}

function mapOfferRate(row: Record<string, unknown>): OfferRateView {
  return {
    id: str(row.id),
    offerId: str(row.offer_id),
    versionNo: Number(row.version_no),
    priceComponent: str(row.price_component),
    partyBasis: str(row.party_basis) as PartyBasis,
    occupancyCode: str(row.occupancy_code),
    priceUnit: str(row.price_unit) as PriceUnit,
    amountKind: str(row.amount_kind) as RateAmountKind,
    amount: num(row.amount),
    currency: str(row.currency),
    taxInclusion: str(row.tax_inclusion) as TaxInclusion,
    effectiveFrom: str(row.effective_from).slice(0, 10),
    effectiveUntil: row.effective_until ? str(row.effective_until).slice(0, 10) : null,
    verificationStatus: str(row.verification_status),
    ...(row.rate_origin ? { rateOrigin: str(row.rate_origin) as RateOrigin } : {}),
  };
}

function mapMonthlyProfile(row: Record<string, unknown>): MonthlyProfileView {
  return {
    id: str(row.id),
    accommodationUnitId: str(row.accommodation_unit_id),
    yearMonth: str(row.year_month).slice(0, 10),
    occupancyCode: str(row.occupancy_code),
    priceUnit: str(row.price_unit) as PriceUnit,
    currency: str(row.currency),
    profileKind: str(row.profile_kind) as RateAmountKind,
    versionNo: Number(row.version_no),
    amountMin: num(row.amount_min),
    amountMean: num(row.amount_mean),
    amountMax: num(row.amount_max),
    sampleCount: Number(row.sample_count),
    observationFingerprint: str(row.observation_fingerprint ?? ''),
    taxInclusion: str(row.tax_inclusion) as TaxInclusion,
    mandatoryCleaningFee: num(row.mandatory_cleaning_fee),
    cleaningFeeCurrency: row.cleaning_fee_currency
      ? str(row.cleaning_fee_currency)
      : null,
    effectiveFrom: str(row.effective_from).slice(0, 10),
    effectiveUntil: row.effective_until
      ? str(row.effective_until).slice(0, 10)
      : null,
    verificationStatus: str(row.verification_status),
  };
}
