import { Module } from '@nestjs/common';
import { CatalogAdminController } from './api/catalog-admin.controller';
import { CatalogIntakeController } from './api/catalog-intake.controller';
import { CatalogProvenanceController } from './api/catalog-provenance.controller';
import { CatalogPublicController } from './api/catalog-public.controller';
import { CatalogAdminService } from './application/catalog-admin.service';
import { CatalogIntakeService } from './application/catalog-intake.service';
import { CatalogProvenanceService } from './application/catalog-provenance.service';
import { CatalogQueryService } from './application/catalog-query.service';
import { CatalogIntakeRepository } from './infrastructure/catalog-intake.repository';
import { CatalogProvenanceRepository } from './infrastructure/catalog-provenance.repository';
import { CatalogRepository } from './infrastructure/catalog.repository';

@Module({
  controllers: [
    CatalogPublicController,
    CatalogAdminController,
    CatalogProvenanceController,
    CatalogIntakeController,
  ],
  providers: [
    CatalogRepository,
    CatalogProvenanceRepository,
    CatalogIntakeRepository,
    CatalogQueryService,
    CatalogAdminService,
    CatalogProvenanceService,
    CatalogIntakeService,
  ],
  exports: [
    CatalogQueryService,
    CatalogAdminService,
    CatalogProvenanceService,
    CatalogIntakeService,
  ],
})
export class CatalogModule {}
