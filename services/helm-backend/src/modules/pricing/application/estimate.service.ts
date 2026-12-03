import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import {
  calculateDeterministicEstimate,
  type CalculatorInventory,
} from '../domain/estimate-calculator';
import { eachLocalNight, yearMonthOf } from '../domain/estimate-money';
import type {
  EstimateInput,
  FxReferenceView,
  PersistedEstimateSnapshot,
} from '../domain/estimate-types';
import { PricingRepository } from '../infrastructure/pricing.repository';

@Injectable()
export class EstimateService {
  constructor(@Inject(PricingRepository) private readonly pricing: PricingRepository) {}

  async createEstimateSnapshot(
    input: EstimateInput,
    createdBy?: string | null,
  ): Promise<PersistedEstimateSnapshot> {
    const estimate = await this.calculate(input);
    return this.pricing.insertEstimateSnapshot(estimate, createdBy ?? null);
  }

  async calculate(input: EstimateInput) {
    const marketCode = input.marketCode ?? 'EG_OUTBOUND';
    const asOfDate = input.asOfDate ?? new Date().toISOString().slice(0, 10);

    const settings = await this.pricing.getActiveCommercialSettings(marketCode, asOfDate);
    if (!settings) {
      throw AppException.validation(
        `No active commercial settings for market ${marketCode} on ${asOfDate}`,
      );
    }

    const unit = await this.pricing.getAccommodationUnit(input.stay.accommodationUnitId);
    if (!unit) {
      throw AppException.validation('Accommodation unit not found');
    }
    if (!(await this.pricing.isUnitMarketEligible(unit.id))) {
      throw AppException.validation(
        'Accommodation unit is inactive or its place/destination is not publicly published',
      );
    }

    await this.pricing.assertUnitBelongsToPlace(
      input.stay.accommodationUnitId,
      input.stay.placeId,
    );
    await this.pricing.validateOccupancy(
      input.stay.accommodationUnitId,
      input.party.adults,
      input.party.children,
    );

    const displayCurrency = input.displayCurrency ?? settings.displayCurrency;
    const nights = eachLocalNight(input.stay.checkIn, input.stay.checkOut);
    const months = [...new Set(nights.map((n) => yearMonthOf(n)))];

    const stayProfilesByMonth = new Map<
      string,
      Awaited<ReturnType<PricingRepository['selectMonthlyProfile']>>
    >();
    for (const ym of months) {
      const profile = await this.pricing.selectMonthlyProfile({
        unitId: unit.id,
        yearMonth: ym,
        occupancyCode: input.stay.occupancyCode,
        currency: input.stay.currency,
        onDate: asOfDate,
      });
      stayProfilesByMonth.set(ym, profile);
    }

    let stayOfferRates: CalculatorInventory['stayOfferRates'];
    if (input.stay.offerId) {
      await this.pricing.assertOfferBelongsToUnit(input.stay.offerId, unit.id);
      const offer = await this.pricing.getOffer(input.stay.offerId);
      if (!offer) throw AppException.validation('Accommodation offer not found');
      if (!offer.isActive) {
        throw AppException.validation(`Offer ${offer.code} is inactive`);
      }
      if (offer.availabilityStatus === 'unavailable') {
        throw AppException.validation(
          `Offer ${offer.code} is confirmed unavailable and is excluded`,
        );
      }
      if (!(await this.pricing.isOfferMarketEligible(offer.id))) {
        throw AppException.validation(
          `Offer ${offer.code} is not eligible under publication rules`,
        );
      }

      const baseByNight = new Map<
        string,
        Awaited<ReturnType<PricingRepository['selectOfferRate']>>
      >();
      for (const night of nights) {
        baseByNight.set(
          night,
          await this.pricing.selectOfferRate({
            offerId: offer.id,
            onDate: night,
            partyBasis: 'unit',
            occupancyCode: input.stay.occupancyCode,
          }),
        );
      }
      // Once-per-stay charges use the stay charge date (check-in), not estimate asOf.
      const chargeDate = input.stay.checkIn;
      const cleaning = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: chargeDate,
        priceComponent: 'cleaning_fee',
        partyBasis: 'unit',
      });
      const mandatoryFees = await this.pricing.listOfferRatesByComponent({
        offerId: offer.id,
        onDate: chargeDate,
        priceComponent: 'mandatory_fee',
      });
      const transport = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: chargeDate,
        priceComponent: 'transport',
        partyBasis: 'group',
      });
      stayOfferRates = { offer, baseByNight, cleaning, mandatoryFees, transport };
    }

    const experiences: CalculatorInventory['experiences'] = [];
    for (const sel of input.experiences ?? []) {
      await this.pricing.assertOfferBelongsToExperience(sel.offerId, sel.experienceId);
      const offer = await this.pricing.getOffer(sel.offerId);
      if (!offer) throw AppException.validation(`Offer ${sel.offerId} not found`);
      if (!offer.isActive) {
        throw AppException.validation(`Offer ${offer.code} is inactive`);
      }
      if (offer.availabilityStatus === 'unavailable') {
        throw AppException.validation(
          `Offer ${offer.code} is confirmed unavailable and is excluded`,
        );
      }
      if (!(await this.pricing.isOfferMarketEligible(offer.id))) {
        throw AppException.validation(
          `Offer ${offer.code} is not eligible under publication rules`,
        );
      }
      if (!(await this.pricing.isExperienceMarketEligible(sel.experienceId))) {
        throw AppException.validation(
          'Experience is not published under PR1 ancestry publication rules',
        );
      }

      // Experience rates use local service/visit date when provided; asOf stays
      // for FX, commercial settings, and monthly profile revision selection.
      const rateOnDate = sel.serviceDate ?? asOfDate;
      const adultRate = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: rateOnDate,
        partyBasis: 'adult',
      });
      const childRate = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: rateOnDate,
        partyBasis: 'child',
      });
      const groupRate = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: rateOnDate,
        partyBasis: 'group',
      });
      // Mandatory transport/fees always resolved from the offer (caller cannot omit).
      const transportRate = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: rateOnDate,
        priceComponent: 'transport',
        partyBasis: 'group',
      });
      const mandatoryFees = await this.pricing.listOfferRatesByComponent({
        offerId: offer.id,
        onDate: rateOnDate,
        priceComponent: 'mandatory_fee',
      });

      experiences.push({
        selection: sel,
        offer,
        adultRate,
        childRate,
        groupRate,
        transportRate,
        mandatoryFees,
      });
    }

    const sourceCurrencies = new Set<string>([input.stay.currency]);
    for (const [, profile] of stayProfilesByMonth) {
      if (!profile) continue;
      sourceCurrencies.add(profile.currency);
      if (profile.cleaningFeeCurrency) {
        sourceCurrencies.add(profile.cleaningFeeCurrency);
      }
    }
    if (stayOfferRates) {
      for (const rate of stayOfferRates.baseByNight.values()) {
        if (rate) sourceCurrencies.add(rate.currency);
      }
      if (stayOfferRates.cleaning) sourceCurrencies.add(stayOfferRates.cleaning.currency);
      if (stayOfferRates.transport) sourceCurrencies.add(stayOfferRates.transport.currency);
      for (const fee of stayOfferRates.mandatoryFees) sourceCurrencies.add(fee.currency);
    }
    for (const exp of experiences) {
      for (const rate of [
        exp.adultRate,
        exp.childRate,
        exp.groupRate,
        exp.transportRate,
        ...exp.mandatoryFees,
      ]) {
        if (rate) sourceCurrencies.add(rate.currency);
      }
    }

    const fxByCurrency = new Map<string, FxReferenceView>();
    for (const ccy of sourceCurrencies) {
      if (ccy === displayCurrency) continue;
      const fx = await this.pricing.getFxReference({
        baseCurrency: ccy,
        quoteCurrency: displayCurrency,
        onDate: asOfDate,
      });
      if (!fx) {
        // Calculator will mark incomplete when that currency is actually used.
        continue;
      }
      fxByCurrency.set(ccy, fx);
    }

    return calculateDeterministicEstimate({
      input: { ...input, asOfDate, displayCurrency, marketCode },
      settings,
      fxByCurrency,
      inventory: { unit, stayProfilesByMonth, stayOfferRates, experiences },
      quoteTtlMinutes: 60,
    });
  }

  async getSnapshot(id: string): Promise<PersistedEstimateSnapshot> {
    const snap = await this.pricing.getEstimateSnapshot(id);
    if (!snap) throw AppException.notFound('Estimate snapshot not found');
    return snap;
  }
}
