import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { StayComparisonService } from '../../pricing/application/stay-comparison.service';
import {
  BALI_ARRIVAL_AIRPORT,
  composeBaliStayQuote,
  type BaliStayCandidate,
  type BaliStayMockRequest,
} from '../domain/bali-stay-mock';
import { planStayComparison } from '../domain/stay-comparison-options';
import { PlannerRepository } from '../infrastructure/planner.repository';

/**
 * Bali stay package priced from MOCK- supplier-confirmed exact-unit rates and the DPS
 * airport transfers for each hotel's area. Public rate observations are never read.
 */
@Injectable()
export class BaliStayMockService {
  constructor(
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(StayComparisonService) private readonly comparison: StayComparisonService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  requireEnabled() {
    if (this.env.NODE_ENV !== 'test' || this.env.PAYMENT_PROVIDER !== 'mock' ||
        this.env.PLANNER_BALI_STAY_MOCK_ENABLED !== 'true') {
      throw AppException.notFound('Bali mock stay quote is disabled');
    }
  }

  async quote(request: BaliStayMockRequest) {
    this.requireEnabled();
    const destinationId = await this.planner.resolveDestinationIdBySlug(request.destination, 'ID');
    if (!destinationId) throw AppException.notFound('Destination is not available');
    const party = { adults: request.adults, children: 0 };
    const plan = planStayComparison(await this.planner.listEligibleStayCandidates(destinationId), party);
    const results = plan.refs.length === 0
      ? []
      : (await this.comparison.compare({
          party,
          checkIn: request.checkIn,
          checkOut: request.checkOut,
          requireVerifiedPrivatePoolVilla: false,
          options: plan.refs,
        })).results;
    const candidates: BaliStayCandidate[] = await Promise.all(
      results.map(async (stay) => {
        const candidate = plan.candidates.get(stay.unitId)!;
        const transfers = candidate.areaId
          ? await this.planner.listAirportAreaTransferRates(candidate.areaId, BALI_ARRIVAL_AIRPORT, request.adults)
          : [];
        return {
          unitId: stay.unitId,
          placeId: stay.placeId,
          placeName: candidate.placeNameEn,
          unitSlug: candidate.unitSlug,
          areaSlug: candidate.areaSlug,
          stay,
          transfers,
        };
      }),
    );
    return {
      destination: request.destination,
      checkIn: request.checkIn,
      checkOut: request.checkOut,
      party,
      ...composeBaliStayQuote(candidates, request),
      excluded: plan.excluded,
    };
  }
}
