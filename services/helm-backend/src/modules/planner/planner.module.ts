import { Module } from '@nestjs/common';
import { APP_ENV, type AppEnv } from '../../infrastructure/config/env';
import { PricingModule } from '../pricing/pricing.module';
import { BaliStayMockAdminController, BaliStayMockController } from './api/bali-stay-mock.controller';
import { PlannerController } from './api/planner.controller';
import { BaliStayMockService } from './application/bali-stay-mock.service';
import { PlannerStayComparisonAdminController } from './api/planner-stay-comparison-admin.controller';
import { ThailandExpansionSupplierQuotesController } from './api/thailand-expansion-supplier-quotes.controller';
import { SupplierIntakeAdminController } from './api/supplier-intake-admin.controller';
import { SupplierIntakeService } from './application/supplier-intake.service';
import { ItineraryScheduleValidator } from './application/itinerary-schedule.validator';
import { PlannerAssemblyService } from './application/planner-assembly.service';
import { PlannerDraftsService } from './application/planner-drafts.service';
import { AllInBudgetService } from './application/all-in-budget.service';
import { HotelLiveQuotesService } from './application/hotel-live-quotes.service';
import { PlannerGenerateService } from './application/planner-generate.service';
import { PlannerCuratedItineraryService } from './application/planner-curated-itinerary.service';
import { PlannerPersonalizeService } from './application/planner-personalize.service';
import { PlannerStayComparisonService } from './application/planner-stay-comparison.service';
import { PlannerThailandComboService } from './application/planner-thailand-combo.service';
import { ThailandExpansionLiveService } from './application/thailand-expansion-live.service';
import { PlannerThailandLiveComboService } from './application/planner-thailand-live-combo.service';
import { ThailandComboQuoteValidator } from './application/thailand-combo-quote.validator';
import { ExactUnitQuoteRecorderService } from './application/exact-unit-quote-recorder.service';
import { SerpApiThailandFlightsService } from './application/serpapi-thailand-flights.service';
import { LiveItineraryBudgetService } from './application/live-itinerary-budget.service';
import { LiveItinerarySearchOrchestrator } from './application/live-itinerary-search.orchestrator';
import { PhuketLiveQuotePilotService } from './application/phuket-live-quote-pilot.service';
import { PlannerPreviewIssuerService } from './application/planner-preview-issuer.service';
import { SerpApiRoundTripQuotesService } from './application/serpapi-round-trip-quotes.service';
import { buildDestinationTransferMatrices } from './domain/transfers/destination-transfer-matrix';
import { PlannerDraftsRepository } from './infrastructure/planner-drafts.repository';
import { PlannerLiveQuoteEvidenceRepository } from './infrastructure/planner-live-quote-evidence.repository';
import { PlannerPreviewRepository } from './infrastructure/planner-preview.repository';
import { PlannerQuotaRepository } from './infrastructure/planner-quota.repository';
import { PlannerRepository } from './infrastructure/planner.repository';

/**
 * Prompt 5 + 6 — deterministic and personalized planner (Phuket + Bangkok pilot).
 * HTTP paths gated by PLANNER_DETERMINISTIC_ENABLED / PLANNER_PERSONALIZATION_ENABLED.
 */
@Module({
  imports: [PricingModule],
  controllers: [
    PlannerController,
    PlannerStayComparisonAdminController,
    ThailandExpansionSupplierQuotesController,
    SupplierIntakeAdminController,
    BaliStayMockController,
    BaliStayMockAdminController,
  ],
  providers: [
    BaliStayMockService,
    PlannerRepository,
    PlannerPreviewRepository,
    PlannerQuotaRepository,
    PlannerDraftsRepository,
    PlannerLiveQuoteEvidenceRepository,
    AllInBudgetService,
    LiveItineraryBudgetService,
    LiveItinerarySearchOrchestrator,
    PlannerPreviewIssuerService,
    PlannerGenerateService,
    HotelLiveQuotesService,
    PhuketLiveQuotePilotService,
    SerpApiRoundTripQuotesService,
    PlannerAssemblyService,
    PlannerCuratedItineraryService,
    PlannerThailandComboService,
    ThailandExpansionLiveService,
    PlannerThailandLiveComboService,
    ThailandComboQuoteValidator,
    ExactUnitQuoteRecorderService,
    SupplierIntakeService,
    SerpApiThailandFlightsService,
    PlannerPersonalizeService,
    PlannerDraftsService,
    PlannerStayComparisonService,
    {
      provide: ItineraryScheduleValidator,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) =>
        new ItineraryScheduleValidator(buildDestinationTransferMatrices(env)),
    },
  ],
  exports: [
    PlannerGenerateService,
    PlannerPersonalizeService,
    PlannerCuratedItineraryService,
    PlannerDraftsService,
    PlannerAssemblyService,
    PlannerRepository,
    ThailandExpansionLiveService,
    ThailandComboQuoteValidator,
    ExactUnitQuoteRecorderService,
    BaliStayMockService,
    ItineraryScheduleValidator,
  ],
})
export class PlannerModule {}
