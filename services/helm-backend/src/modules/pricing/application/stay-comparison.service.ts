import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { eachLocalNight } from '../domain/estimate-money';
import type { EstimateParty, OfferRateView } from '../domain/estimate-types';
import {
  chooseWholeUnitNightRate,
  compareStayOptions,
  unitsNeeded,
  WHOLE_UNIT_GENERIC_CODES,
  type StayComparison,
  type StayOptionInput,
} from '../domain/stay-comparison';
import { PricingRepository } from '../infrastructure/pricing.repository';

export type StayComparisonOptionRef = {
  accommodationUnitId: string;
  offerId: string;
  /** Occupancy code of the rate for one unit or one room, for example `2a`. */
  occupancyCode: string;
};

@Injectable()
export class StayComparisonService {
  constructor(@Inject(PricingRepository) private readonly pricing: PricingRepository) {}

  async compare(input: {
    party: EstimateParty;
    checkIn: string;
    checkOut: string;
    requireVerifiedPrivatePoolVilla: boolean;
    options: StayComparisonOptionRef[];
  }): Promise<StayComparison> {
    const nights = eachLocalNight(input.checkIn, input.checkOut);
    const loaded: StayOptionInput[] = [];
    for (const ref of input.options) {
      const unit = await this.pricing.getAccommodationUnit(ref.accommodationUnitId);
      if (!unit) throw AppException.validation('Accommodation unit not found');
      await this.pricing.assertOfferBelongsToUnit(ref.offerId, unit.id);
      const offer = await this.pricing.getOffer(ref.offerId);
      if (!offer || !offer.isActive) {
        throw AppException.validation('Accommodation offer is missing or inactive');
      }
      const baseByNight = new Map<string, OfferRateView | null>();
      const ambiguousNights: string[] = [];
      const wholeUnitForParty =
        unit.unitKind === 'whole_unit' && unitsNeeded(unit, input.party).count === 1;
      const nightRate = (night: string, occupancyCode: string) =>
        this.pricing.selectOfferRate({ offerId: offer.id, onDate: night, partyBasis: 'unit', occupancyCode });
      for (const night of nights) {
        const partyRate = await nightRate(night, ref.occupancyCode);
        if (!wholeUnitForParty) {
          baseByNight.set(night, partyRate);
          continue;
        }
        const generic: (OfferRateView | null)[] = [];
        for (const code of WHOLE_UNIT_GENERIC_CODES) {
          generic.push(code === ref.occupancyCode ? null : await nightRate(night, code));
        }
        const choice = chooseWholeUnitNightRate(partyRate, generic);
        baseByNight.set(night, choice.rate);
        if (choice.ambiguous) ambiguousNights.push(night);
      }
      const cleaning = await this.pricing.selectOfferRate({
        offerId: offer.id,
        onDate: input.checkIn,
        priceComponent: 'cleaning_fee',
        partyBasis: 'unit',
      });
      const mandatoryFees = await this.pricing.listOfferRatesByComponent({
        offerId: offer.id,
        onDate: input.checkIn,
        priceComponent: 'mandatory_fee',
      });
      loaded.push({
        unit,
        offerCode: offer.code,
        availabilityStatus: offer.availabilityStatus,
        baseByNight,
        ambiguousNights,
        cleaning,
        mandatoryFees,
      });
    }
    return compareStayOptions(
      {
        party: input.party,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        requireVerifiedPrivatePoolVilla: input.requireVerifiedPrivatePoolVilla,
      },
      loaded,
    );
  }
}
