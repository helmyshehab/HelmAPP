import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module';
import { AccommodationCandidateReviewController } from './api/accommodation-candidate-review.controller';
import { AccommodationUnitAdminController } from './api/accommodation-unit-admin.controller';
import { AccommodationCandidateReviewService } from './application/accommodation-candidate-review.service';
import { AccommodationUnitEvidenceService } from './application/accommodation-unit-evidence.service';
import { CatalogAdminController } from './api/catalog-admin.controller';
import { CatalogEnrichmentController } from './api/catalog-enrichment.controller';
import { CatalogIntakeController } from './api/catalog-intake.controller';
import { CatalogProvenanceController } from './api/catalog-provenance.controller';
import { CatalogPublicController } from './api/catalog-public.controller';
import { CatalogAdminService } from './application/catalog-admin.service';
import { CatalogEnrichmentService } from './application/catalog-enrichment.service';
import { CatalogIntakeService } from './application/catalog-intake.service';
import { CatalogProvenanceService } from './application/catalog-provenance.service';
import { CatalogQueryService } from './application/catalog-query.service';
import { CatalogEnrichmentRepository } from './infrastructure/catalog-enrichment.repository';
import { CatalogIntakeRepository } from './infrastructure/catalog-intake.repository';
import { CatalogProvenanceRepository } from './infrastructure/catalog-provenance.repository';
import { CatalogRepository } from './infrastructure/catalog.repository';

@Module({
  imports: [PricingModule],
  controllers: [
    CatalogPublicController,
    CatalogAdminController,
    CatalogProvenanceController,
    CatalogIntakeController,
    AccommodationCandidateReviewController,
    AccommodationUnitAdminController,
    CatalogEnrichmentController,
  ],
  providers: [
    CatalogRepository,
    CatalogProvenanceRepository,
    CatalogIntakeRepository,
    AccommodationCandidateReviewService,
    AccommodationUnitEvidenceService,
    CatalogEnrichmentRepository,
    CatalogQueryService,
    CatalogAdminService,
    CatalogProvenanceService,
    CatalogIntakeService,
    CatalogEnrichmentService,
  ],
  exports: [
    CatalogQueryService,
    CatalogAdminService,
    CatalogProvenanceService,
    CatalogIntakeService,
    CatalogEnrichmentService,
  ],
})
export class CatalogModule {}
