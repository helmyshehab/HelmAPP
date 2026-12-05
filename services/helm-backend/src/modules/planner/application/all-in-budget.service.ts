import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import type { FxReferenceView } from '../../pricing/domain/estimate-types';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import {
  composeAllInEstimate,
  type AllInComposeResult,
} from '../domain/quotes/compose-all-in-estimate';
import type {
  ExperienceCandidate,
  NormalizedPlannerRequest,
  StayCandidate,
} from '../domain/types';

/** Loads approved FX and composes synthetic all-in estimates. No live providers. */
@Injectable()
export class AllInBudgetService {
  constructor(@Inject(PricingRepository) private readonly pricing: PricingRepository) {}

  async compose(args: {
    normalized: NormalizedPlannerRequest;
    checkIn: string;
    checkOut: string;
    stay: StayCandidate;
    experiences: ExperienceCandidate[];
  }): Promise<AllInComposeResult> {
    const settings = await this.pricing.getActiveCommercialSettings(
      args.normalized.marketCode,
      args.normalized.asOfDate,
    );
    if (!settings) {
      throw AppException.validation('No active commercial settings for the requested market and date');
    }
    const displayCurrency = args.normalized.displayCurrency;
    const sourceCurrencies = new Set<string>(['THB', 'EGP']);
    const fxByCurrency = new Map<string, FxReferenceView>();
    for (const ccy of sourceCurrencies) {
      if (ccy === displayCurrency) continue;
      const fx = await this.pricing.getFxReference({
        baseCurrency: ccy,
        quoteCurrency: displayCurrency,
        onDate: args.normalized.asOfDate,
      });
      if (fx) fxByCurrency.set(ccy, fx);
    }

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
}
