import { lookupTransferMinutes, type PlannerTransferMatrix } from './transfers/phuket-area-transfer-matrix.v1';
import type { CuratedItinerarySeed } from './curated-itinerary';

export type CuratedStop = CuratedItinerarySeed['stops'][number];
export type CuratedAlternative = CuratedItinerarySeed['alternativesCatalog'][number];

/** Swap one scheduled activity for a catalog alternative and leave other stops on the day. */
export function replaceActivityStop(
  stops: readonly CuratedStop[],
  stopId: string,
  alternativeId: string,
  alternativesCatalog: readonly CuratedAlternative[],
): CuratedStop[] {
  const alt = alternativesCatalog.find((item) => item.id === alternativeId);
  if (!alt || alt.kind !== 'activity_swap') {
    throw new Error(`Unknown activity alternative ${alternativeId}`);
  }
  return stops.map((stop) => {
    if (stop.stopId !== stopId) return stop;
    return {
      ...stop,
      labelEn: alt.labelEn,
      catalogLink: alt.catalogLink,
      demoOnly: alt.demoOnly,
      editorialNote: alt.editorialNote ?? stop.editorialNote,
    };
  });
}

export function planningEstimatesForDay(
  stops: readonly CuratedStop[],
  dayNumber: number,
): { minMinor: number; maxMinor: number } | null {
  const day = stops.filter((stop) => stop.dayNumber === dayNumber && stop.planningEstimatePerPerson);
  if (day.length === 0) return null;
  let minMinor = 0;
  let maxMinor = 0;
  for (const stop of day) {
    const estimate = stop.planningEstimatePerPerson!;
    minMinor += estimate.minMinor;
    maxMinor += estimate.maxMinor;
  }
  return { minMinor, maxMinor };
}

export type DayTightnessWarning = {
  dayNumber: number;
  code: 'too_many_stops' | 'long_transfer_chain' | 'season_or_closed';
  message: string;
};

/** Lightweight feasibility hints using the area drive matrix (not itinerary minute ranges). */
export function assessDayTightness(args: {
  stops: readonly CuratedStop[];
  dayNumber: number;
  matrix: PlannerTransferMatrix;
  maxStopsPerDay?: number;
}): DayTightnessWarning[] {
  const maxStops = args.maxStopsPerDay ?? 8;
  const dayStops = args.stops.filter((stop) => stop.dayNumber === args.dayNumber);
  const warnings: DayTightnessWarning[] = [];
  if (dayStops.length > maxStops) {
    warnings.push({
      dayNumber: args.dayNumber,
      code: 'too_many_stops',
      message: `Day ${args.dayNumber} has ${dayStops.length} planned stops; consider dropping one.`,
    });
  }
  const areas = dayStops.map((stop) => stop.areaSlug).filter(Boolean) as string[];
  let transferMinutes = 0;
  for (let i = 1; i < areas.length; i++) {
    const leg = lookupTransferMinutes(areas[i - 1]!, areas[i]!, args.matrix);
    if (leg.minutes != null) transferMinutes += leg.minutes;
  }
  if (transferMinutes > 180) {
    warnings.push({
      dayNumber: args.dayNumber,
      code: 'long_transfer_chain',
      message: `Day ${args.dayNumber} area chain needs about ${transferMinutes} minutes of driving between stops.`,
    });
  }
  for (const stop of dayStops) {
    if (stop.seasonNote || stop.closedNote) {
      warnings.push({
        dayNumber: args.dayNumber,
        code: 'season_or_closed',
        message: stop.seasonNote ?? stop.closedNote ?? 'Season or closure applies',
      });
    }
  }
  return warnings;
}

export function groupNearbyAreas(areaSlugs: readonly string[]): string[][] {
  const groups: string[][] = [];
  const kataCluster = new Set(['kata', 'kata-noi', 'karon', 'rawai', 'nai-harn', 'chalong']);
  const patongCluster = new Set(['patong', 'kamala', 'kathu']);
  const westCluster = new Set(['bang-tao', 'cherngtalay', 'surin']);
  const push = (set: Set<string>) => {
    const picked = areaSlugs.filter((slug) => set.has(slug));
    if (picked.length > 0) groups.push(picked);
  };
  push(kataCluster);
  push(patongCluster);
  push(westCluster);
  return groups;
}