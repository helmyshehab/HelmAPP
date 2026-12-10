import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import type { FxReferenceView } from '../../pricing/domain/estimate-types';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import {
  composeAllInEstimate,
  type AllInComposeResult,
} from '../domain/quotes/compose-all-in-estimate';
import {
  composeThailandComboAllInEstimate,
  type ThailandComboEstimateResult,
} from '../domain/quotes/compose-thailand-combo-estimate';
import type {
  ExperienceCandidate,
  NormalizedPlannerRequest,
  StayCandidate,
} from '../domain/types';

/** Loads approved FX and composes synthetic all-in estimates. No live providers. */
@Injectable()
export class AllInBudgetService {
  constructor(@Inject(PricingRepository) private readonly pricing: PricingRepository) {}

  private async loadFxContext(args: {
    marketCode: string;
    asOfDate: string;
    displayCurrency: string;
  }) {
    const settings = await this.pricing.getActiveCommercialSettings(
      args.marketCode,
      args.asOfDate,
    );
    if (!settings) {
      throw AppException.validation('No active commercial settings for the requested market and date');
    }
    const sourceCurrencies = new Set<string>(['THB', 'EGP']);
    const fxByCurrency = new Map<string, FxReferenceView>();
    for (const ccy of sourceCurrencies) {
      if (ccy === args.displayCurrency) continue;
      const fx = await this.pricing.getFxReference({
        baseCurrency: ccy,
        quoteCurrency: args.displayCurrency,
        onDate: args.asOfDate,
      });
      if (fx) fxByCurrency.set(ccy, fx);
    }
    return { settings, fxByCurrency };
  }

  async compose(args: {
    normalized: NormalizedPlannerRequest;
    checkIn: string;
    checkOut: string;
    stay: StayCandidate;
    experiences: ExperienceCandidate[];
  }): Promise<AllInComposeResult> {
    const { settings, fxByCurrency } = await this.loadFxContext({
      marketCode: args.normalized.marketCode,
      asOfDate: args.normalized.asOfDate,
      displayCurrency: args.normalized.displayCurrency,
    });

    return composeAllInEstimate({
      normalized: args.normalized,
      checkIn: args.checkIn,
      checkOut: args.checkOut,
      stay: args.stay,
      experiences: args.experiences,
      fxByCurrency,
      commercialSettingsId: settings.id,
    });
  }

  async composeThailandCombo(args: {
    marketCode: string;
    asOfDate: string;
    displayCurrency: string;
    originCode: string | null | undefined;
    adults: number;
    childCount: number;
    bangkokNights: number;
    phuketNights: number;
    checkIn: string;
    checkOut: string;
    bangkokStay: StayCandidate | null | undefined;
    phuketStay: StayCandidate | null | undefined;
    includeFlights: boolean;
    includeStays: boolean;
    includeTransfers: boolean;
  }): Promise<ThailandComboEstimateResult> {
    const settings = await this.pricing.getActiveCommercialSettings(
      args.marketCode,
      args.asOfDate,
    );
    const sourceCurrencies = new Set<string>(['THB', 'EGP']);
    const fxByCurrency = new Map<string, FxReferenceView>();
    for (const ccy of sourceCurrencies) {
      if (ccy === args.displayCurrency) continue;
      const fx = await this.pricing.getFxReference({
        baseCurrency: ccy,
        quoteCurrency: args.displayCurrency,
        onDate: args.asOfDate,
      });
      if (fx) fxByCurrency.set(ccy, fx);
    }
    return composeThailandComboAllInEstimate({
      ...args,
      fxByCurrency,
      commercialSettingsId: settings?.id ?? 'missing-commercial-settings',
    });
  }
}
