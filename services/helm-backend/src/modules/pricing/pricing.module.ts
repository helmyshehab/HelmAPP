import { Module } from '@nestjs/common';
import { EstimateService } from './application/estimate.service';
import { StayComparisonService } from './application/stay-comparison.service';
import { PricingRepository } from './infrastructure/pricing.repository';

/**
 * PricingModule — Prompt 2 offers, monthly rates, and deterministic estimates.
 * Keeps the estimate boundary separate from booking/payment workflows.
 */
@Module({
  providers: [PricingRepository, EstimateService, StayComparisonService],
  exports: [PricingRepository, EstimateService, StayComparisonService],
})
export class PricingModule {}
