import { Module } from '@nestjs/common';
import { CatalogAdminController } from './api/catalog-admin.controller';
import { CatalogDemoRatesController } from './api/catalog-demo-rates.controller';
import { CatalogDemoRatesRepository } from './infrastructure/catalog-demo-rates.repository';
import { CatalogPublicController } from './api/catalog-public.controller';
import { CatalogAdminService } from './application/catalog-admin.service';
import { CatalogQueryService } from './application/catalog-query.service';
import { CatalogRepository } from './infrastructure/catalog.repository';

@Module({
  controllers: [CatalogPublicController, CatalogAdminController, CatalogDemoRatesController],
  providers: [CatalogDemoRatesRepository, CatalogRepository, CatalogQueryService, CatalogAdminService],
  exports: [CatalogQueryService, CatalogAdminService],
})
export class CatalogModule {}
