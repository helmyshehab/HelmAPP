import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { AppException } from '../../../common/errors/app.exception';
import { EstimateService } from '../../pricing/application/estimate.service';
import type { EstimateLineItem, EstimateLimitation, FxReferenceView } from '../../pricing/domain/estimate-types';
import { PricingRepository } from '../../pricing/infrastructure/pricing.repository';
import {
  LIVE_PILOT_EVIDENCE_TTL_MINUTES,
  composeLivePilotEstimate,
  type LivePilotComposeResult,
  type LivePilotFlightQuote,
  type LivePilotHotelQuote,
  type LivePilotProviderEvidence,
} from '../domain/quotes/compose-live-pilot-estimate';
import { destinationAirportForScope } from '../domain/destination-airports';
import type {
  ExperienceCandidate,
  NormalizedPlannerRequest,
  StayCandidate,
} from '../domain/types';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { HotelLiveQuotesService } from './hotel-live-quotes.service';
import { SerpApiRoundTripQuotesService } from './serpapi-round-trip-quotes.service';

type FlightSearch = Awaited<ReturnType<SerpApiRoundTripQuotesService['search']>>;

export type LiveItineraryComposeArgs = {
  normalized: NormalizedPlannerRequest;
  checkIn: string;
  checkOut: string;
  stay: StayCandidate;
  experiences: ExperienceCandidate[];
  experienceSelections: Array<{
    experienceId: string;
    offerId: string;
    serviceDate: string;
    placeId: string;
  }>;
  /** Still-valid hotel/flight evidence from preview/draft — skip provider refetch when usable. */
  reuseEvidence?: LivePilotProviderEvidence | null;
  /** Cancel in-flight provider work when the search deadline is reached. */
  signal?: AbortSignal;
  deadlineAt?: number;
  onProviderCall?: (provider: 'hotel' | 'flight') => void;
  /** Hotel quotes can be reused across activity combinations for that stay. */
  hotelLookup?: { result?: ReturnType<HotelLiveQuotesService['search']> };
  /** Flight discovery is shared by all stays evaluated for the same dates. */
  flightLookup?: { result?: Promise<FlightSearch> };
};

function evidenceStillValid(evidence: LivePilotProviderEvidence | null | undefined): boolean {
  if (!evidence?.expiresAt) return false;
  const expires = Date.parse(evidence.expiresAt);
  return Number.isFinite(expires) && expires > Date.now();
}

@Injectable()
export class LiveItineraryBudgetService {
  constructor(
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(PricingRepository) private readonly pricing: PricingRepository,
    @Inject(EstimateService) private readonly estimates: EstimateService,
    @Inject(HotelLiveQuotesService) private readonly hotels: HotelLiveQuotesService,
    @Inject(SerpApiRoundTripQuotesService) private readonly flights: SerpApiRoundTripQuotesService,
    @Inject(APP_ENV) private readonly env: Pick<
      AppEnv,
      'PLANNER_PREFERRED_AIRLINES_ENABLED' | 'PLANNER_PREVIEW_TTL_SECONDS'
    >,
  ) {}

