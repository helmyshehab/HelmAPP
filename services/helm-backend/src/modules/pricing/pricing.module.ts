import { Module } from '@nestjs/common';
import { EstimateService } from './application/estimate.service';
import { ManualPriceOverrideService } from './application/manual-price-override.service';
import { StayComparisonService } from './application/stay-comparison.service';
import { UnitRateIngestService } from './application/unit-rate-ingest.service';
import { PricingRepository } from './infrastructure/pricing.repository';

/**
 * PricingModule — Prompt 2 offers, monthly rates, and deterministic estimates.
 * Keeps the estimate boundary separate from booking/payment workflows.
 */
@Module({
  providers: [
    PricingRepository,
    EstimateService,
    StayComparisonService,
    ManualPriceOverrideService,
    UnitRateIngestService,
  ],
  exports: [
    PricingRepository,
    EstimateService,
    StayComparisonService,
    ManualPriceOverrideService,
    UnitRateIngestService,
  ],
})
export class PricingModule {}
