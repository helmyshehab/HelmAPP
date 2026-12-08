import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { HotelLiveQuotesService, selectQuoteDates } from './hotel-live-quotes.service';
import { SerpApiRoundTripQuotesService } from './serpapi-round-trip-quotes.service';

@Injectable()
export class PhuketLiveQuotePilotService {
  constructor(
    @Inject(PlannerRepository) private readonly repository: PlannerRepository,
    @Inject(HotelLiveQuotesService) private readonly hotels: HotelLiveQuotesService,
    @Inject(SerpApiRoundTripQuotesService) private readonly flights: SerpApiRoundTripQuotesService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async observe(input: { origin: string; checkIn: string; checkOut: string; placeId: string }) {
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED || this.env.PLANNER_LIVE_QUOTE_PILOT_ENABLED !== 'true' ||
        this.env.HOTEL_LIVE_QUOTES_ENABLED !== 'true') {
      throw AppException.notFound('Phuket live quote pilot is disabled');
    }
    const dates = { mode: 'fixed' as const, checkIn: input.checkIn, checkOut: input.checkOut };
    selectQuoteDates(dates);
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    if (input.checkIn <= today) throw AppException.validation('Select a future Phuket check-in date');

    const phuket = await this.repository.resolvePhuketDestinationId();
    const airport = phuket && await this.repository.findFlightSearchRoute(phuket, input.origin);
    if (!phuket || !airport) throw AppException.notFound('Flight route is outside the Phuket pilot');
    const stays = await this.repository.listEligibleStayCandidates(phuket);
    if (!stays.some((stay) => stay.placeId === input.placeId &&
        stay.maxAdults >= 2 && stay.maxOccupancy >= 2)) {
      throw AppException.notFound('The hotel has no eligible room for two adults');
    }

    const [hotel, transferReferences] = await Promise.all([
      this.hotels.search(dates, input.placeId),
      this.repository.listAirportTransferObservations(input.placeId, airport, input.checkIn, input.checkOut),
    ]);
    // Skip flight lookups until the chosen hotel has a verified observation.
    const flight = hotel.cheapestChecked ? await this.flights.search({
      origin: input.origin, destination: airport, checkIn: input.checkIn, checkOut: input.checkOut,
    }) : null;
    return {
      adults: 2 as const,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      hotelStatus: hotel.status,
      hotel: hotel.cheapestChecked,
      flight,
      transferReferences,
      liveBudgetVerified: false as const,
      supplierConfirmationRequired: true as const,
    };
  }
}