  async compose(args: LiveItineraryComposeArgs): Promise<LivePilotComposeResult & {
    hotel: LivePilotHotelQuote | null;
    hotelStatus: string;
    flight: LivePilotFlightQuote | null;
    flightStatus: string;
    flightSearch: Awaited<ReturnType<SerpApiRoundTripQuotesService['search']>> | null;
    reusedProviderEvidence: boolean;
  }> {
    const settings = await this.pricing.getActiveCommercialSettings(
      args.normalized.marketCode,
      args.normalized.asOfDate,
    );
    if (!settings) {
      throw AppException.validation('No active commercial settings for the requested market and date');
    }

    const displayCurrency = args.normalized.displayCurrency;
    const fxByCurrency = new Map<string, FxReferenceView>();
    for (const ccy of ['THB', 'USD', 'EGP'] as const) {
      if (ccy === displayCurrency) continue;
      const fx = await this.pricing.getFxReference({
        baseCurrency: ccy,
        quoteCurrency: displayCurrency,
        onDate: args.normalized.asOfDate,
      });
      if (fx) fxByCurrency.set(ccy, fx);
    }

    const origin = args.normalized.departureAirportCode;
    const destinationId = args.stay.destinationId;
    const arrivalAirport = origin
      ? await this.plannerRepo.findFlightSearchRoute(
          destinationId,
          origin,
          destinationAirportForScope(args.normalized.destinationScope),
        )
      : null;

    const reusable = evidenceStillValid(args.reuseEvidence) ? args.reuseEvidence! : null;
    const quoteTtlMinutes = Math.max(
      1,
      Math.floor((this.env.PLANNER_PREVIEW_TTL_SECONDS ?? LIVE_PILOT_EVIDENCE_TTL_MINUTES * 60) / 60),
    );

    if (args.signal?.aborted || (args.deadlineAt != null && Date.now() >= args.deadlineAt)) {
      const composed = composeLivePilotEstimate({
        normalized: args.normalized,
        checkIn: args.checkIn,
        checkOut: args.checkOut,
        stay: args.stay,
        hotel: null,
        flight: null,
        flightStatus: 'deadline_reached',
        transfers: [],
        activityLines: [],
        activityMissing: [{
          code: 'live_search_deadline',
          message: 'Live search deadline reached before quotes completed',
          field: 'search',
        }],
        fxByCurrency,
        commercialSettingsId: settings.id,
        quoteTtlMinutes,
      });
      return {
        ...composed,
        hotel: null,
        hotelStatus: 'deadline_reached',
        flight: null,
        flightStatus: 'deadline_reached',
        flightSearch: null,
        reusedProviderEvidence: false,
      };
    }

    const areaId = args.stay.areaId;
    const searchHotel = () => this.hotels.search(
      { mode: 'fixed', checkIn: args.checkIn, checkOut: args.checkOut },
      args.stay.placeId,
      { adults: args.normalized.adults, children: args.normalized.childCount },
      {
        signal: args.signal,
        deadlineAt: args.deadlineAt,
        onProviderCall: () => args.onProviderCall?.('hotel'),
      },
    );
    const [hotelSearch, areaRates, activity] = await Promise.all([
      reusable?.hotel && reusable.hotel.placeId === args.stay.placeId
        ? Promise.resolve(null)
        : args.hotelLookup
          ? (args.hotelLookup.result ??= searchHotel())
          : searchHotel(),
      areaId && arrivalAirport
        ? this.plannerRepo.listAirportAreaTransferRates(
            areaId,
            arrivalAirport,
            args.normalized.adults,
          )
        : Promise.resolve([]),
      this.loadActivityLines(args, displayCurrency),
    ]);

    let hotel: LivePilotHotelQuote | null = null;
    let hotelStatus = 'missing_hotel_quote';
    let reusedProviderEvidence = false;

    if (reusable?.hotel && reusable.hotel.placeId === args.stay.placeId) {
      hotel = reusable.hotel;
      hotelStatus = 'reused_evidence';
      reusedProviderEvidence = true;
    } else if (hotelSearch) {
      const pricedHotel = hotelSearch.cheapestChecked;
      hotel =
        pricedHotel && pricedHotel.totalMinor != null && pricedHotel.status === 'priced'
          ? {
              placeId: pricedHotel.placeId,
              hotelName: pricedHotel.hotelName,
              checkIn: pricedHotel.checkIn,
              checkOut: pricedHotel.checkOut,
              totalMinor: pricedHotel.totalMinor,
              currency: 'USD',
              fetchedAt: new Date().toISOString(),
            }
          : null;
      hotelStatus = hotelSearch.status;
    }

    let flightSearch: Awaited<ReturnType<SerpApiRoundTripQuotesService['search']>> | null = null;
    let flight: LivePilotFlightQuote | null = null;
    let flightStatus = !origin
      ? 'missing_departure_airport'
      : !arrivalAirport
        ? 'unsupported_route'
        : 'skipped_until_hotel_priced';

    if (reusable?.flight && hotel) {
      flight = reusable.flight;
      flightStatus = 'reused_evidence';
      reusedProviderEvidence = true;
    } else if (origin && arrivalAirport && hotel) {
      if (args.signal?.aborted || (args.deadlineAt != null && Date.now() >= args.deadlineAt)) {
        flightStatus = 'deadline_reached';
      } else {
        const searchFlight = () => this.flights.search(
          {
            origin,
            destination: arrivalAirport,
            checkIn: args.checkIn,
            checkOut: args.checkOut,
            allowPilotAirArabia: true,
          },
          {
            signal: args.signal,
            deadlineAt: args.deadlineAt,
            onProviderCall: () => args.onProviderCall?.('flight'),
          },
        );
        flightSearch = await (args.flightLookup
          ? (args.flightLookup.result ??= searchFlight())
          : searchFlight());
        flight = flightSearch.quote
          ? { ...flightSearch.quote, fetchedAt: new Date().toISOString() }
          : null;
        flightStatus = flightSearch.status;
      }
    }

    // One vehicle rate per direction — first matching row wins (unique on area/direction/adults/vehicle).
    const transfers = [];
    for (const direction of ['airport_to_hotel', 'hotel_to_airport'] as const) {
      const rate = areaRates.find((row) => row.direction === direction);
      if (rate) {
        transfers.push({
          direction: rate.direction,
          totalMinor: rate.totalMinor,
          currency: rate.currency,
          vehicle: rate.vehicle,
          source: rate.source,
          areaRateId: rate.areaRateId,
          priceBasis: rate.priceBasis,
          driveMinutes: rate.driveMinutes,
          sourceObservationId: rate.sourceObservationId,
        });
      }
    }

    const composed = composeLivePilotEstimate({
      normalized: args.normalized,
      checkIn: args.checkIn,
      checkOut: args.checkOut,
      stay: args.stay,
      hotel,
      flight,
      flightStatus,
      transfers,
      activityLines: activity.lines,
      activityMissing: activity.missing,
      fxByCurrency,
      commercialSettingsId: settings.id,
      quoteTtlMinutes,
      evidenceFetchedAt: reusable?.fetchedAt,
    });

    return {
      ...composed,
      hotel,
      hotelStatus,
      flight,
      flightStatus,
      flightSearch,
      reusedProviderEvidence,
    };
  }

