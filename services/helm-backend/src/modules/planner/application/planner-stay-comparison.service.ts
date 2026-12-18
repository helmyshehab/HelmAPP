import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { StayComparisonService } from '../../pricing/application/stay-comparison.service';
import type { StayOptionResult } from '../../pricing/domain/stay-comparison';
import { filterStayCandidates } from '../domain/hard-filters';
import { normalizePlannerRequest } from '../domain/normalize';
import { planStayComparison, type StayComparisonExclusion } from '../domain/stay-comparison-options';
import type {
  PlannerDestinationScope,
  PlannerLimitation,
  PlannerMandatoryRestrictions,
} from '../domain/types';
import { PlannerRepository } from '../infrastructure/planner.repository';

export type PlannerStayComparisonRequest = {
  destination: PlannerDestinationScope;
  checkIn: string;
  checkOut: string;
  adults: number;
  childrenAges?: number[];
  placeId?: string;
  requirePrivatePoolVilla?: boolean;
  restrictions?: PlannerMandatoryRestrictions;
};

export type PlannerStayComparisonOption = StayOptionResult & {
  placeNameEn: string;
  unitSlug: string;
  offerId: string;
  occupancyCode: string;
};

export type PlannerStayComparisonResponse = {
  destination: PlannerDestinationScope;
  checkIn: string;
  checkOut: string;
  party: { adults: number; children: number };
  priceSource: 'exact_unit_offer_rates';
  propertyLevelQuotesIncluded: false;
  requirePrivatePoolVilla: boolean;
  supplierConfirmationRequired: boolean;
  options: PlannerStayComparisonOption[];
  ranked: string[];
  cheapestUnitId: string | null;
  blockers: string[];
  excluded: StayComparisonExclusion[];
  limitations: PlannerLimitation[];
};

/**
 * Whole-stay comparison of exact-unit offers for one party and one date range.
 * Reads only unit offer rates; live property quotes are never mixed in.
 */
@Injectable()
export class PlannerStayComparisonService {
  constructor(
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(StayComparisonService) private readonly comparison: StayComparisonService,
  ) {}

  async compare(input: PlannerStayComparisonRequest): Promise<PlannerStayComparisonResponse> {
    const normalized = normalizePlannerRequest({
      destination: input.destination,
      dateMode: 'exact',
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      adults: input.adults,
      childrenAges: input.childrenAges,
      restrictions: input.restrictions,
    });
    const destinationId = await this.planner.resolveDestinationIdBySlug(input.destination);
    if (!destinationId) throw AppException.notFound('Destination is not available');

    const raw = (await this.planner.listEligibleStayCandidates(destinationId)).filter(
      (candidate) => !input.placeId || candidate.placeId === input.placeId,
    );
    const filtered = filterStayCandidates(raw, normalized, { deferOccupancy: true });
    const party = { adults: normalized.adults, children: normalized.childCount };
    const plan = planStayComparison(filtered.accepted, party);
    const requirePrivatePoolVilla = input.requirePrivatePoolVilla === true;
    const base = {
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      party,
      priceSource: 'exact_unit_offer_rates' as const,
      propertyLevelQuotesIncluded: false as const,
      requirePrivatePoolVilla,
      excluded: plan.excluded,
      limitations: [...normalized.limitations, ...filtered.limitations],
    };
    if (plan.refs.length === 0) {
      return {
        ...base,
        supplierConfirmationRequired: true,
        options: [],
        ranked: [],
        cheapestUnitId: null,
        blockers: [filtered.accepted.length === 0 ? 'no_eligible_stay' : 'no_exact_unit_offers'],
      };
    }

    const result = await this.comparison.compare({
      party,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      requireVerifiedPrivatePoolVilla: requirePrivatePoolVilla,
      options: plan.refs,
    });
    const refs = new Map(plan.refs.map((ref) => [ref.accommodationUnitId, ref]));
    const options = result.results.map((option) => {
      const candidate = plan.candidates.get(option.unitId)!;
      const ref = refs.get(option.unitId)!;
      return {
        ...option,
        placeNameEn: candidate.placeNameEn,
        unitSlug: candidate.unitSlug,
        offerId: ref.offerId,
        occupancyCode: ref.occupancyCode,
      };
    });
    const cheapest = options.find((option) => option.unitId === result.cheapestUnitId);
    return {
      ...base,
      supplierConfirmationRequired: !cheapest?.reservable,
      options,
      ranked: result.ranked,
      cheapestUnitId: result.cheapestUnitId,
      blockers: result.blockers,
    };
  }
}
