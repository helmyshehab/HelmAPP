import { Module } from '@nestjs/common';
import { APP_ENV, type AppEnv } from '../../infrastructure/config/env';
import { PricingModule } from '../pricing/pricing.module';
import { PlannerController } from './api/planner.controller';
import { ItineraryScheduleValidator } from './application/itinerary-schedule.validator';
import { PlannerGenerateService } from './application/planner-generate.service';
import { parsePhuketTransferMatrix } from './domain/transfers/phuket-area-transfer-matrix.v1';
import { PlannerRepository } from './infrastructure/planner.repository';

/**
 * Prompt 5 — deterministic Phuket planner (AI disabled).
 * Read-only generation behind PLANNER_DETERMINISTIC_ENABLED.
 */
@Module({
  imports: [PricingModule],
  controllers: [PlannerController],
  providers: [
    PlannerRepository,
    PlannerGenerateService,
    {
      provide: ItineraryScheduleValidator,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) => new ItineraryScheduleValidator(
        parsePhuketTransferMatrix(env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON),
      ),
    },
  ],
  exports: [PlannerGenerateService, ItineraryScheduleValidator],
})
export class PlannerModule {}