  private async loadActivityLines(
    args: LiveItineraryComposeArgs,
    displayCurrency: string,
  ): Promise<{ lines: EstimateLineItem[]; missing: EstimateLimitation[] }> {
    if (!args.normalized.budgetInclusions.includes('activities')) {
      return { lines: [], missing: [] };
    }
    if (args.experienceSelections.length === 0) {
      return { lines: [], missing: [] };
    }
    try {
      const estimate = await this.estimates.calculate({
        party: {
          adults: args.normalized.adults,
          children: args.normalized.childCount,
        },
        stay: {
          checkIn: args.checkIn,
          checkOut: args.checkOut,
          placeId: args.stay.placeId,
          accommodationUnitId: args.stay.unitId,
          offerId: args.stay.offerId ?? undefined,
          occupancyCode: args.normalized.occupancyCode,
          currency: 'THB',
        },
        experiences: args.experienceSelections.map((e) => ({
          experienceId: e.experienceId,
          offerId: e.offerId,
          serviceDate: e.serviceDate,
        })),
        asOfDate: args.normalized.asOfDate,
        displayCurrency,
        marketCode: args.normalized.marketCode,
      });
      const lines = estimate.lineItems.filter(
        (line) =>
          line.kind === 'experience' ||
          (line.kind === 'transport' && line.key.startsWith('experience.')),
      );
      const missing = estimate.completeness.missing.filter((lim) => {
        const field = lim.field ?? '';
        return (
          field.startsWith('experience.') ||
          lim.code === 'missing_fx' ||
          lim.code === 'fx_required' ||
          lim.code === 'unknown_price' ||
          lim.code === 'expired_rate'
        );
      });
      return { lines, missing };
    } catch (error) {
      if (error instanceof AppException && error.code === 'VALIDATION_FAILED') {
        return {
          lines: [],
          missing: [
            {
              code: 'missing_activity_rate',
              message: error.detail ?? error.message,
              field: 'activities',
            },
          ],
        };
      }
      throw error;
    }
  }
}
