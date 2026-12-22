import { Module } from '@nestjs/common';
import { EstimateService } from './application/estimate.service';
import { ManualPriceOverrideService } from './application/manual-price-override.service';
import { PublicRateObservationPreviewService } from './application/public-rate-observation-preview.service';
import { StayComparisonService } from './application/stay-comparison.service';
import { SupplierAgreementAdminController } from './api/supplier-agreement-admin.controller';
import { SupplierAgreementService } from './application/supplier-agreement.service';
import { SupplierMappingImportService } from './application/supplier-mapping-import.service';
import { UnitRateIngestService } from './application/unit-rate-ingest.service';
import { PricingRepository } from './infrastructure/pricing.repository';

/**
 * PricingModule — Prompt 2 offers, monthly rates, and deterministic estimates.
 * Keeps the estimate boundary separate from booking/payment workflows.
 */
@Module({
  controllers: [SupplierAgreementAdminController],
  providers: [
    PricingRepository,
    EstimateService,
    StayComparisonService,
    ManualPriceOverrideService,
    UnitRateIngestService,
    SupplierMappingImportService,
    SupplierAgreementService,
    PublicRateObservationPreviewService,
  ],
  exports: [
    PricingRepository,
    EstimateService,
    StayComparisonService,
    ManualPriceOverrideService,
    UnitRateIngestService,
    SupplierMappingImportService,
    SupplierAgreementService,
    PublicRateObservationPreviewService,
  ],
})
export class PricingModule {}
