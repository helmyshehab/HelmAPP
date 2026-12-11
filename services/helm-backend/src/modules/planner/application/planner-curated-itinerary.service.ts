import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import {
  assessDayTightness,
  planningEstimatesForDay,
  replaceActivityStop,
  type DayTightnessWarning,
} from '../domain/curated-itinerary-customization';
import {
  parseCuratedItinerarySeed,
  type CuratedItinerarySeed,
} from '../domain/curated-itinerary';
import type { PlannerDestinationScope } from '../domain/types';
import { transferMatrixForDestination } from '../domain/transfers/destination-transfer-matrix';
import { PlannerRepository } from '../infrastructure/planner.repository';

export type ResolvedCuratedStop = CuratedItinerarySeed['stops'][number] & {
  resolvedPlaceId: string | null;
  resolvedExperienceId: string | null;
  resolvedOfferId: string | null;
  catalogResolved: boolean;
};

export type CuratedItineraryView = {
  id: string;
  destinationSlug: string;
  slug: string;
  titleEn: string;
  isDemo: boolean;
  itinerary: CuratedItinerarySeed;
  stops: ResolvedCuratedStop[];
  dayEstimates: Array<{ dayNumber: number; minMinor: number; maxMinor: number }>;
  tightnessWarnings: DayTightnessWarning[];
};

@Injectable()
export class PlannerCuratedItineraryService {
  constructor(
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async list(destinationSlug: string) {
    return this.plannerRepo.listCuratedItineraries(destinationSlug);
  }

  async getBySlug(destinationSlug: string, slug: string): Promise<CuratedItineraryView> {
    const row = await this.plannerRepo.getCuratedItineraryBySlug({ destinationSlug, slug });
    if (!row) throw AppException.notFound('Curated itinerary not found');
    const itinerary = parseCuratedItinerarySeed(row.payload);
    return this.toView(row.id, destinationSlug, itinerary);
  }

  async customize(args: {
    destinationSlug: string;
    slug: string;
    replaceStopId: string;
    alternativeId: string;
  }): Promise<CuratedItineraryView> {
    const row = await this.plannerRepo.getCuratedItineraryBySlug({
      destinationSlug: args.destinationSlug,
      slug: args.slug,
    });
    if (!row) throw AppException.notFound('Curated itinerary not found');
    const itinerary = parseCuratedItinerarySeed(row.payload);
    let stops: CuratedItinerarySeed['stops'];
    try {
      stops = replaceActivityStop(
        itinerary.stops,
        args.replaceStopId,
        args.alternativeId,
        itinerary.alternativesCatalog,
      );
    } catch (error) {
      throw AppException.validation(error instanceof Error ? error.message : 'Invalid customization');
    }
    const customized: CuratedItinerarySeed = { ...itinerary, stops };
    return this.toView(row.id, args.destinationSlug, customized);
  }

  /** Default demo for a live destination, if one exists. */
  async getDefaultDemo(destinationSlug: string): Promise<CuratedItineraryView | null> {
    const listed = await this.plannerRepo.listCuratedItineraries(destinationSlug);
    const demo = listed.find((item) => item.isDemo) ?? listed[0];
    if (!demo) return null;
    return this.getBySlug(destinationSlug, demo.slug);
  }

  private async toView(
    id: string,
    destinationSlug: string,
    itinerary: CuratedItinerarySeed,
  ): Promise<CuratedItineraryView> {
    const scope: PlannerDestinationScope =
      destinationSlug === 'bangkok'
        ? 'bangkok'
        : destinationSlug === 'chiang-mai'
          ? 'chiang-mai'
          : 'phuket';
    const matrix = transferMatrixForDestination(scope, this.env);
    const stops: ResolvedCuratedStop[] = [];
    for (const stop of itinerary.stops) {
      if (!stop.catalogLink || stop.demoOnly) {
        stops.push({
          ...stop,
          resolvedPlaceId: null,
          resolvedExperienceId: null,
          resolvedOfferId: null,
          catalogResolved: false,
        });
        continue;
      }
      const resolved = await this.plannerRepo.resolveCuratedCatalogLink(stop.catalogLink);
      stops.push({
        ...stop,
        resolvedPlaceId: resolved.placeId,
        resolvedExperienceId: resolved.experienceId,
        resolvedOfferId: resolved.offerId,
        catalogResolved: resolved.resolved,
      });
    }
    const dayNumbers = [...new Set(stops.map((stop) => stop.dayNumber))].sort((a, b) => a - b);
    const dayEstimates = dayNumbers.flatMap((dayNumber) => {
      const fromStops = planningEstimatesForDay(stops, dayNumber);
      const fromDay = itinerary.dayPlanningEstimates?.find((item) => item.dayNumber === dayNumber);
      if (fromDay) {
        return [{
          dayNumber,
          minMinor: fromDay.planningEstimatePerPerson.minMinor,
          maxMinor: fromDay.planningEstimatePerPerson.maxMinor,
        }];
      }
      if (!fromStops) return [];
      return [{ dayNumber, ...fromStops }];
    });
    const tightnessWarnings = dayNumbers.flatMap((dayNumber) =>
      assessDayTightness({ stops, dayNumber, matrix }),
    );
    return {
      id,
      destinationSlug,
      slug: itinerary.slug,
      titleEn: itinerary.titleEn,
      isDemo: itinerary.isDemo,
      itinerary,
      stops,
      dayEstimates,
      tightnessWarnings,
    };
  }
}
