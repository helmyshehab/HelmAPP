import { Module } from '@nestjs/common';
import { CatalogAdminController } from './api/catalog-admin.controller';
import { CatalogProvenanceController } from './api/catalog-provenance.controller';
import { CatalogPublicController } from './api/catalog-public.controller';
import { CatalogAdminService } from './application/catalog-admin.service';
import { CatalogProvenanceService } from './application/catalog-provenance.service';
import { CatalogQueryService } from './application/catalog-query.service';
import { CatalogProvenanceRepository } from './infrastructure/catalog-provenance.repository';
import { CatalogRepository } from './infrastructure/catalog.repository';

@Module({
  controllers: [CatalogPublicController, CatalogAdminController, CatalogProvenanceController],
  providers: [
    CatalogRepository,
    CatalogProvenanceRepository,
    CatalogQueryService,
    CatalogAdminService,
    CatalogProvenanceService,
  ],
  exports: [CatalogQueryService, CatalogAdminService, CatalogProvenanceService],
})
export class CatalogModule {}
